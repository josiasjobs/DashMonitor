// Visualização do mapa do salão, compartilhada pela tela "Mapa" e pela "Tela do mapa" (janela dedicada):
// desenha os marcadores dos CLPs e pontos, o balão de detalhes e trata os cliques de visualização.
// Fora da edição só os CLPs aparecem; ao clicar em um CLP aparecem os pontos (sensores, sirenes...) dele.
// Pontos em alarme aparecem sempre (piscando, na posição definida); pontos críticos em alarme
// também acendem o banner e a moldura vermelha do mapa.
import { abrirGrafico } from './grafico.js';
import { store } from './app.js';
import { esc, icone, ICONES, statusPonto, textoStatus, NOMES_CATEGORIA, relativo, comportamento } from './util.js';
import { comandar, acionarComando, botoesComandos } from './painel.js';

export function statusDispositivo(d) {
  if (!d.monitorando || !d.online) return 'of';
  return store.pontosDo(d.id).some((p) => p.em_alarme) ? 'al' : 'ok';
}

/**
 * Cria a visualização ligada a um palco (elemento com #marcadores e #popup dentro).
 * @param {() => HTMLElement|null} obterPalco  palco atual (pode ser recriado a cada render)
 * @param {() => number} salaoId               salão exibido
 * @param {() => boolean} [editando]           no modo de edição todos os pontos aparecem e não há balão
 */
/** Pontos críticos do salão em alarme agora (CLP online). */
export function criticosAtivos(salaoId) {
  return store.edificiosDo(salaoId).flatMap((e) => store.dispositivosDo(e.id))
    .flatMap((d) => store.pontosDo(d.id).filter((p) => p.critico && statusPonto(p, d) === 'al').map((p) => ({ p, d })));
}

/**
 * @param {() => HTMLElement|null} [obterBanner]  onde mostrar o banner de alarme crítico
 * @param {() => HTMLElement|null} [obterMoldura] elemento que ganha a faixa vermelha piscando
 */
export function criarVista({ obterPalco, salaoId, editando = () => false, obterBanner = () => null, obterMoldura = () => null }) {
  let popup = null;     // { tipo: 'dispositivo' | 'ponto', id }
  let clpAberto = null; // id do CLP cujos pontos estão visíveis

  function itens() {
    const disps = store.edificiosDo(salaoId()).flatMap((e) => store.dispositivosDo(e.id));
    return { disps, pontos: disps.flatMap((d) => store.pontosDo(d.id)) };
  }

  function desenhar() {
    const palco = obterPalco();
    const cont = palco?.querySelector('#marcadores');
    if (!cont) { desenharCritico(); return; } // sem imagem: ainda avisa alarme crítico
    const edit = editando();
    const { disps, pontos } = itens();
    const html = [];
    for (const d of disps) {
      if (d.mapa_x === null) continue;
      html.push(`<div class="marcador clp ${statusDispositivo(d)} ${!edit && d.id === clpAberto ? 'aberto' : ''}" data-tipo="dispositivo" data-id="${d.id}" style="left:${d.mapa_x}%;top:${d.mapa_y}%">
        <div class="bola">${ICONES.dispositivo}</div><div class="etiqueta">${esc(d.nome)}</div></div>`);
    }
    for (const p of pontos) {
      if (p.mapa_x === null) continue;
      const d = store.dispositivo(p.dispositivo_id);
      // fora da edição: só os pontos do CLP clicado e os que estão em alarme
      if (!edit && p.dispositivo_id !== clpAberto && statusPonto(p, d) !== 'al') continue;
      html.push(`<div class="marcador ${statusPonto(p, d)} comp-${comportamento(p.categoria)}" data-tipo="ponto" data-id="${p.id}" style="left:${p.mapa_x}%;top:${p.mapa_y}%"
        title="${esc(`${p.nome || p.tipo_io + p.numero} — ${textoStatus(p, d)}`)}">
        <div class="bola">${icone(p.categoria)}</div><div class="etiqueta">${esc(p.nome || `${d.nome} ${p.tipo_io}${p.numero}`)}${p.tipo_io === 'AI' ? ` · ${esc(textoStatus(p, d))}` : ''}</div></div>`);
    }
    cont.innerHTML = html.join('');
    desenharPopup();
    desenharCritico();
  }

  function desenharCritico() {
    const ativos = criticosAtivos(salaoId());
    obterMoldura()?.classList.toggle('alarme-critico', ativos.length > 0);
    const banner = obterBanner();
    if (!banner) return;
    banner.hidden = !ativos.length;
    banner.innerHTML = ativos.length ? `<strong>⚠ ALARME CRÍTICO</strong><span>${ativos.map(({ p, d }) =>
      `${esc(d.nome)} · ${esc(p.nome || `${p.tipo_io}${p.numero}`)}: <b>${esc(textoStatus(p, d))}</b>`).join(' &nbsp;|&nbsp; ')}</span>` : '';
  }

  function desenharPopup() {
    const palco = obterPalco();
    const el = palco?.querySelector('#popup');
    if (!el) return;
    if (!popup || editando()) { el.innerHTML = ''; return; }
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
          <div>${!d.monitorando ? '<span class="badge ina">Desativado</span>' : d.online ? '<span class="badge on">Online</span>' : '<span class="badge off">Offline</span>'}
            <span class="mudo pequeno">${d.online ? `contato ${relativo(d.ultimo_contato)}` : esc(d.ultimo_erro || '')}</span></div>
          ${pts.map((p) => `<div class="io ${statusPonto(p, d) === 'al' ? 'alarme' : ''}" style="padding:2px 0">
            <span class="end">${p.tipo_io}${p.numero}</span><span class="led ${{ on: 'on', al: 'al', off: '' }[statusPonto(p, d)] ?? 'nd'}"></span>
            <span class="nome">${esc(p.nome || '')}</span><span class="st">${esc(textoStatus(p, d))}
            ${p.tipo_io === 'Q' && p.permite_comando && p.pulso_ms && podeCmd && d.online && d.monitorando
              ? `<button class="btn pequeno" data-cmd="${p.id}" data-valor="1" title="Pulso de ${(p.pulso_ms / 1000).toLocaleString('pt-BR')} s">Acionar</button>` : ''}</span></div>`).join('')}
        </div>${botoesComandos(d)}`;
    } else {
      const p = store.estado.pontos.find((i) => i.id === popup.id);
      if (!p || p.mapa_x === null) { popup = null; el.innerHTML = ''; return; }
      const d = store.dispositivo(p.dispositivo_id);
      x = p.mapa_x; y = p.mapa_y;
      corpo = `<h3>${esc(p.nome || `${p.tipo_io}${p.numero}`)}</h3>
        <div class="mudo pequeno">${esc(NOMES_CATEGORIA[p.categoria] || '')} · ${esc(d.nome)} ${p.tipo_io}${p.numero}</div>
        <div class="linhas"><div><strong style="color:${statusPonto(p, d) === 'al' ? 'var(--alarme)' : 'inherit'}">${esc(textoStatus(p, d))}</strong></div>
          <div class="mudo pequeno">Atualizado ${relativo(p.atualizado_em)}</div></div>
        ${p.tipo_io === 'Q' && p.permite_comando && podeCmd && d.online ? `<div class="acoes">${p.pulso_ms
          ? `<button class="btn pequeno" data-cmd="${p.id}" data-valor="1">Acionar</button>`
          : `<button class="btn pequeno" data-cmd="${p.id}" data-valor="1">${esc(p.texto_ligado)}</button>
          <button class="btn pequeno" data-cmd="${p.id}" data-valor="0">${esc(p.texto_desligado)}</button>`}</div>` : ''}`;
    }
    el.innerHTML = `<div class="popup" style="left:${x}%;top:${y}%">${corpo}
      <div class="acoes" style="margin-top:8px">${store.usuario.papel === 'visualizador' ? '' : '<a class="btn pequeno" href="#/eventos">Histórico</a>'}
      ${popup.tipo === 'ponto' && store.estado.pontos.find((i) => i.id === popup.id)?.tipo_io === 'AI' && store.pode('operador') ? `<button class="btn pequeno" data-grafico="${popup.id}">Gráfico</button>` : ''}
      <button class="btn pequeno fantasma" data-acao="fechar-popup">Fechar</button></div></div>`;
    if (popup.tipo === 'dispositivo') afastarDoGrupo(palco, el.firstElementChild, popup.id);
  }

  /** Clique dentro do palco fora do modo de edição: abre CLP/ponto, fecha, comanda saída. */
  function clicar(ev) {
    if (editando()) return;
    const gr = ev.target.closest('[data-grafico]');
    if (gr) { abrirGrafico(store.estado.pontos.find((x) => x.id === Number(gr.dataset.grafico))); return; }
    const cmd = ev.target.closest('[data-cmd]');
    if (cmd) { comandar(Number(cmd.dataset.cmd), cmd.dataset.valor === '1'); return; }
    const rede = ev.target.closest('[data-cmd-rede]');
    if (rede) { acionarComando(Number(rede.dataset.cmdRede), rede.dataset.valor === '1'); return; }
    if (ev.target.closest('[data-acao="fechar-popup"]')) {
      // fechar o balão do CLP também esconde os pontos dele; o de um ponto mantém o grupo aberto
      if (popup?.tipo === 'dispositivo') clpAberto = null;
      popup = null;
      desenhar();
      return;
    }
    if (ev.target.closest('.popup')) return;
    const marcador = ev.target.closest('.marcador');
    if (marcador) {
      popup = { tipo: marcador.dataset.tipo, id: Number(marcador.dataset.id) };
      if (popup.tipo === 'dispositivo') clpAberto = popup.id;
    } else {
      popup = null;
      clpAberto = null;
    }
    desenhar();
  }

  return {
    desenhar,
    desenharPopup,
    clicar,
    limpar() { popup = null; clpAberto = null; },
  };
}

/**
 * Coloca o balão do CLP fora da área ocupada pelo CLP e pelos pontos dele (à direita, à esquerda,
 * abaixo ou acima, nessa ordem), para não cobrir os marcadores que acabaram de aparecer.
 * Se nenhum lado couber no mapa, mantém o balão preso ao CLP.
 */
function afastarDoGrupo(palco, balao, dispId) {
  const marcadores = [...palco.querySelectorAll(`.marcador.clp[data-id="${dispId}"]`),
    ...store.pontosDo(dispId).map((p) => palco.querySelector(`.marcador[data-tipo="ponto"][data-id="${p.id}"]`)).filter(Boolean)];
  if (!marcadores.length) return;
  const P = palco.getBoundingClientRect();
  // retângulo que envolve os marcadores e suas etiquetas, em px relativos ao palco
  const g = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity };
  for (const m of marcadores) {
    for (const el of [m, m.querySelector('.etiqueta')]) {
      const q = el?.getBoundingClientRect();
      if (!q?.width) continue; // etiqueta oculta (botão "Etiquetas" desligado)
      g.l = Math.min(g.l, q.left - P.left);
      g.t = Math.min(g.t, q.top - P.top);
      g.r = Math.max(g.r, q.right - P.left);
      g.b = Math.max(g.b, q.bottom - P.top);
    }
  }
  const w = balao.offsetWidth;
  const h = balao.offsetHeight;
  const folga = 12;
  const cx = Math.min(Math.max((g.l + g.r) / 2 - w / 2, 0), P.width - w);
  const cy = Math.min(Math.max((g.t + g.b) / 2 - h / 2, 0), P.height - h);
  const opcoes = [
    { x: g.r + folga, y: cy, cabe: g.r + folga + w <= P.width },
    { x: g.l - folga - w, y: cy, cabe: g.l - folga - w >= 0 },
    { x: cx, y: g.b + folga, cabe: g.b + folga + h <= P.height },
    { x: cx, y: g.t - folga - h, cabe: g.t - folga - h >= 0 },
  ];
  const lugar = opcoes.find((o) => o.cabe && h <= P.height && w <= P.width);
  if (!lugar) return;
  Object.assign(balao.style, { left: `${lugar.x}px`, top: `${lugar.y}px`, transform: 'none' });
}
