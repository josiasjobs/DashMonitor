# Variáveis comuns aos scripts do DashMonitor (carregado pelos outros scripts)
RAIZ="$(cd "$(dirname "$0")" && pwd)"
[ -f "$RAIZ/sistema/ambiente.sh" ] || RAIZ="$(cd "$RAIZ/.." && pwd)"
export NODE="$RAIZ/node/node"
export DASH_CONFIG="$RAIZ/config.env"
export DADOS_DIR="$RAIZ/dados"
export PG_DIR="$RAIZ/pgsql"
export DB_EMBUTIDO=true
