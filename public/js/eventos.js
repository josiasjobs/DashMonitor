// Tela "Eventos": histórico gravado no PostgreSQL, reconhecimento de alarmes e exportação CSV.
import { store } from './app.js';
import { api, esc, toast, dataHora, confirmar } from './util.js';

let raiz;
let lista = [];
const filtros = { local_id: '', tipo: '', pendentes: false, desde: '', ate: '', limite: 300 };

const TIPOS = { alarme: 'Alarme', normalizado: 'Normalizado', mudanca: 'Mudança', comando: 'Comando', online: 'Online', offline: 'Offline' };

function render(el) {
  raiz = el;
  el.innerHTML = `
    <div class="barra sub-topo">
      <select id="f-local" ${store.estado.locais.length < 2 ? 'hidden' : ''}><option value="">Todos os locais</option>${store.estado.locais.map((s) => `<option value="${s.id}">${esc(s.nome)}</option>`).join('')}</select>
      <select id="f-tipo"><option value="">Todos os tipos</option>${Object.entries(TIPOS).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
      <input type="datetime-local" id="f-desde" title="Desde">
      <input type="datetime-local" id="f-ate" title="Até">
      <label style="display:flex;flex-direction:row;align-items:center;gap:6px;font-size:13px"><input type="checkbox" id="f-pend"> Só alarmes pendentes</label>
      <span class="barra-acoes">
        <button class="btn" data-acao="csv">Exportar CSV</button>
        ${store.pode('operador') ? '<button class="btn primario" data-acao="todos">Reconhecer todos</button>' : ''}
      </span>
    </div>
    <div class="cartao tabela-wrap" id="tabela"></div>`;
  const $ = (s) => el.querySelector(s);
  $('#f-local').value = filtros.local_id;
  $('#f-tipo').value = filtros.tipo;
  $('#f-pend').checked = filtros.pendentes;
  $('#f-desde').value = filtros.desde;
  $('#f-ate').value = filtros.ate;
  for (const [id, campo] of [['#f-local', 'local_id'], ['#f-tipo', 'tipo'], ['#f-desde', 'desde'], ['#f-ate', 'ate']]) {
    $(id).addEventListener('change', (e) => { filtros[campo] = e.target.value; carregar(); });
  }
  $('#f-pend').addEventListener('change', (e) => { filtros.pendentes = e.target.checked; carregar(); });
  el.onclick = aoClicar;
  carregar();
}

async function carregar() {
  const q = new URLSearchParams();
  if (filtros.local_id) q.set('local_id', filtros.local_id);
  if (filtros.tipo) q.set('tipo', filtros.tipo);
  if (filtros.pendentes) q.set('pendentes', 'true');
  if (filtros.desde) q.set('desde', new Date(filtros.desde).toISOString());
  if (filtros.ate) q.set('ate', new Date(filtros.ate).toISOString());
  q.set('limite', filtros.limite);
  try {
    lista = await api(`/eventos?${q}`);
  } catch (err) { toast(err.message, 'erro'); lista = []; }
  desenhar();
}

function desenhar() {
  const el = raiz?.querySelector('#tabela');
  if (!el) return;
  if (!lista.length) { el.innerHTML = '<div class="vazio">Nenhum evento encontrado.</div>'; return; }
  const podeReconhecer = store.pode('operador');
  el.innerHTML = `<table>
    <thead><tr><th>Data/hora</th><th>Tipo</th><th>Local / edifício</th><th>Mensagem</th><th>Reconhecimento</th></tr></thead>
    <tbody>${lista.map((e) => {
      const pendente = e.tipo === 'alarme' && !e.reconhecido;
      return `<tr class="${pendente ? 'pendente' : ''}">
        <td class="mono pequeno" style="white-space:nowrap">${dataHora(e.criado_em)}</td>
        <td><span class="tag ${e.tipo}">${TIPOS[e.tipo] || e.tipo}</span></td>
        <td class="pequeno">${esc(e.local || '—')}<div class="mudo">${esc(e.edificio || '')}</div></td>
        <td>${esc(e.mensagem)}</td>
        <td class="pequeno">${e.tipo !== 'alarme' ? '' : e.reconhecido
          ? `<span class="mudo">${esc(e.reconhecido_por_nome || '')} · ${dataHora(e.reconhecido_em)}</span>`
          : podeReconhecer ? `<button class="btn pequeno" data-rec="${e.id}">Reconhecer</button>` : '<span style="color:#fca5a5">Pendente</span>'}</td>
      </tr>`;
    }).join('')}</tbody></table>
    ${lista.length >= filtros.limite ? `<p class="mudo pequeno">Exibindo os ${filtros.limite} eventos mais recentes. Use os filtros de data para refinar.</p>` : ''}`;
}

async function aoClicar(e) {
  const rec = e.target.closest('[data-rec]');
  if (rec) {
    try { await api(`/eventos/${rec.dataset.rec}/reconhecer`, { metodo: 'POST' }); } catch (err) { toast(err.message, 'erro'); }
    return;
  }
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'todos') {
    if (!(await confirmar('Reconhecer todos os alarmes pendentes?'))) return;
    try {
      const r = await api('/eventos/reconhecer-todos', { metodo: 'POST' });
      toast(`${r.quantidade} alarme(s) reconhecido(s)`, 'ok');
    } catch (err) { toast(err.message, 'erro'); }
  } else if (acao === 'csv') {
    exportarCsv();
  }
}

function exportarCsv() {
  const cel = (v) => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const linhas = [['Data/hora', 'Tipo', 'Local', 'Edifício', 'Dispositivo', 'Ponto', 'Mensagem', 'Reconhecido por', 'Reconhecido em']];
  for (const e of lista) {
    linhas.push([dataHora(e.criado_em), TIPOS[e.tipo] || e.tipo, e.local, e.edificio, e.dispositivo, e.endereco, e.mensagem,
      e.reconhecido_por_nome, e.reconhecido_em ? dataHora(e.reconhecido_em) : '']);
  }
  const blob = new Blob(['﻿' + linhas.map((l) => l.map(cel).join(';')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `eventos-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export default {
  titulo: 'Eventos e alarmes',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'eventos' || motivo === 'tudo') carregar();
  },
};
