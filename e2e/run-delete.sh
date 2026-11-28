#!/bin/bash
# 删除剧本包后列表回归: bash e2e/run-delete.sh
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers
python3 -m http.server 8901 >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
node e2e/distill-delete.mjs
echo "[run-delete] exit=$?"
