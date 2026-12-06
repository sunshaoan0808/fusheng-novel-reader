#!/bin/bash
cd "$(dirname "$0")"
export PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers
node barsleak.mjs
