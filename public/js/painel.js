// Tela "Painel": visão geral por local → edifício → CLP, com status de cada I/O monitorado.
import { abrirGrafico } from './grafico.js';
import { store, seletorLocal } from './app.js';
import { api, esc, toast, relativo, dataHora, statusPonto, textoStatus, NOMES_CATEGORIA, confirmar } from './util.js';

let raiz;
let eventosRecentes = [];

async function carregarEventos() {
  try {
    const local = store.localAtual();
    eventosRecentes = await api(`/eventos?limite=25${local ? `&local_id=${local}` : ''}`);
  } catch { eventosRecentes = []; }
}

function render(el) {
  raiz = el;
  if (!store.estado.locais.length) {
    el.innerHTML = `<div class="cartao vazio"><h2>Nenhum local cadastrado</h2>
      <p>Comece cadastrando o local, os edifícios e os CLPs LOGO! em Configurações.</p>
      ${store.pode('admin') ? '<a class="btn primario" href="#/config">Ir para Configurações</a>' : ''}</div>`;
    return;
  }
  el.innerHTML = `
    <div class="barra sub-topo"><span id="sel-local"></span><span class="espaco"></span><span class="mudo pequeno" id="hora"></span></div>
    <div class="aviso-local" id="aviso-local" hidden></div>
    <div class="kpis" id="kpis"></div>
    <div class="painel-grade">
      <div class="cartao" id="edificios"></div>
      <div class="cartao"><div class="cartao-topo"><h2>Últimos eventos</h2><a href="#/eventos" class="pequeno">ver todos</a></div>
        <div class="eventos-lista" id="ultimos"></div></div>
    </div>`;
  el.querySelector('#sel-local').append(seletorLocal(async () => { desenhar(); await carregarEventos(); desenharEventos(); }));
  el.onclick = aoClicar;
  desenhar();
  carregarEventos().then(desenharEventos);
}

function desenhar() {
  if (!raiz?.isConnected) return;
  const localId = store.localAtual();
  const edificios = store.edificiosDo(localId);
  const disps = edificios.flatMap((e) => store.dispositivosDo(e.id));
  const pontos = disps.flatMap((d) => store.pontosDo(d.id));
  const online = disps.filter((d) => d.monitorando && d.online).length;
  const ativos = disps.filter((d) => d.monitorando).length;
  const emAlarme = pontos.filter((p) => p.em_alarme && store.dispositivo(p.dispositivo_id)?.online).length;
  const ligados = pontos.filter((p) => statusPonto(p, store.dispositivo(p.dispositivo_id)) === 'on').length;

  raiz.querySelector('#kpis').innerHTML = `
    <div class="kpi"><div class="rot">CLPs online</div><div class="valor">${online}<span class="mudo" style="font-size:16px"> / ${ativos}</span></div></div>
    <div class="kpi ${emAlarme ? 'alarme' : ''}"><div class="rot">Alarmes ativos</div><div class="valor">${emAlarme}</div></div>
    <div class="kpi ${store.estado.alarmes_pendentes ? 'alarme' : ''}"><div class="rot">Alarmes não reconhecidos</div><div class="valor">${store.estado.alarmes_pendentes}</div></div>
    <div class="kpi"><div class="rot">Pontos monitorados</div><div class="valor">${pontos.length}<span class="mudo" style="font-size:16px"> · ${ligados} ligados</span></div></div>`;

  raiz.querySelector('#hora').textContent = `Atualizado ${new Date().toLocaleTimeString('pt-BR')}`;
  const aviso = raiz.querySelector('#aviso-local');
  aviso.hidden = store.local(localId)?.ativo !== false;
  aviso.innerHTML = `<strong>Monitoramento deste local desativado.</strong> A coleta dos CLPs está parada.
    ${store.pode('admin') ? '<button class="btn pequeno" data-ativar-local>Ativar monitoramento</button>' : ''}`;

  const cont = raiz.querySelector('#edificios');
  if (!edificios.length) {
    cont.innerHTML = '<div class="vazio">Nenhum edifício cadastrado neste local.</div>';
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
  if (!d.monitorando) badge = '<span class="badge ina">Desativado</span>';
  else if (!d.online) badge = '<span class="badge off">Offline</span>';
  else if (alarme) badge = '<span class="badge al">Alarme</span>';
  else badge = '<span class="badge on">Online</span>';

  return `<article class="disp ${!d.online || !d.monitorando ? 'offline' : ''} ${alarme ? 'em-alarme' : ''}">
    <div class="disp-topo">
      <div><div class="disp-nome">${esc(d.nome)}</div>
        <div class="disp-ip mono">${esc(d.ip)}:${d.porta} · ${esc(d.modelo)}</div></div>
      ${badge}
    </div>
    <div class="ios">${pontos.length ? pontos.map((p) => linhaPonto(p, d)).join('') : '<div class="mudo pequeno">Nenhuma entrada/saída monitorada.</div>'}</div>
    ${botoesComandos(d)}
    <div class="disp-ip" title="${esc(d.ultimo_erro || '')}">${!d.monitorando ? 'Coleta parada' : d.online ? `Último contato ${relativo(d.ultimo_contato)}` : d.ultimo_erro ? `Erro: ${esc(d.ultimo_erro)}` : 'Aguardando comunicação'}</div>
  </article>`;
}

function linhaPonto(p, d) {
  const s = statusPonto(p, d);
  const led = { on: 'on', al: 'al', nd: 'nd', of: 'nd', off: '' }[s];
  const podeComandar = p.tipo_io === 'Q' && p.permite_comando && store.pode('operador') && d.online;
  const grafico = p.tipo_io === 'AI' && store.pode('operador');
  return `<div class="io ${s === 'al' ? 'alarme' : ''}" ${grafico ? `data-grafico="${p.id}" style="cursor:pointer"` : ''} title="${esc(NOMES_CATEGORIA[p.categoria] || '')}${grafico ? ' · clique para ver o gráfico' : ''} · atualizado ${dataHora(p.atualizado_em)}">
    <span class="end">${p.tipo_io}${p.numero}</span><span class="led ${led}"></span>
    <span class="nome">${esc(p.nome || NOMES_CATEGORIA[p.categoria] || '')}</span>
    <span class="st">${esc(textoStatus(p, d))}
      ${!podeComandar ? '' : p.pulso_ms
        ? `<button class="btn pequeno" data-cmd="${p.id}" data-valor="1" title="Pulso de ${segundos(p.pulso_ms)} s">Acionar</button>`
        : `<button class="btn pequeno" data-cmd="${p.id}" data-valor="${p.valor ? 0 : 1}">${p.valor ? 'Desligar' : 'Ligar'}</button>`}</span>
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

/** Botões dos comandos de rede (NI) do CLP — só para operador/admin com o CLP em coleta e online. */
export function botoesComandos(d) {
  const cmds = store.comandosDo(d.id);
  if (!cmds.length || !store.pode('operador') || !d.monitorando || !d.online) return '';
  return `<div class="comandos-rede">${cmds.map((c) => c.pulso_ms
    ? `<button class="btn pequeno" data-cmd-rede="${c.id}" data-valor="1" title="${esc(c.endereco)} · pulso de ${segundos(c.pulso_ms)} s">${esc(c.nome)}</button>`
    : `<span class="grupo"><span class="pequeno">${esc(c.nome)}</span>
        <button class="btn pequeno" data-cmd-rede="${c.id}" data-valor="1" title="${esc(c.endereco)}">Ligar</button>
        <button class="btn pequeno" data-cmd-rede="${c.id}" data-valor="0" title="${esc(c.endereco)}">Desligar</button></span>`).join('')}</div>`;
}

export async function acionarComando(id, valor) {
  const c = store.estado.comandos.find((x) => x.id === id);
  const d = store.dispositivo(c.dispositivo_id);
  const ok = c.pulso_ms
    ? await confirmar(`Acionar "${c.nome}" em ${d.nome}? (${c.ni ? `NI${c.ni} · ` : ''}${c.endereco}, pulso de ${segundos(c.pulso_ms)} s)`, { botao: 'Acionar' })
    : await confirmar(`${valor ? 'Ligar' : 'Desligar'} "${c.nome}" em ${d.nome}? (${c.ni ? `NI${c.ni} · ` : ''}${c.endereco})`, { botao: valor ? 'Ligar' : 'Desligar' });
  if (!ok) return;
  try {
    await api(`/comandos/${id}/acionar`, { metodo: 'POST', corpo: { valor } });
    toast(c.pulso_ms ? `"${c.nome}" acionado` : 'Comando enviado', 'ok');
  } catch (err) { toast(err.message, 'erro'); }
}

async function aoClicar(e) {
  const gr = e.target.closest('[data-grafico]');
  if (gr) { abrirGrafico(store.estado.pontos.find((x) => x.id === Number(gr.dataset.grafico))); return; }
  const r = e.target.closest('[data-cmd-rede]');
  if (r) { await acionarComando(Number(r.dataset.cmdRede), r.dataset.valor === '1'); return; }
  if (e.target.closest('[data-ativar-local]')) {
    try {
      await api(`/locais/${store.localAtual()}/ativo`, { metodo: 'PUT', corpo: { ativo: true } });
      toast('Monitoramento ativado', 'ok');
    } catch (err) { toast(err.message, 'erro'); }
    return;
  }
  const b = e.target.closest('[data-cmd]');
  if (!b) return;
  await comandar(Number(b.dataset.cmd), b.dataset.valor === '1');
}

const segundos = (ms) => (ms / 1000).toLocaleString('pt-BR');

export async function comandar(pontoId, valor) {
  const p = store.estado.pontos.find((x) => x.id === pontoId);
  const d = store.dispositivo(p.dispositivo_id);
  const alvo = `${d.nome} · Q${p.numero}${p.nome ? ` (${p.nome})` : ''}`;
  const ok = p.pulso_ms
    ? await confirmar(`Acionar ${alvo}? A saída liga e desliga sozinha após ${segundos(p.pulso_ms)} s.`, { botao: 'Acionar' })
    : await confirmar(`Enviar comando "${valor ? p.texto_ligado : p.texto_desligado}" para ${alvo}?`, { botao: valor ? p.texto_ligado : p.texto_desligado });
  if (!ok) return;
  try {
    await api(`/pontos/${pontoId}/comando`, { metodo: 'POST', corpo: { valor } });
    toast(p.pulso_ms ? `Acionado (pulso de ${segundos(p.pulso_ms)} s)` : 'Comando enviado', 'ok');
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
