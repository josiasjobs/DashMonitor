# Câmeras IP (RTSP) — design

Data: 2026-11-15

## Intenção

Ver câmeras IP no DashMonitor, **somente visualização** (sem gravação, sem PTZ, sem áudio), de duas formas:

1. **Tela "Câmeras"**: cadastro de câmeras e uma grade de preview ao vivo.
2. **Câmera ligada a um ponto do LOGO!**: na **Tela do mapa**, quando um ponto (entrada I ou saída Q)
   é acionado, o vídeo da câmera abre por cima do mapa, no canto e no tamanho configurados; quando o
   ponto volta a desligar, o vídeo fecha. Ex.: portão acionado → a TV da portaria mostra a câmera do portão.

Ponto de partida: mini PC, ~4 câmeras por salão. Tudo continua 100% offline na rede local.

## Objetivos

- Cadastrar câmeras por salão (nome, URL RTSP, usuário, senha).
- Grade de preview ao vivo com atraso < 1 s.
- Vínculos câmera ↔ ponto, cada um com canto, tamanho e tempo de permanência.
- Várias câmeras abertas ao mesmo tempo na Tela do mapa.
- Funcionar nos pacotes portáteis (Windows, Raspberry Pi, Linux x64) e no Docker sem internet.

## Fora do escopo

- Gravação, snapshots salvos, PTZ, áudio, detecção de movimento da câmera.
- Câmeras abrindo na tela Mapa comum, no Painel ou em qualquer tela que não seja a Tela do mapa.
- Descoberta automática de câmeras (ONVIF).

## Anti-objetivos (seria falha mesmo funcionando)

- Vídeo com vários segundos de atraso: a câmera abre justamente para ver o que acabou de acontecer.
- Senha da câmera chegando ao navegador ou aparecendo em logs.
- Streams de câmera travando o resto da dashboard (API, WebSocket de status, coleta Modbus).
- Dependência de internet em campo (CDN, binário baixado em execução).

## Restrições

- Navegador não toca RTSP: o servidor precisa converter.
- Stack atual: Node ≥ 20 CommonJS, frontend ES modules sem bundler/biblioteca, esquema idempotente
  em `db/schema.sql`, convenções em português (ver `AGENTS.md`).
- Câmeras podem estar em H.264 ou H.265.
- Navegadores limitam a **6 conexões HTTP/1.1 por servidor**; streams MJPEG por HTTP comum ocupariam
  essas conexões e travariam as chamadas da API com 5–6 câmeras abertas.

## Abordagens consideradas

| | Como | Prós | Contras |
|---|---|---|---|
| **A. ffmpeg → MJPEG** (escolhida) | um ffmpeg por câmera decodifica o RTSP e gera JPEGs; o navegador mostra os quadros | atraso < 1 s; aceita H.264 e H.265; sem biblioteca no navegador | CPU para recodificar (mitigado com substream e fps baixo); mais banda (irrelevante em LAN) |
| B. ffmpeg → HLS sem recodificar | ffmpeg só reempacota; hls.js local | quase sem CPU | 3–8 s de atraso + demora para começar; H.265 não toca na maioria dos navegadores |
| C. MediaMTX/go2rtc + WebRTC | servidor de mídia separado | atraso baixo, sem recodificar | mais um binário para empacotar e supervisionar; problema do H.265 continua |

O usuário escolheu **A**. Motivo: a abertura por acionamento só tem valor com atraso baixo, e
recodificar elimina o problema de codec. 4 substreams num mini PC é carga baixa.

**Refinamento (decisão minha):** os quadros JPEG vão ao navegador por **WebSocket** (um por câmera
aberta), e não por `multipart/x-mixed-replace` em HTTP. Assim escapamos do limite de 6 conexões HTTP
(WebSockets não entram nesse limite) e não precisamos de biblioteca nenhuma: cada quadro vira um
`Blob` exibido num `<img>`.

## Design

### Banco (`db/schema.sql`, idempotente)

```sql
CREATE TABLE IF NOT EXISTS cameras (
  id        SERIAL PRIMARY KEY,
  salao_id  INTEGER NOT NULL REFERENCES saloes(id) ON DELETE CASCADE,
  nome      TEXT NOT NULL,
  url       TEXT NOT NULL,            -- rtsp://host[:porta]/caminho (sem usuário/senha)
  usuario   TEXT,
  senha     TEXT,                     -- texto puro: o servidor precisa dela para conectar
  ativo     BOOLEAN NOT NULL DEFAULT TRUE,
  ordem     SMALLINT NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_cameras_salao ON cameras (salao_id);

-- vínculo câmera ↔ ponto: abre a câmera na Tela do mapa quando o ponto liga
CREATE TABLE IF NOT EXISTS camera_gatilhos (
  id         SERIAL PRIMARY KEY,
  camera_id  INTEGER NOT NULL REFERENCES cameras(id) ON DELETE CASCADE,
  ponto_id   INTEGER NOT NULL REFERENCES pontos(id) ON DELETE CASCADE,
  canto      TEXT NOT NULL DEFAULT 'sd' CHECK (canto IN ('se', 'sd', 'ie', 'id')), -- superior/inferior esquerdo/direito
  tamanho    TEXT NOT NULL DEFAULT 'm'  CHECK (tamanho IN ('p', 'm', 'g')),
  manter_s   INTEGER NOT NULL DEFAULT 0 CHECK (manter_s BETWEEN 0 AND 300),     -- segue aberta N s após desligar
  UNIQUE (camera_id, ponto_id)
);
```

- O ponto do gatilho precisa ser de um CLP do **mesmo salão** da câmera (validado na API).
- `cameras` e `camera_gatilhos` entram no backup de configurações (`TABELAS` em `src/backup.js`,
  depois de `pontos`), incluindo a senha, que é configuração como as demais.

### API (`src/routes/api.js`)

- `/api/estado` passa a trazer `cameras` (**sem** `usuario`/`senha`; com `tem_senha` booleano) e
  `camera_gatilhos`.
- `POST /api/cameras`, `PUT /api/cameras/:id`, `DELETE /api/cameras/:id` — admin. O corpo do PUT traz
  a lista completa de `gatilhos`, gravada no mesmo padrão de `salvarComandos` (atualiza por id, cria
  novos, remove os que saíram), dentro de `transacao()`. Senha vazia/ausente no PUT = mantém a atual.
- Validação com `exigir`: URL começa com `rtsp://` ou `rtsps://` e não contém `@` (credenciais vão
  nos campos próprios); canto/tamanho/manter_s nos domínios acima; ponto do mesmo salão.
- Após alterar: `servicoCameras.recarregar(id)` (encerra o ffmpeg da câmera para reconectar com os
  dados novos) e `notificar('config', {})`.

### Serviço de câmeras (`src/cameras/servico.js`, novo)

- Um **ffmpeg sob demanda por câmera**: sobe quando o primeiro navegador assiste e é encerrado
  **15 s** depois que o último sai (evita reiniciar quando a tela pisca/recarrega).
- Comando base:
  `ffmpeg -nostdin -loglevel error -rtsp_transport tcp -i <url com credenciais> -an
   -vf "fps=10,scale=-2:'min(480,ih)'" -c:v mjpeg -q:v 7 -f image2pipe pipe:1`
  As credenciais entram na URL só dentro do processo, com `encodeURIComponent`.
- O serviço separa os JPEGs do stdout (marcadores `FFD8`…`FFD9`), guarda o **último quadro** e o
  envia na hora a quem conectar. Isso faz a câmera "abrir" instantaneamente se ela já estiver rodando.
- Por cliente: se `ws.bufferedAmount` estiver alto (ex.: > 1 MB), o quadro é descartado para aquele
  cliente. Um cliente lento não atrasa os outros nem acumula memória.
- Se o ffmpeg cair: avisa os clientes (mensagem JSON `{ tipo: 'erro', mensagem }`) e tenta de novo
  com espera crescente (2 s → 30 s) enquanto houver alguém assistindo. stderr vai para o log com a
  senha mascarada.
- Caminho do binário: `FFMPEG_PATH` em `src/config.js`. Padrão: `ffmpeg/ffmpeg(.exe)` ao lado do app,
  se existir; senão `ffmpeg` do PATH. Sem ffmpeg, o serviço informa "ffmpeg não encontrado" aos
  clientes; o resto do sistema funciona normalmente.
- No encerramento do servidor (`encerrar()` em `src/server.js`), mata todos os ffmpeg.

### WebSocket de vídeo (`src/server.js`)

- Novo caminho de upgrade: `/ws/camera/:id`, com a mesma autenticação por cookie do `/ws`. Qualquer
  perfil logado pode assistir (o visualizador precisa, por causa da Tela do mapa).
- Mensagens binárias = um JPEG cada; mensagens texto = JSON de estado (`conectando`, `erro`).
- Câmera inativa (`ativo = false`) ou de salão inexistente: fecha com código de erro.

### Frontend

**Componente de vídeo (`public/js/camera-video.js`, novo):** `abrirVideo(imgEl, cameraId)` abre o
WebSocket, troca `img.src` por `URL.createObjectURL(blob)` a cada quadro (revogando o anterior), mostra
"Conectando…" / "Sem sinal" sobre o quadro, reconecta sozinho e devolve `fechar()`. Usado pela grade e
pela Tela do mapa.

**Tela "Câmeras" (`public/js/cameras.js`, rota `#/cameras`):** item novo no menu com
`data-papel="operador"`. Grade das câmeras ativas do salão atual (2 colunas; 1 no celular), cada uma
com nome e indicador de estado; clicar amplia a câmera (modal grande), clicar de novo volta. Os vídeos
são fechados ao sair da rota. O visualizador continua redirecionado à Tela do mapa (regra atual de
`app.js`).

**Cadastro (Configurações › aba "Câmeras", admin):** lista das câmeras do salão; o formulário tem
nome, URL RTSP, usuário, senha (placeholder "mantida" quando `tem_senha`), ativo, um botão "Testar"
que abre o preview ali mesmo e a lista de **gatilhos**: ponto (select com os pontos monitorados dos
CLPs do salão, "CLP · I3 — Nome"), canto, tamanho e "manter aberta por (s)". Dica no formulário:
use a URL do **substream** da câmera.

**Tela do mapa (`public/js/tela-mapa.js`):**
- Camada absoluta sobre `#palco` (o mapa em si, não as colunas de cards), com 4 cantos.
- Lógica **por estado, não por borda**: a cada `pontos`/`config`/`dispositivo`, para cada gatilho do
  salão, o gatilho está *ativo* quando o ponto tem `valor === true`, o CLP está `online` e o ponto não
  está `fora_horario`. Assim, ao abrir a tela com o portão já aberto, a câmera já aparece.
- Ativo → abre (ou mantém) a janela. Deixou de estar ativo → fecha depois de `manter_s` segundos
  (se reativar antes, cancela o fechamento).
- Mesma câmera com dois gatilhos ativos: uma janela só, no canto/tamanho do gatilho de menor id.
- Mesmo canto: as janelas empilham (vertical, a partir do canto). Tamanhos: P = 25%, M = 35%,
  G = 50% da largura do mapa, proporção 16:9 com o vídeo contido.
- Cada janela tem nome da câmera e ✕. O ✕ fecha até o ponto desligar e ligar de novo.
- `sair()` e re-render fecham todos os WebSockets de vídeo.
- A camada fica abaixo do balão do CLP e do banner de alarme crítico (z-index), para não escondê-los.

### Empacotamento e Docker

- `tools/empacotar-portatil.js`: baixa e põe em cache um **ffmpeg estático LGPL** para cada alvo
  (win64, linux64, linuxarm64) e copia para `ffmpeg/` dentro do pacote, com a licença. O empacotador
  já exige internet, então não muda o requisito de campo.
- `Dockerfile`: `apk add --no-cache ffmpeg`.
- `README.md` e `AGENTS.md`: documentar câmeras, `FFMPEG_PATH`, `/ws/camera/:id` e a dica do substream.

## O que fica para quem for implementar

- Fonte exata dos binários ffmpeg (ex.: builds LGPL do BtbN) e verificação de integridade.
- Detalhes visuais (bordas, sombras, animação de abrir/fechar) seguindo o CSS existente.
- Como testar sem câmera real: ex.: MediaMTX local publicando um vídeo de teste com
  `ffmpeg -re -f lavfi -i testsrc ...` só no ambiente de desenvolvimento. Nada disso vai no pacote.
- Ajuste fino de fps/qualidade/resolução, se 10 fps e 480 linhas pesarem na prática.

## Decisões minhas (para revisão)

1. Quadros pelo WebSocket em vez de MJPEG por HTTP (por causa do limite de 6 conexões).
2. ffmpeg sob demanda, encerrado 15 s após o último espectador: a primeira abertura de uma câmera
   parada leva ~1–3 s (tempo de conectar no RTSP). **Confirmado pelo usuário** (a alternativa, manter
   conectadas as câmeras com gatilho, foi descartada pelo custo de CPU constante).
3. "Ativo" exige CLP online e ponto dentro do horário; câmera some se o CLP cair.
4. ✕ manual fecha até o próximo acionamento.
5. Tela "Câmeras" para admin e operador; cadastro só admin.
6. Senha da câmera em texto puro no banco (necessário para conectar) e incluída no backup.
7. Tamanhos P/M/G = 25/35/50% da largura do mapa; mesmo canto empilha.
