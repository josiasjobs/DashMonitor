// Programação de horário dos pontos (sensores): em quais dias e horas o ponto fica ativo.
// Formato guardado em pontos.horario: { faixas: [{ dias: [0..6], inicio: "HH:MM", fim: "HH:MM" }] }
// (dias: 0 = domingo ... 6 = sábado; usa a hora local do servidor; "fim" inclui o minuto indicado).
const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
const MAX_FAIXAS = 10;
const minutos = (s) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));

/** Valida e limpa o horário vindo do cliente. Lança Error com mensagem em português se for inválido. */
function normalizar(horario, rotulo = 'Ponto') {
  const faixas = horario && Array.isArray(horario.faixas) ? horario.faixas : [];
  if (faixas.length > MAX_FAIXAS) throw new Error(`${rotulo}: no máximo ${MAX_FAIXAS} faixas de horário`);
  return {
    faixas: faixas.map((f, i) => {
      const n = `${rotulo}, faixa ${i + 1}`;
      const dias = [...new Set(Array.isArray(f && f.dias) ? f.dias.map(Number) : [])].sort((a, b) => a - b);
      if (!dias.length) throw new Error(`${n}: escolha pelo menos um dia`);
      if (dias.some((d) => !Number.isInteger(d) || d < 0 || d > 6)) throw new Error(`${n}: dia inválido`);
      if (!HHMM.test(f.inicio) || !HHMM.test(f.fim)) throw new Error(`${n}: use horários no formato HH:MM`);
      if (f.inicio === f.fim) throw new Error(`${n}: o início e o fim não podem ser iguais`);
      return { dias, inicio: f.inicio, fim: f.fim };
    }),
  };
}

/** true se o ponto tem programação de horário ativa e o momento `agora` está fora de todas as faixas. */
function foraDoHorario(ponto, agora = new Date()) {
  if (!ponto.horario_ativo) return false;
  const faixas = (ponto.horario && ponto.horario.faixas) || [];
  if (!faixas.length) return false; // sem faixas: não esconde o ponto (a API exige ao menos uma ao ativar)
  const dia = agora.getDay();
  const ontem = (dia + 6) % 7;
  const min = agora.getHours() * 60 + agora.getMinutes();
  const dentro = faixas.some((f) => {
    const ini = minutos(f.inicio);
    const fim = minutos(f.fim);
    if (ini < fim) return f.dias.includes(dia) && min >= ini && min <= fim;
    // atravessa a meia-noite: vale a partir do dia de início até o fim, na madrugada seguinte
    return (f.dias.includes(dia) && min >= ini) || (f.dias.includes(ontem) && min <= fim);
  });
  return !dentro;
}

module.exports = { normalizar, foraDoHorario, MAX_FAIXAS };
