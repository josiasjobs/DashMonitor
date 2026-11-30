// Regras puras de posição dos cards laterais da "Tela do mapa" (sem banco, sem DOM).
// 10 células: 0–4 coluna esquerda (de cima para baixo), 5–9 coluna direita.
// Item = { id, posicao (número ou null), tamanho (1 = ponto avulso, 2 = grupo de gráficos) }.
// Um item de tamanho 2 ocupa `posicao` e `posicao + 1`, sempre na mesma coluna.

const POR_LADO = 5;
const TOTAL = POR_LADO * 2;

const MSG_SEM_LUGAR_AVULSO = `Este salão já tem ${TOTAL} cards na Tela do mapa (${POR_LADO} de cada lado). `
  + 'Desmarque "Card" em outro ponto antes de marcar este.';
const MSG_SEM_LUGAR_GRUPO = 'Não há 2 posições livres seguidas na mesma coluna da Tela do mapa. '
  + 'Libere espaço antes de criar o grupo.';
const MSG_GRUPO_OCUPA = 'Posição ocupada por um grupo de gráficos.';

const celulas = (posicao, tamanho) => (tamanho === 2 ? [posicao, posicao + 1] : [posicao]);

function posicaoValida(posicao, tamanho) {
  if (!Number.isInteger(posicao) || posicao < 0 || posicao > TOTAL - tamanho) return false;
  return tamanho !== 2 || posicao % POR_LADO !== POR_LADO - 1;
}

const ocupadas = (itens) => new Set(itens.filter((i) => i.posicao !== null && i.posicao !== undefined)
  .flatMap((i) => celulas(i.posicao, i.tamanho)));

function primeiraLivre(itens, tamanho) {
  const usadas = ocupadas(itens);
  for (let p = 0; p < TOTAL; p++) {
    if (posicaoValida(p, tamanho) && celulas(p, tamanho).every((c) => !usadas.has(c))) return p;
  }
  return null;
}

/** Move o item `id` para `destino`; quem estiver no caminho vai para as células que ele deixou. */
function mover(itens, id, destino) {
  const item = itens.find((i) => i.id === id);
  if (!item) return { ok: false, erro: 'Item não encontrado' };
  if (!posicaoValida(destino, item.tamanho)) return { ok: false, erro: 'Posição inválida para este card' };
  if (destino === item.posicao) return { ok: true, mudancas: [] };

  const alvo = new Set(celulas(destino, item.tamanho));
  const ocupantes = itens
    .filter((i) => i.id !== id && i.posicao !== null && celulas(i.posicao, i.tamanho).some((c) => alvo.has(c)))
    .sort((a, b) => a.posicao - b.posicao);
  const mudancas = [{ id, posicao: destino }];
  if (!ocupantes.length) return { ok: true, mudancas };

  const grupos = ocupantes.filter((o) => o.tamanho === 2);
  if (item.tamanho === 1) {
    if (grupos.length) return { ok: false, erro: MSG_GRUPO_OCUPA }; // avulso não desloca grupo
    mudancas.push({ id: ocupantes[0].id, posicao: item.posicao });
    return { ok: true, mudancas };
  }
  if (grupos.length) {
    const mesmo = ocupantes.length === 1 && grupos[0].posicao === destino;
    if (!mesmo) return { ok: false, erro: MSG_GRUPO_OCUPA };
    mudancas.push({ id: grupos[0].id, posicao: item.posicao });
    return { ok: true, mudancas };
  }
  // grupo sobre avulsos: eles ocupam, em ordem, as células que o grupo liberou (e que ele não passa a ocupar)
  const liberadas = celulas(item.posicao, 2).filter((c) => !alvo.has(c));
  ocupantes.forEach((o, i) => mudancas.push({ id: o.id, posicao: liberadas[i] }));
  return { ok: true, mudancas };
}

/** Mantém as posições válidas e sem sobreposição; dá lugar aos demais (grupos primeiro). */
function acomodar(itens) {
  const mantidos = [];
  const usadas = new Set();
  const ordenados = [...itens].sort((a, b) => (a.posicao ?? 99) - (b.posicao ?? 99) || String(a.id).localeCompare(String(b.id)));
  const pendentes = [];
  for (const i of ordenados) {
    const cs = i.posicao === null || i.posicao === undefined || !posicaoValida(i.posicao, i.tamanho) ? null : celulas(i.posicao, i.tamanho);
    if (cs && cs.every((c) => !usadas.has(c))) { cs.forEach((c) => usadas.add(c)); mantidos.push(i); } else pendentes.push(i);
  }
  pendentes.sort((a, b) => b.tamanho - a.tamanho);
  const atribuicoes = [];
  for (const i of pendentes) {
    const p = primeiraLivre(mantidos, i.tamanho);
    if (p === null) return { atribuicoes, erro: i.tamanho === 2 ? MSG_SEM_LUGAR_GRUPO : MSG_SEM_LUGAR_AVULSO };
    mantidos.push({ ...i, posicao: p });
    atribuicoes.push({ id: i.id, posicao: p });
  }
  return { atribuicoes, erro: null };
}

module.exports = { POR_LADO, TOTAL, celulas, posicaoValida, primeiraLivre, mover, acomodar };
