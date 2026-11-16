# Tela de câmeras (janela dedicada): design curto e plano

Data: 2026-11-16. Complementa `2026-11-15-cameras-ip-design.md`.

## Intenção
Ter uma grade de câmeras para deixar numa TV, igual à "Tela do mapa": janela dedicada, sem menus, com tela cheia.

## Aprovado pelo usuário
- No topo do app há um botão **"Câmeras ↗"**, ao lado de "Tela do mapa ↗", que abre `#/tela-cameras/<salão>` numa nova janela.
- A janela não tem menus. No topo ficam o nome do salão, o relógio, um seletor de salão, o botão **⛶ Tela cheia** e, para o visualizador, "Sair".
- A grade tem todas as câmeras **ativas** do salão, na ordem do cadastro, e se ajusta à tela sem barra de rolagem:
  - 1 câmera ocupa a tela inteira;
  - 2 a 4 câmeras ficam em 2×2;
  - 5 a 9 câmeras ficam em 3×3;
  - 10 ou mais ficam em 4 colunas.
- Clicar numa câmera amplia e clicar de novo volta.
- O **visualizador** passa a acessar as duas telas dedicadas (mapa e câmeras). Cada uma tem um botão para alternar para a outra.

## Abordagem
- Seguir o modelo da Tela do mapa: um módulo novo `public/js/tela-cameras.js` com rota e `modo-tela`, reaproveitando `ligarQuadro`/`htmlQuadro`.
- A API não muda. O visualizador já pode usar `GET /api/estado` e `/ws/camera/:id`.
- Descartado: reaproveitar a tela "Câmeras" com um parâmetro "modo TV". Misturaria responsabilidades e ainda exigiria mexer no menu.

## Decisões minhas
- **Seletor de salão:** troca o hash (`#/tela-cameras/<id>`).
- **Mudança no cadastro (`config`):** a grade só é refeita se mudar o conjunto de câmeras (id, nome, URL), para não reconectar à toa.
- **Botões de alternar:** "🗺 Mapa" na tela de câmeras e "📷 Câmeras" na Tela do mapa, na mesma janela e no mesmo salão.
- **Salão sem câmeras ativas:** a tela mostra um aviso e o botão do mapa.

## Plano (execução inline)
1. `public/js/tela-cameras.js`: render, grade, ampliar, relógio, tela cheia, sair e seletor; vídeos fechados em `sair()`.
2. `public/js/app.js`:
   - incluir a rota em `ROTAS`;
   - `modo-tela` também para `tela-cameras`;
   - o visualizador pode `tela-mapa` e `tela-cameras`;
   - novo botão `#btn-tela-cameras`.
3. `public/index.html`: botão "Câmeras ↗". `public/js/tela-mapa.js`: botão "📷 Câmeras". `public/css/app.css`: grade.
4. README e AGENTS.md.
5. Verificação no navegador (porta 3017):
   - grade com 1, 3 e 5 câmeras;
   - ampliar;
   - alternar mapa ↔ câmeras;
   - visualizador abre as duas telas e é redirecionado nas outras;
   - os WebSockets fecham ao sair;
   - `npm test`.
