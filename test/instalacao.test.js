const test = require('node:test');
const assert = require('node:assert');
const { validarInstalacao } = require('../src/instalacao');

const ok = { local: ' Sede ', login: ' admin ', senha: 'segredo1' };

test('validarInstalacao: aceita e apara nome do local e usuário, sem mexer na senha', () => {
  assert.deepStrictEqual(validarInstalacao({ ...ok, senha: ' segredo1 ' }), { local: 'Sede', login: 'admin', senha: ' segredo1 ' });
});

test('validarInstalacao: recusa dados faltando ou senha curta com erro 400', () => {
  for (const corpo of [undefined, { ...ok, local: '  ' }, { ...ok, login: '' }, { ...ok, senha: '12345' }]) {
    assert.throws(() => validarInstalacao(corpo), (e) => e.status === 400, JSON.stringify(corpo));
  }
});
