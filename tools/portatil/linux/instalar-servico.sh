#!/bin/sh
# Instala o início automático (systemd). Uso: sudo ./instalar-servico.sh
set -e
. "$(dirname "$0")/sistema/ambiente.sh"
if [ "$(id -u)" != "0" ]; then echo "Execute com sudo:  sudo ./instalar-servico.sh"; exit 1; fi
USUARIO="${SUDO_USER:-}"
if [ -z "$USUARIO" ] || [ "$USUARIO" = "root" ]; then
  echo "Execute com sudo a partir do usuário que vai rodar o DashMonitor (ex.: pi)."; exit 1
fi
mkdir -p "$DADOS_DIR"
chown -R "$USUARIO" "$RAIZ"
cat > /etc/systemd/system/dashmonitor.service <<EOF
[Unit]
Description=DashMonitor - monitoramento dos Saloes de Assembleia
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
User=$USUARIO
WorkingDirectory=$RAIZ
Environment=DASH_CONFIG=$DASH_CONFIG
Environment=DADOS_DIR=$DADOS_DIR
Environment=PG_DIR=$PG_DIR
Environment=DB_EMBUTIDO=true
ExecStart=$NODE $RAIZ/app/src/server.js
Restart=always
RestartSec=5
TimeoutStopSec=45
KillMode=mixed

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable dashmonitor
systemctl restart dashmonitor
PORTA=$(grep -E '^PORT=' "$DASH_CONFIG" | cut -d= -f2); PORTA=${PORTA:-3000}
echo
echo "Início automático instalado. O DashMonitor está rodando e vai iniciar sempre que ligar."
echo "Acesse: http://$(hostname -I 2>/dev/null | awk '{print $1}'):$PORTA"
echo "Registro: journalctl -u dashmonitor -f    Status: systemctl status dashmonitor"
