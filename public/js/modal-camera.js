// Câmera em tela maior por cima da tela (fecha clicando fora, no ✕ ou com Esc). O servidor reaproveita o ffmpeg dela:
// a imagem aparece na hora.
import { esc } from './util.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';

let modal = null; // { id, ov, video }

export const cameraNoModal = () => modal?.id ?? null;

export function abrirModalCamera(camera) {
  fecharModalCamera();
  const ov = document.createElement('div');
  ov.className = 'modal tc-modal-fundo';
  ov.innerHTML = `<div class="tc-modal" role="dialog" aria-label="${esc(camera.nome)}">
    <div class="camera-titulo"><span class="camera-ponto"></span><span class="tc-nome">${esc(camera.nome)}</span>
      <button class="tc-botao" data-fechar-camera title="Fechar (Esc)">✕</button></div>
    ${htmlQuadro()}</div>`;
  (document.fullscreenElement || document.body).append(ov);
  ov.addEventListener('mousedown', (ev) => { if (ev.target === ov) fecharModalCamera(); }); // clique fora fecha
  ov.querySelector('[data-fechar-camera]').addEventListener('click', fecharModalCamera);
  modal = { id: camera.id, ov, video: ligarQuadro(ov.querySelector('.camera-quadro'), camera.id) };
  document.addEventListener('keydown', teclaModal, true);
}

function teclaModal(ev) {
  if (ev.key === 'Escape') { ev.stopImmediatePropagation(); fecharModalCamera(); }
}

export function fecharModalCamera() {
  if (!modal) return;
  document.removeEventListener('keydown', teclaModal, true);
  modal.video.fechar();
  modal.ov.remove();
  modal = null;
}
