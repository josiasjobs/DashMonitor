#!/usr/bin/env node
// Cliente de teste do vídeo: node tools/teste/cliente-camera.js <porta> <id da câmera> [cookie "nome=valor"]
// Imprime "quadro <bytes>" para cada JPEG e o JSON das mensagens de estado, por 5 s.
const WebSocket = require('ws');
const [porta, id, cookie] = process.argv.slice(2);
const ws = new WebSocket(`ws://127.0.0.1:${porta}/ws/camera/${id}`, { headers: cookie ? { Cookie: cookie } : {} });
ws.on('message', (dado, binario) => console.log(binario ? `quadro ${dado.length} bytes` : String(dado)));
ws.on('close', (codigo, motivo) => { console.log(`fechado ${codigo} ${motivo}`); process.exit(0); });
ws.on('error', (e) => { console.log(`erro: ${e.message}`); process.exit(1); });
setTimeout(() => { ws.close(); }, Number(process.env.DURACAO_MS) || 5000);
