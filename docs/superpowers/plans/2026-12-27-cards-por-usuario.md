# Cards por usuário e cards de comando — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** cada usuário arruma os próprios cards do Painel de monitoramento, inclusive cards que acionam os comandos de rede liberados para ele.

**Architecture:** regras puras de arrumação em `src/layout.js` (sobre `src/cards.js`); duas tabelas novas (`usuario_comandos`, `usuario_layouts`); o servidor calcula a tela efetiva do usuário e a entrega pronta em `/api/estado`, o navegador só desenha e envia operações (`mover`, `colocar`, `remover`).

**Tech Stack:** Node.js ≥ 20 (CommonJS), Express 5, PostgreSQL 13+, `ws`, ES modules sem build, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-27-cards-por-usuario-design.md`

## Global Constraints

- Tudo em português do Brasil (código, mensagens, interface). Sem dependências novas e sem rede externa.
- `db/schema.sql` idempotente; bancos existentes mantêm os cards atuais como arrumação padrão.
- O servidor recusa comando não liberado; a permissão é lida do banco a cada pedido.
- Monitor só organiza e aciona com a tela `mapa` liberada. Só comandos de rede; saídas Q não.
- Frontend: template strings com `esc()`; HTTP via `api()`; colunas numéricas não usam `NUMERIC`.
- Arrumações e permissões ficam fora do backup. Acionamentos seguem registrados em `eventos`.
- Formatar com Prettier **não** é aplicado neste plano: o repositório não o usa, e reformatar arquivos inteiros esconderia a mudança.
- Commit ao fim de cada tarefa, mensagem descritiva, terminando com `Co-Authored-By: Claude Sonnet 5.6 <noreply@anthropic.com>`.

## Review Focus

1. Permissão retirada (ou comando excluído) com o card na tela → o card some e o `POST` responde 403/erro, sem acionar.
2. Item salvo na arrumação que foi excluído, desmarcado ou virou membro de grupo → posição fica livre, sem erro.
3. Grupo de gráficos escolhido na última linha da coluna → sobe uma posição.
4. Monitor sem a tela Painel chamando a API direto → 403.
5. Restaurar um backup antigo (sem `pontos.card`) → os cards continuam marcados.

---

### Tarefa 1: regras puras da arrumação (`src/layout.js`) e cards sem limite

**Files:**
- Create: `src/layout.js`, `test/layout.test.js`
- Modify: `src/cards.js` (`acomodar`), `test/cards.test.js`, `src/telas.js`, `test/telas.test.js`

**Interfaces — Produces:**
- Chaves: `p<id>` (ponto), `g<id>` (grupo, tamanho 2), `c<id>` (comando). Card = `{ chave: string, posicao: number }`.
- `layout.chaveValida(chave) -> boolean` (`/^[pgc][1-9]\d*$/`); `layout.tamanhoDe(chave) -> 1 | 2`
- `layout.efetivo(salvo: Card[] | null, padrao: Card[], disponiveis: Set<string>) -> Card[]`: usa `salvo ?? padrao`, descarta chave fora de `disponiveis`, posição inválida (`cards.posicaoValida`), chave repetida e sobreposição (a primeira vence).
- `layout.aplicar(atual: Card[], { acao, chave, posicao }, disponiveis) -> { ok: true, cards } | { ok: false, erro }`
- `telas.podeAcionar(usuario, liberado: boolean) -> boolean`: admin sempre; visualizador só com tela `mapa` **e** `liberado`.
- `cards.acomodar(itens) -> { atribuicoes }`: quem não cabe fica sem posição (sem `erro`).

- [ ] **Passo 1: testes que falham** — `test/layout.test.js`:

```js
const test = require('node:test');
const assert = require('node:assert');
const L = require('../src/layout');

const c = (chave, posicao) => ({ chave, posicao });
const tudo = new Set(['p1', 'p2', 'p3', 'g1', 'c1']);

test('efetivo: sem arrumação salva usa a padrão; salva vazia continua vazia', () => {
  assert.deepStrictEqual(L.efetivo(null, [c('p1', 0)], tudo), [c('p1', 0)]);
  assert.deepStrictEqual(L.efetivo([], [c('p1', 0)], tudo), []);
});

test('efetivo: ignora item indisponível, posição inválida, repetido e sobreposto', () => {
  const salvo = [c('p9', 0), c('g1', 4), c('p1', 1), c('p1', 2), c('p2', 1), c('p3', 10)];
  assert.deepStrictEqual(L.efetivo(salvo, [], tudo), [c('p1', 1)]);
});

test('colocar substitui quem estava na posição', () => {
  const r = L.aplicar([c('p1', 0)], { acao: 'colocar', chave: 'c1', posicao: 0 }, tudo);
  assert.deepStrictEqual(r, { ok: true, cards: [c('c1', 0)] });
});

test('colocar item que já está na tela troca de lugar', () => {
  const r = L.aplicar([c('p1', 0), c('p2', 1)], { acao: 'colocar', chave: 'p2', posicao: 0 }, tudo);
  assert.deepStrictEqual(r.cards, [c('p2', 0), c('p1', 1)]);
});

test('colocar grupo na última linha sobe uma posição e remove os dois cobertos', () => {
  const r = L.aplicar([c('p1', 3), c('p2', 4)], { acao: 'colocar', chave: 'g1', posicao: 4 }, tudo);
  assert.deepStrictEqual(r.cards, [c('g1', 3)]);
});

test('colocar recusa item indisponível e posição fora da faixa', () => {
  assert.strictEqual(L.aplicar([], { acao: 'colocar', chave: 'c9', posicao: 0 }, tudo).ok, false);
  assert.strictEqual(L.aplicar([], { acao: 'colocar', chave: 'p1', posicao: 10 }, tudo).ok, false);
});

test('mover troca dois avulsos; remover tira o card', () => {
  const atual = [c('p1', 0), c('c1', 5)];
  assert.deepStrictEqual(L.aplicar(atual, { acao: 'mover', chave: 'p1', posicao: 5 }, tudo).cards, [c('c1', 0), c('p1', 5)]);
  assert.deepStrictEqual(L.aplicar(atual, { acao: 'remover', chave: 'p1' }, tudo).cards, [c('c1', 5)]);
});

test('ação desconhecida é recusada', () => {
  assert.strictEqual(L.aplicar([], { acao: 'x', chave: 'p1', posicao: 0 }, tudo).ok, false);
});
```

`aplicar` devolve os cards ordenados por `posicao`. Em `test/telas.test.js`:

```js
test('podeAcionar: admin sempre; monitor só liberado e com a tela Painel', () => {
  assert.ok(T.podeAcionar({ papel: 'admin' }, false));
  assert.ok(T.podeAcionar({ papel: 'visualizador', telas: ['mapa'] }, true));
  assert.ok(!T.podeAcionar({ papel: 'visualizador', telas: ['mapa'] }, false));
  assert.ok(!T.podeAcionar({ papel: 'visualizador', telas: ['cameras'] }, true));
});
```

Em `test/cards.test.js`, substituir os testes de "local cheio" e "grupo sem duas células" por asserções de `assert.deepStrictEqual(r, { atribuicoes: [] })` e remover as demais asserções de `erro` de `acomodar`.

- [ ] **Passo 2:** `npm test` → falha (`Cannot find module '../src/layout'`, `podeAcionar is not a function`).
- [ ] **Passo 3:** implementar. `aplicar`: `colocar` de chave ausente remove os que cruzam as células de destino; de chave presente, e `mover`, usam `cards.mover`; grupo com `posicao % POR_LADO === POR_LADO - 1` vira `posicao - 1` antes. Em `cards.js`, remover `MSG_SEM_LUGAR_*` e fazer `continue` quando não há lugar.
- [ ] **Passo 4:** `npm test` → tudo passa.
- [ ] **Passo 5:** commit.

### Tarefa 2: banco, backup e marca "Card" sem limite

**Files:**
- Modify: `db/schema.sql`, `src/backup.js` (`adaptar`), `src/routes/api.js` (`itensDoLocal`, `acomodarCards`, `salvarPontos`, salvar AI, `salvarGrupo`), `public/js/config.js`
- Test: `test/esquema.test.js`, `test/backup.test.js`

**Interfaces — Produces:** coluna `pontos.card BOOLEAN NOT NULL DEFAULT FALSE`; `card_posicao` passa a ser só a posição na arrumação padrão (nula se não couber). Tabelas:

```sql
CREATE TABLE IF NOT EXISTS usuario_comandos (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  comando_id INTEGER NOT NULL REFERENCES comandos(id) ON DELETE CASCADE,
  PRIMARY KEY (usuario_id, comando_id)
);
CREATE TABLE IF NOT EXISTS usuario_layouts (
  usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  local_id   INTEGER NOT NULL REFERENCES locais(id) ON DELETE CASCADE,
  cards      JSONB NOT NULL,
  PRIMARY KEY (usuario_id, local_id)
);
```

Migração da coluna (depois do bloco que migra `card_posicao` de 0–7 para 0–9):

```sql
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns
                  WHERE table_schema = current_schema() AND table_name = 'pontos' AND column_name = 'card') THEN
    ALTER TABLE pontos ADD COLUMN card BOOLEAN NOT NULL DEFAULT FALSE;
    UPDATE pontos SET card = (card_posicao IS NOT NULL);
  END IF;
END $$;
```

- [ ] **Passo 1: testes que falham** — em `test/esquema.test.js`, conferir os trechos `CREATE TABLE IF NOT EXISTS usuario_comandos`, `CREATE TABLE IF NOT EXISTS usuario_layouts`, `ADD COLUMN card BOOLEAN NOT NULL DEFAULT FALSE`. Em `test/backup.test.js`:

```js
test('adaptar: backup sem pontos.card marca os que têm posição', () => {
  const b = { versao: 3, tabelas: { pontos: [{ id: 1, card_posicao: 2 }, { id: 2, card_posicao: null }, { id: 3, card_posicao: null, card: true }] } };
  assert.deepStrictEqual(adaptar(b).tabelas.pontos.map((p) => p.card), [true, false, true]);
});
```

- [ ] **Passo 2:** `npm test` → falha.
- [ ] **Passo 3:** schema como acima. Em `adaptar`, o preenchimento de `card` vale para qualquer versão (hoje a função retorna cedo para a versão atual; a regra fica antes desse retorno, sem alterar o objeto recebido).
- [ ] **Passo 4:** API e formulário do CLP:
  - `salvarPontos` e AI: gravar `card = p.card && p.monitorar`; `card_posicao` é mantida só quando `card`. Remover o array `novos`.
  - `itensDoLocal`: pontos com `p.card AND p.monitorar AND p.grupo_id IS NULL` (posição pode ser nula). `acomodarCards(cx, localId)` perde o parâmetro `novos` e o `exigir(!erro)`.
  - `salvarGrupo`: membros recebem `card = FALSE` junto de `card_posicao = NULL`.
  - `config.js`: checkbox marcado por `p.card`; remover o bloqueio de quantidade ao marcar "Card" (handlers de `e.target.name === 'card'`); textos de ajuda passam a "Card: disponível para os cards do Painel de monitoramento"; o selo de posição usa `< 5 ? 'E' : 'D'` e `% 5 + 1`.
- [ ] **Passo 5:** `npm test`, `node --check src/routes/api.js`, `node --input-type=module --check < public/js/config.js` → sem erros. Commit.

### Tarefa 3: API — tela do usuário, arrumação, acionamento e permissões

**Files:**
- Create: `src/tela-usuario.js`
- Modify: `src/routes/api.js`, `public/js/app.js`

**Interfaces — Consumes:** `layout.efetivo`, `layout.aplicar`, `layout.chaveValida`, `telas.podeAcionar`, `telas.podeTela`.

**Interfaces — Produces:**
- `telaDoUsuario(cx, usuario) -> { meus_comandos: number[], tela_cards: { [localId]: Card[] }, tela_itens: { [localId]: string[] } }`, somado à resposta de `GET /api/estado`. `meus_comandos`: admin = todos; Monitor = os de `usuario_comandos`. `tela_itens`: pontos `card && monitorar && !grupo_id`, todos os grupos e os comandos de `meus_comandos`, do local. Padrão = pontos e grupos com `card_posicao`.
- `PUT /api/layout/:localId` corpo `{ acao, chave, posicao }` → `{ ok: true, cards: Card[] }`.
- `GET /api/usuarios` devolve `comandos: number[]`; `POST`/`PUT /api/usuarios` aceitam `comandos` (ausente no PUT = não muda; admin grava lista vazia; id inexistente é ignorado).
- WebSocket `layout` `{ usuario_id }` (`null` = todos).

- [ ] **Passo 1:** `src/tela-usuario.js` como acima.
- [ ] **Passo 2:** em `api.js`:
  - liberar ao Monitor `PUT /layout/:id` e `POST /comandos/:id/acionar` no middleware (por regex, como o histórico);
  - `PUT /layout/:localId`: sem a tela `mapa` → 403; valida `chaveValida(chave)`; em transação trava a linha do usuário (`SELECT ... FOR UPDATE`; inexistente → 403), calcula a tela efetiva, `aplicar`, `exigir(r.ok, r.erro)`, grava com `ON CONFLICT (usuario_id, local_id) DO UPDATE`; depois `notificar('layout', { usuario_id })`;
  - `POST /comandos/:id/acionar`: troca o `admin` por uma checagem com `podeAcionar(req.usuario, liberado)`, `liberado` lido de `usuario_comandos`; negado → 403 `{ erro: 'Permissão insuficiente' }` **antes** de consultar o comando;
  - usuários: salvar `usuario_comandos` na mesma transação do usuário; no PUT, `notificar('layout', { usuario_id })`;
  - remover `PUT /cards/posicao`, `gravarPosicoes` passa a não devolver o formato do contrato.
- [ ] **Passo 3:** `app.js`: remover `aplicarCards` e a mensagem `cards`; mensagem `layout` com `usuario_id` igual ao da sessão (ou `null`) chama `recarregarDepois('layout')`.
- [ ] **Passo 4:** `npm test`, `node --check` em `src/tela-usuario.js` e `src/routes/api.js`.
- [ ] **Passo 5: verificação da API num banco descartável.** `initdb` em `<scratchpad>/pg` com `/usr/lib/postgresql/16/bin`, porta 5544; app com `PORT=3101 DB_EMBUTIDO=false DATABASE_URL=...` e `MODBUS_ENABLED` ligado; simulador em `127.0.0.1:5020–5022` (se as portas já estiverem em uso, usar o que está lá só para leitura e **não** acionar nada: nesse caso subir outro em portas livres). `npm run seed` com o mesmo ambiente, mais um comando de rede e um usuário Monitor. Conferir com `curl`, guardando os cookies:

| Pedido (como Monitor) | Esperado |
|---|---|
| `POST /api/comandos/<não liberado>/acionar` | 403 |
| `POST /api/comandos/<liberado>/acionar` | 200 e evento com o nome dele |
| `PUT /api/layout/<local>` colocar `c<liberado>` | 200; `/api/estado` dele traz o card; o do admin não muda |
| o mesmo após retirar a permissão | card some; acionar → 403 |
| Monitor só com a tela Câmeras nos dois pedidos | 403 |

- [ ] **Passo 6:** commit.

### Tarefa 4: interface — lista de escolha, card de comando e usuários

**Files:**
- Create: `public/js/card-escolha.js`
- Modify: `public/js/tela-mapa.js`, `public/js/config.js`, `public/css/app.css`

**Interfaces — Consumes:** `store.estado.{tela_cards, tela_itens, meus_comandos, comandos}`, `PUT /layout/:localId`, `acionarComando(id, valor)` de `painel.js`.

**Interfaces — Produces:** `abrirEscolha({ localId, posicao, atual: string | null, aoEscolher: (operacao) => void })`, com `operacao = { acao: 'colocar' | 'remover', chave, posicao }`.

- [ ] **Passo 1:** `card-escolha.js`: modal estreito (`abrirModal`) com título da posição, abas `.abas` "Itens" e "Comandos", uma linha-botão por item (nome, CLP · endereço, e "na tela" quando já posicionado), texto de vazio em cada aba e botão "Remover card" quando `atual`.
- [ ] **Passo 2:** `tela-mapa.js`:
  - `itensDoLocal()` passa a ler `tela_cards[localId]`, resolvendo cada chave em `{ chave, posicao, tamanho, ponto | grupo | comando }`;
  - `cardComando(c, slot)`: nome, nome do CLP, botão "Acionar" (com `pulso_ms`) ou "Ligar"/"Desligar", `data-cmd-rede`; CLP sem `online && monitorando` → botões `disabled` e status "Sem comunicação";
  - botão "Organizar cards" para todo usuário com a tela; clique numa posição (cheia ou vazia) no modo de edição abre a escolha; some a troca por dois cliques (`escolhido`); arrastar envia `{ acao: 'mover' }`;
  - fora do modo de edição, `[data-cmd-rede]` chama `acionarComando`;
  - atualizar a dica do topo e `atualizar(motivo)` (`layout` redesenha os cards e recarrega os históricos).
- [ ] **Passo 3:** `config.js`, `formUsuario`: fieldset "Comandos de rede liberados" (só para Monitor), checkboxes rotulados `Local · CLP · comando`, enviados em `comandos`; sem comandos cadastrados, mostrar esse aviso. A linha do usuário mostra a quantidade liberada.
- [ ] **Passo 4:** CSS dos botões do card de comando (reaproveitar `.btn`) e das linhas da lista.
- [ ] **Passo 5:** `node --input-type=module --check` nos três módulos. Com o ambiente da Tarefa 3, pelo `playwright-cli`: como admin, liberar um comando ao Monitor; como Monitor, abrir `/mon/painel`, colocar o comando, acionar (confirmar) e ver o evento; arrastar um card; recarregar e conferir que persiste; admin vê a própria tela inalterada. Sem erros no console. Capturar uma imagem da lista e do card.
- [ ] **Passo 6:** commit.

### Tarefa 5: documentação

**Files:** Modify: `README.md`, `AGENTS.md`

- [ ] **Passo 1:** `README.md`: usuários (comandos liberados), arrumação por usuário, card de comando, marca "Card" sem limite, tabelas `usuario_comandos`/`usuario_layouts`, `src/layout.js`.
- [ ] **Passo 2:** `AGENTS.md`: nas convenções, o Monitor também usa `PUT /layout` e `POST /comandos/:id/acionar` (liberados); reescrever a regra dos cards (arrumação por usuário, `pontos.card`, mensagem WebSocket `layout` no lugar de `cards`).
- [ ] **Passo 3:** `npm test`; commit.
