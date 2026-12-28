// "Tela do mapa": janela dedicada (ex.: TV na portaria) sem os menus do app.
// Mapa centralizado (mesma visualização da tela Mapa: só CLPs, clique mostra os pontos) e, nas laterais,
// até 5 cards de cada lado, na arrumação do usuário: status dos pontos marcados como "Card" no cadastro do dispositivo,
// grupos de gráficos (card duplo, ocupa 2 posições, com até 3 mini-gráficos de histórico empilhados) e botões dos
// comandos de rede liberados a ele.
// Cada usuário arruma os próprios cards: clicar numa posição abre a lista de escolha e arrastar troca de lugar.
import { abrirGrafico } from './grafico.js';
import { store, botaoSom, alternarSom, atualizarAlarmes } from './app.js';
import { api, esc, toast, icone, statusPonto, textoStatus, relativo, comportamento, armazenado, armazenar, botaoTelaCheia, alternarTelaCheia } from './util.js';
import { colunaDeCelulas } from './cards-layout.js';
import { montarSvg } from './grafico.js';
import { acionarComando } from './painel.js';
import { abrirEscolha, rotuloDoSlot } from './card-escolha.js';
import { criarVista, classeCor } from './mapa-vista.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';
import { gatilhoAtivo, calcularJanelas, dispensar } from './gatilhos.js';

const ROTULO_TIPO_GRUPO = { caixa_dagua: "Caixa d'água", temperatura: 'Temperatura', generico: 'Gráficos' };
const PERIODO_MINI = '6h';
const ATUALIZAR_MINI_MS = 60000;
const CELULAR = window.matchMedia('(max-width: 760px)');
const ICONE_COMANDO = '<svg viewBox="0 0 24 24"><path d="M12 3v9M6.3 7a8 8 0 1 0 11.4 0"/></svg>';
const ROTULO_STATUS = { on: 'ligado', off: 'desligado', al: 'alarme', of: 'sem comunicação', nd: 'aguardando' };

let raiz;
let localId = null;
let organizando = false;
let legenda = armazenado('telaMapaLegenda', true); // etiquetas com o nome dos itens sobre o mapa
let relogio = null;
let observador = null;
// câmeras abertas por gatilho (ponto ligado): estado dos gatilhos sobrevive aos re-renders
const estadoGatilhos = new Map();
const janelas = new Map(); // camera_id -> { el, video, canto, tamanho, gatilhos }
let timerCameras = null;
let timerMinis = null;
const historicos = new Map(); // ponto_id -> resposta de /pontos/:id/historico (mini-gráficos dos grupos)
const CANTOS = ['se', 'sd', 'ie', 'id'];
// Redesenhar os cards entre o apertar e o soltar trocaria o botão sob o ponteiro (o clique se perderia) e, no arrasto,
// o card de origem; enquanto isso o redesenho fica pendente e é feito assim que o clique é entregue ou o arrasto termina.
let apertado = false;
let arrastando = false;
let pendente = null; // 'cards' ou 'tela' (a tela inteira)
let timerSoltar = null;

const vista = criarVista({
  obterPalco: () => raiz?.querySelector('#palco'),
  localId: () => localId,
  obterBanner: () => raiz?.querySelector('#banner-critico'),
  obterMoldura: () => raiz?.querySelector('#tm-mapa'),
  obterRodape: () => raiz?.querySelector('#tm-rodape'),
});

/** Local da URL (/mon/painel/ID); se inválido, o local selecionado no app. */
function localDaUrl() {
  const id = Number(location.pathname.split('/')[3]);
  return store.local(id) ? id : store.localAtual();
}

/** Membros monitorados do grupo, na ordem do cadastro. */
const membrosDoGrupo = (g) => store.estado.pontos
  .filter((p) => p.grupo_id === g.id && p.monitorar).sort((a, b) => a.grupo_ordem - b.grupo_ordem);

/**
 * Cards da tela do usuário neste local (arrumação própria ou a padrão, já calculada pelo servidor): pontos e comandos
 * (1 célula) e grupos de gráficos (2 células; sem membro monitorado o card aparece esmaecido, para a posição reservada
 * continuar visível e movível), no formato de cards-layout.js ({ chave, posicao, tamanho }) mais o objeto de origem.
 */
function itensDoLocal() {
  const origens = {
    p: { campo: 'ponto', lista: store.estado.pontos, tamanho: 1 },
    g: { campo: 'grupo', lista: store.estado.grupos, tamanho: 2 },
    c: { campo: 'comando', lista: store.estado.comandos, tamanho: 1 },
  };
  return (store.estado.tela_cards?.[localId] || []).flatMap(({ chave, posicao }) => {
    const { campo, lista, tamanho } = origens[chave[0]];
    const item = (lista || []).find((x) => x.id === Number(chave.slice(1)));
    return item ? [{ chave, posicao, tamanho, [campo]: item }] : [];
  });
}

function render(el) {
  zerarGesto();
  raiz = el;
  localId = localDaUrl();
  const local = store.local(localId);
  if (!local) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um local em Configurações para usar o painel de monitoramento.</div>';
    return;
  }
  el.innerHTML = `
    <div class="tm ${organizando ? 'organizando' : ''}">
      <header class="tm-topo">
        <strong class="tm-titulo">${esc(local.nome)}</strong>
        <button class="btn ${organizando ? 'primario' : ''}" data-acao="organizar">${organizando ? 'Concluir' : 'Organizar cards'}</button>
        <button class="btn ${legenda ? 'ativo' : ''}" data-acao="legenda" title="Mostrar ou ocultar os nomes sobre o mapa (com a legenda oculta, o nome aparece ao passar o mouse)">Legenda</button>
        <span class="tc-direita">
          <span class="conexao" id="tm-conexao" title="Conexão em tempo real"></span>
          ${botaoSom()}
          ${botaoTelaCheia()}
          ${store.usuario.papel === 'visualizador' ? '<button class="btn fantasma" data-acao="sair">Logout</button>' : ''}
        </span>
      </header>
      ${organizando ? '<div class="tm-dica">Clique numa posição para escolher, trocar ou remover o card, ou arraste um card para outra posição (se estiver ocupada, os dois trocam de lugar). Grupos de gráficos ocupam 2 posições seguidas na mesma coluna.</div>' : ''}
      <div class="tm-corpo">
        <div class="tm-coluna" id="tm-esq"></div>
        <div class="tm-mapa" id="tm-mapa">
          ${local.imagem_mapa
            ? `<div class="mapa-palco ${legenda ? '' : 'sem-etiquetas'}" id="palco"><img src="${esc(local.imagem_mapa)}" alt="Mapa do local ${esc(local.nome)}">
                 <div class="tm-cameras">${CANTOS.map((c) => `<div class="tm-canto ${c}"></div>`).join('')}</div>
                 <div id="marcadores"></div></div>`
            : '<div class="mapa-vazio"><div style="font-size:40px">🗺️</div><div><strong>Nenhuma imagem para este local</strong><br>Carregue a imagem na tela Painel.</div></div>'}
        </div>
        <div class="tm-coluna" id="tm-dir"></div>
      </div>
      <div class="tm-base">
        <footer class="tm-rodape" id="tm-rodape" aria-live="polite"></footer>
        <!-- alarmes aparecem por cima dos detalhes do item selecionado, que continuam ali embaixo -->
        <div class="tm-avisos">
          <div class="banner-critico" id="banner-critico" role="alert" hidden></div>
          <div class="faixa-alarme" id="faixa-alarme" hidden></div>
        </div>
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
  el.querySelector('#tm-rodape').addEventListener('click', (ev) => { if (!organizando) vista.clicarRodape(ev); }); // organizando não aciona nada
  ligarArrasto();
  clearInterval(relogio);
  relogio = setInterval(atualizarTopo, 1000);
  clearInterval(timerMinis);
  timerMinis = setInterval(carregarHistoricos, ATUALIZAR_MINI_MS);
  atualizarTopo();
  atualizarAlarmes();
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
  const conectado = document.getElementById('conexao').classList.contains('on');
  const conexao = raiz.querySelector('#tm-conexao');
  conexao.classList.toggle('on', conectado);
  conexao.textContent = conectado ? '● On-line' : '● Off-line';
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

// ------------------------------------------------------------------ redesenho adiado
const ocupado = () => apertado || arrastando;
const adiar = (oque) => { if (pendente !== 'tela') pendente = oque; };

/** Esquece o clique/arrasto e o que ficou pendente (a tela vai ser montada de novo ou fechada). */
function zerarGesto() {
  clearTimeout(timerSoltar);
  apertado = false;
  arrastando = false;
  pendente = null;
}

/** Fim do clique ou do arrasto: faz o redesenho que ficou pendente. */
function liberar() {
  const oque = pendente;
  zerarGesto();
  if (oque === 'tela') render(raiz);
  else if (oque) desenharCards();
}

// No `window`: o ponteiro pode ser solto fora da coluna. O clique chega aqui depois de já tratado pela tela.
window.addEventListener('click', () => { if (apertado) liberar(); });
window.addEventListener('blur', () => { if (ocupado()) liberar(); });
// sem nenhum botão apertado o gesto acabou, mesmo que o aviso de soltar tenha se perdido
window.addEventListener('pointermove', (e) => { if (ocupado() && e.buttons === 0) liberar(); });
window.addEventListener('pointerup', (e) => {
  if (!apertado) return;
  // o `click` vem logo depois; o prazo cobre o soltar sem clique (no toque, o `click` pode chegar em outra tarefa)
  clearTimeout(timerSoltar);
  timerSoltar = setTimeout(liberar, e.pointerType === 'mouse' ? 0 : 400);
});
window.addEventListener('pointercancel', () => {
  // ao começar um arrasto o navegador cancela o ponteiro: quem libera é o `dragend`
  if (apertado && !arrastando) liberar();
});

// ------------------------------------------------------------------ cards
function desenharCards() {
  if (ocupado()) return adiar('cards');
  const esq = raiz?.querySelector('#tm-esq');
  const dir = raiz?.querySelector('#tm-dir');
  if (!esq || !dir) return;
  const itens = itensDoLocal();
  const html = (lado) => colunaDeCelulas(itens, lado).map((c) => {
    if (c.tipo === 'vazio') return card(null, c.posicao);
    const it = itens.find((i) => i.chave === c.chave);
    if (it.grupo) return cardGrupo(it.grupo, c.posicao);
    return it.comando ? cardComando(it.comando, c.posicao) : card(it.ponto, c.posicao);
  }).join('');
  for (const [coluna, lado] of [[esq, 'esq'], [dir, 'dir']]) {
    const novo = html(lado);
    if (coluna.htmlDesenhado !== novo) coluna.innerHTML = coluna.htmlDesenhado = novo; // coluna igual não é tocada
  }
  preencherMinis();
}

function card(p, slot) {
  const rotuloSlot = rotuloDoSlot(slot);
  if (!p) {
    return `<div class="tm-card vazio" data-slot="${slot}">${organizando ? `<span>${rotuloSlot}<br><small>livre</small></span>` : ''}</div>`;
  }
  const d = store.dispositivo(p.dispositivo_id);
  const st = statusPonto(p, d);
  const grafico = p.tipo_io === 'AI' && !organizando && store.pode('admin');
  return `<div class="tm-card st-${st} ${classeCor(p)} comp-${comportamento(p.categoria)}" data-slot="${slot}" data-chave="p${p.id}" ${grafico ? `data-grafico="${p.id}" style="cursor:pointer"` : ''}
      ${organizando ? 'draggable="true"' : ''} title="${esc(`${p.nome || ''} — ${ROTULO_STATUS[st]}`)}">
    <div class="tm-card-topo"><span class="tm-card-ic">${icone(p.categoria)}</span>
      <span class="tm-card-nome">${esc(p.nome || `${p.tipo_io}${p.numero}`)}</span></div>
    <div class="tm-card-status">${esc(textoStatus(p, d))}</div>
    <div class="tm-card-sub">${esc(d?.nome || '')} · ${p.tipo_io}${p.numero}</div>
    <div class="tm-card-hora">${organizando ? esc(rotuloSlot) : (p.atualizado_em ? `atualizado ${relativo(p.atualizado_em)}` : '')}</div>
  </div>`;
}

/** Card de comando de rede: botão "Acionar" (pulso) ou "Ligar"/"Desligar"; desabilitado sem o CLP em coleta e online. */
function cardComando(c, slot) {
  const d = store.dispositivo(c.dispositivo_id);
  const disponivel = !!(d?.online && d.monitorando);
  const botao = (valor, texto) => `<button type="button" class="btn ${valor ? 'primario' : ''}" data-cmd-rede="${c.id}" data-valor="${valor}" ${disponivel ? '' : 'disabled'}>${texto}</button>`;
  const sub = [organizando ? rotuloDoSlot(slot) : '', disponivel ? '' : 'Sem comunicação', d?.nome || ''].filter(Boolean).join(' · ');
  return `<div class="tm-card comando ${disponivel ? '' : 'st-of'}" data-slot="${slot}" data-chave="c${c.id}" ${organizando ? 'draggable="true"' : ''}
      title="${esc(`${c.nome} — ${d?.nome || ''} · ${c.endereco}`)}">
    <div class="tm-card-topo"><span class="tm-card-ic">${ICONE_COMANDO}</span><span class="tm-card-nome">${esc(c.nome)}</span></div>
    <div class="tm-card-sub">${esc(sub)}</div>
    <div class="tm-card-botoes">${c.pulso_ms ? botao(1, 'Acionar') : botao(1, 'Ligar') + botao(0, 'Desligar')}</div>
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
    return `<div class="tm-card grupo fantasma" data-slot="${slot}" data-chave="g${g.id}" ${organizando ? 'draggable="true"' : ''}>
      <div class="tm-card-topo"><span class="tm-card-ic">${icone('nivel')}</span><span class="tm-card-nome">${esc(g.nome)}</span></div>
      <div class="tm-mini-vazio">Sem pontos monitorados${organizando ? ` · ${esc(rotuloDoSlot(slot))}` : ''}</div></div>`;
  }
  const st = estadoDoGrupo(membros);
  const clicavel = !organizando && store.pode('admin');
  const comEscala = membros.every(temEscala); // todos com faixa mín./máx.: níveis em tubos verticais em vez do histórico
  const tubos = membros.map((p) => {
    const d = store.dispositivo(p.dispositivo_id);
    const n = tuboDe(p, d);
    const rotuloBaixo = n.baixo === null ? '' : `<span class="tm-tubo-lim" style="bottom:${n.baixo}%">mín. ${esc(n.rotuloBaixo)}</span>`;
    return `<div class="tm-tubo n-${n.nivel} ${classeCor(p)}" ${clicavel ? `data-grafico="${p.id}" style="cursor:pointer" title="Clique para ver o histórico completo"` : ''}>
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
    return `<div class="tm-grupo-bloco st-${s} ${classeCor(p)}" ${clicavel ? `data-grafico="${p.id}" style="cursor:pointer" title="Clique para ver o histórico completo"` : ''}>
      <div class="tm-grupo-linha"><span class="tm-grupo-nome">${esc(p.nome || `AI${p.numero}`)}</span>
        <strong class="tm-grupo-valor">${esc(textoStatus(p, d))}</strong></div>
      <div class="tm-mini" data-mini="${p.id}"></div></div>`;
  }).join('');
  return `<div class="tm-card grupo st-${st} ${classeCor(...membros)}" data-slot="${slot}" data-chave="g${g.id}" ${organizando ? 'draggable="true"' : ''}
      title="${esc(`${g.nome} — ${ROTULO_STATUS[st]}`)}">
    <div class="tm-card-topo"><span class="tm-card-ic">${icone(g.tipo === 'temperatura' ? 'temperatura' : g.tipo === 'caixa_dagua' ? 'nivel' : 'generico')}</span>
      <span class="tm-card-nome">${esc(g.nome)}</span>
      <span class="tm-card-sub">${esc(organizando ? rotuloDoSlot(slot) : (comEscala ? unidadeDoGrupo(membros) : (ROTULO_TIPO_GRUPO[g.tipo] !== g.nome && ROTULO_TIPO_GRUPO[g.tipo]) || ''))}</span></div>
    ${comEscala ? `<div class="tm-grupo-tubos">${tubos}</div>` : `<div class="tm-grupo-blocos">${blocos}</div>`}
  </div>`;
}

/** Mini-gráfico de cada membro a partir do cache; sem dado ainda, mostra "Sem dados". */
function preencherMinis() {
  if (ocupado()) return adiar('cards');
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

/** Envia a operação na arrumação ({ acao, chave, posicao }) e redesenha com o que o servidor gravou. */
async function enviarLayout(local, operacao) {
  try {
    const r = await api(`/layout/${local}`, { metodo: 'PUT', corpo: operacao });
    store.estado.tela_cards[local] = r.cards;
  } catch (err) { toast(err.message, 'erro'); }
  if (!raiz?.isConnected) return;
  desenharCards();
  carregarHistoricos();
}

function ligarArrasto() {
  for (const col of raiz.querySelectorAll('.tm-coluna')) {
    col.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      clearTimeout(timerSoltar);
      apertado = true;
      arrastando = false;
    });
    col.addEventListener('dragstart', (e) => {
      const c = e.target.closest('[data-chave]');
      if (!organizando || !c) return;
      e.dataTransfer.setData('text/plain', c.dataset.chave);
      e.dataTransfer.effectAllowed = 'move';
      c.classList.add('arrastando');
      arrastando = true;
    });
    col.addEventListener('dragend', () => {
      // limpa as marcas aqui: coluna sem mudança não é redesenhada
      raiz.querySelectorAll('.tm-card.alvo, .tm-card.arrastando').forEach((x) => x.classList.remove('alvo', 'arrastando'));
      liberar();
    });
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
      const posicao = Number(alvo.dataset.slot);
      // soltar no próprio lugar não é mudança (não cria uma arrumação própria)
      if (chave && alvo.dataset.chave !== chave) enviarLayout(localId, { acao: 'mover', chave, posicao });
    });
  }
}

async function aoClicar(e) {
  const gr = e.target.closest('[data-grafico]');
  if (gr && !organizando) return abrirGrafico(store.estado.pontos.find((x) => x.id === Number(gr.dataset.grafico)));
  // comando só é acionado fora do modo de edição (lá, o clique abre a lista); a confirmação é a mesma das outras telas
  // só os cards: os botões do rodapé e do mapa já são tratados pela vista (sem o escopo, abririam duas confirmações)
  const comando = e.target.closest('.tm-coluna [data-cmd-rede]');
  if (comando && !organizando) return acionarComando(Number(comando.dataset.cmdRede), comando.dataset.valor === '1');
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
  if (acao === 'organizar') { organizando = !organizando; return render(raiz); }
  if (acao === 'tela-cheia') return alternarTelaCheia();
  if (acao === 'som') return alternarSom();
  // modo organizar: clique em qualquer posição (cheia ou livre) abre a lista de escolha
  const slot = organizando && e.target.closest('.tm-coluna [data-slot]');
  if (slot) {
    const local = localId; // a escolha vale para o local da lista, mesmo que a tela mude com ela aberta
    abrirEscolha({ localId: local, posicao: Number(slot.dataset.slot), atual: slot.dataset.chave || null, aoEscolher: (op) => enviarLayout(local, op) });
  }
}

export default {
  titulo: 'Painel de monitoramento',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') return ocupado() ? adiar('tela') : render(raiz);
    if (motivo === 'posicao') return vista.desenhar();
    desenharCards();
    if (motivo === 'layout') carregarHistoricos();
    if (motivo === 'pontos') vista.desenhar();
    atualizarTopo();
    atualizarCameras();
  },
  sair() {
    zerarGesto();
    clearInterval(relogio);
    clearInterval(timerMinis);
    historicos.clear();
    observador?.disconnect();
    vista.limpar();
    fecharCameras();
    organizando = false;
  },
};
