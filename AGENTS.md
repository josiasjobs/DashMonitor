# AGENTS.md — DashMonitor

Dashboard web de monitoramento com CLPs (ex.: **Siemens LOGO!**): lê os CLPs via **Modbus TCP**,
grava status/eventos no **PostgreSQL** e mostra tudo em tempo real no navegador. Roda 100% na rede
local, sem internet. Toda a interface, código, mensagens e documentação são em **português do Brasil**.

## Stack

- **Node.js ≥ 20**, CommonJS no backend (`require`), sem TypeScript e sem etapa de build.
- Express 5, `ws` (WebSocket), `pg`, `modbus-serial`, `multer` (upload da imagem do mapa), `dotenv`.
- Frontend: HTML/CSS/JS puro com **ES modules** em `public/` (sem framework, sem bundler, sem CDN —
  nada pode depender de internet).
- PostgreSQL 13+ externo **ou** PostgreSQL embutido (`DB_EMBUTIDO=true`, usado no pacote portátil).
- **ffmpeg** (binário externo, não é pacote npm) para as câmeras IP: `FFMPEG_PATH`, senão `<pacote>/ffmpeg/ffmpeg(.exe)`,
  senão o `ffmpeg` do PATH (ver `src/config.js`).
- Testes com `node:test` (embutido, sem dependências) em `test/`; não há linter.

## Comandos

```bash
npm install
npm start              # node src/server.js (porta PORT, padrão 3000)
npm run dev            # node --watch src/server.js
npm test               # node --test (Node 22.12+; testes em test/, apoio em tools/teste/)
npm run simulador      # 3 LOGO! simulados em 127.0.0.1:5020–5022
npm run seed           # local de demonstração apontando para o simulador
npm run empacotar      # pacotes portáteis Windows / Raspberry Pi em dist/ (precisa de internet)
docker compose up -d --build                 # PostgreSQL + app
docker compose --profile demo up -d          # + simulador
```

Para rodar com o PostgreSQL embutido usando o Postgres do sistema (Linux):
`PORT=3001 DB_EMBUTIDO=true PG_DIR=/usr/lib/postgresql/16 node src/server.js` (banco em `dados/postgres`, porta 5433).

Verificação mínima após alterar código: `npm test`, `node --check <arquivo>` nos arquivos do backend e
`node --input-type=module --check < public/js/<arquivo>.js` no frontend; depois teste no navegador
(Playwright CLI: `playwright-cli open --browser chromium http://localhost:<porta>`).

## Estrutura

```
src/server.js          HTTP + WebSocket (/ws), migração e inicialização do coletor Modbus
src/config.js          variáveis de ambiente (.env ou DASH_CONFIG) e padrões
src/db.js              pool pg, migrar() (aplica db/schema.sql), transacao()
src/instalacao.js      primeiro acesso: nome do local + conta de administrador
src/spa.js             devolve o index.html ao abrir o endereço de uma tela
src/auth.js            scrypt + cookie de sessão assinado (HMAC), perfis, admin inicial
src/routes/api.js      API REST inteira (/api/*)
src/modbus/logo.js     mapa de endereços do LOGO! (offsets I/Q/AI, expansões DM8)
src/analogico.js       regras puras dos pontos AI: escala ganho/offset, alarme com histerese, mensagens, validação
src/cards.js           regras puras de posição dos cards do Painel de monitoramento (10 células; grupo de gráficos = 2 células na mesma coluna)
src/layout.js          regras puras da arrumação dos cards por usuário (chaves p/g/c, tela efetiva, mover/colocar/remover)
src/tela-usuario.js    tela de um usuário (comandos liberados, itens disponíveis e cards por local), a partir do banco
src/telas.js           telas liberadas ao Monitor e quem pode acionar comando
src/grupos.js          validação pura dos grupos de gráficos (1–3 pontos AI do mesmo CLP)
src/modbus/poller.js   ServicoModbus: um coletor por CLP, detecção de mudanças/alarmes, comandos
src/cameras/           câmeras IP: ServicoCameras (ffmpeg sob demanda), util.js (URL, args, separador JPEG), validar.js, conexao.js (porta RTSP responde?)
src/pg-embutido.js     initdb/start/stop do PostgreSQL embutido
db/schema.sql          esquema completo, idempotente, executado a cada inicialização
public/js/app.js       store global, sessão, WebSocket, roteamento por endereço (/geral, /painel, /mon/painel...; `/geral` é o painel.js e `/painel` é o mapa.js)
public/js/*.js         uma tela por arquivo (painel, mapa, tela-mapa, tela-cameras, cameras, eventos, config) + util.js
public/js/camera-form.js   cadastro de câmera (admin) aberto na tela Câmeras
public/js/camera-video.js  vídeo de câmera por WebSocket num <img>; gatilhos.js: regra (pura) de abrir câmeras no Painel de monitoramento;
                       arranjo-cameras.js: regra (pura) do layout "Destaque (10)" da Tela de câmeras
public/js/menu-grupos.js  menu lateral dos grupos de câmeras (Câmeras e Tela de câmeras); grupos-cameras.js: regras puras;
                       modal-camera.js: câmera ampliada. Validação no backend: src/cameras/grupos.js
public/js/grafico.js   gráfico SVG (sem biblioteca) do histórico dos AI (`montarSvg`, modo normal e compacto); status-ponto.js: status/texto do ponto (sem DOM)
public/js/mapa-vista.js  marcadores e detalhes do CLP/ponto: balão na tela Painel, rodapé (`obterRodape`) no Painel de monitoramento
public/js/cards-layout.js layout puro das colunas de cards do Painel de monitoramento
public/js/card-escolha.js lista de escolha (Itens/Comandos) de uma posição de card
public/js/package.json só marca os módulos como ESM para os testes do Node
test/, tools/teste/    testes node:test; ffmpeg falso e cliente de WebSocket de câmera para testes
tools/                 simulador, seed, empacotadores e scripts dos pacotes portáteis
dados/, uploads/       dados de execução (banco embutido, logs, imagens) — fora do git
```

Hierarquia de dados: **local → edifício → dispositivo (CLP) → ponto (I/Q/AI)**; cada CLP também tem `comandos`
(comandos de rede: escrevem um bit V/M, ligado a uma entrada NI do programa do LOGO!); `eventos` guarda o histórico.
Cada local tem `cameras` (RTSP) e cada câmera tem `camera_gatilhos` (ponto que a abre no Painel de monitoramento).

## Convenções

- Nomes de variáveis, funções, colunas e rotas em português (`local`, `dispositivo`, `ponto`,
  `exigir`, `recarregar`...). Mantenha o padrão.
- **Esquema do banco**: não há ferramenta de migração. Toda mudança vai em `db/schema.sql` de forma
  idempotente (`CREATE ... IF NOT EXISTS`, `ALTER TABLE ... ADD COLUMN IF NOT EXISTS`), pois o
  arquivo roda inteiro em toda inicialização e precisa funcionar em bancos já existentes.
- **API**: validação com `exigir(cond, msg)` (gera HTTP 400 com `{ erro }`); erros não tratados viram
  500 "Erro interno". Proteja rotas com `admin` (`auth.exigirPapel`). Perfis:
  `admin` > `visualizador`. O visualizador (**"Monitor"** na interface) só usa as telas dedicadas marcadas em
  `usuarios.telas` (`/mon/painel`, `/mon/cameras` e os atalhos `/mon`; regras em `src/telas.js`); na API, só `GET /me`,
  `GET /estado`, o vídeo em `/ws/camera/:id`, o histórico (`/pontos/:id/historico`) dos pontos que pertencem a um grupo
  de gráficos, `PUT /layout/:localId` (os próprios cards, com a tela Painel) e `POST /comandos/:id/acionar` (com a tela
  Painel e o comando em `usuario_comandos`). Perfil, telas e nome vêm **do banco a cada pedido** (`auth.usuarioAtual`,
  também nos WebSockets): o cookie só identifica o usuário. Comandos de rede são a única escrita no CLP permitida ao
  Monitor; saídas Q, não.
- **Cards do Painel de monitoramento**: 10 posições (0–4 esquerda, 5–9 direita). Ponto avulso ocupa 1; **grupo de gráficos**
  (`grupos_grafico`, `pontos.grupo_id`) ocupa 2 seguidas na mesma coluna. Toda regra de posição/troca fica em
  `src/cards.js` (testada). Antes de alterar ou excluir edifício, CLP ou grupo numa transação que mexe nos cards, use
  `travarLocais()` (`src/travas.js`): travar o local depois causa deadlock. Ponto de grupo não é card avulso (`card` falso, `card_posicao` nulo).
  - `pontos.card` = disponível na lista (sem limite de quantidade; só pontos monitorados). `card_posicao` (pontos e grupos)
    é só a posição na **arrumação padrão**, preenchida por `acomodarCards`; quem não cabe fica nulo, sem erro.
  - Cada usuário tem a própria arrumação por local (`usuario_layouts`, JSON `[{chave, posicao}]`, chaves `p`/`g`/`c` =
    ponto, grupo, comando); sem linha, vale a padrão. Regras em `src/layout.js` (testada); `src/tela-usuario.js` monta a
    tela entregue em `GET /estado` (`tela_cards`, `tela_itens`, `meus_comandos`) e `PUT /layout/:localId`
    (`mover`/`colocar`/`remover`) a altera. Item excluído, desmarcado ou não liberado é ignorado na leitura. O navegador
    só desenha e envia operações.
  - `usuario_comandos` e `usuario_layouts` ficam fora do backup. Como a restauração reaproveita ids, `src/backup.js`
    retira a liberação de comando cujo CLP ou endereço (ou IP/porta/Unit ID do CLP) mude; mantenha isso ao alterar o
    que define o destino de um comando.
- Depois de alterar cadastro que afete a coleta (locais, edifícios, dispositivos), chame
  `await modbus.recarregar()` e `notificar('config', {})` para os navegadores recarregarem o estado.
- Mensagens WebSocket: `pontos`, `dispositivo`, `eventos`, `config`, `posicao`, `layout` (`{ usuario_id }`: o
  navegador desse usuário recarrega o estado). Vídeo das câmeras em
  canal próprio `/ws/camera/:id` (binário = quadro JPEG, texto = JSON de estado, fechamento 4404 = indisponível).
- Um CLP só é coletado quando `dispositivos.ativo` **e** `locais.ativo` são verdadeiros; a API expõe
  isso em `/api/estado` como `dispositivos[].monitorando`. No frontend use `monitorando` (não `ativo`)
  para decidir se o CLP está em coleta.
- **Pontos analógicos (`tipo_io = 'AI'`, AI1–AI8)**: o valor é `bruto × ganho + offset` (mesma escala do bloco do
  LOGO!Soft Comfort), em `valor_num`; o booleano `valor` fica nulo. Alarme por `alarme_alto`/`alarme_baixo` com
  `histerese`; eventos só nas transições. Regras em `src/analogico.js` (testadas); o coletor só lê AI se o CLP tem
  ponto AI monitorado (`qtd_ai`). Amostras vão para `amostras` a cada `AMOSTRA_INTERVALO_S`; o histórico
  (`/api/pontos/:id/historico`) agrupa no SQL sem `date_bin` (precisa rodar no PostgreSQL 13).
  `escala_min`/`escala_max` (opcionais, sempre juntas e mín. < máx.; validadas em `analogico.validar`) definem a faixa de exibição:
  grupo de gráficos em que **todos** os membros têm escala vira card de tubos verticais no Painel de monitoramento, senão mostra os mini-gráficos.
- Colunas numéricas lidas pelo frontend usam `DOUBLE PRECISION`, não `NUMERIC` (o `pg` devolve NUMERIC como texto).
- Módulos do frontend testados no Node não podem tocar `document` ao serem importados (`util.js` toca): ponha a parte
  pura num módulo próprio (ex.: `status-ponto.js`, `grafico.js`) e reexporte se preciso.
- Frontend: renderização por template strings; sempre escape dados com `esc()` de `util.js`.
  Chamadas HTTP via `api(url, { metodo, corpo })`.

## Cuidados

- Sistema de campo, offline: não adicione dependências de rede (CDN, fontes, mapas online, APIs externas).
- Comandos de saída escrevem direto nas saídas Q dos CLPs reais — cuidado ao testar contra
  equipamentos de verdade; prefira o simulador.
- Operações Modbus no mesmo CLP são serializadas (`exclusivo()` em `poller.js`); mantenha isso ao
  adicionar leituras/escritas.
- O LOGO! real pode atender **um único cliente Modbus por vez**: uma 2ª conexão abre o TCP mas recebe
  timeout. Qualquer leitura/escrita avulsa num CLP que já está sendo coletado deve usar a conexão do
  coletor (`coletorDoEndereco()` / `lerAvulso()`), nunca abrir outra. O simulador não tem esse limite.
- Câmeras: a senha nunca vai ao navegador (`/api/estado` usa `COLUNAS_CAMERA`, sem `usuario`/`senha`) nem aos logs
  (`mascarar()`). Sempre passe pelo `ServicoCameras` (um ffmpeg por câmera, compartilhado); nunca abra outro ffmpeg
  para a mesma câmera. Depois de alterar câmeras chame `cameras.recarregar(id)` e `notificar('config', {})`.
- Scripts `.bat`/`.ps1` dos pacotes portáteis precisam de CRLF (ver `.gitattributes`).
- Não há usuário padrão: com a tabela `usuarios` vazia, a tela de primeiro acesso (`/api/instalacao`) pede o nome do
  local e cria o administrador. Em testes, crie-o com `POST /api/instalacao {local, login, senha}`.
- Ao atualizar funcionalidades ou rotas, mantenha o `README.md` em sincronia.
- `LOGO_OFFSET_AI` (padrão 0 = AI1 no input register 0) foi validado só no simulador; confira no primeiro CLP real.
- Para testar com o app rodando use porta e banco próprios (ex.: `PORT=3101`, `DATABASE_URL` de um Postgres
  descartável e `DB_EMBUTIDO=false`): o `.env` local liga o banco embutido e o usuário pode estar com o servidor
  dele aberto na porta padrão. Vale também para `npm run seed` e qualquer script que chame `db.migrar()`: com
  `DB_EMBUTIDO=true` eles reutilizam o banco embutido **em uso** (e gravam nele). Nunca encerre processos por padrão
  (`pkill -f "node src/server.js"`): mate só o PID da sua porta de teste.
