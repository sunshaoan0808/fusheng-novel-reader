#!/bin/bash
# 真浏览器多剧本并行蒸馏回归: bash e2e/run-parallel.sh [www目录]
set -u
cd "$(dirname "$0")"
WWW="${1:-../www}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
mkdir -p "$PLAYWRIGHT_BROWSERS_PATH"
python3 -m http.server 8901 --directory .. >/dev/null 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null' EXIT
sleep 1
E2E_BASE="http://127.0.0.1:8901/${WWW#../}/index.html" node distill-parallel.mjs
