// Backup e restauração do cadastro (locais, edifícios, CLPs, pontos, comandos e imagens dos mapas).
// Não inclui usuários nem eventos. A restauração sincroniza pelos IDs (upsert + remoção do que não está
// no arquivo), para que o histórico de eventos dos CLPs que continuam existindo seja preservado.
const fs = require('fs');
const path = require('path');
const db = require('./db');
const config = require('./config');

// versão 2: cards laterais com 5 posições por lado (0–4 / 5–9) e tabela grupos_grafico
// versão 3: o nível mais alto da hierarquia passou a se chamar "local" (tabela "locais" e colunas "local_id")
const VERSAO = 3;
// nomes usados até a versão 2
const TABELA_ANTIGA = 'saloes';
const COLUNA_ANTIGA = 'salao_id';
// ordem de inserção (pais antes dos filhos); a remoção usa a ordem inversa
const TABELAS = ['categorias', 'locais', 'edificios', 'dispositivos', 'grupos_grafico', 'pontos', 'comandos', 'cameras', 'camera_gatilhos', 'grupos_camera', 'grupos_camera_itens'];
// ausentes em backups antigos: nesse caso a tabela atual é mantida como está
const OPCIONAIS = ['categorias', 'cameras', 'camera_gatilhos', 'grupos_grafico', 'grupos_camera', 'grupos_camera_itens'];
// estado de execução: é recalculado pela coleta Modbus, não faz parte da configuração
const EXECUCAO = {
  categorias: [], locais: [], edificios: [], comandos: [], cameras: [], camera_gatilhos: [], grupos_grafico: [], grupos_camera: [], grupos_camera_itens: [],
  dispositivos: ['online', 'ultimo_contato', 'ultimo_erro'],
  pontos: ['valor', 'em_alarme', 'atualizado_em', 'fora_horario', 'valor_num', 'valor_bruto'],
};
// referências obrigatórias entre tabelas: tabela -> [[coluna, tabelaPai]]
const PAIS = {
  edificios: [['local_id', 'locais']],
  dispositivos: [['edificio_id', 'edificios']],
  grupos_grafico: [['dispositivo_id', 'dispositivos']],
  pontos: [['dispositivo_id', 'dispositivos']],
  comandos: [['dispositivo_id', 'dispositivos']],
  cameras: [['local_id', 'locais']],
  camera_gatilhos: [['camera_id', 'cameras'], ['ponto_id', 'pontos']],
  grupos_camera: [['local_id', 'locais']],
  grupos_camera_itens: [['grupo_id', 'grupos_camera'], ['camera_id', 'cameras']],
};
const ARQUIVO_IMAGEM = /^mapa-[A-Za-z0-9_-]+\.(png|jpg|webp|gif)$/;

class ErroBackup extends Error {
  constructor(msg) { super(msg); this.status = 400; }
}
const exigir = (cond, msg) => { if (!cond) throw new ErroBackup(msg); };

async function colunasDe(cx, tabela) {
  const { rows } = await cx.query(
    "SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position",
    [tabela],
  );
  return rows.map((x) => x.column_name).filter((c) => !EXECUCAO[tabela].includes(c));
}

/** Gera o objeto de backup (serializável em JSON). */
async function exportar() {
  const dados = { formato: 'dashmonitor-config', versao: VERSAO, gerado_em: new Date().toISOString(), tabelas: {}, imagens: {} };
  await db.transacao(async (cx) => {
    await cx.query('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY');
    for (const t of TABELAS) {
      const { rows } = await cx.query(
        `SELECT coalesce(jsonb_agg(to_jsonb(x) - $1::text[] ORDER BY x.id), '[]'::jsonb) AS linhas FROM ${t} x`,
        [EXECUCAO[t]],
      );
      dados.tabelas[t] = rows[0].linhas;
    }
  });
  for (const s of dados.tabelas.locais) {
    const nome = nomeImagem(s.imagem_mapa);
    if (!nome) continue;
    try {
      const buf = fs.readFileSync(path.join(config.diretorioUploads, nome));
      dados.imagens[nome] = buf.toString('base64');
    } catch { /* imagem ausente no disco: o local volta sem mapa */ s.imagem_mapa = null; }
  }
  return dados;
}

function nomeImagem(url) {
  if (typeof url !== 'string' || !url.startsWith('/uploads/')) return null;
  const nome = path.basename(url);
  return ARQUIVO_IMAGEM.test(nome) ? nome : null;
}

/**
 * Leva um backup antigo ao layout atual (sem alterar o objeto recebido). Versão 1 tinha 4 cards por lado (0–3 esquerda,
 * 4–7 direita); agora são 5 (0–4 / 5–9), então a coluna direita (>= 4) sobe uma posição — a mesma migração do schema.sql.
 * Até a versão 2 a tabela "locais" e as colunas "local_id" tinham outros nomes.
 * Em qualquer versão, ponto sem a marca "card" (backup anterior à coluna) fica marcado se tinha posição.
 */
function adaptar(b) {
  if (!b || typeof b !== 'object' || !b.tabelas || typeof b.tabelas !== 'object') return b;
  const tabelas = { ...b.tabelas };
  if (Array.isArray(tabelas.pontos)) {
    tabelas.pontos = tabelas.pontos.map((p) => (p && typeof p === 'object' && !('card' in p) ? { ...p, card: Number.isInteger(p.card_posicao) } : p));
  }
  if (!(b.versao < VERSAO)) return { ...b, tabelas };
  if (b.versao < 2 && Array.isArray(tabelas.pontos)) {
    tabelas.pontos = tabelas.pontos.map((p) => (Number.isInteger(p.card_posicao) && p.card_posicao >= 4 ? { ...p, card_posicao: p.card_posicao + 1 } : p));
  }
  if (tabelas[TABELA_ANTIGA]) {
    tabelas.locais = tabelas[TABELA_ANTIGA];
    delete tabelas[TABELA_ANTIGA];
  }
  for (const t of ['edificios', 'cameras']) {
    if (!Array.isArray(tabelas[t])) continue;
    tabelas[t] = tabelas[t].map((l) => {
      if (!l || !(COLUNA_ANTIGA in l)) return l;
      const { [COLUNA_ANTIGA]: id, ...resto } = l;
      return { ...resto, local_id: id };
    });
  }
  return { ...b, tabelas };
}

/** Confere a estrutura do arquivo antes de tocar no banco. */
function validar(b) {
  exigir(b && typeof b === 'object' && b.formato === 'dashmonitor-config', 'Este arquivo não é um backup do DashMonitor');
  exigir(Number.isInteger(b.versao) && b.versao <= VERSAO, `Backup de uma versão mais nova (${b.versao}); atualize o DashMonitor`);
  exigir(b.tabelas && typeof b.tabelas === 'object', 'Backup inválido: tabelas ausentes');
  const ids = {};
  for (const t of TABELAS) {
    const linhas = b.tabelas[t];
    if (!Array.isArray(linhas)) {
      exigir(OPCIONAIS.includes(t), `Backup inválido: tabela "${t}" ausente`);
      continue;
    }
    ids[t] = new Set();
    for (const l of linhas) {
      exigir(l && typeof l === 'object' && Number.isInteger(l.id) && l.id > 0, `Backup inválido: linha sem id em "${t}"`);
      exigir(!ids[t].has(l.id), `Backup inválido: id ${l.id} repetido em "${t}"`);
      ids[t].add(l.id);
      for (const [col, pai] of PAIS[t] || []) {
        exigir(ids[pai]?.has(l[col]), `Backup inválido: ${t} #${l.id} aponta para ${pai} inexistente`);
      }
      // referência opcional: ponto de um grupo de gráficos
      if (t === 'pontos' && l.grupo_id !== null && l.grupo_id !== undefined) {
        exigir(ids.grupos_grafico?.has(l.grupo_id), `Backup inválido: ${t} #${l.id} aponta para grupos_grafico inexistente`);
      }
    }
  }
  if (b.tabelas.categorias) {
    exigir(b.tabelas.categorias.some((c) => c.chave === 'generico'), 'Backup inválido: falta a categoria "Genérico"');
  }
  const imagens = b.imagens && typeof b.imagens === 'object' ? b.imagens : {};
  for (const [nome, b64] of Object.entries(imagens)) {
    exigir(ARQUIVO_IMAGEM.test(nome) && typeof b64 === 'string', `Backup inválido: imagem "${nome}"`);
  }
  for (const s of b.tabelas.locais) {
    if (s.imagem_mapa !== null && s.imagem_mapa !== undefined) {
      const nome = nomeImagem(s.imagem_mapa);
      exigir(nome && imagens[nome] !== undefined, `Backup inválido: imagem do local "${s.nome}" ausente`);
    }
  }
  return imagens;
}

/**
 * A restauração reaproveita os ids: um comando liberado a um usuário poderia passar a acionar outro equipamento. Retira a
 * liberação quando o backup muda o CLP ou o endereço do comando, ou o IP, a porta ou o Unit ID do CLP (o id do CLP também
 * pode ter sido reaproveitado). Comandos que não estão no backup são apagados e levam as liberações junto.
 */
async function revogarComandosAlterados(cx, tabelas) {
  await cx.query(
    `DELETE FROM usuario_comandos WHERE comando_id IN (
       SELECT c.id FROM comandos c JOIN dispositivos d ON d.id = c.dispositivo_id
         JOIN jsonb_populate_recordset(NULL::comandos, $1::jsonb) nc ON nc.id = c.id
         LEFT JOIN jsonb_populate_recordset(NULL::dispositivos, $2::jsonb) nd ON nd.id = nc.dispositivo_id
        WHERE (nc.dispositivo_id, nc.endereco, nd.ip, nd.porta, nd.unit_id)
              IS DISTINCT FROM (c.dispositivo_id, c.endereco, d.ip, d.porta, d.unit_id))`,
    [JSON.stringify(tabelas.comandos), JSON.stringify(tabelas.dispositivos)]);
}

/** Substitui o cadastro atual pelo conteúdo do backup. Devolve um resumo com as quantidades. */
async function restaurar(original) {
  const b = adaptar(original);
  const imagens = validar(b);
  fs.mkdirSync(config.diretorioUploads, { recursive: true });

  // imagens novas vão para o disco antes da transação; se ela falhar, são removidas
  const criadas = [];
  try {
    for (const [nome, b64] of Object.entries(imagens)) {
      const destino = path.join(config.diretorioUploads, nome);
      if (fs.existsSync(destino)) continue;
      fs.writeFileSync(destino, Buffer.from(b64, 'base64'));
      criadas.push(destino);
    }
    const presentes = TABELAS.filter((t) => Array.isArray(b.tabelas[t]));
    await db.transacao(async (cx) => {
      // ninguém libera comandos enquanto o cadastro é trocado: uma liberação gravada no meio escaparia da revogação
      await cx.query('LOCK TABLE usuario_comandos IN EXCLUSIVE MODE');
      await revogarComandosAlterados(cx, b.tabelas); // antes dos upserts: compara com o cadastro atual
      for (const t of [...presentes].reverse()) {
        const ids = b.tabelas[t].map((l) => l.id);
        await cx.query(`DELETE FROM ${t} WHERE id <> ALL($1::int[])`, [ids]);
      }
      for (const t of presentes) {
        const linhas = b.tabelas[t];
        if (!linhas.length) continue;
        const presentes = new Set(Object.keys(linhas[0]));
        const cols = (await colunasDe(cx, t)).filter((c) => presentes.has(c));
        const lista = cols.map((c) => `"${c}"`).join(', ');
        const atualiza = cols.filter((c) => c !== 'id').map((c) => `"${c}" = EXCLUDED."${c}"`).join(', ');
        await cx.query(
          `INSERT INTO ${t} (${lista}) SELECT ${lista} FROM jsonb_populate_recordset(NULL::${t}, $1::jsonb)
           ON CONFLICT (id) DO UPDATE SET ${atualiza}`,
          [JSON.stringify(linhas)],
        );
      }
      // sensores cuja categoria não existe mais voltam para "Genérico"
      await cx.query("UPDATE pontos SET categoria = 'generico' WHERE categoria NOT IN (SELECT chave FROM categorias)");
      for (const t of TABELAS) {
        await cx.query(
          `SELECT setval(pg_get_serial_sequence('${t}', 'id'), coalesce((SELECT max(id) FROM ${t}), 1), (SELECT count(*) > 0 FROM ${t}))`,
        );
      }
    });
  } catch (e) {
    for (const f of criadas) fs.unlink(f, () => {});
    // erros de dado (códigos 22/23 do PostgreSQL) significam arquivo inválido, não falha do servidor
    if (/^(22|23)/.test(e.code || '')) {
      const onde = e.table ? ` (${e.table}${e.constraint ? `: ${e.constraint}` : ''})` : '';
      throw new ErroBackup(`Backup inválido: valor não permitido${onde}`);
    }
    throw e;
  }

  // remove imagens de mapa que deixaram de ser usadas
  const usadas = new Set(b.tabelas.locais.map((s) => nomeImagem(s.imagem_mapa)).filter(Boolean));
  for (const f of fs.readdirSync(config.diretorioUploads)) {
    if (ARQUIVO_IMAGEM.test(f) && !usadas.has(f)) fs.unlink(path.join(config.diretorioUploads, f), () => {});
  }

  return Object.fromEntries(TABELAS.map((t) => [t, (b.tabelas[t] || []).length]));
}

module.exports = { exportar, restaurar, validar, adaptar };
