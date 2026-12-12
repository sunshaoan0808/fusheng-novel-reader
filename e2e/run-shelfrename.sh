#!/usr/bin/env bash
# 用法：bash e2e/run-shelfrename.sh [www目录]
set -eu
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8909}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
python3 -m http.server "$PORT" --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap 'kill "$SRV" 2>/dev/null || true' EXIT
sleep 1
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/shelfrename.mjs
