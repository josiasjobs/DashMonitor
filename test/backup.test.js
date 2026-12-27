const test = require('node:test');
const assert = require('node:assert');
const B = require('../src/backup');
const { adaptar } = B;

const base = (versao, extra = {}) => ({
  formato: 'dashmonitor-config', versao, gerado_em: '2026-11-30T00:00:00Z', imagens: {},
  tabelas: {
    categorias: [{ id: 1, chave: 'generico' }],
    locais: [{ id: 1, nome: 'S', imagem_mapa: null }],
    edificios: [{ id: 1, local_id: 1 }],
    dispositivos: [{ id: 1, edificio_id: 1 }],
    pontos: [{ id: 1, dispositivo_id: 1, card_posicao: 3 }, { id: 2, dispositivo_id: 1, card_posicao: 4 }, { id: 3, dispositivo_id: 1, card_posicao: 7 }],
    comandos: [], cameras: [], camera_gatilhos: [],
    ...extra,
  },
});

test('backup versão 2 com grupo de gráficos é válido e os pontos podem apontar para o grupo', () => {
  const b = base(2, { grupos_grafico: [{ id: 5, dispositivo_id: 1, nome: 'G', tipo: 'generico', card_posicao: 0 }] });
  b.tabelas.pontos[0].grupo_id = 5;
  assert.doesNotThrow(() => B.validar(b));
});

test('ponto que aponta para grupo inexistente invalida o backup', () => {
  const b = base(2, { grupos_grafico: [] });
  b.tabelas.pontos[0].grupo_id = 9;
  assert.throws(() => B.validar(b), /grupos_grafico inexistente/);
});

test('grupo que aponta para dispositivo inexistente invalida o backup', () => {
  const b = base(2, { grupos_grafico: [{ id: 5, dispositivo_id: 99, nome: 'G', tipo: 'generico' }] });
  assert.throws(() => B.validar(b), /dispositivos inexistente/);
});

test('backup antigo (versão 1, sem grupos) continua válido', () => {
  assert.doesNotThrow(() => B.validar(base(1)));
});

test('adaptar: backup versão 1 desloca +1 os cards da coluna direita (>= 4), uma vez', () => {
  const novo = B.adaptar(base(1));
  assert.deepStrictEqual(novo.tabelas.pontos.map((p) => p.card_posicao), [3, 5, 8]);
});

test('adaptar: backup versão 2 não muda posições', () => {
  const novo = B.adaptar(base(2));
  assert.deepStrictEqual(novo.tabelas.pontos.map((p) => p.card_posicao), [3, 4, 7]);
});

test('adaptar: não altera o objeto original e mantém posição nula', () => {
  const b = base(1);
  b.tabelas.pontos.push({ id: 4, dispositivo_id: 1, card_posicao: null });
  const novo = B.adaptar(b);
  assert.strictEqual(novo.tabelas.pontos[3].card_posicao, null);
  assert.strictEqual(b.tabelas.pontos[1].card_posicao, 4);
});

test('adaptar: backup com os nomes antigos de tabela e coluna passa a usar "locais" e "local_id"', () => {
  const b = base(2);
  b.tabelas.saloes = b.tabelas.locais;
  delete b.tabelas.locais;
  b.tabelas.edificios = [{ id: 1, salao_id: 1 }];
  b.tabelas.cameras = [{ id: 1, salao_id: 1 }];
  const novo = B.adaptar(b);
  assert.deepStrictEqual(novo.tabelas.edificios, [{ id: 1, local_id: 1 }]);
  assert.deepStrictEqual(novo.tabelas.cameras, [{ id: 1, local_id: 1 }]);
  assert.strictEqual('saloes' in novo.tabelas, false);
  assert.doesNotThrow(() => B.validar(novo));
});

const comGrupoCameras = (itens) => base(3, {
  cameras: [{ id: 7, local_id: 1 }],
  grupos_camera: [{ id: 4, local_id: 1, nome: 'Portaria' }],
  grupos_camera_itens: itens,
});

test('backup com grupos de câmeras é válido; sem eles (antigo) continua válido', () => {
  assert.doesNotThrow(() => B.validar(comGrupoCameras([{ id: 1, grupo_id: 4, camera_id: 7 }])));
  assert.doesNotThrow(() => B.validar(base(3)));
});

test('item de grupo que aponta para câmera ou grupo inexistente invalida o backup', () => {
  assert.throws(() => B.validar(comGrupoCameras([{ id: 1, grupo_id: 4, camera_id: 99 }])), /cameras inexistente/);
  assert.throws(() => B.validar(comGrupoCameras([{ id: 1, grupo_id: 99, camera_id: 7 }])), /grupos_camera inexistente/);
});

test('adaptar: backup sem pontos.card marca os que têm posição', () => {
  const b = { versao: 3, tabelas: { pontos: [{ id: 1, card_posicao: 2 }, { id: 2, card_posicao: null }, { id: 3, card_posicao: null, card: true }] } };
  assert.deepStrictEqual(adaptar(b).tabelas.pontos.map((p) => p.card), [true, false, true]);
  assert.strictEqual('card' in b.tabelas.pontos[0], false); // o objeto recebido não muda
});
