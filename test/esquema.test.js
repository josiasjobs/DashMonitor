const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');

test('schema tem as tabelas de câmeras', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const trecho of [
    'CREATE TABLE IF NOT EXISTS cameras',
    'CREATE TABLE IF NOT EXISTS camera_gatilhos',
    "CHECK (canto IN ('se', 'sd', 'ie', 'id'))",
    "CHECK (tamanho IN ('p', 'm', 'g'))",
    'CHECK (manter_s BETWEEN 0 AND 300)',
    'DEFERRABLE INITIALLY DEFERRED',
    "ADD COLUMN IF NOT EXISTS quando TEXT NOT NULL DEFAULT 'ligado' CHECK (quando IN ('ligado', 'desligado'))", // trocar pontos entre gatilhos da mesma câmera na mesma transação
  ]) assert.ok(sql.includes(trecho), `faltou: ${trecho}`);
});

test('schema tem os pontos analógicos', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const trecho of [
    "CHECK (tipo_io IN ('I', 'Q', 'AI'))",
    'ADD COLUMN IF NOT EXISTS ganho DOUBLE PRECISION',
    'ADD COLUMN IF NOT EXISTS valor_num DOUBLE PRECISION',
    'CREATE TABLE IF NOT EXISTS amostras',
    'idx_amostras_ponto',
  ]) assert.ok(sql.includes(trecho), `faltou: ${trecho}`);
});

test('LOGO.lerAnalogicas lê input registers e converte para int16', async () => {
  const LOGO = require('../src/modbus/logo');
  let pedido;
  const cliente = { readInputRegisters: async (offset, qtd) => { pedido = [offset, qtd]; return { data: [500, 65535] }; } };
  assert.deepStrictEqual(await LOGO.lerAnalogicas(cliente, 2), [500, -1]);
  assert.deepStrictEqual(pedido, [LOGO.OFFSET_AI, 2]);
  assert.strictEqual(LOGO.MAX_AI, 8);
});

test('schema tem os grupos de gráficos e cards de 0 a 9', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const trecho of [
    'CREATE TABLE IF NOT EXISTS grupos_grafico',
    "CHECK (tipo IN ('caixa_dagua', 'temperatura', 'generico'))",
    'ADD COLUMN IF NOT EXISTS grupo_id',
    'ADD COLUMN IF NOT EXISTS grupo_ordem',
    'card_posicao SMALLINT CHECK (card_posicao BETWEEN 0 AND 9)',
    'pontos_card_posicao_check',
  ]) assert.ok(sql.includes(trecho), `faltou: ${trecho}`);
});

test('schema tem os grupos de câmeras', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const trecho of ['CREATE TABLE IF NOT EXISTS grupos_camera (', 'CREATE TABLE IF NOT EXISTS grupos_camera_itens']) {
    assert.ok(sql.includes(trecho), `faltou: ${trecho}`);
  }
});

test('schema tem a marca "card" e a arrumação por usuário', () => {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  for (const trecho of [
    'CREATE TABLE IF NOT EXISTS usuario_comandos',
    'CREATE TABLE IF NOT EXISTS usuario_layouts',
    'ADD COLUMN card BOOLEAN NOT NULL DEFAULT FALSE',
  ]) assert.ok(sql.includes(trecho), `faltou: ${trecho}`);
});
