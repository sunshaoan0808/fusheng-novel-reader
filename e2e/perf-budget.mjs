/* PF-4 首屏性能门禁阈值与断言（e2e/firstscreen.mjs --gate / e2e/perf-gate.mjs 共用）。
 * 阈值唯一来源 tools/perf_budget.json（字段见该文件 _fields 注释）；
 * 环境变量可临时覆盖（验红用，不落盘）：
 *   PERF_MAX_RESOURCES / PERF_MAX_JS_BYTES / PERF_MAX_WOFF2_BYTES / PERF_MAX_WOFF2_COUNT
 *   PERF_MAX_TTI_MS / PERF_MAX_TOTAL_BYTES
 *
 * woff2 口径：优先查 6s 晚加载累计（stat.late.woff2n / stat.late.woff2）——字体是 6s 后
 * 才按需预热补齐的，首屏中位会漏掉晚到字体；late 缺失时才回落中位。
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const BUDGET_PATH = path.join(ROOT, "tools", "perf_budget.json");

function envNum(name, fallback) {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) {
    console.error(`  GATE FAIL: 环境变量 ${name}=${raw} 不是正数`);
    process.exit(2);
  }
  return v;
}

export function loadBudget() {
  const raw = JSON.parse(fs.readFileSync(BUDGET_PATH, "utf8"));
  const missing = ["resources", "jsBytes", "woff2Bytes", "woff2Count", "ttiMs", "totalBytes"]
    .filter(k => typeof raw[k] !== "number");
  if (missing.length) {
    console.error(`  GATE FAIL: tools/perf_budget.json 缺字段或非数字: ${missing.join(", ")}`);
    process.exit(2);
  }
  return {
    resources: envNum("PERF_MAX_RESOURCES", raw.resources),
    jsBytes: envNum("PERF_MAX_JS_BYTES", raw.jsBytes),
    woff2Bytes: envNum("PERF_MAX_WOFF2_BYTES", raw.woff2Bytes),
    woff2Count: envNum("PERF_MAX_WOFF2_COUNT", raw.woff2Count),
    ttiMs: envNum("PERF_MAX_TTI_MS", raw.ttiMs),
    totalBytes: envNum("PERF_MAX_TOTAL_BYTES", raw.totalBytes),
  };
}

const MB = 1048576;

export function checkStat(stat) {
  const b = loadBudget();
  const checks = [];
  const add = (name, val, lim, unit, disp) => checks.push({ name, val, lim, unit: unit || "", disp: disp || null, ok: val <= lim });
  add("资源数", stat.median.n, b.resources, " 个");
  add("JS 字节", stat.median.js, b.jsBytes, " B", `${(stat.median.js / MB).toFixed(2)}MB`);
  add("首屏总字节", stat.median.total, b.totalBytes, " B", `${(stat.median.total / MB).toFixed(2)}MB`);
  add("TTI 中位", stat.median.tti, b.ttiMs, " ms");
  const late = stat.late;
  if (late) {
    add("woff2 个数(6s 晚加载)", late.woff2n, b.woff2Count, " 个");
    add("woff2 字节(6s 晚加载)", late.woff2, b.woff2Bytes, " B", `${(late.woff2 / MB).toFixed(2)}MB`);
  } else {
    add("woff2 个数(中位回落)", stat.median.woff2n, b.woff2Count, " 个");
    add("woff2 字节(中位回落)", stat.median.woff2, b.woff2Bytes, " B", `${(stat.median.woff2 / MB).toFixed(2)}MB`);
  }
  return checks;
}

export function report(checks) {
  let bad = 0;
  for (const c of checks) {
    if (!c.ok) bad++;
    const val = c.disp ? `${c.disp} (${c.val})` : `${c.val}`;
    const lim = c.disp ? `${(c.lim / MB).toFixed(2)}MB (${c.lim})` : `${c.lim}`;
    console.log(`  ${c.ok ? "ok  " : "FAIL"}: ${c.name} = ${val}${c.unit} ≤ ${lim}${c.disp ? "" : c.unit}`);
  }
  console.log(`  门禁: ${checks.length - bad}/${checks.length} 项通过（阈值 ${BUDGET_PATH}，PERF_MAX_* 可覆盖）`);
  return bad;
}
