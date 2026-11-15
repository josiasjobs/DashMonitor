// Validação/normalização do corpo da API de câmeras. "exigir" vem da API (gera HTTP 400).
const CANTOS = ['se', 'sd', 'ie', 'id'];
const TAMANHOS = ['p', 'm', 'g'];
const texto = (v) => (v === undefined || v === null ? null : String(v).trim() || null);

/**
 * @returns {{nome, url, usuario, senha, ativo, ordem, gatilhos: Array<{id, ponto_id, canto, tamanho, manter_s}>}}
 *   senha === undefined significa "manter a atual" (campo vazio ou ausente).
 */
function validarCamera(corpo, exigir) {
  const nome = texto(corpo.nome);
  exigir(nome, 'Informe o nome da câmera');
  const url = texto(corpo.url) || '';
  exigir(/^rtsps?:\/\/\S/i.test(url), 'A URL deve começar com rtsp:// ou rtsps://');
  exigir(!url.includes('@'), 'Não coloque usuário e senha na URL; use os campos próprios');
  exigir(!/\s/.test(url), 'A URL não pode ter espaços');
  const senha = corpo.senha === undefined || corpo.senha === null || corpo.senha === '' ? undefined : String(corpo.senha);
  const ordem = Math.round(Number(corpo.ordem)) || 0;

  const usados = new Set();
  const gatilhos = (Array.isArray(corpo.gatilhos) ? corpo.gatilhos : []).map((g) => {
    const pontoId = Number(g?.ponto_id);
    exigir(Number.isInteger(pontoId) && pontoId > 0, 'Escolha o ponto do gatilho');
    exigir(!usados.has(pontoId), 'Ponto repetido nos gatilhos');
    usados.add(pontoId);
    const canto = g.canto ?? 'sd';
    exigir(CANTOS.includes(canto), 'Canto inválido');
    const tamanho = g.tamanho ?? 'm';
    exigir(TAMANHOS.includes(tamanho), 'Tamanho inválido');
    const manter = g.manter_s === undefined || g.manter_s === null || g.manter_s === '' ? 0 : Number(g.manter_s);
    exigir(Number.isInteger(manter) && manter >= 0 && manter <= 300, 'Tempo para manter aberta deve ser de 0 a 300 s');
    return { id: Number(g.id) || null, ponto_id: pontoId, canto, tamanho, manter_s: manter };
  });

  return { nome, url, usuario: texto(corpo.usuario), senha, ativo: corpo.ativo !== false, ordem, gatilhos };
}

module.exports = { validarCamera, CANTOS, TAMANHOS };
