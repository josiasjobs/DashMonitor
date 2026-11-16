// Vídeo de uma câmera IP num <img>: o servidor manda os quadros JPEG por WebSocket (/ws/camera/<id>) e cada
// quadro vira um Blob exibido na imagem. Mensagens de texto são JSON de estado (conectando / erro).

const INDISPONIVEL = 4404;  // câmera inexistente ou inativa: não adianta reconectar
const RECONECTAR_MS = 3000;

/**
 * @param {HTMLImageElement} img
 * @param {number} cameraId
 * @param {(estado: 'conectando'|'ao-vivo'|'sem-sinal', mensagem?: string) => void} [aoEstado]
 * @returns {{ fechar(): void }}
 */
export function abrirVideo(img, cameraId, aoEstado = () => {}) {
  let ws = null;
  let urlAtual = null;
  let timer = null;
  let fechado = false;
  let estado = null;

  const definir = (novo, mensagem) => {
    if (novo === estado && novo !== 'sem-sinal') return;
    estado = novo;
    aoEstado(novo, mensagem);
  };

  // Troca de quadro sem piscar: o JPEG novo é decodificado fora da tela e só então vai para o <img>
  // (trocar o src direto deixa a imagem vazia até o navegador decodificar). Enquanto um quadro decodifica,
  // só o mais recente que chegar fica na fila; os intermediários são descartados.
  let decodificando = false;
  let proximo = null;
  const mostrar = (dados) => {
    if (decodificando) { proximo = dados; return; }
    decodificando = true;
    const url = URL.createObjectURL(new Blob([dados], { type: 'image/jpeg' }));
    const previa = new Image();
    previa.src = url;
    previa.decode().then(() => {
      if (fechado) { URL.revokeObjectURL(url); return; }
      const anterior = urlAtual;
      urlAtual = url;
      img.src = url; // já decodificada: aparece na hora
      if (anterior) URL.revokeObjectURL(anterior);
      definir('ao-vivo');
    }, () => URL.revokeObjectURL(url)) // quadro corrompido: ignora
      .finally(() => {
        decodificando = false;
        if (proximo && !fechado) { const d = proximo; proximo = null; mostrar(d); }
      });
  };

  const conectar = () => {
    if (fechado) return;
    definir('conectando');
    ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/camera/${cameraId}`);
    ws.binaryType = 'arraybuffer';
    ws.onmessage = (ev) => {
      if (typeof ev.data !== 'string') return mostrar(ev.data);
      let m;
      try { m = JSON.parse(ev.data); } catch { return; }
      if (m.tipo === 'erro') definir('sem-sinal', m.mensagem);
      else if (m.tipo === 'conectando') definir('conectando');
    };
    ws.onclose = (ev) => {
      ws = null;
      if (fechado) return;
      if (ev.code === INDISPONIVEL) return definir('sem-sinal', 'Câmera indisponível');
      definir('sem-sinal', 'Sem conexão com o servidor');
      timer = setTimeout(conectar, RECONECTAR_MS);
    };
  };
  conectar();

  return {
    fechar() {
      if (fechado) return;
      fechado = true;
      clearTimeout(timer);
      if (ws) { ws.onclose = null; ws.onmessage = null; ws.close(); ws = null; }
      proximo = null;
      if (urlAtual) { URL.revokeObjectURL(urlAtual); urlAtual = null; }
      img.removeAttribute('src');
    },
  };
}

const ROTULO = { conectando: 'Conectando…', 'ao-vivo': 'Ao vivo', 'sem-sinal': 'Sem sinal' };

/**
 * Liga o vídeo a um bloco `.camera-quadro` (gerado por htmlQuadro): atualiza a classe de estado e a mensagem.
 * @returns {{ fechar(): void }}
 */
export function ligarQuadro(quadro, cameraId) {
  const aviso = quadro.querySelector('.camera-aviso');
  return abrirVideo(quadro.querySelector('img'), cameraId, (estado, mensagem) => {
    quadro.dataset.estado = estado;
    aviso.textContent = estado === 'ao-vivo' ? '' : (mensagem || ROTULO[estado]);
  });
}

/** Marcação do quadro de vídeo (imagem + aviso de estado por cima). */
export const htmlQuadro = () =>
  '<div class="camera-quadro" data-estado="conectando"><img alt=""><div class="camera-aviso">Conectando…</div></div>';
