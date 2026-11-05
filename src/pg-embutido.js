// PostgreSQL embutido para o pacote portátil (Windows / Raspberry Pi), sem instalação:
// usa os binários em <pasta>/pgsql e guarda o banco em <pasta>/dados/postgres.
// Na primeira execução cria o cluster (initdb) e o banco "dashmonitor".
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { Client } = require('pg');
const config = require('./config');

const WIN = process.platform === 'win32';
const USUARIO = 'dash';
const BANCO = 'dashmonitor';

function bin(nome) {
  const arq = path.join(config.pgDir, 'bin', WIN ? `${nome}.exe` : nome);
  if (!fs.existsSync(arq)) throw new Error(`PostgreSQL embutido não encontrado em ${config.pgDir} (${path.basename(arq)})`);
  return arq;
}

function executar(programa, args, { ignorarErro = false } = {}) {
  return new Promise((resolve, reject) => {
    execFile(programa, args, { windowsHide: true, maxBuffer: 10 * 1024 * 1024 }, (err, stdout, stderr) => {
      if (err && !ignorarErro) {
        err.message = `${path.basename(programa)}: ${(stderr || stdout || err.message).trim()}`;
        return reject(err);
      }
      resolve({ codigo: err ? err.code : 0, saida: `${stdout}${stderr}` });
    });
  });
}

const dirCluster = () => path.join(config.dirDados, 'postgres');

async function inicializarCluster() {
  const dir = dirCluster();
  if (fs.existsSync(path.join(dir, 'PG_VERSION'))) return false;
  if (!WIN && process.getuid && process.getuid() === 0) {
    throw new Error('O PostgreSQL não pode ser executado como root. Inicie o DashMonitor com um usuário comum (ex.: pi).');
  }
  console.log('[banco] Primeira execução: criando o banco de dados em', dir);
  fs.mkdirSync(config.dirDados, { recursive: true });
  const arqSenha = path.join(config.dirDados, `.pw-${crypto.randomBytes(4).toString('hex')}`);
  fs.writeFileSync(arqSenha, config.pgSenha, { mode: 0o600 });
  try {
    await executar(bin('initdb'), ['-D', dir, '-U', USUARIO, `--pwfile=${arqSenha}`, '-A', 'scram-sha-256', '-E', 'UTF8', '--locale=C']);
  } finally {
    fs.rmSync(arqSenha, { force: true });
  }
  return true;
}

/** Ajusta porta e acesso de rede no postgresql.conf / pg_hba.conf (a cada início). */
function configurar() {
  const dir = dirCluster();
  const conf = path.join(dir, 'postgresql.conf');
  const MARCA = '# --- DashMonitor (gerado automaticamente) ---';
  let txt = fs.readFileSync(conf, 'utf8');
  txt = txt.split(MARCA)[0].trimEnd();
  txt += `\n\n${MARCA}\nport = ${config.pgPorta}\nlisten_addresses = '${config.pgAcessoRede ? '*' : 'localhost'}'\n`
    + "timezone = 'America/Sao_Paulo'\nlog_timezone = 'America/Sao_Paulo'\nmax_connections = 50\n";
  fs.writeFileSync(conf, txt);

  const hba = path.join(dir, 'pg_hba.conf');
  let h = fs.readFileSync(hba, 'utf8').split(MARCA)[0].trimEnd();
  if (config.pgAcessoRede) h += `\n\n${MARCA}\nhost all all 0.0.0.0/0 scram-sha-256\nhost all all ::/0 scram-sha-256\n`;
  fs.writeFileSync(hba, `${h}\n`);
}

async function rodando() {
  const r = await executar(bin('pg_ctl'), ['status', '-D', dirCluster()], { ignorarErro: true });
  return r.codigo === 0;
}

const espera = (ms) => new Promise((r) => setTimeout(r, ms));

/** Tenta conectar: 'ok' | 'recusado' (ninguém escutando na porta) | 'aguardar' (ex.: banco em recuperação). */
async function testarConexao(url) {
  const c = new Client({ connectionString: url, connectionTimeoutMillis: 3000 });
  try {
    await c.connect();
    await c.end();
    return 'ok';
  } catch (e) {
    await c.end().catch(() => {});
    if (e.code === 'ECONNREFUSED' || e.code === 'ENOENT') return 'recusado';
    if (e.code === '28P01' || e.code === '28000') throw new Error('Senha do banco (DB_SENHA no config.env) não confere com a do banco já criado');
    return 'aguardar';
  }
}

async function iniciar() {
  const novo = await inicializarCluster();
  configurar();
  const base = `postgres://${USUARIO}:${encodeURIComponent(config.pgSenha)}@127.0.0.1:${config.pgPorta}`;
  let iniciarServidor = true;
  if (await rodando()) {
    // Há um postmaster.pid. Pode ser um PostgreSQL ativo (DashMonitor fechado à força) ou
    // um arquivo que sobrou de uma queda de energia (o PID pode ter sido reaproveitado).
    let recusas = 0;
    for (let i = 0; i < 30; i++) {
      const r = await testarConexao(`${base}/postgres`);
      if (r === 'ok') { iniciarServidor = false; break; }
      recusas = r === 'recusado' ? recusas + 1 : 0;
      if (recusas >= 4) break;
      await espera(1000);
    }
    if (iniciarServidor) {
      console.warn('[banco] Arquivo postmaster.pid antigo (provável desligamento inesperado); removendo.');
      fs.rmSync(path.join(dirCluster(), 'postmaster.pid'), { force: true });
    } else {
      console.log('[banco] PostgreSQL embutido já estava em execução; reutilizando.');
    }
  }
  if (iniciarServidor) {
    const log = path.join(config.dirDados, 'postgres.log');
    await executar(bin('pg_ctl'), ['start', '-D', dirCluster(), '-w', '-t', '300', '-l', log]);
    console.log(`[banco] PostgreSQL embutido iniciado (porta ${config.pgPorta}).`);
  }
  // cria o banco da aplicação, se ainda não existir
  const c = new Client({ connectionString: `${base}/postgres` });
  await c.connect();
  try {
    const { rowCount } = await c.query('SELECT 1 FROM pg_database WHERE datname = $1', [BANCO]);
    if (!rowCount) {
      await c.query(`CREATE DATABASE ${BANCO}`);
      if (!novo) console.log('[banco] Banco "dashmonitor" criado.');
    }
  } finally {
    await c.end();
  }
  return `${base}/${BANCO}`;
}

async function parar() {
  try {
    if (await rodando()) {
      await executar(bin('pg_ctl'), ['stop', '-D', dirCluster(), '-m', 'fast', '-w', '-t', '30']);
      console.log('[banco] PostgreSQL embutido parado.');
    }
  } catch (e) {
    console.error('[banco] Falha ao parar o PostgreSQL:', e.message);
  }
}

module.exports = { iniciar, parar };
