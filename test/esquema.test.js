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
