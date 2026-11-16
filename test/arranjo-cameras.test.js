const test = require('node:test');
const assert = require('node:assert');

let a;
test.before(async () => { a = await import('../public/js/arranjo-cameras.js'); });

const IDS = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21]; // câmeras ativas do salão, na ordem do cadastro
const vazio = { layout: 'grade', destaque: null, favoritas: [] };

test('sem favoritas: destaque é a primeira e as 9 seguintes ocupam os lugares', () => {
  assert.deepStrictEqual(a.calcularArranjo(IDS, vazio), { destaque: 10, lugares: [11, 12, 13, 14, 15, 16, 17, 18, 19] });
  assert.deepStrictEqual(a.calcularArranjo([10, 11], vazio), { destaque: 10, lugares: [11, null, null, null, null, null, null, null, null] });
  assert.deepStrictEqual(a.calcularArranjo([], vazio), { destaque: null, lugares: Array(9).fill(null) });
});

test('com favoritas: lugares seguem a ordem das favoritas e os demais ficam vazios', () => {
  const prefs = { layout: 'destaque', destaque: 20, favoritas: [15, 11] };
  assert.deepStrictEqual(a.calcularArranjo(IDS, prefs), { destaque: 20, lugares: [15, 11, null, null, null, null, null, null, null] });
});

test('câmera excluída ou desativada some do arranjo', () => {
  const prefs = { layout: 'destaque', destaque: 99, favoritas: [15, 98, 11] };
  // destaque inexistente: vai a primeira câmera ativa que não está nas favoritas
  assert.deepStrictEqual(a.calcularArranjo(IDS, prefs), { destaque: 10, lugares: [15, 11, null, null, null, null, null, null, null] });
});

test('destaque não aparece repetido nos lugares', () => {
  const prefs = { layout: 'destaque', destaque: 11, favoritas: [15, 11, 12] };
  assert.deepStrictEqual(a.calcularArranjo(IDS, prefs).lugares.slice(0, 3), [15, 12, null]);
});

test('destacar troca de lugar com o destaque atual', () => {
  const prefs = { layout: 'destaque', destaque: 20, favoritas: [15, 11, 12] };
  assert.deepStrictEqual(a.destacar(prefs, IDS, 11), { layout: 'destaque', destaque: 11, favoritas: [15, 20, 12] });
  // sem favoritas definidas: o arranjo padrão vira explícito antes da troca
  assert.deepStrictEqual(a.destacar(vazio, IDS, 13), { layout: 'grade', destaque: 13, favoritas: [11, 12, 10, 14, 15, 16, 17, 18, 19] });
  // câmera fora dos lugares (ex.: escolhida na grade): só vira destaque, o antigo destaque não entra nos lugares
  assert.deepStrictEqual(a.destacar(prefs, IDS, 21), { layout: 'destaque', destaque: 21, favoritas: [15, 11, 12] });
});

test('alternarFavorita marca, desmarca e respeita o limite de 9', () => {
  let r = a.alternarFavorita({ ...vazio, favoritas: [11] }, IDS, 12);
  assert.deepStrictEqual(r.prefs.favoritas, [11, 12]);
  r = a.alternarFavorita(r.prefs, IDS, 11);
  assert.deepStrictEqual(r.prefs.favoritas, [12]);
  const cheio = { ...vazio, favoritas: [11, 12, 13, 14, 15, 16, 17, 18, 19] };
  r = a.alternarFavorita(cheio, IDS, 20);
  assert.strictEqual(r.erro, 'Limite de 9 câmeras favoritas');
  assert.deepStrictEqual(r.prefs.favoritas, cheio.favoritas);
  // favoritas de câmeras que não existem mais não contam no limite
  r = a.alternarFavorita({ ...vazio, favoritas: [91, 92, 93, 94, 95, 96, 97, 98, 99] }, IDS, 20);
  assert.deepStrictEqual(r.prefs.favoritas, [20]);
});

test('ehFavorita considera o arranjo padrão quando não há favoritas', () => {
  assert.strictEqual(a.ehFavorita(vazio, IDS, 11), false);
  assert.strictEqual(a.ehFavorita({ ...vazio, favoritas: [11] }, IDS, 11), true);
});
