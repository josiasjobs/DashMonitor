# Grupos de gráficos nos cards da Tela do mapa — design

## Intenção e porquê

A Tela do mapa roda em TV/notebook e hoje só mostra o valor atual de cada ponto analógico (AI); o histórico só
aparece num modal, ao clicar. Na caixa d'água de Itatiba (3 células C1–C3, cada uma com um sensor de nível em
AI1/AI3/AI4) o operador precisa **ver a tendência de cada célula de relance**, sem clicar. A solução precisa servir
a qualquer salão (outros conjuntos de medições, não só caixa d'água).

## Objetivos

- Um **card duplo** (ocupa 2 posições da coluna lateral) com **até 3 mini-gráficos empilhados**, um por ponto AI.
- Cada mini-gráfico: nome, valor atual (ao vivo), linha do histórico, linhas tracejadas dos limites de alarme.
- Cadastro universal de **"Grupo de gráficos"** (nome + tipo + pontos AI), com tipo "Caixa d'água" entre os tipos.
- Cards laterais passam de **4 para 5 por lado** (10 no total).
- O grupo participa da reorganização por arrastar/clicar como os outros cards.

## Não objetivos

- Não muda o Painel nem o Mapa; não há seletor de período no card (fixo em 6 h; o modal continua com todos).
- Só pontos AI entram em grupo (nada de I/Q). Máximo de 3 pontos por grupo (4 ficariam ilegíveis em 1080p).
- Sem novos tipos de gráfico (barra, tanque animado) nem alarmes novos.

## Anti-objetivos

- Qualquer dependência de rede/CDN/biblioteca de gráficos (sistema offline). Gráfico segue SVG feito à mão.
- Quebrar bancos já existentes ou perder as posições de cards atuais.

## Restrições

- Esquema só via `db/schema.sql` idempotente. Backend CommonJS, frontend ES modules sem build.
- Perfil `visualizador` (provável conta da TV) só acessa `GET /me`, `GET /estado` e vídeo; o histórico hoje é só
  `operador`. Ver decisão abaixo.
- Funções puras testáveis em `node:test`; módulos testados no Node não podem tocar `document`.

## Abordagens consideradas

1. **Marca em cada ponto AI** ("mostrar como gráfico"): simples, mas sem o conceito de grupo/tipo; agrupamento
   implícito.
2. **Cadastro de "Grupo de gráficos"** — *escolhida pelo usuário*: grupo com nome, tipo e pontos, vira card duplo.
   Exige uma tabela nova, em troca de ser explícito e reutilizável.
3. **Automático por categoria "nível"**: zero configuração, porém rígido (uma caixa por CLP, sem ordem).

Layout: gráficos **empilhados dentro do card de 2 posições** (escolhido) em vez de lado a lado numa faixa larga,
porque as colunas laterais têm só 170–300 px de largura.

## Design

### Dados (`db/schema.sql`, idempotente)

- Tabela `grupos_grafico (id, dispositivo_id → dispositivos ON DELETE CASCADE, nome, tipo, card_posicao SMALLINT
  NULL, criado_em)`; `tipo` ∈ `caixa_dagua | temperatura | generico` (CHECK).
- `pontos.grupo_id → grupos_grafico ON DELETE SET NULL` e `pontos.grupo_ordem SMALLINT`. Ponto com grupo tem
  `card_posicao = NULL` (não é card avulso). Só `tipo_io = 'AI'` e do mesmo dispositivo do grupo.
- `card_posicao` (pontos e grupos): CHECK passa de 0–7 para **0–9** (recriar a constraint de forma idempotente:
  `DROP CONSTRAINT IF EXISTS` + `ADD CONSTRAINT`). Posições 0–4 = esquerda, 5–9 = direita. Posições existentes
  continuam válidas, com a nuance de que a coluna direita antes começava em 4 e agora começa em 5 (ver migração).

### Migração das posições

Antes: 0–3 esquerda, 4–7 direita. Depois: 0–4 esquerda, 5–9 direita. Pontos já posicionados com `card_posicao >= 4`
sobem +1, executado uma única vez (marcado por uma tabela/linha de controle, p. ex. `UPDATE ... WHERE` guardado por
uma flag em `configuracoes`), para não deslocar a cada inicialização.

### Posições e ocupação (módulo puro `src/cards.js`)

- `TOTAL = 10`, `POR_LADO = 5`. Um grupo em `p` ocupa `p` e `p+1`, que precisam estar no mesmo lado
  (`p % 5 !== 4`). Funções puras: `celulasOcupadas(itens)`, `primeiraPosicaoLivre(itens, tamanho)`,
  `moverItem(itens, id, destino)`.
- Mover: se o destino cobre só cards avulsos, eles vão para as células que o item deixou (na ordem); grupo sobre
  grupo só troca se cobrirem exatamente as mesmas células, senão erro 400 "posição ocupada por outro grupo".
- `acomodarCards` passa a usar essas funções; salão cheio gera o 400 já existente (mensagem com 5 por lado).

### API

- `GET /estado` inclui `grupos` (id, dispositivo_id, nome, tipo, card_posicao) e `grupo_id/grupo_ordem` nos pontos.
- `POST/PUT/DELETE /api/grupos-grafico` (admin): valida nome, tipo, 1–3 pontos AI do mesmo dispositivo, e depois
  `modbus.recarregar()` não é necessário (não afeta coleta); chama `notificar('config', {})`.
- `PUT /cards/posicao` aceita `{ grupo_id, posicao }` além de `{ ponto_id, posicao }`.
- **Histórico para visualizador:** `GET /pontos/:id/historico` passa a aceitar `visualizador` **somente** quando o
  ponto pertence a um grupo; caso contrário segue exigindo `operador`. (Decisão minha, ver abaixo.)

### Frontend

- `grafico.js`: extrair a parte pura do SVG para uma função com opção `compacto` (sem rótulos de tempo detalhados,
  fonte menor, altura menor) reaproveitada pelo modal e pelo card. Sem tocar `document`.
- `tela-mapa.js`: `POR_LADO = 5`; renderização de card de grupo ocupando 2 linhas
  (`grid-row: span 2`). Dentro: cabeçalho (ícone do tipo + nome), 1–3 blocos "nome — valor atual" + mini-gráfico.
  Histórico buscado ao montar e a cada 60 s (não a cada mensagem do WebSocket); o valor atual vem do store ao vivo.
  Borda/fundo do card seguem o pior estado dos membros (alarme pisca como os cards atuais; offline tracejado).
  Clique num mini-gráfico abre o modal daquele ponto (operador/admin).
- `app.css`: `.tm-coluna` com 5 linhas; `.tm-card.grupo` com `span 2`; no celular o card de grupo ocupa a linha toda.
- `config.js`: seção "Grupos de gráficos" por dispositivo (lista, criar/editar/excluir; nome, tipo, escolha ordenada
  de até 3 pontos AI monitorados).

## Decisões minhas (confirme ou corrija)

1. Máximo de 3 pontos por grupo; período fixo de 6 h no card.
2. Tipos: `caixa_dagua`, `temperatura`, `generico` — por ora só mudam ícone e rótulo; não alteram unidade/categoria.
3. Grupo pertence a um dispositivo (CLP), não ao salão, porque os pontos pertencem a um CLP.
4. Histórico liberado para visualizador apenas para pontos de grupo (necessário para a TV com conta visualizador).
5. Migração das posições da direita (+1) uma única vez.

## Deixado ao implementador

Estilo visual exato dos mini-gráficos, ícone de cada tipo, textos de erro, e a estratégia de teste de tela
(Playwright CLI numa porta própria, nunca na porta do usuário).

## Testes e docs

`node:test` para `src/cards.js` (ocupação, pares no mesmo lado, mover/trocar, salão cheio), para o SVG compacto
(`grafico.js`) e validação de grupos; teste manual no navegador com simulador. Atualizar `README.md` e `AGENTS.md`
(5 por lado, grupos de gráficos, regra do histórico do visualizador).
