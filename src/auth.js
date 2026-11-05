// Autenticação simples: senha com scrypt + token de sessão assinado (HMAC) em cookie HttpOnly.
const crypto = require('crypto');
const db = require('./db');
const config = require('./config');

const COOKIE = 'dash_sessao';
const VALIDADE_MS = 12 * 60 * 60 * 1000; // 12 horas

function hashSenha(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(senha, sal, 64).toString('hex');
  return `${sal}:${hash}`;
}

function conferirSenha(senha, armazenado) {
  const [sal, hash] = String(armazenado).split(':');
  if (!sal || !hash) return false;
  const calc = crypto.scryptSync(senha, sal, 64);
  const esperado = Buffer.from(hash, 'hex');
  return esperado.length === calc.length && crypto.timingSafeEqual(calc, esperado);
}

function assinar(dados) {
  const corpo = Buffer.from(JSON.stringify(dados)).toString('base64url');
  const assinatura = crypto.createHmac('sha256', config.segredoSessao).update(corpo).digest('base64url');
  return `${corpo}.${assinatura}`;
}

function verificar(token) {
  if (!token) return null;
  const [corpo, assinatura] = token.split('.');
  if (!corpo || !assinatura) return null;
  const esperado = crypto.createHmac('sha256', config.segredoSessao).update(corpo).digest('base64url');
  const a = Buffer.from(assinatura);
  const b = Buffer.from(esperado);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const dados = JSON.parse(Buffer.from(corpo, 'base64url').toString());
    if (!dados.exp || dados.exp < Date.now()) return null;
    return dados;
  } catch {
    return null;
  }
}

function lerCookie(req, nome) {
  const header = req.headers.cookie || '';
  for (const parte of header.split(';')) {
    const [k, ...v] = parte.trim().split('=');
    if (k === nome) return decodeURIComponent(v.join('='));
  }
  return null;
}

function usuarioDaRequisicao(req) {
  return verificar(lerCookie(req, COOKIE));
}

async function garantirAdmin() {
  const { rows } = await db.query('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0].n === 0) {
    await db.query(
      "INSERT INTO usuarios (nome, login, senha_hash, papel) VALUES ('Administrador', $1, $2, 'admin')",
      [config.adminLogin, hashSenha(config.adminSenha)]
    );
    console.log(`[auth] Usuário inicial criado: ${config.adminLogin} (altere a senha após o primeiro acesso)`);
  }
}

async function login(req, res) {
  const { login, senha } = req.body || {};
  const { rows } = await db.query('SELECT * FROM usuarios WHERE login = $1', [login]);
  const u = rows[0];
  if (!u || !conferirSenha(senha || '', u.senha_hash)) {
    return res.status(401).json({ erro: 'Usuário ou senha inválidos' });
  }
  const sessao = { id: u.id, nome: u.nome, login: u.login, papel: u.papel, exp: Date.now() + VALIDADE_MS };
  res.setHeader('Set-Cookie', `${COOKIE}=${encodeURIComponent(assinar(sessao))}; HttpOnly; SameSite=Strict; Path=/; Max-Age=${VALIDADE_MS / 1000}`);
  res.json({ id: u.id, nome: u.nome, login: u.login, papel: u.papel });
}

function logout(_req, res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
  res.json({ ok: true });
}

function exigirLogin(req, res, next) {
  const u = usuarioDaRequisicao(req);
  if (!u) return res.status(401).json({ erro: 'Não autenticado' });
  req.usuario = u;
  next();
}

const NIVEL = { visualizador: 0, operador: 1, admin: 2 };
function exigirPapel(papel) {
  return (req, res, next) => {
    if (!req.usuario || NIVEL[req.usuario.papel] < NIVEL[papel]) {
      return res.status(403).json({ erro: 'Permissão insuficiente' });
    }
    next();
  };
}

module.exports = { hashSenha, garantirAdmin, login, logout, exigirLogin, exigirPapel, usuarioDaRequisicao };
