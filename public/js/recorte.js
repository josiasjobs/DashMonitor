// Recorte de imagem no navegador (sem bibliotecas externas: funciona sem internet).
// recortarImagem(arquivo) abre um modal com um retângulo ajustável e resolve com:
//   • um File com a área recortada ("Recortar e enviar");
//   • o próprio arquivo original ("Usar imagem inteira");
//   • null se o usuário cancelar (botão, Esc ou clique fora).
import { abrirModal, fecharModal, toast } from './util.js';

const MIN = 5;                 // tamanho mínimo do recorte, em % da imagem
const LIMITE_BYTES = 14e6;     // o servidor aceita até 15 MB

export function recortarImagem(arquivo) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(arquivo);
    let concluido = false;
    const terminar = (resultado) => {
      if (concluido) return;
      concluido = true;
      observador.disconnect();
      URL.revokeObjectURL(url);
      fecharModal();
      resolve(resultado);
    };

    const caixa = abrirModal(`
      <div class="modal-cab"><h2>Recortar imagem do mapa</h2>
        <button class="btn fantasma" data-r="cancelar" title="Cancelar">✕</button></div>
      <div class="modal-corpo">
        <p class="mudo pequeno" style="margin:0">Arraste a área clara para mover e os cantos para redimensionar.
          Só a parte selecionada será usada como mapa.</p>
        <div class="recorte-quadro"><div class="recorte-palco" id="recorte-palco">
          <img src="${url}" alt="Imagem a recortar" draggable="false">
          <div class="recorte-caixa" id="recorte-caixa">
            <span class="alca" data-alca="nw"></span><span class="alca" data-alca="ne"></span>
            <span class="alca" data-alca="sw"></span><span class="alca" data-alca="se"></span>
          </div></div></div>
        <div class="mudo pequeno mono" id="recorte-info"></div>
      </div>
      <div class="modal-rod">
        <button class="btn" data-r="cancelar">Cancelar</button>
        <button class="btn" data-r="inteira">Usar imagem inteira</button>
        <button class="btn primario" data-r="recortar">Recortar e enviar</button>
      </div>`);

    // Esc / clique fora fecham o modal pelo util.js: detecta e trata como cancelamento
    const observador = new MutationObserver(() => { if (!caixa.contains(palco)) terminar(null); });
    const palco = caixa.querySelector('#recorte-palco');
    const img = palco.querySelector('img');
    const quadro = caixa.querySelector('#recorte-caixa');
    const info = caixa.querySelector('#recorte-info');
    observador.observe(caixa, { childList: true });

    // retângulo em % da imagem; começa com uma margem de 5%
    const r = { x: 5, y: 5, w: 90, h: 90 };
    const desenhar = () => {
      Object.assign(quadro.style, { left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });
      if (img.naturalWidth) {
        info.textContent = `${Math.round(r.w / 100 * img.naturalWidth)} × ${Math.round(r.h / 100 * img.naturalHeight)} px`;
      }
    };
    img.addEventListener('load', desenhar);
    img.addEventListener('error', () => { toast('Não foi possível abrir a imagem', 'erro'); terminar(null); });
    desenhar();

    palco.addEventListener('pointerdown', (ev) => {
      if (!ev.target.closest('#recorte-caixa')) return;
      ev.preventDefault();
      const alca = ev.target.dataset.alca || 'mover';
      const ret = palco.getBoundingClientRect();
      const inicio = { px: ev.clientX, py: ev.clientY, ...r };
      ev.target.setPointerCapture(ev.pointerId);
      const mover = (e) => {
        const dx = ((e.clientX - inicio.px) / ret.width) * 100;
        const dy = ((e.clientY - inicio.py) / ret.height) * 100;
        if (alca === 'mover') {
          r.x = limitar(inicio.x + dx, 0, 100 - inicio.w);
          r.y = limitar(inicio.y + dy, 0, 100 - inicio.h);
        } else {
          // borda horizontal e vertical que acompanham o ponteiro; a oposta fica fixa
          let esq = inicio.x; let dir = inicio.x + inicio.w;
          let topo = inicio.y; let base = inicio.y + inicio.h;
          if (alca.includes('w')) esq = limitar(esq + dx, 0, dir - MIN); else dir = limitar(dir + dx, esq + MIN, 100);
          if (alca.includes('n')) topo = limitar(topo + dy, 0, base - MIN); else base = limitar(base + dy, topo + MIN, 100);
          Object.assign(r, { x: esq, y: topo, w: dir - esq, h: base - topo });
        }
        desenhar();
      };
      const soltar = () => {
        ev.target.removeEventListener('pointermove', mover);
        ev.target.removeEventListener('pointerup', soltar);
        ev.target.removeEventListener('pointercancel', soltar);
      };
      ev.target.addEventListener('pointermove', mover);
      ev.target.addEventListener('pointerup', soltar);
      ev.target.addEventListener('pointercancel', soltar);
    });

    caixa.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', async () => {
      const acao = b.dataset.r;
      if (acao === 'cancelar') return terminar(null);
      if (acao === 'inteira') return terminar(arquivo);
      b.disabled = true;
      try {
        terminar(await gerarRecorte(img, r, arquivo));
      } catch (err) {
        b.disabled = false;
        toast(err.message, 'erro');
      }
    }));
  });
}

const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

/** Desenha a área escolhida num canvas, na resolução original da imagem, e devolve um File. */
async function gerarRecorte(img, r, original) {
  const sx = Math.round((r.x / 100) * img.naturalWidth);
  const sy = Math.round((r.y / 100) * img.naturalHeight);
  const sw = Math.max(1, Math.round((r.w / 100) * img.naturalWidth));
  const sh = Math.max(1, Math.round((r.h / 100) * img.naturalHeight));
  const canvas = document.createElement('canvas');
  canvas.width = sw;
  canvas.height = sh;
  canvas.getContext('2d').drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);

  // PNG/GIF (podem ter transparência) → PNG; JPG/WEBP (fotos de satélite) → JPEG
  const comAlfa = original.type === 'image/png' || original.type === 'image/gif';
  let blob = await paraBlob(canvas, comAlfa ? 'image/png' : 'image/jpeg');
  if (blob.type === 'image/png' && blob.size > LIMITE_BYTES) blob = await paraBlob(canvas, 'image/jpeg');
  if (blob.size > LIMITE_BYTES) throw new Error('A área recortada ficou grande demais (máx. 15 MB). Recorte uma área menor.');

  const ext = blob.type === 'image/png' ? 'png' : 'jpg';
  const base = (original.name || 'mapa').replace(/\.[^.]+$/, '');
  return new File([blob], `${base}-recorte.${ext}`, { type: blob.type });
}

function paraBlob(canvas, tipo) {
  return new Promise((resolve, reject) => canvas.toBlob(
    (b) => (b ? resolve(b) : reject(new Error('Falha ao gerar a imagem recortada'))), tipo, 0.92));
}
