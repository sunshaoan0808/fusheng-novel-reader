/* 分幕开场 e2e (2026-12-02): 无 API 配置时, 走原著线开局必须直接用
 * 蒸馏预生成的本幕开场 (运行时零生成), 而不是离线套话模板。 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN = "jiumeng";
const STAGE = "stage-01"; // 老杨头异变与旧梦之门 (非第一幕, 带前情)

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript(() => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.removeItem("nd_api_cfg_v1"); // 故意不配模型: 预生成开场不应依赖运行时生成
} catch (e) {} });
await page.goto(BASE);
await page.waitForFunction(() => typeof plotlinePickBook === "function" && typeof RP_PLOTRUN !== "undefined", null, { timeout: 15000 });

const expected = await page.evaluate(async (args) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(args.run);
  await new Promise(r => setTimeout(r, 900));
  const wc = window["__WORLDCARD_" + args.run];
  const dd = wc.directorDefinitions[0];
  const st = dd.stages.find(s => s.id === args.stage);
  return { opening: st.opening || null, title: st.title };
}, { run: RUN, stage: STAGE });
console.log("stage:", expected.title, "| opening in data:", expected.opening ? expected.opening.text.length + "字" : "无");
if (!expected.opening) { console.error("FAIL: www 数据里本幕没有预生成开场 (先跑管线 stage_openings + 导出)"); process.exit(1); }

await page.evaluate((args) => { plotlineStart(args.run, args.stage, ""); }, { run: RUN, stage: STAGE });
await page.waitForFunction(() => {
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_travchat_") === 0) { try { const h = JSON.parse(localStorage.getItem(k)); if (h.length) return true; } catch (e) {} } }
  return false;
}, null, { timeout: 20000 });
await page.waitForTimeout(1500);

const got = await page.evaluate(() => {
  let hist = [];
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_travchat_") === 0) { try { hist = JSON.parse(localStorage.getItem(k)); } catch (e) {} } }
  let ws = null;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_travws_") === 0) { try { ws = JSON.parse(localStorage.getItem(k)); } catch (e) {} } }
  const firstReal = hist.filter(m => m && !m.stageDiv)[0] || null;
  return { first: firstReal, hasDiv: hist.some(m => m && m.stageDiv), ws };
});
const checks = [];
checks.push(["开局首条是预生成开场原文", !!got.first && got.first.content === expected.opening.text]);
checks.push(["开场前有幕分隔卡（#8 转场）", got.hasDiv === true]);
checks.push(["不是离线套话", !!got.first && !got.first.content.includes("睁开眼，周围的一切既陌生又真实")]);
checks.push(["世界状态 loc 来自预生成 ws", !!got.ws && got.ws.loc === expected.opening.loc]);
checks.push(["pageerror 为 0", errors.length === 0]);
let fail = 0;
for (const [name, ok] of checks) { console.log((ok ? "PASS" : "FAIL") + " - " + name); if (!ok) fail++; }
console.log("first msg head:", got.first ? got.first.content.slice(0, 60) : "(none)");
console.log("ws:", JSON.stringify(got.ws));
await browser.close();
process.exit(fail ? 1 : 0);
