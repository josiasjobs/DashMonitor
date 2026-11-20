const test = require('node:test');
const assert = require('node:assert');

let u;
test.before(async () => { u = await import('../public/js/status-ponto.js'); });

const ONLINE = { monitorando: true, online: true };
const AI = (extra = {}) => ({ tipo_io: 'AI', valor_num: 47.2, casas: 1, unidade: '°C', em_alarme: false, fora_horario: false, ...extra });

test('formatarValor usa vírgula decimal e unidade', () => {
  assert.strictEqual(u.formatarValor(47.2, 1, '°C'), '47,2 °C');
  assert.strictEqual(u.formatarValor(3, 0, 'm'), '3 m');
  assert.strictEqual(u.formatarValor(null, 1, 'm'), '—');
});

test('textoStatus de ponto analógico mostra o valor com unidade', () => {
  assert.strictEqual(u.textoStatus(AI(), ONLINE), '47,2 °C');
});

test('textoStatus de analógico sem leitura distingue fora do horário', () => {
  assert.strictEqual(u.textoStatus(AI({ valor_num: null, fora_horario: true }), ONLINE), 'Fora do horário');
  assert.strictEqual(u.textoStatus(AI({ valor_num: null }), ONLINE), 'Aguardando leitura');
});

test('statusPonto de analógico: nd, al, on e of', () => {
  assert.strictEqual(u.statusPonto(AI({ valor_num: null }), ONLINE), 'nd');
  assert.strictEqual(u.statusPonto(AI({ em_alarme: true }), ONLINE), 'al');
  assert.strictEqual(u.statusPonto(AI(), ONLINE), 'on');
  assert.strictEqual(u.statusPonto(AI(), { monitorando: true, online: false }), 'of');
});

test('statusPonto e textoStatus digitais continuam iguais', () => {
  const p = { tipo_io: 'I', valor: true, em_alarme: false, texto_ligado: 'Aberta', texto_desligado: 'Fechada' };
  assert.strictEqual(u.statusPonto(p, ONLINE), 'on');
  assert.strictEqual(u.textoStatus(p, ONLINE), 'Aberta');
});
