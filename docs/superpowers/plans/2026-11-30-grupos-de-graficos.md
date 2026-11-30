# Grupos de gráficos nos cards da Tela do mapa — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Mostrar na Tela do mapa um card duplo com até 3 mini-gráficos empilhados (um por ponto AI), cadastrável como "Grupo de gráficos" (ex.: Caixa d'água), e passar os cards laterais de 4 para 5 por lado.

**Architecture:** Regras de posição/ocupação em módulo puro `src/cards.js` (testado) usado pela API; tabela nova `grupos_grafico` + `pontos.grupo_id`; `grafico.js` ganha um SVG compacto reaproveitado pelo card; a Tela do mapa passa a tratar "itens" (ponto avulso = 1 célula, grupo = 2 células). Histórico dos pontos de grupo é liberado ao visualizador.

**Tech Stack:** Node ≥ 20 CommonJS, Express 5, pg, ES modules sem build, `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-30-grupos-de-graficos-design.md`

## Global Constraints

- Sem dependências novas e sem rede (CDN, fontes, bibliotecas de gráfico): SVG feito à mão.
- Nomes de variáveis, funções, colunas, rotas e mensagens em português do Brasil.
- Esquema só em `db/schema.sql`, idempotente (roda inteiro a cada inicialização, inclusive em bancos existentes).
- Posições de card: `TOTAL = 10`, `POR_LADO = 5`; 0–4 esquerda, 5–9 direita. Grupo ocupa `p` e `p+1` no mesmo lado.
- Grupo: 1 a 3 pontos AI do mesmo dispositivo; tipos `caixa_dagua | temperatura | generico`; histórico do card fixo em `6h`, atualizado a cada 60 s.
- Visualizador só lê o histórico de pontos que pertencem a um grupo; os demais continuam 403.
- Módulos do frontend testados no Node não tocam `document` ao serem importados.
- Testar o app em porta e banco próprios (ex.: `PORT=3101`, Postgres descartável, `DB_EMBUTIDO=false`), nunca na porta do usuário.
- Commits em português, descritivos (o quê e por quê), terminando com `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.
- Comandos de verificação: `npm test`, `node --check <arquivo>` (backend), `node --input-type=module --check < public/js/<arquivo>.js` (frontend).

## Review Focus

- Grupo na última célula de uma coluna (`p % 5 === 4`) ou com `p = 9`: rejeitado, nunca atravessa para o outro lado.
- Salão com células livres mas sem duas seguidas: erro claro ("sem 2 posições livres seguidas"), não "salão cheio".
- Banco antigo (cards 0–7): a migração desloca a coluna direita +1 **uma única vez**, mesmo com a inicialização rodando várias vezes.
- Membro do grupo desmarcado como monitorado ou excluído: o card mostra só os membros restantes; sem membros, o card some (a posição fica livre).
- Mini-gráfico sem amostras ou com CLP offline: mostra "Sem dados"/valor "—" e não quebra o card.
- Visualizador pedindo histórico de ponto fora de grupo: 403; de ponto em grupo: 200.
- Excluir o dispositivo apaga seus grupos; excluir um grupo devolve os pontos a "sem grupo" sem apagá-los.

---

### Task 1: Regras puras de posição dos cards (`src/cards.js`)

**Files:**
- Create: `src/cards.js`
- Test: `test/cards.test.js`

**Interfaces:**
- Produces (todas puras, `module.exports`):
  - `TOTAL = 10`, `POR_LADO = 5`
  - Item: `{ id: string, posicao: number | null, tamanho: 1 | 2 }` (ids como `"p12"` para ponto e `"g3"` para grupo).
  - `celulas(posicao: number, tamanho: 1|2): number[]` — `[p]` ou `[p, p+1]`.
  - `posicaoValida(posicao: number, tamanho: 1|2): boolean` — inteiro, dentro de 0..TOTAL−tamanho e (se tamanho 2) `posicao % POR_LADO !== POR_LADO − 1`.
  - `primeiraLivre(itens: Item[], tamanho: 1|2): number | null` — menor posição válida cujas células estão livres; `null` se não houver.
  - `mover(itens: Item[], id: string, destino: number): { ok: true, mudancas: {id: string, posicao: number}[] } | { ok: false, erro: string }`
  - `acomodar(itens: Item[]): { atribuicoes: {id: string, posicao: number}[], erro: string | null }` — mantém as posições válidas e sem sobreposição (em ordem de posição, depois id); itens com posição `null`, inválida ou sobreposta recebem `primeiraLivre`, grupos antes dos avulsos; `atribuicoes` traz só quem mudou/entrou.

- [ ] **Step 1: Escrever os testes em `test/cards.test.js`** (`node:test`, `require('../src/cards')`):
  - `celulas(3, 2)` → `[3, 4]`; `celulas(7, 1)` → `[7]`.
  - `posicaoValida`: `(4,2)` falso; `(9,2)` falso; `(3,2)` verdadeiro; `(9,1)` verdadeiro; `(10,1)` falso; `(-1,1)` falso; `(2.5,1)` falso.
  - `primeiraLivre`: com avulsos em 0 e 2, tamanho 2 → 3; com avulsos em 1 e 3 (esquerda sem duas células livres seguidas) e a direita livre, tamanho 2 → 5; tudo ocupado → `null`.
  - `mover`: avulso em 0 para célula livre 4 → `[{id:'p1',posicao:4}]`; avulso em 0 sobre avulso em 4 → troca (duas mudanças); grupo em 0–1 para 2 com avulsos em 2 e 3 → grupo em 2 e os avulsos nas células 0 e 1, na ordem original de posição; grupo para `4` → `{ok:false}`; avulso sobre célula coberta por grupo → `{ok:false, erro}` com "grupo"; grupo sobre outro grupo só troca se ocupam exatamente as mesmas células, senão `{ok:false}`.
  - `acomodar`: posições duplicadas → o segundo é realocado; grupo com `posicao:4` (inválida) é realocado; novo avulso sem posição com 10 células ocupadas → `erro` contendo "10 cards" e "5 de cada lado"; novo grupo com células livres mas sem par seguido → `erro` contendo "2 posições livres seguidas"; chamada repetida com o resultado aplicado → `atribuicoes: []` (idempotente).
- [ ] **Step 2: Rodar `node --test test/cards.test.js` e ver falhar** (módulo inexistente).
- [ ] **Step 3: Implementar `src/cards.js`** conforme as assinaturas acima. Mensagens de erro: avulso sem lugar → `Este salão já tem 10 cards na Tela do mapa (5 de cada lado). Desmarque "Card" em outro ponto antes de marcar este.`; grupo sem lugar → `Não há 2 posições livres seguidas na mesma coluna da Tela do mapa. Libere espaço antes de criar o grupo.`; mover sobre grupo → `Posição ocupada por um grupo de gráficos.`
- [ ] **Step 4: Rodar `node --test test/cards.test.js` e ver passar; rodar `npm test`.**
- [ ] **Step 5: Commit** — `feat(cards): regras puras de posição dos cards (10 células, grupos de 2)`.

---

### Task 2: Esquema do banco (grupos e 10 posições)

**Files:**
- Modify: `db/schema.sql` (linha do `card_posicao`, ~linha 94–96; novo bloco ao final da seção de pontos)
- Test: `test/esquema.test.js`

**Interfaces:**
- Produces: tabela `grupos_grafico(id SERIAL PK, dispositivo_id INTEGER NOT NULL REFERENCES dispositivos(id) ON DELETE CASCADE, nome TEXT NOT NULL, tipo TEXT NOT NULL DEFAULT 'generico' CHECK (tipo IN ('caixa_dagua','temperatura','generico')), card_posicao SMALLINT CHECK (card_posicao BETWEEN 0 AND 9), criado_em TIMESTAMPTZ NOT NULL DEFAULT now())`; colunas `pontos.grupo_id INTEGER REFERENCES grupos_grafico(id) ON DELETE SET NULL` e `pontos.grupo_ordem SMALLINT NOT NULL DEFAULT 0`; `pontos.card_posicao` com CHECK 0–9.

- [ ] **Step 1: Teste em `test/esquema.test.js`** ("schema tem os grupos de gráficos"): o texto do schema contém `CREATE TABLE IF NOT EXISTS grupos_grafico`, `"CHECK (tipo IN ('caixa_dagua', 'temperatura', 'generico'))"`, `ADD COLUMN IF NOT EXISTS grupo_id`, `ADD COLUMN IF NOT EXISTS grupo_ordem`, `card_posicao SMALLINT CHECK (card_posicao BETWEEN 0 AND 9)` e o nome `pontos_card_posicao_check` (bloco de migração).
- [ ] **Step 2: Rodar `node --test test/esquema.test.js` e ver falhar.**
- [ ] **Step 3: Editar `db/schema.sql`:** (a) trocar o comentário e o `CHECK` do `card_posicao` de pontos para 0–9 (0–4 esquerda, 5–9 direita); (b) logo depois, bloco `DO $$ ... $$` que, **só se** `pg_constraint` tiver `pontos_card_posicao_check` cuja definição contém `7`, faz `DROP CONSTRAINT`, `UPDATE pontos SET card_posicao = card_posicao + 1 WHERE card_posicao >= 4` e recria a constraint com 0–9 (a própria troca da constraint é a marca que impede um segundo deslocamento); (c) criar `grupos_grafico` e as colunas de `pontos` (a tabela antes da coluna `grupo_id`); (d) índice `idx_pontos_grupo ON pontos(grupo_id)`.
- [ ] **Step 4: Verificar no Postgres descartável** (porta/banco próprios): aplicar o schema num banco novo; criar outro banco, aplicar uma versão antiga do schema (`git show HEAD:db/schema.sql`), inserir pontos com `card_posicao` 3 e 4, aplicar o schema novo duas vezes e conferir com `SELECT card_posicao` que ficaram 3 e 5 (não 6). Rodar `node --test test/esquema.test.js` e `npm test`.
- [ ] **Step 5: Commit** — `feat(db): tabela grupos_grafico e cards de 0 a 9 com migração única da coluna direita`.

---

### Task 3: Validação de grupos (`src/grupos.js`)

**Files:**
- Create: `src/grupos.js`
- Test: `test/grupos.test.js`

**Interfaces:**
- Produces: `TIPOS_GRUPO = ['caixa_dagua','temperatura','generico']`, `MAX_PONTOS_GRUPO = 3`, e
  `validarGrupo(corpo: { nome?, tipo?, ponto_ids? }, pontosAI: {id:number, dispositivo_id:number}[], dispositivoId: number): { erro: string | null, valor: { nome: string, tipo: string, pontoIds: number[] } | null }`
  (`pontosAI` = todos os pontos AI do dispositivo, para checar pertencimento).

- [ ] **Step 1: Testes em `test/grupos.test.js`:** ok com `{nome:' Caixa d\'água ', tipo:'caixa_dagua', ponto_ids:[3,4,1]}` → `valor` com nome aparado e `pontoIds` na ordem recebida; erros (mensagens exatas): nome vazio → `Informe o nome do grupo`; tipo inválido → `Tipo de grupo inválido`; 0 pontos → `Escolha de 1 a 3 pontos analógicos`; 4 pontos → idem; id repetido → `Ponto repetido no grupo`; id que não é AI do dispositivo → `Ponto inválido: só entradas analógicas deste dispositivo`; `tipo` ausente vira `generico`.
- [ ] **Step 2: Rodar e ver falhar.**
- [ ] **Step 3: Implementar `src/grupos.js`** com as assinaturas acima (sem acesso a banco).
- [ ] **Step 4: Rodar `node --test test/grupos.test.js` e `npm test`.**
- [ ] **Step 5: Commit** — `feat(grupos): validação pura de grupos de gráficos (nome, tipo, 1 a 3 pontos AI)`.

---

### Task 4: API — grupos, posições e histórico do visualizador

**Files:**
- Modify: `src/routes/api.js` (`TOTAL_CARDS` linha ~26; gate do visualizador ~49–55; `/estado` ~59–86; `acomodarCards` ~205–230; trecho de upsert de AI ~300–335; `PUT /cards/posicao` ~488; `GET /pontos/:id/historico` ~511)
- Test: manual com Postgres descartável (as rotas não têm teste automatizado no projeto); `node --check src/routes/api.js`

**Interfaces:**
- Consumes: `cards.js` (Task 1), `grupos.js` (Task 3), esquema (Task 2).
- Produces (contrato do frontend):
  - `GET /api/estado` ganha `grupos: [{ id, dispositivo_id, nome, tipo, card_posicao }]`; cada ponto ganha `grupo_id` e `grupo_ordem` (já vêm do `SELECT *`).
  - `POST /api/grupos-grafico` (admin) `{ dispositivo_id, nome, tipo, ponto_ids }` → 201 com o grupo; `PUT /api/grupos-grafico/:id` (admin) `{ nome, tipo, ponto_ids }`; `DELETE /api/grupos-grafico/:id` (admin). Todas chamam `notificar('config', {})`.
  - `PUT /api/cards/posicao` aceita `{ ponto_id, posicao }` **ou** `{ grupo_id, posicao }`; responde `{ ok, alterados }` onde cada alterado é `{ tipo: 'ponto'|'grupo', id, card_posicao }`; e `notificar('cards', alterados)` com a mesma lista.
  - `GET /api/pontos/:id/historico` aceita visualizador somente se o ponto tem `grupo_id`.

- [ ] **Step 1: Trocar `TOTAL_CARDS` por `require('../cards')`** e reescrever `acomodarCards(cx, salaoId, novos = [], novosGrupos = [])` para: bloquear o salão (`FOR UPDATE` como hoje), montar `itens` (pontos com `card_posicao` + grupos do salão, `tamanho` 1/2, ids `p<id>`/`g<id>`, mais os `novos` sem posição), chamar `cards.acomodar`, `exigir(!erro, erro)` e gravar cada atribuição no respectivo `UPDATE`. Todos os chamadores atuais continuam funcionando.
- [ ] **Step 2: Pontos de grupo não são cards avulsos.** No upsert de AI, o `CASE` de `card_posicao` só mantém a posição se `$16 AND monitorar AND pontos.grupo_id IS NULL`, e `novos.push` só ocorre se o ponto não tem grupo (consultar `grupo_id` no `RETURNING`).
- [ ] **Step 3: `GET /estado`:** acrescentar `db.query('SELECT id, dispositivo_id, nome, tipo, card_posicao FROM grupos_grafico ORDER BY id')` ao `Promise.all` e `grupos` à resposta.
- [ ] **Step 4: CRUD dos grupos** (rotas `admin`): carregar os pontos AI do dispositivo (`id, dispositivo_id`) e usar `validarGrupo`; em transação: inserir/atualizar o grupo, `UPDATE pontos SET grupo_id = NULL, grupo_ordem = 0 WHERE grupo_id = $1`, depois, para cada id na ordem recebida, `UPDATE pontos SET grupo_id = $1, grupo_ordem = $i, card_posicao = NULL WHERE id = $2`; exigir que cada ponto não pertença a outro grupo (`Ponto já está em outro grupo`); no `POST`, chamar `acomodarCards(cx, salaoId, [], [novoGrupo])` (o salão vem do edifício do dispositivo); `DELETE` só apaga o grupo (o `ON DELETE SET NULL` solta os pontos).
- [ ] **Step 5: `PUT /cards/posicao`:** montar `itens` do salão como no Step 1, localizar o item (`ponto_id` ou `grupo_id`), chamar `cards.mover`, `exigir(ok, erro)`, gravar as `mudancas` e devolver/notificar `alterados` no formato do contrato. Validar `Requisição inválida` quando faltar id ou `posicao`.
- [ ] **Step 6: Histórico para visualizador:** no gate do visualizador, deixar passar `GET /pontos/:id/historico` (regex `^/pontos/\d+/historico$`) e trocar o guard `operador` da rota por um middleware que permite `operador`+ ou, para visualizador, só se `SELECT grupo_id FROM pontos WHERE id = $1` não for nulo (senão 403 `Permissão insuficiente`).
- [ ] **Step 7: Verificar manualmente** (Postgres descartável, `PORT=3101`, `DB_EMBUTIDO=false`, simulador + `npm run seed`): com `curl` e cookie de admin criar um grupo com 3 AI e conferir `/api/estado` (`grupos`, `grupo_id` nos pontos, `card_posicao` dos pontos agrupados `null`); mover o grupo com `PUT /api/cards/posicao`; tentar `posicao: 4` (esperar 400); com um usuário visualizador, `GET /api/pontos/<id>/historico?periodo=6h` → 200 para ponto de grupo e 403 para ponto fora de grupo; excluir o grupo e conferir que os pontos continuam. Rodar `node --check src/routes/api.js` e `npm test`.
- [ ] **Step 8: Commit** — `feat(api): grupos de gráficos, cards de grupo e histórico liberado ao visualizador só para pontos de grupo`.

---

### Task 5: SVG compacto reutilizável (`public/js/grafico.js`)

**Files:**
- Modify: `public/js/grafico.js` (constantes `L`, `A`, `MARGEM`; `geometria`; `svg`)
- Test: `test/grafico.test.js`

**Interfaces:**
- Produces: `export function montarSvg(h, periodo, esc, opcoes = { compacto: false }): string` — função pura (sem `document`); modo compacto usa `viewBox` `0 0 360 110`, margens menores, fonte 10, 3 marcas verticais e 3 rótulos de tempo, sem o `<div data-dica>` nem o `<rect data-captura>`. O modo normal mantém exatamente a saída atual (modal intacto). `h` é a resposta do histórico (`pontos, min, max, casas, unidade, alarme_alto, alarme_baixo`).
- A função interna `geometria` passa a receber as dimensões (`L`, `A`, `MARGEM`) em vez de usar as constantes do módulo; `abrirGrafico` continua usando o modo normal.

- [ ] **Step 1: Testes em `test/grafico.test.js`:** `montarSvg({pontos:[[t0,10],[t1,20]], min:10, max:20, casas:1, unidade:'m³', alarme_alto:18, alarme_baixo:12, periodo:'6h'}, '6h', (s)=>s, {compacto:true})` contém `viewBox="0 0 360 110"`, um `<path`, duas linhas tracejadas (`stroke-dasharray`) e **não** contém `data-captura`; o mesmo em modo normal contém `viewBox="0 0 760 340"` e `data-captura` (regressão do modal); sem limites (`null`) não gera linhas tracejadas.
- [ ] **Step 2: Rodar `node --test test/grafico.test.js` e ver falhar.**
- [ ] **Step 3: Refatorar** `svg`→`montarSvg` exportado com parâmetros de dimensão por modo, sem alterar o modo normal.
- [ ] **Step 4: Rodar `node --test test/grafico.test.js`, `npm test` e `node --input-type=module --check < public/js/grafico.js`.**
- [ ] **Step 5: Commit** — `refactor(grafico): extrai montarSvg com modo compacto para uso nos cards`.

---

### Task 6: Layout puro dos cards no frontend (`public/js/cards-layout.js`)

**Files:**
- Create: `public/js/cards-layout.js`
- Test: `test/cards-layout.test.js` (import dinâmico como `grafico.test.js`)

**Interfaces:**
- Produces: `export const POR_LADO = 5, TOTAL = 10;` e
  `colunaDeCelulas(itens: {chave: string, posicao: number, tamanho: 1|2}[], lado: 'esq'|'dir'): ({ tipo: 'item', chave: string, posicao: number, tamanho: 1|2 } | { tipo: 'vazio', posicao: number })[]` — percorre as 5 células do lado e devolve uma entrada por célula livre e uma por item (grupo = uma entrada que cobre 2 células; a segunda célula não gera entrada). Itens de grupo cujo par atravessaria o lado são ignorados.

- [ ] **Step 1: Testes:** com avulso em 0 e grupo em 2 (esq) → `[item p0, vazio 1, item g(2, tam 2), vazio 4]`; lado direito com grupo em 5 → `[item g(5), vazio 7, vazio 8, vazio 9]`; lista vazia → 5 `vazio`; grupo em 4 (inválido) é ignorado.
- [ ] **Step 2: Rodar e ver falhar. Step 3: Implementar. Step 4: Rodar `node --test test/cards-layout.test.js` e `npm test`.**
- [ ] **Step 5: Commit** — `feat(tela-mapa): layout puro das colunas de cards com grupos de 2 células`.

---

### Task 7: Tela do mapa — card de grupo, 5 por lado, mover grupos

**Files:**
- Modify: `public/js/tela-mapa.js` (constantes `POR_LADO`/`TOTAL`; `cardsDoSalao`; `desenharCards`/`card`; `moverCard`; `ligarArrasto`; `aoClicar`; `sair`), `public/js/app.js` (tratamento da mensagem `cards`, ~linha 193), `public/css/app.css` (`.tm-coluna` ~linha 321, cards ~325–352)
- Test: `node --input-type=module --check`; verificação visual no navegador (Step 6)

**Interfaces:**
- Consumes: `colunaDeCelulas`/`POR_LADO`/`TOTAL` (Task 6); `montarSvg` (Task 5); `GET /pontos/:id/historico?periodo=6h`; `store.estado.grupos` e `grupo_id/grupo_ordem` nos pontos (Task 4); `PUT /cards/posicao` com `{ponto_id|grupo_id, posicao}` e a mensagem WebSocket `cards` com itens `{tipo, id, card_posicao}`.

- [ ] **Step 1: `app.js`:** o handler de `cards` aplica `card_posicao` em `store.estado.grupos` quando `m.tipo === 'grupo'` e em `store.estado.pontos` caso contrário (mantendo compatibilidade com mensagens sem `tipo`).
- [ ] **Step 2: `tela-mapa.js` — itens e colunas:** `POR_LADO = 5`, `TOTAL = 10`; `itensDoSalao()` junta os pontos avulsos com card (como hoje) e os grupos do salão cujos dispositivos pertencem ao salão **e** que têm ao menos um membro monitorado; `desenharCards` usa `colunaDeCelulas` por lado. Célula vazia mantém `data-slot` (com a posição absoluta) como hoje.
- [ ] **Step 3: Card de grupo** (`cardGrupo(g, posicao)`): `<div class="tm-card grupo st-<pior estado> " data-grupo="id" data-slot="posicao">` com cabeçalho (ícone/rótulo do tipo: `caixa_dagua` "Caixa d'água", `temperatura` "Temperatura", `generico` "Gráficos") e, para cada membro monitorado em `grupo_ordem`, um bloco com nome, valor atual (`formatarValor`) e `<div data-mini="<pontoId>">` onde entra o `montarSvg(..., {compacto:true})`. Pior estado: alarme > sem comunicação > normal (reaproveitar `statusPonto`). `desenharCards` **não** refaz o SVG a cada mensagem: mantém um cache `Map<pontoId, {h, em}>` e só atualiza textos dos valores; o histórico é buscado ao montar e a cada 60 s (`setInterval` limpo em `sair()`), com `catch` que mostra "Sem dados" no bloco. Clique num bloco (operador+) abre `abrirGrafico(ponto)`; visualizador não abre o modal.
- [ ] **Step 4: Reorganizar:** `moverCard(chave, slot)` passa a aceitar item de grupo (arrastar/clicar em `data-grupo`), envia `{grupo_id|ponto_id, posicao}`, aplica a troca otimista usando as `mudancas` devolvidas e, se a API responder erro (ex.: posição ocupada por grupo), reverte e mostra `toast(err.message, 'erro')`. A dica do modo organizar passa a citar que grupos ocupam duas posições.
- [ ] **Step 5: CSS:** `.tm-coluna { grid-template-rows: repeat(5, minmax(0, 1fr)); }`; `.tm-card.grupo { grid-row: span 2; justify-content: flex-start; }` com blocos em coluna (cada bloco `flex: 1; min-height: 0`), SVG `width: 100%; height: 100%`; no media query do celular (≤760 px) `.tm-card.grupo { grid-row: auto; min-height: 320px }`. Estado em alarme reutiliza `st-al`/`piscar-fundo`.
- [ ] **Step 6: Verificar no navegador** (app em porta própria com Postgres descartável, `npm run simulador`, `npm run seed`, grupo criado pela API da Task 4): `playwright-cli open --browser chromium http://localhost:<porta>/#/tela-mapa`, tela 1920×1080 e 1366×768: card duplo com 3 mini-gráficos legíveis, 5 cards por lado, arrastar o grupo troca com avulsos, grupo sobre a última célula é recusado com toast; parar o simulador e ver "sem comunicação"; logar como visualizador e confirmar que os gráficos carregam e que clicar neles não abre modal. Rodar `node --input-type=module --check < public/js/tela-mapa.js` e `npm test`.
- [ ] **Step 7: Commit** — `feat(tela-mapa): card duplo de grupo com mini-gráficos empilhados e 5 cards por lado`.

---

### Task 8: Configuração — cadastro de grupos de gráficos

**Files:**
- Modify: `public/js/config.js` (`abaDispositivos` ~80–98; `aoClicar` ~205; `linhasAI` ~549–575 para desabilitar "Card" de membros; novo `abrirGrupos(dispositivoId)`/`formGrupo(...)`)

**Interfaces:**
- Consumes: `POST/PUT/DELETE /api/grupos-grafico` (Task 4), `store.estado.grupos`, `modalForm`, `abrirModal`, `confirmar`, `recarregarEstado`.

- [ ] **Step 1: Botão "Grupos" na linha do dispositivo** (`data-grupos="<id>"`, ao lado de Editar) tratado em `aoClicar`, abrindo `abrirGrupos(id)`: modal com a lista de grupos do CLP (nome, tipo, pontos em ordem) e botões Novo/Editar/Excluir (com `confirmar`). Sem pontos AI monitorados no CLP: mensagem "Cadastre e monitore entradas analógicas (AI) neste dispositivo primeiro".
- [ ] **Step 2: `formGrupo(dispositivoId, grupo?)`** via `modalForm`: campos nome, tipo (`<select>` com `Caixa d'água`, `Temperatura`, `Genérico`) e três `<select>` ordenados "1º/2º/3º gráfico" listando os AI do CLP (opção vazia permitida a partir do 2º; um ponto não pode repetir nem estar em outro grupo — mostrar "(em outro grupo)" desabilitado). Salvar chama a rota correspondente com `ponto_ids` na ordem; erros da API aparecem em `#form-erro`.
- [ ] **Step 3: Tabela de AI:** linhas de pontos com `grupo_id` mostram a coluna "Card" desabilitada com `title="Este ponto está num grupo de gráficos"`; `lerLinhasAI` continua enviando `card: false` para eles.
- [ ] **Step 4: Verificar no navegador** (como admin, app em porta própria): criar "Caixa d'água" com 3 AI, conferir o card na Tela do mapa, editar a ordem, tentar reusar um ponto de outro grupo (erro), excluir o grupo e ver os pontos voltarem à lista. `node --input-type=module --check < public/js/config.js` e `npm test`.
- [ ] **Step 5: Commit** — `feat(config): cadastro de grupos de gráficos por dispositivo`.

---

### Task 9: Documentação e demo

**Files:**
- Modify: `README.md` (seção de cards/Tela do mapa e de pontos analógicos; tabela de mensagens WebSocket/rotas), `AGENTS.md` (estrutura: `src/cards.js`, `src/grupos.js`, `public/js/cards-layout.js`; convenção: 5 por lado, grupos de 2 células, histórico do visualizador só para pontos de grupo), `tools/seed.js` (se o seed já cria pontos AI: criar também um grupo demo "Caixa d'água" com eles; senão, não alterar)

- [ ] **Step 1: Atualizar o README** (cards 5 por lado, grupos de gráficos e como cadastrar, tipos, limite de 3 pontos, período fixo de 6 h, permissão do visualizador) e o **AGENTS.md** (apenas fatos duráveis, sem estado de andamento).
- [ ] **Step 2: Seed:** conferir `tools/seed.js` e, se houver AI, acrescentar o grupo demo; rodar `npm run seed` num banco descartável e ver o card na Tela do mapa.
- [ ] **Step 3: `npm test` completo e `node --check` nos arquivos de backend alterados.**
- [ ] **Step 4: Commit** — `docs: grupos de gráficos, 5 cards por lado e regra de histórico do visualizador`.
