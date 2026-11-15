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
      { id: 7, ponto_id: 12, canto: 'ie', tamanho: 'g', manter_s: 10 },
      { id: null, ponto_id: 13, canto: 'sd', tamanho: 'm', manter_s: 0 },
    ],
  });
});

test('valores padrão e senha vazia = manter', () => {
  const c = validarCamera({ ...base, senha: '' }, exigir);
  assert.strictEqual(c.senha, undefined);
  assert.strictEqual(c.ativo, true);
  assert.strictEqual(c.ordem, 0);
  assert.strictEqual(c.usuario, null);
  assert.deepStrictEqual(c.gatilhos, []);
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
