// Recorte e giro de imagem no navegador (sem bibliotecas externas: funciona sem internet).
// recortarImagem(arquivo, { atual }) abre um modal com giro livre e um retângulo ajustável. `atual` = o arquivo é a
// imagem já em uso (modo edição); no modal dá para trocar por outra. Resolve com:
//   • null se o usuário cancelar (botão, Esc ou clique fora) ou salvar a imagem atual sem mudanças;
//   • { arquivo, transformacao }, onde `transformacao` (giro/recorte aplicados sobre a imagem atual, para os
//     marcadores acompanharem) é null quando a imagem foi substituída.
import { abrirModal, fecharModal, toast } from './util.js';
import { dimensoesGiradas, transformarPonto } from './geometria-imagem.js';

const MIN = 5;                 // tamanho mínimo do recorte, em % da imagem
const LIMITE_BYTES = 14e6;     // o servidor aceita até 15 MB
const LADO_PREVIA = 1600;      // a prévia é reduzida para o giro responder rápido em imagens grandes
const FUNDO = '#0a0e13';       // cantos vazios do giro em imagens sem transparência

export { transformarPonto };

const temAlfa = (arquivo) => arquivo.type === 'image/png' || arquivo.type === 'image/gif';

export function recortarImagem(arquivoInicial, { atual = false } = {}) {
  return new Promise((resolve) => {
    let arquivo = arquivoInicial;
    let editandoAtual = atual;
    let angulo = 0;
    let url = URL.createObjectURL(arquivo);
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
      <div class="modal-cab"><h2>${atual ? 'Editar imagem do mapa' : 'Recortar imagem do mapa'}</h2>
        <button class="btn fantasma" data-r="cancelar" title="Cancelar">✕</button></div>
      <div class="modal-corpo">
        <p class="mudo pequeno" style="margin:0">Arraste a área clara para mover e os cantos para redimensionar.
          Só a parte selecionada será usada como mapa.</p>
        <div class="recorte-giro">
          <span>Girar</span>
          <button type="button" class="btn pequeno" data-giro="-90" title="Girar 90° para a esquerda">⟲ 90°</button>
          <input type="range" id="giro-faixa" min="-180" max="180" step="0.5" value="0" aria-label="Ângulo do giro">
          <button type="button" class="btn pequeno" data-giro="90" title="Girar 90° para a direita">⟳ 90°</button>
          <input type="number" id="giro-valor" min="-180" max="180" step="0.1" value="0" aria-label="Ângulo em graus"><span>°</span>
        </div>
        <div class="recorte-quadro"><div class="recorte-palco" id="recorte-palco">
          <canvas role="img" aria-label="Imagem a recortar"></canvas>
          <div class="recorte-caixa" id="recorte-caixa">
            <span class="alca" data-alca="nw"></span><span class="alca" data-alca="ne"></span>
            <span class="alca" data-alca="sw"></span><span class="alca" data-alca="se"></span>
          </div></div></div>
        <div class="mudo pequeno mono" id="recorte-info"></div>
      </div>
      <div class="modal-rod">
        <label class="btn" style="margin-right:auto">Alterar imagem
          <input type="file" id="recorte-arquivo" accept="image/png,image/jpeg,image/webp,image/gif" hidden></label>
        <button class="btn" data-r="cancelar">Cancelar</button>
        <button class="btn" data-r="inteira">Usar imagem inteira</button>
        <button class="btn primario" data-r="recortar"></button>
      </div>`);

    // Esc / clique fora fecham o modal pelo util.js: detecta e trata como cancelamento
    const observador = new MutationObserver(() => { if (!caixa.contains(palco)) terminar(null); });
    const palco = caixa.querySelector('#recorte-palco');
    const canvas = palco.querySelector('canvas');
    const quadro = caixa.querySelector('#recorte-caixa');
    const info = caixa.querySelector('#recorte-info');
    const faixa = caixa.querySelector('#giro-faixa');
    const campo = caixa.querySelector('#giro-valor');
    const img = new Image();
    observador.observe(caixa, { childList: true });

    // retângulo em % da imagem (já girada); imagem nova começa com margem de 5%, a atual começa inteira
    const r = {};
    const selecaoPadrao = () => Object.assign(r, editandoAtual ? { x: 0, y: 0, w: 100, h: 100 } : { x: 5, y: 5, w: 90, h: 90 });
    const desenhar = () => {
      Object.assign(quadro.style, { left: `${r.x}%`, top: `${r.y}%`, width: `${r.w}%`, height: `${r.h}%` });
      if (img.naturalWidth) {
        const d = dimensoesGiradas(img.naturalWidth, img.naturalHeight, angulo);
        info.textContent = `${Math.round(r.w / 100 * d.largura)} × ${Math.round(r.h / 100 * d.altura)} px`;
      }
    };
    const desenharImagem = () => {
      if (!img.naturalWidth) return;
      const d = dimensoesGiradas(img.naturalWidth, img.naturalHeight, angulo);
      const escala = Math.min(1, LADO_PREVIA / Math.max(d.largura, d.altura));
      canvas.width = Math.max(1, Math.round(d.largura * escala));
      canvas.height = Math.max(1, Math.round(d.altura * escala));
      const ctx = canvas.getContext('2d');
      ctx.scale(escala, escala);
      desenharGirada(ctx, img, angulo);
      desenhar();
    };
    const girar = (graus, origem) => {
      angulo = limitar(Number(graus) || 0, -180, 180);
      if (origem !== faixa) faixa.value = angulo;
      if (origem !== campo) campo.value = angulo;
      desenharImagem();
    };
    const modo = () => {
      caixa.querySelector('[data-r="inteira"]').hidden = editandoAtual;
      caixa.querySelector('[data-r="recortar"]').textContent = editandoAtual ? 'Salvar' : 'Recortar e enviar';
    };
    img.addEventListener('load', () => { selecaoPadrao(); girar(0); });
    img.addEventListener('error', () => { toast('Não foi possível abrir a imagem', 'erro'); terminar(null); });
    img.src = url;
    modo();

    faixa.addEventListener('input', () => girar(faixa.value, faixa));
    campo.addEventListener('input', () => girar(campo.value, campo));
    caixa.querySelectorAll('[data-giro]').forEach((b) => b.addEventListener('click', () => {
      const soma = angulo + Number(b.dataset.giro);
      girar(soma > 180 ? soma - 360 : soma < -180 ? soma + 360 : soma);
    }));
    caixa.querySelector('#recorte-arquivo').addEventListener('change', (ev) => {
      const novo = ev.target.files[0];
      ev.target.value = '';
      if (!novo) return;
      URL.revokeObjectURL(url);
      arquivo = novo;
      editandoAtual = false;
      url = URL.createObjectURL(novo);
      img.src = url;
      modo();
    });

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
      if (!img.naturalWidth) return;
      const recorte = acao === 'inteira' ? { x: 0, y: 0, w: 100, h: 100 } : { ...r };
      const semMudanca = !angulo && !recorte.x && !recorte.y && recorte.w === 100 && recorte.h === 100;
      if (editandoAtual && semMudanca) return terminar(null);
      if (acao === 'inteira' && !angulo) return terminar({ arquivo, transformacao: null });
      b.disabled = true;
      try {
        const transformacao = editandoAtual
          ? { largura: img.naturalWidth, altura: img.naturalHeight, angulo, recorte } : null;
        terminar({ arquivo: await gerarRecorte(img, recorte, angulo, arquivo), transformacao });
      } catch (err) {
        b.disabled = false;
        toast(err.message, 'erro');
      }
    }));
  });
}

const limitar = (v, min, max) => Math.min(max, Math.max(min, v));

/** Desenha a imagem girada em torno do centro, ocupando a caixa que a contém a partir de (0, 0). */
function desenharGirada(ctx, img, angulo) {
  const d = dimensoesGiradas(img.naturalWidth, img.naturalHeight, angulo);
  ctx.translate(d.largura / 2, d.altura / 2);
  ctx.rotate((angulo * Math.PI) / 180);
  ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
}

/** Gera a área escolhida num canvas, na resolução original da imagem, e devolve um File. */
async function gerarRecorte(img, r, angulo, original) {
  const d = dimensoesGiradas(img.naturalWidth, img.naturalHeight, angulo);
  const sx = Math.round((r.x / 100) * d.largura);
  const sy = Math.round((r.y / 100) * d.altura);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round((r.w / 100) * d.largura));
  canvas.height = Math.max(1, Math.round((r.h / 100) * d.altura));
  const ctx = canvas.getContext('2d');
  // PNG/GIF (podem ter transparência) → PNG; JPG/WEBP (fotos de satélite) → JPEG
  const comAlfa = temAlfa(original);
  if (!comAlfa) {
    ctx.fillStyle = FUNDO;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.translate(-sx, -sy);
  desenharGirada(ctx, img, angulo);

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
