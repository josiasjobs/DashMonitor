// Utilitários compartilhados pelas telas.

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
export function abrirModal(html, { estreito = false } = {}) {
  const m = document.getElementById('modal');
  const caixa = document.getElementById('modal-caixa');
  caixa.className = `modal-caixa${estreito ? ' estreito' : ''}`;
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
  presenca: P('<circle cx="12" cy="6" r="2.5"/><path d="M12 9v6M8 21l4-6 4 6M7 12h10"/>'),
  sirene: P('<path d="M6 18v-6a6 6 0 0 1 12 0v6M4 18h16v3H4zM12 2v2M3.5 6.5l1.5 1M20.5 6.5 19 7.5"/>'),
  motor: P('<circle cx="12" cy="12" r="3"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M4.9 4.9l2.8 2.8M16.3 16.3l2.8 2.8M4.9 19.1l2.8-2.8M16.3 7.7l2.8-2.8"/>'),
  nivel: P('<path d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z"/><path d="M8 15h8"/>'),
  porta: P('<path d="M6 21V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v17M3 21h18"/><circle cx="14.5" cy="12" r=".8"/>'),
  bomba: P('<circle cx="12" cy="12" r="8"/><path d="M12 4v8l5 3"/>'),
  iluminacao: P('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2V16h5v-.1c0-.8.4-1.5 1-2A6 6 0 0 0 12 3z"/>'),
  alarme: P('<path d="M12 3 2 20h20L12 3zM12 10v4M12 17h.01"/>'),
  temperatura: P('<path d="M14 14.8V5a2 2 0 0 0-4 0v9.8a4 4 0 1 0 4 0z"/>'),
  generico: P('<circle cx="12" cy="12" r="4"/>'),
};
export const NOMES_CATEGORIA = {
  presenca: 'Sensor de presença', sirene: 'Sirene', motor: 'Motor', nivel: 'Sensor de nível', porta: 'Porta / portão',
  bomba: 'Bomba', iluminacao: 'Iluminação', alarme: 'Alarme / falha', temperatura: 'Temperatura (termostato)', generico: 'Genérico',
};
export const icone = (cat) => ICONES[cat] || ICONES.generico;

/** Classe de status de um ponto: on | off | al | nd | of (offline) */
export function statusPonto(p, disp) {
  if (disp && (!disp.ativo || !disp.online)) return 'of';
  if (p.valor === null || p.valor === undefined) return 'nd';
  if (p.em_alarme) return 'al';
  return p.valor ? 'on' : 'off';
}
export function textoStatus(p, disp) {
  const s = statusPonto(p, disp);
  if (s === 'of') return 'Sem comunicação';
  if (s === 'nd') return 'Aguardando leitura';
  return p.valor ? p.texto_ligado : p.texto_desligado;
}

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
