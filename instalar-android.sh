#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail

REPO="josiasjobs/DashMonitor"
DEST="$HOME/DashMonitor"
PGDATA="$PREFIX/var/lib/postgresql"
APP_PORT="3000"
LOG_DIR="$DEST/dados"
MANAGER="$PREFIX/bin/dashmonitor"

info(){ printf '\n\033[1;36m[DashMonitor]\033[0m %s\n' "$*"; }
ok(){ printf '\033[1;32m[OK]\033[0m %s\n' "$*"; }
fail(){ printf '\033[1;31m[ERRO]\033[0m %s\n' "$*" >&2; exit 1; }
command -v pkg >/dev/null 2>&1 || fail "Este instalador precisa ser executado dentro do Termux."
[[ "$(uname -m)" == "aarch64" ]] || info "Arquitetura detectada: $(uname -m). O pacote foi preparado principalmente para ARM64."

info "Atualizando os pacotes do Termux..."
pkg update -y
pkg upgrade -y
pkg install -y nodejs-lts git postgresql gh openssl

command -v node >/dev/null || fail "Node.js não foi instalado."
node -e 'if (+process.versions.node.split(".")[0] < 20) process.exit(1)' || fail "O DashMonitor exige Node.js 20 ou superior."
command -v gh >/dev/null || fail "GitHub CLI (gh) não encontrado."

if ! gh auth status --hostname github.com >/dev/null 2>&1; then
  info "Autentique no GitHub. Escolha GitHub.com, HTTPS e login pelo navegador."
  gh auth login
fi
gh auth status --hostname github.com >/dev/null 2>&1 || fail "A autenticação do GitHub não foi concluída."

if [[ -d "$DEST/.git" ]]; then
  info "Repositório existente encontrado em $DEST."
  git -C "$DEST" remote set-url origin "https://github.com/$REPO.git"
  git -C "$DEST" pull --ff-only origin main || fail "Não foi possível atualizar sem sobrescrever alterações locais. Verifique o repositório."
else
  [[ ! -e "$DEST" ]] || fail "$DEST já existe e não é um clone Git. Renomeie a pasta ou faça backup antes de continuar."
  info "Clonando repositório privado..."
  gh repo clone "$REPO" "$DEST" || fail "Falha ao clonar. Confira se sua conta tem acesso ao repositório."
fi

cd "$DEST"
[[ -f package-lock.json ]] || fail "package-lock.json não encontrado."
mkdir -p "$LOG_DIR" "$DEST/backups"

if [[ ! -d "$PGDATA/base" ]]; then
  info "Inicializando PostgreSQL..."
  mkdir -p "$PGDATA"
  initdb "$PGDATA" || fail "Falha ao inicializar o PostgreSQL."
fi

if ! pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
  info "Iniciando PostgreSQL..."
  pg_ctl -D "$PGDATA" -l "$PGDATA/logfile" start || fail "Não foi possível iniciar o PostgreSQL."
fi

for i in {1..20}; do
  pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1 && break
  sleep 1
done
pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1 || fail "PostgreSQL não respondeu na porta 5432."

DB_PASS=""
if [[ -f "$DEST/.env" ]]; then
  DB_PASS="$(sed -n 's/^DASH_DB_PASSWORD=//p' "$DEST/.env" | tail -n1)"
fi
if [[ -z "$DB_PASS" && -f "$DEST/.env" ]]; then
  DB_PASS="$(grep '^DATABASE_URL=' "$DEST/.env" | tail -n1 | sed -E 's#^DATABASE_URL=postgres://[^:]+:([^@]+)@.*#\\1#')"
fi
[[ -n "$DB_PASS" ]] || DB_PASS="$(openssl rand -hex 24)"

psql -d postgres -v ON_ERROR_STOP=1 -c "DO \$\$ BEGIN IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname='dash') THEN CREATE ROLE dash LOGIN PASSWORD '$DB_PASS'; ELSE ALTER ROLE dash WITH LOGIN PASSWORD '$DB_PASS'; END IF; END \$\$;" >/dev/null
if ! psql -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname='dashmonitor'" | grep -q 1; then
  createdb -U "$(whoami)" -O dash dashmonitor
fi

if [[ ! -f "$DEST/.env" ]]; then
  info "Configuração inicial do administrador."
  read -r -p "Login do administrador [admin]: " ADMIN_LOGIN
  ADMIN_LOGIN="${ADMIN_LOGIN:-admin}"
  read -r -s -p "Senha forte do administrador: " ADMIN_PASSWORD
  printf '\n'
  [[ "${#ADMIN_PASSWORD}" -ge 10 ]] || fail "Use uma senha com pelo menos 10 caracteres."
  SESSION_SECRET="$(openssl rand -hex 32)"
  cat > "$DEST/.env" <<ENV
PORT=3000
DATABASE_URL=postgres://dash:$DB_PASS@127.0.0.1:5432/dashmonitor
DASH_DB_PASSWORD=$DB_PASS
SESSION_SECRET=$SESSION_SECRET
ADMIN_LOGIN=$ADMIN_LOGIN
ADMIN_PASSWORD=$ADMIN_PASSWORD
MODBUS_ENABLED=true
ENV
  chmod 600 "$DEST/.env"
else
  info "Arquivo .env existente preservado."
  if ! grep -q '^DASH_DB_PASSWORD=' "$DEST/.env"; then
    printf '\nDASH_DB_PASSWORD=%s\n' "$DB_PASS" >> "$DEST/.env"
  fi
fi

info "Instalando dependências Node.js..."
npm ci || fail "npm ci falhou. Verifique a versão do Node e a conexão."
cat > "$MANAGER" <<'MANAGER_SCRIPT'
#!/data/data/com.termux/files/usr/bin/bash
set -Eeuo pipefail
APP="$HOME/DashMonitor"
PGDATA="$PREFIX/var/lib/postgresql"
PIDFILE="$APP/dados/dashmonitor.pid"
LOGFILE="$APP/dados/dashmonitor.log"

db_start() {
  if ! pg_ctl -D "$PGDATA" status >/dev/null 2>&1; then
    pg_ctl -D "$PGDATA" -l "$PGDATA/logfile" start
  fi
  for i in {1..20}; do
    pg_isready -h 127.0.0.1 -p 5432 >/dev/null 2>&1 && return 0
    sleep 1
  done
  echo "PostgreSQL não iniciou." >&2
  return 1
}
running() {
  [[ -f "$PIDFILE" ]] || return 1
  local pid
  pid="$(cat "$PIDFILE" 2>/dev/null || true)"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}
case "${1:-status}" in
  start)
    mkdir -p "$APP/dados"
    if running; then echo "DashMonitor já está em execução (PID $(cat "$PIDFILE"))."; exit 0; fi
    db_start
    cd "$APP"
    nohup node "$APP/src/server.js" >> "$LOGFILE" 2>&1 </dev/null &
    echo "$!" > "$PIDFILE"
    sleep 2
    if running; then echo "DashMonitor iniciado: http://localhost:3000"; else rm -f "$PIDFILE"; echo "Falha ao iniciar. Consulte: dashmonitor logs"; exit 1; fi
    ;;
  stop)
    if running; then
      pid="$(cat "$PIDFILE")"
      kill "$pid"
      for i in {1..15}; do kill -0 "$pid" 2>/dev/null || break; sleep 1; done
      kill -0 "$pid" 2>/dev/null && kill -9 "$pid" || true
      echo "DashMonitor parado."
    else echo "DashMonitor já está parado."; fi
    rm -f "$PIDFILE"
    ;;
  restart) "$0" stop; "$0" start ;;
  status)
    if running; then echo "DashMonitor em execução (PID $(cat "$PIDFILE"))."; else echo "DashMonitor parado."; fi
    pg_isready -h 127.0.0.1 -p 5432 || true
    ;;
  logs) tail -n 80 -f "$LOGFILE" ;;
  update)
    "$0" stop
    cd "$APP"
    git pull --ff-only origin main
    npm ci
    "$0" start
    ;;
  backup)
    mkdir -p "$APP/backups"
    arquivo="$APP/backups/dados-$(date +%Y%m%d-%H%M%S).tar.gz"
    tar -czf "$arquivo" -C "$APP" dados .env
    echo "Backup criado: $arquivo"
    ;;
  *) echo "Uso: dashmonitor {start|stop|restart|status|logs|update|backup}"; exit 2 ;;
esac
MANAGER_SCRIPT
chmod 700 "$MANAGER"

info "Instalação concluída."
ok "Gerenciador instalado em $MANAGER"
info "Inicie com: dashmonitor start"
info "Acesse: http://localhost:$APP_PORT"
info "Em outro aparelho da rede: http://IP-DO-ANDROID:$APP_PORT"
info "Comandos: dashmonitor start|stop|restart|status|logs|update|backup"
