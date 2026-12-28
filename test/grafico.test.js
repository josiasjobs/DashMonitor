const test = require('node:test');
const assert = require('node:assert');

let g;
test.before(async () => { g = await import('../public/js/grafico.js'); });

test('calcularEscala cobre os dados com marcas crescentes e em número razoável', () => {
  const e = g.calcularEscala(0, 100, []);
  assert.ok(e.min <= 0 && e.max >= 100);
  assert.ok(e.marcas.length >= 3 && e.marcas.length <= 8);
  assert.ok(e.marcas.every((m, i) => i === 0 || m > e.marcas[i - 1]));
  assert.ok(e.marcas.every((m) => m >= e.min && m <= e.max));
});

test('calcularEscala abre intervalo quando min e max são iguais', () => {
  const e = g.calcularEscala(40, 40, []);
  assert.ok(e.max > e.min && e.min <= 40 && e.max >= 40);
});

test('calcularEscala inclui os limites de alarme (ignorando null)', () => {
  const e = g.calcularEscala(40, 44, [45, null]);
  assert.ok(e.max >= 45);
  const b = g.calcularEscala(40, 44, [null, 38]);
  assert.ok(b.min <= 38);
});

test('calcularEscala sem dados devolve escala 0..1', () => {
  assert.deepStrictEqual(g.calcularEscala(null, null, []), { min: 0, max: 1, marcas: [0, 1] });
});

test('rotulosTempo: HH:mm até 24 h e dd/MM HH:mm acima', () => {
  const fim = Date.now();
  const curto = g.rotulosTempo(fim - 3600 * 1000, fim);
  assert.ok(curto.length >= 4 && curto.length <= 6);
  assert.ok(curto.every((r) => /^\d{2}:\d{2}$/.test(r.texto)));
  const longo = g.rotulosTempo(fim - 7 * 86400 * 1000, fim);
  assert.ok(longo.every((r) => /^\d{2}\/\d{2} \d{2}:\d{2}$/.test(r.texto)));
  assert.ok(longo.every((r, i) => i === 0 || r.t > longo[i - 1].t));
});

test('caminhoLinha: segmento contínuo, lacuna quebra a linha, vazio dá texto vazio', () => {
  const id = (v) => v;
  const continuo = g.caminhoLinha([[0, 5], [1, 6], [2, 7]], id, id);
  assert.ok(continuo.startsWith('M'));
  assert.strictEqual((continuo.match(/L/g) || []).length, 2);
  const buraco = g.caminhoLinha([[0, 1], [1, 1], [2, 1], [3, 1], [100, 1], [101, 1]], id, id);
  assert.strictEqual((buraco.match(/M/g) || []).length, 2);
  assert.strictEqual(g.caminhoLinha([], id, id), '');
  const unico = g.caminhoLinha([[5, 5]], id, id);
  assert.ok(unico.includes('M') && unico.includes('L')); // ponto isolado vira traço de comprimento zero (aparece com linecap redondo)
});

const historico = (extra = {}) => ({
  pontos: [[Date.now() - 3600000, 10], [Date.now() - 1800000, 20]], min: 10, max: 20, casas: 1, unidade: 'm³',
  alarme_alto: 18, alarme_baixo: 12, ...extra,
});

test('montarSvg compacto: viewBox pequeno, linha, limites tracejados e sem captura de mouse', () => {
  const svg = g.montarSvg(historico(), '6h', (s) => s, { compacto: true });
  assert.ok(svg.includes('viewBox="0 0 360 110"'));
  assert.ok(svg.includes('<path'));
  assert.strictEqual((svg.match(/stroke-dasharray/g) || []).length, 2);
  assert.ok(!svg.includes('data-captura'));
  assert.ok(!svg.includes('data-dica'));
});

test('montarSvg normal mantém o gráfico do modal (viewBox 760x340, captura de mouse, dica)', () => {
  const svg = g.montarSvg(historico(), '24h', (s) => s);
  assert.ok(svg.includes('viewBox="0 0 760 340"'));
  assert.ok(svg.includes('data-captura'));
  assert.ok(svg.includes('data-dica'));
});

test('montarSvg sem limites de alarme não desenha linhas tracejadas', () => {
  const svg = g.montarSvg(historico({ alarme_alto: null, alarme_baixo: null }), '6h', (s) => s, { compacto: true });
  assert.ok(!svg.includes('stroke-dasharray'));
});

test('abrirGrafico de um ponto que já não existe não faz nada (nem lança erro)', async () => {
  const { abrirGrafico } = await import('../public/js/grafico.js');
  await assert.doesNotReject(() => abrirGrafico(undefined));
});
