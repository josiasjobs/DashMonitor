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
const backup = require('../backup');
const horarios = require('../horario');
const analogico = require('../analogico');
const cards = require('../cards');
const { travarLocais } = require('../travas');
const layout = require('../layout');
const { usuarioAtual, autorizarComando, telaDoUsuario } = require('../tela-usuario');
const grupos = require('../grupos');
const { validarCamera, validarGatilhosPonto } = require('../cameras/validar');
const { validarGrupoCameras } = require('../cameras/grupos');
const { cameraResponde } = require('../cameras/conexao');
const instalacao = require('../instalacao');
const { podeTela, telasDoCadastro } = require('../telas');

// extensão derivada do tipo MIME (nunca do nome enviado) para evitar servir HTML/SVG
const EXTENSOES = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/jpg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' };
const COMPORTAMENTOS = ['nenhum', 'girar', 'tremer', 'acender', 'pulsar'];

class ErroValidacao extends Error {
  constructor(msg) { super(msg); this.status = 400; }
}
class ErroPermissao extends Error {
  constructor() { super('Permissão insuficiente'); this.status = 403; }
}
const exigir = (cond, msg) => { if (!cond) throw new ErroValidacao(msg); };
const texto = (v) => (v === undefined || v === null ? null : String(v).trim() || null);
/** Duração do pulso de comando em ms (vazio = sem pulso, comando liga/desliga mantido). */
function pulsoMs(v, rotulo) {
  if (v === null || v === undefined || v === '') return null;
  const ms = Math.round(Number(v));
  exigir(Number.isFinite(ms) && ms >= 200 && ms <= 30000, `${rotulo}: o pulso deve ter entre 0,2 e 30 segundos`);
  return ms;
}
// colunas da câmera que podem ir ao navegador (usuário e senha ficam só no servidor)
const COLUNAS_CAMERA = "id, local_id, nome, url, ativo, ordem, senha IS NOT NULL AND senha <> '' AS tem_senha";
const posicao = (v) => (v === null || v === undefined || v === '' ? null : Math.min(100, Math.max(0, Number(v))));
/** Posição de card vinda da API: inteiro (número ou texto só com dígitos); qualquer outra coisa é recusada. */
function posicaoCard(v) {
  const n = typeof v === 'number' || (typeof v === 'string' && /^\d+$/.test(v)) ? Number(v) : NaN;
  exigir(Number.isInteger(n), 'Posição inválida para este card');
  return n;
}
/** Comandos liberados ao usuário (só o Monitor tem lista); o que não for id de comando existente é ignorado. */
async function salvarComandosDoUsuario(cx, usuarioId, papel, comandos) {
  await cx.query('DELETE FROM usuario_comandos WHERE usuario_id = $1', [usuarioId]);
  const ids = papel === 'visualizador' && Array.isArray(comandos)
    ? comandos.filter((c) => Number.isInteger(c) && c > 0 && c <= 2147483647) : [];
  const { rows } = await cx.query(
    'INSERT INTO usuario_comandos (usuario_id, comando_id) SELECT $1, id FROM comandos WHERE id = ANY($2::int[]) RETURNING comando_id',
    [usuarioId, ids]);
  return rows.map((x) => x.comando_id);
}

module.exports = function criarApi({ modbus, notificar, cameras }) {
  const r = express.Router();
  const admin = auth.exigirPapel('admin');

  // ------------------------------------------------------------------ autenticação
  // primeiro acesso (sem login): só funciona enquanto não existe nenhum usuário
  r.get('/instalacao', async (_req, res) => res.json({ pendente: await instalacao.pendente() }));
  r.post('/instalacao', async (req, res) => auth.abrirSessao(res, await instalacao.instalar(req.body)));
  r.post('/login', auth.login);
  r.post('/logout', auth.logout);
  r.use(auth.exigirLogin);
  // Monitor (papel 'visualizador'): só o que as telas de monitoramento usam (estado, sessão, arrumação dos próprios cards e
  // comandos liberados). Todo o resto — eventos, detalhes de CLP, troca de senha etc. — responde 403, mesmo chamando a API direto.
  const ROTAS_VISUALIZADOR = new Set(['GET /me', 'GET /estado']);
  // rotas com id: cada uma confere a permissão (o ponto está num grupo, a tela Painel, o comando liberado)
  const ROTAS_VISUALIZADOR_COM_ID = [/^GET \/pontos\/\d+\/historico$/, /^PUT \/layout\/\d+$/, /^POST \/comandos\/\d+\/acionar$/];
  r.use((req, res, next) => {
    const rota = `${req.method} ${req.path}`;
    if (req.usuario.papel === 'visualizador' && !ROTAS_VISUALIZADOR.has(rota) && !ROTAS_VISUALIZADOR_COM_ID.some((re) => re.test(rota))) {
      return res.status(403).json({ erro: 'Permissão insuficiente' });
    }
    next();
  });
  r.get('/me', (req, res) => res.json(req.usuario));

  // ------------------------------------------------------------------ visão geral
  r.get('/estado', async (req, res) => {
    const [locais, edificios, dispositivos, pontos, alarmes, comandos, categorias, listaCameras, gatilhos, listaGrupos, gruposCamera] = await Promise.all([
      db.query('SELECT * FROM locais ORDER BY nome'),
      db.query('SELECT * FROM edificios ORDER BY nome'),
      // "monitorando": o CLP está sendo coletado (ele e o local dele estão ativos)
      db.query(`SELECT d.id, d.edificio_id, d.nome, d.modelo, host(d.ip) AS ip, d.porta, d.unit_id, d.intervalo_ms, d.expansoes,
                       d.ativo, d.ativo AND s.ativo AS monitorando, d.online, d.ultimo_contato, d.ultimo_erro, d.mapa_x, d.mapa_y
                  FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id JOIN locais s ON s.id = e.local_id
                 ORDER BY d.nome`),
      db.query('SELECT * FROM pontos ORDER BY dispositivo_id, tipo_io, numero'),
      db.query("SELECT count(*)::int AS n FROM eventos WHERE tipo = 'alarme' AND NOT reconhecido"),
      db.query('SELECT * FROM comandos ORDER BY dispositivo_id, ordem, id'),
      db.query("SELECT * FROM categorias ORDER BY chave = 'generico', id"),
      db.query(`SELECT ${COLUNAS_CAMERA} FROM cameras ORDER BY ordem, nome, id`), // sem usuário/senha
      db.query('SELECT * FROM camera_gatilhos ORDER BY id'),
      db.query('SELECT id, dispositivo_id, nome, tipo, card_posicao FROM grupos_grafico ORDER BY id'),
      db.query(`SELECT g.id, g.local_id, g.nome,
                       coalesce(array_agg(i.camera_id ORDER BY i.id) FILTER (WHERE i.id IS NOT NULL), '{}') AS cameras
                  FROM grupos_camera g LEFT JOIN grupos_camera_itens i ON i.grupo_id = g.id
                 GROUP BY g.id ORDER BY g.id`),
    ]);
    const usuario = await usuarioAtual(db, req.usuario.id);
    // usuário excluído com a sessão ainda válida: nenhum comando nem arrumação própria
    const tela = await telaDoUsuario(db, usuario || { id: req.usuario.id, papel: 'visualizador' });
    res.json({
      ...tela,
      categorias: categorias.rows,
      locais: locais.rows,
      edificios: edificios.rows,
      dispositivos: dispositivos.rows.map(numerosMapa),
      pontos: pontos.rows.map(numerosMapa),
      comandos: comandos.rows,
      cameras: listaCameras.rows,
      camera_gatilhos: gatilhos.rows,
      grupos: listaGrupos.rows,
      grupos_camera: gruposCamera.rows,
      alarmes_pendentes: alarmes.rows[0].n,
      servidor_hora: new Date().toISOString(),
    });
  });

  // ------------------------------------------------------------------ locais
  r.post('/locais', admin, async (req, res) => {
    const nome = texto(req.body.nome);
    exigir(nome, 'Informe o nome do local');
    const { rows } = await db.query('INSERT INTO locais (nome, endereco) VALUES ($1, $2) RETURNING *', [nome, texto(req.body.endereco)]);
    res.status(201).json(rows[0]);
    notificar('config', {});
  });

  r.put('/locais/:id', admin, async (req, res) => {
    const nome = texto(req.body.nome);
    exigir(nome, 'Informe o nome do local');
    const { rows } = await db.query('UPDATE locais SET nome = $2, endereco = $3 WHERE id = $1 RETURNING *', [req.params.id, nome, texto(req.body.endereco)]);
    exigir(rows[0], 'Local não encontrado');
    res.json(rows[0]);
    notificar('config', {});
  });

  // Ativa/desativa o monitoramento do local: desativado, a coleta de todos os CLPs dele para
  // (cadastro, mapa e histórico são mantidos; comandos de saída ficam indisponíveis).
  r.put('/locais/:id/ativo', admin, async (req, res) => {
    exigir(typeof req.body.ativo === 'boolean', 'Informe ativo: true ou false');
    const { rows } = await db.query('UPDATE locais SET ativo = $2 WHERE id = $1 RETURNING *', [req.params.id, req.body.ativo]);
    exigir(rows[0], 'Local não encontrado');
    await modbus.recarregar();
    console.log(`[dashmonitor] Monitoramento do local "${rows[0].nome}" ${rows[0].ativo ? 'ativado' : 'desativado'} por ${req.usuario.login}`);
    res.json(rows[0]);
    notificar('config', {});
  });

  r.delete('/locais/:id', admin, async (req, res) => {
    const { rows } = await db.query('DELETE FROM locais WHERE id = $1 RETURNING imagem_mapa', [req.params.id]);
    if (rows[0]) removerImagem(rows[0].imagem_mapa);
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  function lerPosicoes(json) {
    if (!json) return [];
    let lista;
    try { lista = JSON.parse(json); } catch { lista = null; }
    exigir(Array.isArray(lista) && lista.every((p) => ['dispositivo', 'ponto'].includes(p?.tipo) && Number.isInteger(p.id)
      && Number.isFinite(p.x) && Number.isFinite(p.y)), 'Posições do mapa inválidas');
    return lista.map((p) => ({ tipo: p.tipo, id: p.id, x: posicao(p.x), y: posicao(p.y) }));
  }

  const upload = multer({
    storage: multer.diskStorage({
      destination: config.diretorioUploads,
      filename: (_req, file, cb) => cb(null, `mapa-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${EXTENSOES[file.mimetype] || '.bin'}`),
    }),
    limits: { fileSize: 15 * 1024 * 1024 },
    fileFilter: (_req, file, cb) => cb(null, /^image\/(png|jpe?g|webp|gif)$/.test(file.mimetype)),
  });

  r.post('/locais/:id/imagem', admin, upload.single('imagem'), async (req, res) => {
    exigir(req.file, 'Envie uma imagem PNG, JPG, WEBP ou GIF (máx. 15 MB)');
    const url = `/uploads/${req.file.filename}`;
    let ant;
    try {
      // `posicoes`: marcadores que acompanham o giro/recorte da imagem em uso; gravados junto com ela
      const posicoes = lerPosicoes(req.body.posicoes);
      ant = await db.transacao(async (cx) => {
        const { rows } = await cx.query('SELECT imagem_mapa FROM locais WHERE id = $1 FOR UPDATE', [req.params.id]);
        exigir(rows[0], 'Local não encontrado');
        await cx.query('UPDATE locais SET imagem_mapa = $2 WHERE id = $1', [req.params.id, url]);
        for (const p of posicoes) {
          const tabela = p.tipo === 'dispositivo' ? 'dispositivos' : 'pontos';
          await cx.query(`UPDATE ${tabela} SET mapa_x = $2, mapa_y = $3 WHERE id = $1
              AND ${p.tipo === 'dispositivo' ? 'edificio_id' : 'dispositivo_id'} IN (
                SELECT ${p.tipo === 'dispositivo' ? 'e.id FROM edificios e' : 'd.id FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id'}
                 WHERE e.local_id = $4)`, [p.id, p.x, p.y, req.params.id]);
        }
        return rows;
      });
    } catch (err) {
      fs.unlink(req.file.path, () => {});
      throw err;
    }
    removerImagem(ant[0].imagem_mapa);
    res.json({ imagem_mapa: url });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ edifícios
  r.post('/edificios', admin, async (req, res) => {
    const { local_id } = req.body;
    const nome = texto(req.body.nome);
    exigir(local_id && nome, 'Informe o local e o nome do edifício');
    const { rows } = await db.query(
      'INSERT INTO edificios (local_id, nome, tipo, descricao) VALUES ($1, $2, $3, $4) RETURNING *',
      [local_id, nome, texto(req.body.tipo) || 'outro', texto(req.body.descricao)]
    );
    res.status(201).json(rows[0]);
    notificar('config', {});
  });

  r.put('/edificios/:id', admin, async (req, res) => {
    const nome = texto(req.body.nome);
    exigir(nome && req.body.local_id, 'Informe o local e o nome do edifício');
    const rows = await db.transacao(async (cx) => {
      const origem = await localDoEdificio(cx, req.params.id);
      await travarLocais(cx, origem, req.body.local_id);
      const r2 = await cx.query(
        'UPDATE edificios SET local_id = $2, nome = $3, tipo = $4, descricao = $5 WHERE id = $1 RETURNING *',
        [req.params.id, req.body.local_id, nome, texto(req.body.tipo) || 'outro', texto(req.body.descricao)]
      );
      exigir(r2.rows[0], 'Edifício não encontrado');
      // se o edifício mudou de local, os cards dos pontos dele podem colidir com os do local de destino
      await acomodarCards(cx, r2.rows[0].local_id);
      // no local de origem, as células que ele ocupava vão para quem estava sem posição
      if (origem !== r2.rows[0].local_id) await acomodarCards(cx, origem);
      return r2.rows;
    });
    await modbus.recarregar(); // o local de destino pode estar com o monitoramento desativado
    res.json(rows[0]);
    notificar('config', {});
  });

  r.delete('/edificios/:id', admin, async (req, res) => {
    await db.transacao(async (cx) => {
      const localId = await localDoEdificio(cx, req.params.id);
      await travarLocais(cx, localId);
      await cx.query('DELETE FROM edificios WHERE id = $1', [req.params.id]);
      if (localId) await acomodarCards(cx, localId);
    });
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ dispositivos (CLP LOGO!)
  function validarDispositivo(b) {
    const nome = texto(b.nome);
    exigir(nome, 'Informe o nome do dispositivo');
    exigir(b.edificio_id, 'Selecione o edifício');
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

  const localDoEdificio = async (cx, id) =>
    (await cx.query('SELECT local_id FROM edificios WHERE id = $1', [id])).rows[0]?.local_id;
  const localDoDispositivo = async (cx, id) => (await cx.query(
    'SELECT e.local_id FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id WHERE d.id = $1', [id])).rows[0]?.local_id;

  /** Itens (pontos marcados como card e grupos de gráficos) do local, no formato de src/cards.js. */
  async function itensDoLocal(cx, localId) {
    const { rows: pts } = await cx.query(
      `SELECT p.id, p.card_posicao FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id
       JOIN edificios e ON e.id = d.edificio_id WHERE e.local_id = $1 AND p.card AND p.monitorar AND p.grupo_id IS NULL`, [localId]);
    const { rows: grs } = await cx.query(
      `SELECT g.id, g.card_posicao FROM grupos_grafico g JOIN dispositivos d ON d.id = g.dispositivo_id
       JOIN edificios e ON e.id = d.edificio_id WHERE e.local_id = $1`, [localId]);
    return [
      ...pts.map((p) => ({ id: `p${p.id}`, posicao: p.card_posicao, tamanho: 1 })),
      ...grs.map((g) => ({ id: `g${g.id}`, posicao: g.card_posicao, tamanho: 2 })),
    ];
  }

  /** Grava posições `{ id: 'p12' | 'g3', posicao }` da arrumação padrão. */
  async function gravarPosicoes(cx, lista) {
    for (const { id, posicao } of lista) {
      const tabela = id[0] === 'g' ? 'grupos_grafico' : 'pontos';
      await cx.query(`UPDATE ${tabela} SET card_posicao = $2 WHERE id = $1`, [Number(id.slice(1)), posicao]);
    }
  }

  /**
   * Garante que a arrumação padrão do local (pontos e grupos) tenha posições válidas e sem sobreposição e dá posição a quem
   * ainda não tem: esquerda 1–5 primeiro, depois direita 1–5. Quem não couber fica sem posição.
   */
  async function acomodarCards(cx, localId) {
    await cx.query('SELECT id FROM locais WHERE id = $1 FOR UPDATE', [localId]); // serializa alterações no local
    const itens = await itensDoLocal(cx, localId);
    const { atribuicoes } = cards.acomodar(itens);
    await gravarPosicoes(cx, atribuicoes);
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
    const { rows: [s] } = await cx.query(
      'SELECT e.local_id FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id WHERE d.id = $1', [dispositivoId]);
    const camerasDoLocal = new Set((await cx.query('SELECT id FROM cameras WHERE local_id = $1', [s.local_id])).rows.map((c) => c.id));
    const chavesCategoria = new Set((await cx.query('SELECT chave FROM categorias')).rows.map((c) => c.chave));
    for (const [tipo, numero] of lista) {
      const p = pontos.find((x) => x.tipo_io === tipo && Number(x.numero) === numero) || {};
      const categoria = chavesCategoria.has(p.categoria) ? p.categoria : 'generico';
      const alarme = ['nunca', 'ligado', 'desligado'].includes(p.alarme_quando) ? p.alarme_quando : 'nunca';
      let horario = null;
      if (p.horario_ativo || p.horario) {
        try { horario = horarios.normalizar(p.horario, `${tipo}${numero}`); } catch (e) { throw new ErroValidacao(e.message); }
      }
      exigir(!p.horario_ativo || horario.faixas.length > 0, `${tipo}${numero}: adicione pelo menos uma faixa de horário`);
      const { rows } = await cx.query(
        `INSERT INTO pontos (dispositivo_id, tipo_io, numero, nome, categoria, monitorar, inverter, alarme_quando,
                             permite_comando, texto_ligado, texto_desligado, critico, pulso_ms, horario_ativo, horario, card)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$13,$14,$15,$16::jsonb,$12)
         ON CONFLICT (dispositivo_id, tipo_io, numero) DO UPDATE SET
           nome = EXCLUDED.nome, categoria = EXCLUDED.categoria, monitorar = EXCLUDED.monitorar,
           inverter = EXCLUDED.inverter, alarme_quando = EXCLUDED.alarme_quando,
           permite_comando = EXCLUDED.permite_comando, texto_ligado = EXCLUDED.texto_ligado,
           texto_desligado = EXCLUDED.texto_desligado, critico = EXCLUDED.critico, pulso_ms = EXCLUDED.pulso_ms,
           horario_ativo = EXCLUDED.horario_ativo, horario = EXCLUDED.horario,
           fora_horario = CASE WHEN EXCLUDED.horario_ativo THEN pontos.fora_horario ELSE FALSE END,
           -- card só para pontos monitorados e marcados; a posição existente é mantida
           card = EXCLUDED.card,
           card_posicao = CASE WHEN EXCLUDED.card THEN pontos.card_posicao ELSE NULL END,
           -- se a lógica mudou, o status é recalculado na próxima leitura
           valor = CASE WHEN pontos.inverter <> EXCLUDED.inverter OR NOT EXCLUDED.monitorar THEN NULL ELSE pontos.valor END,
           em_alarme = CASE WHEN pontos.alarme_quando <> EXCLUDED.alarme_quando OR pontos.inverter <> EXCLUDED.inverter
                              OR NOT EXCLUDED.monitorar THEN FALSE ELSE pontos.em_alarme END
         RETURNING id`,
        [dispositivoId, tipo, numero, texto(p.nome), categoria, !!p.monitorar, !!p.inverter, alarme,
          tipo === 'Q' && !!p.permite_comando, texto(p.texto_ligado) || 'Ligado', texto(p.texto_desligado) || 'Desligado',
          !!(p.card && p.monitorar), alarme !== 'nunca' && !!p.critico, tipo === 'Q' && p.permite_comando ? pulsoMs(p.pulso_ms, `Q${numero}`) : null,
          !!p.horario_ativo, horario ? JSON.stringify(horario) : null]
      );
      if (Array.isArray(p.gatilhos)) await salvarGatilhosPonto(cx, rows[0].id, `${tipo}${numero}`, p.gatilhos, camerasDoLocal);
    }
    // entradas analógicas (AI): as que não vieram no formulário são removidas do CLP
    const analogicas = (Array.isArray(pontos) ? pontos : []).filter((x) => x.tipo_io === 'AI');
    const numerosAI = new Set();
    for (const p of analogicas) {
      const numero = Number(p.numero);
      const rotulo = `AI${p.numero}`;
      exigir(Number.isInteger(numero) && numero >= 1 && numero <= LOGO.MAX_AI, `${rotulo}: use AI1 a AI${LOGO.MAX_AI}`);
      exigir(!numerosAI.has(numero), `${rotulo}: ponto repetido`);
      numerosAI.add(numero);
      const a = analogico.validar(p, rotulo, exigir);
      const categoria = chavesCategoria.has(p.categoria) ? p.categoria : 'generico';
      let horario = null;
      if (p.horario_ativo || p.horario) {
        try { horario = horarios.normalizar(p.horario, rotulo); } catch (e) { throw new ErroValidacao(e.message); }
      }
      exigir(!p.horario_ativo || horario.faixas.length > 0, `${rotulo}: adicione pelo menos uma faixa de horário`);
      await cx.query(
        `INSERT INTO pontos (dispositivo_id, tipo_io, numero, nome, categoria, monitorar, alarme_quando, critico,
                             horario_ativo, horario, ganho, offset_valor, unidade, casas, alarme_alto, alarme_baixo, histerese, escala_min, escala_max, card)
         VALUES ($1,'AI',$2,$3,$4,$5,'nunca',$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$17,$18,$16)
         ON CONFLICT (dispositivo_id, tipo_io, numero) DO UPDATE SET
           nome = EXCLUDED.nome, categoria = EXCLUDED.categoria, monitorar = EXCLUDED.monitorar, critico = EXCLUDED.critico,
           horario_ativo = EXCLUDED.horario_ativo, horario = EXCLUDED.horario,
           fora_horario = CASE WHEN EXCLUDED.horario_ativo THEN pontos.fora_horario ELSE FALSE END,
           ganho = EXCLUDED.ganho, offset_valor = EXCLUDED.offset_valor, unidade = EXCLUDED.unidade, casas = EXCLUDED.casas,
           alarme_alto = EXCLUDED.alarme_alto, alarme_baixo = EXCLUDED.alarme_baixo, histerese = EXCLUDED.histerese,
           escala_min = EXCLUDED.escala_min, escala_max = EXCLUDED.escala_max,
           card = EXCLUDED.card AND pontos.grupo_id IS NULL, -- ponto de grupo não é card avulso
           card_posicao = CASE WHEN EXCLUDED.card AND pontos.grupo_id IS NULL THEN pontos.card_posicao ELSE NULL END,
           -- se a escala ou os limites mudaram, valor e alarme são recalculados na próxima leitura
           valor_num = CASE WHEN NOT EXCLUDED.monitorar OR pontos.ganho IS DISTINCT FROM EXCLUDED.ganho
                              OR pontos.offset_valor IS DISTINCT FROM EXCLUDED.offset_valor OR pontos.casas IS DISTINCT FROM EXCLUDED.casas
                              OR pontos.alarme_alto IS DISTINCT FROM EXCLUDED.alarme_alto OR pontos.alarme_baixo IS DISTINCT FROM EXCLUDED.alarme_baixo
                              OR pontos.histerese IS DISTINCT FROM EXCLUDED.histerese THEN NULL ELSE pontos.valor_num END,
           valor_bruto = CASE WHEN NOT EXCLUDED.monitorar OR pontos.ganho IS DISTINCT FROM EXCLUDED.ganho
                              OR pontos.offset_valor IS DISTINCT FROM EXCLUDED.offset_valor OR pontos.casas IS DISTINCT FROM EXCLUDED.casas
                              OR pontos.alarme_alto IS DISTINCT FROM EXCLUDED.alarme_alto OR pontos.alarme_baixo IS DISTINCT FROM EXCLUDED.alarme_baixo
                              OR pontos.histerese IS DISTINCT FROM EXCLUDED.histerese THEN NULL ELSE pontos.valor_bruto END,
           em_alarme = CASE WHEN NOT EXCLUDED.monitorar OR pontos.ganho IS DISTINCT FROM EXCLUDED.ganho
                              OR pontos.offset_valor IS DISTINCT FROM EXCLUDED.offset_valor OR pontos.casas IS DISTINCT FROM EXCLUDED.casas
                              OR pontos.alarme_alto IS DISTINCT FROM EXCLUDED.alarme_alto OR pontos.alarme_baixo IS DISTINCT FROM EXCLUDED.alarme_baixo
                              OR pontos.histerese IS DISTINCT FROM EXCLUDED.histerese THEN FALSE ELSE pontos.em_alarme END`,
        [dispositivoId, numero, texto(p.nome), categoria, !!p.monitorar,
          (a.alarme_alto !== null || a.alarme_baixo !== null) && !!p.critico, !!p.horario_ativo,
          horario ? JSON.stringify(horario) : null, a.ganho, a.offset_valor, a.unidade, a.casas,
          a.alarme_alto, a.alarme_baixo, a.histerese, !!(p.card && p.monitorar), a.escala_min, a.escala_max]
      );
    }
    await cx.query(
      "DELETE FROM pontos WHERE dispositivo_id = $1 AND tipo_io = 'AI' AND NOT (numero = ANY($2::int[]))",
      [dispositivoId, [...numerosAI]]
    );
    await acomodarCards(cx, s.local_id);
  }

  /**
   * Câmeras que o ponto abre na Tela do mapa (lista completa vinda do formulário do CLP). Atualiza pelo camera_id,
   * insere as novas e apaga as que saíram — os ids se mantêm (o ✕ dado na Tela do mapa continua valendo).
   */
  async function salvarGatilhosPonto(cx, pontoId, rotulo, lista, camerasDoLocal) {
    const gatilhos = validarGatilhosPonto(lista, rotulo, exigir);
    for (const g of gatilhos) {
      exigir(camerasDoLocal.has(g.camera_id), `${rotulo}: a câmera escolhida é de outro local`);
      const { rowCount } = await cx.query(
        'UPDATE camera_gatilhos SET canto = $3, tamanho = $4, manter_s = $5, quando = $6 WHERE ponto_id = $1 AND camera_id = $2',
        [pontoId, g.camera_id, g.canto, g.tamanho, g.manter_s, g.quando]);
      if (!rowCount) {
        await cx.query('INSERT INTO camera_gatilhos (camera_id, ponto_id, canto, tamanho, manter_s, quando) VALUES ($1,$2,$3,$4,$5,$6)',
          [g.camera_id, pontoId, g.canto, g.tamanho, g.manter_s, g.quando]);
      }
    }
    await cx.query('DELETE FROM camera_gatilhos WHERE ponto_id = $1 AND NOT (camera_id = ANY($2::int[]))',
      [pontoId, gatilhos.map((g) => g.camera_id)]);
  }

  /**
   * Grava os comandos de rede do CLP (lista completa vinda do formulário): atualiza os existentes pelo id,
   * cria os novos e remove os que saíram — assim o histórico continua ligado aos comandos mantidos.
   */
  async function salvarComandos(cx, dispositivoId, comandos) {
    if (!Array.isArray(comandos)) return; // cliente antigo: não mexe nos comandos
    const usados = new Set();
    const manter = [];
    for (const [i, c] of comandos.entries()) {
      const nome = texto(c.nome);
      exigir(nome, `Comando ${i + 1}: informe o nome`);
      const end = LOGO.enderecoComando(c.endereco);
      exigir(end, `Comando "${nome}": endereço inválido. Use V<byte>.<bit> (ex.: V0.0, até V850.7) ou M<n> (M1–M64)`);
      exigir(!usados.has(end.texto), `O endereço ${end.texto} está em mais de um comando`);
      usados.add(end.texto);
      const ni = c.ni === '' || c.ni === null || c.ni === undefined ? null : Number(c.ni);
      exigir(ni === null || (Number.isInteger(ni) && ni >= 1 && ni <= 64), `Comando "${nome}": NI deve ser de 1 a 64`);
      const valores = [nome, ni, end.texto, pulsoMs(c.pulso_ms, `Comando "${nome}"`), i];
      if (c.id) {
        const { rows } = await cx.query(
          'UPDATE comandos SET nome = $3, ni = $4, endereco = $5, pulso_ms = $6, ordem = $7 WHERE id = $1 AND dispositivo_id = $2 RETURNING id',
          [c.id, dispositivoId, ...valores]);
        if (rows[0]) { manter.push(rows[0].id); continue; }
      }
      const { rows } = await cx.query(
        'INSERT INTO comandos (dispositivo_id, nome, ni, endereco, pulso_ms, ordem) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [dispositivoId, ...valores]);
      manter.push(rows[0].id);
    }
    await cx.query('DELETE FROM comandos WHERE dispositivo_id = $1 AND NOT (id = ANY($2::int[]))', [dispositivoId, manter]);
  }

  r.get('/dispositivos/:id', async (req, res) => {
    const { rows } = await db.query(
      `SELECT id, edificio_id, nome, modelo, host(ip) AS ip, porta, unit_id, intervalo_ms, expansoes, ativo, online,
              ultimo_contato, ultimo_erro, mapa_x, mapa_y FROM dispositivos WHERE id = $1`, [req.params.id]);
    exigir(rows[0], 'Dispositivo não encontrado');
    const pontos = await db.query('SELECT * FROM pontos WHERE dispositivo_id = $1 ORDER BY tipo_io, numero', [req.params.id]);
    const comandos = await db.query('SELECT * FROM comandos WHERE dispositivo_id = $1 ORDER BY ordem, id', [req.params.id]);
    res.json({ ...numerosMapa(rows[0]), pontos: pontos.rows.map(numerosMapa), comandos: comandos.rows });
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
      await salvarComandos(cx, rows[0].id, req.body.comandos);
      return rows[0];
    });
    await modbus.recarregar();
    res.status(201).json(novo);
    notificar('config', {});
  });

  r.put('/dispositivos/:id', admin, async (req, res) => {
    const d = validarDispositivo(req.body);
    await db.transacao(async (cx) => {
      const origem = await localDoDispositivo(cx, req.params.id);
      await travarLocais(cx, origem, await localDoEdificio(cx, d.edificio_id));
      const { rowCount } = await cx.query(
        `UPDATE dispositivos SET edificio_id=$2, nome=$3, modelo=$4, ip=$5, porta=$6, unit_id=$7, intervalo_ms=$8, ativo=$9, expansoes=$10
         WHERE id = $1`,
        [req.params.id, d.edificio_id, d.nome, d.modelo, d.ip, d.porta, d.unit_id, d.intervalo_ms, d.ativo, d.expansoes]
      );
      exigir(rowCount, 'Dispositivo não encontrado');
      await salvarPontos(cx, req.params.id, d.expansoes, req.body.pontos);
      await salvarComandos(cx, req.params.id, req.body.comandos);
      // mudou de local: rearruma também o de origem (o de destino já foi em salvarPontos)
      if (origem !== await localDoDispositivo(cx, req.params.id)) await acomodarCards(cx, origem);
    });
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  r.delete('/dispositivos/:id', admin, async (req, res) => {
    await db.transacao(async (cx) => {
      const localId = await localDoDispositivo(cx, req.params.id);
      await travarLocais(cx, localId);
      await cx.query('DELETE FROM dispositivos WHERE id = $1', [req.params.id]);
      if (localId) await acomodarCards(cx, localId);
    });
    await modbus.recarregar();
    res.json({ ok: true });
    notificar('config', {});
  });

  // Testa a comunicação com um CLP antes de salvar (lê I1..I8 e Q1..Q4 uma vez)
  r.post('/testar-conexao', admin, async (req, res) => {
    const ip = texto(req.body.ip);
    exigir(ip && net.isIP(ip), 'IP inválido');
    const porta = Number(req.body.porta) || LOGO.PORTA_PADRAO;
    const unitId = Number(req.body.unit_id ?? 1);
    const inicio = Date.now();
    // O LOGO! pode aceitar só um cliente Modbus por vez: uma 2ª conexão abre o TCP mas não recebe
    // resposta (timeout). Se o CLP já está sendo coletado, lê pela conexão do próprio coletor.
    const coletor = modbus.coletorDoEndereco(ip, porta);
    if (coletor) {
      try {
        const leitura = await coletor.lerAvulso(unitId, req.body.expansoes);
        return res.json({ ok: true, tempo_ms: Date.now() - inicio, via_coletor: true, ...leitura });
      } catch (e) {
        return res.json({ ok: false, ...descreverFalha(e, ip, porta) });
      }
    }
    const client = new ModbusRTU();
    try {
      await client.connectTCP(ip, { port: porta });
      client.setID(unitId);
      client.setTimeout(config.modbusTimeoutMs);
      const leitura = await LOGO.lerTudo(client, req.body.expansoes);
      res.json({ ok: true, tempo_ms: Date.now() - inicio, ...leitura });
    } catch (e) {
      const falha = descreverFalha(e, ip, porta);
      // porta recusada: o CLP está no ar mas não tem Modbus aí; procura em quais portas comuns ele responde
      if (falha.codigo === 'recusada') falha.porta_detectada = await detectarPortaModbus(ip, unitId, porta);
      res.json({ ok: false, ...falha });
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
  // Cada usuário arruma os próprios cards: 'mover', 'colocar' ou 'remover'; regras em src/layout.js. A arrumação padrão
  // (card_posicao) não muda por aqui.
  r.put('/layout/:localId', async (req, res) => {
    const localId = Number(req.params.localId);
    const cardsDoLocal = await db.transacao(async (cx) => {
      const usuario = await usuarioAtual(cx, req.usuario.id, true);
      if (!usuario || !podeTela(usuario, 'mapa')) throw new ErroPermissao();
      const { acao, chave, posicao: destino } = req.body || {};
      exigir(layout.chaveValida(chave), 'Item inválido');
      const operacao = { acao, chave, posicao: acao === 'remover' ? undefined : posicaoCard(destino) };
      const tela = await telaDoUsuario(cx, usuario);
      exigir(Object.hasOwn(tela.tela_itens, localId), 'Local não encontrado');
      const r2 = layout.aplicar(tela.tela_cards[localId], operacao, new Set(tela.tela_itens[localId]));
      exigir(r2.ok, r2.erro);
      await cx.query(
        `INSERT INTO usuario_layouts (usuario_id, local_id, cards) VALUES ($1, $2, $3::jsonb)
         ON CONFLICT (usuario_id, local_id) DO UPDATE SET cards = EXCLUDED.cards`,
        [usuario.id, localId, JSON.stringify(r2.cards)]);
      return r2.cards;
    });
    res.json({ ok: true, cards: cardsDoLocal });
    notificar('layout', { usuario_id: req.usuario.id });
  });

  // ------------------------------------------------------------------ grupos de gráficos (card duplo da Tela do mapa)
  async function salvarGrupo(grupoId, dispositivoId, corpo) {
    return db.transacao(async (cx) => {
      const { rows: [d] } = await cx.query(
        'SELECT d.id, e.local_id FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id WHERE d.id = $1', [dispositivoId]);
      exigir(d, 'Dispositivo não encontrado');
      await cx.query('SELECT id FROM locais WHERE id = $1 FOR UPDATE', [d.local_id]);
      const { rows: ai } = await cx.query(
        "SELECT id, dispositivo_id, grupo_id FROM pontos WHERE dispositivo_id = $1 AND tipo_io = 'AI' AND monitorar", [dispositivoId]);
      const { erro, valor } = grupos.validarGrupo(corpo, ai, dispositivoId);
      exigir(!erro, erro);
      for (const id of valor.pontoIds) {
        const g = ai.find((p) => p.id === id).grupo_id;
        exigir(g === null || g === grupoId, 'Ponto já está em outro grupo');
      }
      let grupo;
      if (grupoId === null) {
        ({ rows: [grupo] } = await cx.query(
          'INSERT INTO grupos_grafico (dispositivo_id, nome, tipo) VALUES ($1, $2, $3) RETURNING id, dispositivo_id, nome, tipo, card_posicao',
          [dispositivoId, valor.nome, valor.tipo]));
      } else {
        ({ rows: [grupo] } = await cx.query(
          'UPDATE grupos_grafico SET nome = $2, tipo = $3 WHERE id = $1 RETURNING id, dispositivo_id, nome, tipo, card_posicao',
          [grupoId, valor.nome, valor.tipo]));
        exigir(grupo, 'Grupo não encontrado'); // excluído por outra sessão entre a leitura e a gravação
        await cx.query('UPDATE pontos SET grupo_id = NULL, grupo_ordem = 0 WHERE grupo_id = $1', [grupoId]);
      }
      for (const [ordem, id] of valor.pontoIds.entries()) {
        // ponto de grupo deixa de ser card avulso
        await cx.query('UPDATE pontos SET grupo_id = $1, grupo_ordem = $2, card = FALSE, card_posicao = NULL WHERE id = $3', [grupo.id, ordem, id]);
      }
      await acomodarCards(cx, d.local_id);
      return (await cx.query('SELECT id, dispositivo_id, nome, tipo, card_posicao FROM grupos_grafico WHERE id = $1', [grupo.id])).rows[0];
    });
  }

  r.post('/grupos-grafico', admin, async (req, res) => {
    const dispositivoId = Number(req.body.dispositivo_id);
    exigir(Number.isInteger(dispositivoId), 'Informe o dispositivo');
    const grupo = await salvarGrupo(null, dispositivoId, req.body);
    res.status(201).json(grupo);
    notificar('config', {});
  });

  r.put('/grupos-grafico/:id', admin, async (req, res) => {
    const { rows: [g] } = await db.query('SELECT id, dispositivo_id FROM grupos_grafico WHERE id = $1', [req.params.id]);
    exigir(g, 'Grupo não encontrado');
    const grupo = await salvarGrupo(g.id, g.dispositivo_id, req.body);
    res.json(grupo);
    notificar('config', {});
  });

  r.delete('/grupos-grafico/:id', admin, async (req, res) => {
    await db.transacao(async (cx) => {
      const { rows: [g] } = await cx.query('SELECT dispositivo_id FROM grupos_grafico WHERE id = $1', [req.params.id]);
      exigir(g, 'Grupo não encontrado');
      const localId = await localDoDispositivo(cx, g.dispositivo_id);
      await travarLocais(cx, localId);
      await cx.query('DELETE FROM grupos_grafico WHERE id = $1', [req.params.id]);
      await acomodarCards(cx, localId);
    });
    res.json({ ok: true });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ histórico dos pontos analógicos
  // o admin lê qualquer AI; o visualizador (TV da Tela do mapa) só os pontos que estão num grupo de gráficos
  const historicoPermitido = async (req, res, next) => {
    if (req.usuario.papel !== 'visualizador') return admin(req, res, next);
    if (!podeTela(req.usuario, 'mapa')) return res.status(403).json({ erro: 'Permissão insuficiente' });
    const { rows: [p] } = await db.query('SELECT grupo_id FROM pontos WHERE id = $1', [req.params.id]);
    if (!p?.grupo_id) return res.status(403).json({ erro: 'Permissão insuficiente' });
    next();
  };
  r.get('/pontos/:id/historico', historicoPermitido, async (req, res) => {
    const { rows } = await db.query(
      'SELECT id, tipo_io, unidade, casas, alarme_alto, alarme_baixo FROM pontos WHERE id = $1', [req.params.id]);
    const p = rows[0];
    exigir(p, 'Ponto não encontrado');
    exigir(p.tipo_io === 'AI', 'Só pontos analógicos têm histórico');
    const segundos = analogico.periodoParaSegundos(req.query.periodo);
    exigir(segundos, 'Período inválido (use 1h, 6h, 24h, 7d ou 30d)');
    // média por faixas de tempo iguais: no máximo ~600 pontos, qualquer que seja o período
    const faixa = Math.max(1, Math.ceil(segundos / 600));
    const { rows: amostras } = await db.query(
      `SELECT (floor(extract(epoch FROM criado_em)::float8 / $3::float8) * $3::float8 * 1000)::float8 AS t, avg(valor) AS v
         FROM amostras WHERE ponto_id = $1 AND criado_em >= now() - make_interval(secs => $2::float8)
        GROUP BY 1 ORDER BY 1`,
      [p.id, segundos, faixa]
    );
    const valores = amostras.map((a) => a.v);
    res.json({
      periodo: req.query.periodo, unidade: p.unidade, casas: p.casas, alarme_alto: p.alarme_alto, alarme_baixo: p.alarme_baixo,
      pontos: amostras.map((a) => [a.t, a.v]),
      min: valores.length ? Math.min(...valores) : null, max: valores.length ? Math.max(...valores) : null,
    });
  });

  // ------------------------------------------------------------------ comando de saídas
  r.post('/pontos/:id/comando', admin, async (req, res) => {
    const { rows } = await db.query(
      `SELECT p.*, d.nome AS dispositivo, d.ativo AS disp_ativo, s.ativo AS local_ativo
         FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id
         JOIN edificios e ON e.id = d.edificio_id JOIN locais s ON s.id = e.local_id
        WHERE p.id = $1`,
      [req.params.id]
    );
    const p = rows[0];
    exigir(p, 'Ponto não encontrado');
    exigir(p.local_ativo, 'O monitoramento deste local está desativado');
    exigir(p.disp_ativo, 'Este dispositivo está desativado');
    exigir(p.tipo_io === 'Q' && p.permite_comando, 'Este ponto não permite comando remoto');
    const rotulo = `${p.dispositivo} · Q${p.numero}${p.nome ? ` (${p.nome})` : ''}`;
    const evento = (valor, mensagem, usuarioId) => db.query(
      "INSERT INTO eventos (dispositivo_id, ponto_id, tipo, valor, mensagem, usuario_id) VALUES ($1,$2,'comando',$3,$4,$5)",
      [p.dispositivo_id, p.id, valor, mensagem, usuarioId]);

    // falhas de comunicação viram mensagem para o usuário (em vez de "Erro interno")
    const enviar = (fn) => fn().catch((e) => { throw new ErroValidacao(`Falha ao enviar o comando: ${e.message}`); });

    if (p.pulso_ms) {
      // Pulso: liga a saída (valor lógico "ligado") e o servidor a desliga sozinho após pulso_ms
      const seg = (p.pulso_ms / 1000).toLocaleString('pt-BR');
      await enviar(() => modbus.pulsarSaida(p.dispositivo_id, p.numero, !p.inverter, p.pulso_ms, (err) => {
        // fim do pulso (ou falha ao desligar): registra para não passar despercebido
        if (!err) return;
        console.error(`[modbus] ${rotulo}: falha ao encerrar o pulso: ${err.message}`);
        evento(true, `${rotulo}: FALHA ao desligar após o pulso (${err.message}) — verifique a saída`, null)
          .then(() => notificar('eventos', {})).catch(() => {});
      }));
      await evento(true, `${rotulo}: comando "${p.texto_ligado}" (pulso de ${seg} s) por ${req.usuario.nome}`, req.usuario.id);
    } else {
      const valorLogico = !!req.body.valor;
      const bruto = p.inverter ? !valorLogico : valorLogico;
      await enviar(() => modbus.comandarSaida(p.dispositivo_id, p.numero, bruto));
      await evento(valorLogico, `${rotulo}: comando "${valorLogico ? p.texto_ligado : p.texto_desligado}" por ${req.usuario.nome}`, req.usuario.id);
    }
    res.json({ ok: true });
    notificar('eventos', {});
  });

  // ------------------------------------------------------------------ comandos de rede (NI / VM / M)
  // o Monitor só aciona os comandos liberados a ele; conferido no banco a cada pedido, antes de olhar o comando
  const podeAcionarComando = async (req, res, next) => {
    const usuario = await autorizarComando(db, req.usuario.id, req.params.id);
    if (!usuario) throw new ErroPermissao();
    req.usuario.nome = usuario.nome; // o evento leva o nome atual, não o do cookie
    next();
  };
  r.post('/comandos/:id/acionar', podeAcionarComando, async (req, res) => {
    const { rows } = await db.query(
      `SELECT c.*, d.nome AS dispositivo, d.ativo AS disp_ativo, s.ativo AS local_ativo
         FROM comandos c JOIN dispositivos d ON d.id = c.dispositivo_id
         JOIN edificios e ON e.id = d.edificio_id JOIN locais s ON s.id = e.local_id
        WHERE c.id = $1`, [req.params.id]);
    const c = rows[0];
    exigir(c, 'Comando não encontrado');
    exigir(c.local_ativo, 'O monitoramento deste local está desativado');
    exigir(c.disp_ativo, 'Este dispositivo está desativado');
    const end = LOGO.enderecoComando(c.endereco);
    exigir(end, `Endereço do comando inválido: ${c.endereco}`);
    const rotulo = `${c.dispositivo} · ${c.nome} (${c.ni ? `NI${c.ni} → ` : ''}${end.texto})`;
    const evento = (valor, mensagem, usuarioId) => db.query(
      "INSERT INTO eventos (dispositivo_id, comando_id, tipo, valor, mensagem, usuario_id) VALUES ($1,$2,'comando',$3,$4,$5)",
      [c.dispositivo_id, c.id, valor, mensagem, usuarioId]);
    const enviar = (fn) => fn().catch((e) => { throw new ErroValidacao(`Falha ao enviar o comando: ${e.message}`); });

    if (c.pulso_ms) {
      const seg = (c.pulso_ms / 1000).toLocaleString('pt-BR');
      await enviar(() => modbus.pulsarCoil(c.dispositivo_id, end.offset, c.pulso_ms, end.texto, (err) => {
        if (!err) return;
        console.error(`[modbus] ${rotulo}: falha ao encerrar o pulso: ${err.message}`);
        evento(true, `${rotulo}: FALHA ao desligar após o pulso (${err.message}) — verifique o programa do CLP`, null)
          .then(() => notificar('eventos', {})).catch(() => {});
      }));
      await evento(true, `${rotulo}: acionado (pulso de ${seg} s) por ${req.usuario.nome}`, req.usuario.id);
    } else {
      const valor = !!req.body.valor;
      await enviar(() => modbus.comandarCoil(c.dispositivo_id, end.offset, valor));
      await evento(valor, `${rotulo}: ${valor ? 'ligado' : 'desligado'} por ${req.usuario.nome}`, req.usuario.id);
    }
    res.json({ ok: true });
    notificar('eventos', {});
  });

  // ------------------------------------------------------------------ eventos / histórico
  r.get('/eventos', async (req, res) => {
    const filtros = [];
    const params = [];
    const add = (sql, v) => { params.push(v); filtros.push(sql.replace('?', `$${params.length}`)); };
    if (req.query.local_id) add('s.id = ?', req.query.local_id);
    if (req.query.dispositivo_id) add('ev.dispositivo_id = ?', req.query.dispositivo_id);
    if (req.query.ponto_id) add('ev.ponto_id = ?', req.query.ponto_id);
    if (req.query.tipo) add('ev.tipo = ?', req.query.tipo);
    if (req.query.desde) add('ev.criado_em >= ?', req.query.desde);
    if (req.query.ate) add('ev.criado_em <= ?', req.query.ate);
    if (req.query.pendentes === 'true') filtros.push("ev.tipo = 'alarme' AND NOT ev.reconhecido");
    params.push(Math.min(Number(req.query.limite) || 200, 2000));
    const { rows } = await db.query(
      `SELECT ev.*, d.nome AS dispositivo, e.nome AS edificio, s.nome AS local, s.id AS local_id,
              p.tipo_io || p.numero AS endereco, p.categoria, u.nome AS reconhecido_por_nome
         FROM eventos ev
         LEFT JOIN dispositivos d ON d.id = ev.dispositivo_id
         LEFT JOIN edificios e ON e.id = d.edificio_id
         LEFT JOIN locais s ON s.id = e.local_id
         LEFT JOIN pontos p ON p.id = ev.ponto_id
         LEFT JOIN usuarios u ON u.id = ev.reconhecido_por
        ${filtros.length ? 'WHERE ' + filtros.join(' AND ') : ''}
        ORDER BY ev.criado_em DESC
        LIMIT $${params.length}`,
      params
    );
    res.json(rows);
  });

  r.post('/eventos/:id/reconhecer', admin, async (req, res) => {
    await db.query(
      'UPDATE eventos SET reconhecido = TRUE, reconhecido_por = $2, reconhecido_em = now() WHERE id = $1 AND NOT reconhecido',
      [req.params.id, req.usuario.id]
    );
    res.json({ ok: true });
    notificar('eventos', {});
  });

  r.post('/eventos/reconhecer-todos', admin, async (req, res) => {
    const { rowCount } = await db.query(
      "UPDATE eventos SET reconhecido = TRUE, reconhecido_por = $1, reconhecido_em = now() WHERE tipo = 'alarme' AND NOT reconhecido",
      [req.usuario.id]
    );
    res.json({ ok: true, quantidade: rowCount });
    notificar('eventos', {});
  });

  // ------------------------------------------------------------------ usuários
  r.get('/usuarios', admin, async (_req, res) => {
    const { rows } = await db.query(
      `SELECT id, nome, login, papel, telas, criado_em,
              ARRAY(SELECT comando_id FROM usuario_comandos WHERE usuario_id = usuarios.id ORDER BY comando_id) AS comandos
         FROM usuarios ORDER BY nome`);
    res.json(rows);
  });

  r.post('/usuarios', admin, async (req, res) => {
    const { nome, login, senha, papel } = req.body;
    exigir(texto(nome) && texto(login), 'Informe nome e login');
    exigir(senha && senha.length >= 6, 'A senha deve ter pelo menos 6 caracteres');
    exigir(!papel || ['admin', 'visualizador'].includes(papel), 'Perfil inválido');
    const telas = telasDoCadastro(papel || 'visualizador', req.body.telas);
    exigir(telas, 'Marque ao menos uma tela para o Monitor');
    const novo = await db.transacao(async (cx) => {
      const { rows: [u] } = await cx.query(
        'INSERT INTO usuarios (nome, login, senha_hash, papel, telas) VALUES ($1,$2,$3,$4,$5) RETURNING id, nome, login, papel, telas',
        [texto(nome), texto(login), auth.hashSenha(senha), papel || 'visualizador', telas]
      );
      return { ...u, comandos: await salvarComandosDoUsuario(cx, u.id, u.papel, req.body.comandos) };
    });
    res.status(201).json(novo);
  });

  r.put('/usuarios/:id', admin, async (req, res) => {
    const { nome, login, senha, papel, comandos } = req.body;
    exigir(texto(nome) && texto(login), 'Informe nome e login');
    if (senha) exigir(senha.length >= 6, 'A senha deve ter pelo menos 6 caracteres');
    exigir(!papel || ['admin', 'visualizador'].includes(papel), 'Perfil inválido');
    const telas = telasDoCadastro(papel || 'visualizador', req.body.telas);
    exigir(telas, 'Marque ao menos uma tela para o Monitor');
    await db.transacao(async (cx) => {
      const { rowCount } = await cx.query(
        `UPDATE usuarios SET nome = $2, login = $3, papel = $4, senha_hash = COALESCE($5, senha_hash), telas = $6 WHERE id = $1`,
        [req.params.id, texto(nome), texto(login), papel || 'visualizador', senha ? auth.hashSenha(senha) : null, telas]
      );
      exigir(rowCount, 'Usuário não encontrado');
      // sem `comandos` no pedido a liberação não muda; o admin não tem lista (usa todos)
      if (comandos !== undefined || papel === 'admin') {
        await salvarComandosDoUsuario(cx, req.params.id, papel || 'visualizador', comandos);
      }
    });
    res.json({ ok: true });
    notificar('layout', { usuario_id: Number(req.params.id) });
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

  // ------------------------------------------------------------------ categorias dos sensores
  function dadosCategoria(b) {
    const nome = texto(b.nome);
    exigir(nome, 'Informe o nome da categoria');
    exigir(nome.length <= 40, 'O nome da categoria deve ter no máximo 40 caracteres');
    const icone = texto(b.icone) || 'generico';
    exigir(/^[a-z0-9_]{1,40}$/.test(icone), 'Ícone inválido');
    const comportamento = texto(b.comportamento) || 'nenhum';
    exigir(COMPORTAMENTOS.includes(comportamento), 'Comportamento inválido');
    const ligado = texto(b.texto_ligado) || 'Ligado';
    const desligado = texto(b.texto_desligado) || 'Desligado';
    exigir(ligado.length <= 40 && desligado.length <= 40, 'Os textos de status devem ter no máximo 40 caracteres');
    return { nome, icone, comportamento, ligado, desligado };
  }

  /** Identificador interno estável a partir do nome (sem acentos, minúsculo, com _), único na tabela. */
  async function novaChaveCategoria(cx, nome) {
    const base = nome.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
      .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'categoria';
    for (let i = 1; ; i++) {
      const chave = i === 1 ? base : `${base}_${i}`;
      const { rowCount } = await cx.query('SELECT 1 FROM categorias WHERE chave = $1', [chave]);
      if (!rowCount) return chave;
    }
  }

  r.post('/categorias', admin, async (req, res) => {
    const c = dadosCategoria(req.body);
    const nova = await db.transacao(async (cx) => {
      const chave = await novaChaveCategoria(cx, c.nome);
      const { rows } = await cx.query(
        `INSERT INTO categorias (chave, nome, icone, comportamento, texto_ligado, texto_desligado)
         VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
        [chave, c.nome, c.icone, c.comportamento, c.ligado, c.desligado]);
      return rows[0];
    });
    notificar('config', {});
    res.status(201).json(nova);
  });

  r.put('/categorias/:id', admin, async (req, res) => {
    const c = dadosCategoria(req.body);
    const { rows } = await db.query(
      `UPDATE categorias SET nome = $2, icone = $3, comportamento = $4, texto_ligado = $5, texto_desligado = $6
        WHERE id = $1 RETURNING *`,
      [req.params.id, c.nome, c.icone, c.comportamento, c.ligado, c.desligado]);
    exigir(rows[0], 'Categoria não encontrada');
    notificar('config', {});
    res.json(rows[0]);
  });

  r.delete('/categorias/:id', admin, async (req, res) => {
    const afetados = await db.transacao(async (cx) => {
      const { rows } = await cx.query('SELECT chave FROM categorias WHERE id = $1 FOR UPDATE', [req.params.id]);
      exigir(rows[0], 'Categoria não encontrada');
      exigir(rows[0].chave !== 'generico', 'A categoria "Genérico" é a padrão e não pode ser excluída');
      // os sensores que usavam a categoria passam para "Genérico"
      const r2 = await cx.query("UPDATE pontos SET categoria = 'generico' WHERE categoria = $1", [rows[0].chave]);
      await cx.query('DELETE FROM categorias WHERE id = $1', [req.params.id]);
      return r2.rowCount;
    });
    notificar('config', {});
    res.json({ ok: true, pontos_afetados: afetados });
  });

  // ------------------------------------------------------------------ câmeras IP
  // Só visualização: o vídeo sai por /ws/camera/:id (ver src/cameras/servico.js). Usuário e senha nunca vão em
  // /api/estado; o usuário só aparece aqui (admin) para preencher o formulário, e a senha não sai do servidor.

  /** Grava a lista completa de gatilhos da câmera (atualiza por id, cria os novos, remove os que saíram). */
  async function salvarGatilhos(cx, cameraId, localId, gatilhos) {
    const manter = [];
    // remove antes os que saíram, para um ponto poder "trocar de linha" sem esbarrar no UNIQUE
    await cx.query('DELETE FROM camera_gatilhos WHERE camera_id = $1 AND NOT (id = ANY($2::int[]))',
      [cameraId, gatilhos.map((g) => g.id).filter(Boolean)]);
    for (const g of gatilhos) {
      const { rows: [ponto] } = await cx.query(
        `SELECT e.local_id FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id JOIN edificios e ON e.id = d.edificio_id
          WHERE p.id = $1`, [g.ponto_id]);
      exigir(ponto && ponto.local_id === localId, 'O ponto do gatilho precisa ser de um CLP do mesmo local da câmera');
      const valores = [g.ponto_id, g.canto, g.tamanho, g.manter_s, g.quando];
      if (g.id) {
        const { rows } = await cx.query(
          'UPDATE camera_gatilhos SET ponto_id = $3, canto = $4, tamanho = $5, manter_s = $6, quando = $7 WHERE id = $1 AND camera_id = $2 RETURNING id',
          [g.id, cameraId, ...valores]);
        if (rows[0]) { manter.push(rows[0].id); continue; }
      }
      const { rows } = await cx.query(
        'INSERT INTO camera_gatilhos (camera_id, ponto_id, canto, tamanho, manter_s, quando) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [cameraId, ...valores]);
      manter.push(rows[0].id);
    }
    await cx.query('DELETE FROM camera_gatilhos WHERE camera_id = $1 AND NOT (id = ANY($2::int[]))', [cameraId, manter]);
  }

  // antes de /cameras/:id. { id: responde? } das câmeras ativas do local (modo lista da tela Câmeras)
  r.get('/cameras/situacao', admin, async (req, res) => {
    const { rows } = await db.query('SELECT id, url FROM cameras WHERE ativo AND local_id = $1', [Number(req.query.local_id) || 0]);
    res.json(Object.fromEntries(await Promise.all(rows.map(async (c) => [c.id, await cameraResponde(c.url)]))));
  });

  r.get('/cameras/:id', admin, async (req, res) => {
    const { rows } = await db.query(`SELECT ${COLUNAS_CAMERA}, usuario FROM cameras WHERE id = $1`, [req.params.id]);
    exigir(rows[0], 'Câmera não encontrada');
    const gatilhos = await db.query('SELECT * FROM camera_gatilhos WHERE camera_id = $1 ORDER BY id', [req.params.id]);
    res.json({ ...rows[0], gatilhos: gatilhos.rows });
  });

  r.post('/cameras', admin, async (req, res) => {
    const c = validarCamera(req.body, exigir);
    const localId = Number(req.body.local_id);
    exigir(Number.isInteger(localId) && localId > 0, 'Informe o local da câmera');
    const nova = await db.transacao(async (cx) => {
      const { rows } = await cx.query(
        `INSERT INTO cameras (local_id, nome, url, usuario, senha, ativo, ordem) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING ${COLUNAS_CAMERA}`,
        [localId, c.nome, c.url, c.usuario, c.senha ?? null, c.ativo, c.ordem]);
      if (c.gatilhos) await salvarGatilhos(cx, rows[0].id, localId, c.gatilhos);
      return rows[0];
    });
    res.status(201).json(nova);
    notificar('config', {});
  });

  r.put('/cameras/:id', admin, async (req, res) => {
    const c = validarCamera(req.body, exigir);
    const camera = await db.transacao(async (cx) => {
      // senha ausente/vazia = mantém a atual; sem usuário não há senha
      const { rows } = await cx.query(
        `UPDATE cameras SET nome = $2, url = $3, usuario = $4, ativo = $5, ordem = $6,
                senha = CASE WHEN $4::text IS NULL THEN NULL WHEN $7::boolean THEN $8 ELSE senha END
          WHERE id = $1 RETURNING ${COLUNAS_CAMERA}`,
        [req.params.id, c.nome, c.url, c.usuario, c.ativo, c.ordem, c.senha !== undefined, c.senha ?? null]);
      exigir(rows[0], 'Câmera não encontrada');
      if (c.gatilhos) await salvarGatilhos(cx, rows[0].id, rows[0].local_id, c.gatilhos);
      return rows[0];
    });
    cameras.recarregar(camera.id);
    res.json(camera);
    notificar('config', {});
  });

  r.delete('/cameras/:id', admin, async (req, res) => {
    await db.query('DELETE FROM cameras WHERE id = $1', [req.params.id]);
    cameras.recarregar(Number(req.params.id));
    res.json({ ok: true });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ grupos de câmeras
  /** Substitui as câmeras do grupo; todas precisam ser do local dele. */
  async function salvarCamerasDoGrupo(cx, grupoId, localId, lista) {
    const { rows } = await cx.query('SELECT id FROM cameras WHERE local_id = $1 AND id = ANY($2::int[])', [localId, lista]);
    exigir(rows.length === lista.length, 'A câmera escolhida é de outro local');
    await cx.query('DELETE FROM grupos_camera_itens WHERE grupo_id = $1', [grupoId]);
    await cx.query('INSERT INTO grupos_camera_itens (grupo_id, camera_id) SELECT $1, unnest($2::int[])', [grupoId, lista]);
  }

  r.post('/grupos-camera', admin, async (req, res) => {
    const g = validarGrupoCameras(req.body, exigir);
    const localId = Number(req.body.local_id);
    exigir(Number.isInteger(localId) && localId > 0, 'Informe o local do grupo');
    const id = await db.transacao(async (cx) => {
      const { rows } = await cx.query('INSERT INTO grupos_camera (local_id, nome) VALUES ($1, $2) RETURNING id', [localId, g.nome]);
      await salvarCamerasDoGrupo(cx, rows[0].id, localId, g.cameras);
      return rows[0].id;
    });
    res.status(201).json({ id, local_id: localId, ...g });
    notificar('config', {});
  });

  r.put('/grupos-camera/:id', admin, async (req, res) => {
    const g = validarGrupoCameras(req.body, exigir);
    const grupo = await db.transacao(async (cx) => {
      const { rows } = await cx.query('UPDATE grupos_camera SET nome = $2 WHERE id = $1 RETURNING id, local_id', [req.params.id, g.nome]);
      exigir(rows[0], 'Grupo não encontrado');
      await salvarCamerasDoGrupo(cx, rows[0].id, rows[0].local_id, g.cameras);
      return rows[0];
    });
    res.json({ ...grupo, ...g });
    notificar('config', {});
  });

  r.delete('/grupos-camera/:id', admin, async (req, res) => {
    await db.query('DELETE FROM grupos_camera WHERE id = $1', [req.params.id]);
    res.json({ ok: true });
    notificar('config', {});
  });

  // ------------------------------------------------------------------ backup / restauração do cadastro
  const uploadBackup = multer({ storage: multer.memoryStorage(), limits: { fileSize: 100 * 1024 * 1024 } });

  r.get('/backup', admin, async (_req, res) => {
    const dados = await backup.exportar();
    const d = new Date();
    const p2 = (n) => String(n).padStart(2, '0');
    const nome = `dashmonitor-config-${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}_${p2(d.getHours())}${p2(d.getMinutes())}.json`;
    res.setHeader('Content-Disposition', `attachment; filename="${nome}"`);
    res.type('application/json').send(JSON.stringify(dados));
  });

  r.post('/backup/restaurar', admin, uploadBackup.single('arquivo'), async (req, res) => {
    exigir(req.file, 'Envie o arquivo de backup (.json)');
    let dados;
    try { dados = JSON.parse(req.file.buffer.toString('utf8')); } catch { exigir(false, 'O arquivo não é um JSON válido'); }
    const resumo = await backup.restaurar(dados);
    await modbus.recarregar();
    cameras.recarregarTudo();
    notificar('config', {});
    res.json({ ok: true, resumo });
  });

  // ------------------------------------------------------------------ erros
  r.use((err, _req, res, _next) => {
    if (err.code === '23505') return res.status(409).json({ erro: 'Registro duplicado' });
    if (err.code === '23503') return res.status(400).json({ erro: 'Registro relacionado não encontrado' });
    if (err.code === '22P02' || err.code === '22003') {
      // estouro numérico pode ser defeito nosso e não um valor digitado errado: fica no log
      if (err.code === '22003') console.error('[api] valor numérico fora da faixa:', err.message);
      return res.status(400).json({ erro: 'Valor inválido' });
    }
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

// portas Modbus TCP em que um LOGO! costuma estar configurado (padrão 502)
const PORTAS_MODBUS_COMUNS = [502, 510, 503];

/** Traduz o erro de conexão/leitura para uma mensagem em português e um código. */
function descreverFalha(e, ip, porta) {
  const bruto = e.message || String(e);
  const codigo = e.errno || e.code || '';
  if (codigo === 'ECONNREFUSED' || /ECONNREFUSED/.test(bruto)) {
    return {
      codigo: 'recusada',
      erro: `Conexão recusada na porta ${porta}: o CLP respondeu na rede, mas não há Modbus TCP nessa porta. `
        + 'Confira a porta configurada no LOGO!Soft Comfort (conexão Ethernet, servidor Modbus).',
    };
  }
  if (['EHOSTUNREACH', 'ENETUNREACH'].includes(codigo) || /EHOSTUNREACH|ENETUNREACH/.test(bruto)) {
    return { codigo: 'sem_rota', erro: `Sem rota até ${ip}: confira o IP e se o computador está na mesma rede do CLP.` };
  }
  if (/timed? ?out|ETIMEDOUT/i.test(bruto)) {
    return {
      codigo: 'timeout',
      erro: `Sem resposta de ${ip}:${porta} (tempo esgotado). Confira o IP e a porta; o LOGO! atende um único cliente Modbus `
        + 'por vez, então verifique se outro sistema não está conectado a ele.',
    };
  }
  return { codigo: 'outro', erro: bruto };
}

/** Procura, nas portas comuns, uma que responda Modbus (só lê entradas; nunca escreve). Devolve a porta ou null. */
async function detectarPortaModbus(ip, unitId, portaTestada) {
  for (const porta of PORTAS_MODBUS_COMUNS.filter((x) => x !== portaTestada)) {
    const client = new ModbusRTU();
    try {
      await Promise.race([
        (async () => {
          await client.connectTCP(ip, { port: porta });
          client.setID(unitId);
          client.setTimeout(1500);
          await client.readDiscreteInputs(LOGO.OFFSET_I, 1);
        })(),
        new Promise((_, rej) => setTimeout(() => rej(new Error('tempo esgotado')), 3000)),
      ]);
      return porta;
    } catch { /* tenta a próxima */ } finally {
      try { client.close(() => {}); } catch { /* ignora */ }
    }
  }
  return null;
}
