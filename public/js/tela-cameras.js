// "Tela de câmeras": janela dedicada (ex.: TV na portaria) sem os menus do app, com as câmeras ativas do local.
// Dois layouts (escolha guardada no navegador, por local):
//  - Grade: se ajusta à tela (1 → inteira, até 4 → 2×2, até 9 → 3×3, depois 4 colunas);
//  - Destaque (10): grade 5×5 com uma câmera grande (4×4) e 9 favoritas na lateral direita e embaixo
//    (lógica em arranjo-cameras.js). ☆ marca favorita; ⤢ põe a câmera em destaque (troca de lugar com a atual).
// Cada câmera é um elemento fixo: trocar layout/destaque só muda a posição na grade (sem piscar nem reconectar).
// Câmeras fora do layout (sem lugar) ficam ocultas e com o vídeo fechado. Clicar numa câmera abre ela grande num modal
// (fecha clicando fora, no ✕ ou com Esc). O menu de grupos (menu-grupos.js) limita a grade às câmeras de um grupo;
// cada grupo tem o próprio layout, destaque e favoritas.
import { store } from './app.js';
import { esc, toast, armazenado, armazenar } from './util.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';
import { abrirModalCamera, fecharModalCamera, cameraNoModal } from './modal-camera.js';
import { calcularArranjo, destacar, alternarFavorita, ehFavorita, LUGARES } from './arranjo-cameras.js';
import { chavePrefsTela } from './grupos-cameras.js';
import { criarMenuGrupos } from './menu-grupos.js';

let raiz;
let localId = null;
let relogio = null;
let prefs = null;
let chavePrefs = null; // onde as prefs carregadas são gravadas (mesmo que o estado mude antes de a tela se redesenhar)
let menu = null; // menu lateral dos grupos
const itens = new Map(); // camera_id -> { el, video: { fechar() } | null }

/** Local da URL (#/tela-cameras/ID); se inválido, o local selecionado no app. */
function localDaUrl() {
  const id = Number(location.hash.split('/')[2]);
  return store.local(id) ? id : store.localAtual();
}

const camerasDoLocal = () => (store.estado.cameras || []).filter((c) => c.local_id === localId && c.ativo);
const camerasVisiveis = () => menu.cameras(); // as do grupo selecionado (ou todas)
const idsVisiveis = () => camerasVisiveis().map((c) => c.id);
const colunas = (n) => (n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4);
/** Preferências do grupo exibido; um grupo ainda sem preferências herda só o layout atual. */
function carregarPrefs() {
  const layout = prefs?.layout ?? armazenado(chavePrefsTela(localId, null), {}).layout ?? 'grade';
  chavePrefs = chavePrefsTela(localId, menu.grupoId());
  prefs = { layout, destaque: null, favoritas: [], ...armazenado(chavePrefs, {}) };
  raiz.querySelector('[data-acao=layout]').value = prefs.layout;
}
function salvarPrefs(novas) {
  prefs = novas;
  armazenar(chavePrefs, prefs);
  posicionar();
}

function fecharTudo() {
  for (const it of itens.values()) it.video?.fechar();
  itens.clear();
}

function render(el) {
  raiz = el;
  localId = localDaUrl();
  const local = store.local(localId);
  fecharTudo();
  menu = null;
  prefs = null;
  if (!local) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um local em Configurações para usar a tela de câmeras.</div>';
    return;
  }
  document.title = `Câmeras · ${local.nome} — DashMonitor`;
  el.innerHTML = `
    <div class="tm tc">
      <header class="tm-topo">
        <strong class="tm-titulo">${esc(local.nome)}</strong>
        <span class="mudo pequeno">Câmeras</span>
        <span class="espaco"></span>
        <button class="btn" data-acao="grupos" title="Abrir ou fechar o menu de grupos">▦ Grupos</button>
        <select class="tc-layout" data-acao="layout" title="Layout">
          <option value="grade">Grade</option><option value="destaque">Destaque (10)</option></select>
        <button class="btn" data-acao="escolher" title="Escolher as câmeras favoritas e a ordem da lateral e de baixo">☆ Escolher câmeras</button>
        ${store.estado.locais.length > 1 ? `<select class="tc-local" data-acao="local" title="Local">${store.estado.locais
          .map((s) => `<option value="${s.id}" ${s.id === localId ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select>` : ''}
        <span class="tm-relogio mono" id="tc-relogio"></span>
        <a class="btn" href="#/tela-mapa/${localId}" title="Ver o mapa deste local">🗺 Mapa</a>
        <button class="btn" data-acao="tela-cheia" title="Tela cheia (F11)">⛶ Tela cheia</button>
        ${store.usuario.papel === 'visualizador' ? '<button class="btn fantasma" data-acao="sair">Sair</button>' : ''}
      </header>
      <div class="tc-corpo">
        <aside class="grupos-menu"></aside>
        <div class="tc-grade" id="tc-grade">
          ${Array.from({ length: LUGARES }, (_, i) => `<div class="tc-vazio-lugar" data-lugar="${i}" hidden>Vazio</div>`).join('')}
          <div class="cartao vazio tc-vazio" hidden>Nenhuma câmera ativa neste local.
            ${store.pode('admin') ? 'Cadastre em Configurações › Câmeras.' : ''}</div>
        </div>
      </div>
    </div>`;
  menu = criarMenuGrupos(el.querySelector('.grupos-menu'), {
    localId, cameras: camerasDoLocal(), aoMudar: sincronizar, podeEditar: false,
  });
  el.onclick = aoClicar;
  el.onchange = (e) => {
    const acao = e.target.dataset.acao;
    if (acao === 'local') location.hash = `#/tela-cameras/${e.target.value}`;
    if (acao === 'layout') salvarPrefs({ ...prefs, layout: e.target.value });
  };
  clearInterval(relogio);
  relogio = setInterval(atualizarRelogio, 1000);
  atualizarRelogio();
  sincronizar();
}

function atualizarRelogio() {
  const el = raiz?.querySelector('#tc-relogio');
  if (el) el.textContent = new Date().toLocaleTimeString('pt-BR');
}

/** Cria/remove os elementos conforme as câmeras do local (sem recriar os que continuam) e posiciona. */
function sincronizar() {
  const grade = raiz?.querySelector('#tc-grade');
  if (!grade || !menu) return;
  menu.desenhar(camerasDoLocal());
  carregarPrefs(); // o grupo pode ter mudado (clique no menu ou excluído em outro navegador)
  const cameras = camerasVisiveis();
  const ids = new Set(cameras.map((c) => c.id));
  for (const [id, it] of itens) if (!ids.has(id)) { it.video?.fechar(); it.el.remove(); itens.delete(id); }
  for (const c of cameras) {
    let it = itens.get(c.id);
    if (!it) {
      const el = document.createElement('div');
      el.className = 'tc-item';
      el.dataset.camera = c.id;
      el.title = 'Clique para abrir em tela maior';
      el.innerHTML = `<div class="camera-titulo"><span class="camera-ponto"></span><span class="tc-nome"></span>
          <button class="tc-botao" data-fav title="Favorita (lateral e embaixo no layout Destaque)">☆</button>
          <button class="tc-botao" data-destacar title="Colocar em destaque">⤢</button></div>${htmlQuadro()}`;
      grade.append(el);
      it = { el, video: null };
      itens.set(c.id, it);
    }
    it.el.querySelector('.tc-nome').textContent = c.nome;
  }
  posicionar();
}

/** Aplica o layout: posição de cada câmera na grade, lugares vazios, botões e vídeos (só os visíveis ficam abertos). */
function posicionar() {
  const grade = raiz?.querySelector('#tc-grade');
  if (!grade) return;
  const ids = idsVisiveis();
  const destaqueLayout = prefs.layout === 'destaque';
  grade.classList.toggle('layout-destaque', destaqueLayout);
  raiz.querySelector('[data-acao=escolher]').hidden = !destaqueLayout;
  const vazio = raiz.querySelector('.tc-vazio');
  vazio.hidden = ids.length > 0;
  vazio.textContent = menu.grupoId() !== null ? 'Este grupo não tem câmeras.'
    : `Nenhuma câmera ativa neste local.${store.pode('admin') ? ' Cadastre em Configurações › Câmeras.' : ''}`;

  const posicao = new Map(); // id -> [linha, coluna, vão]
  if (destaqueLayout) {
    const { destaque, lugares } = calcularArranjo(ids, prefs);
    if (destaque !== null) posicao.set(destaque, [1, 1, 4]);
    lugares.forEach((id, k) => {
      const lugar = k < 4 ? [k + 1, 5, 1] : [5, k - 3, 1];
      if (id !== null) posicao.set(id, lugar);
      const vazio = grade.querySelector(`[data-lugar="${k}"]`);
      vazio.hidden = id !== null || !ids.length;
      vazio.style.gridArea = `${lugar[0]} / ${lugar[1]}`;
    });
    grade.style.removeProperty('--colunas');
    grade.style.removeProperty('--linhas');
  } else {
    grade.querySelectorAll('[data-lugar]').forEach((v) => { v.hidden = true; });
    const n = colunas(ids.length);
    grade.style.setProperty('--colunas', n);
    grade.style.setProperty('--linhas', Math.max(1, Math.ceil(ids.length / n)));
    ids.forEach((id, i) => posicao.set(id, [Math.floor(i / n) + 1, (i % n) + 1, 1]));
  }

  const { destaque } = destaqueLayout ? calcularArranjo(ids, prefs) : { destaque: null };
  for (const [id, it] of itens) {
    const p = posicao.get(id);
    it.el.hidden = !p;
    if (p) it.el.style.gridArea = `${p[0]} / ${p[1]} / span ${p[2]} / span ${p[2]}`;
    const fav = ehFavorita(prefs, ids, id);
    const estrela = it.el.querySelector('[data-fav]');
    estrela.textContent = fav ? '★' : '☆';
    estrela.classList.toggle('ativo', fav);
    it.el.querySelector('[data-destacar]').hidden = !destaqueLayout || id === destaque;
    it.el.classList.toggle('destaque', destaqueLayout && id === destaque);
    // vídeo só para o que está visível (câmeras sem lugar no layout não consomem rede nem ffmpeg)
    if (p && !it.video) it.video = ligarQuadro(it.el.querySelector('.camera-quadro'), id);
    if (!p && it.video) { it.video.fechar(); it.video = null; }
  }
}

function aoClicar(e) {
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'sair') return document.getElementById('btn-sair').click(); // reaproveita o encerramento de sessão do app
  if (acao === 'tela-cheia') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast('O navegador não permitiu a tela cheia (use F11)', 'erro'));
    return;
  }
  if (acao === 'escolher') return abrirEscolha();
  if (acao === 'grupos') return menu?.alternarMenu();
  const item = e.target.closest('.tc-item');
  if (!item) return;
  const id = Number(item.dataset.camera);
  if (e.target.closest('[data-fav]')) {
    const r = alternarFavorita(prefs, idsVisiveis(), id);
    if (r.erro) return toast(r.erro, 'erro');
    return salvarPrefs(r.prefs);
  }
  if (e.target.closest('[data-destacar]')) return salvarPrefs(destacar(prefs, idsVisiveis(), id));
  abrirModalCamera(camerasDoLocal().find((c) => c.id === id));
}

/** Painel para marcar as favoritas (até 9) e definir a ordem dos lugares (1–4 lateral, 5–9 embaixo). */
function abrirEscolha() {
  const cameras = camerasVisiveis();
  const chaveAberta = chavePrefs;
  const ids = cameras.map((c) => c.id);
  const { destaque, lugares } = calcularArranjo(ids, prefs);
  // começa pelo arranjo atual (inclui o padrão quando ainda não há favoritas)
  let selecionadas = lugares.filter((x) => x !== null);
  const nome = (id) => cameras.find((c) => c.id === id)?.nome || '';

  const ov = document.createElement('div');
  ov.className = 'modal';
  ov.style.zIndex = 110;
  ov.innerHTML = `<div class="modal-caixa estreito" style="width:min(560px,100%)">
    <div class="modal-cab"><h2>Escolher câmeras · Destaque (10)</h2><button type="button" class="btn fantasma" data-x>✕</button></div>
    <div class="modal-corpo">
      <p class="mudo pequeno" style="margin:0">Marque até ${LUGARES} câmeras. A ordem define o lugar: <b>1–4</b> na lateral direita
        (de cima para baixo) e <b>5–9</b> embaixo (da esquerda para a direita). A câmera em destaque é escolhida pelo botão ⤢.
        Fica guardado neste navegador.</p>
      <div id="esc-lista" class="tc-escolha"></div>
      <p class="teste-erro pequeno" id="esc-erro" style="margin:0"></p>
    </div>
    <div class="modal-rod"><button type="button" class="btn" data-x>Cancelar</button><button type="button" class="btn primario" id="esc-salvar">Salvar</button></div>
  </div>`;
  document.body.append(ov);
  const fechar = () => { document.removeEventListener('keydown', aoTecla, true); ov.remove(); };
  const aoTecla = (ev) => { if (ev.key === 'Escape') { ev.stopImmediatePropagation(); fechar(); } };
  document.addEventListener('keydown', aoTecla, true);
  ov.addEventListener('mousedown', (ev) => { if (ev.target === ov) fechar(); });
  ov.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', fechar));

  const lista = ov.querySelector('#esc-lista');
  const desenhar = () => {
    const outras = ids.filter((id) => !selecionadas.includes(id));
    lista.innerHTML = [
      ...selecionadas.map((id, i) => `<div class="tc-escolha-linha sel" data-id="${id}">
        <span class="tc-escolha-num">${i + 1}</span><label><input type="checkbox" checked> ${esc(nome(id))}${id === destaque ? ' <span class="mudo">(em destaque)</span>' : ''}</label>
        <span class="espaco"></span>
        <button type="button" class="btn pequeno" data-mover="-1" ${i === 0 ? 'disabled' : ''} title="Subir">↑</button>
        <button type="button" class="btn pequeno" data-mover="1" ${i === selecionadas.length - 1 ? 'disabled' : ''} title="Descer">↓</button></div>`),
      ...outras.map((id) => `<div class="tc-escolha-linha" data-id="${id}"><span class="tc-escolha-num"></span>
        <label><input type="checkbox"> ${esc(nome(id))}${id === destaque ? ' <span class="mudo">(em destaque)</span>' : ''}</label></div>`),
    ].join('') || '<p class="mudo">Nenhuma câmera ativa neste local.</p>';
  };
  desenhar();
  lista.addEventListener('click', (ev) => {
    const linha = ev.target.closest('[data-id]');
    if (!linha) return;
    const id = Number(linha.dataset.id);
    const mover = ev.target.closest('[data-mover]');
    if (mover) {
      const i = selecionadas.indexOf(id);
      const j = i + Number(mover.dataset.mover);
      [selecionadas[i], selecionadas[j]] = [selecionadas[j], selecionadas[i]];
      return desenhar();
    }
    if (ev.target.type !== 'checkbox') return;
    ov.querySelector('#esc-erro').textContent = '';
    if (ev.target.checked) {
      if (selecionadas.length >= LUGARES) {
        ev.target.checked = false;
        ov.querySelector('#esc-erro').textContent = `Limite de ${LUGARES} câmeras favoritas.`;
        return;
      }
      selecionadas.push(id);
    } else selecionadas = selecionadas.filter((x) => x !== id);
    desenhar();
  });
  ov.querySelector('#esc-salvar').addEventListener('click', () => {
    if (chaveAberta !== chavePrefs) return fechar(); // o grupo exibido mudou: não grava por cima de outro
    // a câmera em destaque marcada como favorita deixa o destaque (vai para o lugar dela) — o destaque passa a ser outra
    const destaqueNovo = selecionadas.includes(destaque) ? null : destaque;
    salvarPrefs({ ...prefs, favoritas: selecionadas, destaque: destaqueNovo });
    fechar();
  });
}

export default {
  titulo: 'Tela de câmeras',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') {
      // câmera do modal desativada/excluída: fecha o modal
      if (cameraNoModal() !== null && !camerasDoLocal().some((c) => c.id === cameraNoModal())) fecharModalCamera();
      // local renomeado/excluído muda o topo; câmeras alteradas só sincronizam a grade
      const local = store.local(localId);
      if (!local || raiz.querySelector('.tm-titulo')?.textContent !== local.nome) return render(raiz);
      sincronizar();
    }
  },
  sair() {
    clearInterval(relogio);
    fecharModalCamera();
    fecharTudo();
    menu = null;
    document.title = 'DashMonitor · Monitoramento com CLPs';
  },
};
