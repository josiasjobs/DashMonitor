const test = require('node:test');
const assert = require('node:assert');
const net = require('net');
const { cameraResponde } = require('../src/cameras/conexao');

async function servidor(t) {
  const s = net.createServer((c) => c.destroy());
  await new Promise((ok) => s.listen(0, '127.0.0.1', ok));
  t.after(() => s.listening && s.close());
  return { s, porta: s.address().port };
}

test('cameraResponde: porta RTSP aceitando conexão = on-line', async (t) => {
  const { porta } = await servidor(t);
  assert.strictEqual(await cameraResponde(`rtsp://127.0.0.1:${porta}/stream`), true);
});

test('cameraResponde: nada escutando na porta = off-line', async (t) => {
  const { s, porta } = await servidor(t);
  await new Promise((ok) => s.close(ok));
  assert.strictEqual(await cameraResponde(`rtsp://127.0.0.1:${porta}/stream`), false);
});

test('cameraResponde: endereço inválido = off-line, sem lançar erro', async () => {
  assert.strictEqual(await cameraResponde('não é uma url'), false);
});
