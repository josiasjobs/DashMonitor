// Menu lateral dos grupos de câmeras (árvore, como num navegador de arquivos), usado pelas telas Câmeras e
// Tela de câmeras. O grupo selecionado e o menu aberto/fechado ficam guardados no navegador, por local.
import { store } from './app.js';
import { api, esc, toast, abrirModal, fecharModal, confirmar, armazenado, armazenar } from './util.js';
import { gruposDoLocal, filtrarPorGrupo, alternarGrupo } from './grupos-cameras.js';
import { abrirModalCamera } from './modal-camera.js';

/**
 * @param {HTMLElement} container
 * @param {{ localId: number, cameras: object[], aoMudar: () => void, podeEditar: boolean }} opcoes
 *   cameras = câmeras ativas do local; aoMudar é chamado quando o grupo selecionado muda.
 */
export function criarMenuGrupos(container, { localId, cameras, aoMudar, podeEditar }) {
  const chave = `grupos-menu:${localId}`;
  const prefs = { grupo: null, aberto: true, ...armazenado(chave, {}) };
  const expandidos = new Set(); // só em memória
  let ativas = cameras;

  const grupos = () => gruposDoLocal(store.estado.grupos_camera, localId, ativas);
  const selecao = () => filtrarPorGrupo(ativas, grupos(), prefs.grupo);
  const salvar = () => armazenar(chave, prefs);

  function desenhar(novas = ativas) {
    ativas = novas;
    container.hidden = !prefs.aberto;
    const lista = grupos();
    const { grupoId } = selecao();
    container.innerHTML = `
      <div class="grupos-cab"><span>Grupos</span>
        ${podeEditar ? '<button class="tc-botao" data-novo title="Novo grupo">+</button>' : ''}</div>
      <ul class="grupos-arvore">${lista.map((g) => {
        const aberto = expandidos.has(g.id);
        return `<li data-grupo="${g.id}">
          <div class="grupos-linha ${g.id === grupoId ? 'sel' : ''}">
            <button class="tc-botao" data-expandir aria-expanded="${aberto}" title="Mostrar câmeras">${aberto ? '▾' : '▸'}</button>
            <button class="grupos-nome" data-selecionar aria-pressed="${g.id === grupoId}" title="${esc(g.nome)}">
              <span class="grupos-icone">▦</span><span class="grupos-texto">${esc(g.nome)}</span>
              <span class="mudo">${g.cameras.length}</span></button>
            ${podeEditar ? `<button class="tc-botao" data-editar title="Editar grupo">✎</button>
              <button class="tc-botao" data-excluir title="Excluir grupo">🗑</button>` : ''}
          </div>
          ${aberto ? `<ul>${g.cameras.map((c) => `<li><button class="grupos-nome" data-camera="${c.id}" title="Abrir em tela maior">
              <span class="grupos-icone">🎥</span><span class="grupos-texto">${esc(c.nome)}</span></button></li>`).join('')
              || '<li class="mudo pequeno">Sem câmeras</li>'}</ul>` : ''}
        </li>`;
      }).join('')}</ul>
      ${lista.length ? '' : '<p class="mudo pequeno grupos-vazio">Nenhum grupo criado.</p>'}`;
  }

  /** Formulário de criar/editar. As câmeras inativas que já eram do grupo são preservadas. */
  function editar(id) {
    const grupo = (store.estado.grupos_camera || []).find((g) => g.id === id);
    const marcadas = new Set(grupo?.cameras || []);
    const idsAtivas = new Set(ativas.map((c) => c.id));
    const caixa = abrirModal(`
      <form>
        <div class="modal-cab"><h2>${grupo ? 'Editar grupo' : 'Novo grupo'}</h2><button type="button" class="btn fantasma" data-fechar>✕</button></div>
        <div class="modal-corpo">
          <label>Nome <input name="nome" required maxlength="60" value="${esc(grupo?.nome || '')}"></label>
          <div class="tc-escolha">${ativas.map((c) => `<label class="grupos-opcao">
            <input type="checkbox" name="camera" value="${c.id}" ${marcadas.has(c.id) ? 'checked' : ''}> ${esc(c.nome)}</label>`).join('')
            || '<p class="mudo">Nenhuma câmera ativa neste local.</p>'}</div>
        </div>
        <div class="modal-rod"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario">Salvar</button></div>
      </form>`, { estreito: true });
    caixa.querySelector('form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = new FormData(e.target);
      const corpo = {
        local_id: localId,
        nome: f.get('nome'),
        cameras: [...[...marcadas].filter((x) => !idsAtivas.has(x)), ...f.getAll('camera').map(Number)],
      };
      try {
        await api(grupo ? `/grupos-camera/${grupo.id}` : '/grupos-camera', { metodo: grupo ? 'PUT' : 'POST', corpo });
        fecharModal();
        toast('Grupo salvo', 'ok');
      } catch (err) { toast(err.message, 'erro'); }
    });
  }

  async function excluir(id) {
    const grupo = grupos().find((g) => g.id === id);
    if (!grupo || !await confirmar(`Excluir o grupo "${grupo.nome}"? As câmeras não são apagadas.`, { botao: 'Excluir', perigo: true })) return;
    try {
      await api(`/grupos-camera/${id}`, { metodo: 'DELETE' });
    } catch (err) { toast(err.message, 'erro'); }
  }

  container.onclick = (e) => {
    const alvo = e.target.closest('button');
    if (!alvo) return;
    if (alvo.dataset.camera) return abrirModalCamera(ativas.find((c) => c.id === Number(alvo.dataset.camera)));
    if (alvo.hasAttribute('data-novo')) return editar(null);
    const id = Number(alvo.closest('[data-grupo]')?.dataset.grupo);
    if (alvo.hasAttribute('data-editar')) return editar(id);
    if (alvo.hasAttribute('data-excluir')) return excluir(id);
    if (alvo.hasAttribute('data-expandir')) {
      if (!expandidos.delete(id)) expandidos.add(id);
      return desenhar();
    }
    if (alvo.hasAttribute('data-selecionar')) {
      prefs.grupo = alternarGrupo(selecao().grupoId, id);
      salvar();
      desenhar();
      aoMudar();
    }
  };

  desenhar();
  return {
    grupoId: () => selecao().grupoId,
    cameras: () => selecao().cameras,
    desenhar,
    alternarMenu() {
      prefs.aberto = !prefs.aberto;
      salvar();
      desenhar();
    },
  };
}
