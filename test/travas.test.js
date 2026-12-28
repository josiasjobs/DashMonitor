const test = require('node:test');
const assert = require('node:assert');
const { travarLocais } = require('../src/travas');

test('travarLocais trava numa única consulta, em ordem de id, sem repetidos nem vazios', async () => {
  const consultas = [];
  await travarLocais({ query: async (sql, params) => { consultas.push([sql, params]); return { rows: [] }; } }, 3, '1', 3, null, undefined);
  assert.strictEqual(consultas.length, 1);
  assert.match(consultas[0][0], /ORDER BY id FOR UPDATE/);
  assert.deepStrictEqual(consultas[0][1], [[1, 3]]);
});

test('travarLocais sem nenhum local não consulta', async () => {
  await travarLocais({ query: async () => assert.fail('não devia consultar') }, undefined);
});
