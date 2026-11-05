// Tela "Mapa": imagem de satélite / planta do salão com marcadores animados dos CLPs e sensores.
// No modo de edição (admin) é possível carregar a imagem e posicionar cada item manualmente.
import { store, seletorSalao } from './app.js';
import { api, esc, toast, icone, ICONES, statusPonto, textoStatus, NOMES_CATEGORIA, relativo, armazenado, armazenar } from './util.js';
import { comandar } from './painel.js';

let raiz;
let editando = false;
let selecionado = null; // item da paleta aguardando posicionamento: { tipo, id }
let popup = null;       // { tipo, id }
let arrasto = null;
let zoom = armazenado('mapaZoom', 1);
let etiquetas = armazenado('mapaEtiquetas', true);

const chave = (tipo, id) => `${tipo}:${id}`;

function itensDoSalao() {
  const salaoId = store.salaoAtual();
  const disps = store.edificiosDo(salaoId).flatMap((e) => store.dispositivosDo(e.id));
  const pontos = disps.flatMap((d) => store.pontosDo(d.id));
  return { disps, pontos };
}

function render(el) {
  raiz = el;
  if (!store.estado.saloes.length) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um salão em Configurações para usar o mapa.</div>';
    return;
  }
  const salao = store.salao(store.salaoAtual());
  const admin = store.pode('admin');
  if (!admin) editando = false;

  el.innerHTML = `
    <div class="barra">
      <span id="sel-salao"></span>
      <button class="btn icone" data-acao="zoom-" title="Diminuir zoom">−</button>
      <span class="mudo pequeno" id="zoom-valor">${Math.round(zoom * 100)}%</span>
      <button class="btn icone" data-acao="zoom+" title="Aumentar zoom">+</button>
      <button class="btn ${etiquetas ? 'ativo' : ''}" data-acao="etiquetas">Etiquetas</button>
      <span class="espaco"></span>
      ${admin ? `
        <label class="btn" style="display:inline-block;color:var(--texto);font-size:14px">
          ${salao?.imagem_mapa ? 'Trocar imagem' : 'Carregar imagem'}
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" id="arquivo-mapa" hidden></label>
        <button class="btn ${editando ? 'primario' : ''}" data-acao="editar">${editando ? 'Concluir edição' : 'Editar posições'}</button>` : ''}
    </div>
    <div class="legenda">
      <span><i style="background:var(--ligado)"></i>Ligado / ativo</span>
      <span><i style="background:var(--desligado)"></i>Desligado</span>
      <span><i style="background:var(--alarme)"></i>Alarme</span>
      <span><i style="background:var(--offline);border:1px dashed #fff"></i>Sem comunicação</span>
      <span><i style="background:#1d4ed8;border-radius:3px"></i>CLP LOGO!</span>
    </div>
    <div class="mapa-layout ${editando ? '' : 'sem-lateral'}">
      <div class="mapa-quadro" id="quadro">
        ${salao?.imagem_mapa
          ? `<div class="mapa-palco ${editando ? 'editando' : ''} ${etiquetas ? '' : 'sem-etiquetas'}" id="palco" style="width:${zoom * 100}%">
               <img src="${esc(salao.imagem_mapa)}" alt="Mapa do salão ${esc(salao.nome)}"><div id="marcadores"></div><div id="popup"></div></div>`
          : `<div class="mapa-vazio"><div style="font-size:40px">🗺️</div>
               <div><strong>Nenhuma imagem para este salão</strong><br>Carregue uma imagem de satélite ou a planta do terreno
               para posicionar os CLPs e sensores.</div></div>`}
      </div>
      ${editando ? `<aside class="cartao"><div class="cartao-topo"><h2>Posicionar itens</h2></div>
        <p class="mudo pequeno" style="margin-top:-6px">Clique em um item e depois no mapa para posicioná-lo. Arraste os marcadores para ajustar.</p>
        <div class="paleta" id="paleta"></div></aside>` : ''}
    </div>`;

  el.querySelector('#sel-salao').append(seletorSalao(() => { popup = null; selecionado = null; render(raiz); }));
  el.onclick = aoClicar;
  el.querySelector('#arquivo-mapa')?.addEventListener('change', enviarImagem);
  const palco = el.querySelector('#palco');
  if (palco) {
    palco.addEventListener('pointerdown', iniciarArrasto);
    palco.addEventListener('click', clicarNoPalco);
  }
  desenharMarcadores();
  desenharPaleta();
}

// ------------------------------------------------------------------ marcadores
function statusDispositivo(d) {
  if (!d.ativo || !d.online) return 'of';
  return store.pontosDo(d.id).some((p) => p.em_alarme) ? 'al' : 'ok';
}

function desenharMarcadores() {
  const cont = raiz?.querySelector('#marcadores');
  if (!cont || arrasto) return;
  const { disps, pontos } = itensDoSalao();
  const html = [];
  for (const d of disps) {
    if (d.mapa_x === null) continue;
    html.push(`<div class="marcador clp ${statusDispositivo(d)}" data-tipo="dispositivo" data-id="${d.id}" style="left:${d.mapa_x}%;top:${d.mapa_y}%">
      <div class="bola">${ICONES.dispositivo}</div><div class="etiqueta">${esc(d.nome)}</div></div>`);
  }
  for (const p of pontos) {
    if (p.mapa_x === null) continue;
    const d = store.dispositivo(p.dispositivo_id);
    html.push(`<div class="marcador ${statusPonto(p, d)} cat-${p.categoria}" data-tipo="ponto" data-id="${p.id}" style="left:${p.mapa_x}%;top:${p.mapa_y}%"
      title="${esc(`${p.nome || p.tipo_io + p.numero} — ${textoStatus(p, d)}`)}">
      <div class="bola">${icone(p.categoria)}</div><div class="etiqueta">${esc(p.nome || `${d.nome} ${p.tipo_io}${p.numero}`)}</div></div>`);
  }
  cont.innerHTML = html.join('');
  desenharPopup();
}

function desenharPopup() {
  const el = raiz?.querySelector('#popup');
  if (!el) return;
  if (!popup || editando) { el.innerHTML = ''; return; }
  const podeCmd = store.pode('operador');
  let corpo = '';
  let x;
  let y;
  if (popup.tipo === 'dispositivo') {
    const d = store.dispositivo(popup.id);
    if (!d || d.mapa_x === null) { popup = null; el.innerHTML = ''; return; }
    x = d.mapa_x; y = d.mapa_y;
    const pts = store.pontosDo(d.id);
    corpo = `<h3>${esc(d.nome)}</h3><div class="mudo pequeno mono">${esc(d.ip)}:${d.porta} · ${esc(store.edificio(d.edificio_id)?.nome || '')}</div>
      <div class="linhas">
        <div>${d.online ? '<span class="badge on">Online</span>' : '<span class="badge off">Offline</span>'}
          <span class="mudo pequeno">${d.online ? `contato ${relativo(d.ultimo_contato)}` : esc(d.ultimo_erro || '')}</span></div>
        ${pts.map((p) => `<div class="io ${statusPonto(p, d) === 'al' ? 'alarme' : ''}" style="padding:2px 0">
          <span class="end">${p.tipo_io}${p.numero}</span><span class="led ${{ on: 'on', al: 'al', off: '' }[statusPonto(p, d)] ?? 'nd'}"></span>
          <span class="nome">${esc(p.nome || '')}</span><span class="st">${esc(textoStatus(p, d))}</span></div>`).join('')}
      </div>`;
  } else {
    const p = store.estado.pontos.find((i) => i.id === popup.id);
    if (!p || p.mapa_x === null) { popup = null; el.innerHTML = ''; return; }
    const d = store.dispositivo(p.dispositivo_id);
    x = p.mapa_x; y = p.mapa_y;
    corpo = `<h3>${esc(p.nome || `${p.tipo_io}${p.numero}`)}</h3>
      <div class="mudo pequeno">${esc(NOMES_CATEGORIA[p.categoria] || '')} · ${esc(d.nome)} ${p.tipo_io}${p.numero}</div>
      <div class="linhas"><div><strong style="color:${statusPonto(p, d) === 'al' ? 'var(--alarme)' : 'inherit'}">${esc(textoStatus(p, d))}</strong></div>
        <div class="mudo pequeno">Atualizado ${relativo(p.atualizado_em)}</div></div>
      ${p.tipo_io === 'Q' && p.permite_comando && podeCmd && d.online ? `<div class="acoes">
        <button class="btn pequeno" data-cmd="${p.id}" data-valor="1">${esc(p.texto_ligado)}</button>
        <button class="btn pequeno" data-cmd="${p.id}" data-valor="0">${esc(p.texto_desligado)}</button></div>` : ''}`;
  }
  el.innerHTML = `<div class="popup" style="left:${x}%;top:${y}%">${corpo}
    <div class="acoes" style="margin-top:8px"><a class="btn pequeno" href="#/eventos">Histórico</a>
    <button class="btn pequeno fantasma" data-acao="fechar-popup">Fechar</button></div></div>`;
}

// ------------------------------------------------------------------ paleta (modo edição)
function desenharPaleta() {
  const el = raiz?.querySelector('#paleta');
  if (!el) return;
  const salaoId = store.salaoAtual();
  const grupos = store.edificiosDo(salaoId).map((e) => {
    const itens = store.dispositivosDo(e.id).flatMap((d) => [
      itemPaleta('dispositivo', d.id, d.nome, `CLP · ${d.ip}`, ICONES.dispositivo, d.mapa_x !== null, true),
      ...store.pontosDo(d.id).map((p) => itemPaleta('ponto', p.id, p.nome || `${p.tipo_io}${p.numero}`,
        `${d.nome} · ${p.tipo_io}${p.numero}`, icone(p.categoria), p.mapa_x !== null, false)),
    ]);
    return itens.length ? `<div class="paleta-grupo">${esc(e.nome)}</div>${itens.join('')}` : '';
  }).join('');
  el.innerHTML = grupos || '<div class="mudo pequeno">Nenhum CLP ou ponto monitorado neste salão.</div>';
}

function itemPaleta(tipo, id, nome, sub, svg, posicionado, ehDisp) {
  const sel = selecionado && selecionado.tipo === tipo && selecionado.id === id;
  return `<div class="paleta-item ${sel ? 'sel' : ''}" data-sel="${chave(tipo, id)}">
    <span class="ic ${ehDisp ? 'disp' : ''}">${svg}</span>
    <div class="info" style="flex:1"><div>${esc(nome)}</div><div class="mudo pequeno">${esc(sub)}</div></div>
    ${posicionado ? `<button class="btn pequeno fantasma" data-remover="${chave(tipo, id)}" title="Remover do mapa">✕</button>` : '<span class="mudo pequeno">—</span>'}
  </div>`;
}

// ------------------------------------------------------------------ interações
async function aoClicar(e) {
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'editar') { editando = !editando; selecionado = null; popup = null; return render(raiz); }
  if (acao === 'zoom+' || acao === 'zoom-') {
    zoom = Math.min(4, Math.max(0.5, +(zoom + (acao === 'zoom+' ? 0.25 : -0.25)).toFixed(2)));
    armazenar('mapaZoom', zoom);
    const palco = raiz.querySelector('#palco');
    if (palco) palco.style.width = `${zoom * 100}%`;
    raiz.querySelector('#zoom-valor').textContent = `${Math.round(zoom * 100)}%`;
    return;
  }
  if (acao === 'etiquetas') {
    etiquetas = !etiquetas;
    armazenar('mapaEtiquetas', etiquetas);
    raiz.querySelector('#palco')?.classList.toggle('sem-etiquetas', !etiquetas);
    e.target.classList.toggle('ativo', etiquetas);
    return;
  }
  if (acao === 'fechar-popup') { popup = null; return desenharPopup(); }

  const cmd = e.target.closest('[data-cmd]');
  if (cmd) return comandar(Number(cmd.dataset.cmd), cmd.dataset.valor === '1');

  const rem = e.target.closest('[data-remover]');
  if (rem) {
    const [tipo, id] = rem.dataset.remover.split(':');
    return salvarPosicao(tipo, Number(id), null, null);
  }
  const sel = e.target.closest('[data-sel]');
  if (sel) {
    const [tipo, id] = sel.dataset.sel.split(':');
    selecionado = selecionado?.tipo === tipo && selecionado?.id === Number(id) ? null : { tipo, id: Number(id) };
    raiz.querySelector('#palco')?.classList.toggle('posicionando', !!selecionado);
    desenharPaleta();
    if (selecionado && !raiz.querySelector('#palco')) toast('Carregue primeiro a imagem do salão', 'erro');
  }
}

function coordenadas(palco, ev) {
  const r = palco.getBoundingClientRect();
  return {
    x: +Math.min(100, Math.max(0, ((ev.clientX - r.left) / r.width) * 100)).toFixed(3),
    y: +Math.min(100, Math.max(0, ((ev.clientY - r.top) / r.height) * 100)).toFixed(3),
  };
}

function clicarNoPalco(ev) {
  const palco = ev.currentTarget;
  const marcador = ev.target.closest('.marcador');
  if (editando && selecionado && !marcador) {
    const { x, y } = coordenadas(palco, ev);
    const alvo = selecionado;
    selecionado = null;
    palco.classList.remove('posicionando');
    salvarPosicao(alvo.tipo, alvo.id, x, y);
    return;
  }
  if (!editando && marcador) {
    popup = { tipo: marcador.dataset.tipo, id: Number(marcador.dataset.id) };
    desenharPopup();
  } else if (!editando && !ev.target.closest('.popup')) {
    popup = null;
    desenharPopup();
  }
}

function iniciarArrasto(ev) {
  if (!editando) return;
  const m = ev.target.closest('.marcador');
  if (!m) return;
  ev.preventDefault();
  const palco = ev.currentTarget;
  arrasto = { m, palco, moveu: false };
  m.classList.add('arrastando');
  m.setPointerCapture(ev.pointerId);
  const mover = (e) => {
    const { x, y } = coordenadas(palco, e);
    m.style.left = `${x}%`;
    m.style.top = `${y}%`;
    arrasto.moveu = true;
    arrasto.x = x;
    arrasto.y = y;
  };
  const soltar = () => {
    m.removeEventListener('pointermove', mover);
    m.classList.remove('arrastando');
    const a = arrasto;
    arrasto = null;
    if (a.moveu) salvarPosicao(m.dataset.tipo, Number(m.dataset.id), a.x, a.y);
  };
  m.addEventListener('pointermove', mover);
  m.addEventListener('pointerup', soltar, { once: true });
  m.addEventListener('pointercancel', soltar, { once: true });
}

async function salvarPosicao(tipo, id, x, y) {
  const lista = tipo === 'dispositivo' ? store.estado.dispositivos : store.estado.pontos;
  const item = lista.find((i) => i.id === id);
  const anterior = item && { mapa_x: item.mapa_x, mapa_y: item.mapa_y };
  if (item) Object.assign(item, { mapa_x: x, mapa_y: y });
  desenharMarcadores();
  desenharPaleta();
  try {
    await api('/mapa/posicao', { metodo: 'PUT', corpo: { tipo, id, x, y } });
  } catch (err) {
    if (item) Object.assign(item, anterior);
    desenharMarcadores();
    desenharPaleta();
    toast(err.message, 'erro');
  }
}

async function enviarImagem(ev) {
  const arquivo = ev.target.files[0];
  if (!arquivo) return;
  const fd = new FormData();
  fd.append('imagem', arquivo);
  try {
    const r = await api(`/saloes/${store.salaoAtual()}/imagem`, { metodo: 'POST', formData: fd });
    store.salao(store.salaoAtual()).imagem_mapa = r.imagem_mapa;
    toast('Imagem do mapa atualizada', 'ok');
    editando = true;
    render(raiz);
  } catch (err) { toast(err.message, 'erro'); }
}

export default {
  titulo: 'Mapa do salão',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') return render(raiz);
    desenharMarcadores();
    if (motivo === 'posicao') desenharPaleta();
  },
  sair() { selecionado = null; popup = null; arrasto = null; },
};
