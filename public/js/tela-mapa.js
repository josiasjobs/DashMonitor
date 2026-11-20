// "Tela do mapa": janela dedicada (ex.: TV na portaria) sem os menus do app.
// Mapa centralizado (mesma visualização da tela Mapa: só CLPs, clique mostra os pontos) e, nas laterais,
// até 4 cards de cada lado com o status dos pontos marcados como "Card" no cadastro do dispositivo.
// Admin pode reorganizar os cards: arrastar (ou clicar em um e depois na posição) troca os dois de lugar.
import { abrirGrafico } from './grafico.js';
import { store } from './app.js';
import { api, esc, toast, icone, statusPonto, textoStatus, relativo, comportamento } from './util.js';
import { criarVista } from './mapa-vista.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';
import { gatilhoAtivo, calcularJanelas, dispensar } from './gatilhos.js';

const POR_LADO = 4;
const TOTAL = POR_LADO * 2;
const CELULAR = window.matchMedia('(max-width: 760px)');
const ROTULO_STATUS = { on: 'ligado', off: 'desligado', al: 'alarme', of: 'sem comunicação', nd: 'aguardando' };

let raiz;
let salaoId = null;
let organizando = false;
let escolhido = null;   // ponto selecionado para troca por clique (modo organizar)
let relogio = null;
let observador = null;
// câmeras abertas por gatilho (ponto ligado): estado dos gatilhos sobrevive aos re-renders
const estadoGatilhos = new Map();
const janelas = new Map(); // camera_id -> { el, video, canto, tamanho, gatilhos }
let timerCameras = null;
const CANTOS = ['se', 'sd', 'ie', 'id'];

const vista = criarVista({
  obterPalco: () => raiz?.querySelector('#palco'),
  salaoId: () => salaoId,
  obterBanner: () => raiz?.querySelector('#banner-critico'),
  obterMoldura: () => raiz?.querySelector('#tm-mapa'),
});

/** Salão da URL (#/tela-mapa/ID); se inválido, o salão selecionado no app. */
function salaoDaUrl() {
  const id = Number(location.hash.split('/')[2]);
  return store.salao(id) ? id : store.salaoAtual();
}

/** Pontos do salão com card, indexados pela posição (0–3 esquerda, 4–7 direita). */
function cardsDoSalao() {
  const slots = Array(TOTAL).fill(null);
  const disps = new Set(store.edificiosDo(salaoId).flatMap((e) => store.dispositivosDo(e.id)).map((d) => d.id));
  for (const p of store.estado.pontos) {
    if (p.monitorar && p.card_posicao !== null && p.card_posicao !== undefined && disps.has(p.dispositivo_id)) {
      slots[p.card_posicao] ??= p;
    }
  }
  return slots;
}

function render(el) {
  raiz = el;
  salaoId = salaoDaUrl();
  const salao = store.salao(salaoId);
  if (!store.pode('admin')) organizando = false;
  if (!salao) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um salão em Configurações para usar a tela do mapa.</div>';
    return;
  }
  document.title = `${salao.nome} — DashMonitor`;
  el.innerHTML = `
    <div class="tm ${organizando ? 'organizando' : ''}">
      <header class="tm-topo">
        <strong class="tm-titulo">${esc(salao.nome)}</strong>
        <span class="tm-alarmes" id="tm-alarmes"></span>
        <span class="espaco"></span>
        <span class="conexao ${document.getElementById('conexao').classList.contains('on') ? 'on' : ''}" id="tm-conexao">● tempo real</span>
        <span class="tm-relogio mono" id="tm-relogio"></span>
        ${store.pode('admin') ? `<button class="btn ${organizando ? 'primario' : ''}" data-acao="organizar">${organizando ? 'Concluir' : 'Organizar cards'}</button>` : ''}
        <a class="btn" href="#/tela-cameras/${salaoId}" title="Ver as câmeras deste salão em grade">📷 Câmeras</a>
        <button class="btn" data-acao="tela-cheia" title="Tela cheia (F11)">⛶ Tela cheia</button>
        ${store.usuario.papel === 'visualizador' ? '<button class="btn fantasma" data-acao="sair">Sair</button>' : ''}
      </header>
      <div class="banner-critico" id="banner-critico" role="alert" hidden></div>
      ${organizando ? '<div class="tm-dica">Arraste um card para outra posição (ou clique nele e depois na posição desejada). Se a posição estiver ocupada, os dois trocam de lugar.</div>' : ''}
      <div class="tm-corpo">
        <div class="tm-coluna" id="tm-esq"></div>
        <div class="tm-mapa" id="tm-mapa">
          ${salao.imagem_mapa
            ? `<div class="mapa-palco" id="palco"><img src="${esc(salao.imagem_mapa)}" alt="Mapa do salão ${esc(salao.nome)}">
                 <div class="tm-cameras">${CANTOS.map((c) => `<div class="tm-canto ${c}"></div>`).join('')}</div>
                 <div id="marcadores"></div><div id="popup"></div></div>`
            : '<div class="mapa-vazio"><div style="font-size:40px">🗺️</div><div><strong>Nenhuma imagem para este salão</strong><br>Carregue a imagem na tela Mapa.</div></div>'}
        </div>
        <div class="tm-coluna" id="tm-dir"></div>
      </div>
    </div>`;

  el.onclick = aoClicar;
  fecharCameras(); // o DOM foi recriado; as janelas voltam em atualizarCameras()
  const palco = el.querySelector('#palco');
  if (palco) {
    palco.addEventListener('click', (ev) => { if (!ev.target.closest('.tm-camera')) vista.clicar(ev); });
    palco.querySelector('img').addEventListener('load', ajustarMapa);
    observador?.disconnect();
    observador = new ResizeObserver(ajustarMapa);
    observador.observe(el.querySelector('#tm-mapa'));
  }
  ligarArrasto();
  clearInterval(relogio);
  relogio = setInterval(atualizarTopo, 1000);
  atualizarTopo();
  desenharCards();
  vista.desenhar();
  atualizarCameras();
}

/** Faz a imagem caber inteira no espaço central (largura e altura), centralizada. */
function ajustarMapa() {
  const area = raiz?.querySelector('#tm-mapa');
  const palco = raiz?.querySelector('#palco');
  const img = palco?.querySelector('img');
  if (!area || !img?.naturalWidth) return;
  const proporcao = img.naturalWidth / img.naturalHeight;
  // celular: cards abaixo do mapa, que ocupa a largura toda; tela grande: cabe inteiro na altura disponível
  const largura = CELULAR.matches ? area.clientWidth : Math.min(area.clientWidth, area.clientHeight * proporcao);
  palco.style.width = `${Math.floor(largura)}px`;
  vista.desenharPopup(); // reposiciona o balão do CLP para o novo tamanho
}

function atualizarTopo() {
  if (!raiz?.isConnected) return;
  const agora = new Date();
  raiz.querySelector('#tm-relogio').textContent = agora.toLocaleTimeString('pt-BR');
  raiz.querySelector('#tm-conexao')?.classList.toggle('on', document.getElementById('conexao').classList.contains('on'));
  const disps = store.edificiosDo(salaoId).flatMap((e) => store.dispositivosDo(e.id));
  const ativos = disps.flatMap((d) => (d.online ? store.pontosDo(d.id).filter((p) => p.em_alarme) : []));
  const el = raiz.querySelector('#tm-alarmes');
  el.className = `tm-alarmes ${ativos.length ? 'ativo' : ''}`;
  el.textContent = ativos.length ? `⚠ ${ativos.length} alarme(s) ativo(s)` : '✔ Sem alarmes';
}

// ------------------------------------------------------------------ câmeras por gatilho
function gatilhosDoSalao() {
  const cameras = new Map((store.estado.cameras || []).filter((c) => c.salao_id === salaoId && c.ativo).map((c) => [c.id, c]));
  return (store.estado.camera_gatilhos || []).filter((g) => cameras.has(g.camera_id));
}

/** Abre/fecha as janelas de câmera conforme o estado dos pontos (chamado a cada atualização e por timer). */
function atualizarCameras() {
  clearTimeout(timerCameras);
  timerCameras = null;
  const palco = raiz?.querySelector('#palco');
  if (!palco) return fecharCameras();
  const gatilhos = gatilhosDoSalao();
  const pontos = new Map(store.estado.pontos.map((p) => [p.id, p]));
  const { janelas: desejadas, proximaRevisaoMs } = calcularJanelas({
    gatilhos,
    ativo: (g) => { const p = pontos.get(g.ponto_id); return gatilhoAtivo(p, p && store.dispositivo(p.dispositivo_id), g.quando); },
    estado: estadoGatilhos,
    agora: Date.now(),
  });

  const manter = new Set(desejadas.map((j) => j.camera_id));
  for (const [id, j] of janelas) if (!manter.has(id)) { j.video.fechar(); j.el.remove(); janelas.delete(id); }
  for (const d of desejadas) {
    const ids = gatilhos.filter((g) => g.camera_id === d.camera_id).map((g) => g.id);
    let j = janelas.get(d.camera_id);
    if (j && (j.canto !== d.canto || j.tamanho !== d.tamanho)) { j.video.fechar(); j.el.remove(); janelas.delete(d.camera_id); j = null; }
    if (j) { j.gatilhos = ids; continue; }
    const camera = store.estado.cameras.find((c) => c.id === d.camera_id);
    const el = document.createElement('div');
    el.className = `tm-camera tam-${d.tamanho}`;
    el.dataset.camera = d.camera_id;
    el.innerHTML = `<div class="tm-camera-topo"><span class="camera-ponto"></span><span class="tm-camera-nome">${esc(camera?.nome || 'Câmera')}</span>
      <button class="tm-camera-fechar" data-acao="fechar-camera" data-camera="${d.camera_id}" title="Fechar até o próximo acionamento">✕</button></div>${htmlQuadro()}`;
    palco.querySelector(`.tm-canto.${d.canto}`).append(el);
    janelas.set(d.camera_id, { el, video: ligarQuadro(el.querySelector('.camera-quadro'), d.camera_id), canto: d.canto, tamanho: d.tamanho, gatilhos: ids });
  }
  // mantém a ordem (gatilho de menor id primeiro) dentro de cada canto. Só move o que está fora de lugar:
  // reinserir um elemento no DOM reinicia a animação de abertura e faz a janela piscar a cada atualização.
  const posicao = {};
  for (const d of desejadas) {
    const { el } = janelas.get(d.camera_id);
    const canto = el.parentElement;
    const i = (posicao[d.canto] = (posicao[d.canto] ?? -1) + 1);
    if (canto.children[i] !== el) canto.insertBefore(el, canto.children[i] ?? null);
  }
  if (proximaRevisaoMs !== null) timerCameras = setTimeout(atualizarCameras, proximaRevisaoMs + 50);
}

function fecharCameras() {
  clearTimeout(timerCameras);
  timerCameras = null;
  for (const j of janelas.values()) { j.video.fechar(); j.el.remove(); }
  janelas.clear();
}

// ------------------------------------------------------------------ cards
function desenharCards() {
  const slots = cardsDoSalao();
  const esq = raiz?.querySelector('#tm-esq');
  const dir = raiz?.querySelector('#tm-dir');
  if (!esq || !dir) return;
  esq.innerHTML = slots.slice(0, POR_LADO).map((p, i) => card(p, i)).join('');
  dir.innerHTML = slots.slice(POR_LADO).map((p, i) => card(p, i + POR_LADO)).join('');
}

function card(p, slot) {
  const rotuloSlot = `${slot < POR_LADO ? 'Esquerda' : 'Direita'} ${(slot % POR_LADO) + 1}`;
  if (!p) {
    return `<div class="tm-card vazio" data-slot="${slot}">${organizando ? `<span>${rotuloSlot}<br><small>livre</small></span>` : ''}</div>`;
  }
  const d = store.dispositivo(p.dispositivo_id);
  const st = statusPonto(p, d);
  const sel = escolhido === p.id;
  const grafico = p.tipo_io === 'AI' && !organizando && store.pode('operador');
  return `<div class="tm-card st-${st} comp-${comportamento(p.categoria)} ${sel ? 'sel' : ''}" data-slot="${slot}" data-ponto="${p.id}" ${grafico ? `data-grafico="${p.id}" style="cursor:pointer"` : ''}
      ${organizando ? 'draggable="true"' : ''} title="${esc(`${p.nome || ''} — ${ROTULO_STATUS[st]}`)}">
    <div class="tm-card-topo"><span class="tm-card-ic">${icone(p.categoria)}</span>
      <span class="tm-card-nome">${esc(p.nome || `${p.tipo_io}${p.numero}`)}</span></div>
    <div class="tm-card-status">${esc(textoStatus(p, d))}</div>
    <div class="tm-card-sub">${esc(d?.nome || '')} · ${p.tipo_io}${p.numero}</div>
    <div class="tm-card-hora">${organizando ? esc(rotuloSlot) : (p.atualizado_em ? `atualizado ${relativo(p.atualizado_em)}` : '')}</div>
  </div>`;
}

async function moverCard(pontoId, slot) {
  const p = store.estado.pontos.find((x) => x.id === pontoId);
  if (!p || p.card_posicao === slot) return;
  // aplica já na tela (troca otimista) e confirma no servidor
  const ocupante = cardsDoSalao()[slot];
  const anterior = p.card_posicao;
  p.card_posicao = slot;
  if (ocupante) ocupante.card_posicao = anterior;
  desenharCards();
  try {
    await api('/cards/posicao', { metodo: 'PUT', corpo: { ponto_id: pontoId, posicao: slot } });
  } catch (err) {
    p.card_posicao = anterior;
    if (ocupante) ocupante.card_posicao = slot;
    desenharCards();
    toast(err.message, 'erro');
  }
}

function ligarArrasto() {
  for (const col of raiz.querySelectorAll('.tm-coluna')) {
    col.addEventListener('dragstart', (e) => {
      const c = e.target.closest('[data-ponto]');
      if (!organizando || !c) return;
      e.dataTransfer.setData('text/plain', c.dataset.ponto);
      e.dataTransfer.effectAllowed = 'move';
      c.classList.add('arrastando');
    });
    col.addEventListener('dragend', (e) => e.target.closest?.('.tm-card')?.classList.remove('arrastando'));
    col.addEventListener('dragover', (e) => {
      if (!organizando || !e.target.closest('[data-slot]')) return;
      e.preventDefault();
      raiz.querySelectorAll('.tm-card.alvo').forEach((x) => x.classList.remove('alvo'));
      e.target.closest('[data-slot]').classList.add('alvo');
    });
    col.addEventListener('dragleave', (e) => e.target.closest?.('[data-slot]')?.classList.remove('alvo'));
    col.addEventListener('drop', (e) => {
      const alvo = e.target.closest('[data-slot]');
      if (!organizando || !alvo) return;
      e.preventDefault();
      const id = Number(e.dataTransfer.getData('text/plain'));
      escolhido = null;
      if (id) moverCard(id, Number(alvo.dataset.slot));
      else desenharCards();
    });
  }
}

async function aoClicar(e) {
  const gr = e.target.closest('[data-grafico]');
  if (gr && !organizando) return abrirGrafico(store.estado.pontos.find((x) => x.id === Number(gr.dataset.grafico)));
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'sair') return document.getElementById('btn-sair').click(); // reaproveita o encerramento de sessão do app
  if (acao === 'fechar-camera') {
    e.stopPropagation();
    const j = janelas.get(Number(e.target.closest('[data-camera]').dataset.camera));
    if (j) { dispensar(estadoGatilhos, j.gatilhos); atualizarCameras(); }
    return;
  }
  if (acao === 'organizar') { organizando = !organizando; escolhido = null; return render(raiz); }
  if (acao === 'tela-cheia') {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen?.().catch(() => toast('O navegador não permitiu a tela cheia (use F11)', 'erro'));
    return;
  }
  // modo organizar: clique em um card e depois na posição de destino (útil em telas de toque)
  const slot = organizando && e.target.closest('.tm-coluna [data-slot]');
  if (slot) {
    const pontoId = Number(slot.dataset.ponto) || null;
    if (escolhido && escolhido !== pontoId) {
      const id = escolhido;
      escolhido = null;
      return moverCard(id, Number(slot.dataset.slot));
    }
    escolhido = escolhido === pontoId ? null : pontoId;
    desenharCards();
  }
}

export default {
  titulo: 'Tela do mapa',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') return render(raiz);
    if (motivo === 'posicao') return vista.desenhar();
    desenharCards();
    if (motivo === 'pontos') vista.desenhar();
    atualizarTopo();
    atualizarCameras();
  },
  sair() {
    clearInterval(relogio);
    observador?.disconnect();
    vista.limpar();
    fecharCameras();
    organizando = false;
    escolhido = null;
    document.title = 'DashMonitor · Salões de Assembleia';
  },
};
