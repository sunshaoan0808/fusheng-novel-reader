#!/bin/bash
# 三期主动消息 e2e：自起 www 静态服务（8901），跑完关停。
cd "$(dirname "$0")/.." || exit 1
export PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers
fuser -k 8901/tcp 2>/dev/null; sleep 0.5
(cd www && python3 -m http.server 8901 >/dev/null 2>&1) &
SRV=$!
sleep 1
node e2e/ambient.mjs
RC=$?
fuser -k 8901/tcp 2>/dev/null
exit $RC
