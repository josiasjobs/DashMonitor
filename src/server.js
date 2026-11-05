const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const { WebSocketServer } = require('ws');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const criarApi = require('./routes/api');
const { ServicoModbus } = require('./modbus/poller');

async function main() {
  await db.migrar();
  await auth.garantirAdmin();
  fs.mkdirSync(config.diretorioUploads, { recursive: true });

  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  // Envia uma mensagem a todos os navegadores conectados
  function notificar(tipo, dados) {
    const msg = JSON.stringify({ tipo, dados });
    for (const ws of wss.clients) if (ws.readyState === 1) ws.send(msg);
  }

  const modbus = new ServicoModbus(notificar);

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', criarApi({ modbus, notificar }));
  app.use('/uploads', express.static(config.diretorioUploads, { maxAge: '7d' }));
  app.use(express.static(path.join(__dirname, '..', 'public')));

  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws' || !auth.usuarioDaRequisicao(req)) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  // keep-alive dos WebSockets
  setInterval(() => {
    for (const ws of wss.clients) {
      if (ws.vivo === false) { ws.terminate(); continue; }
      ws.vivo = false;
      ws.ping();
    }
  }, 30000);
  wss.on('connection', (ws) => {
    ws.vivo = true;
    ws.on('pong', () => { ws.vivo = true; });
  });

  if (config.modbusHabilitado) await modbus.iniciar();
  else console.log('[modbus] coleta desabilitada (MODBUS_ENABLED=false)');

  server.listen(config.porta, () => console.log(`[dashmonitor] http://localhost:${config.porta}`));

  const encerrar = () => {
    modbus.parar();
    server.close(() => db.pool.end().then(() => process.exit(0)));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
}

main().catch((e) => {
  console.error('Falha ao iniciar:', e);
  process.exit(1);
});
