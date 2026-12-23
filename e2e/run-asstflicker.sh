#!/bin/bash
# 小助手沉浸式滑到底闪烁回归 e2e: 需先起 www 服务 (8901)。
# 用法: bash e2e/run-asstflicker.sh
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
export E2E_BASE="${E2E_BASE:-http://127.0.0.1:8901/index.html}"
node e2e/asstflicker.mjs
