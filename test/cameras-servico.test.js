const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const { EventEmitter } = require('events');
const { ServicoCameras } = require('../src/cameras/servico');

const FALSO = path.join(__dirname, '..', 'tools', 'teste', 'ffmpeg-falso.js');
const espera = (ms) => new Promise((r) => setTimeout(r, ms));

class WsFalso extends EventEmitter {
  constructor() { super(); this.readyState = 1; this.bufferedAmount = 0; this.recebidos = []; this.fechado = null; }
  send(dado) { this.recebidos.push(dado); }
  close(codigo, motivo) { this.fechado = { codigo, motivo }; this.readyState = 3; this.emit('close'); }
  get binarios() { return this.recebidos.filter((d) => Buffer.isBuffer(d)); }
  get textos() { return this.recebidos.filter((d) => typeof d === 'string').map((d) => JSON.parse(d)); }
}

const CAMERA = { id: 1, url: 'rtsp://10.0.0.9/sub', usuario: 'adm', senha: 's3cr3t@', ativo: true };

function criar(opcoes = {}, camera = CAMERA) {
  return new ServicoCameras({
    buscarCamera: async () => camera,
    ffmpeg: process.execPath,
    prefixo: [FALSO],
    esperaParadaMs: 100,
    esperaMinMs: 50,
    esperaMaxMs: 200,
    ...opcoes,
  });
}

/** Roda o teste com FALSO_MODO definido e garante que nenhum ffmpeg falso sobra no fim. */
function caso(nome, modo, fn) {
  test(nome, async () => {
    if (modo) process.env.FALSO_MODO = modo; else delete process.env.FALSO_MODO;
    const servicos = [];
    try {
      await fn((...a) => { const s = criar(...a); servicos.push(s); return s; });
    } finally {
      for (const s of servicos) s.pararTudo();
      delete process.env.FALSO_MODO;
    }
  });
}

caso('entrega quadros e reaproveita o processo', null, async (novo) => {
  const s = novo();
  const a = new WsFalso(); const b = new WsFalso();
  await s.assistir(1, a);
  await s.assistir(1, b);
  await espera(400);
  assert.ok(a.binarios.length >= 2, 'a recebeu quadros');
  assert.ok(b.binarios.length >= 2, 'b recebeu quadros');
  assert.deepStrictEqual([...a.binarios[0].subarray(0, 2)], [0xff, 0xd8]);
  assert.strictEqual(s.processos.size, 1);
  assert.deepStrictEqual(a.textos[0], { tipo: 'conectando' });
});

caso('novo espectador recebe o último quadro na hora', null, async (novo) => {
  const s = novo();
  const a = new WsFalso(); const b = new WsFalso();
  await s.assistir(1, a);
  await espera(300);
  assert.ok(a.binarios.length >= 1);
  await s.assistir(1, b);
  assert.strictEqual(b.binarios.length, 1, 'quadro entregue já no assistir');
  assert.strictEqual(b.textos.length, 0, 'sem "conectando" quando já há imagem');
});

caso('para depois do último sair', null, async (novo) => {
  const s = novo();
  const a = new WsFalso();
  await s.assistir(1, a);
  await espera(150);
  a.close();
  await espera(50);
  assert.strictEqual(s.processos.size, 1, 'ainda rodando dentro da espera');
  await espera(200);
  assert.strictEqual(s.processos.size, 0, 'parou depois da espera');
});

caso('voltar a assistir dentro da espera mantém o processo', null, async (novo) => {
  const s = novo();
  const a = new WsFalso();
  await s.assistir(1, a);
  await espera(150);
  a.close();
  await espera(40);
  const b = new WsFalso();
  await s.assistir(1, b);
  await espera(250);
  assert.strictEqual(s.processos.size, 1);
  assert.ok(b.binarios.length >= 2);
});

caso('descarta quadro para cliente lento', null, async (novo) => {
  const s = novo();
  const lento = new WsFalso(); lento.bufferedAmount = 2_000_000;
  const normal = new WsFalso();
  await s.assistir(1, lento);
  await s.assistir(1, normal);
  await espera(300);
  assert.strictEqual(lento.binarios.length, 0);
  assert.ok(normal.binarios.length >= 2);
});

caso('reinicia com espera crescente', 'sair', async (novo) => {
  const inicios = [];
  const s = novo({ aoIniciar: () => inicios.push(Date.now()) });
  const a = new WsFalso();
  await s.assistir(1, a);
  await espera(1100);
  // esperas: 50, 100, 200, 200... (+ tempo de subir o processo). Em 1,1 s cabem poucas tentativas.
  assert.ok(inicios.length >= 3 && inicios.length <= 8, `tentativas: ${inicios.length}`);
  const intervalos = inicios.slice(1).map((t, i) => t - inicios[i]);
  assert.ok(intervalos[1] > intervalos[0], `intervalos crescem: ${intervalos}`);
  assert.ok(a.textos.some((m) => m.tipo === 'erro' && m.mensagem === 'Sem sinal da câmera'));
});

caso('ffmpeg ausente gera erro claro', null, async (novo) => {
  const s = novo({ ffmpeg: '/nao/existe/ffmpeg', prefixo: [] });
  const a = new WsFalso();
  await s.assistir(1, a);
  await espera(150);
  assert.ok(a.textos.some((m) => m.tipo === 'erro' && m.mensagem === 'ffmpeg não encontrado (configure FFMPEG_PATH)'));
});

caso('câmera inativa fecha com 4404', null, async (novo) => {
  const s = novo({}, { ...CAMERA, ativo: false });
  const a = new WsFalso();
  await s.assistir(1, a);
  assert.strictEqual(a.fechado?.codigo, 4404);
  assert.strictEqual(s.processos.size, 0);
});

caso('câmera inexistente fecha com 4404', null, async (novo) => {
  const s = novo({}, null);
  const a = new WsFalso();
  await s.assistir(1, a);
  assert.strictEqual(a.fechado?.codigo, 4404);
});

caso('recarregar reinicia o ffmpeg e mantém os espectadores', null, async (novo) => {
  const inicios = [];
  const s = novo({ aoIniciar: () => inicios.push(1) });
  const a = new WsFalso();
  await s.assistir(1, a);
  await espera(250);
  const antes = a.binarios.length;
  s.recarregar(1);
  await espera(400);
  assert.strictEqual(inicios.length, 2, 'subiu de novo');
  assert.ok(a.binarios.length > antes, 'continua recebendo');
  assert.strictEqual(a.fechado, null);
});

caso('log não mostra a senha', 'sair', async (novo) => {
  const original = console.error;
  const linhas = [];
  console.error = (...a) => linhas.push(a.join(' '));
  try {
    const s = novo();
    await s.assistir(1, new WsFalso());
    await espera(300);
  } finally {
    console.error = original;
  }
  assert.ok(linhas.length > 0, 'houve log de erro');
  assert.ok(!linhas.join('\n').includes('s3cr3t'), 'senha crua no log');
  assert.ok(!linhas.join('\n').includes('s3cr3t%40'), 'senha codificada no log');
});

caso('recarregarTudo reinicia todas as câmeras em uso', null, async (novo) => {
  const inicios = [];
  const s = novo({ aoIniciar: (id) => inicios.push(id) });
  await s.assistir(1, new WsFalso());
  await s.assistir(2, new WsFalso());
  await espera(200);
  s.recarregarTudo();
  await espera(300);
  assert.deepStrictEqual([...inicios].sort(), [1, 1, 2, 2]);
});

caso('stream travado sem quadros vira "Sem sinal" e reinicia', 'mudo', async (novo) => {
  const inicios = [];
  const s = novo({ semQuadroMs: 150, aoIniciar: () => inicios.push(Date.now()) });
  const a = new WsFalso();
  await s.assistir(1, a);
  await espera(500);
  assert.ok(a.textos.some((m) => m.tipo === 'erro' && m.mensagem === 'Sem sinal da câmera'), 'avisou sem sinal');
  assert.ok(inicios.length >= 2, `reiniciou: ${inicios.length}`);
});
