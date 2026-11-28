#!/usr/bin/env bash
# P1 套件：视口矩阵 / 视觉回归 / 性能基线（聊天质量回归集是独立脚本，见 chat-regression）
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8901}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
python3 -m http.server "$PORT" --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
export E2E_BASE="http://127.0.0.1:$PORT/index.html"
rc=0
for m in viewport visual perf; do
  if [ -f "e2e/$m.mjs" ]; then echo "=== $m ==="; node "e2e/$m.mjs" || rc=1; fi
done
exit $rc
