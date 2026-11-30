// Regras puras dos grupos de gráficos (card duplo da Tela do mapa com até 3 pontos AI). Sem acesso a banco.

const TIPOS_GRUPO = ['caixa_dagua', 'temperatura', 'generico'];
const MAX_PONTOS_GRUPO = 3;

/**
 * Valida o corpo de criação/edição de um grupo.
 * `pontosAI` = pontos AI conhecidos ({ id, dispositivo_id }); só valem os do `dispositivoId`.
 * @returns {{ erro: string|null, valor: { nome: string, tipo: string, pontoIds: number[] }|null }}
 */
function validarGrupo(corpo, pontosAI, dispositivoId) {
  const falha = (erro) => ({ erro, valor: null });
  const nome = String(corpo?.nome ?? '').trim();
  if (!nome) return falha('Informe o nome do grupo');
  const tipo = corpo.tipo ?? 'generico';
  if (!TIPOS_GRUPO.includes(tipo)) return falha('Tipo de grupo inválido');
  const ids = Array.isArray(corpo.ponto_ids) ? corpo.ponto_ids.map(Number) : [];
  if (ids.length < 1 || ids.length > MAX_PONTOS_GRUPO) return falha(`Escolha de 1 a ${MAX_PONTOS_GRUPO} pontos analógicos`);
  if (new Set(ids).size !== ids.length) return falha('Ponto repetido no grupo');
  const validos = new Set(pontosAI.filter((p) => p.dispositivo_id === dispositivoId).map((p) => p.id));
  if (!ids.every((id) => validos.has(id))) return falha('Ponto inválido: só entradas analógicas deste dispositivo');
  return { erro: null, valor: { nome, tipo, pontoIds: ids } };
}

module.exports = { TIPOS_GRUPO, MAX_PONTOS_GRUPO, validarGrupo };
