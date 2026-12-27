const test = require('node:test');
const assert = require('node:assert');
const T = require('../src/telas');

test('o administrador acessa as duas telas', () => {
  assert.ok(T.podeTela({ papel: 'admin', telas: [] }, 'mapa'));
  assert.ok(T.podeTela({ papel: 'admin' }, 'cameras'));
});

test('monitor só acessa as telas marcadas', () => {
  const u = { papel: 'visualizador', telas: ['cameras'] };
  assert.ok(T.podeTela(u, 'cameras'));
  assert.ok(!T.podeTela(u, 'mapa'));
});

test('sessão antiga de monitor, sem a lista de telas, continua com as duas', () => {
  assert.ok(T.podeTela({ papel: 'visualizador' }, 'mapa'));
});

test('telasDoCadastro valida as telas do monitor', () => {
  assert.deepStrictEqual(T.telasDoCadastro('visualizador', ['cameras', 'mapa', 'mapa']), ['mapa', 'cameras']);
  assert.strictEqual(T.telasDoCadastro('visualizador', []), null);
  assert.strictEqual(T.telasDoCadastro('visualizador', ['config']), null);
  assert.strictEqual(T.telasDoCadastro('visualizador', 'mapa'), null);
  assert.deepStrictEqual(T.telasDoCadastro('admin', undefined), ['mapa', 'cameras']);
});

test('podeAcionar: admin sempre; monitor só liberado e com a tela Painel', () => {
  assert.ok(T.podeAcionar({ papel: 'admin' }, false));
  assert.ok(T.podeAcionar({ papel: 'visualizador', telas: ['mapa'] }, true));
  assert.ok(!T.podeAcionar({ papel: 'visualizador', telas: ['mapa'] }, false));
  assert.ok(!T.podeAcionar({ papel: 'visualizador', telas: ['cameras'] }, true));
});
