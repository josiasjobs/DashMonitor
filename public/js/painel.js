// Tela "Painel": visão geral por salão → edifício → CLP, com status de cada I/O monitorado.
import { store, seletorSalao } from './app.js';
import { api, esc, toast, relativo, dataHora, statusPonto, textoStatus, NOMES_CATEGORIA, confirmar } from './util.js';

let raiz;
let eventosRecentes = [];

async function carregarEventos() {
  try {
    const salao = store.salaoAtual();
    eventosRecentes = await api(`/eventos?limite=25${salao ? `&salao_id=${salao}` : ''}`);
  } catch { eventosRecentes = []; }
}

function render(el) {
  raiz = el;
  if (!store.estado.saloes.length) {
    el.innerHTML = `<div class="cartao vazio"><h2>Nenhum salão cadastrado</h2>
      <p>Comece cadastrando o salão, os edifícios e os CLPs LOGO! em Configurações.</p>
      ${store.pode('admin') ? '<a class="btn primario" href="#/config">Ir para Configurações</a>' : ''}</div>`;
    return;
  }
  el.innerHTML = `
    <div class="barra"><span id="sel-salao"></span><span class="espaco"></span><span class="mudo pequeno" id="hora"></span></div>
    <div class="kpis" id="kpis"></div>
    <div class="painel-grade">
      <div class="cartao" id="edificios"></div>
      <div class="cartao"><div class="cartao-topo"><h2>Últimos eventos</h2><a href="#/eventos" class="pequeno">ver todos</a></div>
        <div class="eventos-lista" id="ultimos"></div></div>
    </div>`;
  el.querySelector('#sel-salao').append(seletorSalao(async () => { desenhar(); await carregarEventos(); desenharEventos(); }));
  el.onclick = aoClicar;
  desenhar();
  carregarEventos().then(desenharEventos);
}

function desenhar() {
  if (!raiz?.isConnected) return;
  const salaoId = store.salaoAtual();
  const edificios = store.edificiosDo(salaoId);
  const disps = edificios.flatMap((e) => store.dispositivosDo(e.id));
  const pontos = disps.flatMap((d) => store.pontosDo(d.id));
  const online = disps.filter((d) => d.ativo && d.online).length;
  const ativos = disps.filter((d) => d.ativo).length;
  const emAlarme = pontos.filter((p) => p.em_alarme && store.dispositivo(p.dispositivo_id)?.online).length;
  const ligados = pontos.filter((p) => p.valor && !p.em_alarme).length;

  raiz.querySelector('#kpis').innerHTML = `
    <div class="kpi"><div class="rot">CLPs online</div><div class="valor">${online}<span class="mudo" style="font-size:16px"> / ${ativos}</span></div></div>
    <div class="kpi ${emAlarme ? 'alarme' : ''}"><div class="rot">Alarmes ativos</div><div class="valor">${emAlarme}</div></div>
    <div class="kpi ${store.estado.alarmes_pendentes ? 'alarme' : ''}"><div class="rot">Alarmes não reconhecidos</div><div class="valor">${store.estado.alarmes_pendentes}</div></div>
    <div class="kpi"><div class="rot">Pontos monitorados</div><div class="valor">${pontos.length}<span class="mudo" style="font-size:16px"> · ${ligados} ligados</span></div></div>`;

  raiz.querySelector('#hora').textContent = `Atualizado ${new Date().toLocaleTimeString('pt-BR')}`;

  const cont = raiz.querySelector('#edificios');
  if (!edificios.length) {
    cont.innerHTML = '<div class="vazio">Nenhum edifício cadastrado neste salão.</div>';
    return;
  }
  cont.innerHTML = edificios.map((e) => {
    const lista = store.dispositivosDo(e.id);
    return `<section class="edificio"><div class="edificio-titulo">${esc(e.nome)}</div>
      ${lista.length ? `<div class="dispositivos">${lista.map(cartaoDispositivo).join('')}</div>`
        : '<div class="mudo pequeno">Nenhum CLP instalado neste edifício.</div>'}</section>`;
  }).join('');
}

function cartaoDispositivo(d) {
  const pontos = store.pontosDo(d.id);
  const alarme = d.online && pontos.some((p) => p.em_alarme);
  let badge;
  if (!d.ativo) badge = '<span class="badge ina">Desativado</span>';
  else if (!d.online) badge = '<span class="badge off">Offline</span>';
  else if (alarme) badge = '<span class="badge al">Alarme</span>';
  else badge = '<span class="badge on">Online</span>';

  return `<article class="disp ${!d.online || !d.ativo ? 'offline' : ''} ${alarme ? 'em-alarme' : ''}">
    <div class="disp-topo">
      <div><div class="disp-nome">${esc(d.nome)}</div>
        <div class="disp-ip mono">${esc(d.ip)}:${d.porta} · ${esc(d.modelo)}</div></div>
      ${badge}
    </div>
    <div class="ios">${pontos.length ? pontos.map((p) => linhaPonto(p, d)).join('') : '<div class="mudo pequeno">Nenhuma entrada/saída monitorada.</div>'}</div>
    <div class="disp-ip" title="${esc(d.ultimo_erro || '')}">${d.online ? `Último contato ${relativo(d.ultimo_contato)}` : d.ultimo_erro ? `Erro: ${esc(d.ultimo_erro)}` : 'Aguardando comunicação'}</div>
  </article>`;
}

function linhaPonto(p, d) {
  const s = statusPonto(p, d);
  const led = { on: 'on', al: 'al', nd: 'nd', of: 'nd', off: '' }[s];
  const podeComandar = p.tipo_io === 'Q' && p.permite_comando && store.pode('operador') && d.online;
  return `<div class="io ${s === 'al' ? 'alarme' : ''}" title="${esc(NOMES_CATEGORIA[p.categoria] || '')} · atualizado ${dataHora(p.atualizado_em)}">
    <span class="end">${p.tipo_io}${p.numero}</span><span class="led ${led}"></span>
    <span class="nome">${esc(p.nome || NOMES_CATEGORIA[p.categoria] || '')}</span>
    <span class="st">${esc(textoStatus(p, d))}
      ${podeComandar ? `<button class="btn pequeno" data-cmd="${p.id}" data-valor="${p.valor ? 0 : 1}">${p.valor ? 'Desligar' : 'Ligar'}</button>` : ''}</span>
  </div>`;
}

function desenharEventos() {
  const el = raiz?.querySelector('#ultimos');
  if (!el) return;
  el.innerHTML = eventosRecentes.length
    ? eventosRecentes.map((e) => `<div class="ev ${e.tipo}"><span class="ponto"></span><div>
        <div>${esc(e.mensagem)}</div><div class="quando">${dataHora(e.criado_em)}${e.tipo === 'alarme' && !e.reconhecido ? ' · <b style="color:#fca5a5">não reconhecido</b>' : ''}</div></div></div>`).join('')
    : '<div class="vazio">Sem eventos registrados.</div>';
}

async function aoClicar(e) {
  const b = e.target.closest('[data-cmd]');
  if (!b) return;
  await comandar(Number(b.dataset.cmd), b.dataset.valor === '1');
}

export async function comandar(pontoId, valor) {
  const p = store.estado.pontos.find((x) => x.id === pontoId);
  const d = store.dispositivo(p.dispositivo_id);
  const acao = valor ? p.texto_ligado : p.texto_desligado;
  const ok = await confirmar(`Enviar comando "${acao}" para ${d.nome} · Q${p.numero}${p.nome ? ` (${p.nome})` : ''}?`, { botao: acao });
  if (!ok) return;
  try {
    await api(`/pontos/${pontoId}/comando`, { metodo: 'POST', corpo: { valor } });
    toast('Comando enviado', 'ok');
  } catch (err) { toast(err.message, 'erro'); }
}

export default {
  titulo: 'Painel',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') { render(raiz); return; }
    desenhar();
    if (motivo === 'eventos') carregarEventos().then(desenharEventos);
  },
};
