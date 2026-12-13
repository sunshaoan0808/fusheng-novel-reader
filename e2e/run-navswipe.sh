#!/usr/bin/env bash
# 左右滑切换底栏：起静态服务伺服 www，跑 nav-swipe.mjs（真触摸：跟手位移/阈值/四栏顺序/冲突场景）。
# 用法: bash e2e/run-navswipe.sh [www目录]
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8902}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
if ss -tln 2>/dev/null | grep -q ":$PORT "; then
  echo "port $PORT busy, picking a free port" >&2
  PORT=$(python3 -c 'import socket;s=socket.socket();s.bind(("127.0.0.1",0));print(s.getsockname()[1]);s.close()')
fi
python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
for _ in $(seq 1 25); do
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/index.html"; then break; fi
  sleep 0.2
done
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/nav-swipe.mjs
