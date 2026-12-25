# Pontos analógicos (AI) e gráfico de histórico — Design

## Intenção

O DashMonitor será usado em vários locais, cada um com um programa de LOGO! e sensores diferentes.
Hoje o app só lê bits (I e Q). Sensores como a PT100 do boiler (0–10 V, −20..100 °C) ou os
transmissores de nível das caixas d'água (vários por CLP, cada um com ganho/offset próprio, em metros)
ficam invisíveis: o app mostra se a resistência está ligada, mas não a temperatura nem o nível.

Objetivo: o app passa a ler **entradas analógicas (AI1–AI8) do LOGO!**, converte para a grandeza real
(°C, m, %...), mostra o valor atual no painel, no mapa e nos cards, avisa quando passa de limites e
**desenha um gráfico de evolução**. Tudo configurável por ponto, sem mexer no código quando o local muda.

Por que gráfico: facilita a visualização de nível e temperatura ao longo do tempo (pedido do usuário).

## Objetivos

- Novo tipo de ponto `AI` (entrada analógica), ao lado de `I` e `Q`, cadastrado no mesmo fluxo de pontos.
- Escala igual à do bloco "Analog Amplifier / Limiar analógico" do LOGO!Soft Comfort:
  `valor = bruto × ganho + offset`. O instalador copia Gain/Offset do programa.
- Unidade livre (texto) e casas decimais por ponto.
- Alarme por limite alto e/ou baixo, com histerese, reaproveitando `em_alarme`, `critico`, eventos
  `alarme`/`normalizado` e a tela de eventos.
- Valor atual em painel, mapa, cards da Tela do mapa e na API/WebSocket.
- Histórico gravado no PostgreSQL e gráfico de linha por ponto (1 h, 6 h, 24 h, 7 d, 30 d), com linhas dos
  limites de alarme e valor ao passar o mouse.
- Vários analógicos por CLP, cada um com escala própria (ex.: Itatiba: AI1, AI3, AI4 com escalas diferentes).
- Simulador e seed de demonstração com analógicos, para testar sem CLP real.

## Fora do escopo (v1)

- Registradores VW (valores calculados no programa), flags M como pontos, saídas analógicas (AQ).
- Outras marcas/modelos de CLP e mapa Modbus livre (decisão: só LOGO! Siemens).
- Vários pontos no mesmo gráfico, exportação CSV, zoom por arrastar.
- Textos de mensagem do display do LOGO! (não existem em Modbus; o programa precisa ligar um bit/saída).
- Calibração automática: o formulário mostra o valor bruto para conferência, mas ganho/offset são digitados.

## Anti-objetivos

- Nada de dependência de internet (sem CDN, sem biblioteca de gráfico externa): o gráfico é SVG feito à mão.
- Não abrir segunda conexão Modbus num CLP; a leitura analógica entra no mesmo ciclo do coletor (`exclusivo()`).
- Não gerar um evento a cada variação do valor: eventos só nas transições de alarme.
- Não quebrar bancos existentes: a mudança de esquema é idempotente.

## Restrições

- Backend CommonJS, sem TypeScript e sem build; frontend em ES modules puros; interface em português.
- `db/schema.sql` roda inteiro em toda inicialização (idempotente).
- Perfis: visualizador só usa `GET /me`, `GET /estado` e vídeo de câmera; histórico exige operador ou admin
  (decisão minha, coerente com a regra atual).
- O LOGO! atende um único cliente Modbus por vez.
- Modbus do LOGO! 8: AI1..AI8 = Input Register, offsets 0..7 (confirmar no CLP real; configurável por
  `LOGO_OFFSET_AI`, como já é feito para I/Q).

## Abordagens consideradas

- **A. Ampliar o ponto com a área `AI`** — escolhida. Reaproveita mapa, cards, horário, alarmes, eventos e
  gatilhos. Custo: mexer em banco, coletor e formulário de ponto.
- B. Endereço Modbus livre por ponto. Mais flexível, mas serve a outras marcas (descartado) e um offset
  digitado errado lê o registrador errado sem aviso.
- C. Tabela separada de medidas. Não toca nos pontos digitais, mas duplica mapa, card, horário, alarme e eventos.

## Desenho

### Banco (`db/schema.sql`, idempotente)

- `pontos.tipo_io`: o CHECK passa a aceitar `'AI'` (recriar a constraint dentro de `DO $$ ... $$`).
  `numero` de AI vai de 1 a 8 (validado na API; o CHECK 1..24 já cobre).
- Colunas novas em `pontos` (`ADD COLUMN IF NOT EXISTS`): `ganho` NUMERIC NOT NULL DEFAULT 1,
  `offset_valor` NUMERIC NOT NULL DEFAULT 0, `unidade` TEXT, `casas` SMALLINT NOT NULL DEFAULT 1
  (0–4), `alarme_alto` NUMERIC, `alarme_baixo` NUMERIC, `histerese` NUMERIC NOT NULL DEFAULT 0,
  `valor_num` DOUBLE PRECISION (valor convertido atual), `valor_bruto` INTEGER (para conferência).
- Para ponto AI: `valor` (boolean), `inverter`, `alarme_quando`, `texto_ligado/desligado`, `permite_comando`
  e `pulso_ms` não se aplicam (API ignora/zera).
- Tabela `amostras (ponto_id INTEGER REFERENCES pontos ON DELETE CASCADE, criado_em TIMESTAMPTZ, valor DOUBLE PRECISION)`
  com índice `(ponto_id, criado_em DESC)`.
- `vw_status_pontos`: acrescentar `valor_num` e `unidade`; `status_texto` de AI = valor formatado com unidade.
- `eventos.valor` (boolean) fica nulo nos eventos de ponto analógico; a mensagem leva o valor
  ("Temperatura do boiler: 47,2 °C — ALARME (acima de 45)").

### Coletor (`src/modbus/logo.js`, `src/modbus/poller.js`)

- `LOGO.lerAnalogicas(client, qtd)`: `readInputRegisters(OFFSET_AI, qtd)`; converte cada registrador para
  inteiro com sinal (int16). `qtd` = maior número de AI entre os pontos monitorados do CLP; se não há ponto AI
  monitorado, não lê.
- Novo módulo puro `src/analogico.js` (testável): `converter(bruto, ganho, offset)`, `arredondar(valor, casas)`,
  `avaliarAlarme({valor, alto, baixo, histerese, emAlarme})`.
- Histerese: alarme **alto** entra com `valor >= alto` e sai com `valor <= alto − histerese`; alarme **baixo**
  entra com `valor <= baixo` e sai com `valor >= baixo + histerese`. Com os dois limites, vale qualquer um.
- No ciclo: atualiza `valor_bruto`, `valor_num`, `em_alarme`; gera evento só em `alarme`/`normalizado`.
  Primeira leitura após o cadastro não gera evento de mudança (mesmo critério do digital).
- Fora do horário (`horario_ativo`): `valor_num` e `valor_bruto` viram NULL, igual ao digital.
- Mensagem WebSocket `pontos` passa a incluir `valor_num` e `valor_bruto`.
- Amostragem: a cada `AMOSTRA_INTERVALO_S` (padrão 60 s) por ponto AI monitorado, dentro do horário e com o
  CLP online, grava uma linha em `amostras`. Limpeza diária das linhas mais velhas que `AMOSTRA_RETENCAO_DIAS`
  (padrão 90). Ambas em `src/config.js`.

### API (`src/routes/api.js`)

- Validação de ponto AI com `exigir(...)`: número 1–8; ganho numérico diferente de zero; casas 0–4; unidade até
  ~10 caracteres; `alarme_baixo < alarme_alto` quando os dois existem; histerese ≥ 0.
- `GET /api/pontos/:id/historico?periodo=1h|6h|24h|7d|30d` (operador/admin): devolve `{ pontos: [[t, v], ...], min, max }`.
  Reduz no servidor para no máximo ~600 pontos (média por faixa de tempo com `date_bin`) para não pesar a tela.
- `/api/estado` já expõe os pontos; as colunas novas entram em `COLUNAS_PONTO` (ou equivalente).
- Depois de salvar ponto: `await modbus.recarregar()` e `notificar('config', {})`, como hoje.

### Frontend

- Formulário de ponto (`config.js`): seletor "Tipo" ganha "Entrada analógica (AI)". Para AI aparecem: ganho,
  offset, unidade, casas, limite baixo, limite alto, histerese, e um leitor ao vivo "bruto → convertido"
  para conferir a escala. Campos digitais (inverter, textos, comando) ficam ocultos.
- Exibição: valor com unidade ("47,2 °C") em painel, marcador do mapa, cards da Tela do mapa. Em alarme usa a
  mesma cor/moldura/piscada do digital (`critico` incluso).
- Gráfico: novo `public/js/grafico.js` com funções puras (escala dos eixos, escolha de rótulos de tempo) e um
  desenho em SVG; abre num modal ao clicar num ponto AI (painel e Tela do mapa). Seletor de período, linhas
  tracejadas dos limites alto/baixo, tooltip com data/hora e valor, mensagem "sem dados" quando vazio.
  Visualizador não vê o gráfico (só o valor atual).
- Categorias: continuam servindo para ícone/nome. Reaproveita `temperatura` e `nivel` para pontos AI; os textos
  ligado/desligado da categoria são ignorados em ponto AI.

### Simulador, seed, testes e docs

- `tools/simulador-logo.js`: input registers AI1–AI8 com valor brutos variando devagar (senoide + ruído).
- `tools/seed-demo.js`: pontos AI de exemplo (boiler 0,12/−20 °C; nível 0,2/−56 m).
- Testes `node:test`: `analogico.js` (conversão, int16, histerese nos dois sentidos), redução do histórico,
  escala/rótulos do gráfico; teste do coletor contra o simulador com ponto AI.
- Atualizar `README.md` (rotas, variáveis `AMOSTRA_*`, `LOGO_OFFSET_AI`) e o `AGENTS.md` (estrutura e convenções).

## Decisões minhas (para você conferir)

1. Amostra a cada 60 s e retenção de 90 dias (cerca de 130 mil linhas por ponto em 90 dias); ambos configuráveis por variável de ambiente.
2. Histórico só para operador/admin; visualizador vê o valor atual.
3. Gráfico de um ponto por vez, sem biblioteca, em SVG.
4. Alarme analógico é do app (independente do On/Off do programa do LOGO!).
5. `LOGO_OFFSET_AI` padrão 0 (AI1 = offset 0); a confirmar no primeiro CLP real.

## O que fica para quem for construir

Layout exato do modal do gráfico, cores e ícones, ordem dos campos no formulário, nomes finais das colunas
e das variáveis, e detalhes do `date_bin` (ou agrupamento equivalente) na redução do histórico.
