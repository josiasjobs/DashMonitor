// Mapa de endereços Modbus TCP do Siemens LOGO! 8 atuando como servidor Modbus.
//
// Hardware de referência do projeto:
//   - CPU  LOGO! 12/24RCE  6ED1052-1MD08-0BA2 : I1..I8 (digitais; I1, I2, I7, I8 também 0-10 V), Q1..Q4 a relé
//   - Expansão DM8 12/24R  6ED1055-1MB00-0BA2 : +4 entradas e +4 saídas a relé por módulo
//     (1º módulo = I9..I12 / Q5..Q8, 2º = I13..I16 / Q9..Q12, ...)
//
// Na documentação do LOGO! os endereços começam em 1; no protocolo (offset) começam em 0.
//
//   Área  | Tipo Modbus        | Endereço LOGO! | Offset protocolo
//   I1..  | Discrete Input (2) | 1 – 24         | 0 – 23
//   Q1..  | Coil (1/5)         | 8193 – 8212    | 8192 – 8211
//   M1..  | Coil               | 8257 – 8320    | 8256 – 8319
//   AI1.. | Input Register (4) | 1 – 8          | 0 – 7
//   VW0.. | Holding Register   | 1 – 425        | 0 – 424
//
// Para habilitar: LOGO!Soft Comfort > Ferramentas > Conexões Ethernet > marcar
// "Permitir acesso Modbus" e transferir o programa para o CLP. Porta padrão 502.

const { int16 } = require('../analogico');

const BASE_I = 8;
const BASE_Q = 4;
const POR_EXPANSAO = 4;
const MAX_I = 24;
const MAX_Q = 20;

module.exports = {
  OFFSET_I: Number(process.env.LOGO_OFFSET_I || 0),
  OFFSET_Q: Number(process.env.LOGO_OFFSET_Q || 8192),
  OFFSET_AI: Number(process.env.LOGO_OFFSET_AI || 0), // AI1 = input register 0 (confirmar no CLP real)
  MAX_AI: 8,
  PORTA_PADRAO: 502,
  MAX_EXPANSOES: 4,

  /** Quantidade de entradas/saídas digitais conforme os módulos DM8 instalados. */
  quantidades(expansoes = 0) {
    const n = Math.max(0, Math.min(4, Number(expansoes) || 0));
    return {
      entradas: Math.min(MAX_I, BASE_I + n * POR_EXPANSAO),
      saidas: Math.min(MAX_Q, BASE_Q + n * POR_EXPANSAO),
    };
  },

  /** Lê todas as entradas e saídas digitais de um CLP em uma conexão já aberta. */
  async lerTudo(client, expansoes) {
    const q = this.quantidades(expansoes);
    const i = await client.readDiscreteInputs(this.OFFSET_I, q.entradas);
    const o = await client.readCoils(this.OFFSET_Q, q.saidas);
    return { entradas: i.data.slice(0, q.entradas), saidas: o.data.slice(0, q.saidas) };
  },

  /** Lê as `qtd` primeiras entradas analógicas (AI1..) como inteiros com sinal (valor bruto, antes de ganho/offset). */
  async lerAnalogicas(client, qtd) {
    const r = await client.readInputRegisters(this.OFFSET_AI, qtd);
    return r.data.slice(0, qtd).map(int16);
  },

  /** Offset Modbus (coil) de uma saída Q<n>. */
  offsetSaida(numero) {
    return this.OFFSET_Q + (numero - 1);
  },

  // Comandos de rede: no LOGO!Soft Comfort cada bloco NI (entrada de rede) é ligado a um bit da memória
  // VM (ex.: V0.0); o cliente Modbus escreve esse bit como coil. Também aceita flags M.
  //   V0.0 .. V850.7 -> coil 1 .. 6808 (offset = byte * 8 + bit)
  //   M1 .. M64      -> coil 8257 .. 8320 (offset 8256 ..)
  OFFSET_V: Number(process.env.LOGO_OFFSET_V || 0),
  OFFSET_M: Number(process.env.LOGO_OFFSET_M || 8256),
  MAX_V_BYTE: 850,
  MAX_M: 64,

  /** Interpreta "V0.0", "v12.3" ou "M5". Retorna { texto, offset } ou null se inválido. */
  enderecoComando(texto) {
    const t = String(texto || '').trim().toUpperCase().replace(/^VM/, 'V').replace(',', '.');
    let m = /^V(\d{1,3})\.([0-7])$/.exec(t);
    if (m && Number(m[1]) <= this.MAX_V_BYTE) {
      return { texto: `V${Number(m[1])}.${m[2]}`, offset: this.OFFSET_V + Number(m[1]) * 8 + Number(m[2]) };
    }
    m = /^M(\d{1,2})$/.exec(t);
    if (m && Number(m[1]) >= 1 && Number(m[1]) <= this.MAX_M) {
      return { texto: `M${Number(m[1])}`, offset: this.OFFSET_M + Number(m[1]) - 1 };
    }
    return null;
  },
};
