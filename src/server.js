const http = require('http');
const path = require('path');
const fs = require('fs');
const express = require('express');
const { WebSocketServer } = require('ws');
const config = require('./config');
const db = require('./db');
const auth = require('./auth');
const { podeTela } = require('./telas');
const criarApi = require('./routes/api');
const { ServicoModbus } = require('./modbus/poller');
const { ServicoCameras } = require('./cameras/servico');
const spa = require('./spa');

const pgEmbutido = config.dbEmbutido ? require('./pg-embutido') : null;

async function main() {
  if (pgEmbutido) db.conectar(await pgEmbutido.iniciar());
  await db.migrar();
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
  // câmeras IP: um ffmpeg por câmera, só enquanto alguém assiste (ver src/cameras/servico.js)
  const cameras = new ServicoCameras({
    buscarCamera: async (id) => (await db.query('SELECT id, url, usuario, senha, ativo FROM cameras WHERE id = $1', [id])).rows[0] || null,
  });

  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));
  app.use('/api', criarApi({ modbus, notificar, cameras }));
  app.use('/uploads', express.static(config.diretorioUploads, { maxAge: '7d' }));
  const publico = path.join(__dirname, '..', 'public');
  app.use(express.static(publico));
  app.use(spa(publico));

  // monitor sem a Tela de câmeras só recebe o vídeo das câmeras que a Tela do mapa abre por gatilho

  const podeVerCamera = async (usuario, cameraId) => podeTela(usuario, 'cameras')

    || (await db.query('SELECT 1 FROM camera_gatilhos WHERE camera_id = $1 LIMIT 1', [cameraId])).rows.length > 0;


  // vídeo das câmeras: um WebSocket por câmera aberta no navegador (/ws/camera/<id>), separado do /ws
  // para não receber as mensagens de notificar(); cada mensagem binária é um quadro JPEG
  const wssCameras = new WebSocketServer({ noServer: true });

  server.on('upgrade', async (req, socket, head) => {
    const camera = /^\/ws\/camera\/(\d+)$/.exec(req.url);
    socket.on('error', () => socket.destroy()); // o navegador pode desistir enquanto o usuário é consultado
    const usuario = await auth.usuarioAtual(req).catch((e) => { console.error('[ws]', e.message); return null; });
    if ((req.url !== '/ws' && !camera) || !usuario) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      return socket.destroy();
    }
    if (camera) {
      return wssCameras.handleUpgrade(req, socket, head, (ws) => {
        ws.vivo = true;
        ws.on('pong', () => { ws.vivo = true; });
        ws.on('error', () => {});
        podeVerCamera(usuario, Number(camera[1]))
          .then((pode) => (pode ? cameras.assistir(Number(camera[1]), ws) : ws.close(4404)))
          .catch((e) => { console.error('[camera]', e.message); ws.close(1011); });
      });
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  // keep-alive dos WebSockets
  setInterval(() => {
    for (const ws of [...wss.clients, ...wssCameras.clients]) {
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

  let encerrando = false;
  const encerrar = async () => {
    if (encerrando) return;
    encerrando = true;
    console.log('[dashmonitor] Encerrando...');
    await modbus.desligarPulsos().catch(() => {});
    modbus.parar();
    cameras.pararTudo();
    for (const ws of [...wss.clients, ...wssCameras.clients]) ws.terminate();
    server.close();
    setTimeout(() => process.exit(0), 40000).unref();
    await db.encerrar().catch(() => {});
    if (pgEmbutido) await pgEmbutido.parar();
    process.exit(0);
  };
  process.on('SIGINT', encerrar);
  process.on('SIGTERM', encerrar);
  process.on('SIGHUP', encerrar);   // Windows: janela do console fechada
}

main().catch(async (e) => {
  console.error('Falha ao iniciar:', e.message || e);
  if (pgEmbutido) await pgEmbutido.parar();
  process.exit(1);
});
