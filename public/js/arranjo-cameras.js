// Arranjo do layout "Destaque (10)" da Tela de câmeras (lógica pura, sem DOM): uma câmera em destaque e 9 lugares
// (4 na lateral direita + 5 embaixo) preenchidos pelas favoritas, na ordem escolhida. Sem favoritas definidas,
// o destaque é a primeira câmera e as 9 seguintes ocupam os lugares, na ordem do cadastro.
// prefs = { layout: 'grade' | 'destaque', destaque: id | null, favoritas: [ids] } (guardado no navegador, por local)

export const LUGARES = 9;

/** Favoritas que ainda existem (câmeras ativas do local), sem repetição. */
function favoritasValidas(prefs, ids) {
  const validos = new Set(ids);
  return [...new Set(prefs.favoritas || [])].filter((id) => validos.has(id));
}

/**
 * @param {number[]} ids  câmeras ativas do local, na ordem do cadastro
 * @returns {{ destaque: number|null, lugares: Array<number|null> }}  lugares sempre com 9 posições
 */
export function calcularArranjo(ids, prefs) {
  const favs = favoritasValidas(prefs, ids);
  const destaqueValido = ids.includes(prefs.destaque) ? prefs.destaque : null;
  let destaque;
  let lista;
  if (!favs.length) {
    destaque = destaqueValido ?? ids[0] ?? null;
    lista = ids.filter((id) => id !== destaque);
  } else {
    destaque = destaqueValido ?? ids.find((id) => !favs.includes(id)) ?? null;
    lista = favs.filter((id) => id !== destaque);
  }
  const lugares = lista.slice(0, LUGARES);
  while (lugares.length < LUGARES) lugares.push(null);
  return { destaque, lugares };
}

/** Coloca a câmera em destaque; se ela estava num lugar, a câmera que estava em destaque vai para esse lugar. */
export function destacar(prefs, ids, id) {
  const { destaque, lugares } = calcularArranjo(ids, prefs);
  const favoritas = lugares.filter((x) => x !== null);
  const i = favoritas.indexOf(id);
  if (i >= 0) {
    if (destaque !== null) favoritas[i] = destaque;
    else favoritas.splice(i, 1);
  }
  return { ...prefs, destaque: id, favoritas };
}

/** Marca/desmarca a câmera como favorita (máximo de 9). */
export function alternarFavorita(prefs, ids, id) {
  const favoritas = favoritasValidas(prefs, ids);
  if (favoritas.includes(id)) return { prefs: { ...prefs, favoritas: favoritas.filter((x) => x !== id) } };
  if (favoritas.length >= LUGARES) return { prefs, erro: `Limite de ${LUGARES} câmeras favoritas` };
  return { prefs: { ...prefs, favoritas: [...favoritas, id] } };
}

export const ehFavorita = (prefs, ids, id) => favoritasValidas(prefs, ids).includes(id);
