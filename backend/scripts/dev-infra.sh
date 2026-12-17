#!/usr/bin/env bash
# Runs Postgres + Redis locally without Docker, with data kept in backend/.data.
# Usage: scripts/dev-infra.sh up|down
set -euo pipefail
cd "$(dirname "$0")/.."

PG_BIN="${PG_BIN:-$(brew --prefix postgresql@17 2>/dev/null)/bin}"
DATA=.data
PG_PORT="${PG_PORT:-5433}"
REDIS_PORT="${REDIS_PORT:-6380}"

case "${1:-up}" in
  up)
    mkdir -p "$DATA"
    if [ ! -d "$DATA/pg" ]; then
      "$PG_BIN/initdb" -D "$DATA/pg" -U astrix --auth=trust >/dev/null
    fi
    if ! "$PG_BIN/pg_ctl" -D "$DATA/pg" status >/dev/null 2>&1; then
      "$PG_BIN/pg_ctl" -D "$DATA/pg" -l "$DATA/pg.log" -o "-p $PG_PORT -c max_connections=300" -w start >/dev/null
    fi
    for db in astrix astrix_test; do
      "$PG_BIN/psql" -h localhost -p "$PG_PORT" -U astrix -d postgres -tAc \
        "SELECT 1 FROM pg_database WHERE datname='$db'" | grep -q 1 \
        || "$PG_BIN/createdb" -h localhost -p "$PG_PORT" -U astrix "$db"
    done
    if ! redis-cli -p "$REDIS_PORT" ping >/dev/null 2>&1; then
      redis-server --port "$REDIS_PORT" --daemonize yes --dir "$PWD/$DATA" \
        --logfile "$PWD/$DATA/redis.log" --save "" >/dev/null
    fi
    echo "postgres://astrix@localhost:$PG_PORT/astrix  redis://localhost:$REDIS_PORT"
    ;;
  down)
    "$PG_BIN/pg_ctl" -D "$DATA/pg" stop >/dev/null 2>&1 || true
    redis-cli -p "$REDIS_PORT" shutdown nosave >/dev/null 2>&1 || true
    echo "stopped"
    ;;
  *) echo "usage: $0 up|down" >&2; exit 1 ;;
esac
