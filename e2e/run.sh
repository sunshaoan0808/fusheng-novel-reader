#!/usr/bin/env bash
# 浮生真浏览器验收：起静态服务伺服 www（或指定目录），跑 Playwright 场景。
# 用法: bash e2e/run.sh [www目录]    浏览器: PLAYWRIGHT_BROWSERS_PATH（默认 ~/workspace/pw-browsers）
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8901}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
python3 -m http.server "$PORT" --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT
sleep 1
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/specs.mjs
S1=$?
# 人物收纳（S5-S7）套件：收录资格 / 升降级 / 整本重蒸告知 / 整理角色
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/cast-collect.mjs
S2=$?
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/animation.mjs
S3=$?
# 配角调度默认开：导演点名 -> 群聊配角真实出场 + 蒸馏简要注入
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/npccast-default.mjs
S4=$?
# 同修课堂 360×800 布局：进度条不挤压 / 课点卡横滑 / 对话区吃满 / 多行输入
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/tongxiu.mjs
S5=$?
# 底栏四栏路由 + 慢加载切页：逐项断言到达正确页面, 晚到渲染不许串页
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/bottom-nav.mjs
S6=$?
# 剧本包（M7/M8）：导入 -> 书库 -> 进聊 -> 存档 -> 删包；恶意样本 XSS 零执行
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/fspk-pack.mjs
S7=$?
[ "$S1" -eq 0 ] && [ "$S2" -eq 0 ] && [ "$S3" -eq 0 ] && [ "$S4" -eq 0 ] && [ "$S5" -eq 0 ] && [ "$S6" -eq 0 ] && [ "$S7" -eq 0 ]
