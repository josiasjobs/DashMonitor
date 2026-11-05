const fs = require('fs');
const path = require('path');
const { Pool } = require('pg');
const config = require('./config');

let pool = null;

/** Abre o pool de conexões (chamado após o banco embutido, se houver, estar no ar). */
function conectar(url = config.databaseUrl) {
  pool = new Pool({ connectionString: url });
  pool.on('error', (e) => console.error('[db]', e.message));
  return pool;
}

function obterPool() {
  if (!pool) conectar();
  return pool;
}

async function migrar() {
  const sql = fs.readFileSync(path.join(__dirname, '..', 'db', 'schema.sql'), 'utf8');
  await obterPool().query(sql);
}

module.exports = {
  conectar,
  migrar,
  get pool() { return obterPool(); },
  query: (text, params) => obterPool().query(text, params),
  async encerrar() { if (pool) await pool.end(); pool = null; },
  async transacao(fn) {
    const client = await obterPool().connect();
    try {
      await client.query('BEGIN');
      const r = await fn(client);
      await client.query('COMMIT');
      return r;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  },
};
