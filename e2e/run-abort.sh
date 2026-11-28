#!/bin/bash
# 蒸馏中止即时生效回归: bash e2e/run-abort.sh
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers
python3 -m http.server 8901 >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
( sleep 240; kill -9 $$ 2>/dev/null ) &
WD=$!
node e2e/distill-abort.mjs
RC=$?
kill $WD 2>/dev/null
echo "[run-abort] exit=$RC"
exit $RC
