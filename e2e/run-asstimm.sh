#!/bin/bash
# 小助手面板两修 e2e（澄清卡长选项超界 + 面板沉浸式）: 需先起 www 服务 (8901)。
# 用法: bash e2e/run-asstimm.sh
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
export E2E_BASE="${E2E_BASE:-http://127.0.0.1:8901/index.html}"
node e2e/asstimm.mjs
