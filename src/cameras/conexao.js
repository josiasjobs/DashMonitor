// "A câmera está on-line?" sem abrir vídeo: só tenta a conexão TCP na porta RTSP (não usa ffmpeg nem a senha).
// Por isso não detecta senha ou caminho errado — isso só aparece ao abrir o vídeo.
const net = require('net');

const PORTAS = { 'rtsp:': 554, 'rtsps:': 322 };

function cameraResponde(url, tempoMs = 2000) {
  return new Promise((resolve) => {
    let conexao;
    const fim = (ok) => { conexao?.destroy(); resolve(ok); };
    try {
      const u = new URL(url);
      const host = u.hostname.replace(/^\[|\]$/g, ''); // IPv6 vem entre colchetes
      conexao = net.connect({ host, port: Number(u.port) || PORTAS[u.protocol] });
    } catch { return fim(false); }
    conexao.setTimeout(tempoMs, () => fim(false));
    conexao.once('connect', () => fim(true));
    conexao.once('error', () => fim(false));
  });
}

module.exports = { cameraResponde };
