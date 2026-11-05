#!/bin/sh
# Remove o início automático. Uso: sudo ./remover-servico.sh
if [ "$(id -u)" != "0" ]; then echo "Execute com sudo:  sudo ./remover-servico.sh"; exit 1; fi
systemctl disable --now dashmonitor 2>/dev/null
rm -f /etc/systemd/system/dashmonitor.service
systemctl daemon-reload
echo "Início automático removido e DashMonitor parado."
