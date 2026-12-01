// Regras puras dos pontos analógicos (entradas AI do LOGO!): conversão de escala, alarme com histerese,
// textos e validação do cadastro. Sem acesso a banco nem a Modbus, para poderem ser testadas isoladamente.

/** Registrador Modbus (0..65535) como inteiro com sinal (−32768..32767). */
function int16(registrador) {
  const n = Number(registrador) & 0xffff;
  return n >= 0x8000 ? n - 0x10000 : n;
}

/** valor = bruto × ganho + offset, arredondado em `casas` casas decimais (mesma escala do bloco do LOGO!Soft Comfort). */
function converter(bruto, ganho, offset, casas) {
  return Number((bruto * ganho + offset).toFixed(casas));
}

/** Texto pt-BR do valor com unidade: 47,2 °C. Sem valor: "—". */
function formatar(valor, casas, unidade) {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return '—';
  const n = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(valor);
  return unidade ? `${n} ${unidade}` : n;
}

const temLimite = (v) => v !== null && v !== undefined;

/**
 * Alarme com histerese. Alto: entra com valor >= alto e só sai com valor <= alto − histerese.
 * Baixo: entra com valor <= baixo e só sai com valor >= baixo + histerese. Limite null = desligado.
 * Com os dois limites, só a histerese do lado mais próximo (acima ou abaixo do meio da faixa) segura o alarme,
 * para a histerese de um limite não prender o alarme do outro.
 */
function avaliarAlarme({ valor, alto, baixo, histerese, emAlarme }) {
  const h = histerese || 0;
  if ((temLimite(alto) && valor >= alto) || (temLimite(baixo) && valor <= baixo)) return true;
  if (!emAlarme) return false;
  const ladoAlto = temLimite(alto) && (!temLimite(baixo) || valor >= (alto + baixo) / 2);
  if (ladoAlto) return valor > alto - h;
  return temLimite(baixo) && valor < baixo + h;
}

/** Interpreta o registrador lido de um ponto AI e diz se houve transição de alarme em relação a `ponto.em_alarme`. */
function avaliarLeitura(ponto, registrador) {
  const valor_bruto = int16(registrador);
  const valor_num = converter(valor_bruto, ponto.ganho, ponto.offset_valor, ponto.casas);
  const em_alarme = avaliarAlarme({
    valor: valor_num, alto: ponto.alarme_alto, baixo: ponto.alarme_baixo,
    histerese: ponto.histerese, emAlarme: !!ponto.em_alarme,
  });
  let tipo = null;
  if (em_alarme && !ponto.em_alarme) tipo = 'alarme';
  else if (!em_alarme && ponto.em_alarme) tipo = 'normalizado';
  return { valor_bruto, valor_num, em_alarme, tipo };
}

/** Mensagem do evento de alarme/normalização de um ponto analógico. */
function mensagemEvento({ rotulo, ponto, valor, tipo }) {
  const fmt = (v) => formatar(v, ponto.casas, ponto.unidade);
  if (tipo === 'normalizado') return `${rotulo}: ${fmt(valor)} — normalizado`;
  const acima = temLimite(ponto.alarme_alto) && valor >= ponto.alarme_alto;
  const limite = acima ? `acima de ${fmt(ponto.alarme_alto)}` : `abaixo de ${fmt(ponto.alarme_baixo)}`;
  return `${rotulo}: ${fmt(valor)} — ALARME (${limite})`;
}

const numero = (v) => {
  if (v === null || v === undefined) return null;
  const t = String(v).trim().replace(',', '.');
  return t === '' ? null : Number(t);
};

/** Valida e normaliza os campos analógicos vindos do formulário. `exigir(cond, msg)` lança erro HTTP 400. */
function validar(p, rotulo, exigir) {
  const ganho = numero(p.ganho);
  const offset = numero(p.offset_valor);
  const casas = numero(p.casas);
  const alto = numero(p.alarme_alto);
  const baixo = numero(p.alarme_baixo);
  const histerese = numero(p.histerese);
  const escalaMin = numero(p.escala_min);
  const escalaMax = numero(p.escala_max);
  exigir(ganho !== null && Number.isFinite(ganho) && ganho !== 0, `${rotulo}: o ganho deve ser um número diferente de zero`);
  exigir(offset === null || Number.isFinite(offset), `${rotulo}: offset inválido`);
  exigir(casas === null || (Number.isInteger(casas) && casas >= 0 && casas <= 4), `${rotulo}: as casas decimais devem ser de 0 a 4`);
  exigir(alto === null || Number.isFinite(alto), `${rotulo}: limite alto inválido`);
  exigir(baixo === null || Number.isFinite(baixo), `${rotulo}: limite baixo inválido`);
  exigir(alto === null || baixo === null || baixo < alto, `${rotulo}: o limite baixo deve ser menor que o alto`);
  exigir(histerese === null || (Number.isFinite(histerese) && histerese >= 0), `${rotulo}: a histerese não pode ser negativa`);
  exigir(alto === null || baixo === null || histerese === null || histerese * 2 < alto - baixo,
    `${rotulo}: a histerese deve ser menor que a metade da distância entre os limites (senão o alarme não normaliza)`);
  exigir((escalaMin === null) === (escalaMax === null), `${rotulo}: informe a escala mínima e a máxima juntas (ou deixe as duas vazias)`);
  exigir(escalaMin === null || (Number.isFinite(escalaMin) && Number.isFinite(escalaMax)), `${rotulo}: escala inválida`);
  exigir(escalaMin === null || escalaMin < escalaMax, `${rotulo}: a escala mínima deve ser menor que a máxima`);
  const unidade = String(p.unidade ?? '').trim();
  exigir(unidade.length <= 10, `${rotulo}: a unidade pode ter até 10 caracteres`);
  return {
    ganho, offset_valor: offset ?? 0, unidade: unidade || null, casas: casas ?? 1,
    alarme_alto: alto, alarme_baixo: baixo, histerese: histerese ?? 0, escala_min: escalaMin, escala_max: escalaMax,
  };
}

const PERIODOS = { '1h': 3600, '6h': 21600, '24h': 86400, '7d': 604800, '30d': 2592000 };
/** Duração em segundos de um período do histórico (1h, 6h, 24h, 7d, 30d); null se inválido. */
function periodoParaSegundos(periodo) {
  return Object.hasOwn(PERIODOS, periodo) ? PERIODOS[periodo] : null;
}

module.exports = { periodoParaSegundos,  int16, converter, formatar, avaliarAlarme, avaliarLeitura, mensagemEvento, validar };
