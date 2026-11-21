# Pontos analógicos (AI) e gráfico de histórico — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** O DashMonitor lê as entradas analógicas AI1–AI8 do LOGO!, converte para a grandeza real (°C, m...), mostra o valor, alarma por limite alto/baixo com histerese e desenha gráfico de histórico por ponto.

**Architecture:** O ponto ganha a área `AI` (mesma tabela `pontos`, mesmo fluxo de cadastro, mapa, cards e eventos). Regras puras (conversão, histerese, validação, mensagem) ficam em `src/analogico.js` e são testadas isoladamente; o coletor só faz a cola (leitura `readInputRegisters` no mesmo ciclo, gravação de amostras em `amostras`). O gráfico é SVG feito à mão em `public/js/grafico.js`.

**Tech Stack:** Node.js 20+ CommonJS, Express 5, `pg`, `modbus-serial`, frontend ES modules puros, testes `node:test`.

**Spec:** `docs/superpowers/specs/2026-11-19-pontos-analogicos-design.md`

## Global Constraints

- Sem dependência de internet (sem CDN, fontes ou biblioteca de gráfico externa); sem build, sem TypeScript no backend.
- Nomes de variáveis, funções, colunas, rotas, mensagens e interface em português do Brasil.
- `db/schema.sql` roda inteiro a cada inicialização: toda mudança é idempotente (`IF NOT EXISTS`, `DO $$`).
- Compatível com PostgreSQL 13+ (por isso **não** usar `date_bin`, que é do 14).
- Uma única conexão Modbus por CLP: leitura analógica dentro do mesmo `exclusivo()` do ciclo.
- Eventos só nas transições de alarme (`alarme`/`normalizado`), nunca a cada variação do valor.
- Perfis: histórico (`GET /api/pontos/:id/historico`) só para operador/admin; visualizador vê o valor atual via `/api/estado`.
- Escala: `valor = bruto × ganho + offset`, bruto = registrador com sinal (int16). `LOGO_OFFSET_AI` padrão 0.
- Amostra a cada `AMOSTRA_INTERVALO_S` (padrão 60); retenção `AMOSTRA_RETENCAO_DIAS` (padrão 90).
- Alarme alto entra com `valor >= alto` e sai com `valor <= alto − histerese`; baixo entra com `valor <= baixo` e sai com `valor >= baixo + histerese`.
- Para testar contra o app rodando, use **porta própria**, nunca a padrão nem a do servidor do usuário: `DADOS_DIR=$(mktemp -d) PORT=3101 DB_PORTA=5543 DB_EMBUTIDO=true PG_DIR=/usr/lib/postgresql/16 node src/server.js` e simulador em `node tools/simulador-logo.js 3 5120`.
- Cada tarefa termina com commit de mensagem descritiva (o quê e por quê), terminando com a linha `Co-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`.

## Review Focus

- Registrador analógico com bit de sinal (≥ 32768, ex.: sensor desconectado/abaixo da faixa) vira negativo (int16), não um valor enorme — Task 1.
- Ganho 0, limite baixo ≥ alto, casas fora de 0–4 ou histerese negativa são rejeitados com HTTP 400, não gravados — Task 1 e Task 4.
- Valor exatamente no limite e oscilando dentro da histerese não liga/desliga o alarme a cada ciclo — Task 1.
- Período inválido ou ponto digital em `/historico` dá 400; ponto sem amostras devolve lista vazia e o gráfico mostra "sem dados" — Task 4 e Task 7.
- CLP offline ou ponto fora do horário não grava amostra com valor velho; trocar o ganho de um ponto zera `valor_num`/`em_alarme` para recalcular — Task 3.

---

### Task 1: Regras puras dos analógicos (`src/analogico.js`)

**Files:**
- Create: `src/analogico.js`
- Test: `test/analogico.test.js`

**Interfaces:**
- Produces (todas exportadas por `module.exports`):
  - `int16(registrador: number): number` — 0..65535 → −32768..32767.
  - `converter(bruto: number, ganho: number, offset: number, casas: number): number` — `bruto × ganho + offset` arredondado em `casas` casas.
  - `formatar(valor: number | null, casas: number, unidade?: string | null): string` — pt-BR, ex.: `formatar(47.2, 1, '°C')` → `"47,2 °C"`; `null` → `"—"`.
  - `avaliarAlarme({ valor, alto, baixo, histerese, emAlarme }): boolean` (limites `null` = desligado).
  - `avaliarLeitura(ponto, registrador): { valor_bruto: number, valor_num: number, em_alarme: boolean, tipo: 'alarme' | 'normalizado' | null }` — `ponto` tem `ganho, offset_valor, casas, alarme_alto, alarme_baixo, histerese, em_alarme`; `tipo` é a transição em relação a `ponto.em_alarme`.
  - `mensagemEvento({ rotulo, ponto, valor, tipo }): string` — `"<rotulo>: 47,2 °C — ALARME (acima de 45 °C)"` / `"...(abaixo de 20 °C)"` / `"<rotulo>: 40,0 °C — normalizado"`.
  - `validar(p: object, rotulo: string, exigir: (cond, msg) => void): { ganho, offset_valor, unidade, casas, alarme_alto, alarme_baixo, histerese }` — normaliza campos vindos do formulário (strings vazias → `null`, `unidade` até 10 caracteres, `casas` padrão 1, `histerese` padrão 0).

- [ ] **Step 1: Escrever os testes que falham** em `test/analogico.test.js` (CommonJS, `require('../src/analogico')`):
  - `int16(65535) === -1`, `int16(32768) === -32768`, `int16(1000) === 1000`.
  - Boiler: `converter(500, 0.12, -20, 1) === 40`; `converter(1000, 0.12, -20, 1) === 100`; `converter(0, 0.12, -20, 1) === -20`. Nível: `converter(800, 0.53, -311, 1) === 113` (800×0,53 = 424; 424 − 311 = 113).
  - `formatar(47.2, 1, '°C') === '47,2 °C'`, `formatar(3, 0, 'm') === '3 m'`, `formatar(1234.5, 1, '') === '1.234,5'`, `formatar(null, 1, 'm') === '—'`.
  - `avaliarAlarme` alto=45, histerese=2: `valor 45, emAlarme false → true`; `valor 44, emAlarme true → true` (dentro da histerese); `valor 43, emAlarme true → false`; `valor 44.9, emAlarme false → false`. Baixo=20, histerese=2: `20, false → true`; `21, true → true`; `22, true → false`. Sem limites → sempre `false`. Com alto e baixo, qualquer um liga.
  - `avaliarLeitura` com ponto `{ganho:0.12, offset_valor:-20, casas:1, alarme_alto:45, alarme_baixo:null, histerese:2, em_alarme:false}` e registrador 600 → `{valor_bruto:600, valor_num:52, em_alarme:true, tipo:'alarme'}`; mesmo ponto com `em_alarme:true` e registrador 500 → `tipo:'normalizado'`; registrador 65535 → `valor_bruto:-1`.
  - `mensagemEvento` nos três formatos descritos acima.
  - `validar` com `exigir` de teste que lança: ganho `0` lança; `alarme_baixo 30, alarme_alto 20` lança; `casas 5` lança; `histerese -1` lança; entrada `{ganho:'0,12', offset_valor:'-20', unidade:' °C ', casas:'1', alarme_alto:'45', alarme_baixo:'', histerese:''}` devolve `{ganho:0.12, offset_valor:-20, unidade:'°C', casas:1, alarme_alto:45, alarme_baixo:null, histerese:0}` (aceita vírgula decimal).
- [ ] **Step 2: Rodar e ver falhar:** `node --test test/analogico.test.js` → FAIL (módulo inexistente).
- [ ] **Step 3: Implementar `src/analogico.js`** com as assinaturas acima. `formatar` usa `Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas })`. `converter` arredonda com `Number(x.toFixed(casas))`. `mensagemEvento` escolhe "acima de" se `alto != null && valor >= alto`, senão "abaixo de" com o limite baixo, formatando o limite com a mesma unidade e `casas`.
- [ ] **Step 4: Rodar e ver passar:** `node --test test/analogico.test.js` → todos PASS.
- [ ] **Step 5: Commit** `feat(analogico): regras puras de conversão, histerese, mensagens e validação dos pontos AI` (arquivos: `src/analogico.js`, `test/analogico.test.js`).

---

### Task 2: Esquema do banco, configuração e leitura Modbus das AI

**Files:**
- Modify: `db/schema.sql` (tabela `pontos` ~linhas 55–80, view `vw_status_pontos` ~linhas 140–160)
- Modify: `src/config.js`
- Modify: `src/modbus/logo.js`
- Test: `test/esquema.test.js`

**Interfaces:**
- Consumes: `int16` de Task 1.
- Produces:
  - Em `pontos`: `tipo_io` aceita `'AI'`; colunas `ganho DOUBLE PRECISION NOT NULL DEFAULT 1`, `offset_valor DOUBLE PRECISION NOT NULL DEFAULT 0`, `unidade TEXT`, `casas SMALLINT NOT NULL DEFAULT 1 CHECK (casas BETWEEN 0 AND 4)`, `alarme_alto DOUBLE PRECISION`, `alarme_baixo DOUBLE PRECISION`, `histerese DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (histerese >= 0)`, `valor_num DOUBLE PRECISION`, `valor_bruto INTEGER`. (DOUBLE PRECISION de propósito: o `pg` devolve NUMERIC como string.)
  - Tabela `amostras(ponto_id INTEGER NOT NULL REFERENCES pontos(id) ON DELETE CASCADE, criado_em TIMESTAMPTZ NOT NULL DEFAULT now(), valor DOUBLE PRECISION NOT NULL)` e índice `idx_amostras_ponto ON amostras (ponto_id, criado_em DESC)`.
  - `config.amostraIntervaloS` (padrão 60) e `config.amostraRetencaoDias` (padrão 90).
  - `LOGO.OFFSET_AI` (env `LOGO_OFFSET_AI`, padrão 0), `LOGO.MAX_AI = 8`, `LOGO.lerAnalogicas(client, qtd: number): Promise<number[]>` — `readInputRegisters(OFFSET_AI, qtd)` convertendo cada item com `int16`.

- [ ] **Step 1: Teste que falha** em `test/esquema.test.js` (novo `test('schema tem os pontos analógicos', ...)` no mesmo estilo do existente, checando que o texto do `schema.sql` contém): `"tipo_io IN ('I', 'Q', 'AI')"`, `'ADD COLUMN IF NOT EXISTS ganho DOUBLE PRECISION'`, `'ADD COLUMN IF NOT EXISTS valor_num DOUBLE PRECISION'`, `'CREATE TABLE IF NOT EXISTS amostras'`, `'idx_amostras_ponto'`. Mais um teste que garante que `LOGO.lerAnalogicas` converte: cliente falso `{ readInputRegisters: async () => ({ data: [500, 65535] }) }` → `[500, -1]`.
- [ ] **Step 2: Rodar:** `node --test test/esquema.test.js` → FAIL.
- [ ] **Step 3: Alterar `db/schema.sql`.** Atenção: hoje `tipo_io` é `CHAR(1)` e a view `vw_status_pontos` depende dele, então `ALTER ... TYPE` falha com a view existente. Adicionar, depois da criação de `pontos` e **antes** do `CREATE OR REPLACE VIEW`, um bloco `DO $$` que: se `character_maximum_length = 1` para `pontos.tipo_io`, faz `DROP VIEW IF EXISTS vw_status_pontos` e `ALTER TABLE pontos ALTER COLUMN tipo_io TYPE VARCHAR(2)`; depois `ALTER TABLE pontos DROP CONSTRAINT IF EXISTS pontos_tipo_io_check` e `ADD CONSTRAINT pontos_tipo_io_check CHECK (tipo_io IN ('I', 'Q', 'AI'))` (somente se a constraint ainda não existir com esse nome). Acrescentar as colunas novas com `ALTER TABLE pontos ADD COLUMN IF NOT EXISTS ...` e a tabela `amostras`. Na view, trocar `status_texto` por `CASE WHEN p.tipo_io = 'AI' THEN NULL WHEN p.valor IS NULL THEN NULL WHEN p.valor THEN p.texto_ligado ELSE p.texto_desligado END` e **acrescentar no fim** (regra do `CREATE OR REPLACE VIEW`) as colunas `p.valor_num, p.unidade`. O texto do `status_texto` analógico fica a cargo do cliente (a view expõe `valor_num` e `unidade`).
- [ ] **Step 4: `src/config.js`:** `amostraIntervaloS: num(process.env.AMOSTRA_INTERVALO_S, 60)`, `amostraRetencaoDias: num(process.env.AMOSTRA_RETENCAO_DIAS, 90)`.
- [ ] **Step 5: `src/modbus/logo.js`:** adicionar `OFFSET_AI`, `MAX_AI`, `lerAnalogicas` (requer `./../analogico` para `int16`) e atualizar o comentário do quadro de endereços (AI1.. = Input Register, offset 0–7).
- [ ] **Step 6: Verificar:** `node --test test/esquema.test.js` → PASS. Subir o app com banco embutido descartável (comando da seção Global Constraints), ver o log sem erro de migração e rodar **uma segunda vez** o mesmo comando sobre o mesmo `DADOS_DIR` para provar a idempotência; checar `psql -p 5543 ... -c "\d pontos"` mostra as colunas novas. Encerrar o servidor de teste.
- [ ] **Step 7: Commit** `feat(db): área AI nos pontos, colunas de escala/alarme, tabela amostras e leitura de input registers do LOGO!`.

---

### Task 3: Simulador, seed e coletor (leitura, alarme, amostras)

**Files:**
- Modify: `tools/simulador-logo.js`
- Modify: `tools/seed-demo.js`
- Modify: `src/modbus/poller.js` (`ciclo`, `lerAvulso`, `registrarLeitura`, `ServicoModbus` construtor/`iniciar`/`parar`)
- Modify: `src/routes/api.js` (só a chamada de `lerAvulso` se a assinatura mudar — ver abaixo)

**Interfaces:**
- Consumes: `avaliarLeitura`, `mensagemEvento` (Task 1); `LOGO.lerAnalogicas`, `config.amostra*` (Task 2).
- Produces:
  - `ColetorDispositivo.ciclo` lê `analogicas` quando `this.d.qtdAI > 0`; `qtdAI` = maior `numero` dos pontos `AI` com `monitorar` do CLP (consultado em `recarregar()` e incluído em `d`; mudar `qtdAI` recria o coletor, como `expansoes`).
  - `registrarLeitura(d, entradas, saidas, analogicas, voltouOnline)` (nova assinatura; `analogicas: number[]`, vazio se não lido).
  - Mensagem WebSocket `pontos`: itens de AI trazem `valor_num` e `valor_bruto` (além de `id, dispositivo_id, em_alarme, fora_horario, tipo_evento`; `valor: null`).

- [ ] **Step 1: Simulador.** Em `tools/simulador-logo.js`, `getInputRegister(addr)` passa a devolver, para `addr` 0..7, um valor bruto 0–1000 que varia devagar (senoide de período ~2 min, fase diferente por CLP e por canal, mais ruído de ±5). Os demais endereços continuam 0. Imprimir no log de inicialização que AI1–AI8 são simuladas.
- [ ] **Step 2: Seed.** Em `tools/seed-demo.js`, cadastrar no primeiro CLP dois pontos AI monitorados: AI1 "Temperatura do boiler" (categoria `temperatura`, ganho 0,12, offset −20, unidade `°C`, casas 1, alarme_alto 45, histerese 2) e AI2 "Nível da caixa d'água" (categoria `nivel`, ganho 0,1, offset 0, unidade `m`, casas 1, alarme_baixo 20, histerese 2). Seguir o jeito que o seed já usa para criar pontos.
- [ ] **Step 3: Coletor.** Em `poller.js`:
  - `recarregar()` consulta `qtdAI` por CLP (`COALESCE(MAX(numero),0)` dos pontos `tipo_io='AI' AND monitorar`) e a inclui em `d` e na lista de chaves que forçam recriar o coletor.
  - `ciclo()` e `lerAvulso()` fazem, dentro do mesmo `exclusivo()`, `LOGO.lerTudo(...)` e, se `qtdAI > 0`, `LOGO.lerAnalogicas(client, qtdAI)`; `lerAvulso` mantém o retorno atual (`entradas`, `saidas`) e acrescenta `analogicas`; ajuste o chamador em `api.js` somente se quebrar.
  - `registrarLeitura`: para cada ponto `AI` monitorado: fora do horário → `UPDATE ... valor_num = NULL, valor_bruto = NULL, em_alarme = FALSE, fora_horario = TRUE` (mesma regra do digital, sem amostra); senão `avaliarLeitura(p, analogicas[p.numero - 1])` (pular se `undefined`); só faz `UPDATE` e `mudancas.push` se `valor_num`, `em_alarme` ou `fora_horario` mudaram; grava evento (`alarme`/`normalizado`, `valor` NULL, texto de `mensagemEvento` com rótulo `${d.nome} · AI${numero}${nome}`) só quando `tipo` não é nulo; **não** gera evento na primeira leitura exceto se já nascer em alarme (mesma regra do digital). O ramo `p.tipo_io === 'I' ? ... : ...` atual só pode tratar I/Q: pular pontos `AI` antes dele.
  - Amostragem: `ServicoModbus` mantém `this.ultimaAmostra = new Map()` (pontoId → ms). Quando um ponto AI foi lido, está dentro do horário e `agora − ultima ≥ config.amostraIntervaloS × 1000`, `INSERT INTO amostras (ponto_id, valor)` com `valor_num` e atualiza o mapa. Nada de amostra se o ciclo falhou (já garantido: `registrarLeitura` só roda em leitura bem-sucedida).
  - Limpeza: em `iniciar()` agendar `setInterval` de 6 h (guardar o handle e limpar em `parar()`; chamar `.unref()`) executando `DELETE FROM amostras WHERE criado_em < now() - make_interval(days => $1)` com `config.amostraRetencaoDias`; erros só vão para `console.error`.
- [ ] **Step 4: Verificar com simulador e banco descartável** (comandos da seção Global Constraints; o seed aponta para o simulador — ajuste as portas se o seed usar 5020–5022 fixas, use `node tools/simulador-logo.js 3 5120` e passe a porta ao seed se ele aceitar, senão cadastre o CLP pela API/tela apontando para 5120). Esperado após ~2 min: `SELECT valor_num, valor_bruto, em_alarme FROM pontos WHERE tipo_io='AI'` com valores plausíveis (boiler entre −20 e 100); `SELECT count(*) FROM amostras` ≥ 2; eventos `alarme`/`normalizado` com a mensagem do Task 1 quando o valor cruza o limite; reiniciar o simulador não gera evento por variação normal.
- [ ] **Step 5: `npm test`** continua passando; `node --check src/modbus/poller.js tools/simulador-logo.js tools/seed-demo.js`.
- [ ] **Step 6: Commit** `feat(modbus): coletor lê AI, converte, alarma com histerese e grava amostras; simulador e seed com analógicos`.

---

### Task 4: API — salvar pontos AI e histórico

**Files:**
- Modify: `src/routes/api.js` (`salvarPontos` ~linhas 230–275, nova rota perto de `/pontos/:id/comando` ~linha 458)
- Modify: `src/analogico.js` (acrescentar `periodoParaSegundos`)
- Test: `test/analogico.test.js`

**Interfaces:**
- Consumes: `validar` (Task 1), tabelas/colunas (Task 2).
- Produces:
  - Payload de `POST/PUT /api/dispositivos` em `pontos`: itens com `tipo_io: 'AI'`, `numero` 1–8 e campos `monitorar, nome, categoria, critico, card, horario_ativo, horario, ganho, offset_valor, unidade, casas, alarme_alto, alarme_baixo, histerese`. AI ausentes do payload são apagados do CLP.
  - `GET /api/pontos/:id/historico?periodo=1h|6h|24h|7d|30d` → `{ periodo, unidade, casas, alarme_alto, alarme_baixo, pontos: [[tempoMs, valor], ...], min, max }` (operador/admin; `min`/`max` = `null` sem dados).
  - `periodoParaSegundos(periodo: string): number | null` em `src/analogico.js` — `'1h'→3600, '6h'→21600, '24h'→86400, '7d'→604800, '30d'→2592000`, qualquer outro valor → `null`. O agrupamento é feito **no SQL**: faixa = `max(1, ceil(segundos / 600))`; `to_timestamp(floor(extract(epoch from criado_em) / faixa) * faixa)` com `avg(valor)`, `GROUP BY 1 ORDER BY 1` (no máximo ~600 pontos).

- [ ] **Step 1: Teste que falha** em `test/analogico.test.js`: `periodoParaSegundos('1h') === 3600`, `periodoParaSegundos('24h') === 86400`, `periodoParaSegundos('30d') === 2592000`, `periodoParaSegundos('2h') === null`, `periodoParaSegundos(undefined) === null`.
- [ ] **Step 2: Rodar:** `node --test test/analogico.test.js` → FAIL no teste novo.
- [ ] **Step 3: Implementar** `periodoParaSegundos` em `src/analogico.js` e exportá-la.
- [ ] **Step 4: `salvarPontos`:** depois do laço I/Q, tratar os itens `AI` de `pontos`: `exigir(numero entre 1 e LOGO.MAX_AI)`, `validar(p, `AI${numero}`, exigir)`, categoria validada como hoje, horário como hoje; `INSERT ... ON CONFLICT (dispositivo_id, tipo_io, numero) DO UPDATE` com os campos analógicos; `alarme_quando = 'nunca'`, `inverter = FALSE`, `permite_comando = FALSE`, `pulso_ms = NULL`, `critico = critico && (alarme_alto != null || alarme_baixo != null)`; quando `ganho`, `offset_valor`, `alarme_alto`, `alarme_baixo`, `histerese` ou `monitorar` mudam, zerar `valor_num`, `valor_bruto` e `em_alarme` (recalcula na próxima leitura). `DELETE FROM pontos WHERE dispositivo_id = $1 AND tipo_io = 'AI' AND NOT (numero = ANY($2::int[]))` com os números recebidos. O `DELETE` de I/Q por quantidade de expansões **não** deve atingir AI (a condição atual já filtra `tipo_io = 'I'`/`'Q'`). Cards: reaproveitar `novos`/`acomodarCards` (AI pode ser card).
- [ ] **Step 5: Rota de histórico** (`operador`): busca o ponto (404 → `exigir`), `exigir(ponto.tipo_io === 'AI', 'Só pontos analógicos têm histórico')`, `exigir(periodo válido, 'Período inválido')`, consulta as amostras do intervalo `[now() − período, now()]` agrupadas, devolve o JSON acima. O visualizador já recebe 403 pelo filtro global (não precisa de código).
- [ ] **Step 6: Verificar** com o app de teste (Global Constraints) e `curl` autenticado (login `admin`/`admin123` guardando o cookie): salvar um CLP com ponto AI de ganho `0` → 400 com mensagem em português; `alarme_baixo` ≥ `alarme_alto` → 400; ponto válido → 200 e aparece em `/api/estado` com `valor_num` preenchido após alguns segundos; `/historico?periodo=1h` → JSON com `pontos`; `periodo=2h` → 400; histórico de ponto `I` → 400; com usuário visualizador → 403.
- [ ] **Step 7: `npm test`**, `node --check src/routes/api.js src/analogico.js`, commit `feat(api): cadastro de pontos AI com validação e rota de histórico com agrupamento no servidor`.

---

### Task 5: Exibição do valor atual (painel, mapa, cards, alarmes)

**Files:**
- Modify: `public/js/util.js` (`statusPonto`, `textoStatus`, novo `formatarValor`)
- Modify: `public/js/app.js` (`tratarMensagem`, ramo `'pontos'`)
- Modify: `public/js/painel.js` (`linhaPonto`), `public/js/mapa-vista.js`, `public/js/tela-mapa.js` só se a exibição não vier de `textoStatus`
- Test: `test/util-analogico.test.js`

**Interfaces:**
- Consumes: campos `valor_num`, `unidade`, `casas`, `alarme_alto`, `alarme_baixo` nos pontos de `/api/estado`; mensagem WS de Task 3.
- Produces: `formatarValor(valor: number | null, casas: number, unidade?: string): string` em `util.js` (mesma saída de `analogico.formatar`); `statusPonto(p, disp)` e `textoStatus(p, disp)` tratam `p.tipo_io === 'AI'`.

- [ ] **Step 1: Teste que falha** `test/util-analogico.test.js` (padrão `test.before(async () => { u = await import('../public/js/util.js'); })`; se `util.js` tocar `document`/`localStorage` na importação e quebrar no Node, mova só a parte pura para `public/js/analogico-formato.js` e importe de lá em `util.js`): `formatarValor(47.2, 1, '°C') === '47,2 °C'`; `textoStatus({tipo_io:'AI', valor_num:47.2, casas:1, unidade:'°C'}, {monitorando:true, online:true}) === '47,2 °C'`; `statusPonto` de AI: `valor_num: null` → `'nd'`; `em_alarme: true` → `'al'`; normal → `'on'`; CLP offline → `'of'`; `textoStatus` AI sem leitura e `fora_horario: true` → `'Fora do horário'`.
- [ ] **Step 2: Rodar:** `node --test test/util-analogico.test.js` → FAIL.
- [ ] **Step 3: Implementar** em `util.js`: em `statusPonto`, para AI usar `valor_num` no lugar de `valor` (mantendo `of`/`nd`/`al`; normal = `'on'`); em `textoStatus`, o ramo final devolve `formatarValor(p.valor_num, p.casas, p.unidade)` para AI.
- [ ] **Step 4: `app.js`:** no `Object.assign` do ramo `'pontos'`, incluir `valor_num` e `valor_bruto` quando presentes em `m` (para I/Q o comportamento atual não muda). Garantir que `toast('ALARME ...')` continua valendo para AI.
- [ ] **Step 5: Telas:** `painel.js linhaPonto` mostra o valor via `textoStatus` (já vem de lá) e **não** oferece botão de comando para AI (a condição atual já exige `tipo_io === 'Q'`); no `mapa-vista.js`, o popup lista `AI2 · 47,2 °C` e, se o marcador tiver espaço, a etiqueta do marcador de AI acrescenta o valor (`Nome · 47,2 °C`); no card da Tela do mapa o texto de status já é o valor. Conferir `mapa-vista.js:95-111` (popup) para não mostrar botões Ligar/Desligar em AI.
- [ ] **Step 6: Verificar** com app de teste + simulador e Playwright CLI (`playwright-cli open --browser chromium http://localhost:3101`): painel mostra "47,2 °C" mudando, alarme muda para vermelho e toast aparece quando cruza o limite, mapa e Tela do mapa mostram o valor. Tirar screenshot e olhar.
- [ ] **Step 7: `node --input-type=module --check < public/js/<arquivo>.js`** nos arquivos alterados, `npm test`, commit `feat(ui): mostra valor, unidade e alarme dos pontos analógicos no painel, mapa e cards`.

---

### Task 6: Formulário de cadastro dos analógicos (Configurações > CLP)

**Files:**
- Modify: `public/js/config.js` (formulário do CLP: perto de `linhasIO`/`lerLinhasIO`, linhas ~486–700)
- Modify: `public/js/util.js` ou CSS se faltar estilo (`public/css/`/`public/app.css`)

**Interfaces:**
- Consumes: payload e validações da Task 4; `valor_bruto`/`valor_num` ao vivo via store.
- Produces: seção "Entradas analógicas (AI)" no formulário do CLP: tabela com 8 linhas fixas AI1–AI8 (a LOGO! 8 tem 8 AI; só as marcadas em "Monitorar" são enviadas como ativas, mas todas as linhas com dados são enviadas); `lerLinhasAI(raizForm): object[]` retorna itens `tipo_io: 'AI'` que são concatenados a `lerLinhasIO(...)` no `pontos` enviado ao salvar.

- [ ] **Step 1: Seção no formulário.** Abaixo da tabela de I/Q, tabela "Entradas analógicas (AI)": colunas Monitorar, Endereço (AI1…AI8, com leitura ao vivo `bruto → convertido` atualizada pelo estado), Nome, Categoria (reaproveita o `<select>` de categorias), Ganho, Offset, Unidade, Casas (0–4), Limite baixo, Limite alto, Histerese, Crítico, Card (como no I/Q), e os botões de horário já existentes só se reaproveitar o mesmo componente sem esforço (senão fica sem horário nesta primeira versão do formulário e registre isso no commit). Valores padrão ao adicionar: ganho 1, offset 0, casas 1, histerese 0, unidade vazia. Texto de ajuda curto: "Copie Ganho e Offset do bloco Analógico no LOGO!Soft Comfort (ex.: boiler 0,12 e −20)". Aceitar vírgula decimal.
- [ ] **Step 2: `lerLinhasAI`** monta os itens com `tipo_io: 'AI'`, `numero`, os campos analógicos como texto (a validação é do servidor) e `critico`, `card`, `categoria`, `nome`, `monitorar`; `salvar` do formulário concatena com as linhas I/Q. Carregar linhas existentes a partir de `pontos.filter(p => p.tipo_io === 'AI')` do CLP (a rota `GET /api/dispositivos/:id` já devolve todos os pontos).
- [ ] **Step 3: Erros do servidor** (400) aparecem como já aparecem hoje (toast/mensagem do formulário) — conferir que a mensagem "AI2: ..." é legível.
- [ ] **Step 4: Verificar** com Playwright CLI no app de teste: cadastrar AI2 com ganho `0,12`, offset `-20`, unidade `°C`, alarme alto `45`, histerese `2`, marcar Monitorar; salvar; reabrir e conferir que os campos persistiram (inclusive vírgula); tentar ganho `0` e ver o erro; ver o valor ao vivo aparecer na linha; desmarcar e salvar → o ponto some do painel. Screenshot.
- [ ] **Step 5: `node --input-type=module --check < public/js/config.js`**, `npm test`, commit `feat(config): formulário de entradas analógicas (ganho, offset, unidade, limites, histerese) no cadastro do CLP`.

---

### Task 7: Gráfico de histórico (SVG) e abertura pela interface

**Files:**
- Create: `public/js/grafico.js`
- Modify: `public/js/painel.js`, `public/js/tela-mapa.js`, `public/js/mapa-vista.js` (abrir o gráfico ao clicar num ponto AI; só para `store.pode('operador')`)
- Modify: CSS do modal/gráfico (arquivo de CSS existente)
- Test: `test/grafico.test.js`

**Interfaces:**
- Consumes: `GET /api/pontos/:id/historico` (Task 4); `formatarValor` (Task 5); `api()` de `util.js`.
- Produces em `grafico.js`:
  - `calcularEscala(min: number | null, max: number | null, limites: (number | null)[]): { min: number, max: number, marcas: number[] }` — inclui os limites no intervalo, folga de 5 %, 4 a 6 marcas "bonitas" (passos 1/2/5 × 10ⁿ); sem dados → `{min:0,max:1,marcas:[0,1]}`; `min === max` → abre um intervalo ao redor do valor.
  - `rotulosTempo(inicioMs: number, fimMs: number): { t: number, texto: string }[]` — rótulos `HH:mm` para períodos ≤ 24 h e `dd/MM HH:mm` para maiores, 4–6 rótulos, horário local.
  - `caminhoLinha(pontos: [number, number][], escalaX, escalaY): string` — atributo `d` do `<path>`; quebra a linha (novo `M`) onde há lacuna maior que 3× a mediana dos intervalos.
  - `abrirGrafico(ponto: object): Promise<void>` — abre o modal (título com nome do ponto e CLP), seletor de período (1h, 6h, 24h, 7d, 30d; padrão 24h), SVG com eixos, grade, linha, linhas tracejadas dos limites alto/baixo (rótulo com valor e unidade), tooltip com data/hora e valor ao mover o mouse, valor atual em destaque, texto "Sem dados no período" quando `pontos` vem vazio, e "Falha ao carregar o histórico" em erro. Fecha com ✕, `Esc` e clique no fundo; trocar de período recarrega.

- [ ] **Step 1: Testes que falham** `test/grafico.test.js` (padrão `import()` dinâmico; `grafico.js` não pode tocar `document` ao ser importado): `calcularEscala(0, 100, [])` → `min ≤ 0`, `max ≥ 100`, marcas crescentes e dentro do intervalo; `calcularEscala(40, 40, [])` → `max > min`; `calcularEscala(40, 44, [45, null])` → `max ≥ 45` (o limite entra); `calcularEscala(null, null, [])` → `{min:0,max:1,marcas:[0,1]}`; `rotulosTempo` de 1 h devolve entre 4 e 6 rótulos no formato `HH:mm` e de 7 d no formato `dd/MM HH:mm`; `caminhoLinha` de 3 pontos contínuos começa com `M` e tem 2 `L`; com um buraco grande no meio gera dois `M`; lista vazia → `''`.
- [ ] **Step 2: Rodar:** `node --test test/grafico.test.js` → FAIL.
- [ ] **Step 3: Implementar** as funções puras e `abrirGrafico` em `grafico.js` (SVG por template string, `esc()` em todo texto vindo de dados, cores das variáveis CSS do app, linha do alarme em vermelho, sem biblioteca).
- [ ] **Step 4: Rodar:** `node --test test/grafico.test.js` → PASS.
- [ ] **Step 5: Ligar à interface:** em `painel.js` o clique na linha de um ponto AI chama `abrirGrafico(p)` (cursor de clique e `title` "Ver gráfico"); em `tela-mapa.js` o clique no card e em `mapa-vista.js` o botão "Gráfico" no popup do ponto AI; todos só para quem tem `store.pode('operador')`.
- [ ] **Step 6: Verificar** no app de teste com simulador rodando por alguns minutos e Playwright CLI: abrir o gráfico do boiler, trocar períodos, ver as linhas de limite, tooltip e o estado "sem dados" num ponto recém-criado; testar o tema/tamanho de tela estreito (largura ~390 px). Screenshot.
- [ ] **Step 7: `node --input-type=module --check < public/js/grafico.js`** (e os alterados), `npm test`, commit `feat(ui): gráfico SVG de histórico dos pontos analógicos com períodos, limites e tooltip`.

---

### Task 8: Documentação e verificação final

**Files:**
- Modify: `README.md` (seções de rotas/variáveis/funcionalidades; remover o item de "AI ainda não suportado" na linha ~364)
- Modify: `AGENTS.md` (Estrutura: `src/analogico.js`, `public/js/grafico.js`; Convenções: pontos `AI`, escala ganho/offset, amostras; Cuidados: histórico só operador/admin, `AMOSTRA_*`, `LOGO_OFFSET_AI` a confirmar em CLP real)

- [ ] **Step 1: Atualizar README e AGENTS** conforme acima, sem informação com prazo de validade (nada de "em andamento").
- [ ] **Step 2: Verificação completa:** `npm test` (tudo passa), `node --check` em todos os arquivos de backend alterados, `node --input-type=module --check` nos de frontend alterados; subir app de teste + simulador, cadastrar um CLP com AI pela tela, conferir valor, alarme com histerese, evento, gráfico e que o digital continua funcionando (I/Q, comandos, cards, câmeras). Reiniciar o app sobre o mesmo banco (migração idempotente).
- [ ] **Step 3: Commit** `docs: README e AGENTS descrevem pontos analógicos, amostras e gráfico`.
