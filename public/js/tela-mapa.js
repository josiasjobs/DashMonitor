// "Tela do mapa": janela dedicada (ex.: TV na portaria) sem os menus do app.
// Mapa centralizado (mesma visualização da tela Mapa: só CLPs, clique mostra os pontos) e, nas laterais,
// até 5 cards de cada lado com o status dos pontos marcados como "Card" no cadastro do dispositivo e os grupos de
// gráficos (card duplo, ocupa 2 posições, com até 3 mini-gráficos de histórico empilhados).
// Admin pode reorganizar os cards: arrastar (ou clicar em um e depois na posição) troca de lugar.
import { abrirGrafico } from './grafico.js';
import { store } from './app.js';
import { api, esc, toast, icone, statusPonto, textoStatus, relativo, comportamento, armazenado, armazenar } from './util.js';
import { colunaDeCelulas, POR_LADO } from './cards-layout.js';
import { montarSvg } from './grafico.js';
import { criarVista } from './mapa-vista.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';
import { gatilhoAtivo, calcularJanelas, dispensar } from './gatilhos.js';

const ROTULO_TIPO_GRUPO = { caixa_dagua: "Caixa d'água", temperatura: 'Temperatura', generico: 'Gráficos' };
const PERIODO_MINI = '6h';
const ATUALIZAR_MINI_MS = 60000;
const CELULAR = window.matchMedia('(max-width: 760px)');
const ROTULO_STATUS = { on: 'ligado', off: 'desligado', al: 'alarme', of: 'sem comunicação', nd: 'aguardando' };

let raiz;
let localId = null;
let organizando = false;
let legenda = armazenado('telaMapaLegenda', true); // etiquetas com o nome dos itens sobre o mapa
let escolhido = null;   // ponto selecionado para troca por clique (modo organizar)
let relogio = null;
let observador = null;
// câmeras abertas por gatilho (ponto ligado): estado dos gatilhos sobrevive aos re-renders
const estadoGatilhos = new Map();
const janelas = new Map(); // camera_id -> { el, video, canto, tamanho, gatilhos }
let timerCameras = null;
let timerMinis = null;
const historicos = new Map(); // ponto_id -> resposta de /pontos/:id/historico (mini-gráficos dos grupos)
const CANTOS = ['se', 'sd', 'ie', 'id'];

const vista = criarVista({
  obterPalco: () => raiz?.querySelector('#palco'),
  localId: () => localId,
  obterBanner: () => raiz?.querySelector('#banner-critico'),
  obterMoldura: () => raiz?.querySelector('#tm-mapa'),
  obterRodape: () => raiz?.querySelector('#tm-rodape'),
});

/** Local da URL (/mon/mapa/ID); se inválido, o local selecionado no app. */
function localDaUrl() {
  const id = Number(location.pathname.split('/')[3]);
  return store.local(id) ? id : store.localAtual();
}

/** Dispositivos do local atual (ids). */
const dispositivosDoLocal = () => new Set(store.edificiosDo(localId).flatMap((e) => store.dispositivosDo(e.id)).map((d) => d.id));

/** Membros monitorados do grupo, na ordem do cadastro. */
const membrosDoGrupo = (g) => store.estado.pontos
  .filter((p) => p.grupo_id === g.id && p.monitorar).sort((a, b) => a.grupo_ordem - b.grupo_ordem);

/**
 * Cards do local: pontos avulsos (1 célula) e grupos de gráficos (2 células; sem membro monitorado o card aparece
 * esmaecido, para a posição reservada continuar visível e movível), no formato de cards-layout.js ({ chave, posicao, tamanho }) mais o objeto de origem.
 */
function itensDoLocal() {
  const disps = dispositivosDoLocal();
  const avulsos = store.estado.pontos
    .filter((p) => p.monitorar && !p.grupo_id && p.card_posicao !== null && p.card_posicao !== undefined && disps.has(p.dispositivo_id))
    .map((p) => ({ chave: `p${p.id}`, posicao: p.card_posicao, tamanho: 1, ponto: p }));
  const grupos = (store.estado.grupos || [])
    .filter((g) => g.card_posicao !== null && g.card_posicao !== undefined && disps.has(g.dispositivo_id))
    .map((g) => ({ chave: `g${g.id}`, posicao: g.card_posicao, tamanho: 2, grupo: g }));
  return [...avulsos, ...grupos];
}

function render(el) {
  raiz = el;
  localId = localDaUrl();
  const local = store.local(localId);
  if (!store.pode('admin')) organizando = false;
  if (!local) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um local em Configurações para usar a tela do mapa.</div>';
    return;
  }
  document.title = `${local.nome} — DashMonitor`;
  el.innerHTML = `
    <div class="tm ${organizando ? 'organizando' : ''}">
      <header class="tm-topo">
        <strong class="tm-titulo">${esc(local.nome)}</strong>
        <span class="tm-alarmes" id="tm-alarmes"></span>
        <span class="espaco"></span>
        <span class="conexao ${document.getElementById('conexao').classList.contains('on') ? 'on' : ''}" id="tm-conexao">● tempo real</span>
        <span class="tm-relogio mono" id="tm-relogio"></span>
        ${store.pode('admin') ? `<button class="btn ${organizando ? 'primario' : ''}" data-acao="organizar">${organizando ? 'Concluir' : 'Organizar cards'}</button>` : ''}
        <button class="btn ${legenda ? 'ativo' : ''}" data-acao="legenda" title="Mostrar ou ocultar os nomes sobre o mapa (com a legenda oculta, o nome aparece ao passar o mouse)">Legenda</button>
        <a class="btn" href="${store.rotaMon('cameras', localId)}" title="Ver as câmeras deste local em grade">📷 Câmeras</a>
        <button class="btn" data-acao="tela-cheia" title="Tela cheia (F11)">⛶ Tela cheia</button>
        ${store.usuario.papel === 'visualizador' ? '<button class="btn fantasma" data-acao="sair">Sair</button>' : ''}
      </header>
      <div class="banner-critico" id="banner-critico" role="alert" hidden></div>
      ${organizando ? '<div class="tm-dica">Arraste um card para outra posição (ou clique nele e depois na posição desejada). Se a posição estiver ocupada, os dois trocam de lugar. Grupos de gráficos ocupam 2 posições seguidas na mesma coluna.</div>' : ''}
      <div class="tm-corpo">
        <div class="tm-coluna" id="tm-esq"></div>
        <div class="tm-mapa" id="tm-mapa">
          ${local.imagem_mapa
            ? `<div class="mapa-palco ${legenda ? '' : 'sem-etiquetas'}" id="palco"><img src="${esc(local.imagem_mapa)}" alt="Mapa do local ${esc(local.nome)}">
                 <div class="tm-cameras">${CANTOS.map((c) => `<div class="tm-canto ${c}"></div>`).join('')}</div>
                 <div id="marcadores"></div></div>`
            : '<div class="mapa-vazio"><div style="font-size:40px">🗺️</div><div><strong>Nenhuma imagem para este local</strong><br>Carregue a imagem na tela Mapa.</div></div>'}
        </div>
        <div class="tm-coluna" id="tm-dir"></div>
      </div>
      <footer class="tm-rodape" id="tm-rodape" aria-live="polite"></footer>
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
  el.querySelector('#tm-rodape').addEventListener('click', (ev) => vista.clicarRodape(ev));
  ligarArrasto();
  clearInterval(relogio);
  relogio = setInterval(atualizarTopo, 1000);
  clearInterval(timerMinis);
  timerMinis = setInterval(carregarHistoricos, ATUALIZAR_MINI_MS);
  atualizarTopo();
  desenharCards();
  carregarHistoricos();
  vista.desenhar();
  vista.desenharPopup(); // sem imagem do mapa o desenhar() não chega ao rodapé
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
  const disps = store.edificiosDo(localId).flatMap((e) => store.dispositivosDo(e.id));
  const ativos = disps.flatMap((d) => (d.online ? store.pontosDo(d.id).filter((p) => p.em_alarme) : []));
  const el = raiz.querySelector('#tm-alarmes');
  el.className = `tm-alarmes ${ativos.length ? 'ativo' : ''}`;
  el.textContent = ativos.length ? `⚠ ${ativos.length} alarme(s) ativo(s)` : '✔ Sem alarmes';
}

// ------------------------------------------------------------------ câmeras por gatilho
function gatilhosDoLocal() {
  const cameras = new Map((store.estado.cameras || []).filter((c) => c.local_id === localId && c.ativo).map((c) => [c.id, c]));
  return (store.estado.camera_gatilhos || []).filter((g) => cameras.has(g.camera_id));
}

/** Abre/fecha as janelas de câmera conforme o estado dos pontos (chamado a cada atualização e por timer). */
function atualizarCameras() {
  clearTimeout(timerCameras);
  timerCameras = null;
  const palco = raiz?.querySelector('#palco');
  if (!palco) return fecharCameras();
  const gatilhos = gatilhosDoLocal();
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
  const esq = raiz?.querySelector('#tm-esq');
  const dir = raiz?.querySelector('#tm-dir');
  if (!esq || !dir) return;
  const itens = itensDoLocal();
  const html = (lado) => colunaDeCelulas(itens, lado).map((c) => {
    if (c.tipo === 'vazio') return card(null, c.posicao);
    const it = itens.find((i) => i.chave === c.chave);
    return it.grupo ? cardGrupo(it.grupo, c.posicao) : card(it.ponto, c.posicao);
  }).join('');
  esq.innerHTML = html('esq');
  dir.innerHTML = html('dir');
  preencherMinis();
}

function rotuloDoSlot(slot) {
  return `${slot < POR_LADO ? 'Esquerda' : 'Direita'} ${(slot % POR_LADO) + 1}`;
}

function card(p, slot) {
  const rotuloSlot = rotuloDoSlot(slot);
  if (!p) {
    return `<div class="tm-card vazio" data-slot="${slot}">${organizando ? `<span>${rotuloSlot}<br><small>livre</small></span>` : ''}</div>`;
  }
  const d = store.dispositivo(p.dispositivo_id);
  const st = statusPonto(p, d);
  const sel = escolhido === `p${p.id}`;
  const grafico = p.tipo_io === 'AI' && !organizando && store.pode('operador');
  return `<div class="tm-card st-${st} comp-${comportamento(p.categoria)} ${sel ? 'sel' : ''}" data-slot="${slot}" data-chave="p${p.id}" ${grafico ? `data-grafico="${p.id}" style="cursor:pointer"` : ''}
      ${organizando ? 'draggable="true"' : ''} title="${esc(`${p.nome || ''} — ${ROTULO_STATUS[st]}`)}">
    <div class="tm-card-topo"><span class="tm-card-ic">${icone(p.categoria)}</span>
      <span class="tm-card-nome">${esc(p.nome || `${p.tipo_io}${p.numero}`)}</span></div>
    <div class="tm-card-status">${esc(textoStatus(p, d))}</div>
    <div class="tm-card-sub">${esc(d?.nome || '')} · ${p.tipo_io}${p.numero}</div>
    <div class="tm-card-hora">${organizando ? esc(rotuloSlot) : (p.atualizado_em ? `atualizado ${relativo(p.atualizado_em)}` : '')}</div>
  </div>`;
}

const temEscala = (p) => Number.isFinite(p.escala_min) && Number.isFinite(p.escala_max) && p.escala_min < p.escala_max;

/**
 * Dados do tubo de nível de um ponto: valor (só o número; a unidade vai no cabeçalho do card), preenchimento (%) dentro
 * da faixa escala_min..escala_max e posição (%) do limite de alarme baixo. `pct` é null sem leitura válida (CLP offline/aguardando).
 */
function tuboDe(p, d) {
  const faixa = p.escala_max - p.escala_min;
  const pos = (v) => Math.min(100, Math.max(0, ((v - p.escala_min) / faixa) * 100));
  const casas = p.casas ?? 1;
  const fmt = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 2 }); // rótulos da escala
  const fmtValor = (v) => Number(v).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas });
  const lido = ['on', 'off', 'al'].includes(statusPonto(p, d)) && Number.isFinite(p.valor_num);
  const baixo = Number.isFinite(p.alarme_baixo) && p.alarme_baixo >= p.escala_min && p.alarme_baixo <= p.escala_max ? p.alarme_baixo : null;
  // cor: vermelho = alarme (limite atingido ou ultrapassado); verde = dentro da escala; azul = fora da escala sem alarme
  const v = p.valor_num;
  const noLimite = Number.isFinite(p.alarme_baixo) && v <= p.alarme_baixo || Number.isFinite(p.alarme_alto) && v >= p.alarme_alto;
  const nivel = !lido ? 'sem' : (p.em_alarme || noLimite) ? 'al' : (v < p.escala_min || v > p.escala_max) ? 'fora' : 'ok';
  return {
    nivel,
    // percentual na escala sem limitar (0% = mín., 100% = máx.; fora da escala fica < 0% ou > 100%)
    percentual: lido ? `${Math.round(((v - p.escala_min) / faixa) * 100).toLocaleString('pt-BR')}%` : '',
    pct: lido ? pos(p.valor_num) : null,
    valor: lido ? fmtValor(p.valor_num) : '—',
    baixo: baixo === null ? null : pos(baixo),
    rotuloBaixo: baixo === null ? '' : fmt(baixo),
    rotuloMin: fmt(p.escala_min),
    rotuloMax: fmt(p.escala_max),
  };
}

/** Unidade comum dos membros do grupo (para o cabeçalho do card de tubos); vazio se diferirem. */
const unidadeDoGrupo = (membros) => {
  const us = new Set(membros.map((p) => p.unidade || ''));
  return us.size === 1 ? [...us][0] : '';
};

/** Pior estado entre os membros: alarme > sem comunicação > aguardando > normal. */
function estadoDoGrupo(membros) {
  const estados = membros.map((p) => statusPonto(p, store.dispositivo(p.dispositivo_id)));
  return ['al', 'of', 'nd'].find((e) => estados.includes(e)) || 'on';
}

/** Card duplo: cabeçalho e um bloco por ponto (nome, valor atual e mini-gráfico das últimas 6 h). */
function cardGrupo(g, slot) {
  const membros = membrosDoGrupo(g);
  if (!membros.length) {
    const sel = escolhido === `g${g.id}`;
    return `<div class="tm-card grupo fantasma ${sel ? 'sel' : ''}" data-slot="${slot}" data-chave="g${g.id}" ${organizando ? 'draggable="true"' : ''}>
      <div class="tm-card-topo"><span class="tm-card-ic">${icone('nivel')}</span><span class="tm-card-nome">${esc(g.nome)}</span></div>
      <div class="tm-mini-vazio">Sem pontos monitorados${organizando ? ` · ${esc(rotuloDoSlot(slot))}` : ''}</div></div>`;
  }
  const st = estadoDoGrupo(membros);
  const sel = escolhido === `g${g.id}`;
  const clicavel = !organizando && store.pode('operador');
  const comEscala = membros.every(temEscala); // todos com faixa mín./máx.: níveis em tubos verticais em vez do histórico
  const tubos = membros.map((p) => {
    const d = store.dispositivo(p.dispositivo_id);
    const n = tuboDe(p, d);
    const rotuloBaixo = n.baixo === null ? '' : `<span class="tm-tubo-lim" style="bottom:${n.baixo}%">mín. ${esc(n.rotuloBaixo)}</span>`;
    return `<div class="tm-tubo n-${n.nivel}" ${clicavel ? `data-grafico="${p.id}" style="cursor:pointer" title="Clique para ver o histórico completo"` : ''}>
      <strong class="tm-tubo-valor">${esc(n.valor)}</strong>
      <div class="tm-tubo-area">
        <div class="tm-tubo-barra" role="img" aria-label="${esc(`${p.nome || `AI${p.numero}`}: ${textoStatus(p, d)}`)}">
          ${n.pct === null ? '' : `<div class="tm-tubo-nivel" style="height:${n.pct}%"></div>`}
          ${n.baixo === null ? '' : `<div class="tm-tubo-marca" style="bottom:${n.baixo}%"></div>`}
        </div>
        <span class="tm-tubo-lim max">${esc(n.rotuloMax)}</span>${rotuloBaixo}<span class="tm-tubo-lim min">${esc(n.rotuloMin)}</span>
      </div>
      <span class="tm-tubo-nome">${esc(p.nome || `AI${p.numero}`)}</span>
      ${n.percentual ? `<span class="tm-tubo-pct">${esc(n.percentual)}</span>` : ''}</div>`;
  }).join('');
  const blocos = membros.map((p) => {
    const d = store.dispositivo(p.dispositivo_id);
    const s = statusPonto(p, d);
    return `<div class="tm-grupo-bloco st-${s}" ${clicavel ? `data-grafico="${p.id}" style="cursor:pointer" title="Clique para ver o histórico completo"` : ''}>
      <div class="tm-grupo-linha"><span class="tm-grupo-nome">${esc(p.nome || `AI${p.numero}`)}</span>
        <strong class="tm-grupo-valor">${esc(textoStatus(p, d))}</strong></div>
      <div class="tm-mini" data-mini="${p.id}"></div></div>`;
  }).join('');
  return `<div class="tm-card grupo st-${st} ${sel ? 'sel' : ''}" data-slot="${slot}" data-chave="g${g.id}" ${organizando ? 'draggable="true"' : ''}
      title="${esc(`${g.nome} — ${ROTULO_STATUS[st]}`)}">
    <div class="tm-card-topo"><span class="tm-card-ic">${icone(g.tipo === 'temperatura' ? 'temperatura' : g.tipo === 'caixa_dagua' ? 'nivel' : 'generico')}</span>
      <span class="tm-card-nome">${esc(g.nome)}</span>
      <span class="tm-card-sub">${esc(organizando ? rotuloDoSlot(slot) : (comEscala ? unidadeDoGrupo(membros) : (ROTULO_TIPO_GRUPO[g.tipo] !== g.nome && ROTULO_TIPO_GRUPO[g.tipo]) || ''))}</span></div>
    ${comEscala ? `<div class="tm-grupo-tubos">${tubos}</div>` : `<div class="tm-grupo-blocos">${blocos}</div>`}
  </div>`;
}

/** Mini-gráfico de cada membro a partir do cache; sem dado ainda, mostra "Sem dados". */
function preencherMinis() {
  for (const el of raiz?.querySelectorAll('[data-mini]') || []) {
    const h = historicos.get(Number(el.dataset.mini));
    el.innerHTML = h && h.pontos.length ? montarSvg(h, PERIODO_MINI, esc, { compacto: true, largura: el.clientWidth, altura: el.clientHeight })
      : `<span class="tm-mini-vazio">${h ? 'Sem dados no período' : ''}</span>`;
  }
}

/** Busca o histórico (6 h) dos membros dos grupos visíveis; chamado ao montar e a cada minuto. */
async function carregarHistoricos() {
  const ids = itensDoLocal().filter((i) => i.grupo).flatMap((i) => membrosDoGrupo(i.grupo).map((p) => p.id));
  await Promise.all(ids.map(async (id) => {
    try {
      historicos.set(id, await api(`/pontos/${id}/historico?periodo=${PERIODO_MINI}`));
    } catch { /* mantém o gráfico anterior; sem nenhum, o bloco fica vazio */ }
  }));
  if (raiz?.isConnected) preencherMinis();
}

async function moverCard(chave, slot) {
  const corpo = { posicao: slot };
  corpo[chave[0] === 'g' ? 'grupo_id' : 'ponto_id'] = Number(chave.slice(1));
  try {
    const r = await api('/cards/posicao', { metodo: 'PUT', corpo });
    store.aplicarCards(r.alterados);
    desenharCards();
  } catch (err) {
    toast(err.message, 'erro');
    desenharCards();
  }
}

function ligarArrasto() {
  for (const col of raiz.querySelectorAll('.tm-coluna')) {
    col.addEventListener('dragstart', (e) => {
      const c = e.target.closest('[data-chave]');
      if (!organizando || !c) return;
      e.dataTransfer.setData('text/plain', c.dataset.chave);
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
      const chave = e.dataTransfer.getData('text/plain');
      escolhido = null;
      if (chave) moverCard(chave, Number(alvo.dataset.slot));
      else desenharCards();
    });
  }
}

async function aoClicar(e) {
  const gr = e.target.closest('[data-grafico]');
  if (gr && !organizando) return abrirGrafico(store.estado.pontos.find((x) => x.id === Number(gr.dataset.grafico)));
  // clique fora do rodapé e do mapa (que trata a própria seleção) fecha os detalhes
  // (composedPath: o mapa redesenha os marcadores no próprio clique, então e.target já pode estar fora do DOM)
  if (!e.composedPath().some((n) => n.id === 'tm-rodape' || n.id === 'palco')) vista.fechar();
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'sair') return document.getElementById('btn-sair').click(); // reaproveita o encerramento de sessão do app
  if (acao === 'fechar-camera') {
    e.stopPropagation();
    const j = janelas.get(Number(e.target.closest('[data-camera]').dataset.camera));
    if (j) { dispensar(estadoGatilhos, j.gatilhos); atualizarCameras(); }
    return;
  }
  if (acao === 'legenda') {
    legenda = !legenda;
    armazenar('telaMapaLegenda', legenda);
    raiz.querySelector('#palco')?.classList.toggle('sem-etiquetas', !legenda);
    e.target.closest('[data-acao]').classList.toggle('ativo', legenda);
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
    const chave = slot.dataset.chave || null;
    if (escolhido && escolhido !== chave) {
      const origem = escolhido;
      escolhido = null;
      return moverCard(origem, Number(slot.dataset.slot));
    }
    escolhido = escolhido === chave ? null : chave;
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
    clearInterval(timerMinis);
    historicos.clear();
    observador?.disconnect();
    vista.limpar();
    fecharCameras();
    organizando = false;
    escolhido = null;
    document.title = 'DashMonitor · Monitoramento com CLPs';
  },
};
