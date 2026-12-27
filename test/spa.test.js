const test = require('node:test');
const assert = require('node:assert');
const path = require('path');
const express = require('express');
const spa = require('../src/spa');

const PUBLICO = path.join(__dirname, '..', 'public');

async function pedir(t, caminho, metodo = 'GET') {
  const app = express();
  app.use(express.static(PUBLICO));
  app.use(spa(PUBLICO));
  const s = app.listen(0, '127.0.0.1');
  await new Promise((ok) => s.once('listening', ok));
  t.after(() => s.close());
  const res = await fetch(`http://127.0.0.1:${s.address().port}${caminho}`, { method: metodo });
  return { status: res.status, corpo: await res.text() };
}

test('spa: abrir o endereço de uma tela devolve a aplicação', async (t) => {
  for (const caminho of ['/geral', '/painel', '/mon/painel/3', '/mon/cameras']) {
    const r = await pedir(t, caminho);
    assert.strictEqual(r.status, 200, caminho);
    assert.match(r.corpo, /<title>DASHMONITOR/);
  }
});

test('spa: API, uploads, arquivos inexistentes e POST continuam 404', async (t) => {
  for (const [caminho, metodo] of [['/api/nada'], ['/uploads/nada'], ['/js/nada.js'], ['/painel', 'POST']]) {
    assert.strictEqual((await pedir(t, caminho, metodo)).status, 404, caminho);
  }
});
