// Popula o banco com um salão de exemplo apontando para o simulador (tools/simulador-logo.js).
// Uso: npm run simulador   (em outro terminal)   e   npm run seed
const db = require('../src/db');
const config = require('../src/config');

async function main() {
  // pacote portátil: garante o banco embutido no ar (reutiliza se o DashMonitor já estiver rodando)
  if (config.dbEmbutido) db.conectar(await require('../src/pg-embutido').iniciar());
  await db.migrar();
  const { rows: existe } = await db.query("SELECT id FROM saloes WHERE nome = 'Salão de Assembleias (demonstração)'");
  if (existe.length) {
    console.log('Dados de demonstração já existem.');
    return;
  }
  const host = process.env.SIM_HOST || '127.0.0.1';
  await db.transacao(async (cx) => {
    const { rows: [s] } = await cx.query(
      "INSERT INTO saloes (nome, endereco) VALUES ('Salão de Assembleias (demonstração)', 'Endereço de exemplo') RETURNING id");
    const edificios = [
      ['Guarita', 'guarita', [
        ['I', 1, 'Presença portão principal', 'presenca', 'nunca', 'Presença detectada', 'Sem presença', 20, 78],
        ['I', 2, 'Portão principal', 'porta', 'nunca', 'Aberto', 'Fechado', 26, 80],
        ['Q', 1, 'Sirene guarita', 'sirene', 'nunca', 'Tocando', 'Silenciosa', 17, 70, true],
        ['Q', 2, 'Iluminação externa', 'iluminacao', 'nunca', 'Acesa', 'Apagada', 30, 70, true],
      ], 22, 74],
      ['Auditório', 'auditorio', [
        ['I', 1, 'Presença palco', 'presenca', 'nunca', 'Presença detectada', 'Sem presença', 52, 38],
        ['I', 4, 'Falha ar-condicionado', 'alarme', 'ligado', 'Falha', 'Normal', 60, 30],
        ['Q', 1, 'Exaustor', 'motor', 'nunca', 'Em funcionamento', 'Parado', 44, 30, true],
      ], 50, 45],
      ["Caixa d'água", 'caixa_agua', [
        ['I', 3, 'Nível mínimo', 'nivel', 'desligado', 'Nível OK', 'Nível baixo', 82, 22],
        ['I', 5, 'Nível máximo', 'nivel', 'nunca', 'Cheia', 'Enchendo', 86, 16],
        ['Q', 1, 'Bomba de recalque', 'bomba', 'nunca', 'Ligada', 'Desligada', 78, 28, true],
      ], 82, 26],
    ];
    let porta = Number(process.env.SIM_PORTA || 5020);
    for (const [nome, tipo, pontos, mx, my] of edificios) {
      const { rows: [e] } = await cx.query('INSERT INTO edificios (salao_id, nome, tipo) VALUES ($1,$2,$3) RETURNING id', [s.id, nome, tipo]);
      const { rows: [d] } = await cx.query(
        `INSERT INTO dispositivos (edificio_id, nome, ip, porta, mapa_x, mapa_y) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [e.id, `LOGO ${nome}`, host, porta++, mx, my]);
      for (const t of ['I', 'Q']) {
        for (let n = 1; n <= (t === 'I' ? 8 : 4); n++) {
          const p = pontos.find((x) => x[0] === t && x[1] === n);
          await cx.query(
            `INSERT INTO pontos (dispositivo_id, tipo_io, numero, nome, categoria, monitorar, alarme_quando, texto_ligado, texto_desligado, mapa_x, mapa_y, permite_comando)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
            p ? [d.id, t, n, p[2], p[3], true, p[4], p[5], p[6], p[7], p[8], !!p[9]]
              : [d.id, t, n, null, 'generico', false, 'nunca', 'Ligado', 'Desligado', null, null, false]);
        }
      }
      // entradas analógicas de exemplo (ganho/offset como no bloco do LOGO!Soft Comfort)
      const analogicas = {
        Guarita: [[1, 'Temperatura do boiler', 'temperatura', 0.12, -20, '°C', 45, null, 2, 24, 76]],
        // 3 células da caixa d'água (AI1, AI3, AI4), como no programa real; juntas formam o grupo de gráficos abaixo
        "Caixa d'água": [
          [1, 'Célula C1', 'nivel', 0.2, -63, 'm³', 112, 47, 2, 80, 20],
          [3, 'Célula C2', 'nivel', 0.53, -311, 'm³', 47, 23, 2, 82, 22],
          [4, 'Célula C3', 'nivel', 0.2, -56, 'm³', 71, 31, 2, 84, 24],
        ],
      }[nome] || [];
      for (const [n, nomeAI, cat, ganho, offset, unidade, alto, baixo, histerese, ax, ay] of analogicas) {
        await cx.query(
          `INSERT INTO pontos (dispositivo_id, tipo_io, numero, nome, categoria, monitorar, ganho, offset_valor, unidade, casas,
                               alarme_alto, alarme_baixo, histerese, mapa_x, mapa_y)
           VALUES ($1,'AI',$2,$3,$4,TRUE,$5,$6,$7,1,$8,$9,$10,$11,$12)`,
          [d.id, n, nomeAI, cat, ganho, offset, unidade, alto, baixo, histerese, ax, ay]);
      }
      if (nome === "Caixa d'água") {
        // grupo de gráficos: card duplo na Tela do mapa com as 3 células empilhadas
        const { rows: [g] } = await cx.query(
          "INSERT INTO grupos_grafico (dispositivo_id, nome, tipo, card_posicao) VALUES ($1, $2, 'caixa_dagua', 0) RETURNING id",
          [d.id, "Caixa d'água"]);
        await cx.query("UPDATE pontos SET grupo_id = $1, grupo_ordem = CASE numero WHEN 1 THEN 0 WHEN 3 THEN 1 ELSE 2 END WHERE dispositivo_id = $2 AND tipo_io = 'AI'", [g.id, d.id]);
      }
    }
  });
  console.log('Dados de demonstração criados. Carregue uma imagem do terreno na tela Mapa.');
}

main().catch((e) => { console.error(e); process.exitCode = 1; }).finally(() => db.encerrar());
