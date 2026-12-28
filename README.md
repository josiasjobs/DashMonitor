# DashMonitor — Monitoramento com CLPs

Dashboard web para monitorar, em tempo real, instalações controladas por **CLPs** — como o **Siemens LOGO!** —
ligados em rede via **Modbus TCP**. Serve para prédios, condomínios, galpões, pátios, sistemas de água e
outros locais com vários edifícios (guarita, auditório, escritórios, caixa d'água etc.).
O status de cada entrada/saída é gravado no **PostgreSQL**.
O mapa de endereços Modbus implementado é o do LOGO!; outros CLPs com Modbus TCP exigem adaptar
`src/modbus/logo.js`.

```
 ┌─────────────┐   Modbus TCP (502)   ┌───────────────────────────┐     WebSocket / HTTP     ┌───────────┐
 │ LOGO! Guarita├──────────┐          │  DashMonitor (Node.js)     │◄────────────────────────►│ Navegador │
 ├─────────────┤          ├─────────►│  • coleta Modbus (poller)  │                          │ Geral     │
 │ LOGO! Audit. ├──────────┤          │  • API REST + login        │                          │ Painel    │
 ├─────────────┤          │          │  • tempo real (WebSocket)  │                          │ Eventos   │
 │ LOGO! Caixa  ├──────────┘          └─────────────┬─────────────┘                          │ Config.   │
 └─────────────┘                                    │ SQL                                    └───────────┘
                                              ┌─────▼──────┐
                                              │ PostgreSQL │  configuração, status atual e histórico
                                              └────────────┘
```

## Funcionalidades

- **Cadastro (Configurações)**
  - **Dados**: nome do local. Depois: Edifícios → Dispositivos (CLP LOGO!).
  - Por enquanto não há tela para criar, excluir ou desativar locais (a API `/api/locais` continua disponível).
  - Novo dispositivo: **nome**, **edifício**, **IP de conexão**, porta Modbus, Unit ID,
    intervalo de leitura, modelo e quantidade de **módulos de expansão DM8**.
  - Tabela de **entradas I1…I8** e **saídas Q1…Q4** (mais I9…/Q5… com expansão), onde se define
    **quais serão monitoradas**, nome/função, categoria (presença, sirene, motor, nível, porta, bomba,
    iluminação, alarme, temperatura), inversão de lógica (contato NF), condição de alarme, textos
    de status ("Aberto/Fechado", "Cheia/Nível baixo"…) e se a saída aceita **comando remoto**.
  - **Entradas analógicas (AI1…AI8)**: sensores 0–10 V como temperatura (PT100 com transmissor) e nível. Para cada
    AI informe nome, categoria, **ganho** e **offset** (os mesmos *Gain*/*Offset* do bloco analógico no LOGO!Soft
    Comfort — ex.: boiler `0,12` e `-20` → −20…100 °C), **unidade** (°C, m, %…), casas decimais e, se quiser, limites de
    alarme **abaixo de** / **acima de** com **histerese** (o alarme só normaliza quando o valor volta além do limite
    menos a histerese, evitando liga/desliga quando oscila perto dele). O formulário mostra a leitura ao vivo
    `bruto → convertido` para conferir a escala. O valor aparece nas telas Geral e Painel e nos cards do Painel de monitoramento;
    eventos só são gerados ao entrar e sair do alarme.
  - **Gráfico de histórico** dos analógicos (admin): clique no ponto AI na tela Geral, no card do Painel de monitoramento ou
    em *Gráfico* no balão da tela Painel. Períodos de 1 h a 30 dias, linhas dos limites e valor ao passar o mouse. Uma amostra
    é gravada a cada `AMOSTRA_INTERVALO_S` (padrão 60 s) e mantida por `AMOSTRA_RETENCAO_DIAS` (padrão 90 dias).
  - **Grupos de gráficos** (botão *Grupos* na linha do CLP): um grupo reúne de 1 a 3 entradas analógicas monitoradas do
    mesmo CLP (ex.: as 3 células de uma caixa d'água) e vira um **card duplo** no Painel de monitoramento — ocupa 2 posições seguidas
    de uma coluna — com, empilhados, o valor atual e o gráfico das últimas 6 h de cada ponto, com as linhas dos limites
    de alarme. Tipos: Caixa d'água, Temperatura e Genérico (por ora só mudam ícone e rótulo). O card segue o pior estado
    dos pontos (alarme pisca) e é arrumado como os demais (*Organizar cards*). Um ponto de grupo não é card avulso
    (ao entrar num grupo, perde a marca *Card*).
    O visualizador (TV) vê os gráficos, mas não abre o histórico completo.
  - **Comandos de rede (entradas NI)**: botões que escrevem um bit no CLP para acionar uma entrada de
    rede **NI** do programa (ex.: abrir o portão). Informe nome, NI (referência) e o **endereço VM** ligado
    ao bloco NI no LOGO!Soft Comfort (ex.: `V0.0`; também aceita flags `M1`–`M64`). Com **pulso** o botão é
    *Acionar* (liga e desliga sozinho); sem pulso, *Ligar/Desligar*. Para o admin, aparecem no cartão do CLP na tela
    Geral e no balão do CLP na tela Painel (no Painel de monitoramento, no rodapé). Também podem virar **cards** no
    Painel de monitoramento, para o admin e para o Monitor a quem forem liberados.
  - **Categorias dos sensores** (aba Categorias): edite o **nome**, o **ícone** (biblioteca embutida de ~40 ícones),
    a **animação no mapa** (nenhuma, girar, tremer, acender ou onda mais rápida) e os textos sugeridos de cada categoria,
    e **crie ou exclua** categorias (ex.: "Extintor", "Portão automático"). Ao excluir uma categoria em uso, os sensores
    passam para "Genérico", que é a categoria padrão e não pode ser excluída. Ao editar um dispositivo, escolha a categoria
    de cada sensor; a mudança aparece em tempo real nas telas Geral e Painel e no Painel de monitoramento.
  - **Programação de horário por sensor**: o ícone de relógio ao lado do nome de cada I/O abre um popup onde você
    escolhe os **dias da semana** e o **horário** em que o sensor deve ficar **ativo** (pode haver mais de uma faixa).
    O resumo aparece abaixo do nome (ex.: `Seg–Sex 08:00–18:00`). Fora desses dias e horários o sensor fica parado:
    não registra status, alarmes nem eventos e aparece como *Fora do horário*; um alarme ativo é encerrado ao sair do
    horário. Usa a hora do servidor; o horário final inclui o minuto indicado, e início maior que o fim
    (ex.: 22:00–06:00) atravessa a meia-noite.
  - **Comando por pulso** em saídas Q (ex.: abrir portão): informe o pulso em segundos ao lado de *Cmd.* (0,2–30 s).
    O botão vira **Acionar**: a saída liga e o servidor a desliga sozinho após o tempo (com novas
    tentativas se a escrita falhar, e também ao encerrar o DashMonitor). Sem pulso, o comando é
    Ligar/Desligar mantido.
  - Botão **Testar conexão**: lê o CLP na hora e mostra o estado de cada I/O na tabela e a porta em que ele
    respondeu. Se a porta for **recusada**, o DashMonitor procura o Modbus nas portas comuns (502, 510, 503) e,
    ao achar, avisa em qual o CLP responde, com o botão **Usar porta N**. Também explica falhas de rota e timeout.
  - Usuários com perfis **admin** (tudo, inclusive comandar saídas e reconhecer alarmes) e **Monitor**
    (acessa **somente as telas de monitoramento marcadas no cadastro — Painel e/ou Câmeras** —, sem menus: qualquer outra
    tela o devolve à sua tela inicial e a API recusa o resto). Com as duas marcadas, o login abre **`/mon`**, com os
    atalhos para elas (cada um abre em uma nova aba); com uma só, abre direto nela. Mudanças de perfil ou de telas valem
    a partir do próximo login (arrumar e acionar cards já conferem o cadastro atual a cada pedido).
  - **Comandos de rede liberados** (no cadastro do Monitor): marque quais comandos de rede ele pode acionar pelos cards
    do Painel de monitoramento (a tela **Painel** precisa estar liberada). O admin usa todos. O Monitor não comanda
    saídas Q nem vê botões de comando no balão ou no rodapé do mapa. O servidor confere a liberação no banco a cada
    acionamento, e o acionamento fica registrado em **Eventos** com o nome de quem fez.
  - **Câmeras IP** (aba Câmeras): ver a seção [Câmeras IP (RTSP)](#câmeras-ip-rtsp).
  - **Backup das configurações** (aba Backup): baixa um arquivo `.json` com locais, edifícios, CLPs, pontos,
    comandos de rede, câmeras (com usuário e senha) e imagens dos mapas (usuários, comandos liberados, arrumações de cards e eventos não entram). **Restaurar** substitui todo o cadastro
    pelo conteúdo do arquivo, sincronizando pelos IDs: o histórico de eventos dos CLPs que continuam existindo é
    mantido; os eventos de CLPs que não estão no arquivo são apagados junto com eles. Serve para voltar atrás ou
    migrar para outro computador. Arquivo inválido é rejeitado sem alterar nada. Por segurança, a restauração **retira a
    liberação** de um comando quando o arquivo muda o endereço ou o CLP dele, ou o IP, a porta ou o Unit ID do CLP
    (confira os comandos liberados depois de restaurar).
- **Geral** (`/geral`): indicadores (CLPs online, alarmes ativos, alarmes não reconhecidos, pontos monitorados),
  no segundo cabeçalho, e uma grade de cartões por edifício/CLP com LED de cada ponto e botões ligar/desligar.
- **Painel** (`/painel`): carregue uma **imagem de satélite ou planta** do local e posicione manualmente cada CLP
  e cada sensor (clique no item e depois no mapa; arraste para ajustar). Os marcadores são
  **animados** conforme o status:
  - verde com onda = ligado/ativo · cinza = desligado · **vermelho piscando com ondas = alarme** ·
    tracejado = sem comunicação;
  - motor/bomba ligados giram, sirene tocando vibra, iluminação acesa brilha.
  - O botão **Imagem** abre a imagem em uso para girar (ângulo livre), recortar ou **Alterar imagem**; os marcadores
    acompanham o giro e o recorte (ao trocar de imagem, ficam onde estavam).
  - Em **Editar posições**, o mapa começa do maior tamanho que cabe inteiro na tela (o zoom da edição é à parte).
  - Zoom, etiquetas e balão com detalhes e comandos ao clicar no marcador.
  - No **Painel de monitoramento** os detalhes (e comandos) do CLP/ponto clicado aparecem num **rodapé** de largura total, em vez do balão; clicar fora do rodapé (ou escolher outro item no mapa) o esvazia. Os botões de comando do rodapé são só do admin. O botão **Legenda** do topo liga/desliga os nomes sobre o mapa; desligada, o nome aparece ao passar o mouse no item.
- **Cards do Painel de monitoramento**: 5 posições à esquerda e 5 à direita do mapa. Cada usuário arruma **os próprios
  cards**, por local; quem nunca arrumou vê a **arrumação padrão** e, na primeira mudança, passa a ter a sua.
  - **Card** (formulário do CLP): marca, sem limite de quantidade, os pontos monitorados **disponíveis** para os cards.
    Grupos de gráficos estão sempre disponíveis.
  - **Arrumação padrão**: montada automaticamente (esquerda de cima para baixo, depois direita); o que não couber nas
    10 posições fica sem posição, mas disponível na lista. Comandos não entram nela e ela não muda por arraste (quando o
    admin organiza, cria a arrumação dele). Item novo não entra na tela de quem já tem arrumação própria.
  - **Organizar cards**: clique numa posição para abrir a lista, com as abas **Itens** (pontos e grupos) e **Comandos**
    (os liberados ao usuário; o admin vê todos), e coloque, troque ou remova o card. Arraste um card para movê-lo; em
    posição ocupada, os dois trocam de lugar (um card simples não pode ser
    arrastado para cima de um grupo; escolhido na lista, ele entra no lugar e o grupo sai da tela).
  - **Card de comando**: botão **Acionar** (com pulso) ou **Ligar/Desligar**, com confirmação; fica desabilitado com o
    CLP sem comunicação ou fora de coleta, e não aciona durante a organização.
  - Comando cuja liberação foi retirada (ou excluído) e ponto desmarcado em *Card* somem da tela do usuário.
- **Câmeras**: grade com o vídeo ao vivo das câmeras IP do local (admin); clique para ampliar.
  - **▦ Grupos** abre um menu lateral em árvore para organizar as câmeras por área: criar, editar e excluir grupos
    (uma câmera pode estar em vários; excluir o grupo não apaga câmeras). Clicar num grupo mostra só as câmeras dele;
    clicar de novo volta a mostrar todas. A seta expande o grupo e clicar numa câmera da lista abre ela em tela maior.
- **Telas de monitoramento** (menu **Monitoramento**): endereços `/mon/painel` e `/mon/cameras`. Nesse painel o alarme comum aparece em amarelo e o alarme crítico em vermelho. A faixa de alarmes e o banner de alarme crítico aparecem somente no Painel de monitoramento, por cima do rodapé (havendo alarme crítico, só o banner dele; sem avisos flutuantes no canto da tela); a Tela de câmeras não mostra avisos de alarme, mas toca o alerta sonoro, que o botão 🔔 do topo dela desliga.
- **Tela de câmeras** (botão **Monitoramento › Câmeras ↗** no topo): janela dedicada, sem menus, para deixar numa TV — grade das câmeras
  ativas do local que se ajusta à tela (1 câmera ocupa tudo; até 4 → 2×2; até 9 → 3×3; mais → 4 colunas); clicar numa
  câmera abre ela em tela maior (fecha clicando fora, no ✕ ou com Esc); troca de local e **⛶ Tela cheia**.
  - **▦ Grupos** abre o menu lateral para escolher o grupo exibido na grade (os grupos são criados na tela Câmeras;
    aqui o menu só escolhe). Cada grupo guarda o próprio layout, destaque e favoritas neste navegador.
  - Layout **Destaque (10)** (botão **Ver em destaque** no topo; **Ver em grade** volta): uma câmera grande e 9 menores — 4 na lateral direita e 5 embaixo.
    **☆** marca as favoritas que ocupam esses lugares (até 9); **⤢** coloca a câmera em destaque (ela troca de lugar com a
    que estava em destaque); **☆ Escolher câmeras** define quais e em que ordem (1–4 lateral, 5–9 embaixo). Sem favoritas,
    entram as câmeras na ordem do cadastro. Câmeras sem lugar ficam ocultas e sem vídeo.
  - Layout, favoritas e destaque ficam guardados **no navegador**, por local (cada TV tem o seu arranjo; limpar os dados
    do navegador volta ao padrão).
- **Eventos**: histórico gravado no PostgreSQL (mudanças, alarmes, normalização, comandos, CLP
  online/offline), filtros, **reconhecimento de alarmes** e exportação **CSV**.
- Faixa de alarme no rodapé do Painel de monitoramento e **alerta sonoro** (pode ser desligado).
- Interface responsiva (funciona no celular).

## Hardware de referência

| Item | Código | I/O |
|---|---|---|
| CLP LOGO! 12/24RCE (com display e Ethernet) | **6ED1052-1MD08-0BA2** | 8 entradas digitais (I1…I8; I1, I2, I7 e I8 também aceitam 0–10 V) · 4 saídas a relé (Q1…Q4) |
| Módulo de expansão LOGO! DM8 12/24R | **6ED1055-1MB00-0BA2** | 4 entradas digitais · 4 saídas a relé |

Com 1 módulo DM8 o dispositivo passa a ter I1…I12 e Q1…Q8 (o cadastro aceita até 4 módulos,
limitado a 24 entradas / 20 saídas). Basta escolher a quantidade no formulário do dispositivo.

### Exemplos de ligação

| Edifício | I/O | Uso | Categoria / alarme sugerido |
|---|---|---|---|
| Guarita | I1 | Sensor de presença do portão | Presença |
| Guarita | I2 | Fim de curso do portão | Porta — "Aberto/Fechado" |
| Guarita | Q1 | Sirene | Sirene — comando remoto |
| Caixa d'água | I3 | Boia de nível mínimo | Nível — alarme **quando desligado** |
| Caixa d'água | I5 | Boia de nível máximo | Nível |
| Caixa d'água | Q1 | Contator da bomba de recalque | Bomba — comando remoto |
| Auditório | I4 | Contato de falha do ar-condicionado | Alarme — alarme **quando ligado** |
| Auditório | Q1 | Exaustor | Motor |

## Configuração do LOGO! (Modbus TCP)

1. No **LOGO!Soft Comfort**: *Ferramentas → Conexões Ethernet* — defina o IP fixo do CLP
   (ex.: `192.168.10.11`) e marque **"Permitir acesso Modbus"** (Modbus server, porta 502).
2. Transfira o programa para o CLP. Cada edifício tem seu LOGO! com IP próprio.
3. Na dashboard, cadastre o dispositivo com esse IP e use **Testar conexão**.

Mapa Modbus utilizado (LOGO! 8, endereços 0-based do protocolo):

| Área | Função Modbus | Endereço LOGO! | Offset |
|---|---|---|---|
| I1…I24 | Read Discrete Inputs (02) | 1…24 | 0…23 |
| Q1…Q20 | Read Coils (01) / Write Single Coil (05) | 8193…8212 | 8192…8211 |
| V0.0…V850.7 (memória VM, ligada às NI) | Write Single Coil (05) | 1…6808 | byte × 8 + bit |
| M1…M64 | Write Single Coil (05) | 8257…8320 | 8256…8319 |
| AI1…AI8 (valor bruto, antes de ganho/offset) | Read Input Registers (04) | 1…8 | 0…7 |

Os offsets podem ser alterados por `LOGO_OFFSET_I`, `LOGO_OFFSET_Q`, `LOGO_OFFSET_V`, `LOGO_OFFSET_M` e `LOGO_OFFSET_AI`
se necessário. As entradas analógicas só são lidas quando o CLP tem algum ponto AI monitorado; a conversão
(bruto × ganho + offset) é feita pelo DashMonitor, não é preciso mudar o programa do LOGO!.

> Os comandos de saída escrevem diretamente na saída Q do LOGO!. Se o programa do CLP também
> controla essa saída, prefira tratar o comando no programa (ex.: via flag M ou VM) para evitar que a
> lógica do CLP sobrescreva o comando.

## Câmeras IP (RTSP)

Somente **visualização** (sem gravação, PTZ ou áudio). O navegador não toca RTSP: o servidor abre a câmera com o
**ffmpeg**, converte o vídeo em imagens JPEG (10 por segundo, até 480 linhas) e as envia por WebSocket. Assim funciona
com câmeras em H.264 ou H.265 e com atraso abaixo de 1 segundo.

- **Cadastro** (tela **Câmeras**, somente admin): **+ Nova câmera** no topo e ✎ / 🗑 no título de cada câmera. Informe local, nome, URL RTSP, usuário e senha. Use a URL do **substream** da
  câmera (a resolução menor), que pesa bem menos no computador — ex.: `rtsp://192.168.1.20:554/Streaming/Channels/102`.
  Não coloque usuário e senha na URL. O botão **Testar** mostra o vídeo ali mesmo (com os dados já salvos).
- **Tela Câmeras**: câmeras do local atual (o escolhido na tela Geral ou na Painel), em **Grade** (vídeo ao vivo) ou em **Lista**
  (sem preview; clicar no nome abre o vídeo; a coluna **Conexão** mostra On-line/Off-line conforme a porta RTSP responde,
  verificada a cada 15 s — não detecta senha ou caminho errado). Mostra as ativas; para o admin, as desativadas aparecem no final (sem vídeo).
- **Gatilhos no Painel de monitoramento**: no cadastro do CLP (Configurações › Dispositivos › Editar), o botão 📷 ao lado do nome de
  cada entrada/saída abre a lista de câmeras que aquele ponto aciona (câmeras do mesmo local; gravado ao salvar o CLP).
  Para cada câmera escolha **quando abre** (ponto ligado ou desligado), o **canto** do mapa, o **tamanho** (pequeno, médio, grande = 25%, 35% ou 50% da largura do mapa) e por quantos
  segundos ela **continua aberta** depois que o ponto sai desse estado (0–300). Enquanto o ponto estiver no estado escolhido
  (CLP online e dentro do horário do sensor) a câmera aparece por cima do mapa; várias podem abrir ao mesmo tempo e, no mesmo canto, ficam
  empilhadas. O ✕ fecha a janela até o próximo acionamento. Abrir a tela com o ponto já ligado também mostra a câmera.
- Cada câmera usa **um único ffmpeg**, compartilhado por todas as telas abertas, que só roda enquanto alguém assiste
  (é encerrado 15 s depois que a última tela fecha). Câmera fora do ar aparece como *Sem sinal* e o servidor tenta de novo
  com espera crescente (2 s até 30 s).
- **Senha da câmera**: fica guardada no banco (o servidor precisa dela para conectar) e entra no backup das configurações;
  nunca é enviada ao navegador nem aparece nos registros.
- **ffmpeg**: o pacote portátil já traz um (`DashMonitor/ffmpeg/`); no Docker ele é instalado na imagem. Em instalação
  manual, instale o ffmpeg no sistema ou indique o executável em `FFMPEG_PATH`. Sem ffmpeg, as câmeras mostram
  "ffmpeg não encontrado" e o resto do sistema funciona normalmente.

## Funcionamento 100% local (sem internet)

O DashMonitor foi feito para rodar **apenas na rede interna da instalação**, sem acesso à internet:

- A interface não usa CDN, fontes ou mapas online: HTML, CSS, JS e ícones são servidos pelo próprio
  servidor. Qualquer computador, tablet ou celular **na rede local** acessa `http://IP-DO-SERVIDOR:3000`.
- A imagem do mapa é um **arquivo enviado por você** (não há mapa online). Antes de ir para o local,
  salve uma captura da vista de satélite (ex.: Google Earth / Google Maps) ou exporte a planta do
  terreno como PNG/JPG; depois é só carregar na tela **Painel**.
- Banco de dados, coleta Modbus e histórico ficam todos no computador do local.
- Internet só é necessária **uma vez**, em outra máquina, para gerar o pacote de instalação.

## Instalação no local: pacote portátil (recomendado)

Uma única pasta com **tudo incluído** — Node.js, **PostgreSQL embutido**, ffmpeg (câmeras IP) e a aplicação.
No computador do local **não é preciso instalar nada** (nem Docker, nem Node.js, nem PostgreSQL).
O banco de dados é criado sozinho na primeira execução, na pasta `dados/`.

| Pacote | Para | Arquivo |
|---|---|---|
| Windows | Windows 10/11 64 bits | `DashMonitor-windows.zip` (~120 MB) |
| Raspberry Pi | Raspberry Pi 3, 4 ou 5 com **Raspberry Pi OS 64 bits** | `DashMonitor-raspberry-pi.tar.gz` (~110 MB) |

### 1. Gerar os pacotes (numa máquina com internet)

Requer Node.js 20+ (com npm), `curl` e `tar` — no Windows 10/11 o `curl` e o `tar` já vêm instalados
(no Linux, gerar o pacote do Windows também precisa do `unzip`). O ffmpeg é o build estático **LGPL** do
[BtbN/FFmpeg-Builds](https://github.com/BtbN/FFmpeg-Builds); a licença vai junto em `ffmpeg/LICENSE.txt`.

```bash
node tools/empacotar-portatil.js              # gera os dois pacotes em dist/
node tools/empacotar-portatil.js windows      # só Windows
node tools/empacotar-portatil.js raspberry    # só Raspberry Pi
```

Leve o arquivo para o local (pendrive). Cada pacote tem um `LEIA-ME.txt` com o passo a passo.

### 2a. Windows

1. Extraia o `.zip` em `C:\` → fica `C:\DashMonitor`.
2. Dois cliques em **`Iniciar DashMonitor.bat`** e abra `http://localhost:3000`
   (no primeiro acesso, informe o nome do local e crie o usuário e a senha).
3. Para iniciar junto com o computador (mesmo sem ninguém logado): **`Instalar inicio automatico.bat`**
   (pede permissão de administrador; cria a tarefa no Agendador e libera a porta no Firewall).
   Desfazer: `Remover inicio automatico.bat`. Registro: `dados\dashmonitor.log`.
4. Backup: **`Fazer backup.bat`** (copia a pasta `dados` para `backups\`).

### 2b. Raspberry Pi

```bash
tar -xzf DashMonitor-raspberry-pi.tar.gz -C ~     # como usuário comum (ex.: pi), não root
cd ~/DashMonitor
./iniciar.sh                     # teste (Ctrl+C para parar) -> http://IP-DO-RASPBERRY:3000
sudo ./instalar-servico.sh       # inicia junto com o Raspberry (systemd)
sudo ./fazer-backup.sh           # backup em backups/dados-AAAA-MM-DD_HHMM.tar.gz
```

Registro: `journalctl -u dashmonitor -f`. Para gravação contínua, prefira SSD USB ao cartão SD.

### Estrutura da pasta

```
DashMonitor/
  Iniciar DashMonitor.bat / iniciar.sh    inicia na janela atual
  Instalar inicio automatico.bat / instalar-servico.sh
  Fazer backup.bat / fazer-backup.sh
  config.env       configurações (porta, senha inicial, banco)
  dados/           BANCO DE DADOS, imagens dos mapas e registros  <- guardar / fazer backup
  app/ node/ pgsql/ ffmpeg/ sistema/      programa (substituídos ao atualizar)
```

**Atualizar** para uma nova versão: pare o DashMonitor e substitua as pastas `app`, `node`, `pgsql`, `ffmpeg` e
`sistema`. Mantenha `dados/` e `config.env`.

**Acessar o banco** com pgAdmin/Grafana: porta `5433`, usuário `dash`, senha `DB_SENHA` do `config.env`,
banco `dashmonitor`. Para acesso de outros computadores, `DB_ACESSO_REDE=true`.

O pacote também se recupera de desligamentos inesperados (queda de energia): na próxima
inicialização o banco é reaberto automaticamente.

### Cuidados em rede isolada

- **Relógio do computador**: sem internet não há sincronização automática de hora, e os horários dos
  eventos vêm desse relógio. Confira a data/hora após a instalação e, se houver, aponte o NTP para
  um servidor de horário da rede local (roteador/firewall). No Raspberry Pi (que não tem bateria de
  relógio, exceto o Pi 5 com bateria opcional) isso é especialmente importante.
- **IPs fixos**: defina IP fixo para o computador do DashMonitor e para cada LOGO!, todos na mesma
  faixa (ex.: `192.168.10.10` e LOGO! `192.168.10.11…`).
- **Energia**: desative suspensão/hibernação do computador; um nobreak pequeno é recomendado.

## Outras formas de instalação / desenvolvimento

### Com Docker

```bash
cp .env.example .env          # ajuste SESSION_SECRET
docker compose up -d --build  # sobe PostgreSQL + dashboard em http://localhost:3000
```

Em servidor sem internet com Docker: `tools/empacotar-offline.sh` (numa máquina com internet) gera
`imagens-docker.tar`; no servidor, `docker load -i imagens-docker.tar` e `docker compose up -d`.

Para testar sem CLPs reais: `docker compose --profile demo up -d` sobe também um simulador de 3 LOGO!
nas portas 5020–5022. No cadastro use o IP do container do simulador
(`docker compose exec simulador hostname -i`).

### Android / TV Box (Termux)

No Termux, sem login no GitHub:

```bash
pkg update -y && pkg install -y curl
curl -fsSLO https://raw.githubusercontent.com/josiasjobs/DashMonitor/main/instalar-android.sh && bash instalar-android.sh
```

Detalhes, comandos de gerenciamento e backup em [docs/INSTALACAO-ANDROID.md](docs/INSTALACAO-ANDROID.md).

### Manual (desenvolvimento)

Requisitos: Node.js 20+ e PostgreSQL 13+ instalados (e o ffmpeg, para as câmeras IP).

```bash
createdb dashmonitor
cp .env.example .env          # ajuste DATABASE_URL
npm install
npm start                     # http://localhost:3000
```

Testes automatizados (Node 22.12+): `npm test` (executor `node:test` embutido, sem dependências).

O esquema do banco (`db/schema.sql`) é aplicado automaticamente ao iniciar. Com o banco vazio, o **primeiro acesso**
pede o nome do local e cria o usuário administrador (nome de usuário e senha). Faça isso logo após instalar: até lá,
qualquer pessoa na rede que abrir o endereço pode criar essa conta.

### Demonstração com simulador

```bash
npm run simulador   # 3 LOGO! simulados em 127.0.0.1:5020, 5021, 5022
npm run seed        # cria um local de exemplo (Guarita, Auditório, Caixa d'água), com 2 entradas analógicas
npm start
```

Depois, na tela **Painel**, carregue uma imagem do terreno e posicione os itens.

## Banco de dados

| Tabela | Conteúdo |
|---|---|
| `locais` | local, caminho da imagem do mapa e se o monitoramento está ativo |
| `edificios` | edifícios de cada local |
| `dispositivos` | CLPs: IP, porta, unit id, intervalo, expansões, online/último contato/erro, posição no mapa |
| `pontos` | I/O de cada CLP (`I`, `Q` e `AI`): monitorar, categoria, inversão, regra de alarme, **valor atual**, em_alarme, posição no mapa; nos AI também ganho, offset, unidade, casas, limites, histerese e `valor_num` |
| `amostras` | histórico dos pontos analógicos (ponto, instante, valor), usado pelo gráfico |
| `pontos.escala_min`/`escala_max` | faixa real da grandeza (opcional, AI): com ela em todos os pontos de um grupo, o card duplo mostra o nível atual em tubos verticais (preenchimento entre mín. e máx., traço do alarme baixo; verde = dentro da escala, azul = fora da escala sem alarme, vermelho = limite de alarme atingido ou ultrapassado; abaixo do nome, a posição na escala em %: 0% = mín., 100% = máx., e fora da escala valores como -10% ou 115%) em vez do histórico |
| `grupos_grafico` | grupos de gráficos de um CLP (nome, tipo, posição do card duplo na arrumação padrão); os pontos apontam para o grupo por `pontos.grupo_id`/`grupo_ordem` |
| `comandos` | comandos de rede de cada CLP (nome, NI, endereço VM/M, pulso) |
| `pontos.card`/`card_posicao` | disponível para os cards do Painel de monitoramento / posição na arrumação padrão (nula se não couber) |
| `cameras` | câmeras IP de cada local (URL RTSP, usuário, senha, ativa, ordem) |
| `grupos_camera` / `grupos_camera_itens` | grupos de câmeras de cada local e as câmeras de cada um |
| `camera_gatilhos` | ponto que abre a câmera no Painel de monitoramento, com canto, tamanho e tempo para manter aberta |
| `eventos` | histórico de mudanças, alarmes, comandos e comunicação, com reconhecimento |
| `usuarios` | usuários, perfis e telas liberadas |
| `usuario_comandos` | comandos de rede liberados a cada Monitor |
| `usuario_layouts` | arrumação de cards de cada usuário, por local |

A view **`vw_status_pontos`** traz o status atual de todos os pontos monitorados — útil para
relatórios ou integrações (Grafana, Power BI etc.):

```sql
SELECT local, edificio, dispositivo, endereco, nome, status_texto, em_alarme, atualizado_em
FROM vw_status_pontos ORDER BY local, edificio, dispositivo, endereco;
```

## Estrutura do projeto

```
db/schema.sql            esquema PostgreSQL (idempotente)
src/server.js            servidor HTTP + WebSocket
src/routes/api.js        API REST
src/auth.js              login, sessões e perfis
src/backup.js            exportação/restauração do cadastro (backup das configurações)
src/horario.js           regra da programação de horário dos sensores (dentro/fora das faixas)
src/analogico.js         regras dos pontos analógicos: escala, alarme com histerese, mensagens, validação
src/cards.js             regras puras de posição dos cards do Painel de monitoramento (10 células, grupos de 2); grupos.js: validação dos grupos de gráficos
src/layout.js            regras puras da arrumação dos cards por usuário
src/tela-usuario.js      cards, itens disponíveis e comandos liberados de um usuário; autoriza o acionamento (lê o banco)
src/telas.js             telas liberadas ao Monitor e quem pode acionar comando
src/modbus/logo.js       mapa de endereços do LOGO! e leitura de I/O
src/modbus/poller.js     coleta cíclica, detecção de mudanças/alarmes, comandos
src/cameras/             câmeras IP: serviço do ffmpeg sob demanda, utilitários e validação
public/js/cameras.js     tela Câmeras; camera-video.js (vídeo por WebSocket) e gatilhos.js (regra do Painel de monitoramento)
test/                    testes automatizados (npm test); apoio em tools/teste/
public/                  interface (HTML/CSS/JS sem etapa de build)
public/js/icones.js       biblioteca de ícones SVG das categorias (offline)
public/js/grafico.js      gráfico SVG do histórico dos analógicos (modal e mini-gráfico dos grupos); status-ponto.js: status/texto de um ponto
public/js/cards-layout.js layout puro das colunas de cards do Painel de monitoramento
public/js/card-escolha.js lista de escolha (Itens/Comandos) de uma posição de card
tools/simulador-logo.js  simulador de LOGO! (Modbus TCP)
src/pg-embutido.js       PostgreSQL embutido do pacote portátil
tools/empacotar-portatil.js  gera os pacotes portáteis (Windows / Raspberry Pi)
tools/portatil/          scripts que vão dentro dos pacotes portáteis
tools/empacotar-offline.sh   pacote offline para instalação com Docker
tools/seed-demo.js       dados de demonstração
```

## API (resumo)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/login` · `/api/logout` | sessão |
| GET | `/api/estado` | locais, edifícios, dispositivos e pontos com status atual; do usuário: `meus_comandos` (ids liberados), `tela_cards` e `tela_itens` (por local) |
| GET/POST/PUT/DELETE | `/api/usuarios` | usuários; `comandos: [ids]` libera comandos de rede ao Monitor (no PUT, sem o campo, a liberação não muda) (admin) |
| POST/PUT/DELETE | `/api/grupos-grafico` | grupos de gráficos — `{ dispositivo_id, nome, tipo, ponto_ids }` (admin) |
| GET | `/api/cameras/situacao?local_id=` | quais câmeras ativas do local respondem na porta RTSP (admin) |
| PUT | `/api/layout/:localId` | altera a arrumação de cards do próprio usuário — `{ acao: "mover"\|"colocar"\|"remover", chave, posicao }`; `chave` = `p<id>` (ponto), `g<id>` (grupo) ou `c<id>` (comando); posições 0–4 (esquerda) e 5–9 (direita); grupo ocupa a posição e a seguinte (admin ou Monitor com a tela Painel) |
| POST/PUT/DELETE | `/api/locais`, `/api/edificios`, `/api/dispositivos` | cadastro (admin); em `/api/dispositivos`, `pontos[].gatilhos` = câmeras que o ponto abre no Painel de monitoramento |
| PUT | `/api/locais/:id/ativo` | ativa/desativa o monitoramento do local — corpo `{ "ativo": true\|false }` (admin) |
| POST | `/api/locais/:id/imagem` | upload da imagem do mapa; campo opcional `posicoes` (JSON) reposiciona os marcadores junto (admin) |
| GET | `/api/backup` | baixa o backup do cadastro em JSON (admin) |
| POST | `/api/backup/restaurar` | restaura o cadastro a partir de um backup — campo `arquivo` multipart (admin) |
| POST/PUT/DELETE | `/api/categorias` | cria/edita/exclui categorias de sensores — nome, ícone, comportamento, textos sugeridos (admin) |
| GET/POST/PUT/DELETE | `/api/cameras` | câmeras IP — a senha nunca é devolvida; vazia no PUT mantém a atual (admin) |
| POST/PUT/DELETE | `/api/grupos-camera` | grupos de câmeras: `{ local_id, nome, cameras: [ids] }` (admin) |
| POST | `/api/testar-conexao` | lê um CLP sem salvar (admin) |
| PUT | `/api/mapa/posicao` | posição de CLP/ponto no mapa (admin) |
| POST | `/api/comandos/:id/acionar` | aciona um comando de rede (NI/VM/M): pulso, ou `{ "valor": true\|false }` (admin; Monitor com a tela Painel, só comandos liberados) |
| POST | `/api/pontos/:id/comando` | liga/desliga saída Q, ou aciona o pulso se configurado (admin) |
| GET | `/api/pontos/:id/historico?periodo=1h\|6h\|24h\|7d\|30d` | histórico de um ponto AI, em médias por faixa de tempo (até ~600 pontos) (admin; o Monitor só para pontos de um grupo) |
| GET | `/api/eventos` | histórico com filtros |
| POST | `/api/eventos/:id/reconhecer` · `/api/eventos/reconhecer-todos` | reconhecimento (admin) |

Mensagens em tempo real em `ws://<host>/ws`: `pontos`, `dispositivo`, `eventos`, `config`, `posicao`, `layout` (arrumação ou comandos liberados de um usuário mudaram).
Vídeo das câmeras em `ws://<host>/ws/camera/<id>` (qualquer usuário logado): cada mensagem binária é um quadro JPEG;
as de texto são JSON de estado (`{"tipo":"conectando"}`, `{"tipo":"erro","mensagem":"..."}`); código de fechamento
4404 = câmera inexistente ou desativada.

## Próximos passos sugeridos

- Avisos locais extras em alarmes (ex.: acionar uma sirene/luz no LOGO! da guarita), já que não há internet para e-mail/WhatsApp.
- Retenção/limpeza automática do histórico de eventos.

## Autor e licença

Desenvolvido por **Josias da Rosa** — **DJR STORE** · [djrstore.com.br](https://djrstore.com.br)

Distribuído sob a licença MIT: veja [LICENSE](LICENSE) (original) ou a [tradução em português](LICENSE.pt-BR.md).
