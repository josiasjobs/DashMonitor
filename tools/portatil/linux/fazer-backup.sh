#!/bin/sh
# Copia a pasta "dados" (banco + imagens) para backups/dados-AAAA-MM-DD_HHMM.tar.gz
# Uso: sudo ./fazer-backup.sh   (para o serviço durante a cópia e inicia de novo)
. "$(dirname "$0")/sistema/ambiente.sh"
ATIVO=0
if systemctl is-active --quiet dashmonitor 2>/dev/null; then
  [ "$(id -u)" = "0" ] || { echo "Execute com sudo:  sudo ./fazer-backup.sh"; exit 1; }
  ATIVO=1; systemctl stop dashmonitor
elif [ -f "$DADOS_DIR/postgres/postmaster.pid" ]; then
  echo "Pare o DashMonitor (Ctrl+C na janela dele) antes de fazer o backup."; exit 1
fi
mkdir -p "$RAIZ/backups"
ARQ="$RAIZ/backups/dados-$(date +%Y-%m-%d_%H%M).tar.gz"
tar -C "$RAIZ" -czf "$ARQ" dados
[ "$ATIVO" = "1" ] && systemctl start dashmonitor
echo "Backup salvo em: $ARQ"
