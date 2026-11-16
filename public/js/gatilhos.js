// Lógica (sem DOM) das câmeras que abrem na "Tela do mapa": um gatilho liga uma câmera a um ponto; enquanto o
// ponto está ligado a câmera fica aberta e, depois que desliga, continua aberta por manter_s segundos.
// É calculada por estado (não por borda): abrir a tela com o ponto já ligado mostra a câmera.

/**
 * O gatilho conta como acionado: ponto no estado escolhido (lógica já invertida; "ligado" é o padrão),
 * CLP online e dentro do horário. Ponto sem leitura (valor null) nunca aciona.
 */
export function gatilhoAtivo(ponto, dispositivo, quando = 'ligado') {
  const esperado = quando !== 'desligado';
  return ponto?.valor === esperado && dispositivo?.online === true && !ponto.fora_horario;
}

/**
 * @param {object} o
 * @param {Array<{id, camera_id, canto, tamanho, manter_s}>} o.gatilhos  gatilhos do salão
 * @param {(g) => boolean} o.ativo
 * @param {Map<number, {ativo: boolean, ultimoAtivoEm: number|null, dispensado: boolean}>} o.estado  mantido entre chamadas
 * @param {number} o.agora  ms
 * @returns {{ janelas: Array<{camera_id, canto, tamanho, gatilho_id}>, proximaRevisaoMs: number|null }}
 */
export function calcularJanelas({ gatilhos, ativo, estado, agora }) {
  const ids = new Set(gatilhos.map((g) => g.id));
  for (const id of [...estado.keys()]) if (!ids.has(id)) estado.delete(id);

  const porCamera = new Map(); // camera_id -> gatilho visível de menor id
  let proxima = null;
  for (const g of gatilhos) {
    const agoraAtivo = !!ativo(g);
    let e = estado.get(g.id);
    if (!e) { e = { ativo: false, ultimoAtivoEm: null, dispensado: false }; estado.set(g.id, e); }
    if (agoraAtivo && !e.ativo) e.dispensado = false;           // subida: novo acionamento
    // ligado: marca o instante; na descida também (a permanência conta a partir de quando desligou)
    if (agoraAtivo || e.ativo) e.ultimoAtivoEm = agora;
    e.ativo = agoraAtivo;

    let visivel = agoraAtivo;
    if (!agoraAtivo && e.ultimoAtivoEm !== null && g.manter_s > 0) {
      const resta = e.ultimoAtivoEm + g.manter_s * 1000 - agora;
      if (resta > 0) {
        visivel = true;
        if (!e.dispensado) proxima = proxima === null ? resta : Math.min(proxima, resta);
      }
    }
    if (!visivel || e.dispensado) continue;
    const atual = porCamera.get(g.camera_id);
    if (!atual || g.id < atual.id) porCamera.set(g.camera_id, g);
  }
  const janelas = [...porCamera.values()].sort((a, b) => a.id - b.id)
    .map((g) => ({ camera_id: g.camera_id, canto: g.canto, tamanho: g.tamanho, gatilho_id: g.id }));
  return { janelas, proximaRevisaoMs: proxima };
}

/** ✕ na janela: esconde até o próximo acionamento desses gatilhos. */
export function dispensar(estado, gatilhoIds) {
  for (const id of gatilhoIds) {
    const e = estado.get(id);
    if (e) e.dispensado = true;
  }
}
