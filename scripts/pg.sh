#!/usr/bin/env bash
# Local, user-space PostgreSQL for development (no Docker, no sudo).
set -euo pipefail

PGROOT="${PGROOT:-$HOME/.local/pg}"
PGBIN="$PGROOT/usr/lib/postgresql/18/bin"
PGLIB="$PGROOT/usr/lib/x86_64-linux-gnu"
PGDATA="${PGDATA:-$PGROOT/data}"
LOG="$PGROOT/server.log"
PORT="${POSTGRES_PORT:-5432}"
HOST="127.0.0.1"

export LD_LIBRARY_PATH="$PGLIB${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

if [ ! -x "$PGBIN/pg_ctl" ]; then
  echo "[pg] PostgreSQL binaries missing at $PGBIN" >&2
  echo "[pg] Reinstall with: apt-get download postgresql-18 postgresql-client-18 libpq5 && dpkg-deb -x ... $PGROOT" >&2
  exit 1
fi

status() {
  "$PGBIN/pg_isready" -h "$HOST" -p "$PORT" >/dev/null 2>&1
}

start() {
  if status; then
    echo "[pg] PostgreSQL already accepting connections on $HOST:$PORT"
    return 0
  fi

  if [ ! -f "$PGDATA/PG_VERSION" ]; then
    echo "[pg] Initializing data directory at $PGDATA"
    mkdir -p "$PGDATA"
    "$PGBIN/initdb" -D "$PGDATA" -U platform --auth=trust --locale=C --encoding=UTF8
    "$PGBIN/pg_ctl" -D "$PGDATA" -l "$LOG" -o "-p $PORT -h $HOST -k /tmp/opencode" start
    "$PGBIN/psql" -h "$HOST" -p "$PORT" -U platform -d postgres \
      -c "ALTER USER platform WITH PASSWORD 'platform';"
    "$PGBIN/createdb" -h "$HOST" -p "$PORT" -U platform platform || true
  else
    "$PGBIN/pg_ctl" -D "$PGDATA" -l "$LOG" -o "-p $PORT -h $HOST -k /tmp/opencode" start
  fi

  for _ in $(seq 1 30); do
    status && break
    sleep 0.5
  done
  status || { echo "[pg] Failed to start" >&2; tail -30 "$LOG" >&2; exit 1; }
  echo "[pg] PostgreSQL ready on $HOST:$PORT"
}

case "${1:-start}" in
  start) start ;;
  stop) "$PGBIN/pg_ctl" -D "$PGDATA" stop ;;
  status) status && echo "[pg] running" || { echo "[pg] stopped"; exit 1; } ;;
  *) echo "usage: $0 {start|stop|status}" >&2; exit 2 ;;
esac
