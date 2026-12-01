#!/usr/bin/env bash
# Start a Cloudflare tunnel for the local web app.
# Uses a tunnel token when TUNNEL_TOKEN is set; otherwise a quick tunnel.
set -euo pipefail

PORT="${WEB_PORT:-3000}"
BIN="${CLOUDFLARED_BIN:-}"

if [ -z "$BIN" ]; then
  if command -v cloudflared >/dev/null 2>&1; then
    BIN="$(command -v cloudflared)"
  else
    BIN="$(find "$HOME/.t3/tools/cloudflared" -type f -name cloudflared -path '*/linux-x64/*' 2>/dev/null | sort | tail -1)"
  fi
fi

if [ -z "$BIN" ]; then
  echo "[tunnel] cloudflared not found; set CLOUDFLARED_BIN to its path" >&2
  exit 1
fi

if [ -n "${TUNNEL_TOKEN:-}" ]; then
  echo "[tunnel] starting token-based tunnel"
  exec "$BIN" tunnel --no-autoupdate run
fi

echo "[tunnel] starting quick tunnel to http://localhost:$PORT"
exec "$BIN" tunnel --no-autoupdate --url "http://localhost:$PORT"
