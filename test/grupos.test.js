const test = require('node:test');
const assert = require('node:assert');
const G = require('../src/grupos');

const pontos = [1, 2, 3, 4, 5].map((id) => ({ id, dispositivo_id: 7 }));
const ok = (corpo) => G.validarGrupo(corpo, pontos, 7);

test('grupo válido: nome aparado e pontos na ordem recebida', () => {
  const r = ok({ nome: " Caixa d'água ", tipo: 'caixa_dagua', ponto_ids: [3, 4, 1] });
  assert.deepStrictEqual(r, { erro: null, valor: { nome: "Caixa d'água", tipo: 'caixa_dagua', pontoIds: [3, 4, 1] } });
});

test('tipo ausente vira generico; ids numéricos em texto são aceitos', () => {
  const r = ok({ nome: 'T', ponto_ids: ['2'] });
  assert.strictEqual(r.valor.tipo, 'generico');
  assert.deepStrictEqual(r.valor.pontoIds, [2]);
});

test('erros de validação com a mensagem exata', () => {
  assert.strictEqual(ok({ nome: '  ', ponto_ids: [1] }).erro, 'Informe o nome do grupo');
  assert.strictEqual(ok({ nome: 'x', tipo: 'banana', ponto_ids: [1] }).erro, 'Tipo de grupo inválido');
  assert.strictEqual(ok({ nome: 'x', ponto_ids: [] }).erro, 'Escolha de 1 a 3 pontos analógicos');
  assert.strictEqual(ok({ nome: 'x', ponto_ids: [1, 2, 3, 4] }).erro, 'Escolha de 1 a 3 pontos analógicos');
  assert.strictEqual(ok({ nome: 'x' }).erro, 'Escolha de 1 a 3 pontos analógicos');
  assert.strictEqual(ok({ nome: 'x', ponto_ids: [1, 1] }).erro, 'Ponto repetido no grupo');
  assert.strictEqual(ok({ nome: 'x', ponto_ids: [99] }).erro, 'Ponto inválido: só entradas analógicas deste dispositivo');
});

test('ponto de outro dispositivo é inválido', () => {
  const r = G.validarGrupo({ nome: 'x', ponto_ids: [1] }, pontos, 8);
  assert.strictEqual(r.erro, 'Ponto inválido: só entradas analógicas deste dispositivo');
});
