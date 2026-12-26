const test = require('node:test');
const assert = require('node:assert');

const modulo = import('../public/js/grupos-cameras.js');
const cameras = [{ id: 1 }, { id: 2 }, { id: 3 }];
const grupos = [
  { id: 10, local_id: 1, nome: 'Portaria', cameras: [2, 9] },
  { id: 11, local_id: 1, nome: 'Ágora', cameras: [] },
  { id: 12, local_id: 2, nome: 'Outro', cameras: [1] },
];

test('gruposDoLocal: só os do local, em ordem alfabética, só com câmeras ativas', async () => {
  const { gruposDoLocal } = await modulo;
  const lista = gruposDoLocal(grupos, 1, cameras);
  assert.deepStrictEqual(lista.map((g) => g.id), [11, 10]);
  assert.deepStrictEqual(lista[1].cameras, [{ id: 2 }]);
  assert.deepStrictEqual(gruposDoLocal(undefined, 1, cameras), []);
});

test('filtrarPorGrupo: câmeras do grupo; sem grupo (ou excluído) mostra todas', async () => {
  const { gruposDoLocal, filtrarPorGrupo } = await modulo;
  const lista = gruposDoLocal(grupos, 1, cameras);
  assert.deepStrictEqual(filtrarPorGrupo(cameras, lista, 10), { grupoId: 10, cameras: [{ id: 2 }] });
  assert.deepStrictEqual(filtrarPorGrupo(cameras, lista, 11), { grupoId: 11, cameras: [] });
  assert.deepStrictEqual(filtrarPorGrupo(cameras, lista, 99), { grupoId: null, cameras });
  assert.deepStrictEqual(filtrarPorGrupo(cameras, lista, null), { grupoId: null, cameras });
});

test('alternarGrupo: clicar no grupo selecionado desmarca', async () => {
  const { alternarGrupo } = await modulo;
  assert.strictEqual(alternarGrupo(10, 10), null);
  assert.strictEqual(alternarGrupo(10, 11), 11);
  assert.strictEqual(alternarGrupo(null, 10), 10);
});

test('chavePrefsTela: sem grupo usa a chave já existente; cada grupo tem a sua', async () => {
  const { chavePrefsTela } = await modulo;
  assert.strictEqual(chavePrefsTela(1, null), 'cameras-tela:1');
  assert.strictEqual(chavePrefsTela(1, 10), 'cameras-tela:1:g10');
});
