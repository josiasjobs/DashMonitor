// Tela "Câmeras": grade de preview ao vivo das câmeras IP do local. Clicar em uma câmera amplia; clicar de novo volta.
// O menu lateral (menu-grupos.js) filtra a grade por grupo.
import { store, seletorLocal } from './app.js';
import { esc } from './util.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';
import { criarMenuGrupos } from './menu-grupos.js';
import { fecharModalCamera, cameraNoModal } from './modal-camera.js';
import { formCamera, excluirCamera } from './camera-form.js';

let raiz;
let videos = [];       // { fechar() } de cada câmera da grade
let assinatura = '';   // câmeras desenhadas (para não reconectar à toa quando chega um "config" que não as muda)
let menu = null;       // menu lateral dos grupos do local exibido
let menuLocal = null;

function camerasDoLocal() {
  const local = store.localAtual();
  return (store.estado.cameras || []).filter((c) => c.local_id === local && c.ativo);
}

/** Desativadas: só o administrador as vê (sem vídeo), para poder reativar; não entram quando há um grupo escolhido. */
function camerasDesativadas() {
  if (!store.pode('admin') || menu.grupoId() !== null) return [];
  const local = store.localAtual();
  return (store.estado.cameras || []).filter((c) => c.local_id === local && !c.ativo);
}

function fecharVideos() {
  for (const v of videos) v.fechar();
  videos = [];
  assinatura = '';
}

function render(el) {
  raiz = el;
  menu = null;
  el.innerHTML = `<div class="barra sub-topo"><span id="sel-local"></span>
      <button class="btn" data-grupos title="Abrir ou fechar o menu de grupos">▦ Grupos</button>
      <span class="espaco"></span>
      ${store.pode('admin') ? '<button class="btn primario" data-nova>+ Nova câmera</button>' : ''}</div>
    <div class="grupos-layout"><aside class="grupos-menu"></aside><div id="cameras-grade"></div></div>`;
  el.querySelector('#sel-local').append(seletorLocal(desenhar));
  el.onclick = (e) => {
    if (e.target.closest('[data-grupos]')) return menu?.alternarMenu();
    if (e.target.closest('[data-nova]')) return formCamera(null, desenhar);
    const editar = e.target.closest('[data-editar-camera]');
    if (editar) return formCamera(Number(editar.dataset.editarCamera), desenhar);
    const excluir = e.target.closest('[data-excluir-camera]');
    if (excluir) return excluirCamera(Number(excluir.dataset.excluirCamera), desenhar);
    e.target.closest('.camera-item:not(.desativada)')?.classList.toggle('ampliada');
  };
  desenhar();
}

/** Cria o menu ao trocar de local; nas outras vezes só o redesenha (grupos ou câmeras podem ter mudado). */
function atualizarMenu() {
  const local = store.localAtual();
  if (menu && menuLocal === local) return menu.desenhar(camerasDoLocal());
  menuLocal = local;
  menu = criarMenuGrupos(raiz.querySelector('.grupos-menu'), {
    localId: local, cameras: camerasDoLocal(), aoMudar: desenharGrade, podeEditar: store.pode('operador'),
  });
}

function desenhar() {
  if (!raiz?.querySelector('#cameras-grade')) return;
  atualizarMenu();
  if (cameraNoModal() !== null && !camerasDoLocal().some((c) => c.id === cameraNoModal())) fecharModalCamera();
  desenharGrade();
}

function desenharGrade() {
  const grade = raiz.querySelector('#cameras-grade');
  const cameras = menu.cameras();
  const desativadas = camerasDesativadas();
  const admin = store.pode('admin');
  const grupoVazio = menu.grupoId() !== null && !cameras.length;
  const nova = JSON.stringify([grupoVazio, admin, [...cameras, ...desativadas].map((c) => [c.id, c.nome, c.url, c.ativo])]);
  if (nova === assinatura && grade.childElementCount) return;
  fecharVideos();
  assinatura = nova;
  if (!cameras.length && !desativadas.length) {
    grade.className = '';
    grade.innerHTML = grupoVazio ? '<div class="cartao vazio">Este grupo não tem câmeras.</div>'
      : `<div class="cartao vazio">Nenhuma câmera cadastrada para este local.
      ${admin ? 'Use o botão <b>+ Nova câmera</b>.' : 'Peça ao administrador para cadastrar.'}</div>`;
    return;
  }
  const acoes = (c) => (admin ? `<span class="camera-acoes">
      <button class="tc-botao" data-editar-camera="${c.id}" title="Editar câmera">✎</button>
      <button class="tc-botao" data-excluir-camera="${c.id}" title="Excluir câmera">🗑</button></span>` : '');
  const titulo = (c) => `<div class="camera-titulo"><span class="camera-ponto"></span><span class="camera-nome">${esc(c.nome)}</span>${acoes(c)}</div>`;
  grade.className = 'cameras-grade';
  grade.innerHTML = cameras.map((c) => `
    <div class="camera-item" data-camera="${c.id}" title="Clique para ampliar / reduzir">
      ${titulo(c)}
      ${htmlQuadro()}
    </div>`).join('') + desativadas.map((c) => `
    <div class="camera-item desativada">
      ${titulo(c)}
      <div class="camera-quadro"><div class="camera-aviso">Desativada</div></div>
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
  sair() {
    fecharModalCamera();
    fecharVideos();
    menu = null;
  },
};
