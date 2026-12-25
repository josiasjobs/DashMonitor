# Câmeras IP (RTSP) — Plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Cadastrar câmeras IP (RTSP) por local, mostrar uma grade de preview ao vivo e abrir a câmera por cima do mapa na Tela do mapa quando um ponto do LOGO! liga.

**Architecture:** Um ffmpeg sob demanda por câmera converte RTSP em JPEGs (MJPEG). O servidor separa os quadros e os repassa por WebSocket (`/ws/camera/:id`) a cada navegador. No navegador, cada quadro vira um Blob num `<img>`. A abertura na Tela do mapa é calculada no frontend, a partir do estado dos pontos que já chega pelo WebSocket `/ws`.

**Tech Stack:** Node ≥ 20 (CommonJS), Express 5, `ws`, `pg`, ffmpeg (binário externo, LGPL), frontend ES modules sem bundler. Testes com `node:test` (embutido, sem dependência nova; rodar com Node ≥ 22.12 por causa da detecção de ES module em `public/js`).

**Spec:** `docs/superpowers/specs/2026-11-15-cameras-ip-design.md`

## Global Constraints

- Tudo em português do Brasil: nomes, rotas, colunas, mensagens, UI (ver `AGENTS.md`).
- Sem dependência de rede em execução: nada de CDN, e nenhum pacote npm novo.
- `db/schema.sql` idempotente (`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`).
- API: `exigir(cond, msg)` para validar; rotas de escrita com `admin`; depois de alterar, `notificar('config', {})`.
- Frontend: escapar com `esc()`; HTTP via `api(url, { metodo, corpo })`.
- Senha da câmera nunca sai do servidor: não vai em `/api/estado`, em respostas da API nem em logs.
- ffmpeg: `-rtsp_transport tcp`, `-an`, `fps=10`, `scale=-2:'min(480,ih)'`, `-c:v mjpeg -q:v 7 -f image2pipe pipe:1`.
- ffmpeg sob demanda, parado **15 s** depois que o último espectador sai.
- Quadro descartado para o cliente com `bufferedAmount > 1_000_000`.
- Reconexão do ffmpeg com espera crescente de **2 s até 30 s**, só enquanto houver espectador.
- Cantos: `se`, `sd`, `ie`, `id`. Tamanhos: `p`/`m`/`g` = 25% / 35% / 50% da largura do mapa, proporção 16:9. `manter_s` de 0 a 300.
- Testes manuais no navegador: usar **uma porta própria** (ex.: `PORT=3017`), nunca a 3000, porque o usuário pode estar com o servidor dele aberto. Playwright CLI: `playwright-cli open --browser chromium http://localhost:3017`.

## Review Focus

- **Câmera fora do ar ou URL/senha errada**: o ffmpeg sai logo. A janela deve mostrar "Sem sinal" e reconectar com espera crescente, sem criar um processo por segundo nem derrubar o servidor. Teste: Task 3, `reinicia com espera crescente`.
- **ffmpeg ausente na máquina** (instalação manual sem o pacote portátil): o servidor deve continuar de pé e o cliente deve receber "ffmpeg não encontrado". Teste: Task 3, `ffmpeg ausente gera erro claro`.
- **Senha com caracteres especiais** (`@`, `:`, `/`, `#`): a URL do ffmpeg tem que funcionar, e a senha não pode aparecer no log. Teste: Task 2, `urlComCredenciais codifica` e `mascarar oculta a senha`.
- **TV aberta por dias com o portão abrindo e fechando**: os object URLs têm que ser revogados e os WebSockets fechados ao fechar a janela, senão a memória cresce. Teste: Task 6, verificação manual com o contador de quadros e o DevTools (Memory).
- **Ponto oscilando (liga/desliga rápido) com `manter_s`**: a janela não pode piscar. Reativar dentro da janela de permanência cancela o fechamento. Teste: Task 7, `reativar dentro de manter_s mantém aberta`.

---

## Estrutura de arquivos

| Arquivo | Responsabilidade |
|---|---|
| `db/schema.sql` (mod.) | tabelas `cameras`, `camera_gatilhos` |
| `src/config.js` (mod.) | `ffmpeg`: caminho do binário |
| `src/cameras/util.js` (novo) | funções puras: URL com credenciais, máscara, argumentos do ffmpeg, separador de JPEG |
| `src/cameras/servico.js` (novo) | `ServicoCameras`: processos ffmpeg, espectadores, último quadro, reconexão |
| `src/cameras/validar.js` (novo) | normaliza/valida o corpo da API de câmeras |
| `src/routes/api.js` (mod.) | `/api/estado` + CRUD `/api/cameras` |
| `src/backup.js` (mod.) | `cameras`, `camera_gatilhos` em `TABELAS` |
| `src/server.js` (mod.) | upgrade `/ws/camera/:id`, encerramento |
| `public/js/camera-video.js` (novo) | `abrirVideo(img, cameraId)` |
| `public/js/cameras.js` (novo) | tela `#/cameras` (grade) |
| `public/js/gatilhos.js` (novo) | lógica pura de quais janelas abrir na Tela do mapa |
| `public/js/tela-mapa.js` (mod.) | camada de câmeras sobre o mapa |
| `public/js/config.js` (mod.) | aba "Câmeras" (cadastro + gatilhos + Testar) |
| `public/js/app.js`, `public/index.html`, `public/css/*.css` (mod.) | rota, menu, estilos |
| `test/*.test.js`, `test/fixtures/ffmpeg-falso.js` (novos) | testes `node:test` |
| `tools/empacotar-portatil.js`, `Dockerfile`, `README.md`, `AGENTS.md` (mod.) | ffmpeg nos pacotes e documentação |

---

### Task 1: Esquema, configuração e infraestrutura de testes

**Files:**
- Modify: `db/schema.sql` (fim do arquivo)
- Modify: `src/config.js` (objeto exportado)
- Modify: `package.json` (`scripts.test`)
- Create: `test/esquema.test.js`

**Interfaces:**
- Produces: tabelas `cameras(id, local_id, nome, url, usuario, senha, ativo, ordem)` e `camera_gatilhos(id, camera_id, ponto_id, canto, tamanho, manter_s)`, com o SQL exatamente como na seção "Banco" do spec (índice `idx_cameras_local` incluso). Também `config.ffmpeg: string` e o script `npm test` → `node --test test/`.

- [ ] **Step 1: Escrever o teste** `test/esquema.test.js`, `schema tem as tabelas de câmeras`: lê `db/schema.sql` e verifica que contém `CREATE TABLE IF NOT EXISTS cameras`, `CREATE TABLE IF NOT EXISTS camera_gatilhos`, `CHECK (canto IN ('se', 'sd', 'ie', 'id'))`, `CHECK (tamanho IN ('p', 'm', 'g'))` e `CHECK (manter_s BETWEEN 0 AND 300)`. É só um teste de texto, porque não há banco nos testes.
- [ ] **Step 2: Rodar** `npm test`. Esperado: FAIL (as tabelas não existem e o script `test` ainda não existe; adicione o script primeiro e rode de novo).
- [ ] **Step 3: Implementar.** Colar o SQL do spec no fim de `db/schema.sql`. Em `src/config.js`, `ffmpeg` = `process.env.FFMPEG_PATH`; se não houver, `path.join(__dirname, '..', '..', 'ffmpeg', process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg')` caso o arquivo exista (layout do pacote portátil: `DashMonitor/app/src` → `DashMonitor/ffmpeg/`); senão, `'ffmpeg'`.
- [ ] **Step 4: Rodar** `npm test` (PASS) e `node --check src/config.js`. Subir uma vez com o banco embutido numa porta própria (`PORT=3017 DB_EMBUTIDO=true PG_DIR=/usr/lib/postgresql/16 node src/server.js`), parar e subir de novo. As duas inicializações devem passar sem erro de migração.
- [ ] **Step 5: Commit** `feat(cameras): esquema, FFMPEG_PATH e npm test`

---

### Task 2: Utilitários puros do ffmpeg

**Files:**
- Create: `src/cameras/util.js`
- Test: `test/cameras-util.test.js`

**Interfaces:**
- Produces:
  - `urlComCredenciais(url: string, usuario: string|null, senha: string|null): string`: insere `usuario:senha@` depois de `rtsp://`/`rtsps://`, com `encodeURIComponent`. Sem usuário, devolve a URL como está.
  - `mascarar(texto: string, senha: string|null): string`: troca a senha (crua e codificada) por `***`.
  - `argumentosFfmpeg(urlCompleta: string): string[]`: a lista exata dos Global Constraints, começando por `-nostdin -loglevel error`.
  - `class SeparadorJpeg { constructor(aoQuadro: (jpeg: Buffer) => void); escrever(pedaco: Buffer): void }`: junta pedaços do stdout e emite cada JPEG completo, de `FF D8` até `FF D9`.

- [ ] **Step 1: Escrever os testes:**
  - `urlComCredenciais codifica`: `('rtsp://10.0.0.5:554/sub', 'adm', 'p@ss:#/1')` → `'rtsp://adm:p%40ss%3A%23%2F1@10.0.0.5:554/sub'`; `('rtsp://h/x', null, null)` → `'rtsp://h/x'`.
  - `mascarar oculta a senha`: `mascarar('erro em rtsp://adm:p%40ss@h e p@ss', 'p@ss')` não contém `p@ss` nem `p%40ss`.
  - `argumentosFfmpeg tem os parâmetros fixos`: contém `-rtsp_transport`,`tcp`; `-an`; `fps=10,scale=-2:'min(480,ih)'`; `-q:v`,`7`; termina em `pipe:1`.
  - `SeparadorJpeg junta e separa quadros`: o buffer `[FFD8 01 FFD9 FFD8 02 FFD9]`, entregue em 3 pedaços cortados no meio de marcadores, gera exatamente 2 quadros iguais aos originais. Lixo antes do primeiro `FFD8` é ignorado.
- [ ] **Step 2: Rodar** `node --test test/cameras-util.test.js`. Esperado: FAIL (módulo não existe).
- [ ] **Step 3: Implementar** `src/cameras/util.js`. O `SeparadorJpeg` guarda um buffer pendente e, a cada `escrever`, procura `FFD8`, depois `FFD9` a partir dele, emite e corta. Limite o pendente a 5 MB (descarta se passar).
- [ ] **Step 4: Rodar** os testes. Esperado: PASS.
- [ ] **Step 5: Commit** `feat(cameras): utilitários do ffmpeg e separador de JPEG`

---

### Task 3: ServicoCameras

**Files:**
- Create: `src/cameras/servico.js`
- Create: `test/fixtures/ffmpeg-falso.js`
- Test: `test/cameras-servico.test.js`

**Interfaces:**
- Consumes: `urlComCredenciais`, `mascarar`, `argumentosFfmpeg`, `SeparadorJpeg` (Task 2); `config.ffmpeg` (Task 1).
- Produces:
  - `class ServicoCameras { constructor({ buscarCamera, ffmpeg = config.ffmpeg, prefixo = [], esperaParadaMs = 15000, limiteBuffer = 1_000_000, esperaMinMs = 2000, esperaMaxMs = 30000 }) }`
    - `buscarCamera: async (id: number) => ({ id, url, usuario, senha, ativo } | null)`
    - `async assistir(cameraId: number, ws: WebSocket): Promise<void>`: se a câmera não existe ou está inativa, `ws.close(4404, 'Câmera indisponível')`. Senão, registra o espectador, manda `{"tipo":"conectando"}` (texto) ou o último quadro na hora, e sobe o ffmpeg se não estiver rodando. Remove o espectador no `close` do ws.
    - `recarregar(cameraId: number): void`: mata o processo da câmera. Os espectadores continuam e ele sobe de novo com os dados recarregados por `buscarCamera`. Se a câmera ficou inativa ou foi excluída, fecha os espectadores com 4404.
    - `pararTudo(): void`
  - Mensagens ao ws: binário = JPEG; texto = `{"tipo":"conectando"}` | `{"tipo":"erro","mensagem":string}`.
  - Erro de spawn `ENOENT` → mensagem `'ffmpeg não encontrado (configure FFMPEG_PATH)'`.
  - Saída do ffmpeg com espectadores → `{"tipo":"erro","mensagem":"Sem sinal da câmera"}` e nova tentativa após a espera (2 s → dobra → máx. 30 s; volta a 2 s depois de receber um quadro).
  - Log: `console.error('[camera <id>]', mascarar(stderr, senha))`.
- `test/fixtures/ffmpeg-falso.js`: script Node que imprime um JPEG mínimo (`FFD8 <contador> FFD9`) a cada 50 ms no stdout. Com `FALSO_MODO=sair`, escreve os próprios argumentos no stderr e sai com código 1. Os testes usam `ffmpeg: process.execPath, prefixo: [caminhoDoFalso]` e passam `FALSO_MODO` por `process.env`.

- [ ] **Step 1: Escrever os testes** (ws falso = `EventEmitter` com `send(dado)`, `close(codigo, motivo)`, `readyState = 1`, `bufferedAmount = 0`, guardando o que recebeu; tempos curtos nas opções):
  - `entrega quadros e reaproveita o processo`: dois espectadores na câmera 1 recebem quadros binários, e só existe 1 processo (exponha `servico.processos.size` só para teste).
  - `novo espectador recebe o último quadro na hora`: depois que o primeiro recebeu um quadro, o segundo recebe um binário no mesmo tick do `assistir`.
  - `para depois do último sair`: com `esperaParadaMs: 100`, emite `close` no único ws. Em 50 ms o processo ainda existe; em 200 ms, `processos.size === 0`.
  - `descarta quadro para cliente lento`: um ws com `bufferedAmount = 2_000_000` não recebe binários, enquanto o outro recebe.
  - `reinicia com espera crescente`: com `FALSO_MODO=sair`, `esperaMinMs: 50`, `esperaMaxMs: 200`, os intervalos entre spawns crescem (50, 100, 200, 200). O ws recebe `{"tipo":"erro","mensagem":"Sem sinal da câmera"}`.
  - `ffmpeg ausente gera erro claro`: `ffmpeg: '/nao/existe/ffmpeg'` → o ws recebe `mensagem` `'ffmpeg não encontrado (configure FFMPEG_PATH)'`, e o processo do teste não cai.
  - `câmera inativa fecha com 4404`: `buscarCamera` devolve `{ ativo: false }` → `close(4404, …)`.
  - `log não mostra a senha`: com `FALSO_MODO=sair` e senha `'s3cr3t@'`, nada capturado de `console.error` contém `s3cr3t`.
- [ ] **Step 2: Rodar** `node --test test/cameras-servico.test.js`. Esperado: FAIL.
- [ ] **Step 3: Implementar** com `child_process.spawn(ffmpeg, [...prefixo, ...argumentosFfmpeg(url)], { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true })`. Um registro por câmera: `{ proc, espectadores: Set, ultimo: Buffer|null, espera, timerParada, timerReinicio }`. Ao matar, use `proc.kill()` e ignore a saída que vier depois (para não disparar reinício).
- [ ] **Step 4: Rodar** os testes. Esperado: PASS (todos os arquivos com `npm test`).
- [ ] **Step 5: Commit** `feat(cameras): serviço de ffmpeg sob demanda`

---

### Task 4: API de câmeras e backup

**Files:**
- Create: `src/cameras/validar.js`
- Modify: `src/routes/api.js` (`/estado` em ~55-79; nova seção depois de comandos; assinatura `criarApi({ modbus, notificar, cameras })`)
- Modify: `src/backup.js:11` (`TABELAS`)
- Test: `test/cameras-validar.test.js`

**Interfaces:**
- Consumes: `ServicoCameras.recarregar(id)` (Task 3), como `cameras` em `criarApi`.
- Produces:
  - `validarCamera(corpo: object, exigir: (cond, msg) => void): { nome, url, usuario, senha, ativo, ordem, gatilhos: [{ id?: number, ponto_id: number, canto, tamanho, manter_s }] }`. `senha` vem `undefined` quando o campo está vazio ou ausente (significa manter a atual). Valores padrão: `canto 'sd'`, `tamanho 'm'`, `manter_s 0`, `ativo true`.
  - `/api/estado`: `cameras: [{ id, local_id, nome, url, ativo, ordem, tem_senha: boolean }]` (sem `usuario` e sem `senha`) (selecione as colunas explicitamente, nunca `SELECT *`) e `camera_gatilhos: [...]`.
  - `POST /api/cameras` (admin, corpo com `local_id`), `PUT /api/cameras/:id` (admin), `DELETE /api/cameras/:id` (admin). As respostas seguem o mesmo formato de câmera do `/estado`. `usuario` só aparece em `GET /api/cameras/:id` (admin), para preencher o formulário; a senha nunca aparece.
- Mensagens de validação exatas: `'Informe o nome da câmera'`, `'A URL deve começar com rtsp:// ou rtsps://'`, `'Não coloque usuário e senha na URL; use os campos próprios'`, `'Canto inválido'`, `'Tamanho inválido'`, `'Tempo para manter aberta deve ser de 0 a 300 s'`, `'O ponto do gatilho precisa ser de um CLP do mesmo local da câmera'`, `'Ponto repetido nos gatilhos'`.

- [ ] **Step 1: Escrever os testes** de `validarCamera` com um `exigir` que lança `Error(msg)`: um caso válido completo normalizado (com espaços aparados); cada mensagem acima, exceto a do local (essa depende do banco); `senha: ''` → `undefined`; `manter_s: 301` → erro; `url: 'rtsp://a:b@h/x'` → erro de credenciais.
- [ ] **Step 2: Rodar** e ver FAIL.
- [ ] **Step 3: Implementar** `validar.js` e as rotas. Grave os gatilhos dentro de `db.transacao` no padrão de `salvarComandos` (`api.js:278`). A checagem do local é uma query que junta `pontos → dispositivos → edificios` e compara o `local_id`. Depois de gravar ou excluir: `cameras.recarregar(id)` e `notificar('config', {})`. Em `src/server.js`, crie o `ServicoCameras` (com `buscarCamera` = `SELECT id, url, usuario, senha, ativo FROM cameras WHERE id = $1`) e passe para `criarApi`. Acrescente `'cameras', 'camera_gatilhos'` ao fim de `TABELAS`, e as referências obrigatórias (`cameras.local_id → locais`, `camera_gatilhos.camera_id → cameras`, `camera_gatilhos.ponto_id → pontos`) no mapa da linha ~20 de `backup.js`.
- [ ] **Step 4: Verificar.** `npm test` PASS; `node --check` em `api.js`, `backup.js`, `server.js`. Com o servidor na porta 3017, use `curl` com o cookie do admin: crie uma câmera com senha, confira que `/api/estado` traz `tem_senha: true` e não tem `senha` nem `usuario`, e que um PUT sem senha mantém `tem_senha: true`. Faça um backup e restaure: as câmeras e os gatilhos voltam.
- [ ] **Step 5: Commit** `feat(cameras): API, validação e backup`

---

### Task 5: WebSocket de vídeo

**Files:**
- Modify: `src/server.js` (handler `upgrade`, `encerrar`)
- Test: `test/fixtures/cliente-camera.js` (script manual)

**Interfaces:**
- Consumes: `ServicoCameras.assistir`, `pararTudo` (Task 3).
- Produces: `ws://<host>/ws/camera/<id>` autenticado pelo mesmo cookie do `/ws`. É um segundo `WebSocketServer({ noServer: true })` separado, para não receber as mensagens de `notificar` nem entrar no keep-alive do `/ws`; faça ping a cada 30 s nele também.

- [ ] **Step 1: Implementar.** No `upgrade`, casar `^/ws/camera/(\d+)$`. Sem sessão → 401 como hoje. Com sessão → `wssCameras.handleUpgrade(...)` e `cameras.assistir(id, ws)`. Em `encerrar()`, chamar `cameras.pararTudo()` antes de `server.close()`.
- [ ] **Step 2: Criar** `test/fixtures/cliente-camera.js <porta> <id> <cookie>`: conecta e imprime `quadro <bytes>` ou o JSON recebido, até 5 s.
- [ ] **Step 3: Verificar** com `FFMPEG_PATH` apontando para um wrapper do `ffmpeg-falso.js`. No Linux, um script sh executável que roda `exec node test/fixtures/ffmpeg-falso.js "$@"`, guardado no scratchpad e não no repo. Com a porta 3017: o cliente imprime `quadro …` várias vezes; sem cookie, recebe 401; com o id de uma câmera inativa, fecha com 4404. O `/ws` continua recebendo `pontos` normalmente.
- [ ] **Step 4: Teste real (se houver câmera ou MediaMTX).** Instale o ffmpeg e o MediaMTX só no ambiente de desenvolvimento, publique `ffmpeg -re -f lavfi -i testsrc=size=1280x720:rate=25 -c:v libx264 -f rtsp rtsp://127.0.0.1:8554/teste`, cadastre `rtsp://127.0.0.1:8554/teste` e repita a verificação. Se não der para instalar, registre que esse passo ficou pendente.
- [ ] **Step 5: Commit** `feat(cameras): WebSocket de vídeo /ws/camera/:id`

---

### Task 6: Componente de vídeo e tela "Câmeras"

**Files:**
- Create: `public/js/camera-video.js`
- Create: `public/js/cameras.js`
- Modify: `public/js/app.js` (import + mapa de rotas), `public/index.html:27-32` (item no `<nav>` com `data-rota="cameras" data-papel="operador"`), CSS em `public/css/`

**Interfaces:**
- Consumes: `/ws/camera/:id` (Task 5); `store.estado.cameras` (Task 4).
- Produces: `abrirVideo(img: HTMLImageElement, cameraId: number, aoEstado?: (estado: 'conectando'|'ao-vivo'|'sem-sinal', mensagem?: string) => void): { fechar(): void }`. Cada quadro binário vira `URL.createObjectURL(new Blob([dado], { type: 'image/jpeg' }))`, e o URL anterior é revogado no `load` do novo. Fechamento inesperado → `'sem-sinal'` e reconexão em 3 s. Fechamento com 4404 → `'sem-sinal'` com a mensagem `'Câmera indisponível'`, sem reconectar. `fechar()` fecha o ws, revoga o último URL e cancela a reconexão.
- A tela `cameras.js` segue o formato dos módulos de tela (`{ titulo: 'Câmeras', render, atualizar, sair }`): grade das câmeras **ativas** do `store.localAtual()` ordenadas por `ordem, nome`, 2 colunas (1 em `max-width: 760px`), nome + selo de estado por câmera; clique abre o modal grande (`abrirModal` de `util.js`) com outro `abrirVideo`, fechado junto com o modal; sem câmeras → cartão vazio "Nenhuma câmera cadastrada para este local. Cadastre em Configurações › Câmeras." `atualizar('config')` refaz a grade; `sair()` fecha todos os vídeos.

- [ ] **Step 1: Implementar** os dois módulos, a rota e o menu (ícone SVG inline no estilo dos outros itens do `<nav>`).
- [ ] **Step 2: Verificar a sintaxe.** `node --input-type=module --check < public/js/camera-video.js` e o mesmo para `cameras.js` e `app.js`.
- [ ] **Step 3: Verificar no navegador** (porta 3017, ffmpeg falso ou MediaMTX), com o Playwright CLI:
  - Operador vê "Câmeras" no menu e os quadros atualizando. Visualizador não vê o menu e continua indo para a Tela do mapa.
  - Ao sair da rota, os WebSockets de câmera fecham (aba Network) e o ffmpeg para depois de 15 s.
  - Deixe 5 minutos em uma câmera e compare o heap no DevTools (Memory). Ele não pode crescer sem parar, porque isso indicaria object URLs sem revogar.
- [ ] **Step 4: Commit** `feat(cameras): tela de preview e componente de vídeo`

---

### Task 7: Lógica dos gatilhos e camada na Tela do mapa

**Files:**
- Create: `public/js/gatilhos.js`
- Modify: `public/js/tela-mapa.js` (render do `#tm-mapa`, `atualizar`, `sair`), CSS
- Test: `test/gatilhos.test.js`

**Interfaces:**
- Consumes: `abrirVideo` (Task 6); `store.estado.camera_gatilhos`, `cameras`, `pontos`, `dispositivos`.
- Produces (`gatilhos.js`, puro, sem DOM):
  - `gatilhoAtivo(ponto, dispositivo): boolean` = `ponto?.valor === true && dispositivo?.online === true && !ponto.fora_horario`.
  - `calcularJanelas({ gatilhos, ativo: (g) => boolean, estado: Map<number, { ativo: boolean, ultimoAtivoEm: number|null, dispensado: boolean }>, agora: number }): { janelas: Array<{ camera_id, canto, tamanho, gatilho_id }>, proximaRevisaoMs: number|null }`. Atualiza `estado` e segue estas regras:
    - Um gatilho está *visível* quando não está `dispensado` **e** está ativo agora ou `agora - ultimoAtivoEm < manter_s * 1000`.
    - Na subida (estava inativo e agora está ativo), `dispensado = false`. No primeiro cálculo, sem entrada no estado, um gatilho ativo conta como subida.
    - Uma janela por câmera: entre os visíveis da mesma câmera, vale o de menor `id`.
    - `janelas` saem ordenadas por `gatilho_id`. O empilhamento dentro do canto segue essa ordem.
    - `proximaRevisaoMs` = o menor tempo que falta para algum gatilho visível só por `manter_s` expirar; `null` se não houver.
  - `dispensar(estado, gatilhoIds: number[]): void` marca `dispensado = true`.
- Tela do mapa: um contêiner `<div class="tm-cameras">` dentro de `#palco`, com 4 filhos `.tm-canto.se/.sd/.ie/.id` em position absolute. Cada janela é `.tm-camera.tam-p|m|g` com largura 25/35/50% do palco, `aspect-ratio: 16/9`, `<img>` com `object-fit: contain`, título com o nome da câmera e botão ✕ (`data-acao="fechar-camera" data-camera`). Fica com z-index abaixo do `#popup` e do banner crítico. As janelas são reconciliadas por `camera_id`: abrir chama `abrirVideo`, sumir chama `fechar()`, e uma janela que continua não é recriada. Recalcule em `atualizar` (todos os motivos) e num `setTimeout(proximaRevisaoMs)`. O ✕ chama `dispensar` nos gatilhos visíveis daquela câmera e recalcula. `sair()` e `render()` fecham todos os vídeos. Como o `render()` recria o DOM, guarde o `estado` no módulo e não reinicie ele no `render`.

- [ ] **Step 1: Escrever os testes** (`test/gatilhos.test.js`, `import` de `../public/js/gatilhos.js`):
  - `gatilhoAtivo respeita online e horário`: valor true + online → true; offline → false; `fora_horario` → false; `valor null` → false.
  - `abre quando ativo e fecha ao desligar sem manter_s`.
  - `manter_s segura aberta e informa a próxima revisão`: `manter_s: 10`, desliga em t=1000 → em t=5000 continua visível com `proximaRevisaoMs === 6000`; em t=11001 some.
  - `reativar dentro de manter_s mantém aberta`: desliga em t=0, religa em t=3000 → continua visível sem interrupção, e `ultimoAtivoEm` é atualizado.
  - `dispensar fecha até a próxima subida`: dispensado com o ponto ativo → some; continua ativo → continua sumido; desliga e religa → volta.
  - `mesma câmera em dois gatilhos vira uma janela com o canto do menor id`.
  - `já ativo na primeira avaliação abre` (a tela foi aberta com o portão já aberto).
- [ ] **Step 2: Rodar** `node --test test/gatilhos.test.js`. Esperado: FAIL.
- [ ] **Step 3: Implementar** `gatilhos.js` e a camada em `tela-mapa.js`.
- [ ] **Step 4: Verificar.** `npm test` PASS; `--check` dos módulos. No navegador (porta 3017, `npm run simulador` + `npm run seed` + câmera falsa vinculada a uma entrada do simulador): liga a entrada → a janela abre no canto e no tamanho certos; duas câmeras no mesmo canto ficam empilhadas; desliga → fecha depois de `manter_s`; o ✕ fecha e só volta no próximo acionamento; o balão do CLP fica por cima da janela; a tela Mapa comum não mostra câmeras.
- [ ] **Step 5: Commit** `feat(cameras): câmera abre na Tela do mapa quando o ponto liga`

---

### Task 8: Cadastro em Configurações › Câmeras

**Files:**
- Modify: `public/js/config.js` (lista de abas ~linha 30, `desenharAba` ~41-46, cliques ~186)

**Interfaces:**
- Consumes: `POST/PUT/DELETE /api/cameras`, `GET /api/cameras/:id` (Task 4); `abrirVideo` (Task 6).
- Produces: a aba `cameras` ("Câmeras"), com a lista das câmeras do local atual (nome, URL, ativo, quantidade de gatilhos, botões editar/excluir com confirmação) e um formulário em modal com:
  - Nome, URL RTSP (dica abaixo do campo: "Use a URL do substream da câmera (resolução menor) — ex.: rtsp://192.168.1.20:554/Streaming/Channels/102"), usuário, senha (`placeholder="mantida"` quando `tem_senha`), ativo.
  - Botão "Testar", que só funciona com a câmera já salva: abre `abrirVideo` dentro do modal. Com alterações não salvas, mostre o aviso "Salve para testar com os dados novos".
  - A lista de gatilhos (adicionar e remover linhas): select de ponto com os pontos `monitorar` dos CLPs do local, no formato `"<CLP> · <I|Q><n> — <nome>"`; select de canto (Superior esquerdo / Superior direito / Inferior esquerdo / Inferior direito); tamanho (Pequeno / Médio / Grande); "Manter aberta por (s)", número de 0 a 300.
  - Os erros da API aparecem com `toast(err.message, 'erro')`, como nas outras abas.

- [ ] **Step 1: Implementar** seguindo o padrão do formulário de dispositivo com comandos (lista dinâmica de linhas).
- [ ] **Step 2: Verificar a sintaxe** com `node --input-type=module --check < public/js/config.js`.
- [ ] **Step 3: Verificar no navegador** (porta 3017):
  - Criar e editar uma câmera com dois gatilhos, depois editar sem digitar a senha. A senha continua (o Testar funciona).
  - A URL com `user:pass@` mostra o erro da API.
  - Excluir a câmera remove os gatilhos.
  - Um operador não vê a aba.
- [ ] **Step 4: Commit** `feat(cameras): cadastro de câmeras e gatilhos`

---

### Task 9: ffmpeg nos pacotes, Docker e documentação

**Files:**
- Modify: `tools/empacotar-portatil.js` (`ALVOS` ~23-25 com o campo `ffmpeg`, nova `prepararFfmpeg(alvo)`, `montar()` ~205)
- Modify: `Dockerfile`, `README.md`, `AGENTS.md`

**Interfaces:**
- Produces: `DashMonitor/ffmpeg/ffmpeg(.exe)` + `LICENSE` em cada pacote, que é o caminho padrão da Task 1.
- Fonte (builds LGPL estáticos do BtbN), com cache em `CACHE` como o Node e o PostgreSQL:
  `https://github.com/BtbN/FFmpeg-Builds/releases/download/latest/ffmpeg-master-latest-{win64|linux64|linuxarm64}-lgpl.{zip|tar.xz}` (`windows` → win64 zip; `linux-x64` → linux64; `raspberry` → linuxarm64). Extraia só `bin/ffmpeg(.exe)` e `LICENSE.txt`.

- [ ] **Step 1: Implementar** `prepararFfmpeg(alvo)` (usando `baixar` e `run` que já existem) e chamar `copiar(prepararFfmpeg(alvo), path.join(pasta, 'ffmpeg'))` em `montar`. No `Dockerfile`, adicionar `RUN apk add --no-cache ffmpeg` antes de `USER node`.
- [ ] **Step 2: Verificar.**
  - `node tools/empacotar-portatil.js linux-x64`, extrair o pacote numa pasta temporária fora do repo e confirmar que `DashMonitor/ffmpeg/ffmpeg -version` roda.
  - Subir o pacote numa porta própria. Uma câmera de teste deve funcionar sem `FFMPEG_PATH` definido.
  - `docker compose build`: deve concluir sem erro.
- [ ] **Step 3: Documentar.**
  - `README.md`: seção "Câmeras IP", cobrindo cadastro, substream, gatilhos na Tela do mapa, `FFMPEG_PATH`, `/ws/camera/:id`, a senha guardada no banco e no backup, e `npm test`.
  - `AGENTS.md`:
    - Stack: o ffmpeg é um binário externo.
    - Comandos: `npm test`.
    - Estrutura: `src/cameras/` e `test/`.
    - Mensagens WebSocket: o canal `/ws/camera/:id`, com quadros binários.
    - Cuidados: a senha nunca vai ao navegador nem ao log, e sempre se usa `ServicoCameras` em vez de abrir outro ffmpeg para a mesma câmera.
- [ ] **Step 4: Commit** `feat(cameras): ffmpeg nos pacotes portáteis e documentação`
