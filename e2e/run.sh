#!/usr/bin/env bash
# 浮生真浏览器验收：起静态服务伺服 www（或指定目录），跑 Playwright 场景。
# 用法: bash e2e/run.sh [www目录]    浏览器: PLAYWRIGHT_BROWSERS_PATH（默认 ~/workspace/pw-browsers）
# 端口: E2E_PORT 默认 8901；若该端口已有旧服务（旧 worktree 残留静态服务会串台、读到未修复页），
#       未显式给 E2E_PORT 时自动退到 8917；起服务后 curl 校验 index.html 摘要与本地一致才继续。
set -u
cd "$(dirname "$0")/.."
WWW_DIR="${1:-$PWD/www}"
PORT="${E2E_PORT:-8901}"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/workspace/pw-browsers}"
# /tmp 是 512MB tmpfs，写满后 Chromium 渲染进程会崩（page.goto: Page crashed），大临时文件落到 ~/.cache
export TMPDIR="${TMPDIR:-$HOME/.cache/perf-tmp}"
mkdir -p "$TMPDIR"

# 端口是否有监听（任何服务，含非 HTTP），避免 http.server 静默绑定失败后测到别人的页
port_busy() {
  python3 - "$1" <<'PY'
import socket, sys
s = socket.socket()
s.settimeout(0.4)
try:
    s.connect(("127.0.0.1", int(sys.argv[1])))
    print("busy")
except OSError:
    print("free")
finally:
    s.close()
PY
}

if [ "$(port_busy "$PORT")" = "busy" ]; then
  if [ -n "${E2E_PORT:-}" ]; then
    echo "e2e/run.sh: 端口 $PORT 已被占用（E2E_PORT 显式指定），请先释放或改用其他端口" >&2
    exit 2
  fi
  echo "e2e/run.sh: 端口 $PORT 已有服务在跑（疑似旧 worktree 残留），改用 8917 防止串台"
  PORT=8917
  if [ "$(port_busy "$PORT")" = "busy" ]; then
    echo "e2e/run.sh: 8917 也已被占用，请释放端口或用 E2E_PORT=<空闲端口> 显式指定" >&2
    exit 2
  fi
fi

python3 -m http.server "$PORT" --bind 127.0.0.1 --directory "$WWW_DIR" >/dev/null 2>&1 &
SRV=$!
trap "kill $SRV 2>/dev/null" EXIT

ok=0
for _ in $(seq 1 25); do
  if curl -fsS -o /dev/null --max-time 2 "http://127.0.0.1:$PORT/index.html"; then ok=1; break; fi
  sleep 0.2
done
if [ "$ok" -ne 1 ]; then
  echo "e2e/run.sh: 静态服务 5s 内未就绪（端口 $PORT，目录 $WWW_DIR）" >&2
  exit 3
fi

# 串台校验：服务出去的 index.html 必须与本地 www 完全一致（防止读到旧 worktree/旧副本）
LOCAL_SHA=$(sha256sum "$WWW_DIR/index.html" | cut -d' ' -f1)
REMOTE_SHA=$(curl -fsS --max-time 5 "http://127.0.0.1:$PORT/index.html" | sha256sum | cut -d' ' -f1)
if [ "$LOCAL_SHA" != "$REMOTE_SHA" ]; then
  echo "e2e/run.sh: 端口 $PORT 服务的 index.html 与 $WWW_DIR/index.html 不一致（串台），中止" >&2
  exit 3
fi
echo "e2e/run.sh: www=$WWW_DIR 端口=$PORT（index.html sha256 ${LOCAL_SHA:0:12} 已核对）"

export E2E_BASE="http://127.0.0.1:$PORT/index.html"
node e2e/specs.mjs
S1=$?
# 人物收纳（S5-S7）套件：收录资格 / 升降级 / 整本重蒸告知 / 整理角色
node e2e/cast-collect.mjs
S2=$?
node e2e/animation.mjs
S3=$?
# 配角调度默认开：导演点名 -> 群聊配角真实出场 + 蒸馏简要注入
node e2e/npccast-default.mjs
S4=$?
# 同修课堂 360×800 布局：进度条不挤压 / 课点卡横滑 / 对话区吃满 / 多行输入
node e2e/tongxiu.mjs
S5=$?
# 底栏四栏路由 + 慢加载切页：逐项断言到达正确页面, 晚到渲染不许串页
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/bottom-nav.mjs
S6=$?
# 底栏触摸层：真实触摸长按/拖动不位移，tap 命中自身，无横向溢出/换一批误触
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/bottom-nav-touch.mjs
S6B=$?
# 剧本包（M7/M8）：导入 -> 书库 -> 进聊 -> 存档 -> 删包；恶意样本 XSS 零执行
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/fspk-pack.mjs
S7=$?
# PF-4 首屏性能门禁：阈值 tools/perf_budget.json，超阈值非零退出
node e2e/firstscreen.mjs --gate
S8=$?
# 导航/触摸诊断日志：设置页开关默认关；开启后记录触摸/导航/守卫/底栏长按，可查看复制导出
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/diag-log.mjs
S9=$?
# 真机两连（file://）：时序检索日历 script 加载/失败降级 + 聊天立绘反相
bash e2e/run-chatbugs.sh "$WWW_DIR"
S10=$?
# 底栏左右滑：真触摸跟手位移 / 阈值 / 四栏顺序 / 横滑轨道与聊天页不误触
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/nav-swipe.mjs
S11=$?
# 聊天体验二修：流式增量格式化（markdown/旁白对白随流成型）+ 细输入条到底停稳才回归
E2E_BASE="http://127.0.0.1:$PORT/index.html" node e2e/chatbugs2.mjs
S12=$?
[ "$S1" -eq 0 ] && [ "$S2" -eq 0 ] && [ "$S3" -eq 0 ] && [ "$S4" -eq 0 ] && [ "$S5" -eq 0 ] && [ "$S6" -eq 0 ] && [ "$S6B" -eq 0 ] && [ "$S7" -eq 0 ] && [ "$S8" -eq 0 ] && [ "$S9" -eq 0 ] && [ "$S10" -eq 0 ] && [ "$S11" -eq 0 ] && [ "$S12" -eq 0 ]
