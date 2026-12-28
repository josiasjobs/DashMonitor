const test = require('node:test');
const assert = require('node:assert');
const db = require('../src/db');
const auth = require('../src/auth');

/** Requisição com o cookie de uma sessão aberta para `usuario`. */
function requisicao(usuario) {
  let cookie;
  auth.abrirSessao({ setHeader: (_n, v) => { [cookie] = v.split(';'); }, json: () => {} }, usuario);
  return { headers: { cookie } };
}

/** Executa o middleware e devolve o que aconteceu: seguiu (usuário) ou o status da recusa. */
async function entrar(req) {
  const resposta = { seguiu: false, status: null };
  const res = { status(s) { resposta.status = s; return this; }, json() { return this; } };
  await auth.exigirLogin(req, res, () => { resposta.seguiu = true; });
  return resposta;
}

const cookieDeAdmin = { id: 7, nome: 'Ana', login: 'ana', papel: 'admin', telas: ['mapa', 'cameras'] };

test('sessão usa o perfil, as telas e o nome atuais do banco, não os do cookie', async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [{ id: 7, nome: 'Ana Maria', login: 'ana', papel: 'visualizador', telas: ['cameras'] }] }));
  const req = requisicao(cookieDeAdmin);
  const r = await entrar(req);
  assert.ok(r.seguiu);
  assert.strictEqual(req.usuario.papel, 'visualizador');
  assert.deepStrictEqual(req.usuario.telas, ['cameras']);
  assert.strictEqual(req.usuario.nome, 'Ana Maria');
});

test('sessão de usuário excluído é recusada com 401', async (t) => {
  t.mock.method(db, 'query', async () => ({ rows: [] }));
  const r = await entrar(requisicao(cookieDeAdmin));
  assert.deepStrictEqual(r, { seguiu: false, status: 401 });
});

test('sem cookie: 401 sem consultar o banco', async (t) => {
  const consulta = t.mock.method(db, 'query', async () => ({ rows: [] }));
  const r = await entrar({ headers: {} });
  assert.strictEqual(r.status, 401);
  assert.strictEqual(consulta.mock.callCount(), 0);
});
