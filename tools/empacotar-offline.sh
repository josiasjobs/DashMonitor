#!/usr/bin/env bash
# Gera um pacote para instalar o DashMonitor em um servidor SEM acesso à internet.
# Rode em uma máquina COM internet; copie a pasta gerada (pendrive/rede local) para o servidor.
#
# Uso: tools/empacotar-offline.sh [plataforma-docker]
#   plataforma-docker: linux/amd64 (padrão, PC/servidor comum) ou linux/arm64 (ex.: Raspberry Pi 4/5)
#
# Gera em dist/dashmonitor-offline-<data>/:
#   dashmonitor-app.tar.gz   projeto completo com node_modules (instalação manual: Windows ou Linux)
#   imagens-docker.tar       imagens dashmonitor:latest + postgres:16-alpine (se o Docker estiver disponível)
#   LEIA-ME-OFFLINE.txt      passo a passo
set -euo pipefail

PLATAFORMA="${1:-linux/amd64}"
RAIZ="$(cd "$(dirname "$0")/.." && pwd)"
DESTINO="$RAIZ/dist/dashmonitor-offline-$(date +%Y%m%d)"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

mkdir -p "$DESTINO"
echo "==> Preparando aplicação com dependências (node_modules)"
mkdir -p "$TMP/dashmonitor"
tar -C "$RAIZ" --exclude=./node_modules --exclude=./dist --exclude=./.git --exclude=./.env \
    --exclude='./uploads/*' -cf - . | tar -C "$TMP/dashmonitor" -xf -
mkdir -p "$TMP/dashmonitor/uploads"
(cd "$TMP/dashmonitor" && npm ci --omit=dev --no-audit --no-fund)
tar -C "$TMP" -czf "$DESTINO/dashmonitor-app.tar.gz" dashmonitor
echo "    $DESTINO/dashmonitor-app.tar.gz"

if command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; then
  echo "==> Gerando imagens Docker ($PLATAFORMA)"
  docker pull --platform "$PLATAFORMA" postgres:16-alpine
  docker build --platform "$PLATAFORMA" -t dashmonitor:latest "$RAIZ"
  docker save -o "$DESTINO/imagens-docker.tar" dashmonitor:latest postgres:16-alpine
  cp "$RAIZ/docker-compose.yml" "$RAIZ/.env.example" "$DESTINO/"
  echo "    $DESTINO/imagens-docker.tar"
else
  echo "==> Docker indisponível: pacote Docker não gerado (apenas instalação manual)"
fi

cat > "$DESTINO/LEIA-ME-OFFLINE.txt" <<'TXT'
DashMonitor - instalação sem internet
=====================================

OPÇÃO A - Docker (servidor Linux com Docker já instalado)
  1. Copie esta pasta para o servidor.
  2. docker load -i imagens-docker.tar
  3. cp .env.example .env   (edite SESSION_SECRET e ADMIN_PASSWORD)
  4. docker compose up -d
  5. Acesse http://IP-DO-SERVIDOR:3000

OPÇÃO B - Manual (Windows ou Linux)
  Pré-requisitos (baixe antes, numa máquina com internet, e leve junto):
    - Node.js 20 ou 22 LTS (instalador .msi / .tar.xz)    https://nodejs.org
    - PostgreSQL 16 (instalador)                           https://www.postgresql.org/download/
  1. Instale o Node.js e o PostgreSQL.
  2. Crie o banco:  psql -U postgres -c "CREATE USER dash WITH PASSWORD 'dash';" -c "CREATE DATABASE dashmonitor OWNER dash;"
  3. Extraia dashmonitor-app.tar.gz (no Windows: tar -xzf dashmonitor-app.tar.gz).
  4. Na pasta dashmonitor: copie .env.example para .env e ajuste DATABASE_URL, SESSION_SECRET e ADMIN_PASSWORD.
  5. node src/server.js   (não é preciso "npm install": as dependências já estão incluídas)
  6. Acesse http://IP-DO-SERVIDOR:3000

Alternativa mais simples (sem Docker e sem instalar Node.js/PostgreSQL): pacote portátil,
  gerado com: node tools/empacotar-portatil.js  (veja o README.md).
TXT
echo "==> Pacote pronto em $DESTINO"
