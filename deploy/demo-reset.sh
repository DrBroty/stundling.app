#!/bin/sh
# Setzt die Demo zurück (jede Nacht per systemd-Timer, auch nach jedem Deploy). Berührt nur postgres-demo.
#   sh deploy/demo-reset.sh
set -eu
cd "$(dirname "$0")"
[ -f ../.env ] || { echo "FEHLER: .env fehlt" >&2; exit 1; }
set -a; . ../.env; set +a
export COMPOSE_ENV_FILES=../.env
docker compose up -d --wait postgres-demo </dev/null
timeout --foreground -k 10 300 docker compose run --rm -T demo-seed </dev/null
echo "Demo zurückgesetzt: $(date)"
