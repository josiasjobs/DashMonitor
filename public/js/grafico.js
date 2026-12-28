// Gráfico de histórico dos pontos analógicos: SVG feito à mão (sem biblioteca, o sistema roda offline).
// As funções puras (escala, rótulos, caminho) não tocam o DOM e são testadas no Node; abrirGrafico monta o modal.
import { formatarValor } from './status-ponto.js';

const PERIODOS = { '1h': '1 hora', '6h': '6 horas', '24h': '24 horas', '7d': '7 dias', '30d': '30 dias' };
const SEGUNDOS = { '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000 };

/** Passo "bonito" (1, 2, 5 × 10ⁿ) para dividir `intervalo` em ~4 partes. */
function passoBonito(intervalo) {
  const bruto = intervalo / 4;
  const mag = 10 ** Math.floor(Math.log10(bruto));
  const n = bruto / mag;
  return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * mag;
}

/**
 * Escala vertical que cobre os dados e os limites de alarme (valores null são ignorados).
 * @returns {{ min: number, max: number, marcas: number[] }} marcas crescentes, de `min` a `max`.
 */
export function calcularEscala(min, max, limites = []) {
  const valores = [min, max, ...limites].filter((v) => v !== null && v !== undefined && Number.isFinite(v));
  if (!valores.length) return { min: 0, max: 1, marcas: [0, 1] };
  let lo = Math.min(...valores);
  let hi = Math.max(...valores);
  if (lo === hi) {
    const folga = Math.abs(lo) * 0.1 || 1;
    lo -= folga;
    hi += folga;
  }
  const passo = passoBonito(hi - lo);
  const ini = Math.floor(lo / passo) * passo;
  const fim = Math.ceil(hi / passo) * passo;
  const marcas = [];
  for (let m = ini; m <= fim + passo / 1000; m += passo) marcas.push(Number(m.toPrecision(12)));
  return { min: marcas[0], max: marcas[marcas.length - 1], marcas };
}

const dois = (n) => String(n).padStart(2, '0');

/** 5 rótulos de tempo igualmente espaçados: HH:mm até 24 h, dd/MM HH:mm acima disso (horário local). */
export function rotulosTempo(inicioMs, fimMs) {
  const longo = fimMs - inicioMs > 24 * 3600 * 1000;
  return Array.from({ length: 5 }, (_, i) => {
    const t = inicioMs + ((fimMs - inicioMs) * i) / 4;
    const d = new Date(t);
    const hora = `${dois(d.getHours())}:${dois(d.getMinutes())}`;
    return { t, texto: longo ? `${dois(d.getDate())}/${dois(d.getMonth() + 1)} ${hora}` : hora };
  });
}

/**
 * Atributo `d` do <path> da linha. `pontos` = [[tempoMs, valor], ...] em ordem; `escalaX(t)` e `escalaY(v)` dão as
 * coordenadas. Onde falta histórico (intervalo > 3× a mediana) a linha é interrompida, em vez de ligar os pontos.
 */
export function caminhoLinha(pontos, escalaX, escalaY) {
  if (!pontos.length) return '';
  const intervalos = pontos.slice(1).map((p, i) => p[0] - pontos[i][0]).sort((a, b) => a - b);
  const mediana = intervalos.length ? intervalos[Math.floor(intervalos.length / 2)] : 0;
  const lacuna = mediana > 0 ? mediana * 3 : Infinity;
  const f = (n) => Math.round(n * 10) / 10;
  const partes = [];
  let anterior = null;
  let desenhado = false;
  for (const [t, v] of pontos) {
    const x = f(escalaX(t));
    const y = f(escalaY(v));
    if (anterior === null || t - anterior > lacuna) {
      if (anterior !== null && !desenhado) partes.push(`L${partes[partes.length - 1].slice(1)}`); // ponto isolado: traço de comprimento zero
      partes.push(`M${x} ${y}`);
      desenhado = false;
    } else {
      partes.push(`L${x} ${y}`);
      desenhado = true;
    }
    anterior = t;
  }
  if (!desenhado) partes.push(`L${partes[partes.length - 1].slice(1)}`);
  return partes.join(' ');
}

// ------------------------------------------------------------------ modal (só no navegador)
// dimensões do SVG: normal (modal) e compacto (mini-gráfico do card de grupo na Tela do mapa)
const DIM = {
  normal: { L: 760, A: 340, MARGEM: { e: 56, d: 16, t: 14, b: 28 }, fonte: 11 },
  compacto: { L: 360, A: 110, MARGEM: { e: 36, d: 6, t: 6, b: 14 }, fonte: 10 },
};
/** Compacto com as coordenadas iguais aos pixels reais do espaço (texto nítido, sem distorção). */
const dimCompacto = (largura, altura) => {
  const A = Math.max(40, Math.round(altura));
  // espaço baixo (notebook): sem rótulos de hora para sobrar altura à linha
  const MARGEM = A < 70 ? { ...DIM.compacto.MARGEM, b: 2 } : DIM.compacto.MARGEM;
  return { ...DIM.compacto, MARGEM, L: Math.max(120, Math.round(largura)), A, semHora: A < 70 };
};

/** Abre o gráfico do ponto analógico `ponto` (de store.estado.pontos) num modal com seletor de período. */
export async function abrirGrafico(ponto) {
  if (!ponto) return; // o ponto pode ter sido excluído entre o desenho do card e o clique
  const { api, esc, abrirModal } = await import('./util.js');
  const caixa = abrirModal(`
    <div class="modal-cab"><h2>${esc(ponto.nome || `AI${ponto.numero}`)}</h2><button type="button" class="btn fantasma" data-fechar>✕</button></div>
    <div class="modal-corpo">
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between">
        <div class="grupo" data-periodos>${Object.entries(PERIODOS).map(([k, v]) => `<button type="button" class="btn pequeno" data-periodo="${k}">${v}</button>`).join('')}</div>
        <strong data-atual style="font-size:20px"></strong>
      </div>
      <div data-grafico style="min-height:${A}px"></div>
    </div>`);
  const area = caixa.querySelector('[data-grafico]');
  const atual = caixa.querySelector('[data-atual]');
  let periodo = '24h';
  let pedido = 0;

  const mostrarAtual = () => { atual.textContent = formatarValor(ponto.valor_num, ponto.casas, ponto.unidade); };
  mostrarAtual();
  // o ponto é o objeto do store (atualizado pelo WebSocket): o valor atual acompanha enquanto o modal estiver aberto
  const relogio = setInterval(() => (caixa.isConnected && caixa.contains(atual) ? mostrarAtual() : clearInterval(relogio)), 2000);

  async function carregar() {
    const meu = ++pedido;
    caixa.querySelectorAll('[data-periodo]').forEach((b) => b.classList.toggle('primario', b.dataset.periodo === periodo));
    area.innerHTML = '<p class="mudo">Carregando…</p>';
    try {
      const h = await api(`/pontos/${ponto.id}/historico?periodo=${periodo}`);
      if (meu !== pedido || !caixa.isConnected) return;
      area.innerHTML = h.pontos.length ? montarSvg(h, periodo, esc) : '<p class="mudo">Sem dados no período.</p>';
      if (h.pontos.length) ligarTooltip(area, h);
    } catch {
      if (meu === pedido) area.innerHTML = '<p class="erro">Falha ao carregar o histórico.</p>';
    }
  }
  caixa.querySelector('[data-periodos]').addEventListener('click', (e) => {
    const b = e.target.closest('[data-periodo]');
    if (b) { periodo = b.dataset.periodo; carregar(); }
  });
  carregar();
}

function geometria(h, periodo, dim = DIM.normal, guardar = true) {
  if (guardar && h.geo) return h.geo; // fixa o intervalo da tela no 1º cálculo (o tooltip usa o mesmo)
  const { L, A, MARGEM } = dim;
  const fim = Date.now();
  const inicio = fim - SEGUNDOS[periodo] * 1000;
  const esc = calcularEscala(h.min, h.max, [h.alarme_alto, h.alarme_baixo]);
  const x = (t) => MARGEM.e + ((t - inicio) / (fim - inicio)) * (L - MARGEM.e - MARGEM.d);
  const y = (v) => MARGEM.t + (1 - (v - esc.min) / (esc.max - esc.min)) * (A - MARGEM.t - MARGEM.b);
  const geo = { fim, inicio, escala: esc, x, y };
  if (guardar) h.geo = geo;
  return geo;
}

/**
 * SVG do histórico (função pura, sem DOM). `h` é a resposta de /pontos/:id/historico. Modo normal: o do modal, com
 * guia e área de captura do mouse. Modo `compacto`: mini-gráfico do card de grupo (menos marcas e rótulos, sem mouse).
 */
export function montarSvg(h, periodo, esc, { compacto = false, largura, altura } = {}) {
  const dim = compacto ? (largura && altura ? dimCompacto(largura, altura) : DIM.compacto) : DIM.normal;
  const { L, A, MARGEM, fonte } = dim;
  const { fim, inicio, escala, x, y } = geometria(h, periodo, dim, !compacto); // compacto: recalcula (acompanha tamanho e hora)
  const casas = h.casas ?? 1;
  const marcas = compacto ? escala.marcas.filter((_, i, l) => i === 0 || i === l.length - 1 || (!dim.semHora && i === Math.floor(l.length / 2))) : escala.marcas;
  const grade = marcas.map((m) => `<line x1="${MARGEM.e}" x2="${L - MARGEM.d}" y1="${y(m)}" y2="${y(m)}" stroke="var(--borda)" stroke-width="1"/>
    <text x="${MARGEM.e - (compacto ? 4 : 8)}" y="${y(m) + 4}" text-anchor="end" fill="var(--texto-2)" font-size="${fonte}">${esc(formatarValor(m, casas, ''))}</text>`).join('');
  const rotulos = dim.semHora ? [] : rotulosTempo(inicio, fim).filter((_, i) => !compacto || i % 2 === 0);
  const tempos = rotulos.map((r, i, l) => `<text x="${x(r.t)}" y="${A - (compacto ? 3 : 8)}" fill="var(--texto-2)" font-size="${fonte}"
    text-anchor="${i === 0 ? 'start' : i === l.length - 1 ? 'end' : 'middle'}">${esc(r.texto)}</text>`).join('');
  const limite = (v, rotulo) => (v === null || v === undefined ? '' : `<line x1="${MARGEM.e}" x2="${L - MARGEM.d}" y1="${y(v)}" y2="${y(v)}"
    stroke="var(--alarme)" stroke-width="${compacto ? 1 : 1.5}" stroke-dasharray="6 4"/>${compacto ? '' : `<text x="${L - MARGEM.d - 4}" y="${y(v) - 5}" text-anchor="end" fill="var(--alarme)"
    font-size="${fonte}">${rotulo} ${esc(formatarValor(v, casas, h.unidade || ''))}</text>`}`);
  const linha = `<path d="${caminhoLinha(h.pontos, x, y)}" fill="none" stroke="var(--info)" stroke-width="${compacto ? 1.5 : 2}" stroke-linejoin="round" stroke-linecap="round"/>`;
  if (compacto) {
    return `<svg viewBox="0 0 ${L} ${A}" width="100%" height="100%" role="img" aria-label="Histórico do ponto" style="display:block">
    ${grade}${tempos}${limite(h.alarme_alto, 'alto')}${limite(h.alarme_baixo, 'baixo')}${linha}</svg>`;
  }
  return `<svg viewBox="0 0 ${L} ${A}" width="100%" role="img" aria-label="Histórico do ponto" style="display:block;max-height:${A}px">
    ${grade}${tempos}${limite(h.alarme_alto, 'alto')}${limite(h.alarme_baixo, 'baixo')}
    ${linha}
    <line data-guia x1="0" x2="0" y1="${MARGEM.t}" y2="${A - MARGEM.b}" stroke="var(--texto-3)" stroke-width="1" visibility="hidden"/>
    <circle data-marca r="4" fill="var(--info)" stroke="var(--painel)" stroke-width="2" visibility="hidden"/>
    <rect data-captura x="${MARGEM.e}" y="${MARGEM.t}" width="${L - MARGEM.e - MARGEM.d}" height="${A - MARGEM.t - MARGEM.b}" fill="transparent"/>
  </svg><div data-dica class="mudo pequeno" style="min-height:20px;margin-top:6px">Passe o mouse sobre o gráfico para ver data/hora e valor.</div>`;
}

/** Tooltip: acha a amostra mais próxima do mouse (busca binária no tempo) e mostra data/hora e valor. */
function ligarTooltip(area, h) {
  const svgEl = area.querySelector('svg');
  const captura = svgEl.querySelector('[data-captura]');
  const guia = svgEl.querySelector('[data-guia]');
  const marca = svgEl.querySelector('[data-marca]');
  const dica = area.querySelector('[data-dica]');
  const periodo = h.periodo;
  const { x, y } = geometria(h, periodo);
  const L = DIM.normal.L;
  captura.addEventListener('mousemove', (e) => {
    const r = svgEl.getBoundingClientRect();
    const px = ((e.clientX - r.left) / r.width) * L;
    let lo = 0;
    let hi = h.pontos.length - 1;
    while (lo < hi) {
      const meio = (lo + hi) >> 1;
      if (x(h.pontos[meio][0]) < px) lo = meio + 1; else hi = meio;
    }
    const cand = [h.pontos[lo - 1], h.pontos[lo]].filter(Boolean);
    const [t, v] = cand.reduce((a, b) => (Math.abs(x(a[0]) - px) <= Math.abs(x(b[0]) - px) ? a : b));
    guia.setAttribute('x1', x(t)); guia.setAttribute('x2', x(t)); guia.setAttribute('visibility', 'visible');
    marca.setAttribute('cx', x(t)); marca.setAttribute('cy', y(v)); marca.setAttribute('visibility', 'visible');
    dica.textContent = `${new Date(t).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })} — ${formatarValor(v, h.casas ?? 1, h.unidade || '')}`;
  });
  captura.addEventListener('mouseleave', () => {
    guia.setAttribute('visibility', 'hidden');
    marca.setAttribute('visibility', 'hidden');
  });
}
