// Lista de escolha de uma posição de card (modo "Organizar cards" do Painel de monitoramento), com as abas "Itens"
// (pontos e grupos de gráficos marcados como card) e "Comandos" (comandos de rede liberados ao usuário). Só monta a
// operação pedida: quem a envia é a tela (`aoEscolher`).
import { store } from './app.js';
import { esc, abrirModal, fecharModal } from './util.js';
import { POR_LADO } from './cards-layout.js';

export const rotuloDoSlot = (slot) => `${slot < POR_LADO ? 'Esquerda' : 'Direita'} ${(slot % POR_LADO) + 1}`;

/** Texto da linha de um item (`p<id>`, `g<id>` ou `c<id>`); null se ele não está no estado carregado. */
function descrever(chave) {
  const id = Number(chave.slice(1));
  const lista = { p: store.estado.pontos, g: store.estado.grupos, c: store.estado.comandos }[chave[0]];
  const item = (lista || []).find((x) => x.id === id);
  if (!item) return null;
  const clp = store.dispositivo(item.dispositivo_id)?.nome || '';
  if (chave[0] === 'g') return { nome: item.nome, detalhe: `${clp} · grupo de gráficos (ocupa 2 posições)` };
  if (chave[0] === 'c') return { nome: item.nome, detalhe: `${clp} · ${item.ni ? `NI${item.ni} · ` : ''}${item.endereco}` };
  const endereco = `${item.tipo_io}${item.numero}`;
  return { nome: item.nome || endereco, detalhe: `${clp} · ${endereco}` };
}

/**
 * Abre a lista da posição `posicao` do local. `atual` = chave do card que está nela (ou null).
 * `aoEscolher` recebe { acao: 'colocar' | 'remover', chave, posicao }.
 */
export function abrirEscolha({ localId, posicao, atual, aoEscolher }) {
  const naTela = new Set((store.estado.tela_cards[localId] || []).map((c) => c.chave));
  const linhas = (letras) => (store.estado.tela_itens[localId] || [])
    .filter((chave) => letras.includes(chave[0]))
    .map((chave) => {
      const d = descrever(chave);
      return d && `<button type="button" class="escolha-item ${chave === atual ? 'atual' : ''}" data-escolher="${esc(chave)}">
        <span class="escolha-texto"><strong>${esc(d.nome)}</strong><span class="mudo pequeno">${esc(d.detalhe)}</span></span>
        ${naTela.has(chave) ? '<span class="tag">na tela</span>' : ''}</button>`;
    }).filter(Boolean).join('');

  const admin = store.pode('admin');
  const abas = [
    { id: 'itens', nome: 'Itens', html: linhas('pg'), vazio: admin
      ? 'Nenhum item disponível neste local. Marque "Card" nos pontos do CLP ou crie um grupo de gráficos em Configurações.'
      : 'Nenhum item disponível neste local.' },
    { id: 'comandos', nome: 'Comandos', html: linhas('c'), vazio: admin
      ? 'Nenhum comando de rede cadastrado neste local.'
      : 'Nenhum comando liberado para você neste local. Peça ao administrador.' },
  ];
  const inicial = atual?.[0] === 'c' ? 'comandos' : 'itens';

  const c = abrirModal(`
    <div class="modal-cab"><h2>${rotuloDoSlot(posicao)}</h2><button type="button" class="btn fantasma" data-fechar title="Fechar">✕</button></div>
    <div class="modal-corpo">
      <div class="abas">${abas.map((a) => `<button type="button" data-aba="${a.id}" class="${a.id === inicial ? 'ativo' : ''}">${a.nome}</button>`).join('')}</div>
      ${abas.map((a) => `<div class="escolha-lista" data-lista="${a.id}" ${a.id === inicial ? '' : 'hidden'}>${a.html || `<p class="mudo">${a.vazio}</p>`}</div>`).join('')}
    </div>
    <div class="modal-rod">${atual ? '<button type="button" class="btn perigo" data-remover>Remover card</button>' : ''}
      <button type="button" class="btn" data-fechar>Cancelar</button></div>`, { estreito: true });

  const escolher = (acao, chave) => { fecharModal(); aoEscolher({ acao, chave, posicao }); };
  c.querySelectorAll('[data-aba]').forEach((b) => b.addEventListener('click', () => {
    c.querySelectorAll('[data-aba]').forEach((x) => x.classList.toggle('ativo', x === b));
    c.querySelectorAll('[data-lista]').forEach((x) => { x.hidden = x.dataset.lista !== b.dataset.aba; });
  }));
  c.querySelectorAll('[data-escolher]').forEach((b) => b.addEventListener('click', () => escolher('colocar', b.dataset.escolher)));
  c.querySelector('[data-remover]')?.addEventListener('click', () => escolher('remover', atual));
}
