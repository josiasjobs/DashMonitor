const test = require('node:test');
const assert = require('node:assert');

let L;
test.before(async () => { L = await import('../public/js/cards-layout.js'); });

const item = (chave, posicao, tamanho = 1) => ({ chave, posicao, tamanho });

test('constantes: 5 por lado, 10 no total', () => {
  assert.strictEqual(L.POR_LADO, 5);
  assert.strictEqual(L.TOTAL, 10);
});

test('coluna esquerda mistura avulso, vazios e um grupo de 2 células', () => {
  const r = L.colunaDeCelulas([item('p1', 0), item('g1', 2, 2)], 'esq');
  assert.deepStrictEqual(r, [
    { tipo: 'item', chave: 'p1', posicao: 0, tamanho: 1 },
    { tipo: 'vazio', posicao: 1 },
    { tipo: 'item', chave: 'g1', posicao: 2, tamanho: 2 },
    { tipo: 'vazio', posicao: 4 },
  ]);
});

test('coluna direita usa as posições 5 a 9', () => {
  const r = L.colunaDeCelulas([item('g1', 5, 2)], 'dir');
  assert.deepStrictEqual(r, [
    { tipo: 'item', chave: 'g1', posicao: 5, tamanho: 2 },
    { tipo: 'vazio', posicao: 7 }, { tipo: 'vazio', posicao: 8 }, { tipo: 'vazio', posicao: 9 },
  ]);
});

test('sem itens: 5 células vazias', () => {
  assert.deepStrictEqual(L.colunaDeCelulas([], 'esq').map((c) => c.posicao), [0, 1, 2, 3, 4]);
  assert.ok(L.colunaDeCelulas([], 'dir').every((c) => c.tipo === 'vazio'));
});

test('grupo em posição inválida (atravessa o lado) é ignorado e não esconde células', () => {
  const r = L.colunaDeCelulas([item('g1', 4, 2)], 'esq');
  assert.strictEqual(r.length, 5);
  assert.ok(r.every((c) => c.tipo === 'vazio'));
});
