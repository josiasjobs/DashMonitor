const test = require('node:test');
const assert = require('node:assert');

let g;
test.before(async () => { g = await import('../public/js/gatilhos.js'); });

const GAT = (id, camera_id, extra = {}) => ({ id, camera_id, ponto_id: id * 10, canto: 'sd', tamanho: 'm', manter_s: 0, ...extra });
/** roda calcularJanelas com um mapa gatilhoId -> ativo */
function calc(gatilhos, ativos, estado, agora) {
  return g.calcularJanelas({ gatilhos, ativo: (x) => !!ativos[x.id], estado, agora });
}
const cams = (r) => r.janelas.map((j) => j.camera_id);

test('gatilhoAtivo respeita online e horário', () => {
  assert.strictEqual(g.gatilhoAtivo({ valor: true }, { online: true }), true);
  assert.strictEqual(g.gatilhoAtivo({ valor: true }, { online: false }), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: true, fora_horario: true }, { online: true }), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: null }, { online: true }), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: false }, { online: true }), false);
  assert.strictEqual(g.gatilhoAtivo(undefined, { online: true }), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: true }, undefined), false);
});

test('gatilhoAtivo com quando = desligado', () => {
  assert.strictEqual(g.gatilhoAtivo({ valor: false }, { online: true }, 'desligado'), true);
  assert.strictEqual(g.gatilhoAtivo({ valor: true }, { online: true }, 'desligado'), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: null }, { online: true }, 'desligado'), false, 'sem leitura não aciona');
  assert.strictEqual(g.gatilhoAtivo({ valor: false }, { online: false }, 'desligado'), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: false, fora_horario: true }, { online: true }, 'desligado'), false);
  assert.strictEqual(g.gatilhoAtivo({ valor: true }, { online: true }, 'ligado'), true);
});

test('abre quando ativo e fecha ao desligar sem manter_s', () => {
  const estado = new Map();
  const gs = [GAT(1, 5)];
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 0)), []);
  const r = calc(gs, { 1: true }, estado, 100);
  assert.deepStrictEqual(r.janelas, [{ camera_id: 5, canto: 'sd', tamanho: 'm', gatilho_id: 1 }]);
  assert.strictEqual(r.proximaRevisaoMs, null);
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 200)), []);
});

test('manter_s segura aberta e informa a próxima revisão', () => {
  const estado = new Map();
  const gs = [GAT(1, 5, { manter_s: 10 })];
  calc(gs, { 1: true }, estado, 0);
  calc(gs, {}, estado, 1000);           // desligou em t=1000
  const r = calc(gs, {}, estado, 5000);
  assert.deepStrictEqual(cams(r), [5]);
  assert.strictEqual(r.proximaRevisaoMs, 6000); // 1000 + 10000 - 5000
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 11001)), []);
});

test('o tempo de manter_s conta a partir de quando desligou', () => {
  const estado = new Map();
  const gs = [GAT(1, 5, { manter_s: 10 })];
  calc(gs, { 1: true }, estado, 0);
  calc(gs, { 1: true }, estado, 60000);  // ficou ligado 1 min
  const r = calc(gs, {}, estado, 61000); // desligou agora
  assert.deepStrictEqual(cams(r), [5]);
  assert.strictEqual(r.proximaRevisaoMs, 10000);
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 70000)), [5]);
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 71001)), []);
});

test('reativar dentro de manter_s mantém aberta', () => {
  const estado = new Map();
  const gs = [GAT(1, 5, { manter_s: 10 })];
  calc(gs, { 1: true }, estado, 0);
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 1000)), [5]);
  assert.deepStrictEqual(cams(calc(gs, { 1: true }, estado, 3000)), [5]);
  assert.strictEqual(estado.get(1).ultimoAtivoEm, 3000);
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 12000)), [5]); // 3000 + 10000 > 12000
});

test('dispensar fecha até a próxima subida', () => {
  const estado = new Map();
  const gs = [GAT(1, 5, { manter_s: 10 })];
  calc(gs, { 1: true }, estado, 0);
  g.dispensar(estado, [1]);
  assert.deepStrictEqual(cams(calc(gs, { 1: true }, estado, 100)), []);
  assert.deepStrictEqual(cams(calc(gs, {}, estado, 200)), [], 'não volta durante o manter_s');
  assert.deepStrictEqual(cams(calc(gs, { 1: true }, estado, 300)), [5], 'volta no próximo acionamento');
});

test('mesma câmera em dois gatilhos vira uma janela com o canto do menor id', () => {
  const estado = new Map();
  const gs = [GAT(7, 5, { canto: 'ie' }), GAT(3, 5, { canto: 'se', tamanho: 'g' }), GAT(9, 6)];
  const r = calc(gs, { 7: true, 3: true, 9: true }, estado, 0);
  assert.deepStrictEqual(r.janelas, [
    { camera_id: 5, canto: 'se', tamanho: 'g', gatilho_id: 3 },
    { camera_id: 6, canto: 'sd', tamanho: 'm', gatilho_id: 9 },
  ]);
  // só o de id maior ativo: a janela usa o canto dele
  assert.deepStrictEqual(calc(gs, { 7: true }, new Map(), 0).janelas, [{ camera_id: 5, canto: 'ie', tamanho: 'm', gatilho_id: 7 }]);
});

test('já ativo na primeira avaliação abre', () => {
  assert.deepStrictEqual(cams(calc([GAT(1, 5)], { 1: true }, new Map(), 123456)), [5]);
});

test('gatilho removido do cadastro sai do estado', () => {
  const estado = new Map();
  calc([GAT(1, 5), GAT(2, 6)], { 1: true, 2: true }, estado, 0);
  calc([GAT(2, 6)], { 2: true }, estado, 10);
  assert.deepStrictEqual([...estado.keys()], [2]);
});
