# FUNCTIONS

Funções planejadas/ideias do DashMonitor, com uma breve descrição de como implementar cada uma.

---

## Chamada do videoporteiro aciona a câmera (Listener SIP leve)

**Objetivo:** quando alguém toca o videoporteiro Intelbras **XPE 3200 PLUS IP**, o DashMonitor detecta a
chamada e abre a câmera dele (RTSP, que já existe em `src/cameras/`) na tela, como um gatilho.

**Ideia:** o porteiro é um cliente SIP; ao tocar, ele envia um `INVITE`. O DashMonitor roda um listener SIP
mínimo que só **recebe o INVITE, recusa a chamada e dispara o evento**. Não trata áudio nem vídeo (o vídeo
continua vindo do RTSP).

### Como fazer

1. **Porteiro (interface web, aba SIP/Interfone):** configurar o destino da chamada como o IP do servidor
   do DashMonitor (discagem por IP direto, porta 5060) ou uma conta SIP apontando para ele.
   Se o porteiro estiver registrado numa central Grandstream UCM, criar na UCM uma rota/ramal que encaminhe
   a chamada ao IP do DashMonitor, ou usar a 2ª conta SIP do porteiro para discar direto.
2. **Listener (`src/porteiro/sip.js`, novo):** usar o módulo `dgram` do Node (UDP, porta `PORTEIRO_SIP_PORT`,
   padrão 5060). Sem dependência nova, nada de rede externa (o sistema é offline).
   - Ler a primeira linha da mensagem; se for `INVITE`, extrair `Call-ID`, `From`, `Via`, `To` e `CSeq`.
   - Responder `100 Trying` e em seguida `486 Busy Here` (ou `603 Decline`) copiando `Via`, `From`, `Call-ID`,
     `CSeq` e acrescentando `tag` no `To`. Isso encerra a chamada sem tocar nada.
   - Responder `200 OK` a `OPTIONS` (keep-alive) e ignorar o resto. Se o porteiro enviar `REGISTER`,
     responder `200 OK`.
   - **Deduplicar** por `Call-ID`: o porteiro retransmite o INVITE até receber resposta, então só um evento
     por chamada (ex.: janela de ~30 s).
   - Aceitar apenas o IP do porteiro (`PORTEIRO_SIP_IP`) e descartar o resto.
3. **Evento:** ao detectar a chamada, gravar em `eventos` (histórico) e chamar `notificar('porteiro', { camera_id })`
   por WebSocket, no padrão das demais mensagens (`pontos`, `config`...).
4. **Cadastro:** associar o porteiro a uma câmera existente (campo novo em `cameras`, por exemplo
   `porteiro_ip`), mudando `db/schema.sql` de forma idempotente (`ADD COLUMN IF NOT EXISTS`).
5. **Frontend:** tratar a mensagem `porteiro` no `app.js` reaproveitando a lógica de `gatilhos.js`:
   abrir a câmera na Tela do mapa por `manter_s` segundos. Depois de mudar câmeras,
   `cameras.recarregar(id)` e `notificar('config', {})`.
6. **Subir junto com o servidor** em `src/server.js`, ativado só se `PORTEIRO_SIP_ATIVO=true` no `.env`
   (documentar em `.env.example` e no `README.md`).

### Cuidados

- Firewall: liberar UDP 5060 de entrada no servidor, só para o IP do porteiro.
- Se a porta 5060 estiver ocupada (outro softphone/PBX na máquina), usar outra porta e ajustar no porteiro.
- Testar sem o equipamento: `tools/` com um script que envia um INVITE UDP de exemplo, e teste `node:test`
  do parser (INVITE, retransmissão, OPTIONS, mensagem inválida).
- Não confirmado: formato exato do INVITE enviado pelo XPE 3200 PLUS IP (capturar com `tcpdump -A udp port 5060`
  ou Wireshark no primeiro teste e ajustar o parser).
- O firmware do PLUS IP (fev/2026) não aceita mais abrir a porta por DTMF/API/botoeira; esta função só
  **detecta a chamada**, não abre a fechadura.
