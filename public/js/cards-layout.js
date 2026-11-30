// Layout (puro, sem DOM) das colunas de cards da Tela do mapa. 10 células: 0–4 esquerda, 5–9 direita.
// Um grupo de gráficos (tamanho 2) cobre a sua célula e a seguinte, na mesma coluna.
export const POR_LADO = 5;
export const TOTAL = POR_LADO * 2;

/**
 * Entradas da coluna `lado` ('esq' | 'dir'), de cima para baixo: uma por item (que pode cobrir 2 células) e uma por
 * célula livre. `itens` = [{ chave, posicao, tamanho: 1 | 2 }]. Item inválido (grupo que atravessaria o lado) é ignorado.
 */
export function colunaDeCelulas(itens, lado) {
  const ini = lado === 'dir' ? POR_LADO : 0;
  const validos = itens.filter((i) => i.posicao >= ini && i.posicao < ini + POR_LADO && i.posicao + i.tamanho <= ini + POR_LADO);
  const saida = [];
  for (let p = ini; p < ini + POR_LADO; p++) {
    const it = validos.find((i) => i.posicao === p);
    if (it) {
      saida.push({ tipo: 'item', chave: it.chave, posicao: it.posicao, tamanho: it.tamanho });
      p += it.tamanho - 1;
    } else {
      saida.push({ tipo: 'vazio', posicao: p });
    }
  }
  return saida;
}
