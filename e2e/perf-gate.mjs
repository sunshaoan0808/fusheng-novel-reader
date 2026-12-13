/* PF-4 首屏性能门禁入口：自起静态服务（OS 分配空闲端口，避免与残留静态服务串台）→
 * 跑 e2e/firstscreen.mjs --gate（四项断言：资源数 / JS 字节 / 6s woff2 个数+字节 / TTI 中位），
 * 阈值见 tools/perf_budget.json，超阈值非零退出。
 *
 * 用法：node e2e/perf-gate.mjs [www目录] [--json out.json]
 *   E2E_BASE 已给时不起服务，直接用它（与 run.sh 共用同端口时用）。
 *   PERF_MAX_RESOURCES / PERF_MAX_JS_BYTES / PERF_MAX_WOFF2_COUNT / PERF_MAX_WOFF2_BYTES / PERF_MAX_TTI_MS
 *   可临时覆盖阈值（验红用），改完不落盘、不影响默认口径。
 * 环境：PLAYWRIGHT_BROWSERS_PATH 默认 ~/workspace/pw-browsers；
 *   TMPDIR 缺省指向 ~/.cache/perf-gate-tmp（/tmp 是 512MB tmpfs，写满后 Chromium 渲染进程会崩）。
 */
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const ARGS = process.argv.slice(2);
const DIR_ARG = ARGS[0] && !ARGS[0].startsWith("-") ? ARGS.shift() : "";
const WWW = path.resolve(DIR_ARG || path.join(ROOT, "www"));
const PASS_ARGS = ARGS.slice();

if (!fs.existsSync(path.join(WWW, "index.html"))) {
  console.error(`perf-gate: 目录下没有 index.html: ${WWW}`);
  process.exit(2);
}
if (!process.env.PLAYWRIGHT_BROWSERS_PATH) {
  process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(os.homedir(), "workspace", "pw-browsers");
}
if (!process.env.TMPDIR) {
  const dir = path.join(os.homedir(), ".cache", "perf-gate-tmp");
  fs.mkdirSync(dir, { recursive: true });
  process.env.TMPDIR = dir;
}

function startServer() {
  return new Promise((resolve, reject) => {
    const proc = spawn("python3", ["-u", "-m", "http.server", "0", "--bind", "127.0.0.1", "--directory", WWW],
      { stdio: ["ignore", "pipe", "pipe"] });
    let buf = "";
    const timer = setTimeout(() => { done(); proc.kill("SIGKILL"); reject(new Error("静态服务 8s 内未就绪")); }, 8000);
    const onData = (d) => {
      buf += d.toString();
      const m = /port (\d+)/i.exec(buf);
      if (!m) return;
      done();
      resolve({ proc, port: Number(m[1]) });
    };
    const onError = (e) => { done(); reject(e); };
    const onExit = (code) => { done(); reject(new Error(`静态服务提前退出 code=${code}`)); };
    function done() {
      clearTimeout(timer);
      proc.stdout.off("data", onData);
      proc.stderr.off("data", onData);
      proc.off("error", onError);
      proc.off("exit", onExit);
    }
    proc.stdout.on("data", onData);
    proc.stderr.on("data", onData);
    proc.on("error", onError);
    proc.on("exit", onExit);
  });
}

let srv = null;
let base = process.env.E2E_BASE;
if (!base) {
  srv = await startServer();
  base = `http://127.0.0.1:${srv.port}/index.html`;
  process.env.E2E_BASE = base;
}
console.log(`perf-gate: www=${WWW}`);
console.log(`perf-gate: E2E_BASE=${base}${srv ? `（临时静态服务 pid ${srv.proc.pid}）` : "（外部提供）"}`);

let code = 1;
try {
  code = await new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(HERE, "firstscreen.mjs"), "--gate", ...PASS_ARGS],
      { stdio: "inherit", env: process.env, cwd: ROOT });
    child.on("error", (e) => { console.error("perf-gate: 启动 firstscreen 失败: " + e.message); resolve(1); });
    child.on("exit", (c) => resolve(c === null ? 1 : c));
  });
} finally {
  if (srv) srv.proc.kill("SIGTERM");
}
if (code === 0) console.log("perf-gate: 门禁绿");
else console.error(`perf-gate: 门禁红（exit ${code}），见上方 FAIL 行`);
process.exit(code);
