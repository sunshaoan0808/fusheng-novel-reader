#!/usr/bin/env bash
# 真机两连回归（时序检索日历加载 / 聊天立绘反色）：直接以 file:// 打开 www/index.html，
# 复现 WebView 的 file:// 现场（fetch 不可用），无需静态服务。
# 用法: bash e2e/run-chatbugs.sh [www目录]
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
export TMPDIR="${TMPDIR:-$HOME/.cache/perf-tmp}"
mkdir -p "$TMPDIR"
E2E_WWW="${1:-$PWD/www}" node e2e/chatbugs.mjs
