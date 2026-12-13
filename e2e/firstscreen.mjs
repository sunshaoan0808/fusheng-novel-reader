/* 首屏性能实测/门禁（PF-4）。
 * 口径与审计报告 §1.1/§1.3 一致：360×800 headless Chromium（Pixel 7 UA），
 * 静态服务本地 http，冷启动 ×3 取中位；"可交互" = NAV 已定义且 #view 渲染 >100 字符，
 * 资源/字节取 performance.getEntriesByType("resource") 的 encodedBodySize（本地 http 下≈文件大小）。
 *
 * 用法：node e2e/firstscreen.mjs [--json out.json] [--gate]
 *   --gate 时按 tools/perf_budget.json 阈值断言，超阈值非零退出（e2e 门禁用）。
 * 环境：PLAYWRIGHT_BROWSERS_PATH 默认 ~/workspace/pw-browsers；E2E_BASE 可覆盖。
 */
import { chromium, devices } from "playwright";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const GATE = process.argv.includes("--gate");
const jsonIdx = process.argv.indexOf("--json");
const OUT = jsonIdx > 0 ? process.argv[jsonIdx + 1] : "";

function budget() {
  const p = path.join(ROOT, "tools", "perf_budget.json");
  try { return JSON.parse(fs.readFileSync(p, "utf8")); } catch (e) { return null; }
}

const browser = await chromium.launch();
async function boot() {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  await page.addInitScript(() => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
    } catch (e) {}
  });
  /* 记导航起点：TTI 用 performance.now() 相对导航开始 */
  await page.addInitScript(() => { window.__navT0 = performance.now(); });
  const t0 = Date.now();
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 30000 });
  const tti = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    return Math.round(performance.now() - (nav ? nav.startTime : 0));
  });
  const wall = Date.now() - t0;
  const snap = await page.evaluate(() => {
    const res = performance.getEntriesByType("resource");
    let js = 0, css = 0, woff2 = 0, total = 0, scripts = 0, woff2n = 0;
    const big = [];
    for (const r of res) {
      const n = r.name.split("?")[0];
      const b = r.encodedBodySize || r.transferSize || 0;
      total += b;
      if (/\.js$/.test(n)) { js += b; scripts++; }
      else if (/\.css$/.test(n)) css += b;
      else if (/\.woff2$/.test(n)) { woff2 += b; woff2n++; }
      big.push([n.replace(location.origin + "/", ""), b]);
    }
    big.sort((a, b) => b[1] - a[1]);
    return { n: res.length, js, css, woff2, woff2n, total, scripts, top: big.slice(0, 12) };
  });
  return { ctx, page, tti, wall, snap };
}

const runs = [];
for (let i = 0; i < 3; i++) {
  const b = await boot();
  runs.push({ tti: b.tti, wall: b.wall, ...b.snap });
  if (i === 0) { /* 6s 晚加载（字体预热等） */
    await b.page.waitForTimeout(6000);
    const late = await b.page.evaluate(() => {
      const res = performance.getEntriesByType("resource");
      let woff2 = 0, woff2n = 0, total = 0;
      for (const r of res) {
        const n = r.name.split("?")[0];
        const sz = r.encodedBodySize || r.transferSize || 0;
        total += sz;
        if (/\.woff2$/.test(n)) { woff2 += sz; woff2n++; }
      }
      return { n: res.length, woff2, woff2n, total };
    });
    runs[0].late = late;
  }
  await b.ctx.close();
}
await browser.close();

const med = (arr, k) => { const v = arr.map(x => (k === "late" ? x.late : x)[k] ?? (k === "late" ? x[k] : x[k])).slice().sort((a, b) => a - b); return v[1]; };
/* 1.1 用 3 次的逐项中位；6s 晚加载单次（第 1 次） */
const stat = {
  env: "headless Chromium 360x800 DPR2 (Pixel 7 UA), local http",
  runs: runs.map(r => ({ tti: r.tti, wall: r.wall, n: r.n, js: r.js, woff2: r.woff2, woff2n: r.woff2n, total: r.total, scripts: r.scripts })),
  median: {
    tti: med(runs, "tti"), n: med(runs, "n"), js: med(runs, "js"), css: med(runs, "css"),
    woff2: med(runs, "woff2"), woff2n: med(runs, "woff2n"), total: med(runs, "total"), scripts: med(runs, "scripts"),
  },
  late: runs[0].late || null,
  top: runs[0].top,
};
stat.median.jsMB = +(stat.median.js / 1048576).toFixed(2);
stat.median.totalMB = +(stat.median.total / 1048576).toFixed(2);
stat.median.woff2MB = +(stat.median.woff2 / 1048576).toFixed(2);

console.log("== 首屏实测 (" + stat.env + ") ==");
console.log(`  可交互 TTI 中位 ${stat.median.tti}ms（3 次: ${runs.map(r => r.tti).join("/")}）`);
console.log(`  资源数 ${stat.median.n}（script ${stat.median.scripts}）  JS ${stat.median.js} B = ${stat.median.jsMB}MB`);
console.log(`  woff2 ${stat.median.woff2n} 个 ${stat.median.woff2} B = ${stat.median.woff2MB}MB  总 ${stat.median.total} B = ${stat.median.totalMB}MB`);
if (stat.late) console.log(`  6s 后: 资源 ${stat.late.n} / woff2 ${stat.late.woff2n} 个 ${(stat.late.woff2 / 1048576).toFixed(2)}MB / 总 ${(stat.late.total / 1048576).toFixed(2)}MB`);
console.log("  top: " + stat.top.map(([n, b]) => `${n} ${(b / 1024).toFixed(0)}KB`).join(", "));

if (OUT) { fs.writeFileSync(OUT, JSON.stringify(stat, null, 2)); console.log("  written: " + OUT); }

if (GATE) {
  const b = budget();
  if (!b) { console.log("  GATE FAIL: tools/perf_budget.json 缺失"); process.exit(1); }
  const checks = [];
  const chk = (name, val, lim) => checks.push({ name, val, lim, ok: val <= lim });
  chk("资源数", stat.median.n, b.resources);
  chk("JS 字节", stat.median.js, b.jsBytes);
  chk("woff2 字节", stat.median.woff2, b.woff2Bytes);
  chk("woff2 个数", stat.median.woff2n, b.woff2Count);
  chk("TTI ms", stat.median.tti, b.ttiMs);
  if (b.totalBytes) chk("总字节", stat.median.total, b.totalBytes);
  let bad = 0;
  for (const c of checks) { if (!c.ok) bad++; console.log(`  ${c.ok ? "ok" : "GATE FAIL"}: ${c.name}=${c.val} ≤ ${c.lim}`); }
  console.log(`  门禁: ${checks.length - bad}/${checks.length} 项通过`);
  process.exit(bad ? 1 : 0);
}
