#!/usr/bin/env bash
# 检查 dev 代理 token 文件、隧道与四个鉴权端点；不打印 token 真值。
# 可用环境变量覆盖：DEV_PROXY_TOKEN_FILE / DEV_SERVER_URL / DEV_PROXY_TOKEN
set -uo pipefail

TOKEN_FILE="${DEV_PROXY_TOKEN_FILE:-/home/ubuntu/.hermes/secrets/dev_proxy_token}"
BASE="${DEV_SERVER_URL:-http://127.0.0.1:8788}"
BASE="${BASE%/}"
FAILS=0
TOKEN=""

pass() { printf 'PASS  %s\n' "$1"; }
fail() { printf 'FAIL  %s\n' "$1"; FAILS=$((FAILS + 1)); }
skip() { printf 'SKIP  %s\n' "$1"; }

# 1) token 文件存在、非空、且组和其他用户不可读
if [ ! -e "$TOKEN_FILE" ]; then
  fail "token 文件不存在: $TOKEN_FILE"
elif [ ! -f "$TOKEN_FILE" ]; then
  fail "token 路径不是普通文件: $TOKEN_FILE"
else
  mode=$(stat -c '%a' "$TOKEN_FILE" 2>/dev/null || stat -f '%Lp' "$TOKEN_FILE" 2>/dev/null || true)
  if [ -z "$mode" ]; then
    fail "无法读取 token 文件权限: $TOKEN_FILE"
  else
    perm=$((8#$mode))
    if (( (perm & 0044) != 0 )); then
      fail "token 文件权限过宽: $mode（组/其他可读，应为 600）"
    elif [ ! -r "$TOKEN_FILE" ]; then
      fail "token 文件不可读: $TOKEN_FILE"
    elif [ ! -s "$TOKEN_FILE" ]; then
      fail "token 文件为空: $TOKEN_FILE"
    else
      pass "token 文件存在且权限不为组/其他可读 ($mode)"
    fi
  fi
fi

# 从 env 或文件读取 token，仅留在内存中，不输出
if [ -n "${DEV_PROXY_TOKEN:-}" ]; then
  TOKEN="$(printf '%s' "$DEV_PROXY_TOKEN" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
elif [ -r "$TOKEN_FILE" ]; then
  TOKEN="$(sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//' "$TOKEN_FILE" 2>/dev/null || true)"
fi

# 2) SSH 隧道 127.0.0.1:13000（可选项，不计入失败）
if timeout 2 bash -c 'exec 3<>/dev/tcp/127.0.0.1/13000' >/dev/null 2>&1; then
  pass "隧道 127.0.0.1:13000 可达"
else
  skip "隧道 127.0.0.1:13000 不可达（可选项，不计入退出码）"
fi

# 3) 本机端点鉴权检查
http_code() {
  local path="$1" tok="$2" out
  if [ -n "$tok" ]; then
    out=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 \
      -H "Authorization: Bearer $tok" "$BASE$path" 2>/dev/null) || true
  else
    out=$(curl -sS -o /dev/null -w '%{http_code}' --max-time 10 \
      "$BASE$path" 2>/dev/null) || true
  fi
  [ -n "$out" ] || out="000"
  printf '%s' "$out"
}

check_http() {
  local label="$1" path="$2" want="$3" tok="$4" got
  got=$(http_code "$path" "$tok")
  if [ "$got" = "$want" ]; then
    pass "$label ($path -> $got)"
  else
    fail "$label ($path 期望 $want 实际 $got)"
  fi
}

if ! command -v curl >/dev/null 2>&1; then
  fail "缺少 curl，无法检查端点"
else
  check_http "llm 带 token" "/__dev/llm/v1/models" 200 "$TOKEN"
  check_http "llm 无 token" "/__dev/llm/v1/models" 401 ""
  check_http "img 带 token" "/__dev/img/v1/models" 200 "$TOKEN"
  check_http "img 无 token" "/__dev/img/v1/models" 401 ""
fi

if [ "$FAILS" -eq 0 ]; then
  echo "ALL PASS"
  exit 0
else
  echo "FAILED: $FAILS 项"
  exit 1
fi
