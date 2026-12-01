// Tela "Configurações" (somente administradores): salões, edifícios, CLPs LOGO! e usuários.
import { store, recarregarEstado } from './app.js';
import { api, esc, toast, abrirModal, fecharModal, confirmar, NOMES_CATEGORIA, CATEGORIAS, icone, dataHora, formatarValor } from './util.js';
import { LISTA_ICONES } from './icones.js';
import { ligarQuadro, htmlQuadro } from './camera-video.js';

let raiz;
let aba = 'dispositivos';

const TIPOS_EDIFICIO = {
  guarita: 'Guarita', auditorio: 'Auditório', escritorio: 'Escritórios', galpao: 'Galpão', caixa_agua: "Caixa d'água",
  casa_maquinas: 'Casa de máquinas', estacionamento: 'Estacionamento', refeitorio: 'Refeitório', outro: 'Outro',
};

// Modelos usados no projeto (CPU com display + Ethernet). O campo aceita outro texto livre.
const MODELOS = [
  'LOGO! 12/24RCE (6ED1052-1MD08-0BA2)',
  'LOGO! 24RCE (6ED1052-1HB08-0BA2)',
  'LOGO! 230RCE (6ED1052-1FB08-0BA2)',
];

// Comportamento do marcador no mapa quando o ponto está ligado (campo "comportamento" da categoria)
const COMPORTAMENTOS = {
  nenhum: 'Nenhuma', girar: 'Girar (motor, bomba, ventilador)', tremer: 'Tremer (sirene)',
  acender: 'Acender, amarelo brilhante (iluminação)', pulsar: 'Onda mais rápida (presença)',
};

function render(el) {
  raiz = el;
  el.innerHTML = `
    <div class="abas">
      ${[['dispositivos', 'Dispositivos (CLP)'], ['edificios', 'Edifícios'], ['saloes', 'Salões'], ['cameras', 'Câmeras'], ['categorias', 'Categorias'], ['usuarios', 'Usuários'], ['backup', 'Backup']]
        .map(([k, v]) => `<button data-aba="${k}" class="${aba === k ? 'ativo' : ''}">${v}</button>`).join('')}
    </div>
    <div id="aba"></div>`;
  el.onclick = aoClicar;
  el.onchange = aoEscolherBackup;
  desenharAba();
}

function desenharAba() {
  const el = raiz.querySelector('#aba');
  if (aba === 'saloes') el.innerHTML = abaSaloes();
  else if (aba === 'edificios') el.innerHTML = abaEdificios();
  else if (aba === 'dispositivos') el.innerHTML = abaDispositivos();
  else if (aba === 'backup') el.innerHTML = abaBackup();
  else if (aba === 'categorias') el.innerHTML = abaCategorias();
  else if (aba === 'cameras') el.innerHTML = abaCameras();
  else { el.innerHTML = '<div class="cartao vazio">Carregando…</div>'; abaUsuarios().then((h) => { el.innerHTML = h; }); }
}

const cartao = (titulo, botao, corpo) => `<div class="cartao"><div class="cartao-topo"><h2>${titulo}</h2>${botao}</div>${corpo}</div>`;

function abaSaloes() {
  const s = store.estado.saloes;
  return cartao('Salões de Assembleia', '<button class="btn primario" data-novo="salao">+ Novo salão</button>', s.length ? `
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>Endereço</th><th>Edifícios</th><th>Mapa</th><th>Monitoramento</th><th></th></tr></thead><tbody>
    ${s.map((x) => `<tr><td>${esc(x.nome)}</td><td>${esc(x.endereco || '')}</td><td>${store.edificiosDo(x.id).length}</td>
      <td>${x.imagem_mapa ? '✔' : '<span class="mudo">—</span>'}</td>
      <td>${x.ativo ? '<span class="badge on">Ativo</span>' : '<span class="badge ina">Desativado</span>'}</td>
      <td style="text-align:right;white-space:nowrap">
      <button class="btn pequeno" data-ativo-salao="${x.id}:${x.ativo ? 0 : 1}">${x.ativo ? 'Desativar' : 'Ativar'}</button>
      <button class="btn pequeno" data-editar="salao:${x.id}">Editar</button>
      <button class="btn pequeno perigo" data-excluir="salao:${x.id}">Excluir</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="vazio">Nenhum salão cadastrado.</div>');
}

function abaEdificios() {
  const e = store.estado.edificios;
  const botao = store.estado.saloes.length ? '<button class="btn primario" data-novo="edificio">+ Novo edifício</button>' : '<span class="mudo pequeno">Cadastre um salão primeiro</span>';
  return cartao('Edifícios / locais', botao, e.length ? `
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>Tipo</th><th>Salão</th><th>CLPs</th><th></th></tr></thead><tbody>
    ${e.map((x) => `<tr><td>${esc(x.nome)}</td><td>${TIPOS_EDIFICIO[x.tipo] || esc(x.tipo)}</td><td>${esc(store.salao(x.salao_id)?.nome)}</td>
      <td>${store.dispositivosDo(x.id).length}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="edificio:${x.id}">Editar</button>
      <button class="btn pequeno perigo" data-excluir="edificio:${x.id}">Excluir</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="vazio">Nenhum edifício cadastrado.</div>');
}

function abaDispositivos() {
  const d = store.estado.dispositivos;
  const botao = store.estado.edificios.length ? '<button class="btn primario" data-novo="dispositivo">+ Adicionar dispositivo</button>' : '<span class="mudo pequeno">Cadastre um edifício primeiro</span>';
  return cartao('Dispositivos (CLP Siemens LOGO!)', botao, d.length ? `
    <div class="tabela-wrap"><table><thead><tr><th>Dispositivo</th><th>Local</th><th>Conexão</th><th>Monitorados</th><th>Status</th><th></th></tr></thead><tbody>
    ${d.map((x) => {
      const ed = store.edificio(x.edificio_id);
      const mon = store.pontosDo(x.id).map((p) => `${p.tipo_io}${p.numero}`).join(' ');
      return `<tr><td><strong>${esc(x.nome)}</strong><div class="mudo pequeno">${esc(x.modelo)}</div></td>
        <td>${esc(ed?.nome)}<div class="mudo pequeno">${esc(store.salao(ed?.salao_id)?.nome)}</div></td>
        <td class="mono pequeno">${esc(x.ip)}:${x.porta}<div class="mudo">unit ${x.unit_id} · ${x.intervalo_ms} ms</div></td>
        <td class="mono pequeno">${mon || '<span class="mudo">nenhum</span>'}</td>
        <td>${!x.ativo ? '<span class="badge ina">Desativado</span>'
          : !x.monitorando ? '<span class="badge ina" title="O monitoramento do salão está desativado">Salão desativado</span>' : x.online ? '<span class="badge on">Online</span>' : `<span class="badge off" title="${esc(x.ultimo_erro || '')}">Offline</span>`}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-grupos="${x.id}" title="Grupos de gráficos: card duplo na Tela do mapa com o histórico de até 3 entradas analógicas">Grupos${(store.estado.grupos || []).filter((g) => g.dispositivo_id === x.id).length ? ` (${(store.estado.grupos || []).filter((g) => g.dispositivo_id === x.id).length})` : ''}</button>
        <button class="btn pequeno" data-editar="dispositivo:${x.id}">Editar</button>
        <button class="btn pequeno perigo" data-excluir="dispositivo:${x.id}">Excluir</button></td></tr>`;
    }).join('')}
    </tbody></table></div>` : '<div class="vazio">Nenhum dispositivo cadastrado.</div>');
}

function abaCameras() {
  const lista = store.estado.cameras || [];
  const botao = store.estado.saloes.length ? '<button class="btn primario" data-novo="camera">+ Nova câmera</button>' : '<span class="mudo pequeno">Cadastre um salão primeiro</span>';
  const gatilhos = (id) => (store.estado.camera_gatilhos || []).filter((g) => g.camera_id === id).length;
  return cartao('Câmeras IP (RTSP)', botao, `
    <p class="mudo pequeno" style="margin-top:-6px">Somente visualização. As câmeras aparecem na tela <b>Câmeras</b> e podem abrir sozinhas na
      <b>Tela do mapa</b> enquanto um ponto (entrada ou saída) estiver ligado — configure isso no botão 📷 da linha do ponto,
      ao editar o dispositivo (CLP).</p>
    ${lista.length ? `<div class="tabela-wrap"><table><thead><tr><th>Câmera</th><th>Salão</th><th>URL RTSP</th><th>Gatilhos</th><th>Status</th><th></th></tr></thead><tbody>
    ${lista.map((c) => `<tr><td><strong>${esc(c.nome)}</strong></td><td>${esc(store.salao(c.salao_id)?.nome || '')}</td>
      <td class="mono pequeno">${esc(c.url)}${c.tem_senha ? ' <span class="mudo" title="Com usuário e senha">🔒</span>' : ''}</td>
      <td>${gatilhos(c.id) || '<span class="mudo">—</span>'}</td>
      <td>${c.ativo ? '<span class="badge on">Ativa</span>' : '<span class="badge ina">Desativada</span>'}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="camera:${c.id}">Editar</button>
      <button class="btn pequeno perigo" data-excluir="camera:${c.id}">Excluir</button></td></tr>`).join('')}
    </tbody></table></div>` : '<div class="vazio">Nenhuma câmera cadastrada.</div>'}`);
}

function abaCategorias() {
  const usos = (chave) => store.estado.pontos.filter((p) => p.categoria === chave).length;
  const lista = Object.values(CATEGORIAS);
  return cartao('Categorias dos sensores', '<button class="btn primario" data-novo="categoria">+ Nova categoria</button>', `
    <p class="mudo pequeno" style="margin-top:-6px">A categoria define o <b>nome</b>, o <b>ícone</b> e a <b>animação no mapa</b> de um sensor.
      Escolha a categoria de cada sensor ao editar um dispositivo.</p>
    <div class="tabela-wrap"><table><thead><tr><th>Ícone</th><th>Nome</th><th>Animação no mapa</th><th>Texto sugerido (ligado / desligado)</th><th>Sensores</th><th></th></tr></thead><tbody>
    ${lista.map((c) => `<tr><td><span class="cat-ic">${icone(c.chave)}</span></td><td>${esc(c.nome)}</td>
      <td class="pequeno">${esc(COMPORTAMENTOS[c.comportamento] || c.comportamento)}</td>
      <td class="pequeno">${esc(c.texto_ligado)} / ${esc(c.texto_desligado)}</td><td>${usos(c.chave)}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="categoria:${c.id}">Editar</button>
      ${c.chave === 'generico' ? '' : `<button class="btn pequeno perigo" data-excluir="categoria:${c.id}">Excluir</button>`}</td></tr>`).join('')}
    </tbody></table></div>`);
}

function formCategoria(c) {
  const id = c?.id;
  c = c || { icone: 'generico', comportamento: 'nenhum', texto_ligado: 'Ligado', texto_desligado: 'Desligado' };
  const caixa = modalForm(id ? 'Editar categoria' : 'Nova categoria', `
    <label>Nome da categoria <input name="nome" value="${esc(c.nome || '')}" required maxlength="40" placeholder="Ex.: Extintor, Portão automático"></label>
    <div><div class="mudo pequeno" style="margin-bottom:6px">Ícone (clique para escolher)</div>
      <div class="grade-icones">${LISTA_ICONES.map((i) => `<button type="button" class="icone-op ${i.chave === c.icone ? 'sel' : ''}" data-icone="${esc(i.chave)}" title="${esc(i.nome)}">${i.svg}</button>`).join('')}</div>
      <input type="hidden" name="icone" value="${esc(c.icone)}"></div>
    <label>Animação no mapa quando o sensor está ligado
      <select name="comportamento">${Object.entries(COMPORTAMENTOS).map(([k, v]) => `<option value="${k}" ${k === c.comportamento ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <div class="grade-form">
      <label>Texto sugerido: ligado <input name="texto_ligado" value="${esc(c.texto_ligado)}" maxlength="40"></label>
      <label>Texto sugerido: desligado <input name="texto_desligado" value="${esc(c.texto_desligado)}" maxlength="40"></label>
    </div>
    <p class="mudo pequeno" style="margin:0">Os textos sugeridos são preenchidos automaticamente quando você escolhe esta categoria para um sensor.</p>`,
  async (f) => {
    const corpo = { nome: f.nome.value, icone: f.icone.value, comportamento: f.comportamento.value,
      texto_ligado: f.texto_ligado.value, texto_desligado: f.texto_desligado.value };
    await api(id ? `/categorias/${id}` : '/categorias', { metodo: id ? 'PUT' : 'POST', corpo });
  }, { estreito: false });
  caixa.querySelector('.grade-icones').addEventListener('click', (e) => {
    const b = e.target.closest('[data-icone]');
    if (!b) return;
    caixa.querySelector('[name=icone]').value = b.dataset.icone;
    caixa.querySelectorAll('.icone-op').forEach((x) => x.classList.toggle('sel', x === b));
  });
}

function abaBackup() {
  return cartao('Backup das configurações', '', `
    <p>O backup é um arquivo <span class="mono">.json</span> com o cadastro completo: <b>salões, edifícios, CLPs, pontos, comandos de rede, câmeras (com usuário e senha) e imagens dos mapas</b>.
    Usuários e histórico de eventos <b>não</b> entram.</p>
    <p class="mudo pequeno">Para migrar para outro computador: instale o DashMonitor lá, entre como administrador e restaure o arquivo.</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">
      <a class="btn primario" href="/api/backup" download style="text-decoration:none">Baixar backup</a>
      <button class="btn perigo" data-backup="restaurar">Restaurar backup…</button>
      <input type="file" id="arquivo-backup" accept=".json,application/json" hidden>
    </div>
    <p class="mudo pequeno" style="margin-top:12px">Restaurar <b>substitui</b> todo o cadastro atual pelo conteúdo do arquivo.
    O histórico de eventos dos CLPs que continuarem existindo é mantido.</p>`);
}

async function aoEscolherBackup(e) {
  if (e.target.id !== 'arquivo-backup') return;
  const arquivo = e.target.files[0];
  e.target.value = '';
  if (!arquivo) return;
  if (!(await confirmar(`Restaurar "${arquivo.name}"? Todo o cadastro atual (salões, edifícios, CLPs, pontos, comandos, câmeras e mapas) `
    + 'será substituído pelo conteúdo do arquivo. Faça um backup antes se tiver dúvida.', { botao: 'Restaurar', perigo: true }))) return;
  const formData = new FormData();
  formData.append('arquivo', arquivo);
  try {
    const { resumo } = await api('/backup/restaurar', { metodo: 'POST', formData });
    toast(`Backup restaurado: ${resumo.saloes} salão(ões), ${resumo.edificios} edifício(s), ${resumo.dispositivos} CLP(s), ${resumo.pontos} ponto(s)`, 'ok', 8000);
    await recarregarEstado();
  } catch (err) { toast(err.message, 'erro', 8000); }
}

async function abaUsuarios() {
  let lista = [];
  try { lista = await api('/usuarios'); } catch (err) { toast(err.message, 'erro'); }
  return cartao('Usuários', '<button class="btn primario" data-novo="usuario">+ Novo usuário</button>', `
    <p class="mudo pequeno" style="margin-top:-6px"><b>Administrador</b>: tudo · <b>Operador</b>: comandar saídas e reconhecer alarmes · <b>Visualizador</b>: acessa somente a Tela do mapa (sem menus)</p>
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Perfil</th><th>Criado em</th><th></th></tr></thead><tbody>
    ${lista.map((u) => `<tr data-usuario='${esc(JSON.stringify(u))}'><td>${esc(u.nome)}</td><td class="mono">${esc(u.login)}</td><td>${esc(u.papel)}</td>
      <td class="pequeno">${dataHora(u.criado_em)}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="usuario:${u.id}">Editar</button>
      ${u.id !== store.usuario.id ? `<button class="btn pequeno perigo" data-excluir="usuario:${u.id}">Excluir</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`);
}

// ------------------------------------------------------------------ ações
async function aoClicar(e) {
  const b = e.target.closest('[data-aba],[data-novo],[data-editar],[data-excluir],[data-ativo-salao],[data-backup],[data-grupos]');
  if (!b) return;
  if (b.dataset.grupos) return abrirGrupos(Number(b.dataset.grupos));
  if (b.dataset.backup) return raiz.querySelector('#arquivo-backup').click();
  if (b.dataset.ativoSalao) {
    const [id, valor] = b.dataset.ativoSalao.split(':').map(Number);
    const nome = store.salao(id)?.nome;
    if (!valor && !(await confirmar(`Desativar o monitoramento de "${nome}"? A coleta de todos os CLPs deste salão será parada `
      + '(sem leituras, alarmes ou comandos). O cadastro, o mapa e o histórico são mantidos.', { botao: 'Desativar', perigo: true }))) return;
    try {
      await api(`/saloes/${id}/ativo`, { metodo: 'PUT', corpo: { ativo: !!valor } });
      toast(valor ? 'Monitoramento ativado' : 'Monitoramento desativado', 'ok');
      await recarregarEstado();
      desenharAba();
    } catch (err) { toast(err.message, 'erro'); }
    return;
  }
  if (b.dataset.aba) {
    aba = b.dataset.aba;
    raiz.querySelectorAll('.abas button').forEach((x) => x.classList.toggle('ativo', x.dataset.aba === aba));
    return desenharAba();
  }
  if (b.dataset.novo) return abrirFormulario(b.dataset.novo, null);
  if (b.dataset.editar) {
    const [tipo, id] = b.dataset.editar.split(':');
    let item;
    if (tipo === 'usuario') item = JSON.parse(b.closest('tr').dataset.usuario);
    if (tipo === 'categoria') item = store.estado.categorias.find((c) => c.id === Number(id));
    return abrirFormulario(tipo, Number(id), item);
  }
  if (b.dataset.excluir) {
    const [tipo, id] = b.dataset.excluir.split(':');
    const avisos = {
      salao: 'Excluir este salão? Todos os edifícios, CLPs, pontos e o histórico de eventos dele serão apagados.',
      edificio: 'Excluir este edifício? Os CLPs, pontos e o histórico dele serão apagados.',
      dispositivo: 'Excluir este dispositivo? Os pontos e o histórico dele serão apagados.',
      usuario: 'Excluir este usuário?',
      categoria: avisoExcluirCategoria(Number(id)),
      camera: 'Excluir esta câmera? Os gatilhos dela na Tela do mapa também serão removidos.',
    };
    if (!(await confirmar(avisos[tipo], { botao: 'Excluir', perigo: true }))) return;
    const rota = { salao: 'saloes', edificio: 'edificios', dispositivo: 'dispositivos', usuario: 'usuarios', categoria: 'categorias', camera: 'cameras' }[tipo];
    try {
      await api(`/${rota}/${id}`, { metodo: 'DELETE' });
      toast('Excluído', 'ok');
      await recarregarEstado();
      desenharAba();
    } catch (err) { toast(err.message, 'erro'); }
  }
}

function avisoExcluirCategoria(id) {
  const c = store.estado.categorias.find((x) => x.id === id);
  const n = c ? store.estado.pontos.filter((p) => p.categoria === c.chave).length : 0;
  return `Excluir a categoria "${c?.nome ?? ''}"?${n ? ` ${n} sensor(es) que a usam passarão para a categoria "Genérico".` : ''}`;
}

function abrirFormulario(tipo, id, item) {
  if (tipo === 'categoria') return formCategoria(item);
  if (tipo === 'salao') return formSalao(id);
  if (tipo === 'edificio') return formEdificio(id);
  if (tipo === 'dispositivo') return formDispositivo(id);
  if (tipo === 'usuario') return formUsuario(item);
  if (tipo === 'camera') return formCamera(id);
}

function modalForm(titulo, corpo, aoSalvar, { estreito = true, largo = false } = {}) {
  const c = abrirModal(`<form novalidate>
    <div class="modal-cab"><h2>${titulo}</h2><button type="button" class="btn fantasma" data-fechar>✕</button></div>
    <div class="modal-corpo">${corpo}<p class="erro" id="form-erro"></p></div>
    <div class="modal-rod"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit">Salvar</button></div>
  </form>`, { estreito, largo });
  const form = c.querySelector('form');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = form.querySelector('[type=submit]');
    btn.disabled = true;
    try {
      await aoSalvar(form);
      fecharModal();
      toast('Salvo com sucesso', 'ok');
      await recarregarEstado();
      if (raiz?.isConnected) desenharAba();
    } catch (err) {
      c.querySelector('#form-erro').textContent = err.message;
    } finally { btn.disabled = false; }
  });
  return c;
}

function formSalao(id) {
  const s = id ? store.salao(id) : {};
  modalForm(id ? 'Editar salão' : 'Novo salão', `
    <label>Nome do salão <input name="nome" value="${esc(s.nome || '')}" required placeholder="Ex.: Salão de Assembleias de ..."></label>
    <label>Endereço <input name="endereco" value="${esc(s.endereco || '')}"></label>
    <p class="mudo pequeno" style="margin:0">A imagem de satélite / planta é carregada na tela <b>Mapa</b>.</p>`,
  async (f) => {
    const corpo = { nome: f.nome.value, endereco: f.endereco.value };
    const r = await api(id ? `/saloes/${id}` : '/saloes', { metodo: id ? 'PUT' : 'POST', corpo });
    if (!id) store.definirSalao(r.id);
  });
}

function formEdificio(id) {
  const e = id ? store.edificio(id) : { salao_id: store.salaoAtual(), tipo: 'outro' };
  modalForm(id ? 'Editar edifício' : 'Novo edifício', `
    <label>Salão <select name="salao_id">${store.estado.saloes.map((s) => `<option value="${s.id}" ${s.id === e.salao_id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></label>
    <label>Nome do edifício / local <input name="nome" value="${esc(e.nome || '')}" required placeholder="Ex.: Guarita, Auditório, Caixa d'água"></label>
    <label>Tipo <select name="tipo">${Object.entries(TIPOS_EDIFICIO).map(([k, v]) => `<option value="${k}" ${k === e.tipo ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    <label>Descrição <textarea name="descricao" rows="2">${esc(e.descricao || '')}</textarea></label>`,
  async (f) => {
    const corpo = { salao_id: Number(f.salao_id.value), nome: f.nome.value, tipo: f.tipo.value, descricao: f.descricao.value };
    await api(id ? `/edificios/${id}` : '/edificios', { metodo: id ? 'PUT' : 'POST', corpo });
  });
}

function formUsuario(u) {
  const id = u?.id;
  u = u || { papel: 'operador' };
  modalForm(id ? 'Editar usuário' : 'Novo usuário', `
    <label>Nome <input name="nome" value="${esc(u.nome || '')}" required></label>
    <label>Login <input name="login" value="${esc(u.login || '')}" required autocomplete="off"></label>
    <label>Perfil <select name="papel">${['admin', 'operador', 'visualizador'].map((p) => `<option ${p === u.papel ? 'selected' : ''}>${p}</option>`).join('')}</select></label>
    <label>${id ? 'Nova senha (deixe em branco para manter)' : 'Senha'} <input name="senha" type="password" autocomplete="new-password" ${id ? '' : 'required'}></label>`,
  async (f) => {
    const corpo = { nome: f.nome.value, login: f.login.value, papel: f.papel.value, senha: f.senha.value || undefined };
    await api(id ? `/usuarios/${id}` : '/usuarios', { metodo: id ? 'PUT' : 'POST', corpo });
  });
}

// ------------------------------------------------------------------ formulário do CLP
async function formDispositivo(id) {
  let d = {
    nome: '', modelo: MODELOS[0], ip: '', porta: 502, unit_id: 1, intervalo_ms: 1000, ativo: true, expansoes: 0, pontos: [], comandos: [],
    edificio_id: store.edificiosDo(store.salaoAtual())[0]?.id ?? store.estado.edificios[0]?.id,
  };
  if (id) {
    try { d = await api(`/dispositivos/${id}`); } catch (err) { return toast(err.message, 'erro'); }
    // câmeras que cada ponto abre na Tela do mapa (configuradas pelo botão 📷 da linha)
    d.pontos = d.pontos.map((p) => ({ ...p, gatilhos: (store.estado.camera_gatilhos || []).filter((g) => g.ponto_id === p.id)
      .map(({ camera_id, canto, tamanho, manter_s, quando }) => ({ camera_id, canto, tamanho, manter_s, quando })) }));
  }

  const opcoesEdificio = store.estado.saloes.map((s) => `<optgroup label="${esc(s.nome)}">${store.edificiosDo(s.id)
    .map((e) => `<option value="${e.id}" ${e.id === d.edificio_id ? 'selected' : ''}>${esc(e.nome)}</option>`).join('')}</optgroup>`).join('');

  const c = modalForm(id ? `Editar dispositivo — ${esc(d.nome)}` : 'Adicionar dispositivo', `
    <div class="grade-form">
      <label>Nome do dispositivo <input name="nome" value="${esc(d.nome)}" required placeholder="Ex.: LOGO Guarita"></label>
      <label>Local (edifício) <select name="edificio_id">${opcoesEdificio}</select></label>
      <label>Modelo (CPU) <input name="modelo" value="${esc(d.modelo)}" list="modelos"><datalist id="modelos">
        ${MODELOS.map((m) => `<option>${esc(m)}</option>`).join('')}</datalist></label>
      <label title="Módulo DM8 12/24R 6ED1055-1MB00-0BA2: +4 entradas e +4 saídas cada">Módulos de expansão DM8 (4E/4S)
        <select name="expansoes">${[0, 1, 2, 3, 4].map((n) => `<option value="${n}" ${n === d.expansoes ? 'selected' : ''}>${n === 0
          ? 'Nenhum (I1–I8, Q1–Q4)' : `${n} módulo(s) (I1–I${8 + 4 * n}, Q1–Q${4 + 4 * n})`}</option>`).join('')}</select></label>
      <label>IP de conexão <input name="ip" value="${esc(d.ip)}" required placeholder="192.168.0.10" class="mono"></label>
      <label>Porta Modbus <input name="porta" type="number" min="1" max="65535" value="${d.porta}"></label>
      <label>Unit ID <input name="unit_id" type="number" min="0" max="255" value="${d.unit_id}"></label>
      <label>Intervalo de leitura (ms) <input name="intervalo_ms" type="number" min="200" step="100" value="${d.intervalo_ms}"></label>
      <label>Situação <select name="ativo"><option value="1" ${d.ativo ? 'selected' : ''}>Ativo (coletando)</option><option value="0" ${d.ativo ? '' : 'selected'}>Desativado</option></select></label>
    </div>
    <div class="barra"><button type="button" class="btn" data-testar>Testar conexão</button><span id="teste" class="pequeno"></span></div>
    <div>
      <h3 style="margin-bottom:4px">Entradas e saídas</h3>
      <p class="mudo pequeno" style="margin:0 0 8px">Marque quais I/O serão monitorados. Somente os marcados terão status gravado no PostgreSQL, aparecerão no painel/mapa e gerarão eventos.
        <b>Card</b>: mostra o status em um card lateral da Tela do mapa (até 8 por salão; o lado é escolhido automaticamente e pode ser trocado na própria tela).</p>
      <div class="tabela-wrap"><table class="io-tabela">
        <thead><tr><th title="Monitorar">Mon.</th><th>I/O</th><th>Nome / função</th><th>Categoria</th><th title="Inverter lógica (contato NF)">Inv.</th><th>Alarme</th><th title="Crítico: em alarme, mostra um banner e uma faixa vermelha piscando em volta do mapa">Crít.</th><th>Texto ligado</th><th>Texto desligado</th><th title="Permitir comando remoto">Cmd.</th><th title="Exibir o status em um card lateral da Tela do mapa (máx. 8 por salão: 4 à esquerda e 4 à direita)">Card</th></tr></thead>
        <tbody>${linhasIO(d.expansoes, d.pontos)}</tbody></table></div>
    </div>
    <div>
      <h3 style="margin-bottom:4px">Entradas analógicas (AI)</h3>
      <p class="mudo pequeno" style="margin:0 0 8px">Sensores com sinal analógico (0–10 V), como temperatura (PT100) e nível. O app lê o valor bruto da entrada
        e calcula <b>bruto × ganho + offset</b>: copie <b>Gain</b> e <b>Offset</b> do bloco analógico no LOGO!Soft Comfort (ex.: boiler 0,12 e −20).
        Os limites geram alarme; a <b>histerese</b> evita que o alarme liga/desliga quando o valor oscila perto do limite.
        A <b>escala mín./máx.</b> (opcional) é a faixa real da grandeza, ex.: 0 a 100 m³; quando todos os pontos de um grupo de gráficos a têm, o card da Tela do mapa mostra o nível atual em tubos verticais em vez do histórico.
        O valor lido aparece ao lado do endereço (bruto → convertido).</p>
      <div class="tabela-wrap"><table class="io-tabela">
        <thead><tr><th title="Monitorar">Mon.</th><th>AI</th><th>Nome / função</th><th>Categoria</th><th title="Gain do bloco analógico">Ganho</th><th title="Offset do bloco analógico">Offset</th><th>Unid.</th><th title="Casas decimais (0–4)">Casas</th><th title="Valor mínimo real da grandeza (base do indicador de nível vertical na Tela do mapa, nos grupos de gráficos). Preencha junto com a escala máxima">Escala mín.</th><th title="Valor máximo real da grandeza (topo do indicador de nível). Preencha junto com a escala mínima">Escala máx.</th><th title="Alarme quando o valor ficar menor ou igual a este limite">Alarme abaixo de</th><th title="Alarme quando o valor ficar maior ou igual a este limite">Alarme acima de</th><th title="Quanto o valor precisa voltar do limite para o alarme normalizar">Histerese</th><th title="Crítico: em alarme, mostra um banner e uma faixa vermelha piscando em volta do mapa">Crít.</th><th title="Exibir o valor em um card lateral da Tela do mapa">Card</th></tr></thead>
        <tbody id="analogicas">${linhasAI(d.pontos)}</tbody></table></div>
    </div>
    <div>
      <h3 style="margin-bottom:4px">Comandos de rede (entradas NI)</h3>
      <p class="mudo pequeno" style="margin:0 0 8px">Botões que escrevem um bit no CLP — use para acionar uma <b>entrada de rede NI</b> do programa
        (ex.: abrir o portão). No LOGO!Soft Comfort, veja nas propriedades do bloco NI o <b>endereço VM</b> ligado a ele (ex.: <span class="mono">V0.0</span>)
        e marque "Permitir acesso Modbus". Também aceita flags <span class="mono">M1</span>–<span class="mono">M64</span>.
        Com <b>pulso</b> o botão é "Acionar" (liga e desliga sozinho); sem pulso, Ligar/Desligar.</p>
      <div class="tabela-wrap"><table class="io-tabela">
        <thead><tr><th>Nome do botão</th><th title="Número do bloco NI no programa (só referência)">NI</th><th>Endereço VM / M</th><th title="Vazio = Ligar/Desligar mantido">Pulso (s)</th><th></th></tr></thead>
        <tbody id="comandos">${(d.comandos || []).map(linhaComando).join('')}</tbody></table></div>
      <button type="button" class="btn pequeno" data-novo-comando style="margin-top:8px">+ Adicionar comando</button>
    </div>`,
  async (f) => {
    const pontos = [...lerLinhasIO(f), ...lerLinhasAI(f)];
    const corpo = {
      // as linhas de I/O também têm campos "nome": f.nome seria uma lista, então busca o do cabeçalho
      nome: f.querySelector('.grade-form [name=nome]').value, edificio_id: Number(f.edificio_id.value), modelo: f.modelo.value, ip: f.ip.value.trim(),
      porta: Number(f.porta.value), unit_id: Number(f.unit_id.value), intervalo_ms: Number(f.intervalo_ms.value),
      expansoes: Number(f.expansoes.value), ativo: f.ativo.value === '1', pontos, comandos: lerComandos(f),
    };
    await api(id ? `/dispositivos/${id}` : '/dispositivos', { metodo: id ? 'PUT' : 'POST', corpo });
  }, { estreito: false, largo: true }); // tabelas de I/O e AI largas: usa quase toda a tela

  c.querySelector('[data-novo-comando]').addEventListener('click', () => {
    const tb = c.querySelector('#comandos');
    tb.insertAdjacentHTML('beforeend', linhaComando({ pulso_ms: 1000 }));
    tb.lastElementChild.querySelector('[name=cmd_nome]').focus();
  });
  c.querySelector('#comandos').addEventListener('click', (e) => {
    if (e.target.closest('[data-remover-comando]')) e.target.closest('tr').remove();
  });

  // Ao alterar o número de módulos de expansão, refaz a tabela preservando o que já foi preenchido
  c.querySelector('[name=expansoes]').addEventListener('change', (e) => {
    const atuais = lerLinhasIO(c);
    c.querySelector('.io-tabela tbody').innerHTML = linhasIO(Number(e.target.value), atuais);
  });

  // Interações da tabela de I/O
  c.querySelector('.io-tabela tbody').addEventListener('click', (e) => {
    const b = e.target.closest('[data-horario]');
    if (b) abrirPopupHorario(b.closest('tr'));
    const cam = e.target.closest('[data-cameras]');
    if (cam) abrirPopupCameras(cam.closest('tr'), store.edificio(Number(c.querySelector('[name=edificio_id]').value))?.salao_id);
  });
  ligarAnalogicas(c, id);
  c.querySelector('tbody').addEventListener('change', (e) => {
    const tr = e.target.closest('tr');
    if (e.target.name === 'monitorar') {
      tr.classList.toggle('desativado', !e.target.checked);
      if (!e.target.checked) tr.querySelector('[name=card]').checked = false; // card só para pontos monitorados
    }
    if (e.target.name === 'alarme_quando') habilitarCritico(tr);
    if (e.target.name === 'permite_comando') tr.querySelector('[name=pulso_s]').disabled = !e.target.checked;
    if (e.target.name === 'card' && e.target.checked) {
      tr.querySelector('[name=monitorar]').checked = true;
      tr.classList.remove('desativado');
    }
    if (e.target.name === 'categoria') {
      const lig = tr.querySelector('[name=texto_ligado]');
      const des = tr.querySelector('[name=texto_desligado]');
      const padroes = Object.values(CATEGORIAS).map((c) => [c.texto_ligado, c.texto_desligado]);
      // só substitui textos que ainda são sugestões automáticas
      if (padroes.some(([a, b]) => a === lig.value && b === des.value)) {
        const cat = CATEGORIAS[e.target.value] || CATEGORIAS.generico;
        [lig.value, des.value] = [cat.texto_ligado, cat.texto_desligado];
      }
      if (e.target.value === 'alarme' && tr.querySelector('[name=alarme_quando]').value === 'nunca') {
        tr.querySelector('[name=alarme_quando]').value = 'ligado';
        habilitarCritico(tr);
      }
      const nome = tr.querySelector('[name=nome]');
      if (!nome.value) nome.placeholder = NOMES_CATEGORIA[e.target.value];
      tr.querySelector('[name=monitorar]').checked = true;
      tr.classList.remove('desativado');
    }
  });

  c.querySelector('[data-testar]').addEventListener('click', async (e) => {
    const f = c.querySelector('form');
    const saida = c.querySelector('#teste');
    e.target.disabled = true;
    saida.className = 'pequeno mudo';
    saida.textContent = 'Conectando…';
    try {
      const r = await api('/testar-conexao', { metodo: 'POST', corpo: { ip: f.ip.value.trim(), porta: Number(f.porta.value), unit_id: Number(f.unit_id.value), expansoes: Number(f.expansoes.value) } });
      if (r.ok) {
        saida.className = 'pequeno teste-ok';
        saida.textContent = `✔ Comunicação OK na porta ${f.porta.value} em ${r.tempo_ms} ms — valores lidos exibidos na tabela.`;
        r.entradas.forEach((v, i) => mostrarLeitura(c, `I${i + 1}`, v));
        r.saidas.forEach((v, i) => mostrarLeitura(c, `Q${i + 1}`, v));
      } else {
        saida.className = 'pequeno teste-erro';
        if (r.porta_detectada) {
          saida.textContent = `⚠ Porta ${f.porta.value} recusada. Este CLP responde Modbus na porta ${r.porta_detectada}. `;
          const usar = document.createElement('button');
          usar.type = 'button';
          usar.className = 'btn pequeno';
          usar.textContent = `Usar porta ${r.porta_detectada}`;
          usar.onclick = () => {
            f.porta.value = r.porta_detectada;
            saida.className = 'pequeno mudo';
            saida.textContent = `Porta alterada para ${r.porta_detectada}. Clique em "Testar conexão" para confirmar.`;
          };
          saida.append(usar);
        } else {
          saida.textContent = `✖ Falha: ${r.erro}`;
        }
      }
    } catch (err) {
      saida.className = 'pequeno teste-erro';
      saida.textContent = `✖ ${err.message}`;
    } finally { e.target.disabled = false; }
  });
}

function linhasIO(expansoes, pontos) {
  const nI = 8 + 4 * expansoes;
  const nQ = 4 + 4 * expansoes;
  const lista = [...Array.from({ length: nI }, (_, i) => ['I', i + 1]), ...Array.from({ length: nQ }, (_, i) => ['Q', i + 1])];
  return lista.map(([t, n]) => {
    const p = pontos.find((x) => x.tipo_io === t && x.numero === n) || { categoria: 'generico', alarme_quando: 'nunca', texto_ligado: 'Ligado', texto_desligado: 'Desligado' };
    // `card` vem da própria tabela (ao refazê-la); `card_posicao` vem do servidor
    const temPosicao = p.card_posicao !== null && p.card_posicao !== undefined;
    const card = p.card ?? temPosicao;
    return `<tr data-io="${t}${n}" data-card-posicao="${temPosicao ? p.card_posicao : ''}" class="${p.monitorar ? '' : 'desativado'}">
      <td><input type="checkbox" name="monitorar" ${p.monitorar ? 'checked' : ''} title="Monitorar"></td>
      <td class="end" title="${(t === 'I' ? n > 8 : n > 4) ? 'Módulo de expansão DM8' : 'CPU LOGO!'}">${t}${n}${(t === 'I' ? n > 8 : n > 4) ? '<sup class="mudo">DM8</sup>' : ''} <span class="leitura" data-leitura></span></td>
      <td><div class="nome-cel"><input name="nome" value="${esc(p.nome || '')}" placeholder="${t === 'I' ? 'Ex.: Sensor presença portão' : 'Ex.: Sirene'}">
        <button type="button" class="btn-relogio ${p.horario_ativo ? 'ativo' : ''}" data-horario title="Programação de horário">${ICONE_RELOGIO}</button>
        <button type="button" class="btn-relogio ${p.gatilhos?.length ? 'ativo' : ''}" data-cameras title="Câmeras que abrem na Tela do mapa quando este ponto liga">${ICONE_CAMERA}</button></div>
        <input type="hidden" name="horario_json" value="${esc(JSON.stringify({ ativo: !!p.horario_ativo, faixas: p.horario?.faixas || [] }))}">
        <input type="hidden" name="gatilhos_json" value="${esc(JSON.stringify(p.gatilhos || []))}">
        <div class="horario-resumo">${esc(resumirHorario(!!p.horario_ativo, p.horario?.faixas || []))}</div></td>
      <td><select name="categoria">${Object.entries(NOMES_CATEGORIA).map(([k, v]) => `<option value="${k}" ${k === p.categoria ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td style="text-align:center"><input type="checkbox" name="inverter" ${p.inverter ? 'checked' : ''} title="Inverter lógica (contato NF)"></td>
      <td><select name="alarme_quando">
        <option value="nunca" ${p.alarme_quando === 'nunca' ? 'selected' : ''}>Nunca</option>
        <option value="ligado" ${p.alarme_quando === 'ligado' ? 'selected' : ''}>Quando ligado</option>
        <option value="desligado" ${p.alarme_quando === 'desligado' ? 'selected' : ''}>Quando desligado</option></select></td>
      <td style="text-align:center"><input type="checkbox" name="critico" ${p.critico && p.alarme_quando !== 'nunca' ? 'checked' : ''}
        ${p.alarme_quando === 'nunca' ? 'disabled' : ''} title="Crítico: em alarme, mostra banner e faixa vermelha piscando no mapa (exige condição de alarme)"></td>
      <td><input name="texto_ligado" value="${esc(p.texto_ligado)}" style="min-width:90px"></td>
      <td><input name="texto_desligado" value="${esc(p.texto_desligado)}" style="min-width:90px"></td>
      <td style="text-align:center;white-space:nowrap">${t === 'Q' ? `<input type="checkbox" name="permite_comando" ${p.permite_comando ? 'checked' : ''} title="Permitir comando pela dashboard">
        <input type="number" name="pulso_s" min="0.2" max="30" step="0.1" placeholder="pulso s" style="width:76px"
          value="${p.pulso_s ?? (p.pulso_ms ? p.pulso_ms / 1000 : '')}" ${p.permite_comando ? '' : 'disabled'}
          title="Pulso em segundos (ex.: 1,5 para portão): o botão vira &quot;Acionar&quot;, liga a saída e ela desliga sozinha. Vazio = Ligar/Desligar mantido.">`
        : '<span class="mudo">—</span>'}</td>
      <td style="text-align:center;white-space:nowrap"><input type="checkbox" name="card" ${card ? 'checked' : ''} title="Exibir em um card lateral da Tela do mapa">${
        temPosicao ? ` <span class="mudo pequeno mono" title="Posição atual na Tela do mapa">${p.card_posicao < 4 ? 'E' : 'D'}${(p.card_posicao % 4) + 1}</span>` : ''}</td>
    </tr>`;
  }).join('');
}

const UNIDADE_PADRAO = { temperatura: '°C', nivel: 'm' };
const NUMERO_AI = 8; // LOGO! 8: AI1..AI8

/** Texto de um campo numérico do formulário: vírgula decimal vira ponto; vazio = null. */
const numeroDe = (v) => {
  const t = String(v ?? '').trim().replace(',', '.');
  return t === '' || Number.isNaN(Number(t)) ? null : Number(t);
};
const campoNumero = (nome, valor, largura = 64, titulo = '') => `<input name="${nome}" value="${valor ?? ''}" inputmode="decimal" class="mono" style="width:${largura}px" ${titulo ? `title="${titulo}"` : ''}>`;

function linhasAI(pontos) {
  return Array.from({ length: NUMERO_AI }, (_, i) => i + 1).map((n) => {
    const existente = pontos.find((x) => x.tipo_io === 'AI' && x.numero === n);
    const p = existente || { categoria: 'temperatura', ganho: 1, offset_valor: 0, casas: 1, histerese: 0, unidade: UNIDADE_PADRAO.temperatura };
    const temPosicao = p.card_posicao !== null && p.card_posicao !== undefined;
    const card = p.card ?? temPosicao;
    return `<tr data-ai="${n}" ${existente?.id || p.existe ? 'data-existe="1"' : ''} data-card-posicao="${temPosicao ? p.card_posicao : ''}" class="${p.monitorar ? '' : 'desativado'}">
      <td><input type="checkbox" name="monitorar" ${p.monitorar ? 'checked' : ''} title="Monitorar"></td>
      <td class="end">AI${n}<span class="mudo pequeno mono" data-leitura-ai style="display:block;font-weight:400;white-space:nowrap"></span></td>
      <td><input name="nome" value="${esc(p.nome || '')}" placeholder="Ex.: Temperatura do boiler" style="min-width:130px"></td>
      <td><select name="categoria">${Object.entries(NOMES_CATEGORIA).map(([k, v]) => `<option value="${k}" ${k === p.categoria ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
      <td>${campoNumero('ganho', p.ganho)}</td>
      <td>${campoNumero('offset_valor', p.offset_valor)}</td>
      <td><input name="unidade" value="${esc(p.unidade || '')}" maxlength="10" placeholder="°C" style="width:56px"></td>
      <td><input name="casas" type="number" min="0" max="4" value="${p.casas ?? 1}" style="width:56px"></td>
      <td>${campoNumero('escala_min', p.escala_min, 60)}</td>
      <td>${campoNumero('escala_max', p.escala_max, 60)}</td>
      <td>${campoNumero('alarme_baixo', p.alarme_baixo)}</td>
      <td>${campoNumero('alarme_alto', p.alarme_alto)}</td>
      <td>${campoNumero('histerese', p.histerese || '', 70, 'Vazio = sem histerese')}</td>
      <td style="text-align:center"><input type="checkbox" name="critico" ${p.critico ? 'checked' : ''} title="Crítico: em alarme, mostra banner e faixa vermelha piscando no mapa (exige um limite de alarme)"></td>
      <td style="text-align:center"><input type="checkbox" name="card" ${card && !p.grupo_id ? 'checked' : ''} ${p.grupo_id ? 'disabled' : ''} title="${p.grupo_id ? 'Este ponto está num grupo de gráficos (card duplo)' : 'Exibir em um card lateral da Tela do mapa'}"></td>
    </tr>`;
  }).join('');
}

/**
 * Pontos AI do formulário: as linhas já cadastradas (mesmo desmarcadas: desmonitorar não apaga o ponto nem o histórico,
 * como nos digitais) e as novas que estejam monitoradas ou tenham nome. As demais não são cadastradas.
 */
function lerLinhasAI(raizForm) {
  return [...raizForm.querySelectorAll('tr[data-ai]')].map((tr) => {
    const v = (n) => tr.querySelector(`[name=${n}]`);
    return {
      tipo_io: 'AI', numero: Number(tr.dataset.ai), existe: tr.dataset.existe === '1',
      monitorar: v('monitorar').checked, nome: v('nome').value, categoria: v('categoria').value,
      ganho: v('ganho').value, offset_valor: v('offset_valor').value, unidade: v('unidade').value, casas: v('casas').value,
      escala_min: v('escala_min').value, escala_max: v('escala_max').value,
      alarme_baixo: v('alarme_baixo').value, alarme_alto: v('alarme_alto').value, histerese: v('histerese').value,
      critico: v('critico').checked, card: v('card').checked,
    };
  }).filter((p) => p.existe || p.monitorar || p.nome.trim());
}

/** Interações da tabela de AI e a leitura ao vivo (bruto → convertido com o ganho/offset digitados). */
function ligarAnalogicas(c, dispositivoId) {
  const tb = c.querySelector('#analogicas');
  tb.addEventListener('change', (e) => {
    const tr = e.target.closest('tr');
    if (e.target.name === 'monitorar') {
      tr.classList.toggle('desativado', !e.target.checked);
      if (!e.target.checked) tr.querySelector('[name=card]').checked = false;
    }
    if (e.target.name === 'card' && e.target.checked) {
      tr.querySelector('[name=monitorar]').checked = true;
      tr.classList.remove('desativado');
    }
    if (e.target.name === 'categoria') {
      const un = tr.querySelector('[name=unidade]');
      if (!un.value.trim() && UNIDADE_PADRAO[e.target.value]) un.value = UNIDADE_PADRAO[e.target.value];
      tr.querySelector('[name=monitorar]').checked = true;
      tr.classList.remove('desativado');
    }
    mostrarLeituraAI(tr, dispositivoId);
  });
  tb.addEventListener('input', (e) => {
    if (['ganho', 'offset_valor', 'unidade', 'casas'].includes(e.target.name)) mostrarLeituraAI(e.target.closest('tr'), dispositivoId);
  });
  const atualizar = () => {
    if (!c.isConnected) return clearInterval(timer);
    tb.querySelectorAll('tr').forEach((tr) => mostrarLeituraAI(tr, dispositivoId));
  };
  const timer = setInterval(atualizar, 2000);
  atualizar();
}

function mostrarLeituraAI(tr, dispositivoId) {
  const el = tr.querySelector('[data-leitura-ai]');
  const p = dispositivoId && store.estado.pontos.find((x) => x.dispositivo_id === dispositivoId && x.tipo_io === 'AI' && x.numero === Number(tr.dataset.ai));
  if (!p || p.valor_bruto === null || p.valor_bruto === undefined) { el.textContent = ''; return; }
  const ganho = numeroDe(tr.querySelector('[name=ganho]').value);
  const offset = numeroDe(tr.querySelector('[name=offset_valor]').value) ?? 0;
  const casas = Math.min(4, Math.max(0, Math.round(numeroDe(tr.querySelector('[name=casas]').value) ?? 1)));
  el.textContent = ganho === null ? `${p.valor_bruto}`
    : `${p.valor_bruto} → ${formatarValor(p.valor_bruto * ganho + offset, casas, tr.querySelector('[name=unidade]').value.trim())}`;
}

// ------------------------------------------------------------------ grupos de gráficos (card duplo da Tela do mapa)
const TIPOS_GRUPO = { caixa_dagua: "Caixa d'água", temperatura: 'Temperatura', generico: 'Genérico' };
const MAX_PONTOS_GRUPO = 3;

/** Pontos AI monitorados do dispositivo (do estado) — os únicos que podem entrar num grupo. */
const analogicosDoDispositivo = (dispositivoId) => store.estado.pontos
  .filter((p) => p.dispositivo_id === dispositivoId && p.tipo_io === 'AI' && p.monitorar);
const nomeAI = (p) => `AI${p.numero}${p.nome ? ` · ${p.nome}` : ''}`;

/** Lista os grupos de gráficos do CLP, com criar/editar/excluir. */
function abrirGrupos(dispositivoId) {
  const d = store.dispositivo(dispositivoId);
  const grupos = (store.estado.grupos || []).filter((g) => g.dispositivo_id === dispositivoId);
  const ai = analogicosDoDispositivo(dispositivoId);
  const c = abrirModal(`
    <div class="modal-cab"><h2>Grupos de gráficos — ${esc(d?.nome || '')}</h2><button type="button" class="btn fantasma" data-fechar>✕</button></div>
    <div class="modal-corpo">
      <p class="mudo pequeno" style="margin-top:0">Um grupo vira um <b>card duplo</b> na Tela do mapa, com o valor e o histórico (6 h) de até ${MAX_PONTOS_GRUPO} entradas analógicas empilhados — ex.: as células de uma caixa d'água.</p>
      ${grupos.length ? `<div class="tabela-wrap"><table><thead><tr><th>Grupo</th><th>Tipo</th><th>Pontos</th><th></th></tr></thead><tbody>
        ${grupos.map((g) => `<tr><td><strong>${esc(g.nome)}</strong></td><td>${esc(TIPOS_GRUPO[g.tipo] || g.tipo)}</td>
          <td class="pequeno">${store.estado.pontos.filter((p) => p.grupo_id === g.id).sort((a, b) => a.grupo_ordem - b.grupo_ordem).map((p) => esc(nomeAI(p))).join('<br>')}</td>
          <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-grupo-editar="${g.id}">Editar</button>
            <button class="btn pequeno perigo" data-grupo-excluir="${g.id}">Excluir</button></td></tr>`).join('')}
      </tbody></table></div>` : '<div class="vazio">Nenhum grupo neste dispositivo.</div>'}
      ${ai.length ? '' : '<p class="erro">Cadastre e monitore entradas analógicas (AI) neste dispositivo primeiro.</p>'}
    </div>
    <div class="modal-rod"><button type="button" class="btn" data-fechar>Fechar</button>
      <button type="button" class="btn primario" data-grupo-novo ${ai.length ? '' : 'disabled'}>+ Novo grupo</button></div>`);
  c.onclick = async (e) => {
    if (e.target.closest('[data-grupo-novo]')) return formGrupo(dispositivoId, null);
    const ed = e.target.closest('[data-grupo-editar]');
    if (ed) return formGrupo(dispositivoId, grupos.find((g) => g.id === Number(ed.dataset.grupoEditar)));
    const ex = e.target.closest('[data-grupo-excluir]');
    if (!ex) return;
    if (!(await confirmar('Excluir este grupo de gráficos? As entradas analógicas continuam cadastradas.', { botao: 'Excluir', perigo: true }))) return;
    try {
      await api(`/grupos-grafico/${ex.dataset.grupoExcluir}`, { metodo: 'DELETE' });
      toast('Grupo excluído', 'ok');
      await recarregarEstado();
      abrirGrupos(dispositivoId);
    } catch (err) { toast(err.message, 'erro'); }
  };
}

/** Formulário do grupo: nome, tipo e até 3 pontos AI em ordem (1º = primeiro gráfico, de cima para baixo). */
function formGrupo(dispositivoId, grupo) {
  const ai = analogicosDoDispositivo(dispositivoId);
  const atuais = grupo ? store.estado.pontos.filter((p) => p.grupo_id === grupo.id && p.monitorar).sort((a, b) => a.grupo_ordem - b.grupo_ordem).map((p) => p.id) : [];
  const seletor = (i) => `<label>${i + 1}º gráfico${i === 0 ? '' : ' (opcional)'}
    <select name="ponto${i}">${i === 0 ? '' : '<option value="">— nenhum —</option>'}${ai.map((p) => {
      const outro = p.grupo_id && p.grupo_id !== grupo?.id;
      return `<option value="${p.id}" ${atuais[i] === p.id ? 'selected' : ''} ${outro ? 'disabled' : ''}>${esc(nomeAI(p))}${outro ? ' (em outro grupo)' : ''}</option>`;
    }).join('')}</select></label>`;
  modalForm(grupo ? 'Editar grupo de gráficos' : 'Novo grupo de gráficos', `
    <label>Nome <input name="nome" value="${esc(grupo?.nome || '')}" required placeholder="Ex.: Caixa d'água"></label>
    <label>Tipo <select name="tipo">${Object.entries(TIPOS_GRUPO).map(([k, v]) => `<option value="${k}" ${k === (grupo?.tipo || 'caixa_dagua') ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
    ${Array.from({ length: MAX_PONTOS_GRUPO }, (_, i) => seletor(i)).join('')}
    <p class="mudo pequeno" style="margin:0">O card ocupa 2 posições seguidas da coluna lateral; depois de criado, arraste-o em <b>Organizar cards</b> na Tela do mapa.</p>`,
  async (f) => {
    const ids = [0, 1, 2].map((i) => f.elements[`ponto${i}`].value).filter(Boolean).map(Number);
    const corpo = { nome: f.elements.nome.value, tipo: f.elements.tipo.value, ponto_ids: ids };
    if (grupo) await api(`/grupos-grafico/${grupo.id}`, { metodo: 'PUT', corpo });
    else await api('/grupos-grafico', { metodo: 'POST', corpo: { ...corpo, dispositivo_id: dispositivoId } });
  });
}

function linhaComando(c) {
  return `<tr data-comando="${c.id ?? ''}">
    <td><input name="cmd_nome" value="${esc(c.nome || '')}" placeholder="Ex.: Abrir portão" style="min-width:160px"></td>
    <td><input name="cmd_ni" type="number" min="1" max="64" value="${c.ni ?? ''}" placeholder="NI" style="width:70px"></td>
    <td><input name="cmd_endereco" value="${esc(c.endereco || '')}" placeholder="V0.0" class="mono" style="width:110px"></td>
    <td><input name="cmd_pulso" type="number" min="0.2" max="30" step="0.1" value="${c.pulso_ms ? c.pulso_ms / 1000 : ''}" placeholder="manter" style="width:90px"></td>
    <td style="text-align:right"><button type="button" class="btn pequeno perigo" data-remover-comando title="Remover comando">✕</button></td>
  </tr>`;
}

function lerComandos(f) {
  return [...f.querySelectorAll('#comandos tr')].map((tr) => {
    const v = (n) => tr.querySelector(`[name=${n}]`).value.trim();
    return {
      id: tr.dataset.comando ? Number(tr.dataset.comando) : null,
      nome: v('cmd_nome'), ni: v('cmd_ni'), endereco: v('cmd_endereco'),
      pulso_ms: v('cmd_pulso') === '' ? null : Math.round(Number(v('cmd_pulso')) * 1000),
    };
  });
}

/** "Crítico" só vale para pontos com condição de alarme. */
function habilitarCritico(tr) {
  const semAlarme = tr.querySelector('[name=alarme_quando]').value === 'nunca';
  const c = tr.querySelector('[name=critico]');
  c.disabled = semAlarme;
  if (semAlarme) c.checked = false;
}

// ------------------------------------------------------------------ programação de horário do sensor
const ICONE_CAMERA = '<svg viewBox="0 0 24 24"><path d="M3 7h12v10H3zM15 10l6-3v10l-6-3z"/></svg>';
const ICONE_RELOGIO = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>';
const DIAS_CURTOS = ['D', 'S', 'T', 'Q', 'Q', 'S', 'S'];
const DIAS_NOMES = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const DIAS_ABREV = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** [1,2,3,4,5] -> "Seg–Sex"; [0,6] -> "Dom, Sáb". */
function resumirDias(dias) {
  const d = [...new Set(dias)].sort((a, b) => a - b);
  if (d.length === 7) return 'Todos os dias';
  const partes = [];
  for (let i = 0; i < d.length;) {
    let j = i;
    while (j + 1 < d.length && d[j + 1] === d[j] + 1) j++;
    if (j - i >= 2) partes.push(`${DIAS_ABREV[d[i]]}–${DIAS_ABREV[d[j]]}`);
    else for (let k = i; k <= j; k++) partes.push(DIAS_ABREV[d[k]]);
    i = j + 1;
  }
  return partes.join(', ');
}
function resumirHorario(ativo, faixas) {
  if (!ativo) return '';
  if (!faixas.length) return 'Horário ativo, sem faixas';
  return faixas.map((f) => `${resumirDias(f.dias)} ${f.inicio}–${f.fim}`).join(' · ');
}
function lerHorarioLinha(tr) {
  let h = { ativo: false, faixas: [] };
  try { h = JSON.parse(tr.querySelector('[name=horario_json]').value); } catch { /* mantém padrão */ }
  return { horario_ativo: !!h.ativo, horario: { faixas: h.faixas || [] } };
}

/** Popup (sobre o formulário do dispositivo) para ativar e editar os dias/horários de um sensor. */
function abrirPopupHorario(tr) {
  const io = tr.dataset.io;
  const atual = lerHorarioLinha(tr);
  let ativo = atual.horario_ativo;
  const faixas = atual.horario.faixas.map((f) => ({ ...f, dias: [...f.dias] }));
  const nome = tr.querySelector('[name=nome]').value.trim();

  const ov = document.createElement('div');
  ov.className = 'modal';
  ov.style.zIndex = 110;
  ov.innerHTML = `<div class="modal-caixa estreito" style="width:min(540px,100%)">
    <div class="modal-cab"><h2>Horário · ${esc(io)}${nome ? ` · ${esc(nome)}` : ''}</h2><button type="button" class="btn fantasma" data-x>✕</button></div>
    <div class="modal-corpo">
      <label style="display:flex;gap:8px;align-items:center;font-weight:600">
        <input type="checkbox" id="h-ativo" ${ativo ? 'checked' : ''}> Programação de horário ativa</label>
      <p style="margin:0">Escolha os <b>dias da semana</b> e o <b>horário</b> em que este sensor deve ficar <b>ativo</b>.</p>
      <p class="mudo pequeno" style="margin:0">Fora desses dias e horários o sensor fica parado: não registra status, alarmes nem eventos.
        Se precisar de um horário que passa da meia-noite (ex.: das 22:00 às 06:00), basta colocar o início maior que o fim.</p>
      <div id="h-faixas" style="display:grid;gap:10px"></div>
      <div><button type="button" class="btn" id="h-add">+ Adicionar faixa</button></div>
      <p class="teste-erro pequeno" id="h-erro" style="margin:0"></p>
    </div>
    <div class="modal-rod"><button type="button" class="btn" data-x>Cancelar</button><button type="button" class="btn primario" id="h-salvar">Salvar</button></div>
  </div>`;
  document.body.append(ov);

  const fechar = () => { document.removeEventListener('keydown', aoTecla, true); ov.remove(); };
  const aoTecla = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); fechar(); } };
  document.addEventListener('keydown', aoTecla, true);
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) fechar(); });
  ov.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', fechar));

  const lista = ov.querySelector('#h-faixas');
  const desenhar = () => {
    ov.querySelector('#h-ativo').checked = ativo;
    lista.hidden = ov.querySelector('#h-add').parentElement.hidden = !ativo;
    lista.innerHTML = faixas.map((f, i) => `<div class="horario-faixa" data-i="${i}">
      <div class="mudo pequeno">Dias em que o sensor fica ativo:</div>
      <div class="horario-dias">${DIAS_CURTOS.map((l, d) => `<button type="button" data-dia="${d}" class="${f.dias.includes(d) ? 'sel' : ''}" title="${DIAS_NOMES[d]}">${l}</button>`).join('')}</div>
      <div class="horario-horas">
        <label>Ativo das <input type="time" data-campo="inicio" value="${esc(f.inicio)}" required></label>
        <label>até <input type="time" data-campo="fim" value="${esc(f.fim)}" required></label>
        <button type="button" class="btn pequeno perigo" data-remover style="margin-left:auto">Remover</button>
      </div></div>`).join('');
  };
  const novaFaixa = () => faixas.push({ dias: [1, 2, 3, 4, 5], inicio: '08:00', fim: '18:00' });
  if (ativo && !faixas.length) novaFaixa();
  desenhar();

  ov.querySelector('#h-ativo').addEventListener('change', (e) => {
    ativo = e.target.checked;
    if (ativo && !faixas.length) novaFaixa();
    desenhar();
  });
  ov.querySelector('#h-add').addEventListener('click', () => { novaFaixa(); desenhar(); });
  lista.addEventListener('click', (e) => {
    const i = Number(e.target.closest('.horario-faixa')?.dataset.i);
    if (e.target.closest('[data-remover]')) { faixas.splice(i, 1); desenhar(); return; }
    const b = e.target.closest('[data-dia]');
    if (!b) return;
    const d = Number(b.dataset.dia);
    const dias = faixas[i].dias;
    if (dias.includes(d)) dias.splice(dias.indexOf(d), 1); else dias.push(d);
    b.classList.toggle('sel');
  });
  lista.addEventListener('input', (e) => {
    const campo = e.target.dataset.campo;
    if (campo) faixas[Number(e.target.closest('.horario-faixa').dataset.i)][campo] = e.target.value;
  });

  ov.querySelector('#h-salvar').addEventListener('click', () => {
    const erro = ov.querySelector('#h-erro');
    if (ativo) {
      if (!faixas.length) { erro.textContent = 'Adicione pelo menos uma faixa de horário.'; return; }
      for (const [i, f] of faixas.entries()) {
        if (!f.dias.length) { erro.textContent = `Faixa ${i + 1}: escolha pelo menos um dia.`; return; }
        if (!f.inicio || !f.fim) { erro.textContent = `Faixa ${i + 1}: informe o horário inicial e o final.`; return; }
        if (f.inicio === f.fim) { erro.textContent = `Faixa ${i + 1}: o início e o fim não podem ser iguais.`; return; }
      }
    }
    const limpas = faixas.map((f) => ({ dias: [...f.dias].sort((a, b) => a - b), inicio: f.inicio, fim: f.fim }));
    tr.querySelector('[name=horario_json]').value = JSON.stringify({ ativo, faixas: limpas });
    tr.querySelector('.btn-relogio').classList.toggle('ativo', ativo);
    tr.querySelector('.horario-resumo').textContent = resumirHorario(ativo, limpas);
    fechar();
  });
}

function lerLinhasIO(raizForm) {
  return [...raizForm.querySelectorAll('tr[data-io]')].map((tr) => {
    const v = (n) => tr.querySelector(`[name=${n}]`);
    return {
      tipo_io: tr.dataset.io[0], numero: Number(tr.dataset.io.slice(1)),
      monitorar: v('monitorar').checked, nome: v('nome').value, categoria: v('categoria').value,
      inverter: v('inverter').checked, alarme_quando: v('alarme_quando').value, critico: v('critico').checked,
      texto_ligado: v('texto_ligado').value, texto_desligado: v('texto_desligado').value,
      permite_comando: v('permite_comando')?.checked || false,
      pulso_s: v('pulso_s')?.value ?? '',
      pulso_ms: v('permite_comando')?.checked && v('pulso_s').value !== '' ? Math.round(Number(v('pulso_s').value) * 1000) : null,
      ...lerHorarioLinha(tr),
      gatilhos: lerGatilhosLinha(tr),
      card: v('card').checked,
      card_posicao: v('card').checked && tr.dataset.cardPosicao !== '' ? Number(tr.dataset.cardPosicao) : null,
    };
  });
}

// ------------------------------------------------------------------ câmeras
const CANTOS_CAMERA = { se: 'Superior esquerdo', sd: 'Superior direito', ie: 'Inferior esquerdo', id: 'Inferior direito' };
const TAMANHOS_CAMERA = { p: 'Pequeno', m: 'Médio', g: 'Grande' };
const QUANDO_CAMERA = { ligado: 'Ligado', desligado: 'Desligado' };
const opcoes = (mapa, atual) => Object.entries(mapa).map(([k, v]) => `<option value="${k}" ${k === atual ? 'selected' : ''}>${v}</option>`).join('');

function lerGatilhosLinha(tr) {
  try { return JSON.parse(tr.querySelector('[name=gatilhos_json]').value) || []; } catch { return []; }
}

/** Popup (sobre o formulário do CLP) com as câmeras que este ponto abre na Tela do mapa. Grava ao salvar o CLP. */
function abrirPopupCameras(tr, salaoId) {
  const io = tr.dataset.io;
  const nome = tr.querySelector('[name=nome]').value.trim();
  const cameras = (store.estado.cameras || []).filter((c) => c.salao_id === salaoId);
  const gatilhos = lerGatilhosLinha(tr).map((g) => ({ ...g }));

  const ov = document.createElement('div');
  ov.className = 'modal';
  ov.style.zIndex = 110;
  ov.innerHTML = `<div class="modal-caixa estreito" style="width:min(860px,100%)">
    <div class="modal-cab"><h2>Câmeras · ${esc(io)}${nome ? ` · ${esc(nome)}` : ''}</h2><button type="button" class="btn fantasma" data-x>✕</button></div>
    <div class="modal-corpo">
      <p style="margin:0">Cada câmera abre no canto escolhido da <b>Tela do mapa</b> enquanto este ponto estiver no estado de
        <b>Abrir quando</b> (ligado ou desligado) e fecha quando ele muda (ou depois do tempo de "manter aberta").</p>
      <p class="mudo pequeno" style="margin:0">Só funciona com o ponto marcado como <b>monitorado</b>. A alteração é gravada ao salvar o dispositivo.</p>
      ${cameras.length ? `<div class="tabela-wrap"><table class="io-tabela">
        <thead><tr><th>Câmera</th><th>Abrir quando</th><th>Canto</th><th>Tamanho</th><th title="Segue aberta por estes segundos depois que o ponto desliga">Manter (s)</th><th></th></tr></thead>
        <tbody id="g-linhas"></tbody></table></div>
        <div><button type="button" class="btn" id="g-add">+ Adicionar câmera</button></div>`
        : `<div class="cartao vazio" style="padding:14px">Nenhuma câmera cadastrada no salão deste dispositivo.
            Cadastre em <b>Configurações › Câmeras</b>.</div>`}
      <p class="teste-erro pequeno" id="g-erro" style="margin:0"></p>
    </div>
    <div class="modal-rod"><button type="button" class="btn" data-x>Cancelar</button>${cameras.length ? '<button type="button" class="btn primario" id="g-salvar">Salvar</button>' : ''}</div>
  </div>`;
  document.body.append(ov);

  const fechar = () => { document.removeEventListener('keydown', aoTecla, true); ov.remove(); };
  const aoTecla = (e) => { if (e.key === 'Escape') { e.stopImmediatePropagation(); fechar(); } };
  document.addEventListener('keydown', aoTecla, true);
  ov.addEventListener('mousedown', (e) => { if (e.target === ov) fechar(); });
  ov.querySelectorAll('[data-x]').forEach((b) => b.addEventListener('click', fechar));
  if (!cameras.length) return;

  const corpo = ov.querySelector('#g-linhas');
  const opcoesCamera = (atual) => '<option value="">Escolha a câmera…</option>'
    + cameras.map((c) => `<option value="${c.id}" ${c.id === atual ? 'selected' : ''}>${esc(c.nome)}${c.ativo ? '' : ' (desativada)'}</option>`).join('');
  const desenhar = () => {
    corpo.innerHTML = gatilhos.map((g, i) => `<tr data-i="${i}">
      <td><select data-campo="camera_id" style="min-width:170px">${opcoesCamera(g.camera_id)}</select></td>
      <td><select data-campo="quando">${opcoes(QUANDO_CAMERA, g.quando || 'ligado')}</select></td>
      <td><select data-campo="canto">${opcoes(CANTOS_CAMERA, g.canto || 'sd')}</select></td>
      <td><select data-campo="tamanho">${opcoes(TAMANHOS_CAMERA, g.tamanho || 'm')}</select></td>
      <td><input data-campo="manter_s" type="number" min="0" max="300" step="1" value="${g.manter_s ?? 0}" style="width:76px"></td>
      <td style="text-align:right"><button type="button" class="btn pequeno perigo" data-remover title="Remover">✕</button></td></tr>`).join('')
      || '<tr><td colspan="6" class="mudo pequeno">Nenhuma câmera ligada a este ponto.</td></tr>';
  };
  desenhar();
  ov.querySelector('#g-add').addEventListener('click', () => { gatilhos.push({ camera_id: null, quando: 'ligado', canto: 'sd', tamanho: 'm', manter_s: 0 }); desenhar(); });
  corpo.addEventListener('click', (e) => {
    if (!e.target.closest('[data-remover]')) return;
    gatilhos.splice(Number(e.target.closest('tr').dataset.i), 1);
    desenhar();
  });
  corpo.addEventListener('change', (e) => {
    const campo = e.target.dataset.campo;
    if (!campo) return;
    const g = gatilhos[Number(e.target.closest('tr').dataset.i)];
    g[campo] = campo === 'camera_id' ? (Number(e.target.value) || null) : e.target.value;
  });

  ov.querySelector('#g-salvar').addEventListener('click', () => {
    const erro = ov.querySelector('#g-erro');
    const usadas = new Set();
    for (const [i, g] of gatilhos.entries()) {
      if (!g.camera_id) { erro.textContent = `Linha ${i + 1}: escolha a câmera.`; return; }
      if (usadas.has(g.camera_id)) { erro.textContent = 'A mesma câmera aparece duas vezes.'; return; }
      usadas.add(g.camera_id);
      const m = g.manter_s === '' ? 0 : Number(g.manter_s);
      if (!Number.isInteger(m) || m < 0 || m > 300) { erro.textContent = `Linha ${i + 1}: "manter" deve ser de 0 a 300 segundos.`; return; }
      g.manter_s = m;
    }
    tr.querySelector('[name=gatilhos_json]').value = JSON.stringify(gatilhos);
    tr.querySelector('[data-cameras]').classList.toggle('ativo', gatilhos.length > 0);
    fechar();
  });
}

async function formCamera(id) {
  let c = { salao_id: store.salaoAtual(), nome: '', url: '', usuario: '', ativo: true, ordem: 0, tem_senha: false, gatilhos: [] };
  if (id) {
    try { c = await api(`/cameras/${id}`); } catch (err) { return toast(err.message, 'erro'); }
  }
  const salaoDoForm = (f) => (id ? c.salao_id : Number(f.salao_id.value));
  let video = null;
  const pararTeste = () => { video?.fechar(); video = null; };

  const caixa = modalForm(id ? 'Editar câmera' : 'Nova câmera', `
    <div class="grade-form">
      ${id ? `<label>Salão <input value="${esc(store.salao(c.salao_id)?.nome || '')}" disabled></label>`
        : `<label>Salão <select name="salao_id">${store.estado.saloes.map((s) => `<option value="${s.id}" ${s.id === c.salao_id ? 'selected' : ''}>${esc(s.nome)}</option>`).join('')}</select></label>`}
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
      <h3 style="margin-bottom:4px">Acionada por (Tela do mapa)</h3>
      ${acionadaPor(c.gatilhos || [])}
      <p class="mudo pequeno" style="margin:6px 0 0">Para escolher quais entradas ou saídas abrem esta câmera, use o botão 📷 na linha do ponto
        em <b>Configurações › Dispositivos (CLP) › Editar</b>.</p>
    </div>`,
  async (f) => {
    const corpo = {
      salao_id: salaoDoForm(f), nome: f.nome.value, url: f.url.value.trim(), usuario: f.usuario.value.trim(), senha: f.senha.value,
      ativo: f.ativo.value === '1', ordem: Number(f.ordem.value) || 0,
    };
    pararTeste();
    await api(id ? `/cameras/${id}` : '/cameras', { metodo: id ? 'PUT' : 'POST', corpo });
  }, { estreito: false });

  const form = caixa.querySelector('form');
  // ao fechar o modal (✕, Esc, clique fora ou salvar) o conteúdo é apagado: encerra o vídeo de teste
  const obs = new MutationObserver(() => { if (!caixa.contains(form)) { pararTeste(); obs.disconnect(); } });
  obs.observe(caixa, { childList: true });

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

function mostrarLeitura(c, io, valor) {
  const el = c.querySelector(`tr[data-io="${io}"] [data-leitura]`);
  if (el) el.innerHTML = `<span class="led ${valor ? 'on' : ''}" style="width:9px;height:9px" title="Valor lido: ${valor ? 1 : 0}"></span>`;
}

export default {
  titulo: 'Configurações',
  render,
  atualizar(motivo) {
    if (!raiz?.isConnected || document.getElementById('modal').hidden === false) return;
    if (motivo === 'config' || motivo === 'pontos') {
      if (aba !== 'usuarios') desenharAba();
    }
  },
};
