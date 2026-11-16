const test = require('node:test');
const assert = require('node:assert');
const { urlComCredenciais, mascarar, argumentosFfmpeg, SeparadorJpeg } = require('../src/cameras/util');

test('urlComCredenciais codifica', () => {
  assert.strictEqual(urlComCredenciais('rtsp://10.0.0.5:554/sub', 'adm', 'p@ss:#/1'), 'rtsp://adm:p%40ss%3A%23%2F1@10.0.0.5:554/sub');
  assert.strictEqual(urlComCredenciais('rtsp://h/x', null, null), 'rtsp://h/x');
  assert.strictEqual(urlComCredenciais('rtsps://h/x', 'u', null), 'rtsps://u@h/x');
});

test('mascarar oculta a senha', () => {
  const saida = mascarar('erro em rtsp://adm:p%40ss@h e p@ss', 'p@ss');
  assert.ok(!saida.includes('p@ss'));
  assert.ok(!saida.includes('p%40ss'));
  assert.ok(saida.includes('***'));
  assert.strictEqual(mascarar('nada a esconder', null), 'nada a esconder');
});

test('argumentosFfmpeg tem os parâmetros fixos', () => {
  const a = argumentosFfmpeg('rtsp://h/x');
  const par = (x, y) => a[a.indexOf(x) + 1] === y;
  assert.deepStrictEqual(a.slice(0, 3), ['-nostdin', '-loglevel', 'error']);
  assert.ok(par('-rtsp_transport', 'tcp'));
  assert.ok(par('-i', 'rtsp://h/x'));
  assert.ok(par('-timeout', '10000000'), 'timeout de leitura RTSP (µs)');
  assert.ok(a.indexOf('-timeout') < a.indexOf('-i'), '-timeout é opção de entrada');
  assert.ok(a.includes('-an'));
  assert.ok(par('-vf', "fps=10,scale=-2:'min(480,ih)'"));
  assert.ok(par('-c:v', 'mjpeg'));
  assert.ok(par('-q:v', '7'));
  assert.ok(par('-f', 'image2pipe'));
  assert.strictEqual(a.at(-1), 'pipe:1');
});

test('SeparadorJpeg junta e separa quadros', () => {
  const q1 = Buffer.from([0xff, 0xd8, 0x01, 0xff, 0xd9]);
  const q2 = Buffer.from([0xff, 0xd8, 0x02, 0xff, 0xd9]);
  const tudo = Buffer.concat([Buffer.from([0x00, 0x11]), q1, q2]); // lixo antes do 1º quadro
  const quadros = [];
  const s = new SeparadorJpeg((q) => quadros.push(q));
  // cortes no meio dos marcadores FFD8 / FFD9
  s.escrever(tudo.subarray(0, 3));
  s.escrever(tudo.subarray(3, 6));
  s.escrever(tudo.subarray(6, 8));
  s.escrever(tudo.subarray(8));
  assert.strictEqual(quadros.length, 2);
  assert.deepStrictEqual(quadros[0], q1);
  assert.deepStrictEqual(quadros[1], q2);
});
