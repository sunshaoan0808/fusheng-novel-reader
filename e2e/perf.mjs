/* P1-7 性能基线：冷启动×3 取中位、80 条聊天渲染、聊天滚动帧时、
 * 世界书列表渲染、堆内存。数值打印成基线表（沙盒值，真机另论）；
 * 断言只设宽松上限防数量级退化。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };
const browser = await chromium.launch();

async function boot() {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript(() => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
  } catch (e) {} });
  const t0 = Date.now();
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view").innerHTML.length > 100, null, { timeout: 20000 });
  return { ctx, page, errors, bootMs: Date.now() - t0 };
}

/* 冷启动 ×3 */
const boots = [];
for (let i = 0; i < 3; i++) { const b = await boot(); boots.push(b.bootMs); await b.ctx.close(); }
boots.sort((a, b) => a - b);
console.log(`  baseline: cold boot median=${boots[1]}ms (runs: ${boots.join("/")})`);
t("冷启动中位 < 5000ms（沙盒基线）", boots[1] < 5000, boots);

const { ctx, page, errors } = await boot();
const heap = () => page.evaluate(() => performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1048576) : -1);
console.log(`  baseline: heap after boot=${await heap()}MB`);

/* 聊天渲染 + 滚动帧时 */
const r = await page.evaluate(() => {
  startChat("honglou_full", "林黛玉");
  const h = [];
  for (let i = 0; i < 80; i++) h.push({ role: i % 2 ? "user" : "assistant", content: "性能基线消息 " + i + "，" + "侬今葬花人笑痴，他年葬侬知是谁，一朝春尽红颜老，花落人亡两不知。".repeat(2), ts: Date.now() - (80 - i) * 1000 });
  saveHist("nd_chat_honglou_full_林黛玉", h);
  const t0 = performance.now();
  __chatRenderSig = null; renderChat();
  return { renderMs: Math.round(performance.now() - t0) };
});
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
await page.waitForTimeout(400);
console.log(`  baseline: render80=${r.renderMs}ms heap in chat=${await heap()}MB`);
t("80 条聊天渲染 < 1000ms", r.renderMs < 1000, r);
const frames = await page.evaluate(() => new Promise((resolve) => {
  const log = document.querySelector("#chatlog");
  const deltas = [];
  let last = performance.now();
  const t0 = last;
  function fr(now) {
    deltas.push(now - last); last = now;
    log.scrollTop = (now - t0) * 0.9; /* 约 0.9px/ms 匀速下滑 */
    if (now - t0 < 1800) requestAnimationFrame(fr); else resolve(deltas.slice(1));
  }
  log.scrollTop = 0;
  requestAnimationFrame(fr);
}));
frames.sort((a, b) => a - b);
const p95 = Math.round(frames[Math.floor(frames.length * 0.95)] || 0);
const avg = Math.round(frames.reduce((a, b) => a + b, 0) / Math.max(1, frames.length));
console.log(`  baseline: scroll frames n=${frames.length} avg=${avg}ms p95=${p95}ms`);
t("滚动帧时 p95 < 100ms（无头基线）", p95 < 100, { p95, avg });

/* 世界书 30 条渲染 */
const lore = await page.evaluate(() => {
  const entries = [];
  for (let i = 0; i < 30; i++) entries.push({ key: ["条目" + i], content: "世界书内容 ".repeat(10) + i, enabled: true });
  saveLore(CHAT.runId, entries);
  const t0 = performance.now();
  renderLoreList(CHAT.runId);
  return { ms: Math.round(performance.now() - t0), items: document.querySelectorAll("#view .loreitem, #view [class*=lore]").length };
});
await page.waitForTimeout(300);
console.log(`  baseline: lore30 render=${lore.ms}ms heap=${await heap()}MB`);
t("世界书 30 条渲染 < 1000ms", lore.ms < 1000, lore);
t("全程无未捕获异常", errors.length === 0, errors.slice(0, 3));
await ctx.close();
await browser.close();
console.log(`perf: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
