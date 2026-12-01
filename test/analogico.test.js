const test = require('node:test');
const assert = require('node:assert');
const A = require('../src/analogico');

test('int16 converte registrador sem sinal em inteiro com sinal', () => {
  assert.strictEqual(A.int16(65535), -1);
  assert.strictEqual(A.int16(32768), -32768);
  assert.strictEqual(A.int16(1000), 1000);
});

test('converter aplica ganho e offset e arredonda nas casas', () => {
  assert.strictEqual(A.converter(500, 0.12, -20, 1), 40);
  assert.strictEqual(A.converter(1000, 0.12, -20, 1), 100);
  assert.strictEqual(A.converter(0, 0.12, -20, 1), -20);
  assert.strictEqual(A.converter(800, 0.53, -311, 1), 113);
});

test('formatar usa pt-BR com unidade', () => {
  assert.strictEqual(A.formatar(47.2, 1, '°C'), '47,2 °C');
  assert.strictEqual(A.formatar(3, 0, 'm'), '3 m');
  assert.strictEqual(A.formatar(1234.5, 1, ''), '1.234,5');
  assert.strictEqual(A.formatar(null, 1, 'm'), '—');
});

test('avaliarAlarme alto com histerese', () => {
  const a = (valor, emAlarme) => A.avaliarAlarme({ valor, alto: 45, baixo: null, histerese: 2, emAlarme });
  assert.strictEqual(a(45, false), true);
  assert.strictEqual(a(44, true), true); // dentro da histerese mantém
  assert.strictEqual(a(43, true), false);
  assert.strictEqual(a(44.9, false), false);
});

test('avaliarAlarme baixo com histerese', () => {
  const a = (valor, emAlarme) => A.avaliarAlarme({ valor, alto: null, baixo: 20, histerese: 2, emAlarme });
  assert.strictEqual(a(20, false), true);
  assert.strictEqual(a(21, true), true);
  assert.strictEqual(a(22, true), false);
});

test('avaliarAlarme sem limites nunca alarma; com os dois, qualquer um liga', () => {
  assert.strictEqual(A.avaliarAlarme({ valor: 999, alto: null, baixo: null, histerese: 0, emAlarme: false }), false);
  const b = (valor) => A.avaliarAlarme({ valor, alto: 45, baixo: 20, histerese: 0, emAlarme: false });
  assert.strictEqual(b(50), true);
  assert.strictEqual(b(10), true);
  assert.strictEqual(b(30), false);
});

const BOILER = { ganho: 0.12, offset_valor: -20, casas: 1, alarme_alto: 45, alarme_baixo: null, histerese: 2, unidade: '°C' };

test('avaliarLeitura devolve transições de alarme e trata registrador negativo', () => {
  assert.deepStrictEqual(A.avaliarLeitura({ ...BOILER, em_alarme: false }, 600),
    { valor_bruto: 600, valor_num: 52, em_alarme: true, tipo: 'alarme' });
  assert.strictEqual(A.avaliarLeitura({ ...BOILER, em_alarme: true }, 500).tipo, 'normalizado');
  assert.strictEqual(A.avaliarLeitura({ ...BOILER, em_alarme: false }, 500).tipo, null);
  assert.strictEqual(A.avaliarLeitura({ ...BOILER, em_alarme: false }, 65535).valor_bruto, -1);
});

test('mensagemEvento descreve alarme alto, baixo e normalização', () => {
  assert.strictEqual(A.mensagemEvento({ rotulo: 'Boiler', ponto: BOILER, valor: 47.2, tipo: 'alarme' }),
    'Boiler: 47,2 °C — ALARME (acima de 45,0 °C)');
  const nivel = { casas: 1, unidade: 'm', alarme_alto: null, alarme_baixo: 20 };
  assert.strictEqual(A.mensagemEvento({ rotulo: 'Caixa', ponto: nivel, valor: 18, tipo: 'alarme' }),
    'Caixa: 18,0 m — ALARME (abaixo de 20,0 m)');
  assert.strictEqual(A.mensagemEvento({ rotulo: 'Boiler', ponto: BOILER, valor: 40, tipo: 'normalizado' }),
    'Boiler: 40,0 °C — normalizado');
});

function exigir(cond, msg) { if (!cond) throw new Error(msg); }

test('validar normaliza entrada do formulário (vírgula decimal, vazios viram null)', () => {
  assert.deepStrictEqual(
    A.validar({ ganho: '0,12', offset_valor: '-20', unidade: ' °C ', casas: '1', alarme_alto: '45', alarme_baixo: '', histerese: '' }, 'AI2', exigir),
    { ganho: 0.12, offset_valor: -20, unidade: '°C', casas: 1, alarme_alto: 45, alarme_baixo: null, histerese: 0, escala_min: null, escala_max: null });
});

test('validar: escala mínima/máxima vêm juntas e a mínima é menor que a máxima', () => {
  const ok = A.validar({ ganho: 1, escala_min: '10', escala_max: '60,5' }, 'AI3', exigir);
  assert.strictEqual(ok.escala_min, 10);
  assert.strictEqual(ok.escala_max, 60.5);
  assert.throws(() => A.validar({ ganho: 1, escala_min: '10' }, 'AI3', exigir), /AI3: informe a escala/);
  assert.throws(() => A.validar({ ganho: 1, escala_max: '10' }, 'AI3', exigir), /AI3: informe a escala/);
  assert.throws(() => A.validar({ ganho: 1, escala_min: '60', escala_max: '60' }, 'AI3', exigir), /AI3: a escala mínima/);
  assert.throws(() => A.validar({ ganho: 1, escala_min: 'x', escala_max: '5' }, 'AI3', exigir), /AI3/);
});

test('validar rejeita ganho 0, limites invertidos, casas fora da faixa e histerese negativa', () => {
  assert.throws(() => A.validar({ ganho: 0 }, 'AI1', exigir), /AI1/);
  assert.throws(() => A.validar({ ganho: 1, alarme_baixo: 30, alarme_alto: 20 }, 'AI1', exigir), /AI1/);
  assert.throws(() => A.validar({ ganho: 1, casas: 5 }, 'AI1', exigir), /AI1/);
  assert.throws(() => A.validar({ ganho: 1, histerese: -1 }, 'AI1', exigir), /AI1/);
});

test('periodoParaSegundos converte os períodos aceitos do histórico', () => {
  assert.strictEqual(A.periodoParaSegundos('1h'), 3600);
  assert.strictEqual(A.periodoParaSegundos('24h'), 86400);
  assert.strictEqual(A.periodoParaSegundos('30d'), 2592000);
  assert.strictEqual(A.periodoParaSegundos('2h'), null);
  assert.strictEqual(A.periodoParaSegundos(undefined), null);
});

test('avaliarAlarme com os dois limites: a histerese de um lado não prende o alarme do outro', () => {
  const a = (valor, emAlarme) => A.avaliarAlarme({ valor, alto: 30, baixo: 20, histerese: 4, emAlarme });
  assert.strictEqual(a(25, true), false); // no meio da faixa normaliza
  assert.strictEqual(a(27, true), true);  // ainda dentro da histerese do alto
  assert.strictEqual(a(23, true), true);  // ainda dentro da histerese do baixo
  assert.strictEqual(a(25.5, true), false);
});

test('validar rejeita histerese que não deixa faixa normal entre os dois limites', () => {
  assert.throws(() => A.validar({ ganho: 1, alarme_baixo: 20, alarme_alto: 30, histerese: 6 }, 'AI3', exigir), /AI3: a histerese/);
  assert.throws(() => A.validar({ ganho: 1, alarme_baixo: 20, alarme_alto: 30, histerese: 5 }, 'AI3', exigir), /AI3/);
  assert.strictEqual(A.validar({ ganho: 1, alarme_baixo: 20, alarme_alto: 30, histerese: 4 }, 'AI3', exigir).histerese, 4);
});
