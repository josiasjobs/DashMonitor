// "/mon": atalhos para as telas de monitoramento. É a tela inicial do perfil Monitor que tem acesso às duas.
import { store } from './app.js';
import { esc } from './util.js';

const ATALHOS = [
  { tela: 'mapa', nome: 'Mapa', icone: '<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2-6-2zM9 4v14M15 6v14"/>' },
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
