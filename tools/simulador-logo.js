// Simulador de CLPs Siemens LOGO! 8 (servidor Modbus TCP) para testes sem hardware.
// Uso: node tools/simulador-logo.js [quantidade=3] [porta_inicial=5020]
// Cada CLP simulado escuta em 127.0.0.1:<porta_inicial + n>, com entradas I1..I8 que
// mudam aleatoriamente, entradas analógicas AI1..AI8 (senoide lenta), saídas Q1..Q4 e memória V / flags M que aceitam escrita (comandos da dashboard).
const ModbusRTU = require('modbus-serial');

const quantidade = Number(process.argv[2] || 3);
const portaInicial = Number(process.argv[3] || 5020);
const OFFSET_Q = 8192;

for (let n = 0; n < quantidade; n++) {
  const estado = { I: Array(24).fill(false), Q: Array(20).fill(false) };
  estado.I[2] = true; // ex.: sensor de nível normalmente ativo

  const outros = new Map(); // memória V (offset 0..6807) e flags M (8256..8319): comandos de rede (NI)
  const nomeCoil = (addr) => (addr >= 8256 ? `M${addr - 8256 + 1}` : `V${Math.floor(addr / 8)}.${addr % 8}`);

  const vetor = {
    getDiscreteInput: (addr) => estado.I[addr] ?? false,
    getCoil: (addr) => (addr >= OFFSET_Q && addr < OFFSET_Q + 20 ? estado.Q[addr - OFFSET_Q] ?? false : outros.get(addr) ?? false),
    setCoil: (addr, valor) => {
      if (addr >= OFFSET_Q && addr < OFFSET_Q + 20) {
        estado.Q[addr - OFFSET_Q] = !!valor;
        console.log(`[LOGO sim ${n + 1}] Q${addr - OFFSET_Q + 1} = ${valor ? 1 : 0}`);
      } else {
        outros.set(addr, !!valor);
        console.log(`[LOGO sim ${n + 1}] ${nomeCoil(addr)} = ${valor ? 1 : 0}`);
      }
    },
    // AI1..AI8 (input registers 0..7): valor bruto 0–1000 (0–10 V) que oscila devagar (período ~2 min) com um pouco de ruído
    getInputRegister: (addr) => (addr >= 0 && addr < 8
      ? Math.round(500 + 400 * Math.sin((Date.now() / 120000) * 2 * Math.PI + n + addr) + (Math.random() - 0.5) * 10)
      : 0),
    getHoldingRegister: () => 0,
    setRegister: () => {},
  };

  const porta = portaInicial + n;
  const srv = new ModbusRTU.ServerTCP(vetor, { host: '0.0.0.0', port: porta, unitID: 255, debug: false });
  srv.on('socketError', (e) => console.error('erro socket', e.message));
  console.log(`[LOGO sim ${n + 1}] Modbus TCP em 0.0.0.0:${porta}`);

  // Variação aleatória das entradas (presença, porta, nível...)
  setInterval(() => {
    const i = Math.floor(Math.random() * 8);
    estado.I[i] = !estado.I[i];
  }, 4000 + Math.random() * 4000);
}
