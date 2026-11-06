// Tela "Configurações" (somente administradores): salões, edifícios, CLPs LOGO! e usuários.
import { store, recarregarEstado } from './app.js';
import { api, esc, toast, abrirModal, fecharModal, confirmar, NOMES_CATEGORIA, dataHora } from './util.js';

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

// Textos sugeridos ao escolher a categoria do ponto
const SUGESTOES = {
  presenca: ['Presença detectada', 'Sem presença'], sirene: ['Tocando', 'Silenciosa'], motor: ['Em funcionamento', 'Parado'],
  nivel: ['Nível alto', 'Nível baixo'], porta: ['Aberta', 'Fechada'], bomba: ['Ligada', 'Desligada'],
  iluminacao: ['Acesa', 'Apagada'], alarme: ['Falha', 'Normal'], temperatura: ['Temperatura alta', 'Normal'], generico: ['Ligado', 'Desligado'],
};

function render(el) {
  raiz = el;
  el.innerHTML = `
    <div class="abas">
      ${[['dispositivos', 'Dispositivos (CLP)'], ['edificios', 'Edifícios'], ['saloes', 'Salões'], ['usuarios', 'Usuários']]
        .map(([k, v]) => `<button data-aba="${k}" class="${aba === k ? 'ativo' : ''}">${v}</button>`).join('')}
    </div>
    <div id="aba"></div>`;
  el.onclick = aoClicar;
  desenharAba();
}

function desenharAba() {
  const el = raiz.querySelector('#aba');
  if (aba === 'saloes') el.innerHTML = abaSaloes();
  else if (aba === 'edificios') el.innerHTML = abaEdificios();
  else if (aba === 'dispositivos') el.innerHTML = abaDispositivos();
  else { el.innerHTML = '<div class="cartao vazio">Carregando…</div>'; abaUsuarios().then((h) => { el.innerHTML = h; }); }
}

const cartao = (titulo, botao, corpo) => `<div class="cartao"><div class="cartao-topo"><h2>${titulo}</h2>${botao}</div>${corpo}</div>`;

function abaSaloes() {
  const s = store.estado.saloes;
  return cartao('Salões de Assembleia', '<button class="btn primario" data-novo="salao">+ Novo salão</button>', s.length ? `
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>Endereço</th><th>Edifícios</th><th>Mapa</th><th></th></tr></thead><tbody>
    ${s.map((x) => `<tr><td>${esc(x.nome)}</td><td>${esc(x.endereco || '')}</td><td>${store.edificiosDo(x.id).length}</td>
      <td>${x.imagem_mapa ? '✔' : '<span class="mudo">—</span>'}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="salao:${x.id}">Editar</button>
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
        <td>${!x.ativo ? '<span class="badge ina">Desativado</span>' : x.online ? '<span class="badge on">Online</span>' : `<span class="badge off" title="${esc(x.ultimo_erro || '')}">Offline</span>`}</td>
        <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="dispositivo:${x.id}">Editar</button>
        <button class="btn pequeno perigo" data-excluir="dispositivo:${x.id}">Excluir</button></td></tr>`;
    }).join('')}
    </tbody></table></div>` : '<div class="vazio">Nenhum dispositivo cadastrado.</div>');
}

async function abaUsuarios() {
  let lista = [];
  try { lista = await api('/usuarios'); } catch (err) { toast(err.message, 'erro'); }
  return cartao('Usuários', '<button class="btn primario" data-novo="usuario">+ Novo usuário</button>', `
    <p class="mudo pequeno" style="margin-top:-6px"><b>Administrador</b>: tudo · <b>Operador</b>: comandar saídas e reconhecer alarmes · <b>Visualizador</b>: somente leitura</p>
    <div class="tabela-wrap"><table><thead><tr><th>Nome</th><th>Login</th><th>Perfil</th><th>Criado em</th><th></th></tr></thead><tbody>
    ${lista.map((u) => `<tr data-usuario='${esc(JSON.stringify(u))}'><td>${esc(u.nome)}</td><td class="mono">${esc(u.login)}</td><td>${esc(u.papel)}</td>
      <td class="pequeno">${dataHora(u.criado_em)}</td>
      <td style="text-align:right;white-space:nowrap"><button class="btn pequeno" data-editar="usuario:${u.id}">Editar</button>
      ${u.id !== store.usuario.id ? `<button class="btn pequeno perigo" data-excluir="usuario:${u.id}">Excluir</button>` : ''}</td></tr>`).join('')}
    </tbody></table></div>`);
}

// ------------------------------------------------------------------ ações
async function aoClicar(e) {
  const b = e.target.closest('[data-aba],[data-novo],[data-editar],[data-excluir]');
  if (!b) return;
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
    return abrirFormulario(tipo, Number(id), item);
  }
  if (b.dataset.excluir) {
    const [tipo, id] = b.dataset.excluir.split(':');
    const avisos = {
      salao: 'Excluir este salão? Todos os edifícios, CLPs, pontos e o histórico de eventos dele serão apagados.',
      edificio: 'Excluir este edifício? Os CLPs, pontos e o histórico dele serão apagados.',
      dispositivo: 'Excluir este dispositivo? Os pontos e o histórico dele serão apagados.',
      usuario: 'Excluir este usuário?',
    };
    if (!(await confirmar(avisos[tipo], { botao: 'Excluir', perigo: true }))) return;
    const rota = { salao: 'saloes', edificio: 'edificios', dispositivo: 'dispositivos', usuario: 'usuarios' }[tipo];
    try {
      await api(`/${rota}/${id}`, { metodo: 'DELETE' });
      toast('Excluído', 'ok');
      await recarregarEstado();
      desenharAba();
    } catch (err) { toast(err.message, 'erro'); }
  }
}

function abrirFormulario(tipo, id, item) {
  if (tipo === 'salao') return formSalao(id);
  if (tipo === 'edificio') return formEdificio(id);
  if (tipo === 'dispositivo') return formDispositivo(id);
  if (tipo === 'usuario') return formUsuario(item);
}

function modalForm(titulo, corpo, aoSalvar, { estreito = true } = {}) {
  const c = abrirModal(`<form novalidate>
    <div class="modal-cab"><h2>${titulo}</h2><button type="button" class="btn fantasma" data-fechar>✕</button></div>
    <div class="modal-corpo">${corpo}<p class="erro" id="form-erro"></p></div>
    <div class="modal-rod"><button type="button" class="btn" data-fechar>Cancelar</button><button class="btn primario" type="submit">Salvar</button></div>
  </form>`, { estreito });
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
    nome: '', modelo: MODELOS[0], ip: '', porta: 502, unit_id: 1, intervalo_ms: 1000, ativo: true, expansoes: 0, pontos: [],
    edificio_id: store.edificiosDo(store.salaoAtual())[0]?.id ?? store.estado.edificios[0]?.id,
  };
  if (id) {
    try { d = await api(`/dispositivos/${id}`); } catch (err) { return toast(err.message, 'erro'); }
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
    </div>`,
  async (f) => {
    const pontos = lerLinhasIO(f);
    const corpo = {
      // as linhas de I/O também têm campos "nome": f.nome seria uma lista, então busca o do cabeçalho
      nome: f.querySelector('.grade-form [name=nome]').value, edificio_id: Number(f.edificio_id.value), modelo: f.modelo.value, ip: f.ip.value.trim(),
      porta: Number(f.porta.value), unit_id: Number(f.unit_id.value), intervalo_ms: Number(f.intervalo_ms.value),
      expansoes: Number(f.expansoes.value), ativo: f.ativo.value === '1', pontos,
    };
    await api(id ? `/dispositivos/${id}` : '/dispositivos', { metodo: id ? 'PUT' : 'POST', corpo });
  }, { estreito: false });

  // Ao alterar o número de módulos de expansão, refaz a tabela preservando o que já foi preenchido
  c.querySelector('[name=expansoes]').addEventListener('change', (e) => {
    const atuais = lerLinhasIO(c);
    c.querySelector('.io-tabela tbody').innerHTML = linhasIO(Number(e.target.value), atuais);
  });

  // Interações da tabela de I/O
  c.querySelector('tbody').addEventListener('change', (e) => {
    const tr = e.target.closest('tr');
    if (e.target.name === 'monitorar') {
      tr.classList.toggle('desativado', !e.target.checked);
      if (!e.target.checked) tr.querySelector('[name=card]').checked = false; // card só para pontos monitorados
    }
    if (e.target.name === 'alarme_quando') habilitarCritico(tr);
    if (e.target.name === 'card' && e.target.checked) {
      tr.querySelector('[name=monitorar]').checked = true;
      tr.classList.remove('desativado');
    }
    if (e.target.name === 'categoria') {
      const lig = tr.querySelector('[name=texto_ligado]');
      const des = tr.querySelector('[name=texto_desligado]');
      const padroes = Object.values(SUGESTOES);
      // só substitui textos que ainda são sugestões automáticas
      if (padroes.some(([a, b]) => a === lig.value && b === des.value)) {
        [lig.value, des.value] = SUGESTOES[e.target.value] || SUGESTOES.generico;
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
        saida.textContent = `✔ Comunicação OK em ${r.tempo_ms} ms — valores lidos exibidos na tabela.`;
        r.entradas.forEach((v, i) => mostrarLeitura(c, `I${i + 1}`, v));
        r.saidas.forEach((v, i) => mostrarLeitura(c, `Q${i + 1}`, v));
      } else {
        saida.className = 'pequeno teste-erro';
        saida.textContent = `✖ Falha: ${r.erro}`;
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
      <td><input name="nome" value="${esc(p.nome || '')}" placeholder="${t === 'I' ? 'Ex.: Sensor presença portão' : 'Ex.: Sirene'}"></td>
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
      <td style="text-align:center">${t === 'Q' ? `<input type="checkbox" name="permite_comando" ${p.permite_comando ? 'checked' : ''} title="Permitir ligar/desligar pela dashboard">` : '<span class="mudo">—</span>'}</td>
      <td style="text-align:center;white-space:nowrap"><input type="checkbox" name="card" ${card ? 'checked' : ''} title="Exibir em um card lateral da Tela do mapa">${
        temPosicao ? ` <span class="mudo pequeno mono" title="Posição atual na Tela do mapa">${p.card_posicao < 4 ? 'E' : 'D'}${(p.card_posicao % 4) + 1}</span>` : ''}</td>
    </tr>`;
  }).join('');
}

/** "Crítico" só vale para pontos com condição de alarme. */
function habilitarCritico(tr) {
  const semAlarme = tr.querySelector('[name=alarme_quando]').value === 'nunca';
  const c = tr.querySelector('[name=critico]');
  c.disabled = semAlarme;
  if (semAlarme) c.checked = false;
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
      card: v('card').checked,
      card_posicao: v('card').checked && tr.dataset.cardPosicao !== '' ? Number(tr.dataset.cardPosicao) : null,
    };
  });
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
