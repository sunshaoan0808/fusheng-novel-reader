#!/bin/bash
# 真浏览器跑 audit e2e（自起 www 静态服务）
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers
python3 -m http.server 8901 --directory www >/dev/null 2>&1 &
SRV=$!
sleep 1
node e2e/audit.mjs
RC=$?
kill $SRV 2>/dev/null
exit $RC
