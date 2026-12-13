#!/usr/bin/env bash
# 配角调度默认开 e2e：起静态服务伺服 www（或指定目录），跑 npccast-default.mjs。
# 用法: bash e2e/run-npccast.sh [www目录]
# 浏览器: PLAYWRIGHT_BROWSERS_PATH（默认 ~/workspace/pw-browsers）
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8901}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
python3 -m http.server "$PORT" --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/npccast-default.mjs
