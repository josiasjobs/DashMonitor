# Tela de câmeras: layout "Destaque (10)" — design curto e plano

Data: 2026-11-16. Complementa `2026-11-16-tela-cameras-design.md`. Modelo: layout "10" do Intelbras SIM Next.

## Aprovado pelo usuário
- No topo, um seletor de layout com duas opções:
  - **Grade**: o layout automático de hoje.
  - **Destaque (10)**: grade 5×5. A câmera em destaque ocupa 4×4; as favoritas 1 a 4 ficam na coluna da direita e as favoritas 5 a 9 na linha de baixo.
- **Favoritas**: até 9 câmeras escolhidas pelo usuário, que ocupam a lateral e a parte de baixo.
  - Marca-se pelo botão ☆/★ em cada câmera, ou num painel "Escolher câmeras" que também define a ordem.
- **Botão de destaque** em cada câmera pequena: ela vai para o lugar grande e a que estava em destaque vai para o lugar dela (troca, como no SIM Next).
- Lugares sem câmera mostram "Vazio".
- **Onde fica guardado:** no navegador (localStorage), por local. Cada TV tem o seu arranjo. Limpar o navegador perde o arranjo e volta ao padrão.

## Decisões minhas
- **Chave no navegador:** `cameras-tela:<localId>` = `{ layout, destaque, favoritas: [ids] }`. Ler e gravar passa por `armazenado`/`armazenar` (já tolerantes a falha).
- **Sem favoritas definidas:** o destaque é a primeira câmera ativa e as 9 seguintes ocupam os lugares, na ordem do cadastro. Assim o layout funciona sem configurar nada.
- **Câmeras excluídas ou desativadas** somem do arranjo. Os lugares delas ficam "Vazio".
- **Mais de 9 favoritas:** não é possível; o ☆ avisa que o limite foi atingido.
- **Troca de layout ou de destaque sem reconectar:** cada câmera é um elemento fixo (por id), e o layout só muda `grid-row`/`grid-column`. Nada é recriado nem reinserido no DOM, então não pisca nem reconecta.
- **Clique na câmera** continua ampliando e voltando, nos dois layouts. Os botões ☆ e destaque não ampliam.
- A lógica fica num módulo puro, `public/js/arranjo-cameras.js`, testado com `node:test`.

## Plano (execução inline)
1. `public/js/arranjo-cameras.js` + `test/arranjo-cameras.test.js` (TDD):
   - `calcularArranjo(ids, prefs) -> { destaque, lugares[9] }`
   - `destacar(prefs, ids, id) -> prefs`
   - `alternarFavorita(prefs, ids, id) -> { prefs, erro? }`
2. `public/js/tela-cameras.js`:
   - seletor de layout;
   - botões ☆ e ⤢ (destacar) no título de cada câmera;
   - painel "Escolher câmeras" com marcar e reordenar;
   - posicionamento por grid sem recriar elementos.
3. CSS e README.
4. Verificação no navegador:
   - alternar o layout sem reconectar (número de WebSockets constante);
   - destacar com troca de lugar;
   - favoritar acima de 9;
   - recarregar a página e conferir que o arranjo persiste;
   - câmera desativada vira "Vazio".
