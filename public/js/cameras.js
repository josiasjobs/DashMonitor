// Tela "Câmeras": grade de preview ao vivo das câmeras IP do salão. Clicar em uma câmera amplia; clicar de novo volta.
import { store, seletorSalao } from './app.js';
import { esc } from './util.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';

let raiz;
let videos = [];       // { fechar() } de cada câmera da grade
let assinatura = '';   // câmeras desenhadas (para não reconectar à toa quando chega um "config" que não as muda)

function camerasDoSalao() {
  const salao = store.salaoAtual();
  return (store.estado.cameras || []).filter((c) => c.salao_id === salao && c.ativo);
}

function fecharVideos() {
  for (const v of videos) v.fechar();
  videos = [];
  assinatura = '';
}

function render(el) {
  raiz = el;
  el.innerHTML = '<div class="barra"><span id="sel-salao"></span></div><div id="cameras-grade"></div>';
  el.querySelector('#sel-salao').append(seletorSalao(desenhar));
  el.onclick = (e) => e.target.closest('.camera-item')?.classList.toggle('ampliada');
  desenhar();
}

function desenhar() {
  const grade = raiz?.querySelector('#cameras-grade');
  if (!grade) return;
  const cameras = camerasDoSalao();
  const nova = JSON.stringify(cameras.map((c) => [c.id, c.nome, c.url]));
  if (nova === assinatura && grade.childElementCount) return;
  fecharVideos();
  assinatura = nova;
  if (!cameras.length) {
    grade.className = '';
    grade.innerHTML = `<div class="cartao vazio">Nenhuma câmera cadastrada para este salão.
      ${store.pode('admin') ? 'Cadastre em <a href="#/config">Configurações › Câmeras</a>.' : 'Peça ao administrador para cadastrar em Configurações › Câmeras.'}</div>`;
    return;
  }
  grade.className = 'cameras-grade';
  grade.innerHTML = cameras.map((c) => `
    <div class="camera-item" data-camera="${c.id}" title="Clique para ampliar / reduzir">
      <div class="camera-titulo"><span class="camera-ponto"></span>${esc(c.nome)}</div>
      ${htmlQuadro()}
    </div>`).join('');
  videos = cameras.map((c) => ligarQuadro(grade.querySelector(`[data-camera="${c.id}"] .camera-quadro`), c.id));
}

export default {
  titulo: 'Câmeras',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') desenhar();
  },
  sair() { fecharVideos(); },
};
