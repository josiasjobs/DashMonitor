const test = require('node:test');
const assert = require('node:assert');

let G;
test.before(async () => { G = await import('../public/js/geometria-imagem.js'); });

const inteiro = { x: 0, y: 0, w: 100, h: 100 };
const perto = (obtido, x, y) => {
  assert.ok(Math.abs(obtido.x - x) < 0.01 && Math.abs(obtido.y - y) < 0.01, `obtido ${JSON.stringify(obtido)}, esperado ${x},${y}`);
};

test('dimensões da imagem girada', () => {
  assert.deepStrictEqual(G.dimensoesGiradas(200, 100, 90), { largura: 100, altura: 200 });
  assert.deepStrictEqual(G.dimensoesGiradas(200, 100, 0), { largura: 200, altura: 100 });
  assert.deepStrictEqual(G.dimensoesGiradas(100, 100, 45), { largura: 141, altura: 141 });
});

test('sem giro nem recorte o ponto não muda', () => {
  perto(G.transformarPonto({ x: 20, y: 70 }, { largura: 200, altura: 100, angulo: 0, recorte: inteiro }), 20, 70);
});

test('giro horário de 90° leva o canto superior esquerdo ao superior direito', () => {
  perto(G.transformarPonto({ x: 0, y: 0 }, { largura: 200, altura: 100, angulo: 90, recorte: inteiro }), 100, 0);
  perto(G.transformarPonto({ x: 100, y: 0 }, { largura: 200, altura: 100, angulo: 90, recorte: inteiro }), 100, 100);
});

test('recorte reposiciona o ponto em relação à área mantida', () => {
  const t = { largura: 200, altura: 100, angulo: 0, recorte: { x: 50, y: 0, w: 50, h: 100 } };
  perto(G.transformarPonto({ x: 75, y: 40 }, t), 50, 40);
});

test('ponto que fica fora do recorte é levado à borda e marcado', () => {
  const t = { largura: 200, altura: 100, angulo: 0, recorte: { x: 50, y: 0, w: 50, h: 100 } };
  const p = G.transformarPonto({ x: 10, y: 40 }, t);
  perto(p, 0, 40);
  assert.strictEqual(p.fora, true);
});
