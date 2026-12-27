// Núcleo da aplicação: sessão, estado global, tempo real (WebSocket) e rotas.
import { api, esc, bip, armazenado, armazenar, definirCategorias } from './util.js';
import painel from './painel.js';
import mapa from './mapa.js';
import eventos from './eventos.js';
import configuracoes from './config.js';
import telaMapa from './tela-mapa.js';
import cameras from './cameras.js';
import telaCameras from './tela-cameras.js';
import { combinarMotivos } from './motivos.js';
import mon from './mon.js';

const ROTAS = { geral: painel, painel: mapa, eventos, cameras, config: configuracoes, mon, 'mon/painel': telaMapa, 'mon/cameras': telaCameras };

export const store = {
  usuario: null,
  estado: { locais: [], edificios: [], dispositivos: [], pontos: [], categorias: [], cameras: [], camera_gatilhos: [], alarmes_pendentes: 0 },
  localId: armazenado('localId', null),
  som: armazenado('som', true),

  dispositivo(id) { return this.estado.dispositivos.find((d) => d.id === id); },
  edificio(id) { return this.estado.edificios.find((e) => e.id === id); },
  local(id) { return this.estado.locais.find((s) => s.id === id); },
  edificiosDo(localId) { return this.estado.edificios.filter((e) => e.local_id === localId); },
  dispositivosDo(edificioId) { return this.estado.dispositivos.filter((d) => d.edificio_id === edificioId); },
  pontosDo(dispId, soMonitorados = true) {
    return this.estado.pontos.filter((p) => p.dispositivo_id === dispId && (!soMonitorados || p.monitorar));
  },
  comandosDo(dispId) { return (this.estado.comandos || []).filter((c) => c.dispositivo_id === dispId); },
  localDoDispositivo(d) { return this.edificio(d.edificio_id)?.local_id; },
  /** Endereço de uma tela de monitoramento; o número do local só entra quando há mais de um. */
  rotaMon(tela, localId = this.localAtual()) {
    return `/mon/${tela}${this.estado.locais.length > 1 && localId ? `/${localId}` : ''}`;
  },
  pode(papel) {
    const n = { visualizador: 0, admin: 1 };
    return this.usuario && n[this.usuario.papel] >= n[papel];
  },
  /** Local atual (selecionado) — garante um valor válido. */
  localAtual() {
    const s = this.estado.locais;
    if (!s.find((x) => x.id === this.localId)) this.localId = s[0]?.id ?? null;
    return this.localId;
  },
  /** Aplica posições de card vindas da API/WebSocket: [{ tipo: 'ponto' | 'grupo', id, card_posicao }] (tipo ausente = ponto). */
  aplicarCards(lista) {
    for (const m of lista) {
      const alvo = (m.tipo === 'grupo' ? this.estado.grupos || [] : this.estado.pontos).find((x) => x.id === m.id);
      if (alvo) alvo.card_posicao = m.card_posicao;
    }
  },
  definirLocal(id) { this.localId = id ? Number(id) : null; armazenar('localId', this.localId); },
};

let rotaAtual = null;
let ws = null;

// ------------------------------------------------------------------ sessão
async function iniciar() {
  try {
    store.usuario = await api('/me');
    await entrarNoApp();
  } catch {
    const { pendente } = await api('/instalacao').catch(() => ({}));
    if (pendente) document.getElementById('instalacao').hidden = false;
    else mostrarLogin();
  }
}

document.getElementById('form-instalacao').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  const erro = document.getElementById('instalacao-erro');
  if (f.get('senha') !== f.get('senha2')) { erro.textContent = 'As senhas não conferem'; return; }
  try {
    store.usuario = await api('/instalacao', { metodo: 'POST', corpo: { local: f.get('local'), login: f.get('login'), senha: f.get('senha') } });
    e.target.reset();
    document.getElementById('instalacao').hidden = true;
    await entrarNoApp();
  } catch (err) { erro.textContent = err.message; }
});

function mostrarLogin() {
  mostrarMenuMonitoramento(false);
  document.getElementById('app').hidden = true;
  document.getElementById('login').hidden = false;
  if (ws) { ws.onclose = null; ws.close(); ws = null; }
}

document.getElementById('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = new FormData(e.target);
  try {
    store.usuario = await api('/login', { metodo: 'POST', corpo: { login: f.get('login'), senha: f.get('senha') } });
    document.getElementById('login-erro').textContent = '';
    e.target.reset();
    // Monitor com as duas telas começa sempre pelos atalhos
    if (store.usuario.papel === 'visualizador' && telasDoMonitor().length > 1) history.replaceState(null, '', '/mon');
    await entrarNoApp();
  } catch (err) {
    document.getElementById('login-erro').textContent = err.message;
  }
});

document.getElementById('btn-sair').addEventListener('click', async () => {
  await api('/logout', { metodo: 'POST' }).catch(() => {});
  store.usuario = null;
  mostrarLogin();
});

// Recolher o menu lateral (só ícones); no celular o menu é a barra inferior e o botão não aparece
const btnMenu = document.getElementById('btn-menu');
const btnMarca = document.getElementById('btn-marca'); // o ícone também alterna; recolhido, é o único jeito (a seta some)
function recolherMenu(recolhido) {
  document.getElementById('app').classList.toggle('recolhido', recolhido);
  for (const b of [btnMenu, btnMarca]) {
    b.setAttribute('aria-expanded', String(!recolhido));
    b.title = recolhido ? 'Expandir menu' : 'Recolher menu';
    b.setAttribute('aria-label', b.title);
  }
  // recolhido, o nome de cada item aparece ao passar o mouse
  for (const link of document.querySelectorAll('.lateral nav a')) link.title = recolhido ? link.querySelector('.rotulo').textContent : '';
}
function alternarMenu() {
  const recolhido = !document.getElementById('app').classList.contains('recolhido');
  armazenar('menuRecolhido', recolhido);
  recolherMenu(recolhido);
}
btnMenu.addEventListener('click', alternarMenu);
btnMarca.addEventListener('click', alternarMenu);
recolherMenu(armazenado('menuRecolhido', false));

const btnSom = document.getElementById('btn-som');
const textoSom = () => (store.som
  ? { texto: '🔔', dica: 'Alerta sonoro ligado' } : { texto: '🔕', dica: 'Alerta sonoro desligado' });
/** Atualiza o botão do topo e o das telas de monitoramento que tiverem um. */
function atualizarBotaoSom() {
  const { texto, dica } = textoSom();
  for (const b of [btnSom, ...document.querySelectorAll('[data-acao="som"]')]) { b.textContent = texto; b.title = dica; }
}
export const botaoSom = () => `<button class="btn icone" data-acao="som" title="${textoSom().dica}">${textoSom().texto}</button>`;
export function alternarSom() {
  store.som = !store.som;
  armazenar('som', store.som);
  atualizarBotaoSom();
  if (store.som) bip();
}
btnSom.addEventListener('click', alternarSom);

// Menu "Monitoramento": abre as telas dedicadas (sem menus) do local selecionado em uma nova janela/aba; a sessão é compartilhada
const btnMonitoramento = document.getElementById('btn-monitoramento');
const menuMonitoramento = document.getElementById('menu-monitoramento');
function mostrarMenuMonitoramento(aberto) {
  menuMonitoramento.hidden = !aberto;
  btnMonitoramento.setAttribute('aria-expanded', String(aberto));
}
btnMonitoramento.addEventListener('click', () => mostrarMenuMonitoramento(menuMonitoramento.hidden));
document.addEventListener('click', (e) => { if (!e.target.closest('.menu-suspenso')) mostrarMenuMonitoramento(false); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape' || menuMonitoramento.hidden) return;
  mostrarMenuMonitoramento(false);
  btnMonitoramento.focus();
});
for (const tela of ['cameras', 'painel']) {
  document.getElementById(`btn-tela-${tela}`).addEventListener('click', () => {
    mostrarMenuMonitoramento(false);
    window.open(store.rotaMon(tela), '_blank');
  });
}

window.addEventListener('sessao-expirada', () => { if (store.usuario) { store.usuario = null; mostrarLogin(); } });

async function entrarNoApp() {
  document.getElementById('login').hidden = true;
  document.getElementById('app').hidden = false;
  document.getElementById('usuario-nome').textContent = store.usuario.nome;
  document.querySelectorAll('[data-papel]').forEach((el) => { el.hidden = !store.pode(el.dataset.papel); });
  atualizarBotaoSom();
  await recarregarEstado();
  conectarTempoReal();
  navegar();
}

export async function recarregarEstado() {
  store.estado = await api('/estado');
  definirCategorias(store.estado.categorias);
  store.localAtual();
  atualizarAlarmes();
}

// ------------------------------------------------------------------ tempo real
function conectarTempoReal() {
  if (ws) return;
  const indicador = document.getElementById('conexao');
  ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
  const mostrarConexao = (conectado) => {
    indicador.classList.toggle('on', conectado);
    document.getElementById('conexao-texto').textContent = conectado ? ' On-line' : ' Off-line';
  };
  ws.onopen = () => { mostrarConexao(true); recarregarEstado().then(() => rotaAtual?.atualizar?.('tudo')); };
  ws.onclose = () => {
    mostrarConexao(false);
    ws = null;
    if (store.usuario) setTimeout(conectarTempoReal, 3000);
  };
  ws.onmessage = (ev) => {
    const { tipo, dados } = JSON.parse(ev.data);
    tratarMensagem(tipo, dados);
  };
}

let recarga = null;
let motivoPendente = null;
function recarregarDepois(motivo) {
  clearTimeout(recarga);
  motivoPendente = combinarMotivos(motivoPendente, motivo);
  recarga = setTimeout(async () => {
    const atual = motivoPendente;
    motivoPendente = null;
    await recarregarEstado();
    rotaAtual?.atualizar?.(atual);
  }, 300);
}

function tratarMensagem(tipo, dados) {
  if (tipo === 'pontos') {
    let novosAlarmes = 0;
    for (const m of dados) {
      const p = store.estado.pontos.find((x) => x.id === m.id);
      if (!p) continue;
      if (m.em_alarme && !p.em_alarme) {
        novosAlarmes++;
      }
      Object.assign(p, { valor: m.valor, em_alarme: m.em_alarme, fora_horario: !!m.fora_horario, atualizado_em: new Date().toISOString() });
      if ('valor_num' in m) Object.assign(p, { valor_num: m.valor_num, valor_bruto: m.valor_bruto }); // ponto analógico (AI)
    }
    if (novosAlarmes && store.som) bip();
    atualizarAlarmes();
    rotaAtual?.atualizar?.('pontos');
  } else if (tipo === 'dispositivo') {
    const d = store.dispositivo(dados.id);
    if (d) {
      Object.assign(d, dados, dados.online ? { ultimo_contato: new Date().toISOString() } : {});
    }
    rotaAtual?.atualizar?.('pontos');
  } else if (tipo === 'posicao') {
    const lista = dados.tipo === 'dispositivo' ? store.estado.dispositivos : store.estado.pontos;
    const item = lista.find((x) => x.id === dados.id);
    if (item) Object.assign(item, { mapa_x: dados.mapa_x, mapa_y: dados.mapa_y });
    rotaAtual?.atualizar?.('posicao');
  } else if (tipo === 'cards') {
    store.aplicarCards(dados);
    rotaAtual?.atualizar?.('cards');
  } else if (tipo === 'eventos') {
    recarregarDepois('eventos');
  } else if (tipo === 'config') {
    recarregarDepois('config');
  }
}

/** Faixa de alarmes no topo (só no Painel de monitoramento) + contador do menu. */
export function atualizarAlarmes() {
  const ativos = store.estado.pontos.filter((p) => p.monitorar && p.em_alarme && store.dispositivo(p.dispositivo_id)?.online);
  const pend = store.estado.alarmes_pendentes;
  const cont = document.getElementById('nav-alarmes');
  cont.hidden = !pend;
  cont.textContent = pend;
  const faixa = document.getElementById('faixa-alarme');
  faixa.hidden = !ativos.length;
  if (ativos.length) {
    const nomes = ativos.slice(0, 3).map((p) => `${store.dispositivo(p.dispositivo_id)?.nome} · ${p.nome || p.tipo_io + p.numero}`);
    faixa.innerHTML = `<strong>⚠ ${ativos.length} alarme(s) ativo(s)</strong><span>${esc(nomes.join(' | '))}${ativos.length > 3 ? ' …' : ''}</span>
      ${location.pathname.startsWith('/mon/painel') ? ''
        : `<a class="btn pequeno" href="${store.rotaMon('painel', store.localDoDispositivo(store.dispositivo(ativos[0].dispositivo_id)))}">Ver no painel</a>`}`;
  }
}

// ------------------------------------------------------------------ rotas
const TELAS_DEDICADAS = ['mon', 'mon/painel', 'mon/cameras']; // monitoramento: sem menus (TV); as únicas do perfil Monitor
/** Telas de monitoramento do perfil Monitor (sessão antiga, sem a lista: as duas). */
// no cadastro a tela se chama 'mapa'; o endereço dela é /mon/painel
const telasDoMonitor = () => (store.usuario.telas ?? ['mapa', 'cameras']).map((t) => (t === 'mapa' ? 'painel' : t));
const TITULOS_ABA = { 'mon/painel': 'PAINEL', 'mon/cameras': 'CÂMERAS' }; // nas demais telas: DASHMONITOR
function navegar() {
  if (!store.usuario) return;
  const partes = location.pathname.replace(/^\//, '').split('/');
  // a tela de posicionamento no mapa passou de /mapa para /painel
  if (partes[0] === 'mapa') {
    partes[0] = 'painel';
    history.replaceState(null, '', '/painel');
  }
  // endereço antigo do painel de monitoramento (favoritos e TVs já configuradas)
  if (partes[0] === 'mon' && partes[1] === 'mapa') {
    partes[1] = 'painel';
    history.replaceState(null, '', `/${partes.join('/')}`);
  }
  let nome = (partes[0] === 'mon' && partes[1] ? `mon/${partes[1]}` : partes[0]) || 'geral';
  // Monitor: só as telas marcadas no cadastro (e os atalhos em /mon, se forem duas); o resto volta para a inicial
  if (store.usuario.papel === 'visualizador') {
    const telas = telasDoMonitor();
    const permitidas = [...telas.map((t) => `mon/${t}`), ...(telas.length > 1 ? ['mon'] : [])];
    if (!permitidas.includes(nome)) return ir(telas.length > 1 ? '/mon' : store.rotaMon(telas[0]), { substituir: true });
  }
  if (!ROTAS[nome] || (nome === 'config' && !store.pode('admin')) || (nome === 'cameras' && !store.pode('admin'))) nome = 'geral';
  rotaAtual?.sair?.();
  rotaAtual = ROTAS[nome];
  document.title = TITULOS_ABA[nome] || 'DASHMONITOR';
  document.body.classList.toggle('modo-tela', TELAS_DEDICADAS.includes(nome)); // esconde menu lateral e cabeçalho
  document.body.classList.toggle('sem-avisos', nome === 'mon/cameras' || nome === 'mon');
  document.querySelectorAll('.lateral nav a').forEach((a) => a.classList.toggle('ativo', a.dataset.rota === nome));
  document.getElementById('titulo').textContent = rotaAtual.titulo;
  const el = document.getElementById('conteudo');
  el.innerHTML = '';
  rotaAtual.render(el);
  atualizarAlarmes(); // o link da faixa depende da tela
}
/** Troca de tela sem recarregar a página. */
export function ir(caminho, { substituir = false } = {}) {
  if (caminho === location.pathname) return;
  history[substituir ? 'replaceState' : 'pushState'](null, '', caminho);
  navegar();
}
window.addEventListener('popstate', navegar); // voltar/avançar do navegador
// cliques em links internos trocam de tela no próprio app (downloads, API e nova aba seguem o navegador)
document.addEventListener('click', (e) => {
  const link = e.target.closest('a[href^="/"]');
  if (!link || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
  if (link.target || link.hasAttribute('download') || link.getAttribute('href').startsWith('/api')) return;
  e.preventDefault();
  ir(link.getAttribute('href'));
});

/** Seletor de local reutilizado pelas telas; fica escondido enquanto só houver um local. */
export function seletorLocal(onChange, { todos = false } = {}) {
  const sel = document.createElement('select');
  sel.innerHTML = (todos ? '<option value="">Todos os locais</option>' : '') +
    store.estado.locais.map((s) => `<option value="${s.id}">${esc(s.nome)}${s.ativo ? '' : ' (desativado)'}</option>`).join('');
  sel.value = store.localAtual() ?? '';
  sel.hidden = store.estado.locais.length < 2;
  sel.addEventListener('change', () => { store.definirLocal(sel.value); onChange(); });
  return sel;
}

// Atualiza textos relativos ("há 5s") periodicamente
setInterval(() => rotaAtual?.atualizar?.('relogio'), 15000);

iniciar();
