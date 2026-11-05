#!/bin/sh
# Inicia o DashMonitor nesta janela (Ctrl+C para parar).
. "$(dirname "$0")/sistema/ambiente.sh"
if [ "$(id -u)" = "0" ]; then
  echo "Não execute como root/sudo. Use o usuário comum (ex.: pi)."
  exit 1
fi
if systemctl is-active --quiet dashmonitor 2>/dev/null; then
  echo "O DashMonitor já está rodando como serviço (início automático)."
  echo "Para ver o registro: journalctl -u dashmonitor -f"
  exit 1
fi
cd "$RAIZ"
exec "$NODE" "$RAIZ/app/src/server.js"
