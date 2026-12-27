// Primeiro acesso: com o banco sem nenhum usuário, a primeira pessoa a abrir o sistema dá o nome do local e cria a
// conta de administrador. Depois disso a rota recusa.
const db = require('./db');
const auth = require('./auth');

function erro(status, mensagem) {
  return Object.assign(new Error(mensagem), { status });
}

function validarInstalacao(corpo) {
  const local = String(corpo?.local ?? '').trim();
  const login = String(corpo?.login ?? '').trim();
  const senha = String(corpo?.senha ?? '');
  if (!local) throw erro(400, 'Informe o nome do local');
  if (!login) throw erro(400, 'Informe o usuário');
  if (senha.length < 6) throw erro(400, 'A senha precisa ter pelo menos 6 caracteres');
  return { local, login, senha };
}

async function pendente(cx = db) {
  const { rows } = await cx.query('SELECT count(*)::int AS n FROM usuarios');
  return rows[0].n === 0;
}

/** Cria o local e o administrador numa só transação; devolve o usuário criado. */
async function instalar(corpo) {
  const dados = validarInstalacao(corpo);
  return db.transacao(async (cx) => {
    await cx.query('LOCK TABLE usuarios IN EXCLUSIVE MODE'); // dois envios ao mesmo tempo criam uma conta só
    if (!(await pendente(cx))) throw erro(409, 'O sistema já foi configurado. Entre com o seu usuário.');
    // um banco sem usuários pode já ter local (ex.: seed de demonstração): aí só recebe o nome
    const { rows: [local] } = await cx.query('SELECT id FROM locais ORDER BY id LIMIT 1');
    if (local) await cx.query('UPDATE locais SET nome = $2 WHERE id = $1', [local.id, dados.local]);
    else await cx.query('INSERT INTO locais (nome) VALUES ($1)', [dados.local]);
    const { rows: [usuario] } = await cx.query(
      "INSERT INTO usuarios (nome, login, senha_hash, papel) VALUES ('Administrador', $1, $2, 'admin') RETURNING id, nome, login, papel",
      [dados.login, auth.hashSenha(dados.senha)]);
    return usuario;
  });
}

module.exports = { validarInstalacao, pendente, instalar };
