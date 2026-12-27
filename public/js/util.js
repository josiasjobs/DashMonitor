// Utilitários compartilhados pelas telas.
import { BIBLIOTECA } from './icones.js';

/** Escapa texto para uso seguro em HTML. */
export function esc(v) {
  return String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export async function api(url, { metodo = 'GET', corpo, formData } = {}) {
  const opcoes = { method: metodo, headers: {} };
  if (formData) opcoes.body = formData;
  else if (corpo !== undefined) {
    opcoes.headers['Content-Type'] = 'application/json';
    opcoes.body = JSON.stringify(corpo);
  }
  const res = await fetch(`/api${url}`, opcoes);
  const dados = await res.json().catch(() => ({}));
  if (res.status === 401 && url !== '/login') {
    window.dispatchEvent(new Event('sessao-expirada'));
  }
  if (!res.ok) throw new Error(dados.erro || `Erro ${res.status}`);
  return dados;
}

export function toast(msg, tipo = 'info', ms = 4000) {
  const el = document.createElement('div');
  el.className = `toast ${tipo}`;
  el.textContent = msg;
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), ms);
}

export function dataHora(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function relativo(iso) {
  if (!iso) return 'nunca';
  const s = Math.round((Date.now() - new Date(iso)) / 1000);
  if (s < 5) return 'agora';
  if (s < 60) return `há ${s}s`;
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  return dataHora(iso);
}

// ------------------------------------------------------------------ modal
export function abrirModal(html, { estreito = false, largo = false } = {}) {
  const m = document.getElementById('modal');
  const caixa = document.getElementById('modal-caixa');
  caixa.className = `modal-caixa${estreito ? ' estreito' : ''}${largo ? ' largo' : ''}`;
  caixa.innerHTML = html;
  m.hidden = false;
  caixa.querySelectorAll('[data-fechar]').forEach((b) => b.addEventListener('click', fecharModal));
  return caixa;
}
export function fecharModal() {
  document.getElementById('modal').hidden = true;
  document.getElementById('modal-caixa').innerHTML = '';
}
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') fecharModal(); });
document.getElementById('modal').addEventListener('mousedown', (e) => { if (e.target.id === 'modal') fecharModal(); });

export function confirmar(msg, { botao = 'Confirmar', perigo = false } = {}) {
  return new Promise((resolve) => {
    const c = abrirModal(`
      <div class="modal-cab"><h2>Confirmação</h2></div>
      <div class="modal-corpo"><p style="margin:0">${esc(msg)}</p></div>
      <div class="modal-rod"><button class="btn" data-r="0">Cancelar</button>
      <button class="btn ${perigo ? 'perigo' : 'primario'}" data-r="1">${esc(botao)}</button></div>`, { estreito: true });
    c.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { fecharModal(); resolve(b.dataset.r === '1'); }));
  });
}

// ------------------------------------------------------------------ categorias de pontos
const P = (d) => `<svg viewBox="0 0 24 24">${d}</svg>`;
export const ICONES = {
  dispositivo: P('<rect x="5" y="5" width="14" height="14" rx="2"/><path d="M9 9h6v6H9zM9 2v3M15 2v3M9 19v3M15 19v3M2 9h3M2 15h3M19 9h3M19 15h3"/>'),
};

// Categorias dos sensores: vêm do servidor (tabela categorias, editável em Configurações). Os objetos abaixo são
// preenchidos por definirCategorias() sempre que o estado é carregado; a ordem de inserção é a ordem de exibição.
export const NOMES_CATEGORIA = {};   // chave -> nome
export const CATEGORIAS = {};        // chave -> { chave, nome, icone, comportamento, texto_ligado, texto_desligado }
export function definirCategorias(lista = []) {
  for (const k of Object.keys(NOMES_CATEGORIA)) delete NOMES_CATEGORIA[k];
  for (const k of Object.keys(CATEGORIAS)) delete CATEGORIAS[k];
  for (const c of lista) { NOMES_CATEGORIA[c.chave] = c.nome; CATEGORIAS[c.chave] = c; }
}
/** SVG do ícone da categoria (cai no círculo genérico se a categoria ou o ícone não existirem). */
export const icone = (chave) => BIBLIOTECA[CATEGORIAS[chave]?.icone] || BIBLIOTECA.generico;
/** Comportamento do marcador no mapa quando ligado: nenhum | girar | tremer | acender | pulsar. */
export const comportamento = (chave) => CATEGORIAS[chave]?.comportamento || 'nenhum';

// statusPonto, textoStatus e formatarValor ficam em status-ponto.js (sem DOM, para os testes) e são reexportados aqui
export { statusPonto, textoStatus, formatarValor } from './status-ponto.js';

/** Som curto de alerta usando Web Audio (sem arquivos). */
let ctxAudio;
export function bip() {
  try {
    ctxAudio = ctxAudio || new AudioContext();
    const o = ctxAudio.createOscillator();
    const g = ctxAudio.createGain();
    o.type = 'square';
    o.frequency.value = 880;
    g.gain.setValueAtTime(0.08, ctxAudio.currentTime);
    o.connect(g).connect(ctxAudio.destination);
    o.start();
    o.frequency.setValueAtTime(660, ctxAudio.currentTime + 0.18);
    o.stop(ctxAudio.currentTime + 0.4);
  } catch { /* navegador sem áudio */ }
}

export function armazenado(chave, padrao) {
  try { const v = localStorage.getItem(chave); return v === null ? padrao : JSON.parse(v); } catch { return padrao; }
}
export function armazenar(chave, valor) {
  try { localStorage.setItem(chave, JSON.stringify(valor)); } catch { /* ignora */ }
}

// ------------------------------------------------------------------ tela cheia (telas de monitoramento)
const textoTelaCheia = () => (document.fullscreenElement
  ? { texto: '⛶ Voltar', dica: 'Sair da tela cheia (Esc)' } : { texto: '⛶ Tela cheia', dica: 'Tela cheia' });

export function botaoTelaCheia() {
  const { texto, dica } = textoTelaCheia();
  return `<button class="btn" data-acao="tela-cheia" title="${dica}">${texto}</button>`;
}

export function alternarTelaCheia() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => toast('O navegador não permitiu a tela cheia (use F11)', 'erro'));
}

// o botão acompanha também a saída pelo Esc
document.addEventListener('fullscreenchange', () => {
  const { texto, dica } = textoTelaCheia();
  document.querySelectorAll('[data-acao="tela-cheia"]').forEach((b) => { b.textContent = texto; b.title = dica; });
});
