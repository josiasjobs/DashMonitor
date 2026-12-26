// Regras dos grupos de câmeras (lógica pura, sem DOM).

/** Grupos do local em ordem alfabética, cada um só com as câmeras recebidas (as ativas do local). */
export function gruposDoLocal(grupos, localId, cameras) {
  return (grupos || [])
    .filter((g) => g.local_id === localId)
    .map((g) => ({ id: g.id, nome: g.nome, cameras: cameras.filter((c) => g.cameras.includes(c.id)) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));
}

/** Câmeras exibidas na grade. Sem grupo selecionado (ou grupo excluído) valem todas. */
export function filtrarPorGrupo(cameras, grupos, grupoId) {
  const grupo = grupos.find((g) => g.id === grupoId);
  return grupo ? { grupoId: grupo.id, cameras: grupo.cameras } : { grupoId: null, cameras };
}

/** Clicar no grupo já selecionado desmarca (volta a mostrar todas). */
export const alternarGrupo = (atual, clicado) => (atual === clicado ? null : clicado);

/** Onde a Tela de câmeras guarda layout, destaque e favoritas; sem grupo vale a chave anterior aos grupos. */
export const chavePrefsTela = (localId, grupoId) => `cameras-tela:${localId}${grupoId === null ? '' : `:g${grupoId}`}`;
