#!/usr/bin/env bash
# 聊天质量回归集：起 www 伺服 + 网关中继，跑 chat-regression.mjs
# 退出码 0 全过 / 1 质量失败 / 2 网关不可达
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
python3 -m http.server 8901 --directory "$PWD/www" >/dev/null 2>&1 &
SRV=$!
node e2e/relay.mjs >/dev/null 2>&1 &
RLY=$!
trap "kill $SRV $RLY 2>/dev/null" EXIT
sleep 2
export E2E_BASE="http://127.0.0.1:8901/index.html"
node e2e/chat-regression.mjs
