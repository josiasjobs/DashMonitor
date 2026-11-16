#!/usr/bin/env node
// ffmpeg de mentira para testes: imprime um "JPEG" mínimo (FFD8 <contador> FFD9) a cada 50 ms.
// FALSO_MODO=sair: escreve os próprios argumentos no stderr e termina com código 1 (câmera fora do ar).
if (process.env.FALSO_MODO === 'sair') {
  process.stderr.write(`falha ao abrir ${process.argv.slice(2).join(' ')}\n`);
  process.exit(1);
}
// FALSO_MODO=mudo: fica vivo sem mandar nada (câmera/rede travada com o TCP ainda aberto)
if (process.env.FALSO_MODO === 'mudo') setInterval(() => {}, 1000);
else {
let n = 0;
const quadro = () => process.stdout.write(Buffer.from([0xff, 0xd8, n++ & 0x7f, 0xff, 0xd9]));
quadro();
setInterval(quadro, 50);
process.stdout.on('error', () => process.exit(0));
}
