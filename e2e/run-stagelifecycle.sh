#!/usr/bin/env bash
# 幕生命周期套件回归：起静态服务伺服 www，跑 stagelifecycle.mjs。
# 用法: bash e2e/run-stagelifecycle.sh [www目录]
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8901}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
if ss -tlnp 2>/dev/null | grep -q ":$PORT "; then
  echo "port $PORT busy, killing stale http.server" >&2
  for pid in $(pgrep -f "[h]ttp.server $PORT"); do kill "$pid" 2>/dev/null; done
  sleep 1
fi
python3 -m http.server "$PORT" --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/stagelifecycle.mjs
