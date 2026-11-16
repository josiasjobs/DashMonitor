// Funções puras das câmeras IP: montagem da URL RTSP, argumentos do ffmpeg e separação dos quadros JPEG.

const INICIO = Buffer.from([0xff, 0xd8]); // SOI
const FIM = Buffer.from([0xff, 0xd9]);    // EOI
const PENDENTE_MAX = 5 * 1024 * 1024;

/** URL RTSP com usuário/senha embutidos (codificados). Só deve existir dentro do processo do servidor. */
function urlComCredenciais(url, usuario, senha) {
  if (!usuario) return url;
  const cred = encodeURIComponent(usuario) + (senha ? `:${encodeURIComponent(senha)}` : '');
  return url.replace(/^(rtsps?:\/\/)/i, `$1${cred}@`);
}

/** Troca a senha (crua e codificada) por *** — para logs. */
function mascarar(texto, senha) {
  if (!senha) return texto;
  return String(texto).split(encodeURIComponent(senha)).join('***').split(senha).join('***');
}

/** Argumentos do ffmpeg: RTSP (TCP) -> sequência de JPEGs no stdout, 10 quadros/s, até 480 linhas, sem áudio. */
function argumentosFfmpeg(urlCompleta) {
  return [
    '-nostdin', '-loglevel', 'error',
    '-rtsp_transport', 'tcp',
    '-timeout', '10000000', // 10 s sem dados do RTSP (µs): câmera/rede travada faz o ffmpeg sair
    '-i', urlCompleta,
    '-an',
    '-vf', "fps=10,scale=-2:'min(480,ih)'",
    '-c:v', 'mjpeg', '-q:v', '7',
    '-f', 'image2pipe', 'pipe:1',
  ];
}

/** Recebe os pedaços do stdout do ffmpeg e entrega cada JPEG completo (FFD8 ... FFD9). */
class SeparadorJpeg {
  constructor(aoQuadro) {
    this.aoQuadro = aoQuadro;
    this.pendente = Buffer.alloc(0);
  }

  escrever(pedaco) {
    this.pendente = this.pendente.length ? Buffer.concat([this.pendente, pedaco]) : pedaco;
    for (;;) {
      const ini = this.pendente.indexOf(INICIO);
      if (ini < 0) {
        // guarda só um eventual FF final (início de marcador cortado)
        this.pendente = this.pendente.at(-1) === 0xff ? this.pendente.subarray(-1) : Buffer.alloc(0);
        return;
      }
      const fim = this.pendente.indexOf(FIM, ini + 2);
      if (fim < 0) {
        this.pendente = this.pendente.subarray(ini);
        if (this.pendente.length > PENDENTE_MAX) this.pendente = Buffer.alloc(0);
        return;
      }
      this.aoQuadro(Buffer.from(this.pendente.subarray(ini, fim + 2)));
      this.pendente = this.pendente.subarray(fim + 2);
    }
  }
}

module.exports = { urlComCredenciais, mascarar, argumentosFfmpeg, SeparadorJpeg };
