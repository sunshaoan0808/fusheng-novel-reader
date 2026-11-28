#!/usr/bin/env bash
set -u
cd "$(dirname "$0")/.."
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
python3 -m http.server 8901 --directory "$PWD/www" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
export E2E_BASE="http://127.0.0.1:8901/index.html"
node e2e/distill-resume.mjs
