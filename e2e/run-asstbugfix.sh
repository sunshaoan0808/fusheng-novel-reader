#!/bin/bash
# 小助手全量实测生产 bug e2e（自起静态服务，避免串台）。用法: bash e2e/run-asstbugfix.sh [www目录]
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8955}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
export TMPDIR="${TMPDIR:-$HOME/.cache/perf-tmp}"
mkdir -p "$TMPDIR"
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
for _ in $(seq 1 25); do
  curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/index.html" && break
  sleep 0.2
done
export E2E_BASE="http://127.0.0.1:$PORT/index.html"
node e2e/asst-bugfix.mjs
