const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const net = require('net');
const ModbusRTU = require('modbus-serial');
const db = require('../db');
const config = require('../config');
const auth = require('../auth');
const LOGO = require('../modbus/logo');

// extensão derivada do tipo MIME (nunca do nome enviado) para evitar servir HTML/SVG
const EXTENSOES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const CATEGORIAS = ['presenca', 'sirene', 'motor', 'nivel', 'porta', 'bomba', 'iluminacao', 'alarme', 'temperatura', 'generico'];

class ErroValidacao extends Error {
  constructor(msg) { super(msg); this.status = 400; }
}
const exigir = (cond, msg) => { if (!cond) throw new ErroValidacao(msg); };
const texto = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
const TOTAL_CARDS = 8; // 4 à esquerda + 4 à direita na "Tela do mapa"
const posicao = (v) => (v === null || v === undefined || v === '' ? null : Math.min(100, Math.max(0, Number(v))));

module.exports = function criarApi({ modbus, notificar }) {
  const r = express.Router();
  const admin = auth.exigirPapel('admin');
  const operador = auth.exigirPapel('operador');

  // ------------------------------------------------------------------ autenticação
  r.post('/login', auth.login);
  r.post('/logout', auth.logout);
  r.use(auth.exigirLogin);
  r.get('/me', (req, res) => res.json(req.usuario));

  // ------------------------------------------------------------------ visão geral
  r.get('/estado', async (_req, res) => {
    const [saloes, edificios, dispositivos, pontos, alarmes] = await Promise.all([
      db.query('SELECT * FROM saloes ORDER BY nome'),
      db.query('SELECT * FROM edificios ORDER BY nome'),
      db.query(`SELECT id, edificio_id, nome, modelo, host(ip) AS ip, porta, unit_id, intervalo_ms, expansoes, ativo, online,
                       ultimo_contato, ultimo_erro, mapa_x, mapa_y FROM dispositivos ORDER BY nome`),
      db.query('SELECT * FROM pontos ORDER BY dispositivo_id, tipo_io, numero'),
      db.query("SELECT count(*)::int AS n FROM eventos WHERE tipo = 'alarme' AND NOT reconhecido"),
    ]);
    res.json({
      categorias: CATEGORIAS,
      saloes: saloes.rows,
      edificios: edificios.rows,
      dispositivos: dispositivos.rows.map(numerosMapa),
      pontos: pontos.rows.map(numerosMapa),
      alarmes_pendentes: alarmes.rows[0].n,
      servidor_hora: new Date().toISOString(),
    });
  });

  // ------------------------------------------------------------------ salões
  r.post('/saloes', admin, async (req, res) => {
    const nome = texto(req.body.nome);
    exigir(nome, 'Informe o nome do salão');
    const { rows } = await db.query('INSERT INTO saloes (nome, endereco) VALUES ($1, $2) RETURNING *', [nome, texto(req.body.endereco)]);
    res.status(201).json(rows[0]);
    notificar('config', {});
  });

  r.put('/saloes/:id', admin, async (req, res) => {
    const nome = texto(req.body.nome);
    exigir(nome, 'Informe o nome do salão');
    const { rows } = await db.query('UPDATE saloes SET nome = $2, endereco = $3 WHERE id = $1 RETURNING *', [req.params.id, nome, texto(req.body.endereco)]);
    exigir(rows[0], 'Salão não encontrado');
    res.json(rows[0]);
    notificar('config', {});
  });

  r.delete('/saloes/:id', admin, async (req, res) => {
    const { rows } = await db.query('DELETE FROM saloes WHERE id = $1 RETURNING imagem_mapa', [req.params.id]);
    if (rows[0]) removerImagem(rows[0].imagem_mapa);
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  const upload = multer({
    storage: multer.diskStorage({
      destination: config.diretorioUploads,
      filename: (_req, file, cb) => cb(null, `mapa-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${EXTENSOES[file.mimetype] || '.bin'}`),
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)),
  });

  r.post('/saloes/:id/imagem', admin, upload.single('imagem'), async (req, res) => {
    exigir(req.file, 'Envie uma imagem PNG, JPG, WEBP ou GIF (máx. 15 MB)');
    const url = `/uploads/${req.file.filename}`;
    const { rows: ant } = await db.query('SELECT imagem_mapa FROM saloes WHERE id = $1', [req.params.id]);
    if (!ant[0]) { fs.unlink(req.file.path, () => {}); throw new ErroValidacao('Salão não encontrado'); }
    await db.query('UPDATE saloes SET imagem_mapa = $2 WHERE id = $1', [req.params.id, url]);
    removerImagem(ant[0].imagem_mapa);
    res.json({ imagem_mapa: url });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ edifícios
  r.post('/edificios', admin, async (req, res) => {
    const { salao_id } = req.body;
    const nome = texto(req.body.nome);
    exigir(salao_id && nome, 'Informe o salão e o nome do edifício');
    const { rows } = await db.query(
      'INSERT INTO edificios (salao_id, nome, tipo, descricao) VALUES ($1, $2, $3, $4) RETURNING *',
      [salao_id, nome, texto(req.body.tipo) || 'outro', texto(req.body.descricao)]
    );
    res.status(201).json(rows[0]);
    notificar('config', {});
  });

  r.put('/edificios/:id', admin, async (req, res) => {
    const nome = texto(req.body.nome);
    exigir(nome && req.body.salao_id, 'Informe o salão e o nome do edifício');
    const rows = await db.transacao(async (cx) => {
      const r2 = await cx.query(
        'UPDATE edificios SET salao_id = $2, nome = $3, tipo = $4, descricao = $5 WHERE id = $1 RETURNING *',
        [req.params.id, req.body.salao_id, nome, texto(req.body.tipo) || 'outro', texto(req.body.descricao)]
      );
      exigir(r2.rows[0], 'Edifício não encontrado');
      // se o edifício mudou de salão, os cards dos pontos dele podem colidir com os do salão de destino
      await acomodarCards(cx, r2.rows[0].salao_id);
      return r2.rows;
    });
    res.json(rows[0]);
    notificar('config', {});
  });

  r.delete('/edificios/:id', admin, async (req, res) => {
    await db.query('DELETE FROM edificios WHERE id = $1', [req.params.id]);
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ dispositivos (CLP LOGO!)
  function validarDispositivo(b) {
    const nome = texto(b.nome);
    exigir(nome, 'Informe o nome do dispositivo');
    exigir(b.edificio_id, 'Selecione o local (edifício)');
    const ip = texto(b.ip);
    exigir(ip && net.isIP(ip), 'IP de conexão inválido');
    const porta = Number(b.porta || LOGO.PORTA_PADRAO);
    exigir(Number.isInteger(porta) && porta > 0 && porta < 65536, 'Porta inválida');
    const unit = Number(b.unit_id ?? 1);
    exigir(Number.isInteger(unit) && unit >= 0 && unit <= 255, 'Unit ID inválido (0–255)');
    const intervalo = Number(b.intervalo_ms || 1000);
    exigir(intervalo >= 200, 'Intervalo mínimo de leitura: 200 ms');
    const expansoes = Number(b.expansoes || 0);
    exigir(Number.isInteger(expansoes) && expansoes >= 0 && expansoes <= LOGO.MAX_EXPANSOES, 'Quantidade de módulos de expansão inválida (0–4)');
    return { nome, edificio_id: b.edificio_id, ip, porta, unit_id: unit, intervalo_ms: intervalo, expansoes,
      modelo: texto(b.modelo) || 'LOGO! 12/24RCE (6ED1052-1MD08-0BA2)', ativo: b.ativo !== false };
  }

  /**
   * Garante no máximo um ponto por posição de card no salão e dá posição aos pontos em `novos`
   * (marcados como card, ainda sem posição): esquerda 1–4 primeiro, depois direita 1–4.
   */
  async function acomodarCards(cx, salaoId, novos = []) {
    await cx.query('SELECT id FROM saloes WHERE id = $1 FOR UPDATE', [salaoId]); // serializa alterações no salão
    const { rows } = await cx.query(
      `SELECT p.id, p.card_posicao FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id
       JOIN edificios e ON e.id = d.edificio_id
       WHERE e.salao_id = $1 AND p.card_posicao IS NOT NULL ORDER BY p.card_posicao, p.id`, [salaoId]);
    const usadas = new Set();
    const pendentes = [];
    for (const p of rows) {
      if (usadas.has(p.card_posicao)) pendentes.push(p.id);
      else usadas.add(p.card_posicao);
    }
    pendentes.push(...novos);
    for (const id of pendentes) {
      let livre = 0;
      while (usadas.has(livre)) livre++;
      exigir(livre < TOTAL_CARDS, `Este salão já tem ${TOTAL_CARDS} cards na Tela do mapa (4 de cada lado). `
        + 'Desmarque "Card" em outro ponto antes de marcar este.');
      usadas.add(livre);
      await cx.query('UPDATE pontos SET card_posicao = $2 WHERE id = $1', [id, livre]);
    }
  }

  async function salvarPontos(cx, dispositivoId, expansoes, pontos = []) {
    const qtd = LOGO.quantidades(expansoes);
    // remove I/O que deixaram de existir (ex.: módulo de expansão retirado)
    await cx.query(
      "DELETE FROM pontos WHERE dispositivo_id = $1 AND ((tipo_io = 'I' AND numero > $2) OR (tipo_io = 'Q' AND numero > $3))",
      [dispositivoId, qtd.entradas, qtd.saidas]
    );
    const lista = [];
    for (let n = 1; n <= qtd.entradas; n++) lista.push(['I', n]);
    for (let n = 1; n <= qtd.saidas; n++) lista.push(['Q', n]);
    const novos = []; // pontos marcados como card que ainda não têm posição
    for (const [tipo, numero] of lista) {
      const p = pontos.find((x) => x.tipo_io === tipo && Number(x.numero) === numero) || {};
      const categoria = CATEGORIAS.includes(p.categoria) ? p.categoria : 'generico';
      const alarme = ['nunca', 'ligado', 'desligado'].includes(p.alarme_quando) ? p.alarme_quando : 'nunca';
      const { rows } = await cx.query(
        `INSERT INTO pontos (dispositivo_id, tipo_io, numero, nome, categoria, monitorar, inverter, alarme_quando,
                             permite_comando, texto_ligado, texto_desligado, critico)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$13)
         ON CONFLICT (dispositivo_id, tipo_io, numero) DO UPDATE SET
           nome = EXCLUDED.nome, categoria = EXCLUDED.categoria, monitorar = EXCLUDED.monitorar,
           inverter = EXCLUDED.inverter, alarme_quando = EXCLUDED.alarme_quando,
           permite_comando = EXCLUDED.permite_comando, texto_ligado = EXCLUDED.texto_ligado,
           texto_desligado = EXCLUDED.texto_desligado, critico = EXCLUDED.critico,
           -- card só para pontos monitorados e marcados; a posição existente é mantida
           card_posicao = CASE WHEN $12 AND EXCLUDED.monitorar THEN pontos.card_posicao ELSE NULL END,
           -- se a lógica mudou, o status é recalculado na próxima leitura
           valor = CASE WHEN pontos.inverter <> EXCLUDED.inverter OR NOT EXCLUDED.monitorar THEN NULL ELSE pontos.valor END,
           em_alarme = CASE WHEN pontos.alarme_quando <> EXCLUDED.alarme_quando OR pontos.inverter <> EXCLUDED.inverter
                              OR NOT EXCLUDED.monitorar THEN FALSE ELSE pontos.em_alarme END
         RETURNING id, card_posicao`,
        [dispositivoId, tipo, numero, texto(p.nome), categoria, !!p.monitorar, !!p.inverter, alarme,
          tipo === 'Q' && !!p.permite_comando, texto(p.texto_ligado) || 'Ligado', texto(p.texto_desligado) || 'Desligado',
          !!p.card, alarme !== 'nunca' && !!p.critico]
      );
      if (p.card && p.monitorar && rows[0].card_posicao === null) novos.push(rows[0].id);
    }
    const { rows: [s] } = await cx.query(
      'SELECT e.salao_id FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id WHERE d.id = $1', [dispositivoId]);
    await acomodarCards(cx, s.salao_id, novos);
  }

  r.get('/dispositivos/:id', async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, edificio_id, nome, modelo, host(ip) AS ip, porta, unit_id, intervalo_ms, expansoes, ativo, online,
              ultimo_contato, ultimo_erro, mapa_x, mapa_y FROM dispositivos WHERE id = $1`, [req.params.id]);
    exigir(rows[0], 'Dispositivo não encontrado');
    const pontos = await db.query('SELECT * FROM pontos WHERE dispositivo_id = $1 ORDER BY tipo_io, numero', [req.params.id]);
    res.json({ ...numerosMapa(rows[0]), pontos: pontos.rows.map(numerosMapa) });
  });

  r.post('/dispositivos', admin, async (req, res) => {
    const d = validarDispositivo(req.body);
    const novo = await db.transacao(async (cx) => {
      const { rows } = await cx.query(
        `INSERT INTO dispositivos (edificio_id, nome, modelo, ip, porta, unit_id, intervalo_ms, ativo, expansoes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
        [d.edificio_id, d.nome, d.modelo, d.ip, d.porta, d.unit_id, d.intervalo_ms, d.ativo, d.expansoes]
      );
      await salvarPontos(cx, rows[0].id, d.expansoes, req.body.pontos);
      return rows[0];
    });
    await modbus.recarregar();
    res.status(201).json(novo);
    notificar('config', {});
  });

  r.put('/dispositivos/:id', admin, async (req, res) => {
    const d = validarDispositivo(req.body);
    await db.transacao(async (cx) => {
      const { rowCount } = await cx.query(
        `UPDATE dispositivos SET edificio_id=$2, nome=$3, modelo=$4, ip=$5, porta=$6, unit_id=$7, intervalo_ms=$8, ativo=$9, expansoes=$10
         WHERE id = $1`,
        [req.params.id, d.edificio_id, d.nome, d.modelo, d.ip, d.porta, d.unit_id, d.intervalo_ms, d.ativo, d.expansoes]
      );
      exigir(rowCount, 'Dispositivo não encontrado');
      await salvarPontos(cx, req.params.id, d.expansoes, req.body.pontos);
    });
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  r.delete('/dispositivos/:id', admin, async (req, res) => {
    await db.query('DELETE FROM dispositivos WHERE id = $1', [req.params.id]);
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  // Testa a comunicação com um CLP antes de salvar (lê I1..I8 e Q1..Q4 uma vez)
  r.post('/testar-conexao', admin, async (req, res) => {
    const ip = texto(req.body.ip);
    exigir(ip && net.isIP(ip), 'IP inválido');
    const client = new ModbusRTU();
    const inicio = Date.now();
    try {
      await client.connectTCP(ip, { port: Number(req.body.porta) || LOGO.PORTA_PADRAO });
      client.setID(Number(req.body.unit_id ?? 1));
      client.setTimeout(config.modbusTimeoutMs);
      const leitura = await LOGO.lerTudo(client, req.body.expansoes);
      res.json({ ok: true, tempo_ms: Date.now() - inicio, ...leitura });
    } catch (e) {
      res.json({ ok: false, erro: e.message || String(e) });
    } finally {
      try { client.close(() => {}); } catch { /* ignora */ }
    }
  });

  // ------------------------------------------------------------------ mapa (posições)
  r.put('/mapa/posicao', admin, async (req, res) => {
    const { tipo, id } = req.body;
    exigir(['dispositivo', 'ponto'].includes(tipo) && id, 'Requisição inválida');
    const x = posicao(req.body.x);
    const y = posicao(req.body.y);
    const tabela = tipo === 'dispositivo' ? 'dispositivos' : 'pontos';
    await db.query(`UPDATE ${tabela} SET mapa_x = $2, mapa_y = $3 WHERE id = $1`, [id, x, y]);
    res.json({ ok: true });
    notificar('posicao', { tipo, id: Number(id), mapa_x: x, mapa_y: y });
  });

  // ------------------------------------------------------------------ cards laterais da Tela do mapa
  // Move um card para outra posição do salão; se a posição estiver ocupada, os dois trocam de lugar.
  r.put('/cards/posicao', admin, async (req, res) => {
    const pontoId = Number(req.body.ponto_id);
    const destino = Number(req.body.posicao);
    exigir(Number.isInteger(pontoId) && Number.isInteger(destino) && destino >= 0 && destino < TOTAL_CARDS, 'Requisição inválida');
    const alterados = await db.transacao(async (cx) => {
      const { rows: [p] } = await cx.query(
        `SELECT p.id, p.card_posicao, e.salao_id FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id
         JOIN edificios e ON e.id = d.edificio_id WHERE p.id = $1`, [pontoId]);
      exigir(p && p.card_posicao !== null, 'Este ponto não está nos cards');
      await cx.query('SELECT id FROM saloes WHERE id = $1 FOR UPDATE', [p.salao_id]);
      const { rows: [ocupante] } = await cx.query(
        `SELECT p.id FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id JOIN edificios e ON e.id = d.edificio_id
         WHERE e.salao_id = $1 AND p.card_posicao = $2 AND p.id <> $3`, [p.salao_id, destino, pontoId]);
      const mudancas = [{ id: pontoId, card_posicao: destino }];
      if (ocupante) mudancas.push({ id: ocupante.id, card_posicao: p.card_posicao });
      for (const m of mudancas) await cx.query('UPDATE pontos SET card_posicao = $2 WHERE id = $1', [m.id, m.card_posicao]);
      return mudancas;
    });
    res.json({ ok: true, alterados });
    notificar('cards', alterados);
  });

  // ------------------------------------------------------------------ comando de saídas
  r.post('/pontos/:id/comando', operador, async (req, res) => {
    const { rows } = await db.query(
      `SELECT p.*, d.nome AS dispositivo FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id WHERE p.id = $1`,
      [req.params.id]
    );
    const p = rows[0];
    exigir(p, 'Ponto não encontrado');
    exigir(p.tipo_io === 'Q' && p.permite_comando, 'Este ponto não permite comando remoto');
    const valorLogico = !!req.body.valor;
    const bruto = p.inverter ? !valorLogico : valorLogico;
    await modbus.comandarSaida(p.dispositivo_id, p.numero, bruto);
    await db.query(
      "INSERT INTO eventos (dispositivo_id, ponto_id, tipo, valor, mensagem, usuario_id) VALUES ($1,$2,'comando',$3,$4,$5)",
      [p.dispositivo_id, p.id, valorLogico,
        `${p.dispositivo} · Q${p.numero}${p.nome ? ` (${p.nome})` : ''}: comando "${valorLogico ? p.texto_ligado : p.texto_desligado}" por ${req.usuario.nome}`,
        req.usuario.id]
    );
    res.json({ ok: true });
    notificar('eventos', {});
  });

  // ------------------------------------------------------------------ eventos / histórico
  r.get('/eventos', async (req, res) => {
    const filtros = [];
    const params = [];
    const add = (sql, v) => { params.push(v); filtros.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.salao_id) add('s.id = ?', req.query.salao_id);
    if (req.query.dispositivo_id) add('ev.dispositivo_id = ?', req.query.dispositivo_id);
    if (req.query.ponto_id) add('ev.ponto_id = ?', req.query.ponto_id);
    if (req.query.tipo) add('ev.tipo = ?', req.query.tipo);
    if (req.query.desde) add('ev.criado_em >= ?', req.query.desde);
    if (req.query.ate) add('ev.criado_em <= ?', req.query.ate);
    if (req.query.pendentes === 'true') filtros.push("ev.tipo = 'alarme' AND NOT ev.reconhecido");
    params.push(Math.min(Number(req.query.limite) || 200, 2000));
    const { rows } = await db.query(
      `SELECT ev.*, d.nome AS dispositivo, e.nome AS edificio, s.nome AS salao, s.id AS salao_id,
              p.tipo_io || p.numero AS endereco, p.categoria, u.nome AS reconhecido_por_nome
         FROM eventos ev
         LEFT JOIN dispositivos d ON d.id = ev.dispositivo_id
         LEFT JOIN edificios e ON e.id = d.edificio_id
         LEFT JOIN saloes s ON s.id = e.salao_id
         LEFT JOIN pontos p ON p.id = ev.ponto_id
         LEFT JOIN usuarios u ON u.id = ev.reconhecido_por
        ${filtros.length ? 'WHERE ' + filtros.join(' AND ') : ''}
        ORDER BY ev.criado_em DESC
        LIMIT $${params.length}`,
      params
    );
    res.json(rows);
  });

  r.post('/eventos/:id/reconhecer', operador, async (req, res) => {
    await db.query(
      'UPDATE eventos SET reconhecido = TRUE, reconhecido_por = $2, reconhecido_em = now() WHERE id = $1 AND NOT reconhecido',
      [req.params.id, req.usuario.id]
    );
    res.json({ ok: true });
    notificar('eventos', {});
  });

  r.post('/eventos/reconhecer-todos', operador, async (req, res) => {
    const { rowCount } = await db.query(
      "UPDATE eventos SET reconhecido = TRUE, reconhecido_por = $1, reconhecido_em = now() WHERE tipo = 'alarme' AND NOT reconhecido",
      [req.usuario.id]
    );
    res.json({ ok: true, quantidade: rowCount });
    notificar('eventos', {});
  });

  // ------------------------------------------------------------------ usuários
  r.get('/usuarios', admin, async (_req, res) => {
    const { rows } = await db.query('SELECT id, nome, login, papel, criado_em FROM usuarios ORDER BY nome');
    res.json(rows);
  });

  r.post('/usuarios', admin, async (req, res) => {
    const { nome, login, senha, papel } = req.body;
    exigir(texto(nome) && texto(login), 'Informe nome e login');
    exigir(senha && senha.length >= 6, 'A senha deve ter pelo menos 6 caracteres');
    const { rows } = await db.query(
      'INSERT INTO usuarios (nome, login, senha_hash, papel) VALUES ($1,$2,$3,$4) RETURNING id, nome, login, papel',
      [texto(nome), texto(login), auth.hashSenha(senha), papel || 'operador']
    );
    res.status(201).json(rows[0]);
  });

  r.put('/usuarios/:id', admin, async (req, res) => {
    const { nome, login, senha, papel } = req.body;
    exigir(texto(nome) && texto(login), 'Informe nome e login');
    if (senha) exigir(senha.length >= 6, 'A senha deve ter pelo menos 6 caracteres');
    await db.query(
      `UPDATE usuarios SET nome = $2, login = $3, papel = $4, senha_hash = COALESCE($5, senha_hash) WHERE id = $1`,
      [req.params.id, texto(nome), texto(login), papel || 'operador', senha ? auth.hashSenha(senha) : null]
    );
    res.json({ ok: true });
  });

  r.delete('/usuarios/:id', admin, async (req, res) => {
    exigir(Number(req.params.id) !== req.usuario.id, 'Você não pode excluir o próprio usuário');
    await db.query('DELETE FROM usuarios WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
  });

  // Troca da própria senha (qualquer perfil)
  r.post('/minha-senha', async (req, res) => {
    const { senha } = req.body;
    exigir(senha && senha.length >= 6, 'A senha deve ter pelo menos 6 caracteres');
    await db.query('UPDATE usuarios SET senha_hash = $2 WHERE id = $1', [req.usuario.id, auth.hashSenha(senha)]);
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ erros
  r.use((err, _req, res, _next) => {
    if (err.code === '23505') return res.status(409).json({ erro: 'Registro duplicado' });
    if (err.code === '23503') return res.status(400).json({ erro: 'Registro relacionado não encontrado' });
    if (err.code === '22P02') return res.status(400).json({ erro: 'Valor inválido' });
    const status = err.status || 500;
    if (status >= 500) console.error('[api]', err);
    res.status(status).json({ erro: status >= 500 ? 'Erro interno' : err.message });
  });

  return r;
};

function numerosMapa(o) {
  return {
    ...o,
    mapa_x: o.mapa_x === null ? null : Number(o.mapa_x),
    mapa_y: o.mapa_y === null ? null : Number(o.mapa_y),
  };
}

function removerImagem(url) {
  if (!url || !url.startsWith('/uploads/')) return;
  fs.unlink(path.join(config.diretorioUploads, path.basename(url)), () => {});
}
