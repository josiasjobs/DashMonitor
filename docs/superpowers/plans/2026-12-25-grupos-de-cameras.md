# Grupos de câmeras Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Agrupar as câmeras de um local e escolher, num menu lateral em árvore, qual grupo aparece na grade.

**Architecture:** Grupos no PostgreSQL, entregues por `GET /api/estado` e alterados por `/api/grupos-camera`. Uma regra pura (`grupos-cameras.js`) e um componente de menu (`menu-grupos.js`) são compartilhados pelas telas Câmeras e Tela de câmeras.

**Tech Stack:** Node ≥ 20 (CommonJS), Express 5, pg, ES modules sem bundler, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-25-grupos-de-cameras-design.md`

## Global Constraints

- Tudo em português (nomes, rotas, textos). Offline, sem dependências novas.
- `db/schema.sql` idempotente; PostgreSQL 13+.
- Template strings no frontend sempre com `esc()`; módulo testado no Node não toca `document` ao ser importado.
- Um nível de grupos; sem item "Todas as câmeras"; sem ícone de pasta (usar quadradinhos `▦`).
- Criar/editar/excluir: admin e operador. Visualizador só escolhe.
- Nunca testar com o banco embutido em uso nem na porta padrão (ver AGENTS.md).
- Commits descritivos, terminando em `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`. Não há ESLint/Prettier configurados no projeto: seguir o estilo existente.

## Review Focus

1. Grupo selecionado sem câmera ativa: a grade diz "Este grupo não tem câmeras.", não "Nenhuma câmera ativa neste local".
2. Grupo selecionado é excluído em outro navegador: a tela volta a mostrar todas, sem ficar vazia.
3. Backup/restauração: os grupos não podem se perder; backup antigo (sem eles) continua válido.
4. Câmera de outro local (ou inexistente) enviada à API: HTTP 400, nada gravado.
5. Favoritas/destaque de um grupo não podem alterar as de outro nem as já salvas hoje.

---

### Task 1: Esquema, validação, API e backup

**Files:**
- Modify: `db/schema.sql` (após `idx_cameras_local`), `src/routes/api.js` (`/estado` e seção de câmeras), `src/backup.js`, `README.md` (tabelas do banco e API)
- Create: `src/cameras/grupos.js`
- Test: `test/cameras-grupos.test.js`, `test/backup.test.js`, `test/esquema.test.js`

**Interfaces:**
- Produces: `validarGrupoCameras(corpo, exigir) -> { nome: string, cameras: number[] }`
- Produces: `estado.grupos_camera: Array<{ id, local_id, nome, cameras: number[] }>`
- Produces: `POST /api/grupos-camera {local_id, nome, cameras}` (201), `PUT /api/grupos-camera/:id {nome, cameras}`, `DELETE /api/grupos-camera/:id`; todas `operador` e seguidas de `notificar('config', {})`.

- [ ] **Step 1: Testes que falham**

`test/cameras-grupos.test.js`, com `exigir = (c, m) => { if (!c) throw new Error(m); }`:

```js
assert.deepStrictEqual(validarGrupoCameras({ nome: ' Portaria ', cameras: [2, '3', 2] }, exigir), { nome: 'Portaria', cameras: [2, 3] });
assert.deepStrictEqual(validarGrupoCameras({ nome: 'Vazio' }, exigir), { nome: 'Vazio', cameras: [] });
assert.throws(() => validarGrupoCameras({ nome: '  ' }, exigir), /nome do grupo/);
assert.throws(() => validarGrupoCameras({ nome: 'x', cameras: ['a'] }, exigir), /Câmera inválida/);
```

`test/backup.test.js`: com `base(3, {...})`, grupos e itens válidos passam em `B.validar`; item com `camera_id: 99` lança `/cameras inexistente/`; item com `grupo_id: 99` lança `/grupos_camera inexistente/`; `base(3)` sem as tabelas continua válido.

`test/esquema.test.js`: o esquema contém `CREATE TABLE IF NOT EXISTS grupos_camera` e `CREATE TABLE IF NOT EXISTS grupos_camera_itens`.

- [ ] **Step 2:** `npm test` → os testes novos falham.

- [ ] **Step 3: Implementar**

Esquema:
- `grupos_camera(id SERIAL PK, local_id INTEGER NOT NULL REFERENCES locais ON DELETE CASCADE, nome TEXT NOT NULL)`
- `grupos_camera_itens(id SERIAL PK, grupo_id … REFERENCES grupos_camera ON DELETE CASCADE, camera_id … REFERENCES cameras ON DELETE CASCADE, UNIQUE (grupo_id, camera_id) DEFERRABLE INITIALLY DEFERRED)`. O `id` é exigido pelo backup.

Backup: as duas tabelas entram em `TABELAS` (depois de `cameras`), `OPCIONAIS`, `EXECUCAO` (lista vazia) e `PAIS`. `VERSAO` continua 3.

API: em `/estado`, `cameras` de cada grupo vem de `array_agg` com `LEFT JOIN` (grupo vazio → `[]`). Gravação em `db.transacao`; cada câmera precisa existir no local do grupo, senão `exigir(false, 'A câmera escolhida é de outro local')`; o PUT substitui a lista inteira. Grupo inexistente: `'Grupo não encontrado'`.

- [ ] **Step 4:** `npm test` e `node --check` nos arquivos do backend → tudo passa.

- [ ] **Step 5: Verificar a API** com PostgreSQL descartável (`/usr/lib/postgresql/16/bin/initdb` no scratchpad, porta própria), app com `PORT=3101 DB_EMBUTIDO=false DATABASE_URL=…`: criar/editar/excluir grupo; câmera de outro local → 400; visualizador recebe 403 no POST e vê `grupos_camera` no `/estado`; exportar e restaurar backup mantém os grupos.

- [ ] **Step 6: Commit** — "feat(cameras): grupos de câmeras no banco, na API e no backup".

### Task 2: Regra pura e menu lateral na tela Câmeras

**Files:**
- Create: `public/js/grupos-cameras.js`, `public/js/menu-grupos.js`, `public/js/modal-camera.js`
- Modify: `public/js/cameras.js`, `public/js/tela-cameras.js` (só passar a usar `modal-camera.js`), `public/css/app.css`, `README.md`
- Test: `test/grupos-cameras.test.js`

**Interfaces:**
- Consumes: `estado.grupos_camera` e as rotas da Task 1.
- Produces (`grupos-cameras.js`, sem DOM):
  - `gruposDoLocal(grupos, localId, cameras) -> Array<{ id, nome, cameras: Camera[] }>` — ordem `localeCompare` pt-BR; só as câmeras recebidas (as ativas).
  - `filtrarPorGrupo(cameras, grupos, grupoId) -> { grupoId: number|null, cameras: Camera[] }` — grupo inexistente → `null` e todas.
  - `alternarGrupo(atual, clicado) -> number|null` — mesmo grupo → `null`.
- Produces (`modal-camera.js`): `abrirModalCamera(camera)`, `fecharModalCamera()`, `cameraNoModal() -> id|null`.
- Produces (`menu-grupos.js`): `criarMenuGrupos(container, { localId, cameras, aoMudar, podeEditar }) -> { grupoId(), cameras(), desenhar(cameras), alternarMenu() }`, onde `cameras()` devolve a lista filtrada e `aoMudar` é chamado quando o grupo selecionado muda.

- [ ] **Step 1: Testes que falham** com `cameras = [{id:1},{id:2},{id:3}]` e grupos `[{id:10,local_id:1,nome:'Portaria',cameras:[2,9]},{id:11,local_id:1,nome:'Ágora',cameras:[]},{id:12,local_id:2,nome:'Outro',cameras:[1]}]`:
  - `gruposDoLocal(grupos, 1, cameras).map(g => g.id)` → `[11, 10]`; câmeras do 10 → só a 2.
  - `filtrarPorGrupo(cameras, grupos, 10)` → `{ grupoId: 10, cameras: [{id:2}] }`; com 11 → `cameras: []`; com 99 ou `null` → `grupoId: null` e as três.
  - `alternarGrupo(10, 10) === null`; `alternarGrupo(10, 11) === 11`; `alternarGrupo(null, 10) === 10`.

- [ ] **Step 2:** `npm test` → falha (módulo não existe).

- [ ] **Step 3: Implementar**
  - `filtrarPorGrupo` recebe os grupos já restritos ao local.
  - Menu: árvore com seta `▸/▾`, ícone `▦`, nome e quantidade; grupo selecionado destacado; câmera da lista abre o modal. Grupo e aberto/fechado em `armazenado('grupos-menu:<localId>', { grupo: null, aberto: true })`; grupos expandidos só em memória.
  - Sem grupos: "Nenhum grupo criado." Com `podeEditar`: botão `+` e, por grupo, editar e excluir (com `confirm`). Formulário: nome + caixas de marcar com as câmeras ativas do local; salvar preserva as inativas que já eram do grupo.
  - `cameras.js`: botão `▦ Grupos` na barra; menu à esquerda da grade; grade usa `menu.cameras()`; texto do Review Focus 1 para grupo vazio. No evento `config`, redesenhar o menu mesmo que a grade não mude.
  - Em telas estreitas (`max-width: 760px`) o menu fica acima da grade.

- [ ] **Step 4:** `npm test` e `node --input-type=module --check` em cada arquivo de `public/js` alterado → passa.

- [ ] **Step 5: Verificar no navegador** (Playwright CLI, porta 3101): criar, renomear, filtrar, desmarcar, excluir o grupo selecionado, fechar/abrir o menu, ampliar câmera pela árvore.

- [ ] **Step 6: Commit** — "feat(cameras): menu lateral de grupos na tela Câmeras".

### Task 3: Grupos na Tela de câmeras

**Files:**
- Modify: `public/js/tela-cameras.js`, `public/js/grupos-cameras.js`, `public/css/app.css`, `README.md`, `AGENTS.md` (estrutura)
- Test: `test/grupos-cameras.test.js`

**Interfaces:**
- Consumes: `criarMenuGrupos` (`podeEditar: false`).
- Produces: `chavePrefsTela(localId, grupoId) -> string` — `null` → `cameras-tela:<local>` (a chave de hoje); senão `cameras-tela:<local>:g<grupo>`.

- [ ] **Step 1: Testes que falham:** `chavePrefsTela(1, null) === 'cameras-tela:1'`; `chavePrefsTela(1, 10) === 'cameras-tela:1:g10'`.
- [ ] **Step 2:** `npm test` → falha.
- [ ] **Step 3: Implementar.** Botão `▦ Grupos` no topo; menu à esquerda de `.tc-grade`. Grade, destaque, favoritas e "Escolher câmeras" usam `menu.cameras()`; o modal continua válido para qualquer câmera ativa do local. Trocar de grupo recarrega `prefs` e chama `sincronizar()` (câmeras em comum não reconectam). Se o grupo ainda não tem preferências, herda só o `layout` atual. Texto do Review Focus 1 para grupo vazio.
- [ ] **Step 4:** `npm test` e verificação de sintaxe → passa.
- [ ] **Step 5: Verificar no navegador** como admin e visualizador: trocar de grupo nos dois layouts, favoritas independentes, recarregar a página mantém a escolha, excluir em outra aba o grupo selecionado volta a todas.
- [ ] **Step 6: Commit** — "feat(tela-cameras): escolha do grupo exibido na grade principal".
