#!/usr/bin/env node
// Gera o PACOTE PORTÁTIL do DashMonitor (sem Docker e sem instalar nada no computador do local):
// Node.js + PostgreSQL embutido + ffmpeg (câmeras IP) + aplicação, numa única pasta.
//
// Rode em uma máquina COM internet (Windows, Linux ou macOS, com Node.js 20+ e curl/tar):
//   node tools/empacotar-portatil.js                  -> windows e raspberry
//   node tools/empacotar-portatil.js windows          -> só Windows 64 bits (.zip)
//   node tools/empacotar-portatil.js raspberry        -> só Raspberry Pi OS 64 bits (.tar.gz)
//   node tools/empacotar-portatil.js linux-x64        -> PC com Linux 64 bits (.tar.gz)
// Resultado em dist/.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { execFileSync } = require('child_process');

const RAIZ = path.join(__dirname, '..');
const DIST = path.join(RAIZ, 'dist');
const CACHE = path.join(DIST, '.cache');
const NODE_LINHA = 'v22';                     // Node.js LTS
const PG_PACOTE = '18.6.0-beta.19';           // versão do pacote npm @embedded-postgres (PostgreSQL 18.6)

const ALVOS = {
  windows: { nome: 'DashMonitor-windows', so: 'windows', node: 'win-x64', pg: 'windows-x64', ffmpeg: 'win64', formato: 'zip' },
  raspberry: { nome: 'DashMonitor-raspberry-pi', so: 'linux', node: 'linux-arm64', pg: 'linux-arm64', ffmpeg: 'linuxarm64', formato: 'tar.gz' },
  'linux-x64': { nome: 'DashMonitor-linux-x64', so: 'linux', node: 'linux-x64', pg: 'linux-x64', ffmpeg: 'linux64', formato: 'tar.gz' },
};

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'], shell: process.platform === 'win32', ...opts });
const log = (...a) => console.log('==>', ...a);

function baixar(url, destino) {
  if (fs.existsSync(destino)) return destino;
  log('baixando', url);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  run('curl', ['-fSL', '--retry', '3', '-o', `${destino}.parcial`, url], { stdio: 'inherit' });
  fs.renameSync(`${destino}.parcial`, destino);
  return destino;
}

function versaoNode() {
  const arq = baixar('https://nodejs.org/dist/index.json', path.join(CACHE, `node-index-${new Date().toISOString().slice(0, 10)}.json`));
  const v = JSON.parse(fs.readFileSync(arq, 'utf8')).find((x) => x.version.startsWith(`${NODE_LINHA}.`) && x.lts);
  if (!v) throw new Error(`Versão ${NODE_LINHA} do Node.js não encontrada`);
  return v.version;
}

function copiar(origem, destino, filtro = () => true) {
  const st = fs.lstatSync(origem);
  if (!filtro(origem)) return;
  if (st.isDirectory()) {
    fs.mkdirSync(destino, { recursive: true });
    for (const f of fs.readdirSync(origem)) copiar(path.join(origem, f), path.join(destino, f), filtro);
  } else if (st.isSymbolicLink()) {
    fs.symlinkSync(fs.readlinkSync(origem), destino);
  } else {
    fs.copyFileSync(origem, destino);
    fs.chmodSync(destino, st.mode);
  }
}

// ------------------------------------------------------------------ aplicação (comum a todos)
function prepararApp(nodeVersao) {
  const dir = path.join(CACHE, 'app');
  fs.rmSync(dir, { recursive: true, force: true });
  log('preparando aplicação');
  for (const item of ['src', 'public', 'db', 'package.json', 'package-lock.json', 'README.md']) {
    copiar(path.join(RAIZ, item), path.join(dir, item));
  }
  fs.mkdirSync(path.join(dir, 'tools'));
  for (const f of ['simulador-logo.js', 'seed-demo.js']) fs.copyFileSync(path.join(RAIZ, 'tools', f), path.join(dir, 'tools', f));
  // dependências somente JavaScript (sem módulos nativos) -> servem para qualquer sistema
  run('npm', ['ci', '--omit=dev', '--omit=optional', '--no-audit', '--no-fund', '--ignore-scripts'], { cwd: dir, stdio: 'inherit' });
  const nativos = [];
  (function procurar(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) procurar(p); else if (f.name.endsWith('.node')) nativos.push(p);
    }
  })(path.join(dir, 'node_modules'));
  if (nativos.length) throw new Error(`Dependências nativas encontradas (não portáveis): ${nativos.join(', ')}`);
  fs.writeFileSync(path.join(dir, 'VERSAO.txt'), `DashMonitor ${require(path.join(RAIZ, 'package.json')).version}\nNode.js ${nodeVersao}\nPostgreSQL (embedded-postgres ${PG_PACOTE})\nGerado em ${new Date().toISOString()}\n`);
  return dir;
}

// ------------------------------------------------------------------ PostgreSQL embutido
function prepararPostgres(alvo) {
  const dir = path.join(CACHE, `pgsql-${alvo.pg}`);
  if (fs.existsSync(path.join(dir, 'bin'))) return dir;
  const tgz = path.join(CACHE, `embedded-postgres-${alvo.pg}-${PG_PACOTE}.tgz`);
  if (!fs.existsSync(tgz)) {
    log('baixando PostgreSQL', alvo.pg);
    run('npm', ['pack', `@embedded-postgres/${alvo.pg}@${PG_PACOTE}`, '--silent', '--pack-destination', CACHE], { stdio: 'inherit' });
  }
  const tmp = path.join(CACHE, `pg-extrair-${alvo.pg}`);
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  run('tar', ['-xzf', tgz, '-C', tmp]);
  const nativo = path.join(tmp, 'package', 'native');
  // recria os links simbólicos das bibliotecas (Linux)
  const links = path.join(nativo, 'pg-symlinks.json');
  if (fs.existsSync(links)) {
    for (const { source, target } of JSON.parse(fs.readFileSync(links, 'utf8'))) {
      const alvoLink = path.join(tmp, 'package', target);
      fs.rmSync(alvoLink, { force: true });
      fs.symlinkSync(path.basename(source), alvoLink);
    }
    fs.rmSync(links);
  }
  // remove arquivos de desenvolvimento desnecessários (bibliotecas estáticas, cabeçalhos)
  (function limpar(d) {
    for (const f of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, f.name);
      if (f.isDirectory()) { if (f.name === 'include') fs.rmSync(p, { recursive: true }); else limpar(p); }
      else if (f.name.endsWith('.a') || f.name.endsWith('.lib') || f.name.endsWith('.pdb')) fs.rmSync(p);
    }
  })(nativo);
  fs.renameSync(nativo, dir);
  fs.rmSync(tmp, { recursive: true, force: true });
  return dir;
}

// ------------------------------------------------------------------ Node.js portátil
function prepararNode(alvo, versao) {
  const dir = path.join(CACHE, `node-${versao}-${alvo.node}`);
  if (fs.existsSync(dir)) return dir;
  fs.mkdirSync(dir, { recursive: true });
  const base = `https://nodejs.org/dist/${versao}`;
  if (alvo.so === 'windows') {
    baixar(`${base}/win-x64/node.exe`, path.join(dir, 'node.exe'));
  } else {
    const arq = baixar(`${base}/node-${versao}-${alvo.node}.tar.xz`, path.join(CACHE, `node-${versao}-${alvo.node}.tar.xz`));
    const tmp = `${dir}-tmp`;
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp);
    run('tar', ['-xJf', arq, '-C', tmp, `node-${versao}-${alvo.node}/bin/node`, `node-${versao}-${alvo.node}/LICENSE`]);
    fs.renameSync(path.join(tmp, `node-${versao}-${alvo.node}`, 'bin', 'node'), path.join(dir, 'node'));
    fs.renameSync(path.join(tmp, `node-${versao}-${alvo.node}`, 'LICENSE'), path.join(dir, 'LICENSE'));
    fs.chmodSync(path.join(dir, 'node'), 0o755);
    fs.rmSync(tmp, { recursive: true, force: true });
  }
  return dir;
}

// ------------------------------------------------------------------ ffmpeg (câmeras IP)
// Build estático LGPL do BtbN (https://github.com/BtbN/FFmpeg-Builds). Só o executável e a licença vão no pacote.
const FFMPEG_URL = 'https://github.com/BtbN/FFmpeg-Builds/releases/download/latest';
function prepararFfmpeg(alvo) {
  const dir = path.join(CACHE, `ffmpeg-${alvo.ffmpeg}`);
  const exe = alvo.so === 'windows' ? 'ffmpeg.exe' : 'ffmpeg';
  if (fs.existsSync(path.join(dir, exe))) return dir;
  const nome = `ffmpeg-master-latest-${alvo.ffmpeg}-lgpl`;
  const ext = alvo.so === 'windows' ? 'zip' : 'tar.xz';
  const arq = baixar(`${FFMPEG_URL}/${nome}.${ext}`, path.join(CACHE, `${nome}.${ext}`));
  const tmp = `${dir}-tmp`;
  fs.rmSync(tmp, { recursive: true, force: true });
  fs.mkdirSync(tmp, { recursive: true });
  const itens = [`${nome}/bin/${exe}`, `${nome}/LICENSE.txt`];
  if (ext === 'tar.xz') run('tar', ['-xJf', arq, '-C', tmp, ...itens]);
  else if (process.platform === 'linux') run('unzip', ['-q', arq, ...itens, '-d', tmp]);
  else run('tar', ['-xf', arq, '-C', tmp, ...itens]); // Windows 10+ e macOS: o tar (bsdtar) abre .zip
  fs.mkdirSync(dir, { recursive: true });
  fs.renameSync(path.join(tmp, nome, 'bin', exe), path.join(dir, exe));
  fs.renameSync(path.join(tmp, nome, 'LICENSE.txt'), path.join(dir, 'LICENSE.txt'));
  if (alvo.so !== 'windows') fs.chmodSync(path.join(dir, exe), 0o755);
  fs.rmSync(tmp, { recursive: true, force: true });
  return dir;
}

// ------------------------------------------------------------------ ZIP (sem dependências externas)
const CRC_TABELA = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  if (zlib.crc32) return zlib.crc32(buf);
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABELA[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function criarZip(pastaOrigem, nomeRaiz, destino) {
  const fd = fs.openSync(destino, 'w');
  const centrais = [];
  let pos = 0;
  const agora = new Date();
  const dosHora = (agora.getHours() << 11) | (agora.getMinutes() << 5) | (agora.getSeconds() >> 1);
  const dosData = ((agora.getFullYear() - 1980) << 9) | ((agora.getMonth() + 1) << 5) | agora.getDate();
  const escrever = (b) => { fs.writeSync(fd, b); pos += b.length; };

  (function adicionar(dir, rel) {
    for (const f of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const p = path.join(dir, f.name);
      const nome = `${rel}/${f.name}`;
      if (f.isDirectory()) { adicionar(p, nome); continue; }
      const dados = fs.readFileSync(p);
      const comp = zlib.deflateRawSync(dados, { level: 9 });
      const usarComp = comp.length < dados.length;
      const corpo = usarComp ? comp : dados;
      const nomeBuf = Buffer.from(nome, 'utf8');
      const crc = crc32(dados);
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0x0800, 6);
      local.writeUInt16LE(usarComp ? 8 : 0, 8); local.writeUInt16LE(dosHora, 10); local.writeUInt16LE(dosData, 12);
      local.writeUInt32LE(crc, 14); local.writeUInt32LE(corpo.length, 18); local.writeUInt32LE(dados.length, 22);
      local.writeUInt16LE(nomeBuf.length, 26); local.writeUInt16LE(0, 28);
      const offset = pos;
      escrever(local); escrever(nomeBuf); escrever(corpo);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6);
      central.writeUInt16LE(0x0800, 8); central.writeUInt16LE(usarComp ? 8 : 0, 10);
      central.writeUInt16LE(dosHora, 12); central.writeUInt16LE(dosData, 14); central.writeUInt32LE(crc, 16);
      central.writeUInt32LE(corpo.length, 20); central.writeUInt32LE(dados.length, 24);
      central.writeUInt16LE(nomeBuf.length, 28); central.writeUInt32LE(offset, 42);
      centrais.push(Buffer.concat([central, nomeBuf]));
    }
  })(pastaOrigem, nomeRaiz);

  const inicioCentral = pos;
  for (const c of centrais) escrever(c);
  const fim = Buffer.alloc(22);
  fim.writeUInt32LE(0x06054b50, 0); fim.writeUInt16LE(centrais.length, 8); fim.writeUInt16LE(centrais.length, 10);
  fim.writeUInt32LE(pos - inicioCentral, 12); fim.writeUInt32LE(inicioCentral, 16);
  escrever(fim);
  fs.closeSync(fd);
  if (pos > 0xffffffff || centrais.length > 0xffff) throw new Error('Pacote grande demais para ZIP simples');
}

// ------------------------------------------------------------------ montagem
function montar(chave, app, nodeVersao) {
  const alvo = ALVOS[chave];
  log(`montando ${alvo.nome}`);
  const pasta = path.join(DIST, alvo.nome, 'DashMonitor');
  fs.rmSync(path.join(DIST, alvo.nome), { recursive: true, force: true });
  copiar(app, path.join(pasta, 'app'));
  copiar(prepararNode(alvo, nodeVersao), path.join(pasta, 'node'));
  copiar(prepararPostgres(alvo), path.join(pasta, 'pgsql'));
  copiar(prepararFfmpeg(alvo), path.join(pasta, 'ffmpeg'));  // caminho padrão de config.ffmpeg
  copiar(path.join(__dirname, 'portatil', alvo.so), pasta);
  if (alvo.so === 'windows') {
    // PowerShell 5.1 precisa de BOM para ler acentos em UTF-8
    const ps1 = path.join(pasta, 'sistema', 'servico.ps1');
    fs.writeFileSync(ps1, Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fs.readFileSync(ps1)]));
  }
  fs.mkdirSync(path.join(pasta, 'dados'), { recursive: true });

  const arquivo = path.join(DIST, `${alvo.nome}.${alvo.formato}`);
  fs.rmSync(arquivo, { force: true });
  if (alvo.formato === 'zip') criarZip(pasta, 'DashMonitor', arquivo);
  else run('tar', ['-czf', arquivo, '-C', path.dirname(pasta), 'DashMonitor']);
  const mb = (fs.statSync(arquivo).size / 1024 / 1024).toFixed(0);
  log(`pronto: ${path.relative(RAIZ, arquivo)} (${mb} MB)`);
}

function main() {
  const pedidos = process.argv.slice(2);
  const lista = pedidos.length ? pedidos : ['windows', 'raspberry'];
  for (const a of lista) if (!ALVOS[a]) throw new Error(`Alvo desconhecido: ${a}. Use: ${Object.keys(ALVOS).join(', ')}`);
  fs.mkdirSync(CACHE, { recursive: true });
  const nodeVersao = versaoNode();
  log(`Node.js ${nodeVersao}`);
  const app = prepararApp(nodeVersao);
  for (const a of lista) montar(a, app, nodeVersao);
}

try {
  main();
} catch (e) {
  console.error('ERRO:', e.message);
  process.exit(1);
}
