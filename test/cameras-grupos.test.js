const test = require('node:test');
const assert = require('node:assert');
const { validarGrupoCameras } = require('../src/cameras/grupos');

const exigir = (c, m) => { if (!c) throw new Error(m); };

test('grupo de câmeras: apara o nome, converte os ids e remove repetidos', () => {
  assert.deepStrictEqual(validarGrupoCameras({ nome: ' Portaria ', cameras: [2, '3', 2] }, exigir), { nome: 'Portaria', cameras: [2, 3] });
});

test('grupo de câmeras: pode ficar vazio', () => {
  assert.deepStrictEqual(validarGrupoCameras({ nome: 'Vazio' }, exigir), { nome: 'Vazio', cameras: [] });
});

test('grupo de câmeras: recusa nome vazio e câmera inválida', () => {
  assert.throws(() => validarGrupoCameras({ nome: '  ' }, exigir), /nome do grupo/);
  assert.throws(() => validarGrupoCameras({ nome: 'x', cameras: ['a'] }, exigir), /Câmera inválida/);
});
