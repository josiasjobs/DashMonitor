// Validação/normalização do corpo da API de grupos de câmeras. "exigir" vem da API (gera HTTP 400).

/** @returns {{ nome: string, cameras: number[] }}  cameras sem repetição (lista vazia é permitida) */
function validarGrupoCameras(corpo, exigir) {
  const nome = String(corpo?.nome ?? '').trim();
  exigir(nome, 'Informe o nome do grupo');
  const lista = corpo.cameras ?? [];
  exigir(Array.isArray(lista), 'Lista de câmeras inválida');
  const cameras = [...new Set(lista.map(Number))];
  exigir(cameras.every((id) => Number.isInteger(id) && id > 0), 'Câmera inválida');
  return { nome, cameras };
}

module.exports = { validarGrupoCameras };
