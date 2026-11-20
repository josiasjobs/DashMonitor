// Status e texto de um ponto (digital ou analógico). Sem acesso ao DOM, para poder ser testado no Node.

/** Texto pt-BR de um valor analógico com unidade: 47,2 °C. Sem valor: "—". */
export function formatarValor(valor, casas = 1, unidade = '') {
  if (valor === null || valor === undefined || Number.isNaN(valor)) return '—';
  const n = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }).format(valor);
  return unidade ? `${n} ${unidade}` : n;
}

/** Classe de status de um ponto: on | off | al | nd | of (offline). Ponto analógico (AI) normal conta como "on". */
export function statusPonto(p, disp) {
  if (disp && (!disp.monitorando || !disp.online)) return 'of';
  const analogico = p.tipo_io === 'AI';
  const valor = analogico ? p.valor_num : p.valor;
  if (valor === null || valor === undefined) return 'nd';
  if (p.em_alarme) return 'al';
  return analogico || valor ? 'on' : 'off';
}

export function textoStatus(p, disp) {
  const s = statusPonto(p, disp);
  if (s === 'of') return disp && !disp.monitorando ? 'Monitoramento parado' : 'Sem comunicação';
  if (s === 'nd') return p.fora_horario ? 'Fora do horário' : 'Aguardando leitura';
  if (p.tipo_io === 'AI') return formatarValor(p.valor_num, p.casas, p.unidade);
  return p.valor ? p.texto_ligado : p.texto_desligado;
}
