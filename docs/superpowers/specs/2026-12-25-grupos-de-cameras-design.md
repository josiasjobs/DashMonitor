# Grupos de câmeras — desenho

## Intenção

Organizar as câmeras de um local em grupos e escolher qual grupo aparece na grade, para alternar rápido entre áreas
(portaria, galpão...).

## Objetivos

- Criar, renomear e excluir grupos e escolher as câmeras de cada um, na tela **Câmeras**.
- Escolher o grupo exibido na grade principal, nas telas **Câmeras** e **Tela de câmeras**.
- Menu lateral com navegação em árvore (como um navegador de arquivos), que abre e fecha.

## Fora do escopo

- Subgrupos (um único nível).
- Item pai "Todas as câmeras" no menu.
- Ícones de pasta.
- Ordenar manualmente grupos ou câmeras dentro do grupo.

## Comportamento

- Botão **▦ Grupos** abre/fecha o menu lateral nas duas telas.
- O menu lista os grupos do local direto, em ordem alfabética, com ícone de quadradinhos e a quantidade de câmeras.
- A seta expande o grupo e mostra as câmeras; clicar numa câmera da lista abre ela em tela maior.
- Clicar no grupo mostra só as câmeras dele na grade. Clicar de novo no grupo selecionado desmarca e volta a mostrar
  todas as câmeras do local.
- A escolha do grupo e o menu aberto/fechado ficam guardados no navegador, por local. Grupo excluído volta a "todas".
- Na Tela de câmeras, os layouts Grade e Destaque continuam valendo para o grupo exibido; favoritas e destaque são
  guardados por grupo (a visão sem grupo mantém as preferências já salvas hoje).
- Uma câmera pode estar em vários grupos. Grupo pode ficar vazio. Câmera inativa não aparece nem é contada.
- Excluir um grupo não apaga câmeras.
- Criar/editar/excluir: admin e operador. Visualizador só escolhe o grupo (na Tela de câmeras).

## Restrições

Offline, sem dependências novas; esquema idempotente em `db/schema.sql`; interface em português.

## Abordagens

1. **Grupos no banco** (escolhida): todos os navegadores e a TV enxergam os mesmos grupos. Exige tabelas e API.
2. Grupos no navegador (como as favoritas): sem mudança no servidor, mas o que se cria no computador não aparece na TV.

## Partes já decididas

- Tabelas `grupos_camera` (por local) e `grupos_camera_itens` (grupo ↔ câmera, N:N).
- Grupos vão no `GET /api/estado`; alterações notificam `config`.

## A critério de quem implementa

Nomes de rotas, organização dos módulos do frontend e estilo do menu (seguindo `app.css`).
