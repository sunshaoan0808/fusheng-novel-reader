#!/usr/bin/env bash
# 场景生图自动化回归：起静态服务伺服 www，跑 sceneauto.mjs（设置入口/自动出图/占位/静默重试/关闭）。
# 用法: bash e2e/run-sceneauto.sh [www目录]
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8931}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
export TMPDIR="${TMPDIR:-$HOME/.cache/perf-tmp}"
mkdir -p "$TMPDIR"
if ss -tlnp 2>/dev/null | grep -q ":$PORT "; then
  echo "port $PORT busy, killing stale http.server" >&2
  for pid in $(pgrep -f "[h]ttp.server $PORT"); do kill "$pid" 2>/dev/null; done
  sleep 1
fi
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
for _ in $(seq 1 25); do
  curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/index.html" 2>/dev/null && break
  sleep 0.2
done
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/sceneauto.mjs
