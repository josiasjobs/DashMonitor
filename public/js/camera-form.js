// Cadastro de câmera (somente administradores), aberto a partir da tela "Câmeras": incluir, editar e excluir.
import { store, recarregarEstado } from './app.js';
import { api, esc, toast, abrirModal, fecharModal, confirmar } from './util.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';

export const CANTOS_CAMERA = { se: 'Superior esquerdo', sd: 'Superior direito', ie: 'Inferior esquerdo', id: 'Inferior direito' };
export const TAMANHOS_CAMERA = { p: 'Pequeno', m: 'Médio', g: 'Grande' };

export async function excluirCamera(id, aoMudar) {
  if (!(await confirmar('Excluir esta câmera? Os gatilhos dela no Painel de monitoramento também serão removidos.', { botao: 'Excluir', perigo: true }))) return;
  try {
    await api(`/cameras/${id}`, { metodo: 'DELETE' });
    toast('Excluído', 'ok');
    await recarregarEstado();
    aoMudar();
  } catch (err) { toast(err.message, 'erro'); }
}

export async function formCamera(id, aoMudar) {
  let c = { local_id: store.localAtual(), nome: '', url: '', usuario: '', ativo: true, ordem: 0, tem_senha: false, gatilhos: [] };
  if (id) {
    try { c = await api(`/cameras/${id}`); } catch (err) { return toast(err.message, 'erro'); }
  }
  const oculto = store.estado.locais.length < 2 ? 'hidden' : ''; // com um só local não há o que escolher
  const localDoForm = (f) => (id ? c.local_id : Number(f.local_id.value));
  let video = null;
  const pararTeste = () => { video?.fechar(); video = null; };

  const caixa = abrirModal(`<form>
    <div class="modal-cab"><h2>${id ? 'Editar câmera' : 'Nova câmera'}</h2><button type="button" class="btn fantasma" data-fechar>✕</button></div>
    <div class="modal-corpo">
    <div class="grade-form">
      ${id ? `<label ${oculto}>Local <input value="${esc(store.local(c.local_id)?.nome || '')}" disabled></label>`
        : `<label ${oculto}>Local <select name="local_id">${store.estado.locais.map((s) => `<option value="${s.id}" ${s.id === c.local_id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></label>`}
      <label>Nome <input name="nome" value="${esc(c.nome)}" required placeholder="Ex.: Portão principal"></label>
      <label>Situação <select name="ativo"><option value="1" ${c.ativo ? 'selected' : ''}>Ativa</option><option value="0" ${c.ativo ? '' : 'selected'}>Desativada</option></select></label>
      <label>Ordem <input name="ordem" type="number" step="1" value="${c.ordem ?? 0}" title="Ordem na grade da tela Câmeras"></label>
    </div>
    <label>URL RTSP <input name="url" value="${esc(c.url)}" required class="mono" placeholder="rtsp://192.168.1.20:554/Streaming/Channels/102"></label>
    <p class="mudo pequeno" style="margin:-6px 0 0">Use a URL do <b>substream</b> da câmera (resolução menor) — ex.: rtsp://192.168.1.20:554/Streaming/Channels/102.
      Não coloque usuário e senha na URL; use os campos abaixo.</p>
    <div class="grade-form">
      <label>Usuário <input name="usuario" value="${esc(c.usuario || '')}" autocomplete="off"></label>
      <label>Senha <input name="senha" type="password" autocomplete="new-password" placeholder="${c.tem_senha ? 'mantida' : ''}"></label>
    </div>
    <div class="barra"><button type="button" class="btn" data-testar-camera>Testar</button><span class="mudo pequeno" id="teste-camera"></span></div>
    <div id="preview-camera" style="max-width:480px" hidden></div>
    <div>
      <h3 style="margin-bottom:4px">Acionada por (Painel de monitoramento)</h3>
      ${acionadaPor(c.gatilhos || [])}
      <p class="mudo pequeno" style="margin:6px 0 0">Para escolher quais entradas ou saídas abrem esta câmera, use o botão 📷 na linha do ponto
        em <b>Configurações › Dispositivos (CLP) › Editar</b>.</p>
    </div>
    <p class="erro" id="form-erro"></p></div>
    <div class="modal-rod"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit">Salvar</button></div>
  </form>`);
  const form = caixa.querySelector('form');
  // ao fechar o modal (✕, Esc, clique fora ou salvar) o conteúdo é apagado: encerra o vídeo de teste
  const obs = new MutationObserver(() => { if (!caixa.contains(form)) { pararTeste(); obs.disconnect(); } });
  obs.observe(caixa, { childList: true });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target;
    const btn = f.querySelector('[type=submit]');
    const dados = {
      local_id: localDoForm(f), nome: f.nome.value, url: f.url.value.trim(), usuario: f.usuario.value.trim(), senha: f.senha.value,
      ativo: f.ativo.value === '1', ordem: Number(f.ordem.value) || 0,
    };
    btn.disabled = true;
    pararTeste();
    try {
      await api(id ? `/cameras/${id}` : '/cameras', { metodo: id ? 'PUT' : 'POST', corpo: dados });
      fecharModal();
      toast('Salvo com sucesso', 'ok');
      await recarregarEstado();
      aoMudar();
    } catch (err) {
      caixa.querySelector('#form-erro').textContent = err.message;
    } finally { btn.disabled = false; }
  });

  let alterado = false;
  form.addEventListener('input', (e) => { if (['url', 'usuario', 'senha'].includes(e.target.name)) alterado = true; });
  caixa.querySelector('[data-testar-camera]').addEventListener('click', () => {
    const aviso = caixa.querySelector('#teste-camera');
    const preview = caixa.querySelector('#preview-camera');
    if (!id) { aviso.textContent = 'Salve a câmera para testar.'; return; }
    aviso.textContent = alterado ? 'Salve para testar com os dados novos (mostrando os dados salvos).' : '';
    pararTeste();
    preview.hidden = false;
    preview.innerHTML = htmlQuadro();
    video = ligarQuadro(preview.querySelector('.camera-quadro'), id);
  });
}

/** Lista (só leitura) dos pontos que abrem a câmera: "CLP Guarita · I1 — Portão · superior esquerdo, médio". */
function acionadaPor(gatilhos) {
  if (!gatilhos.length) return '<p class="mudo pequeno" style="margin:0">Nenhum ponto abre esta câmera.</p>';
  return `<ul class="pequeno" style="margin:0;padding-left:18px">${gatilhos.map((g) => {
    const p = store.estado.pontos.find((x) => x.id === g.ponto_id);
    const d = p && store.dispositivo(p.dispositivo_id);
    const ponto = p ? `${d?.nome || 'CLP'} · ${p.tipo_io}${p.numero}${p.nome ? ` — ${p.nome}` : ''}` : `Ponto #${g.ponto_id}`;
    return `<li>${esc(ponto)} <span class="mudo">· ${g.quando === 'desligado' ? 'quando desligado' : 'quando ligado'}, ${CANTOS_CAMERA[g.canto].toLowerCase()}, ${TAMANHOS_CAMERA[g.tamanho].toLowerCase()}${g.manter_s ? `, mantém ${g.manter_s} s` : ''}</span></li>`;
  }).join('')}</ul>`;
}
