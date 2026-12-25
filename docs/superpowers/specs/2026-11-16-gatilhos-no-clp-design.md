# Gatilhos de câmera configurados no CLP: design curto

Data: 2026-11-16. Complementa `2026-11-15-cameras-ip-design.md`.

## Intenção
Configurar **no ponto** (formulário do CLP) quais câmeras abrem na Tela do mapa quando ele liga, e não mais no
formulário da câmera. Motivo: quem configura pensa a partir do sensor ("quando o portão abrir, mostrar a câmera X").

## O que muda (aprovado pelo usuário)
- Na tabela de I/O do formulário do CLP, cada linha ganha um botão 📷 ao lado do relógio do horário.
  - O botão fica aceso quando a linha tem câmera.
  - Abaixo do nome aparece o resumo "📷 Cam Portão, Cam Guarita".
- O 📷 abre um popup no estilo do popup de horário, com uma lista de linhas: câmera, canto, tamanho e "manter aberta (s)".
  - Botões para adicionar e remover linhas.
  - Aviso de que o gatilho só funciona com o ponto monitorado.
  - Só aparecem as câmeras do local do edifício escolhido no formulário. Sem câmeras, o popup diz onde cadastrar.
- A gravação acontece junto com o "Salvar" do CLP, como no horário.
- Um ponto pode ter várias câmeras, mas a mesma câmera só uma vez por ponto.
- O formulário da câmera perde a seção de gatilhos. No lugar fica uma lista só de leitura ("Acionada por: CLP · I1 — Nome") com a dica de configurar no CLP.
  - Salvar a câmera não mexe nos gatilhos.
- CLP movido para outro local com câmera do local antigo num ponto: o salvamento é recusado com uma mensagem.

## Abordagens
- **Escolhida: gatilhos dentro de `pontos[].gatilhos` no PUT/POST de `/api/dispositivos`.** Segue o padrão do horário, que é gravado na mesma transação dos pontos.
- Descartada: rota própria `/api/pontos/:id/gatilhos` gravando na hora. Diferente do resto do formulário do CLP (nada é gravado antes do "Salvar") e não funciona para CLP novo, cujos pontos ainda não têm id.

## Detalhes (decisões minhas)
- **Ponto vindo sem o campo `gatilhos`** (cliente antigo): os gatilhos dele não mudam.
- **Gravação por ponto:** atualiza a linha existente (mesmo `camera_id`), insere as novas e apaga as que saíram. Os ids se mantêm, para não reabrir na Tela do mapa uma janela fechada no ✕.
  - Não dá para usar `ON CONFLICT`, porque a restrição UNIQUE é adiável.
- **Validação** (`validarGatilhosPonto` em `src/cameras/validar.js`): reaproveita canto, tamanho e `manter_s`.
  - Mensagens novas: "<I/O>: escolha a câmera do gatilho" e "<I/O>: câmera repetida no mesmo ponto".
- **Câmera de outro local:** "<I/O>: a câmera escolhida é de outro local".
- **API da câmera:** `validarCamera` só devolve `gatilhos` quando o corpo traz a lista. O PUT/POST de `/api/cameras` só regrava gatilhos nesse caso.
- **Dados do formulário:** o formulário do CLP lê os gatilhos de `store.estado.camera_gatilhos`, a mesma fonte da Tela do mapa.
