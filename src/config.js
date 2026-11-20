const path = require('path');
// Arquivo de configuração: .env (desenvolvimento) ou config.env do pacote portátil (DASH_CONFIG)
require('dotenv').config({ path: process.env.DASH_CONFIG || path.join(__dirname, '..', '.env'), quiet: true });

const fs = require('fs');
const crypto = require('crypto');

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));
// Pasta de dados (banco embutido, imagens dos mapas, logs). No pacote portátil: <pasta>/dados
/** ffmpeg (câmeras IP): FFMPEG_PATH, o binário do pacote portátil (<pasta>/ffmpeg) ou o do PATH do sistema. */
function caminhoFfmpeg() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const embutido = path.join(__dirname, '..', '..', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  return fs.existsSync(embutido) ? embutido : 'ffmpeg';
}
const dirDados = process.env.DADOS_DIR || path.join(__dirname, '..', 'dados');

/** Segredo das sessões: SESSION_SECRET ou um valor aleatório gerado e guardado na pasta de dados. */
function segredoSessao() {
  if (process.env.SESSION_SECRET && process.env.SESSION_SECRET !== 'troque-este-segredo') return process.env.SESSION_SECRET;
  const arq = path.join(dirDados, '.segredo-sessao');
  try {
    return fs.readFileSync(arq, 'utf8').trim();
  } catch {
    const novo = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(dirDados, { recursive: true });
    fs.writeFileSync(arq, novo, { mode: 0o600 });
    return novo;
  }
}

module.exports = {
  porta: num(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://dash:dash@localhost:5432/dashmonitor',
  segredoSessao: segredoSessao(),
  adminLogin: process.env.ADMIN_LOGIN || 'admin',
  adminSenha: process.env.ADMIN_PASSWORD || 'admin123',
  modbusHabilitado: process.env.MODBUS_ENABLED !== 'false',
  modbusTimeoutMs: num(process.env.MODBUS_TIMEOUT_MS, 2000),
  // Falhas consecutivas de leitura antes de marcar o CLP como offline
  modbusFalhasOffline: num(process.env.MODBUS_OFFLINE_AFTER, 3),
  // Histórico dos pontos analógicos: intervalo entre amostras (s) e quantos dias manter
  amostraIntervaloS: num(process.env.AMOSTRA_INTERVALO_S, 60),
  amostraRetencaoDias: num(process.env.AMOSTRA_RETENCAO_DIAS, 90),
  dirDados,
  ffmpeg: caminhoFfmpeg(),
  diretorioUploads: process.env.UPLOAD_DIR
    || (process.env.DADOS_DIR ? path.join(dirDados, 'uploads') : path.join(__dirname, '..', 'uploads')),

  // PostgreSQL embutido (pacote portátil): a própria aplicação inicia/para o banco
  dbEmbutido: process.env.DB_EMBUTIDO === 'true',
  pgDir: process.env.PG_DIR || path.join(__dirname, '..', 'pgsql'),
  pgPorta: num(process.env.DB_PORTA, 5433),
  pgSenha: process.env.DB_SENHA || 'dashmonitor',
  // "true" permite acessar o banco de outros computadores da rede (ex.: pgAdmin, Grafana)
  pgAcessoRede: process.env.DB_ACESSO_REDE === 'true',
};
