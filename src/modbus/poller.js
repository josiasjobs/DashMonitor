// Serviço de aquisição: mantém uma conexão Modbus TCP por CLP LOGO!, lê I1..I8 e Q1..Q4
// periodicamente, grava mudanças de status no PostgreSQL e notifica a dashboard (WebSocket).
const ModbusRTU = require('modbus-serial');
const db = require('../db');
const config = require('../config');
const LOGO = require('./logo');
const { foraDoHorario } = require('../horario');
const analogico = require('../analogico');

class ColetorDispositivo {
  constructor(servico, dispositivo) {
    this.servico = servico;
    this.d = dispositivo;
    this.client = new ModbusRTU();
    this.timer = null;
    this.parado = false;
    this.falhas = 0;
    this.online = dispositivo.online;
    this.ocupado = Promise.resolve();
    this.pulsos = new Map(); // coils com pulso em andamento: offset -> { ligado, rotulo }
  }

  iniciar() {
    this.agendar(0);
  }

  parar() {
    this.parado = true;
    clearTimeout(this.timer);
    try { this.client.close(() => {}); } catch { /* ignora */ }
  }

  agendar(ms) {
    if (this.parado) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.ciclo(), ms);
  }

  /** Serializa operações Modbus (leitura cíclica e comandos) na mesma conexão. */
  exclusivo(fn) {
    const p = this.ocupado.then(fn, fn);
    this.ocupado = p.catch(() => {});
    return p;
  }

  async conectar() {
    if (this.client.isOpen) return;
    await this.client.connectTCP(this.d.ip, { port: this.d.porta });
    this.client.setID(this.d.unit_id);
    this.client.setTimeout(config.modbusTimeoutMs);
  }

  async ciclo() {
    if (this.parado) return;
    try {
      const { entradas, saidas, analogicas } = await this.exclusivo(async () => {
        await this.conectar();
        const leitura = await LOGO.lerTudo(this.client, this.d.expansoes);
        // entradas analógicas só são lidas se o CLP tem algum ponto AI monitorado (mesma conexão, mesmo ciclo)
        const analogicas = this.d.qtd_ai > 0 ? await LOGO.lerAnalogicas(this.client, this.d.qtd_ai) : [];
        return { ...leitura, analogicas };
      });
      if (this.parado) return; // parado durante a leitura (CLP/salão desativado): não grava nada
      this.falhas = 0;
      await this.servico.registrarLeitura(this.d, entradas, saidas, analogicas, !this.online);
      this.online = true;
      this.agendar(this.d.intervalo_ms);
    } catch (err) {
      if (this.parado) return;
      this.falhas++;
      try { this.client.close(() => {}); } catch { /* ignora */ }
      this.client = new ModbusRTU();
      if (this.falhas >= config.modbusFalhasOffline && this.online !== false) {
        this.online = false;
        await this.servico.registrarFalha(this.d, err).catch((e) => console.error('[modbus]', e.message));
      } else if (this.falhas >= config.modbusFalhasOffline) {
        await db.query('UPDATE dispositivos SET ultimo_erro = $2 WHERE id = $1', [this.d.id, err.message]).catch(() => {});
      }
      // backoff progressivo até 30 s enquanto estiver sem comunicação
      const espera = Math.min(this.d.intervalo_ms * Math.max(1, this.falhas), 30000);
      this.agendar(espera);
    }
  }

  /** Leitura avulsa pela conexão do coletor (o LOGO! pode atender só um cliente Modbus por vez). */
  async lerAvulso(unitId, expansoes) {
    return this.exclusivo(async () => {
      await this.conectar();
      this.client.setID(unitId);
      try {
        return await LOGO.lerTudo(this.client, expansoes);
      } finally {
        this.client.setID(this.d.unit_id);
      }
    });
  }

  async escreverSaida(numero, valor) {
    return this.escreverCoil(LOGO.offsetSaida(numero), valor);
  }

  /** Escreve um coil qualquer: saída Q, bit de memória V (entrada de rede NI) ou flag M. */
  async escreverCoil(offset, valor) {
    return this.exclusivo(async () => {
      await this.conectar();
      await this.client.writeCoil(offset, !!valor);
    });
  }

  /**
   * Pulso num coil: escreve `ligado` e, após `ms`, o valor oposto. O desligamento é tentado até 5 vezes
   * e acontece mesmo se o coletor for parado no meio do pulso. `aoTerminar(err)` é chamado no fim.
   * `rotulo` (ex.: "Q1", "V0.0") só aparece nas mensagens.
   */
  async pulsar(offset, ligado, ms, rotulo, aoTerminar = () => {}) {
    if (this.pulsos.has(offset)) throw new Error(`Já há um pulso em andamento em ${rotulo}`);
    this.pulsos.set(offset, { ligado, rotulo });
    try {
      await this.escreverCoil(offset, ligado);
    } catch (e) {
      this.pulsos.delete(offset);
      throw e;
    }
    this.agendar(50); // reflete o acionamento na tela
    setTimeout(async () => {
      let erro = null;
      for (let tentativa = 1; tentativa <= 5; tentativa++) {
        // se este coletor foi substituído (CLP editado), desliga pela conexão do coletor novo:
        // o LOGO! pode não responder a uma 2ª conexão
        const alvo = (this.parado && this.servico.coletores.get(this.d.id)) || this;
        try {
          await alvo.escreverCoil(offset, !ligado);
          erro = null;
          break;
        } catch (e) {
          erro = e;
          try { alvo.client.close(() => {}); } catch { /* ignora */ }
          alvo.client = new ModbusRTU();
          await new Promise((r) => setTimeout(r, 500));
        }
      }
      this.pulsos.delete(offset);
      if (this.parado) { try { this.client.close(() => {}); } catch { /* ignora */ } } // coletor parado: fecha a conexão aberta só para desligar
      else this.agendar(50);
      aoTerminar(erro);
    }, ms);
  }
}

class ServicoModbus {
  constructor(notificar) {
    this.notificar = notificar; // (tipo, dados) => void
    this.coletores = new Map();
    this.ultimaAmostra = new Map(); // pontoId -> instante (ms) da última amostra de histórico gravada
    this.limpeza = null;
  }

  async iniciar() {
    await this.recarregar();
    // histórico dos analógicos: apaga amostras além da retenção (a cada 6 h; o 1º passe é logo no início)
    const limpar = () => db.query(
      'DELETE FROM amostras WHERE criado_em < now() - make_interval(days => $1)', [config.amostraRetencaoDias]
    ).catch((e) => console.error('[modbus] limpeza do histórico:', e.message));
    limpar();
    this.limpeza = setInterval(limpar, 6 * 3600 * 1000);
    this.limpeza.unref();
  }

  /** Relê a configuração do banco e (re)cria os coletores. Chamado após qualquer alteração. */
  async recarregar() {
    // um CLP só é coletado se ele e o salão dele estiverem ativos
    const { rows } = await db.query(
      `SELECT d.id, d.nome, host(d.ip) AS ip, d.porta, d.unit_id, d.intervalo_ms, d.expansoes, d.online,
              d.ativo AND s.ativo AS ativo,
              COALESCE((SELECT MAX(p.numero) FROM pontos p
                         WHERE p.dispositivo_id = d.id AND p.tipo_io = 'AI' AND p.monitorar), 0)::int AS qtd_ai
         FROM dispositivos d JOIN edificios e ON e.id = d.edificio_id JOIN saloes s ON s.id = e.salao_id`
    );
    const ids = new Set();
    for (const d of rows) {
      if (!d.ativo) continue;
      ids.add(d.id);
      const atual = this.coletores.get(d.id);
      const mudou = !atual || ['ip', 'porta', 'unit_id', 'intervalo_ms', 'expansoes', 'qtd_ai'].some((k) => atual.d[k] !== d[k]);
      if (mudou) {
        if (atual) atual.parar();
        const c = new ColetorDispositivo(this, d);
        this.coletores.set(d.id, c);
        c.iniciar();
      } else {
        atual.d.nome = d.nome;
      }
    }
    for (const [id, c] of this.coletores) {
      if (!ids.has(id)) {
        c.parar();
        this.coletores.delete(id);
      }
    }
    // Dispositivos desativados (ou de salão desativado) não devem aparecer como online
    await db.query(
      `UPDATE dispositivos d SET online = FALSE FROM edificios e, saloes s
        WHERE e.id = d.edificio_id AND s.id = e.salao_id AND d.online AND NOT (d.ativo AND s.ativo)`
    );
  }

  parar() {
    clearInterval(this.limpeza);
    for (const c of this.coletores.values()) c.parar();
    this.coletores.clear();
  }

  /** No encerramento do servidor: desliga já as saídas com pulso em andamento (senão ficariam ligadas). */
  async desligarPulsos() {
    const tarefas = [];
    for (const c of this.coletores.values()) {
      for (const [offset, { ligado, rotulo }] of c.pulsos) {
        tarefas.push(c.escreverCoil(offset, !ligado)
          .then(() => console.log(`[modbus] ${c.d.nome}: pulso de ${rotulo} encerrado no desligamento`))
          .catch((e) => console.error(`[modbus] ${c.d.nome}: falha ao desligar ${rotulo}: ${e.message}`)));
      }
    }
    await Promise.all(tarefas);
  }

  async registrarLeitura(d, entradas, saidas, analogicas, voltouOnline) {
    const alterados = await db.transacao(async (cx) => {
      await cx.query(
        'UPDATE dispositivos SET online = TRUE, ultimo_contato = now(), ultimo_erro = NULL WHERE id = $1',
        [d.id]
      );
      if (voltouOnline) {
        await cx.query(
          "INSERT INTO eventos (dispositivo_id, tipo, mensagem) VALUES ($1, 'online', $2)",
          [d.id, `${d.nome}: comunicação estabelecida`]
        );
      }
      const { rows: pontos } = await cx.query(
        'SELECT * FROM pontos WHERE dispositivo_id = $1 AND monitorar',
        [d.id]
      );
      const mudancas = [];
      const agora = new Date();
      for (const p of pontos) {
        if (p.tipo_io === 'AI') {
          await this.registrarAnalogico(cx, d, p, analogicas[p.numero - 1], agora, mudancas);
          continue;
        }
        // programação de horário: fora das faixas o ponto fica inativo (sem status, alarme ou eventos)
        if (foraDoHorario(p, agora)) {
          if (!p.fora_horario || p.valor !== null || p.em_alarme) {
            await cx.query(
              'UPDATE pontos SET fora_horario = TRUE, valor = NULL, em_alarme = FALSE, atualizado_em = now() WHERE id = $1',
              [p.id]
            );
            mudancas.push({ id: p.id, dispositivo_id: d.id, valor: null, em_alarme: false, fora_horario: true, tipo_evento: 'horario' });
          }
          continue;
        }
        const bruto = p.tipo_io === 'I' ? entradas[p.numero - 1] : saidas[p.numero - 1];
        if (bruto === undefined) continue;
        const valor = p.inverter ? !bruto : !!bruto;
        const emAlarme = (p.alarme_quando === 'ligado' && valor) || (p.alarme_quando === 'desligado' && !valor);
        if (p.valor === valor && p.em_alarme === emAlarme && !p.fora_horario) continue;

        await cx.query(
          'UPDATE pontos SET valor = $2, em_alarme = $3, fora_horario = FALSE, atualizado_em = now() WHERE id = $1',
          [p.id, valor, emAlarme]
        );
        const rotulo = `${d.nome} · ${p.tipo_io}${p.numero}${p.nome ? ` (${p.nome})` : ''}`;
        const texto = valor ? p.texto_ligado : p.texto_desligado;
        let tipo = 'mudanca';
        if (emAlarme && !p.em_alarme) tipo = 'alarme';
        else if (!emAlarme && p.em_alarme) tipo = 'normalizado';
        // primeira leitura após cadastro não gera evento de mudança "falso"
        if (p.valor !== null || tipo === 'alarme') {
          await cx.query(
            'INSERT INTO eventos (dispositivo_id, ponto_id, tipo, valor, mensagem) VALUES ($1, $2, $3, $4, $5)',
            [d.id, p.id, tipo, valor, `${rotulo}: ${texto}${tipo === 'alarme' ? ' — ALARME' : ''}`]
          );
        }
        mudancas.push({ id: p.id, dispositivo_id: d.id, valor, em_alarme: emAlarme, fora_horario: false, tipo_evento: tipo });
      }
      return mudancas;
    });

    if (voltouOnline) this.notificar('dispositivo', { id: d.id, online: true, ultimo_erro: null });
    if (alterados.length) this.notificar('pontos', alterados);
    if (voltouOnline || alterados.length) this.notificar('eventos', {});
  }

  /**
   * Ponto analógico (AI): converte o registrador, avalia o alarme com histerese, grava status/evento só quando algo
   * mudou e uma amostra de histórico a cada `amostraIntervaloS`. Fora do horário o ponto fica sem valor nem amostra.
   */
  async registrarAnalogico(cx, d, p, registrador, agora, mudancas) {
    if (foraDoHorario(p, agora)) {
      if (!p.fora_horario || p.valor_num !== null || p.em_alarme) {
        await cx.query(
          `UPDATE pontos SET fora_horario = TRUE, valor_num = NULL, valor_bruto = NULL, em_alarme = FALSE,
                  atualizado_em = now() WHERE id = $1`, [p.id]);
        mudancas.push({ id: p.id, dispositivo_id: d.id, valor: null, valor_num: null, valor_bruto: null,
          em_alarme: false, fora_horario: true, tipo_evento: 'horario' });
      }
      return;
    }
    if (registrador === undefined) return;
    const r = analogico.avaliarLeitura(p, registrador);
    if (p.valor_num !== r.valor_num || p.em_alarme !== r.em_alarme || p.fora_horario) {
      await cx.query(
        `UPDATE pontos SET valor_num = $2, valor_bruto = $3, em_alarme = $4, fora_horario = FALSE, atualizado_em = now()
          WHERE id = $1`, [p.id, r.valor_num, r.valor_bruto, r.em_alarme]);
      // primeira leitura após cadastro não gera evento, a não ser que já nasça em alarme
      if (r.tipo && (p.valor_num !== null || r.tipo === 'alarme')) {
        const rotulo = `${d.nome} · AI${p.numero}${p.nome ? ` (${p.nome})` : ''}`;
        await cx.query(
          'INSERT INTO eventos (dispositivo_id, ponto_id, tipo, valor, mensagem) VALUES ($1, $2, $3, NULL, $4)',
          [d.id, p.id, r.tipo, analogico.mensagemEvento({ rotulo, ponto: p, valor: r.valor_num, tipo: r.tipo })]);
      }
      mudancas.push({ id: p.id, dispositivo_id: d.id, valor: null, valor_num: r.valor_num, valor_bruto: r.valor_bruto,
        em_alarme: r.em_alarme, fora_horario: false, tipo_evento: r.tipo || 'mudanca' });
    }
    if (agora.getTime() - (this.ultimaAmostra.get(p.id) ?? 0) >= config.amostraIntervaloS * 1000) {
      await cx.query('INSERT INTO amostras (ponto_id, valor) VALUES ($1, $2)', [p.id, r.valor_num]);
      this.ultimaAmostra.set(p.id, agora.getTime());
    }
  }

  async registrarFalha(d, err) {
    await db.query(
      'UPDATE dispositivos SET online = FALSE, ultimo_erro = $2 WHERE id = $1',
      [d.id, err.message]
    );
    await db.query(
      "INSERT INTO eventos (dispositivo_id, tipo, mensagem) VALUES ($1, 'offline', $2)",
      [d.id, `${d.nome}: sem comunicação (${err.message})`]
    );
    console.warn(`[modbus] ${d.nome} (${d.ip}) offline: ${err.message}`);
    this.notificar('dispositivo', { id: d.id, online: false, ultimo_erro: err.message });
    this.notificar('eventos', {});
  }

  /** Coletor que já mantém conexão com este IP/porta (null se nenhum). */
  coletorDoEndereco(ip, porta) {
    for (const c of this.coletores.values()) if (c.d.ip === ip && c.d.porta === porta) return c;
    return null;
  }

  coletorAtivo(dispositivoId) {
    const c = this.coletores.get(Number(dispositivoId));
    if (!c) throw new Error('Dispositivo inativo, salão com monitoramento desativado ou dispositivo não encontrado');
    return c;
  }

  async comandarSaida(dispositivoId, numero, valor) {
    const c = this.coletorAtivo(dispositivoId);
    await c.escreverSaida(numero, valor);
    // força uma leitura imediata para refletir o novo estado
    c.agendar(50);
  }

  /** Liga a saída e a desliga sozinha após `ms` (ver ColetorDispositivo.pulsar). */
  async pulsarSaida(dispositivoId, numero, ligado, ms, aoTerminar) {
    await this.coletorAtivo(dispositivoId).pulsar(LOGO.offsetSaida(numero), ligado, ms, `Q${numero}`, aoTerminar);
  }

  /** Comando de rede (NI ligada a bit V / flag M): escreve o valor mantido ou faz um pulso. */
  async comandarCoil(dispositivoId, offset, valor) {
    const c = this.coletorAtivo(dispositivoId);
    await c.escreverCoil(offset, valor);
  }

  async pulsarCoil(dispositivoId, offset, ms, rotulo, aoTerminar) {
    await this.coletorAtivo(dispositivoId).pulsar(offset, true, ms, rotulo, aoTerminar);
  }
}

module.exports = { ServicoModbus };
