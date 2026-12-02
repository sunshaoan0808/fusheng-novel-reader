#!/bin/bash
# 用法: bash e2e/run-assttier2.sh —— 需先起 8901 静态服务
cd "$(dirname "$0")/.." || exit 1
PLAYWRIGHT_BROWSERS_PATH=${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers} node e2e/assttier2.mjs
