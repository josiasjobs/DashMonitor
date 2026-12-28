// Regras puras da arrumação dos cards de um usuário (sem banco, sem DOM), sobre as posições de src/cards.js.
// Chaves: `p<id>` (ponto), `g<id>` (grupo de gráficos, 2 células) e `c<id>` (comando de rede).
// Card = { chave, posicao }.

const cartoes = require('./cards');

const chaveValida = (chave) => typeof chave === 'string' && /^[pgc][1-9]\d*$/.test(chave);
const tamanhoDe = (chave) => (chave[0] === 'g' ? 2 : 1);

/**
 * Cards que aparecem na tela: a arrumação salva ou, se o usuário não tem uma (null), a padrão.
 * Descarta o que não está disponível, posição inválida, chave repetida e sobreposição (a primeira vence).
 */
function efetivo(salvo, padrao, disponiveis) {
  const usadas = new Set();
  const chaves = new Set();
  const validos = [];
  for (const { chave, posicao } of salvo ?? padrao) {
    if (!disponiveis.has(chave) || chaves.has(chave) || !cartoes.posicaoValida(posicao, tamanhoDe(chave))) continue;
    const celulas = cartoes.celulas(posicao, tamanhoDe(chave));
    if (celulas.some((c) => usadas.has(c))) continue;
    celulas.forEach((c) => usadas.add(c));
    chaves.add(chave);
    validos.push({ chave, posicao });
  }
  return validos;
}

const ordenados = (cards) => [...cards].sort((a, b) => a.posicao - b.posicao);

/** Cards no formato de src/cards.js. */
const comoItens = (cards) => cards.map(({ chave, posicao }) => ({ id: chave, posicao, tamanho: tamanhoDe(chave) }));

/** Aplica uma operação ('mover', 'colocar' ou 'remover') aos cards da tela, sem alterar `atual`. */
function aplicar(atual, { acao, chave, posicao }, disponiveis) {
  if (acao === 'remover') return { ok: true, cards: ordenados(atual.filter((c) => c.chave !== chave)) };
  if (acao !== 'mover' && acao !== 'colocar') return { ok: false, erro: 'Ação desconhecida' };
  if (!chaveValida(chave) || !disponiveis.has(chave)) return { ok: false, erro: 'Item não disponível' };

  const tamanho = tamanhoDe(chave);
  // grupo pedido na última linha da coluna sobe uma posição
  const destino = tamanho === 2 && posicao % cartoes.POR_LADO === cartoes.POR_LADO - 1 ? posicao - 1 : posicao;
  if (!cartoes.posicaoValida(destino, tamanho)) return { ok: false, erro: 'Posição inválida para este card' };

  // escolhido na lista: entra no lugar do que estiver lá. Se ele já está na tela, troca de lugar (abaixo), exceto um card
  // simples sobre um grupo, que não tem como trocar: o grupo sai.
  const sobreGrupo = () => tamanho === 1
    && atual.some((c) => tamanhoDe(c.chave) === 2 && cartoes.celulas(c.posicao, 2).includes(destino));
  if (acao === 'colocar' && (!atual.some((c) => c.chave === chave) || sobreGrupo())) {
    const alvo = new Set(cartoes.celulas(destino, tamanho));
    const restantes = atual.filter((c) => c.chave !== chave
      && !cartoes.celulas(c.posicao, tamanhoDe(c.chave)).some((p) => alvo.has(p)));
    return { ok: true, cards: ordenados([...restantes, { chave, posicao: destino }]) };
  }

  const movimento = cartoes.mover(comoItens(atual), chave, destino);
  if (!movimento.ok) return { ok: false, erro: movimento.erro };
  const novas = new Map(movimento.mudancas.map((m) => [m.id, m.posicao]));
  return { ok: true, cards: ordenados(atual.map((c) => ({ chave: c.chave, posicao: novas.get(c.chave) ?? c.posicao }))) };
}

module.exports = { chaveValida, tamanhoDe, efetivo, aplicar };
