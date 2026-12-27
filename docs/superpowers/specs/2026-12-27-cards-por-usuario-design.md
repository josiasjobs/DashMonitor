# Cards por usuário e cards de comando — desenho

## Intenção
Cada pessoa ter no Painel de monitoramento só o que ela opera (ex.: o porteiro com o botão do portão).
O administrador libera comandos de rede por usuário; cada usuário arruma a própria tela.

## Objetivos
- Configurações → Usuários: marcar quais comandos de rede um Monitor pode usar. O administrador usa todos.
- Arrumação de cards própria de cada usuário, por local. O próprio usuário (admin ou Monitor) a edita.
- Quem nunca arrumou vê a arrumação padrão (a de hoje); na primeira mudança passa a ter a sua.
- Modo de edição: clicar numa posição abre uma lista com as abas "Itens" (pontos e grupos marcados como card) e
  "Comandos" (liberados ao usuário); permite colocar, trocar e remover. Arrastar continua trocando de lugar.
- Card de comando com o botão de acionar (ou Ligar/Desligar), com a confirmação de hoje.
- A marca "Card" passa a significar "disponível na lista", sem o limite de 10. A padrão usa os que couberem.

## Fora do escopo / o que não fazer
- Não liberar saídas Q ao Monitor: só comandos de rede.
- Não mostrar botões de comando ao Monitor no balão/rodapé do mapa: só nos cards.
- Sem o administrador montar a tela de outro usuário.

## Restrições
- O servidor recusa comando não liberado, mesmo chamando a API direto. A permissão é lida do banco a cada pedido.
- Monitor só organiza e aciona se tiver a tela "Painel" liberada.
- CLP sem comunicação ou fora de coleta: botão desabilitado.
- Retirar a permissão ou desmarcar "Card" faz o card sumir da tela do usuário.
- Todo acionamento continua registrado em Eventos com o nome de quem fez.
- `schema.sql` idempotente; bancos existentes mantêm os cards atuais como padrão.

## Abordagens
1. **Uma linha por usuário e local com a arrumação em JSON** (escolhida): simples; item que deixou de existir é
   ignorado na leitura.
2. Uma linha por card, com chaves estrangeiras para ponto, grupo e comando: integridade no banco, mas três colunas
   alternativas e mais regras para o mesmo resultado.
3. Guardar no navegador: não acompanha o usuário entre aparelhos.

## Decisões minhas
- Permissões em tabela própria (`usuario_comandos`), apagadas junto com o usuário ou o comando.
- Arrumações e permissões ficam fora do backup, como os usuários.
- O administrador que organiza cria a arrumação dele; a padrão não é editada por arraste.
- O "clicar num card e depois no destino" dá lugar à lista: escolher um item que já está na tela o move/troca.
- A padrão não muda quando o usuário já tem a sua: item novo aparece só na lista.
