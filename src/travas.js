// Ordem única das travas: quem vai mexer nos cards de um local trava a linha do local ANTES de alterar ou excluir
// edifícios, CLPs, grupos e pontos. Travando depois, duas gravações simultâneas se bloqueiam uma à outra (deadlock).

/** Trava os locais (FOR UPDATE) em ordem de id, para duas transações nunca os pegarem em ordem contrária. */
async function travarLocais(cx, ...ids) {
  const lista = [...new Set(ids.filter((id) => id !== null && id !== undefined).map(Number))].sort((a, b) => a - b);
  if (lista.length) await cx.query('SELECT id FROM locais WHERE id = ANY($1::int[]) ORDER BY id FOR UPDATE', [lista]);
}

module.exports = { travarLocais };
