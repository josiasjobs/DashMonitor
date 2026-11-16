// Câmeras IP: um ffmpeg por câmera, só enquanto alguém assiste. O ffmpeg lê o RTSP e devolve JPEGs no stdout;
// cada quadro é repassado aos WebSockets dos espectadores (mensagem binária). Mensagens de texto são JSON de
// estado: {"tipo":"conectando"} e {"tipo":"erro","mensagem":"..."}.
const { spawn } = require('child_process');
const config = require('../config');
const { urlComCredenciais, mascarar, argumentosFfmpeg, SeparadorJpeg } = require('./util');

const INDISPONIVEL = 4404; // código de fechamento do WebSocket: câmera inexistente ou inativa

class ServicoCameras {
  /**
   * @param {object} o
   * @param {(id: number) => Promise<{id, url, usuario, senha, ativo}|null>} o.buscarCamera
   * @param {string} [o.ffmpeg] caminho do binário
   * @param {string[]} [o.prefixo] argumentos antes dos do ffmpeg (testes)
   * @param {number} [o.esperaParadaMs] tempo com o ffmpeg ligado depois que o último espectador sai
   * @param {number} [o.limiteBuffer] acima disso (bytes pendentes no WebSocket) o quadro é descartado para o cliente
   * @param {number} [o.esperaMinMs] / [o.esperaMaxMs] espera entre tentativas de reconexão (dobra a cada falha)
   * @param {number} [o.semQuadroMs] ffmpeg vivo sem entregar quadro por este tempo é encerrado (stream travado)
   * @param {(id: number) => void} [o.aoIniciar] chamado a cada ffmpeg iniciado (testes)
   */
  constructor({
    buscarCamera, ffmpeg = config.ffmpeg, prefixo = [], esperaParadaMs = 15000, limiteBuffer = 1_000_000,
    esperaMinMs = 2000, esperaMaxMs = 30000, semQuadroMs = 20000, aoIniciar = null,
  }) {
    Object.assign(this, { buscarCamera, ffmpeg, prefixo, esperaParadaMs, limiteBuffer, esperaMinMs, esperaMaxMs, semQuadroMs, aoIniciar });
    this.processos = new Map(); // cameraId -> registro
  }

  /** Liga o WebSocket como espectador da câmera (sobe o ffmpeg se preciso). */
  async assistir(cameraId, ws) {
    const camera = await this.buscarCamera(cameraId).catch(() => null);
    if (!camera || !camera.ativo) return ws.close(INDISPONIVEL, 'Câmera indisponível');
    if (ws.readyState !== 1) return;

    let r = this.processos.get(cameraId);
    if (!r) {
      r = { id: cameraId, proc: null, espectadores: new Set(), ultimo: null, erro: null, espera: this.esperaMinMs,
            timerParada: null, timerReinicio: null, iniciando: false };
      this.processos.set(cameraId, r);
    }
    clearTimeout(r.timerParada);
    r.timerParada = null;
    r.espectadores.add(ws);
    ws.once('close', () => this.#sair(r, ws));

    if (r.ultimo) ws.send(r.ultimo);
    else ws.send(JSON.stringify(r.erro ? { tipo: 'erro', mensagem: r.erro } : { tipo: 'conectando' }));
    if (!r.proc && !r.timerReinicio) await this.#iniciar(r);
  }

  /** Cadastro da câmera mudou: reconecta com os dados novos (ou encerra, se ficou inativa/foi excluída). */
  recarregar(cameraId) {
    const r = this.processos.get(cameraId);
    if (!r) return;
    this.#matar(r);
    r.espera = this.esperaMinMs;
    if (r.espectadores.size) this.#iniciar(r);
    else this.#remover(r);
  }

  /** Cadastro inteiro trocado (restauração de backup): reconecta tudo o que estiver em uso. */
  recarregarTudo() {
    for (const id of [...this.processos.keys()]) this.recarregar(id);
  }

  pararTudo() {
    for (const r of [...this.processos.values()]) this.#remover(r);
  }

  // ------------------------------------------------------------------ internos
  #sair(r, ws) {
    r.espectadores.delete(ws);
    if (r.espectadores.size || this.processos.get(r.id) !== r) return;
    clearTimeout(r.timerParada);
    r.timerParada = setTimeout(() => this.#remover(r), this.esperaParadaMs);
  }

  /** Encerra o ffmpeg e cancela a reconexão (a saída do processo morto é ignorada). */
  #matar(r) {
    clearTimeout(r.timerReinicio);
    r.timerReinicio = null;
    clearInterval(r.vigia);
    r.vigia = null;
    const proc = r.proc;
    r.proc = null;
    r.ultimo = null;
    r.erro = null;
    if (proc) proc.kill();
  }

  #remover(r) {
    clearTimeout(r.timerParada);
    this.#matar(r);
    if (this.processos.get(r.id) === r) this.processos.delete(r.id);
  }

  #avisar(r, mensagem) {
    r.erro = mensagem;
    const msg = JSON.stringify({ tipo: 'erro', mensagem });
    for (const ws of r.espectadores) if (ws.readyState === 1) ws.send(msg);
  }

  async #iniciar(r) {
    if (r.iniciando || r.proc) return;
    r.iniciando = true;
    let camera;
    try {
      camera = await this.buscarCamera(r.id).catch(() => null);
    } finally {
      r.iniciando = false;
    }
    if (this.processos.get(r.id) !== r || r.proc) return; // removido ou iniciado enquanto consultava
    if (!camera || !camera.ativo) {
      const espectadores = [...r.espectadores];
      this.#remover(r);
      for (const ws of espectadores) ws.close(INDISPONIVEL, 'Câmera indisponível');
      return;
    }
    if (!r.espectadores.size && !r.timerParada) return this.#remover(r);

    const url = urlComCredenciais(camera.url, camera.usuario, camera.senha);
    const proc = spawn(this.ffmpeg, [...this.prefixo, ...argumentosFfmpeg(url)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    r.proc = proc;
    r.quadroEm = Date.now();
    this.aoIniciar?.(r.id);
    // vigia: sem quadro novo por semQuadroMs (rede/câmera travada sem fechar o TCP), encerra o processo;
    // a saída dele cai no tratamento normal ("Sem sinal" + nova tentativa com espera crescente)
    clearInterval(r.vigia);
    r.vigia = setInterval(() => {
      if (r.proc === proc && Date.now() - r.quadroEm > this.semQuadroMs) proc.kill();
    }, Math.min(this.semQuadroMs, 5000) / 2);

    const separador = new SeparadorJpeg((quadro) => {
      if (r.proc !== proc) return;
      r.quadroEm = Date.now();
      r.ultimo = quadro;
      r.erro = null;
      r.espera = this.esperaMinMs;
      for (const ws of r.espectadores) {
        if (ws.readyState === 1 && ws.bufferedAmount <= this.limiteBuffer) ws.send(quadro);
      }
    });
    proc.stdout.on('data', (pedaco) => separador.escrever(pedaco));
    proc.stderr.on('data', (pedaco) => {
      const texto = mascarar(String(pedaco).trim(), camera.senha);
      if (texto) console.error(`[camera ${r.id}]`, texto.slice(0, 500));
    });

    let tratado = false;
    const caiu = (mensagem) => {
      if (tratado) return;
      tratado = true;
      if (r.proc !== proc) return; // encerrado de propósito
      clearInterval(r.vigia);
      r.vigia = null;
      r.proc = null;
      r.ultimo = null;
      this.#avisar(r, mensagem);
      r.timerReinicio = setTimeout(() => {
        r.timerReinicio = null;
        if (r.espectadores.size) this.#iniciar(r);
      }, r.espera);
      r.espera = Math.min(r.espera * 2, this.esperaMaxMs);
    };
    proc.on('error', (err) => {
      if (err.code === 'ENOENT') return caiu('ffmpeg não encontrado (configure FFMPEG_PATH)');
      console.error(`[camera ${r.id}]`, mascarar(err.message, camera.senha));
      caiu('Sem sinal da câmera');
    });
    proc.on('close', () => caiu('Sem sinal da câmera'));
  }
}

module.exports = { ServicoCameras, INDISPONIVEL };
