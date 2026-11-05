// Serviço de aquisição: mantém uma conexão Modbus TCP por CLP LOGO!, lê I1..I8 e Q1..Q4
// periodicamente, grava mudanças de status no PostgreSQL e notifica a dashboard (WebSocket).
const ModbusRTU = require('modbus-serial');
const db = require('../db');
const config = require('../config');
const LOGO = require('./logo');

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
      const { entradas, saidas } = await this.exclusivo(async () => {
        await this.conectar();
        return LOGO.lerTudo(this.client, this.d.expansoes);
      });
      this.falhas = 0;
      await this.servico.registrarLeitura(this.d, entradas, saidas, !this.online);
      this.online = true;
      this.agendar(this.d.intervalo_ms);
    } catch (err) {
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

  async escreverSaida(numero, valor) {
    return this.exclusivo(async () => {
      await this.conectar();
      await this.client.writeCoil(LOGO.offsetSaida(numero), !!valor);
    });
  }
}

class ServicoModbus {
  constructor(notificar) {
    this.notificar = notificar; // (tipo, dados) => void
    this.coletores = new Map();
  }

  async iniciar() {
    await this.recarregar();
  }

  /** Relê a configuração do banco e (re)cria os coletores. Chamado após qualquer alteração. */
  async recarregar() {
    const { rows } = await db.query(
      'SELECT id, nome, host(ip) AS ip, porta, unit_id, intervalo_ms, expansoes, ativo, online FROM dispositivos'
    );
    const ids = new Set();
    for (const d of rows) {
      if (!d.ativo) continue;
      ids.add(d.id);
      const atual = this.coletores.get(d.id);
      const mudou = !atual || ['ip', 'porta', 'unit_id', 'intervalo_ms', 'expansoes'].some((k) => atual.d[k] !== d[k]);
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
    // Dispositivos desativados não devem aparecer como online
    await db.query('UPDATE dispositivos SET online = FALSE WHERE NOT ativo AND online');
  }

  parar() {
    for (const c of this.coletores.values()) c.parar();
    this.coletores.clear();
  }

  async registrarLeitura(d, entradas, saidas, voltouOnline) {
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
      for (const p of pontos) {
        const bruto = p.tipo_io === 'I' ? entradas[p.numero - 1] : saidas[p.numero - 1];
        if (bruto === undefined) continue;
        const valor = p.inverter ? !bruto : !!bruto;
        const emAlarme = (p.alarme_quando === 'ligado' && valor) || (p.alarme_quando === 'desligado' && !valor);
        if (p.valor === valor && p.em_alarme === emAlarme) continue;

        await cx.query(
          'UPDATE pontos SET valor = $2, em_alarme = $3, atualizado_em = now() WHERE id = $1',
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
        mudancas.push({ id: p.id, dispositivo_id: d.id, valor, em_alarme: emAlarme, tipo_evento: tipo });
      }
      return mudancas;
    });

    if (voltouOnline) this.notificar('dispositivo', { id: d.id, online: true, ultimo_erro: null });
    if (alterados.length) this.notificar('pontos', alterados);
    if (voltouOnline || alterados.length) this.notificar('eventos', {});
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

  async comandarSaida(dispositivoId, numero, valor) {
    const c = this.coletores.get(Number(dispositivoId));
    if (!c) throw new Error('Dispositivo inativo ou não encontrado');
    await c.escreverSaida(numero, valor);
    // força uma leitura imediata para refletir o novo estado
    c.agendar(50);
  }
}

module.exports = { ServicoModbus };
