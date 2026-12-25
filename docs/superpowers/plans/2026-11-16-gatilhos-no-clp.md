# Gatilhos de câmera no CLP: plano

**Spec:** `docs/superpowers/specs/2026-11-16-gatilhos-no-clp-design.md`. Execução nesta sessão (inline), com TDD nas partes de backend.

## Task 1: Validação e gravação dos gatilhos por ponto
- `src/cameras/validar.js`
  - Nova função `validarGatilhosPonto(lista, rotulo, exigir) -> [{ camera_id, canto, tamanho, manter_s }]`.
  - `validarCamera`: `gatilhos` fica `undefined` quando o corpo não traz a lista.
- `src/routes/api.js`
  - `salvarPontos`: depois do upsert de cada ponto, se `Array.isArray(p.gatilhos)`, valida e checa se as câmeras são do local do CLP.
  - Atualiza as existentes por `camera_id`, insere as novas e apaga as que saíram.
  - `salvarGatilhos` (rota de câmeras) só roda com a lista presente.
- Testes em `test/cameras-validar.test.js`:
  - `validarGatilhosPonto normaliza e aplica padrões`;
  - `mensagens de validação do gatilho no ponto` (câmera ausente, câmera repetida, canto, tamanho, `manter_s`);
  - `validarCamera sem lista não mexe nos gatilhos`.
- Verificação: `npm test` e `curl` no servidor de teste (porta 3017) cobrindo:
  - gravar o ponto com duas câmeras;
  - regravar mantendo os ids;
  - remover;
  - câmera de outro local → 400;
  - PUT da câmera sem `gatilhos` mantém os gatilhos.

## Task 2: Botão 📷 e popup no formulário do CLP
- `public/js/config.js`
  - Em `linhasIO`: botão `data-cameras` (ícone de câmera), `<input type=hidden name=gatilhos_json>` e o resumo.
  - `lerLinhasIO` passa a devolver `gatilhos`.
  - Novo popup `abrirPopupCameras(tr, localId)`, no padrão de `abrirPopupHorario`.
  - Os pontos vindos de `/api/dispositivos/:id` recebem `gatilhos` de `store.estado.camera_gatilhos`.
  - Trocar o número de expansões preserva os gatilhos já preenchidos.
- `public/css/app.css`: estilos `.btn-camera` (reaproveitando `.btn-relogio`) e o resumo.
- Verificação no navegador (Playwright, porta 3017):
  - adicionar duas câmeras em I1, salvar e reabrir (persistiu);
  - a câmera abre na Tela do mapa;
  - CLP sem câmeras no local mostra o aviso.

## Task 3: Formulário da câmera só de leitura e documentação
- `formCamera`: remover a seção editável e mostrar "Acionada por: CLP · I1 — Nome" (ou "Nenhum ponto") com a dica. O corpo deixa de enviar `gatilhos`.
- README (Câmeras IP: onde se configuram os gatilhos) e AGENTS.md, se for o caso.
- Verificação: editar e salvar a câmera mantém os gatilhos.
