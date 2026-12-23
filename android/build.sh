#!/bin/bash
# 零依赖手动打包 APK: aapt2 + javac + d8 + apksigner (build-tools 34.0.0)
# 用法: VCODE=1000 VNAME=1.41 bash build.sh   (默认 1000 / 1.41)
#       versionCode 方案与 CI 一致: 1000 + 构建序号（CI 用 github.run_number），只增不减
#       CI 里可覆盖路径: APP=<工作目录> SDK=<android sdk> BT=<build-tools 目录> JAVA_HOME=<jdk17>
# 严格模式：任一步失败（含管道中的 javac）立即退出，未定义变量视为错误
set -euo pipefail
VCODE=${VCODE:-1000}
VNAME=${VNAME:-1.41}
# DEBUG=1 打「可调试包」：android:debuggable=1 + WebView 远程调试可用，仅用于真机/模拟器验收。
# 正式包不要带这个开关。
DBG=${DEBUG:-0}
SUFFIX=${PACKAGE_SUFFIX:-}
if [ "$DBG" = "1" ]; then SUFFIX="dev"; fi
if [ -n "$SUFFIX" ]; then
  APKNAME="novel-reader-v${VCODE}-${SUFFIX}.apk"
else
  APKNAME="novel-reader-v${VCODE}.apk"
fi
APP=${APP:-$HOME/workspace/apk-work/app}
SDK=${SDK:-${ANDROID_SDK_ROOT:-$HOME/android-sdk}}
BT=${BT:-$SDK/build-tools/34.0.0}
PJ=$SDK/platforms/android-34/android.jar
echo "[0/6] 预检运行时数据源 + 注入生图种子 + 重建 startup bundle"
WWW_DIR="$APP/assets/www"
[ -f "$WWW_DIR/index.html" ] || { echo "FATAL: 构建树缺少 $WWW_DIR/index.html"; exit 1; }
[ -f "$WWW_DIR/build-startup.cjs" ] || { echo "FATAL: 构建树缺少 $WWW_DIR/build-startup.cjs（需同步仓库 www/）"; exit 1; }
[ -f "$WWW_DIR/data.js" ] || { echo "FATAL: 构建树缺少 $WWW_DIR/data.js"; exit 1; }
[ -f "$WWW_DIR/data/index.json" ] || { echo "FATAL: 构建树缺少 $WWW_DIR/data/index.json"; exit 1; }

# 数据单源: 运行时只加载 startup.js，其内嵌的必须是瘦身 data.js（index 来自
# data/index.json，run 数据由 data/run_<id>.js 按需加载）。不再在构建期从 JSON
# 重生成一份运行时根本不读的完整 data.js；改为硬校验三者一致，发现漂移直接失败。
python3 - "$WWW_DIR" <<'PY'
import json, os, sys
www = sys.argv[1]
dd = os.path.join(www, "data")
index = json.load(open(os.path.join(dd, "index.json"), encoding="utf-8"))
data_js = os.path.join(www, "data.js")
src = open(data_js, encoding="utf-8").read()
marker = "window.__DATA__="
pos = src.find(marker)
if pos < 0:
    sys.exit("FATAL: data.js 缺少 window.__DATA__= 载荷")
try:
    payload, _ = json.JSONDecoder().raw_decode(src[pos + len(marker):])
except Exception as e:
    sys.exit("FATAL: data.js 不是合法 JSON: %s" % e)
if not isinstance(payload, dict) or not isinstance(payload.get("index"), list):
    sys.exit("FATAL: data.js 缺少 index 数组")
if (payload.get("runs") or {}) != {} or (payload.get("rp_cards") or {}) != {}:
    sys.exit("FATAL: data.js 不是瘦身版（runs/rp_cards 非空）；请先运行 node tools/split_data.js 与 node www/build-startup.cjs")
if payload["index"] != index:
    sys.exit("FATAL: data.js 内嵌 index 与 data/index.json 不一致；请按 export → split_data → build-startup 重建后再打包")
missing = []
for r in index:
    rid = r.get("run_id")
    rf = os.path.join(dd, "run_%s.js" % rid)
    if not os.path.isfile(rf) or os.path.getsize(rf) < 64:
        missing.append("data/run_%s.js" % rid)
        continue
    body = open(rf, encoding="utf-8").read()
    if ("window.__DATA__.runs[%s]=" % json.dumps(rid)) not in body or ("window.__DATA__.rp_cards[%s]=" % json.dumps(rid)) not in body:
        missing.append("data/run_%s.js（缺 runs/rp_cards 赋值）" % rid)
if missing:
    sys.exit("FATAL: index.json 中的 run 缺少对应按需数据文件；请先运行 node tools/split_data.js：\n  - " + "\n  - ".join(missing))
print("data preflight: index.json == data.js slim index, %d runs on demand ok" % len(index))
PY

# 生图种子注入: 支持 IMG_SEED_JSON 或 IMG_SEED_FILE（JSON 或含 window.__IMG_SEED__ 赋值的 JS）。
# 未提供时保留构建树已有 rp/img_seed.js（不覆盖本地已注入种子）；永不向仓库写种子。
# 随后在构建树重建 startup.js，使种子真正进入唯一被 index.html 加载的 bundle。
SEED_PRESENT=$(python3 - "$WWW_DIR" <<'PY'
import json, os, re, sys
www = sys.argv[1]
target = os.path.join(www, "rp", "img_seed.js")
os.makedirs(os.path.dirname(target), exist_ok=True)
raw_json = os.environ.get("IMG_SEED_JSON", "").strip()
raw_file = os.environ.get("IMG_SEED_FILE", "").strip()

def fail(msg):
    print("FATAL: " + msg, file=sys.stderr)
    sys.exit(1)

def parse_seed_text(txt):
    t = txt.strip()
    try:
        v = json.loads(t)
        if isinstance(v, dict):
            return v
    except Exception:
        pass
    m = re.search(r"window\.__IMG_SEED__\s*=\s*", txt)
    if m:
        try:
            v, _ = json.JSONDecoder().raw_decode(txt[m.end():])
            if isinstance(v, dict):
                return v
        except Exception:
            pass
    return None

seed = None
origin = None
if raw_json:
    try:
        seed = json.loads(raw_json)
    except Exception as e:
        fail("IMG_SEED_JSON 不是合法 JSON: %s" % e)
    origin = "IMG_SEED_JSON"
elif raw_file:
    if not os.path.isfile(raw_file):
        fail("IMG_SEED_FILE 指向的文件不存在: %s" % raw_file)
    seed = parse_seed_text(open(raw_file, encoding="utf-8").read())
    if seed is None:
        fail("IMG_SEED_FILE 无法解析为 {name,base,key,model} 对象")
    origin = "IMG_SEED_FILE"

if seed is not None:
    if not isinstance(seed, dict):
        fail("生图种子必须是对象")
    for k in ("base", "key", "model"):
        if not isinstance(seed.get(k), str) or not seed.get(k).strip():
            fail("生图种子缺少非空字段: " + k)
    payload = json.dumps(seed, ensure_ascii=False, separators=(",", ":"))
    payload = payload.replace("</", "<\\/").replace("\u2028", "\\u2028").replace("\u2029", "\\u2029")
    body = "/* 打包注入生图种子（不打印/不提交；仓库版恒为 null）。 */\nwindow.__IMG_SEED__ = " + payload + ";\n"
    with open(target, "w", encoding="utf-8") as f:
        f.write(body)
    print("img_seed: injected from " + origin, file=sys.stderr)

if not os.path.isfile(target):
    fail("构建树缺少 rp/img_seed.js")
txt = open(target, encoding="utf-8").read()
m = re.search(r"window\.__IMG_SEED__\s*=\s*", txt)
if not m:
    fail("rp/img_seed.js 缺少 window.__IMG_SEED__ 赋值")
try:
    val, _ = json.JSONDecoder().raw_decode(txt[m.end():])
except Exception as e:
    fail("rp/img_seed.js 不是合法赋值: %s" % e)
if val is None:
    print("0", end="")
elif isinstance(val, dict) and all(isinstance(val.get(k), str) and val.get(k).strip() for k in ("base", "key", "model")):
    print("1", end="")
else:
    fail("rp/img_seed.js 非空但缺少 base/key/model")
PY
)

command -v node >/dev/null 2>&1 || { echo "FATAL: 需要 node 来重建 startup.js bundle"; exit 1; }
node "$WWW_DIR/build-startup.cjs"

if [ "$SEED_PRESENT" = "1" ]; then
  python3 - "$WWW_DIR/rp/img_seed.js" "$WWW_DIR/startup.js" <<'PY'
import re, sys
seed_src = open(sys.argv[1], encoding="utf-8").read()
bundle = open(sys.argv[2], encoding="utf-8").read()
m = re.search(r"window\.__IMG_SEED__\s*=\s*[^;]+;", seed_src)
if not m or m.group(0).strip() == "window.__IMG_SEED__ = null;":
    sys.exit("FATAL: 构建树 rp/img_seed.js 种子校验失败")
if m.group(0).strip() not in bundle:
    sys.exit("FATAL: startup.js bundle 未包含注入的生图种子（仍为冻结 null？）")
print("img_seed: non-null seed verified inside startup bundle")
PY
else
  if [ "${REQUIRE_IMG_SEED:-0}" = "1" ]; then
    echo "FATAL: REQUIRE_IMG_SEED=1 但构建树没有有效生图种子（请提供 IMG_SEED_JSON/IMG_SEED_FILE 或保留构建树种子）" >&2
    exit 1
  fi
  echo "WARN: 构建树生图种子为 null（未提供 IMG_SEED_JSON/IMG_SEED_FILE）；仅适用于测试包" >&2
fi

if [ "${PREFLIGHT_ONLY:-0}" = "1" ]; then
  echo "preflight ok (PREFLIGHT_ONLY=1)"
  exit 0
fi

OUT=$APP/build
rm -rf $OUT && mkdir -p $OUT/{compiled,res-out,classes,dex}
# SUFFIX=dev: dev 壳(可远程调试/明文 http/加载在线 dev 页);
# SUFFIX=try 等: 同包名后缀变体(独立 applicationId, 可与正式包并存, 仍内嵌全量资产离线可用)。
if [ -n "$SUFFIX" ]; then
  python3 - "$APP" "$SUFFIX" "$DBG" <<'PY'
import os, sys
app, suffix, dbg = sys.argv[1], sys.argv[2], sys.argv[3]
pkg = "com.ling.novelreader." + suffix
label = "浮生·dev" if suffix == "dev" else "浮生·体验"
p = os.path.join(app, "AndroidManifest.xml")
s = open(p, encoding="utf-8").read()
if 'package="' + pkg + '"' not in s:
    s = s.replace('package="com.ling.novelreader"', 'package="' + pkg + '"', 1)
    s = s.replace('com.ling.novelreader.shared', pkg + '.shared')
if dbg == "1" and "usesCleartextTraffic" not in s:
    s = s.replace("<application", '<application android:usesCleartextTraffic="true"', 1)
s = s.replace('android:label="浮生"', 'android:label="' + label + '"', 1)
open(p, "w", encoding="utf-8").write(s)
src = os.path.join(app, "src")
n = 0
for root, _, files in os.walk(src):
    for f in files:
        if not f.endswith(".java"):
            continue
        fp = os.path.join(root, f)
        t = open(fp, encoding="utf-8").read()
        if "package " + pkg in t:
            continue
        if "com.ling.novelreader" in t:
            t = t.replace("com.ling.novelreader", pkg)
            open(fp, "w", encoding="utf-8").write(t)
            n += 1
print("variant %s: package=%s, label=%s, cleartext=%s, java files=%d" % (suffix, pkg, label, dbg == "1", n))
PY
fi
[ -f "$PJ" ] || { echo "FATAL: 找不到 $PJ，请检查 SDK 路径"; exit 1; }
[ -x "$BT/aapt2" ] || { echo "FATAL: 找不到 $BT/aapt2，请检查 build-tools 34.0.0"; exit 1; }

if [ -n "$SUFFIX" ] && [ "$DBG" != "1" ]; then
  if [ -z "${DEV_PROXY_TOKEN:-}" ]; then
    echo "WARN: DEV_PROXY_TOKEN 未设置，beta 包仍注入旧占位 server-proxy（启用鉴权的代理会返回 401）" >&2
  fi
  python3 - "$APP/assets/www/app.js" <<'PY'
import json, os, sys
p = sys.argv[1]
s = open(p, encoding="utf-8").read()
tok = os.environ.get("DEV_PROXY_TOKEN", "").strip() or "server-proxy"
tok_js = json.dumps(tok, ensure_ascii=False).replace("</", "<\\/")
inj = '(function(){try{var c={};try{c=JSON.parse(localStorage.getItem("nd_api_cfg_v1")||"{}")||{};}catch(e){}if(!c.base)c.base="https://fusheng.claw.ssan.me/__dev/llm/v1";c.key=' + tok_js + ';if(!c.model||c.model==="deepseek-v4.1-flash")c.model="deepseek/deepseek-v4.1-flash";c.imgSrc="api";c.imgBase="https://fusheng.claw.ssan.me/__dev/img/v1";c.imgKey=' + tok_js + ';c.imgModel="gpt-image-2";localStorage.setItem("nd_api_cfg_v1",JSON.stringify(c));var r={};try{r=JSON.parse(localStorage.getItem("nd_rp_cfg_v1")||"{}")||{};}catch(e){}if(!r.stPreset)r.stPreset="builtin_zhongshengxiang_claude43";if(!r.respTokens || r.respTokens < 16000) r.respTokens=30000; if(!r.maxContext) r.maxContext=65536;localStorage.setItem("nd_rp_cfg_v1",JSON.stringify(r));}catch(e){}})();\n'

if "nd_api_cfg_v1" not in s[:4000]:
    open(p, "w", encoding="utf-8").write(inj + s)
PY
fi

echo "[1/6] aapt2 compile"
$BT/aapt2 compile --dir $APP/res -o $OUT/compiled.zip

echo "[2/6] aapt2 link"
LINK_EXTRA=""
if [ "$DBG" = "1" ]; then LINK_EXTRA="--debug-mode"; fi
$BT/aapt2 link -o $OUT/base.apk \
  -I $PJ \
  --manifest $APP/AndroidManifest.xml \
  --java $OUT/gen \
  --min-sdk-version 24 --target-sdk-version 34 \
  --version-code $VCODE --version-name $VNAME \
  $LINK_EXTRA \
  $OUT/compiled.zip -A $APP/assets

echo "[3/6] javac"
if [ -z "${JAVA_HOME:-}" ]; then export JAVA_HOME=$HOME/jdk17; fi
export PATH="$JAVA_HOME/bin:$PATH"
mkdir -p $OUT/gen/com/ling/novelreader
find $OUT/gen $APP/src -name "*.java" > $OUT/sources.txt
# 过滤 bootstrap/deprecation 噪声警告，但不吞 javac 的退出码：
# javac 输出先落盘，成败只看 javac 自己的返回值；grep 过滤后无输出返回 1，不参与判定。
JAVAC_RC=0
javac -encoding UTF-8 -source 8 -target 8 -classpath "$PJ" -d "$OUT/classes" @"$OUT/sources.txt" > "$OUT/javac.log" 2>&1 || JAVAC_RC=$?
grep -v "bootstrap\|deprecat" "$OUT/javac.log" || true
if [ "$JAVAC_RC" -ne 0 ]; then echo "FATAL: javac 编译失败 (exit $JAVAC_RC)"; exit "$JAVAC_RC"; fi
# 双保险: 即使 javac 返回 0 也检查产物, 避免打出无 dex 的坏包
[ -n "$(find $OUT/classes -name '*.class')" ] || { echo "FATAL: javac 未生成任何 class 文件"; exit 1; }

echo "[4/6] d8"
$BT/d8 --min-api 24 --lib $PJ --output $OUT/dex $(find $OUT/classes -name "*.class")

echo "[5/6] apk 打包 assets+dex"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
( cd "$OUT/dex" && zip -q -j -0 ../unsigned.apk classes.dex )
# 对齐：未对齐的 APK 资源无法 mmap，加载更慢且部分渠道会拒收
if [ -x "$BT/zipalign" ]; then
  "$BT/zipalign" -p -f 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"
  mv "$OUT/aligned.apk" "$OUT/unsigned.apk"
else
  echo "WARN: zipalign 不可用，跳过对齐"
fi

echo "[6/6] 签名"
# 安全: 不再用 debug keystore 签发布包（口令 android 是公开常识，任何人可签同名包覆盖安装）。
# 通过环境变量提供正式签名，keystore 与口令都不进仓库。
KS=${RELEASE_KEYSTORE:-}
if [ -z "$KS" ] || [ ! -f "$KS" ]; then
  echo "FATAL: 缺少发布签名。请设置 RELEASE_KEYSTORE（keystore 路径）与 RELEASE_KEY_ALIAS，"
  echo "       口令通过 RELEASE_STOREPASS / RELEASE_KEYPASS 环境变量提供。"
  exit 1
fi
"$BT/apksigner" sign --ks "$KS" --ks-key-alias "${RELEASE_KEY_ALIAS:-release}" \
  --ks-pass "env:RELEASE_STOREPASS" --key-pass "env:RELEASE_KEYPASS" \
  --out "$APP/$APKNAME" "$OUT/unsigned.apk"
# 先落盘再截取, 避免 pipefail 下 head 提前关管道导致 SIGPIPE 误判失败
"$BT/apksigner" verify --print-certs "$APP/$APKNAME" > "$OUT/verify.txt"
head -3 "$OUT/verify.txt"
ls -la "$APP/$APKNAME"
