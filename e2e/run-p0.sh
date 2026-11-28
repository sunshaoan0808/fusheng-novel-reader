#!/usr/bin/env bash
# P0 套件：迁移 / 网络注入 / 随机遍历 / 生命周期，逐个跑、汇总退出码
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
for s in "$@"; do :; done
for m in migration network monkey lifecycle; do
  if [ -f "e2e/$m.mjs" ]; then echo "=== $m ==="; node "e2e/$m.mjs" || rc=1; fi
done
exit $rc
