# DashMonitor — Monitoramento dos Salões de Assembleia

Dashboard web para monitorar, em tempo real, os edifícios de um Salão de Assembleias
(guarita, auditório, escritórios, galpão, caixa d'água etc.) por meio de CLPs **Siemens LOGO!**
ligados em rede via **Modbus TCP**. O status de cada entrada/saída é gravado no **PostgreSQL**.

```
 ┌─────────────┐   Modbus TCP (502)   ┌───────────────────────────┐     WebSocket / HTTP     ┌───────────┐
 │ LOGO! Guarita├──────────┐          │  DashMonitor (Node.js)     │◄────────────────────────►│ Navegador │
 ├─────────────┤          ├─────────►│  • coleta Modbus (poller)  │                          │ Painel    │
 │ LOGO! Audit. ├──────────┤          │  • API REST + login        │                          │ Mapa      │
 ├─────────────┤          │          │  • tempo real (WebSocket)  │                          │ Eventos   │
 │ LOGO! Caixa  ├──────────┘          └─────────────┬─────────────┘                          │ Config.   │
 └─────────────┘                                    │ SQL                                    └───────────┘
                                              ┌─────▼──────┐
                                              │ PostgreSQL │  configuração, status atual e histórico
                                              └────────────┘
```

## Funcionalidades

- **Cadastro (Configurações)**
  - Salões → Edifícios/locais → Dispositivos (CLP LOGO!).
  - Novo dispositivo: **nome**, **local (edifício)**, **IP de conexão**, porta Modbus, Unit ID,
    intervalo de leitura, modelo e quantidade de **módulos de expansão DM8**.
  - Tabela de **entradas I1…I8** e **saídas Q1…Q4** (mais I9…/Q5… com expansão), onde se define
    **quais serão monitoradas**, nome/função, categoria (presença, sirene, motor, nível, porta, bomba,
    iluminação, alarme, temperatura), inversão de lógica (contato NF), condição de alarme, textos
    de status ("Aberto/Fechado", "Cheia/Nível baixo"…) e se a saída aceita **comando remoto**.
  - Botão **Testar conexão**: lê o CLP na hora e mostra o estado de cada I/O na tabela.
  - Usuários com perfis **admin**, **operador** (comanda saídas, reconhece alarmes) e **visualizador**.
- **Painel**: indicadores (CLPs online, alarmes ativos, alarmes não reconhecidos, pontos monitorados),
  cartões por edifício/CLP com LED de cada ponto, botões ligar/desligar e últimos eventos.
- **Mapa**: carregue uma **imagem de satélite ou planta** do salão e posicione manualmente cada CLP
  e cada sensor (clique no item e depois no mapa; arraste para ajustar). Os marcadores são
  **animados** conforme o status:
  - verde com onda = ligado/ativo · cinza = desligado · **vermelho piscando com ondas = alarme** ·
    tracejado = sem comunicação;
  - motor/bomba ligados giram, sirene tocando vibra, iluminação acesa brilha.
  - Zoom, etiquetas e balão com detalhes e comandos ao clicar no marcador.
- **Eventos**: histórico gravado no PostgreSQL (mudanças, alarmes, normalização, comandos, CLP
  online/offline), filtros, **reconhecimento de alarmes** e exportação **CSV**.
- Faixa de alarme no topo, notificações e **alerta sonoro** (pode ser desligado).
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

Os offsets podem ser alterados por `LOGO_OFFSET_I` e `LOGO_OFFSET_Q` se necessário.

> Os comandos de saída escrevem diretamente na saída Q do LOGO!. Se o programa do CLP também
> controla essa saída, prefira tratar o comando no programa (ex.: via flag M ou VM) para evitar que a
> lógica do CLP sobrescreva o comando.

## Instalação

### Com Docker (recomendado)

```bash
cp .env.example .env          # ajuste SESSION_SECRET e ADMIN_PASSWORD
docker compose up -d --build  # sobe PostgreSQL + dashboard em http://localhost:3000
```

Para testar sem CLPs reais: `docker compose --profile demo up -d` sobe também um simulador de 3 LOGO!
nas portas 5020–5022. No cadastro use o IP do container do simulador
(`docker compose exec simulador hostname -i`).

### Manual

Requisitos: Node.js 20+ e PostgreSQL 13+.

```bash
createdb dashmonitor
cp .env.example .env          # ajuste DATABASE_URL
npm install
npm start                     # http://localhost:3000
```

O esquema do banco (`db/schema.sql`) é aplicado automaticamente ao iniciar. No primeiro acesso é
criado o usuário `ADMIN_LOGIN` / `ADMIN_PASSWORD` (padrão `admin` / `admin123`) — **troque a senha**.

### Demonstração com simulador

```bash
npm run simulador   # 3 LOGO! simulados em 127.0.0.1:5020, 5021, 5022
npm run seed        # cria um salão de exemplo (Guarita, Auditório, Caixa d'água)
npm start
```

Depois, na tela **Mapa**, carregue uma imagem do terreno e posicione os itens.

## Banco de dados

| Tabela | Conteúdo |
|---|---|
| `saloes` | salão e caminho da imagem do mapa |
| `edificios` | edifícios/locais de cada salão |
| `dispositivos` | CLPs: IP, porta, unit id, intervalo, expansões, online/último contato/erro, posição no mapa |
| `pontos` | I/O de cada CLP: monitorar, categoria, inversão, regra de alarme, **valor atual**, em_alarme, posição no mapa |
| `eventos` | histórico de mudanças, alarmes, comandos e comunicação, com reconhecimento |
| `usuarios` | usuários e perfis |

A view **`vw_status_pontos`** traz o status atual de todos os pontos monitorados — útil para
relatórios ou integrações (Grafana, Power BI etc.):

```sql
SELECT salao, edificio, dispositivo, endereco, nome, status_texto, em_alarme, atualizado_em
FROM vw_status_pontos ORDER BY salao, edificio, dispositivo, endereco;
```

## Estrutura do projeto

```
db/schema.sql            esquema PostgreSQL (idempotente)
src/server.js            servidor HTTP + WebSocket
src/routes/api.js        API REST
src/auth.js              login, sessões e perfis
src/modbus/logo.js       mapa de endereços do LOGO! e leitura de I/O
src/modbus/poller.js     coleta cíclica, detecção de mudanças/alarmes, comandos
public/                  interface (HTML/CSS/JS sem etapa de build)
tools/simulador-logo.js  simulador de LOGO! (Modbus TCP)
tools/seed-demo.js       dados de demonstração
```

## API (resumo)

| Método | Rota | Descrição |
|---|---|---|
| POST | `/api/login` · `/api/logout` | sessão |
| GET | `/api/estado` | salões, edifícios, dispositivos e pontos com status atual |
| POST/PUT/DELETE | `/api/saloes`, `/api/edificios`, `/api/dispositivos` | cadastro (admin) |
| POST | `/api/saloes/:id/imagem` | upload da imagem do mapa (admin) |
| POST | `/api/testar-conexao` | lê um CLP sem salvar (admin) |
| PUT | `/api/mapa/posicao` | posição de CLP/ponto no mapa (admin) |
| POST | `/api/pontos/:id/comando` | liga/desliga saída Q (operador) |
| GET | `/api/eventos` | histórico com filtros |
| POST | `/api/eventos/:id/reconhecer` · `/api/eventos/reconhecer-todos` | reconhecimento (operador) |

Mensagens em tempo real em `ws://<host>/ws`: `pontos`, `dispositivo`, `eventos`, `config`, `posicao`.

## Próximos passos sugeridos

- Leitura das entradas analógicas (AI) do 12/24RCE — ex.: sensor de nível 0–10 V na caixa d'água.
- Notificações por e-mail / Telegram / WhatsApp em alarmes.
- Retenção/limpeza automática do histórico de eventos.
- HTTPS (proxy reverso, ex.: Nginx/Caddy) quando acessado fora da rede local.
