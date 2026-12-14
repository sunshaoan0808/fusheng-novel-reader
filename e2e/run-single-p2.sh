#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
PORT="${E2E_PORT:-18942}"
python3 - "$PORT" <<'PY'
import socket, sys
with socket.socket() as sock:
    sock.bind(('127.0.0.1', int(sys.argv[1])))
PY
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$PWD/www" >/dev/null 2>&1 &
SRV=$!
trap 'kill "$SRV" 2>/dev/null || true' EXIT
for _ in $(seq 1 25); do
  if curl -fsS "http://127.0.0.1:$PORT/index.html" -o /dev/null 2>/dev/null; then break; fi
  sleep 0.2
done
cmp "$PWD/www/index.html" <(curl -fsS "http://127.0.0.1:$PORT/index.html")
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/single-p2.mjs
