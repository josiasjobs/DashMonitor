// "Tela de câmeras": janela dedicada (ex.: TV na portaria) sem os menus do app, com a grade das câmeras ativas
// do salão. A grade se ajusta à tela (1 → inteira, até 4 → 2×2, até 9 → 3×3, depois 4 colunas) e clicar
// numa câmera amplia/volta. Tem botão para alternar com a Tela do mapa do mesmo salão.
import { store } from './app.js';
import { esc, toast } from './util.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';

let raiz;
let salaoId = null;
let relogio = null;
let videos = [];       // { fechar() } de cada câmera da grade
let assinatura = '';   // câmeras desenhadas: um "config" que não as muda não reconecta os vídeos

/** Salão da URL (#/tela-cameras/ID); se inválido, o salão selecionado no app. */
function salaoDaUrl() {
  const id = Number(location.hash.split('/')[2]);
  return store.salao(id) ? id : store.salaoAtual();
}

const camerasDoSalao = () => (store.estado.cameras || []).filter((c) => c.salao_id === salaoId && c.ativo);
const colunas = (n) => (n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4);

function fecharVideos() {
  for (const v of videos) v.fechar();
  videos = [];
  assinatura = '';
}

function render(el) {
  raiz = el;
  salaoId = salaoDaUrl();
  const salao = store.salao(salaoId);
  fecharVideos();
  if (!salao) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um salão em Configurações para usar a tela de câmeras.</div>';
    return;
  }
  document.title = `Câmeras · ${salao.nome} — DashMonitor`;
  el.innerHTML = `
    <div class="tm tc">
      <header class="tm-topo">
        <strong class="tm-titulo">${esc(salao.nome)}</strong>
        <span class="mudo pequeno">Câmeras</span>
        <span class="espaco"></span>
        ${store.estado.saloes.length > 1 ? `<select class="tc-salao" data-acao="salao" title="Salão">${store.estado.saloes
          .map((s) => `<option value="${s.id}" ${s.id === salaoId ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select>` : ''}
        <span class="tm-relogio mono" id="tc-relogio"></span>
        <a class="btn" href="#/tela-mapa/${salaoId}" title="Ver o mapa deste salão">🗺 Mapa</a>
        <button class="btn" data-acao="tela-cheia" title="Tela cheia (F11)">⛶ Tela cheia</button>
        ${store.usuario.papel === 'visualizador' ? '<button class="btn fantasma" data-acao="sair">Sair</button>' : ''}
      </header>
      <div class="tc-grade" id="tc-grade"></div>
    </div>`;
  el.onclick = aoClicar;
  el.onchange = (e) => { if (e.target.dataset.acao === 'salao') location.hash = `#/tela-cameras/${e.target.value}`; };
  clearInterval(relogio);
  relogio = setInterval(atualizarRelogio, 1000);
  atualizarRelogio();
  desenharGrade();
}

function atualizarRelogio() {
  const el = raiz?.querySelector('#tc-relogio');
  if (el) el.textContent = new Date().toLocaleTimeString('pt-BR');
}

function desenharGrade() {
  const grade = raiz?.querySelector('#tc-grade');
  if (!grade) return;
  const cameras = camerasDoSalao();
  const nova = JSON.stringify(cameras.map((c) => [c.id, c.nome, c.url]));
  if (nova === assinatura && (grade.childElementCount || !cameras.length)) return;
  fecharVideos();
  assinatura = nova;
  if (!cameras.length) {
    grade.style.removeProperty('--colunas');
    grade.innerHTML = `<div class="cartao vazio tc-vazio">Nenhuma câmera ativa neste salão.
      ${store.pode('admin') ? 'Cadastre em Configurações › Câmeras.' : ''}</div>`;
    return;
  }
  const n = colunas(cameras.length);
  grade.style.setProperty('--colunas', n);
  grade.style.setProperty('--linhas', Math.ceil(cameras.length / n));
  grade.innerHTML = cameras.map((c) => `
    <div class="tc-item" data-camera="${c.id}" title="Clique para ampliar / voltar">
      <div class="camera-titulo"><span class="camera-ponto"></span>${esc(c.nome)}</div>
      ${htmlQuadro()}
    </div>`).join('');
  videos = cameras.map((c) => ligarQuadro(grade.querySelector(`[data-camera="${c.id}"] .camera-quadro`), c.id));
}

function aoClicar(e) {
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'sair') return document.getElementById('btn-sair').click(); // reaproveita o encerramento de sessão do app
  if (acao === 'tela-cheia') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast('O navegador não permitiu a tela cheia (use F11)', 'erro'));
    return;
  }
  const item = e.target.closest('.tc-item');
  if (!item) return;
  const ampliar = !item.classList.contains('ampliada');
  raiz.querySelectorAll('.tc-item.ampliada').forEach((x) => x.classList.remove('ampliada'));
  item.classList.toggle('ampliada', ampliar);
  raiz.querySelector('#tc-grade').classList.toggle('com-ampliada', ampliar);
}

export default {
  titulo: 'Tela de câmeras',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') {
      // salão renomeado/excluído muda o topo; câmeras alteradas refazem só a grade
      const salao = store.salao(salaoId);
      if (!salao || raiz.querySelector('.tm-titulo')?.textContent !== salao.nome) return render(raiz);
      desenharGrade();
    }
  },
  sair() {
    clearInterval(relogio);
    fecharVideos();
    document.title = 'DashMonitor · Salões de Assembleia';
  },
};
