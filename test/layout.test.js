const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/layout');

const c = (chave, posicao) => ({ chave, posicao });
const tudo = new Set(['p1', 'p2', 'p3', 'g1', 'c1']);

test('efetivo: sem arrumação salva usa a padrão; salva vazia continua vazia', () => {
  assert.deepStrictEqual(L.efetivo(null, [c('p1', 0)], tudo), [c('p1', 0)]);
  assert.deepStrictEqual(L.efetivo([], [c('p1', 0)], tudo), []);
});

test('efetivo: ignora item indisponível, posição inválida, repetido e sobreposto', () => {
  const salvo = [c('p9', 0), c('g1', 4), c('p1', 1), c('p1', 2), c('p2', 1), c('p3', 10)];
  assert.deepStrictEqual(L.efetivo(salvo, [], tudo), [c('p1', 1)]);
});

test('colocar substitui quem estava na posição', () => {
  const r = L.aplicar([c('p1', 0)], { acao: 'colocar', chave: 'c1', posicao: 0 }, tudo);
  assert.deepStrictEqual(r, { ok: true, cards: [c('c1', 0)] });
});

test('colocar item que já está na tela troca de lugar', () => {
  const r = L.aplicar([c('p1', 0), c('p2', 1)], { acao: 'colocar', chave: 'p2', posicao: 0 }, tudo);
  assert.deepStrictEqual(r.cards, [c('p2', 0), c('p1', 1)]);
});

test('colocar grupo na última linha sobe uma posição e remove os dois cobertos', () => {
  const r = L.aplicar([c('p1', 3), c('p2', 4)], { acao: 'colocar', chave: 'g1', posicao: 4 }, tudo);
  assert.deepStrictEqual(r.cards, [c('g1', 3)]);
});

test('colocar recusa item indisponível e posição fora da faixa', () => {
  assert.strictEqual(L.aplicar([], { acao: 'colocar', chave: 'c9', posicao: 0 }, tudo).ok, false);
  assert.strictEqual(L.aplicar([], { acao: 'colocar', chave: 'p1', posicao: 10 }, tudo).ok, false);
});

test('mover troca dois avulsos; remover tira o card', () => {
  const atual = [c('p1', 0), c('c1', 5)];
  assert.deepStrictEqual(L.aplicar(atual, { acao: 'mover', chave: 'p1', posicao: 5 }, tudo).cards, [c('c1', 0), c('p1', 5)]);
  assert.deepStrictEqual(L.aplicar(atual, { acao: 'remover', chave: 'p1' }, tudo).cards, [c('c1', 5)]);
});

test('ação desconhecida é recusada', () => {
  assert.strictEqual(L.aplicar([], { acao: 'x', chave: 'p1', posicao: 0 }, tudo).ok, false);
});

test('chaveValida e tamanhoDe', () => {
  for (const chave of ['p1', 'g12', 'c3']) assert.ok(L.chaveValida(chave), chave);
  for (const chave of ['p0', 'x1', 'p', 'p1a', '', null, 1]) assert.ok(!L.chaveValida(chave), String(chave));
  assert.strictEqual(L.tamanhoDe('g1'), 2);
  assert.strictEqual(L.tamanhoDe('p1'), 1);
  assert.strictEqual(L.tamanhoDe('c1'), 1);
});

test('colocar card simples que já está na tela sobre um grupo tira o grupo e move o card', () => {
  const atual = [c('g1', 0), c('p1', 5), c('p2', 6)];
  const r = L.aplicar(atual, { acao: 'colocar', chave: 'p1', posicao: 1 }, tudo);
  assert.deepStrictEqual(r, { ok: true, cards: [c('p1', 1), c('p2', 6)] });
});

test('mover (arrasto) card simples sobre um grupo continua recusado', () => {
  const r = L.aplicar([c('g1', 0), c('p1', 5)], { acao: 'mover', chave: 'p1', posicao: 1 }, tudo);
  assert.strictEqual(r.ok, false);
  assert.match(r.erro, /grupo/);
});

test('mover recusa o que não está na tela, avulso sobre grupo e grupo na última linha', () => {
  assert.strictEqual(L.aplicar([], { acao: 'mover', chave: 'p1', posicao: 0 }, tudo).ok, false);
  const atual = [c('g1', 0), c('p1', 2)];
  assert.match(L.aplicar(atual, { acao: 'mover', chave: 'p1', posicao: 1 }, tudo).erro, /grupo/);
  assert.deepStrictEqual(L.aplicar([c('g1', 0)], { acao: 'mover', chave: 'g1', posicao: 4 }, tudo).cards, [c('g1', 3)]);
});
