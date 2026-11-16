const test = require('node:test');
const assert = require('node:assert');
const { validarCamera } = require('../src/cameras/validar');

const exigir = (cond, msg) => { if (!cond) throw new Error(msg); };
const base = { nome: 'Portão', url: 'rtsp://10.0.0.5:554/sub' };
const erro = (corpo, msg) => assert.throws(() => validarCamera(corpo, exigir), { message: msg });

test('normaliza uma câmera completa', () => {
  const c = validarCamera({
    nome: '  Portão  ', url: ' rtsp://10.0.0.5:554/sub ', usuario: ' adm ', senha: 'p@ss ', ativo: false, ordem: '3',
    gatilhos: [{ id: 7, ponto_id: '12', canto: 'ie', tamanho: 'g', manter_s: '10' }, { ponto_id: 13 }],
  }, exigir);
  assert.deepStrictEqual(c, {
    nome: 'Portão', url: 'rtsp://10.0.0.5:554/sub', usuario: 'adm', senha: 'p@ss ', ativo: false, ordem: 3,
    gatilhos: [
      { id: 7, ponto_id: 12, canto: 'ie', tamanho: 'g', manter_s: 10, quando: 'ligado' },
      { id: null, ponto_id: 13, canto: 'sd', tamanho: 'm', manter_s: 0, quando: 'ligado' },
    ],
  });
});

test('valores padrão e senha vazia = manter', () => {
  const c = validarCamera({ ...base, senha: '' }, exigir);
  assert.strictEqual(c.senha, undefined);
  assert.strictEqual(c.ativo, true);
  assert.strictEqual(c.ordem, 0);
  assert.strictEqual(c.usuario, null);
  assert.strictEqual(c.gatilhos, undefined); // sem a lista: não mexe nos gatilhos
  assert.strictEqual(validarCamera(base, exigir).senha, undefined);
});

test('aceita rtsps://', () => {
  assert.strictEqual(validarCamera({ ...base, url: 'rtsps://cam.local/1' }, exigir).url, 'rtsps://cam.local/1');
});

test('mensagens de validação', () => {
  erro({ ...base, nome: '  ' }, 'Informe o nome da câmera');
  erro({ ...base, url: 'http://10.0.0.5/video' }, 'A URL deve começar com rtsp:// ou rtsps://');
  erro({ ...base, url: '' }, 'A URL deve começar com rtsp:// ou rtsps://');
  erro({ ...base, url: 'rtsp://a:b@h/x' }, 'Não coloque usuário e senha na URL; use os campos próprios');
  erro({ ...base, url: 'rtsp://10.0.0.5/a b' }, 'A URL não pode ter espaços');
  erro({ ...base, gatilhos: [{ ponto_id: 1, canto: 'xx' }] }, 'Canto inválido');
  erro({ ...base, gatilhos: [{ ponto_id: 1, tamanho: 'gg' }] }, 'Tamanho inválido');
  erro({ ...base, gatilhos: [{ ponto_id: 1, manter_s: 301 }] }, 'Tempo para manter aberta deve ser de 0 a 300 s');
  erro({ ...base, gatilhos: [{ ponto_id: 1, manter_s: -1 }] }, 'Tempo para manter aberta deve ser de 0 a 300 s');
  erro({ ...base, gatilhos: [{ ponto_id: 1 }, { ponto_id: '1' }] }, 'Ponto repetido nos gatilhos');
  erro({ ...base, gatilhos: [{}] }, 'Escolha o ponto do gatilho');
});

const { validarGatilhosPonto } = require('../src/cameras/validar');

test('validarGatilhosPonto normaliza e aplica padrões', () => {
  assert.deepStrictEqual(validarGatilhosPonto([
    { camera_id: '3', canto: 'ie', tamanho: 'g', manter_s: '10' },
    { camera_id: 4 },
  ], 'I1', exigir), [
    { camera_id: 3, canto: 'ie', tamanho: 'g', manter_s: 10, quando: 'ligado' },
    { camera_id: 4, canto: 'sd', tamanho: 'm', manter_s: 0, quando: 'ligado' },
  ]);
  assert.strictEqual(validarGatilhosPonto([{ camera_id: 1, quando: 'desligado' }], 'I1', exigir)[0].quando, 'desligado');
  assert.deepStrictEqual(validarGatilhosPonto([], 'I1', exigir), []);
});

test('mensagens de validação do gatilho no ponto', () => {
  const e = (lista, msg) => assert.throws(() => validarGatilhosPonto(lista, 'I3', exigir), { message: msg });
  e([{}], 'I3: escolha a câmera do gatilho');
  e([{ camera_id: 1 }, { camera_id: '1' }], 'I3: câmera repetida no mesmo ponto');
  e([{ camera_id: 1, canto: 'x' }], 'I3: canto inválido');
  e([{ camera_id: 1, tamanho: 'x' }], 'I3: tamanho inválido');
  e([{ camera_id: 1, manter_s: 999 }], 'I3: tempo para manter aberta deve ser de 0 a 300 s');
  e([{ camera_id: 1, quando: 'sempre' }], 'I3: escolha se abre com o ponto ligado ou desligado');
});

test('validarCamera sem lista não mexe nos gatilhos', () => {
  assert.strictEqual(validarCamera(base, exigir).gatilhos, undefined);
  assert.deepStrictEqual(validarCamera({ ...base, gatilhos: [] }, exigir).gatilhos, []);
});
