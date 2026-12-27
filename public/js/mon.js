// "/mon": atalhos para as telas de monitoramento. É a tela inicial do perfil Monitor que tem acesso às duas.
import { store } from './app.js';
import { esc } from './util.js';

const ATALHOS = [
  { tela: 'painel', nome: 'Painel', icone: '<path d="M3 3h8v8H3zM13 3h8v5h-8zM13 10h8v11h-8zM3 13h8v8H3z"/>' },
  { tela: 'cameras', nome: 'Câmeras', icone: '<path d="M3 7h12v10H3zM15 10l6-3v10l-6-3z"/>' },
];

let raiz;

function render(el) {
  raiz = el;
  const local = store.local(store.localAtual());
  el.innerHTML = `
    <div class="tm">
      <header class="tm-topo">
        <strong class="tm-titulo">${esc(local?.nome || 'DashMonitor')}</strong>
        <span class="tc-direita"><button class="btn fantasma" data-acao="sair">Logout</button></span>
      </header>
      <nav class="mon-atalhos">${ATALHOS.map((a) => `<a class="mon-atalho" href="${store.rotaMon(a.tela)}" target="_blank" rel="noopener">
        <svg viewBox="0 0 24 24">${a.icone}</svg>${a.nome}</a>`).join('')}</nav>
    </div>`;
  el.onclick = (e) => {
    if (e.target.closest('[data-acao="sair"]')) document.getElementById('btn-sair').click();
  };
}

export default {
  titulo: 'Monitoramento',
  render,
  atualizar(motivo) { if (raiz?.isConnected && (motivo === 'config' || motivo === 'tudo')) render(raiz); },
};
