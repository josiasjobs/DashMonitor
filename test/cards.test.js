const test = require('node:test');
const assert = require('node:assert');
const C = require('../src/cards');

const av = (n, posicao) => ({ id: `p${n}`, posicao, tamanho: 1 });
const gr = (n, posicao) => ({ id: `g${n}`, posicao, tamanho: 2 });

test('constantes: 10 células, 5 por lado', () => {
  assert.strictEqual(C.TOTAL, 10);
  assert.strictEqual(C.POR_LADO, 5);
});

test('celulas devolve a(s) célula(s) ocupada(s)', () => {
  assert.deepStrictEqual(C.celulas(3, 2), [3, 4]);
  assert.deepStrictEqual(C.celulas(7, 1), [7]);
});

test('posicaoValida: grupo nunca atravessa o lado nem passa de 9', () => {
  assert.strictEqual(C.posicaoValida(4, 2), false);
  assert.strictEqual(C.posicaoValida(9, 2), false);
  assert.strictEqual(C.posicaoValida(3, 2), true);
  assert.strictEqual(C.posicaoValida(5, 2), true);
  assert.strictEqual(C.posicaoValida(9, 1), true);
  assert.strictEqual(C.posicaoValida(10, 1), false);
  assert.strictEqual(C.posicaoValida(-1, 1), false);
  assert.strictEqual(C.posicaoValida(2.5, 1), false);
});

test('primeiraLivre acha a primeira posição com as células livres', () => {
  assert.strictEqual(C.primeiraLivre([av(1, 0), av(2, 2)], 2), 3);
  assert.strictEqual(C.primeiraLivre([av(1, 0), av(2, 2)], 1), 1);
});

test('primeiraLivre pula a coluna quando não há duas células seguidas', () => {
  assert.strictEqual(C.primeiraLivre([av(1, 1), av(2, 3)], 2), 5);
});

test('primeiraLivre devolve null sem lugar', () => {
  const cheio = Array.from({ length: 10 }, (_, i) => av(i, i));
  assert.strictEqual(C.primeiraLivre(cheio, 1), null);
});

test('mover avulso para célula livre', () => {
  assert.deepStrictEqual(C.mover([av(1, 0)], 'p1', 4), { ok: true, mudancas: [{ id: 'p1', posicao: 4 }] });
});

test('mover avulso sobre avulso troca os dois', () => {
  const r = C.mover([av(1, 0), av(2, 4)], 'p1', 4);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.mudancas, [{ id: 'p1', posicao: 4 }, { id: 'p2', posicao: 0 }]);
});

test('mover grupo sobre dois avulsos leva os avulsos para as células que o grupo deixou, em ordem', () => {
  const r = C.mover([gr(1, 0), av(1, 3), av(2, 2)], 'g1', 2);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.mudancas, [
    { id: 'g1', posicao: 2 }, { id: 'p2', posicao: 0 }, { id: 'p1', posicao: 1 },
  ]);
});

test('mover grupo para posição que atravessa o lado falha', () => {
  const r = C.mover([gr(1, 0)], 'g1', 4);
  assert.strictEqual(r.ok, false);
});

test('mover avulso sobre célula coberta por grupo falha citando o grupo', () => {
  const r = C.mover([av(1, 0), gr(1, 2)], 'p1', 3);
  assert.strictEqual(r.ok, false);
  assert.match(r.erro, /grupo/);
});

test('mover grupo sobre outro grupo só troca se cobrem as mesmas células', () => {
  const troca = C.mover([gr(1, 0), gr(2, 5)], 'g1', 5);
  assert.strictEqual(troca.ok, true);
  assert.deepStrictEqual(troca.mudancas, [{ id: 'g1', posicao: 5 }, { id: 'g2', posicao: 0 }]);
  const parcial = C.mover([gr(1, 0), gr(2, 2)], 'g1', 1);
  assert.strictEqual(parcial.ok, false);
});

test('acomodar realoca posição duplicada e posição inválida', () => {
  const r = C.acomodar([av(1, 0), av(2, 0), gr(1, 4)]);
  const ids = r.atribuicoes.map((a) => a.id).sort();
  assert.deepStrictEqual(ids, ['g1', 'p2']);
  const final = new Map([['p1', 0]]);
  for (const a of r.atribuicoes) final.set(a.id, a.posicao);
  assert.ok(C.posicaoValida(final.get('g1'), 2));
  assert.notStrictEqual(final.get('p2'), final.get('p1'));
});

test('acomodar dá posição a novo avulso e é idempotente', () => {
  const r = C.acomodar([av(1, 0), av(2, null)]);
  assert.deepStrictEqual(r, { atribuicoes: [{ id: 'p2', posicao: 1 }] });
  const de_novo = C.acomodar([av(1, 0), av(2, 1)]);
  assert.deepStrictEqual(de_novo.atribuicoes, []);
});

test('acomodar: local cheio deixa o excedente sem posição', () => {
  const cheio = Array.from({ length: 10 }, (_, i) => av(i, i));
  const r = C.acomodar([...cheio, av(99, null)]);
  assert.deepStrictEqual(r, { atribuicoes: [] });
});

test('acomodar: grupo sem duas células seguidas livres fica sem posição', () => {
  const itens = [av(1, 1), av(2, 3), av(3, 5), av(4, 7), av(5, 9), gr(1, null)];
  const r = C.acomodar(itens);
  assert.deepStrictEqual(r, { atribuicoes: [] });
});

test('acomodar: quem não cabe não impede os seguintes', () => {
  const itens = [av(1, 1), av(2, 3), av(3, 5), av(4, 7), av(5, 9), gr(1, null), av(6, null)];
  assert.deepStrictEqual(C.acomodar(itens), { atribuicoes: [{ id: 'p6', posicao: 0 }] });
});

test('mover grupo uma posição: o avulso deslocado vai para a célula que o grupo liberou, nunca para uma que ele passa a ocupar', () => {
  const r = C.mover([gr(1, 2), av(1, 1)], 'g1', 1);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.mudancas, [{ id: 'g1', posicao: 1 }, { id: 'p1', posicao: 3 }]);
  const r2 = C.mover([gr(1, 0), av(1, 2)], 'g1', 1);
  assert.deepStrictEqual(r2.mudancas, [{ id: 'g1', posicao: 1 }, { id: 'p1', posicao: 0 }]);
});

test('acomodar desempata pelo número do id: p1..p10 ganham as posições, não p1, p10, p11…', () => {
  const itens = Array.from({ length: 14 }, (_, i) => av(i + 1, null));
  const r = C.acomodar(itens);
  assert.deepStrictEqual(r.atribuicoes, Array.from({ length: 10 }, (_, i) => ({ id: `p${i + 1}`, posicao: i })));
});

test('acomodar apaga a posição de quem não cabe mais (dois grupos na célula 0, só uma célula livre)', () => {
  // ocupadas 0–1 (g1) e 2–8 (avulsos): sobra só a célula 9, onde o g2 não cabe
  const itens = [gr(1, 0), gr(2, 0), ...[2, 3, 4, 5, 6, 7, 8].map((p) => av(p, p))];
  assert.deepStrictEqual(C.acomodar(itens), { atribuicoes: [{ id: 'g2', posicao: null }] });
});

test('acomodar: avulso em posição repetida sem célula livre fica sem posição', () => {
  const cheio = Array.from({ length: 10 }, (_, i) => av(i, i));
  assert.deepStrictEqual(C.acomodar([...cheio, av(99, 0)]), { atribuicoes: [{ id: 'p99', posicao: null }] });
});
