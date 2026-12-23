/* 浮生 · 小助手沉浸式滑到底闪烁回归 e2e (2026-12-15 真机实报)
 * 场景: 灌长对话 → 真触摸上滑进入沉浸(全屏阅读) → 持续下滑到最底。
 * 断言:
 *  - 滑到底后恢复 chrome(标题/chips/输入区可见) 且停在底部;
 *  - 恢复后 1s 内不再反复收起/展开(无闪烁, 头元素类切换次数受控);
 *  - 最终状态稳定为非沉浸、chrome 可见、dist≈0。 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name + (extra !== undefined && !cond ? " " + JSON.stringify(extra) : "")); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  } catch (e) {}
});
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof openAssistant === "function", null, { timeout: 15000 });
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });
await page.evaluate(() => {
  const box = document.getElementById("asst_msgs");
  for (let i = 0; i < 30; i++)
    asstSay("第" + (i + 1) + "条历史消息：这是一段足够长的答复文本，用来把小助手的对话区撑出可滚动的高度，让我们可以向上滑动翻看历史记录，验证沉浸式收起与恢复的完整链路。", i % 2 === 0);
  box.scrollTop = box.scrollHeight;
  window.__headToggles = 0;
  const head = document.querySelector(".asst_head");
  new MutationObserver(() => { window.__headToggles++; })
    .observe(head, { attributes: true, attributeFilter: ["class"] });
});

const dims = () => page.evaluate(() => {
  const q = (sel) => { const el = document.querySelector(sel); return el ? el.offsetHeight : -1; };
  const box = document.getElementById("asst_msgs");
  return { head: q(".asst_head"), chips: q("#asst_chips"), input: q(".asst_input"),
    msgsH: box.clientHeight, st: box.scrollTop, sh: box.scrollHeight,
    dist: box.scrollHeight - box.clientHeight - box.scrollTop,
    imm: (typeof __asstImm !== "undefined" && __asstImm) ? __asstImm.on : null,
    toggles: window.__headToggles };
});

const cdp = await ctx.newCDPSession(page);
const touchSwipe = async (dy, steps = 8, dt = 25) => {
  const pt = await page.evaluate(() => {
    const r = document.getElementById("asst_msgs").getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pt.x, y: Math.round(pt.y + dy * i / steps), id: 1 }] });
    await page.waitForTimeout(dt);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(120);
};

const d0 = await dims();
ok("长对话可滚动", d0.sh > d0.msgsH * 2, d0);

/* 上滑进入沉浸 */
await touchSwipe(500); await touchSwipe(500); await touchSwipe(500);
await page.waitForTimeout(300);
let d = await dims();
ok("上滑进入沉浸(chrome 收起)", d.imm === true && d.head <= 1 && d.input <= 1, d);

/* 分段下滑到最底，触发恢复；全程统计 chrome 类切换次数，防来回闪烁 */
const togglesBeforeDown = (await dims()).toggles;
for (let i = 0; i < 10; i++) await touchSwipe(-200, 6, 20);
await page.waitForTimeout(500);
d = await dims();
const togglesAtBottom = d.toggles;
const downToggles = togglesAtBottom - togglesBeforeDown;
ok("滑到底恢复 chrome", d.imm === false && d.head > 30 && d.chips > 20 && d.input > 30, d);
ok("恢复后停在底部", d.dist <= 2, d);
ok("下滑恢复过程只切换一次(无反复闪烁)", downToggles <= 1, { downToggles, togglesBeforeDown, togglesAtBottom });

/* 静置观察：不得反复收起/展开 */
await page.waitForTimeout(1000);
const samples = [];
for (let i = 0; i < 5; i++) {
  samples.push(await dims());
  await page.waitForTimeout(120);
}
const last = samples[samples.length - 1];
ok("恢复后 1.6s 内无闪烁(类切换不再发生)", last.toggles === togglesAtBottom && samples.every(s => s.imm === false && s.head > 30),
  { togglesAtBottom, togglesNow: last.toggles, states: samples.map(s => ({ imm: s.imm, head: s.head })) });
ok("最终保持非沉浸且贴底", last.imm === false && last.dist <= 2, last);

console.log("asstflicker: " + pass + " pass, " + fail + " fail");
await browser.close();
process.exit(fail ? 1 : 0);
