// Tela de um usuário no Painel de monitoramento: comandos liberados, itens que ele pode colocar em cada local e os cards
// que aparecem (a arrumação dele ou a padrão), e a autorização para acionar um comando. Só lê o banco; as regras estão em
// src/layout.js e src/telas.js.
const layout = require('./layout');
const { podeAcionar } = require('./telas');

/**
 * Perfil e telas como estão no banco agora (o cookie de sessão pode estar desatualizado); null se o usuário foi excluído.
 * `travar` (só em transação) serializa as mudanças na arrumação do usuário.
 */
async function usuarioAtual(cx, id, travar = false) {
  const { rows } = await cx.query(`SELECT id, nome, papel, telas FROM usuarios WHERE id = $1${travar ? ' FOR UPDATE' : ''}`, [id]);
  return rows[0] || null;
}

/** O usuário (como está no banco) se ele pode acionar o comando agora; senão null. */
async function autorizarComando(cx, usuarioId, comandoId) {
  const usuario = await usuarioAtual(cx, usuarioId);
  if (!usuario) return null;
  const { rows } = await cx.query(
    'SELECT 1 FROM usuario_comandos WHERE usuario_id = $1 AND comando_id = $2', [usuario.id, comandoId]);
  return podeAcionar(usuario, rows.length) ? usuario : null;
}

/** `usuario` = { id, papel }; `cx` = pool ou cliente de transação (as consultas são feitas em sequência). */
async function telaDoUsuario(cx, usuario) {
  const ehMonitor = usuario.papel === 'visualizador';
  const { rows: comandos } = await cx.query(
    `SELECT c.id, e.local_id FROM comandos c JOIN dispositivos d ON d.id = c.dispositivo_id
       JOIN edificios e ON e.id = d.edificio_id
      ${ehMonitor ? 'WHERE c.id IN (SELECT comando_id FROM usuario_comandos WHERE usuario_id = $1)' : ''}
      ORDER BY c.id`, ehMonitor ? [usuario.id] : []);
  const { rows: pontos } = await cx.query(
    `SELECT p.id, p.card_posicao, e.local_id FROM pontos p JOIN dispositivos d ON d.id = p.dispositivo_id
       JOIN edificios e ON e.id = d.edificio_id
      WHERE p.card AND p.monitorar AND p.grupo_id IS NULL ORDER BY p.id`);
  const { rows: grupos } = await cx.query(
    `SELECT g.id, g.card_posicao, e.local_id FROM grupos_grafico g JOIN dispositivos d ON d.id = g.dispositivo_id
       JOIN edificios e ON e.id = d.edificio_id ORDER BY g.id`);
  const { rows: locais } = await cx.query('SELECT id FROM locais');
  const { rows: salvos } = await cx.query('SELECT local_id, cards FROM usuario_layouts WHERE usuario_id = $1', [usuario.id]);

  const telaCards = {};
  const telaItens = {};
  for (const { id: localId } of locais) {
    const doLocal = (lista, letra) => lista.filter((x) => x.local_id === localId)
      .map((x) => ({ chave: `${letra}${x.id}`, posicao: x.card_posicao }));
    const itens = [...doLocal(pontos, 'p'), ...doLocal(grupos, 'g')];
    telaItens[localId] = [...itens, ...doLocal(comandos, 'c')].map((i) => i.chave);
    const padrao = itens.filter((i) => i.posicao !== null).sort((a, b) => a.posicao - b.posicao);
    telaCards[localId] = layout.efetivo(salvos.find((s) => s.local_id === localId)?.cards ?? null, padrao, new Set(telaItens[localId]));
  }
  return { meus_comandos: comandos.map((c) => c.id), tela_cards: telaCards, tela_itens: telaItens };
}

module.exports = { usuarioAtual, autorizarComando, telaDoUsuario };
