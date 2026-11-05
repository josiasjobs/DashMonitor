require('dotenv').config();

const num = (v, d) => (v === undefined || v === '' ? d : Number(v));

module.exports = {
  porta: num(process.env.PORT, 3000),
  databaseUrl: process.env.DATABASE_URL || 'postgres://dash:dash@localhost:5432/dashmonitor',
  segredoSessao: process.env.SESSION_SECRET || 'troque-este-segredo',
  adminLogin: process.env.ADMIN_LOGIN || 'admin',
  adminSenha: process.env.ADMIN_PASSWORD || 'admin123',
  modbusHabilitado: process.env.MODBUS_ENABLED !== 'false',
  modbusTimeoutMs: num(process.env.MODBUS_TIMEOUT_MS, 2000),
  // Falhas consecutivas de leitura antes de marcar o CLP como offline
  modbusFalhasOffline: num(process.env.MODBUS_OFFLINE_AFTER, 3),
  diretorioUploads: process.env.UPLOAD_DIR || require('path').join(__dirname, '..', 'uploads'),
};
