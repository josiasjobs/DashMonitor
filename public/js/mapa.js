// Tela "Mapa": imagem de satélite / planta do local com marcadores animados dos CLPs e sensores.
// No modo de edição (admin) é possível carregar a imagem (com recorte) e posicionar cada item manualmente.
// A visualização (só CLPs; clique mostra os pontos do CLP) fica em mapa-vista.js, compartilhada com a tela-mapa.
import { store, seletorLocal, recarregarEstado } from './app.js';
import { api, esc, toast, icone, ICONES, armazenado, armazenar } from './util.js';
import { recortarImagem, transformarPonto } from './recorte.js';
import { criarVista } from './mapa-vista.js';

let raiz;
let editando = false;
let selecionado = null; // item da paleta aguardando posicionamento: { tipo, id }
let arrasto = null;
let zoom = armazenado('mapaZoom', 1);
let zoomEdicao = 1; // na edição, 100% = o maior tamanho em que a imagem cabe inteira no espaço livre
let etiquetas = armazenado('mapaEtiquetas', true);

const chave = (tipo, id) => `${tipo}:${id}`;
const LIXEIRA = '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5"/></svg>';

function render(el) {
  raiz = el;
  if (!store.estado.locais.length) {
    el.innerHTML = '<div class="cartao vazio">Cadastre um local em Configurações para usar o mapa.</div>';
    return;
  }
  const local = store.local(store.localAtual());
  const admin = store.pode('admin');
  if (!admin) editando = false;
  // CLPs do local ainda sem posição: só aparecem na paleta do modo de edição, então avisa fora dele
  const naoPosicionados = store.edificiosDo(store.localAtual())
    .flatMap((e) => store.dispositivosDo(e.id)).filter((d) => d.mapa_x === null).length;
  const avisoPosicionar = admin && !editando && naoPosicionados
    ? `<div class="aviso-local">${naoPosicionados} CLP(s) deste local ainda não estão no mapa.
        ${local?.imagem_mapa ? '<button class="btn pequeno" data-acao="editar">Posicionar agora</button>'
          : 'Carregue uma imagem do terreno para posicioná-los.'}</div>`
    : '';

  el.innerHTML = `
    <div class="barra sub-topo">
      <span id="sel-local"></span>
      <button class="btn icone" data-acao="zoom-" title="Diminuir zoom">−</button>
      <span class="mudo pequeno" id="zoom-valor"></span>
      <button class="btn icone" data-acao="zoom+" title="Aumentar zoom">+</button>
      <button class="btn ${etiquetas ? 'ativo' : ''}" data-acao="etiquetas">Etiquetas</button>
      <span class="espaco"></span>
      ${admin ? `
        ${local?.imagem_mapa ? '<button class="btn" data-acao="imagem">Imagem</button>'
          : `<label class="btn" style="display:inline-block;color:var(--texto);font-size:14px">Imagem
          <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" id="arquivo-mapa" hidden></label>`}
        <button class="btn ${editando ? 'primario' : ''}" data-acao="editar">${editando ? 'Concluir edição' : 'Editar posições'}</button>` : ''}
    </div>
    ${avisoPosicionar}
    <div class="banner-critico" id="banner-critico" role="alert" hidden></div>
    <div class="mapa-layout ${editando ? 'editando' : 'sem-lateral'}">
      <div class="mapa-quadro" id="quadro">
        ${local?.imagem_mapa
          ? `<div class="mapa-palco ${editando ? 'editando' : ''} ${etiquetas ? '' : 'sem-etiquetas'}" id="palco">
               <img src="${esc(local.imagem_mapa)}" alt="Mapa do local ${esc(local.nome)}"><div id="marcadores"></div><div id="popup"></div></div>`
          : `<div class="mapa-vazio"><div style="font-size:40px">🗺️</div>
               <div><strong>Nenhuma imagem para este local</strong><br>Carregue uma imagem de satélite ou a planta do terreno
               para posicionar os CLPs e sensores.</div></div>`}
      </div>
      ${editando ? `<aside class="cartao"><div class="cartao-topo"><h2>Posicionar itens</h2></div>
        <p class="mudo pequeno" style="margin-top:-6px">Clique em um item e depois no mapa para posicioná-lo. Arraste os marcadores para ajustar.</p>
        <div class="paleta" id="paleta"></div></aside>` : ''}
    </div>`;

  el.querySelector('#sel-local').append(seletorLocal(() => { vista.limpar(); selecionado = null; render(raiz); }));
  el.onclick = aoClicar;
  el.querySelector('#arquivo-mapa')?.addEventListener('change', enviarImagem);
  const palco = el.querySelector('#palco');
  aplicarZoom();
  if (palco) {
    palco.querySelector('img').addEventListener('load', aplicarZoom);
    palco.addEventListener('pointerdown', iniciarArrasto);
    palco.addEventListener('click', clicarNoPalco);
  }
  desenharMarcadores();
  desenharPaleta();
}

/** Largura do mapa: na visualização, o zoom guardado sobre a largura do quadro; na edição, sobre o tamanho que cabe. */
function aplicarZoom() {
  const atual = editando ? zoomEdicao : zoom;
  raiz.querySelector('#zoom-valor').textContent = `${Math.round(atual * 100)}%`;
  const palco = raiz.querySelector('#palco');
  const img = palco?.querySelector('img');
  if (!img) return;
  if (!editando) { palco.style.width = `${atual * 100}%`; return; }
  // na edição a largura sai do CSS (.mapa-palco.editando), que conhece o espaço livre
  palco.style.width = '';
  palco.style.setProperty('--zoom', atual);
  if (img.naturalWidth) palco.style.setProperty('--proporcao', img.naturalWidth / img.naturalHeight);
}

// ------------------------------------------------------------------ marcadores (mapa-vista.js)
const vista = criarVista({
  obterPalco: () => raiz?.querySelector('#palco'),
  localId: () => store.localAtual(),
  editando: () => editando,
  obterBanner: () => raiz?.querySelector('#banner-critico'),
  obterMoldura: () => raiz?.querySelector('#quadro'),
});

function desenharMarcadores() {
  if (arrasto) return; // não redesenha no meio de um arrasto
  vista.desenhar();
}

// ------------------------------------------------------------------ paleta (modo edição)
function desenharPaleta() {
  const el = raiz?.querySelector('#paleta');
  if (!el) return;
  const localId = store.localAtual();
  let total = 0;
  let noMapa = 0;
  const contar = (item) => { total++; if (item.mapa_x !== null) noMapa++; return item.mapa_x !== null; };
  const grupos = store.edificiosDo(localId).map((e) => {
    const itens = store.dispositivosDo(e.id).flatMap((d) => [
      itemPaleta('dispositivo', d.id, d.nome, `CLP · ${d.ip}`, ICONES.dispositivo, contar(d), true),
      ...store.pontosDo(d.id).map((p) => itemPaleta('ponto', p.id, p.nome || `${p.tipo_io}${p.numero}`,
        `${d.nome} · ${p.tipo_io}${p.numero}`, icone(p.categoria), contar(p), false)),
    ]);
    return itens.length ? `<div class="paleta-grupo">${esc(e.nome)}</div>${itens.join('')}` : '';
  }).join('');
  const resumo = `<div class="paleta-resumo">${noMapa} de ${total} no mapa ·
    ${noMapa === total ? '<span class="completo">tudo posicionado</span>' : `<span class="falta">faltam ${total - noMapa}</span>`}</div>`;
  el.innerHTML = grupos ? resumo + grupos : '<div class="mudo pequeno">Nenhum CLP ou ponto monitorado neste local.</div>';
}

/** `dica` (CLP, IP, endereço) aparece ao passar o mouse, para diferenciar itens de mesmo nome. */
function itemPaleta(tipo, id, nome, dica, svg, posicionado, ehClp) {
  const sel = selecionado && selecionado.tipo === tipo && selecionado.id === id;
  return `<div class="paleta-item ${posicionado ? 'no-mapa' : 'pendente'} ${sel ? 'sel' : ''}" data-sel="${chave(tipo, id)}" title="${esc(dica)}">
    <span class="ic ${ehClp ? 'clp' : ''}">${svg}</span>
    <span class="nome">${esc(nome)}</span>
    ${posicionado ? `<button class="btn pequeno fantasma" data-remover="${chave(tipo, id)}" title="Remover do mapa" aria-label="Remover do mapa">${LIXEIRA}</button>`
      : '<span class="marca-falta">Falta</span>'}
  </div>`;
}

// ------------------------------------------------------------------ interações
async function aoClicar(e) {
  const acao = e.target.closest('[data-acao]')?.dataset.acao;
  if (acao === 'imagem') return editarImagem();
  if (acao === 'editar') { editando = !editando; zoomEdicao = 1; selecionado = null; vista.limpar(); return render(raiz); }
  if (acao === 'zoom+' || acao === 'zoom-') {
    const novo = Math.min(4, Math.max(0.5, +((editando ? zoomEdicao : zoom) + (acao === 'zoom+' ? 0.25 : -0.25)).toFixed(2)));
    if (editando) zoomEdicao = novo;
    else { zoom = novo; armazenar('mapaZoom', zoom); }
    aplicarZoom();
    vista.desenharPopup();
    return;
  }
  if (acao === 'etiquetas') {
    etiquetas = !etiquetas;
    armazenar('mapaEtiquetas', etiquetas);
    raiz.querySelector('#palco')?.classList.toggle('sem-etiquetas', !etiquetas);
    e.target.classList.toggle('ativo', etiquetas);
    return;
  }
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
    if (selecionado && !raiz.querySelector('#palco')) toast('Carregue primeiro a imagem do local', 'erro');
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
  vista.clicar(ev); // fora da edição: abrir CLP/ponto, fechar, comandar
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
  const escolhido = ev.target.files[0];
  ev.target.value = ''; // permite escolher o mesmo arquivo de novo depois de cancelar
  if (!escolhido) return;
  const localId = store.localAtual();
  const resultado = await recortarImagem(escolhido);
  if (resultado) await gravarImagem(localId, resultado);
}

/** Abre a imagem em uso no modal, para girar, recortar ou trocar por outra. */
async function editarImagem() {
  const localId = store.localAtual();
  const url = store.local(localId).imagem_mapa;
  let atual;
  try {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`Erro ${res.status}`);
    const blob = await res.blob();
    atual = new File([blob], url.split('/').pop(), { type: blob.type });
  } catch (err) { return toast(`Não foi possível abrir a imagem atual: ${err.message}`, 'erro'); }
  const resultado = await recortarImagem(atual, { atual: true });
  if (resultado) await gravarImagem(localId, resultado);
}

/** Itens já posicionados no mapa do local, levados para as coordenadas da imagem girada/recortada. */
function reposicionar(localId, transformacao) {
  const dispositivos = store.edificiosDo(localId).flatMap((e) => store.dispositivosDo(e.id));
  const itens = dispositivos.flatMap((d) => [
    { tipo: 'dispositivo', item: d },
    ...store.pontosDo(d.id).map((p) => ({ tipo: 'ponto', item: p })),
  ]).filter(({ item }) => item.mapa_x !== null);
  return itens.map(({ tipo, item }) => ({ tipo, id: item.id, ...transformarPonto({ x: item.mapa_x, y: item.mapa_y }, transformacao) }));
}

async function gravarImagem(localId, { arquivo, transformacao }) {
  const posicoes = transformacao ? reposicionar(localId, transformacao) : [];
  const fd = new FormData();
  fd.append('imagem', arquivo);
  if (posicoes.length) fd.append('posicoes', JSON.stringify(posicoes.map(({ tipo, id, x, y }) => ({ tipo, id, x, y }))));
  try {
    await api(`/locais/${localId}/imagem`, { metodo: 'POST', formData: fd });
    await recarregarEstado();
    const fora = posicoes.filter((p) => p.fora).length;
    toast(fora ? `Imagem atualizada. ${fora} item(ns) ficaram fora do recorte e foram levados para a borda.` : 'Imagem do mapa atualizada', 'ok', fora ? 8000 : 4000);
    editando = true;
    render(raiz);
  } catch (err) { toast(err.message, 'erro'); }
}

export default {
  titulo: 'Painel do local',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected) return;
    if (motivo === 'config' || motivo === 'tudo') return render(raiz);
    desenharMarcadores();
    if (motivo === 'posicao') desenharPaleta();
  },
  sair() { selecionado = null; vista.limpar(); arrasto = null; },
};
