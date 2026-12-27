// Contas puras (sem DOM) do giro + recorte da imagem do mapa: usadas para desenhar e para os marcadores acompanharem.
// Ângulo em graus, sentido horário. Recorte em % da imagem já girada.

export function dimensoesGiradas(largura, altura, angulo) {
  const rad = (angulo * Math.PI) / 180;
  const c = Math.abs(Math.cos(rad));
  const s = Math.abs(Math.sin(rad));
  return { largura: Math.round(largura * c + altura * s), altura: Math.round(largura * s + altura * c) };
}

/** Leva um ponto (em % da imagem original) para a imagem girada e recortada. `fora`: caiu na parte cortada. */
export function transformarPonto({ x, y }, { largura, altura, angulo, recorte }) {
  const rad = (angulo * Math.PI) / 180;
  const nova = dimensoesGiradas(largura, altura, angulo);
  const dx = (x / 100 - 0.5) * largura;
  const dy = (y / 100 - 0.5) * altura;
  const gx = ((dx * Math.cos(rad) - dy * Math.sin(rad)) / nova.largura + 0.5) * 100;
  const gy = ((dx * Math.sin(rad) + dy * Math.cos(rad)) / nova.altura + 0.5) * 100;
  const nx = ((gx - recorte.x) / recorte.w) * 100;
  const ny = ((gy - recorte.y) / recorte.h) * 100;
  const limitar = (v) => +Math.min(100, Math.max(0, v)).toFixed(3);
  const fora = [nx, ny].some((v) => v < -0.05 || v > 100.05);
  return { x: limitar(nx), y: limitar(ny), fora };
}
