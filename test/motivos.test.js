const test = require('node:test');
const assert = require('node:assert');

test('combinarMotivos: um "eventos" logo após "config" não pode engolir a atualização do cadastro', async () => {
  const { combinarMotivos } = await import('../public/js/motivos.js');
  assert.strictEqual(combinarMotivos(null, 'config'), 'config');
  assert.strictEqual(combinarMotivos('eventos', 'eventos'), 'eventos');
  assert.strictEqual(combinarMotivos('config', 'eventos'), 'tudo');
  assert.strictEqual(combinarMotivos('eventos', 'config'), 'tudo');
  assert.strictEqual(combinarMotivos('tudo', 'eventos'), 'tudo');
});
