/* 浮生 · 小助手面板两修 e2e (2026-12-04 真机实报):
 * A 澄清卡长选项超界: ask 选项继承 .btn 的 nowrap, 长文本不换行喷出卡片。
 *   断言: 选项右界不超卡片右界、长选项真的换行变高、卡片不超面板。
 * B 面板沉浸式: 灌长对话后——程序化滚动不收起; 真实触摸手势上滑进历史
 *   收起标题行/chips/输入行且列表变高; 停滑 1.2s 不自恢复; 点按正文恢复;
 *   再收起后滑到底恢复; 生成中滑动不收起 (停止键可达)。
 * 手势说明: 滚动和点按都走 CDP / Playwright 真触摸链；每次拖动包含
 *   touchStart → 多次 touchMove → touchEnd，覆盖 WebView 真机的事件时序。 */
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

/* 假 LLM: 「慢答」延迟 3s 返回 (供生成中场景); 其余即时回一句话 */
await page.route("https://llm.test/**", async (route) => {
  let slow = false;
  try {
    const body = JSON.parse(route.request().postData() || "{}");
    const all = (body.messages || []).map(m => String(m.content || "")).join("\n");
    slow = all.includes("慢答");
  } catch (e) {}
  if (slow) await new Promise(r => setTimeout(r, 3000));
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content: "好的，我记下了。" }, finish_reason: "stop" }] }) });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof openAssistant === "function", null, { timeout: 15000 });
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });

/* ---------- A: 澄清卡长选项 ---------- */
await page.evaluate(() => {
  asstAskCard({ question: "这场空转的嘴仗，你想怎么救？", options: [
    "注入导演事件：刘唐的尸首抬到桥前，宋江佯装不知，先稳住林冲再说后续如何处置",
    "让林冲停止说教，掉转马头收兵回营",
    "短选项",
  ], recommend: null });
});
await page.waitForSelector(".asst_ask", { timeout: 5000 });
const geoA = await page.evaluate(() => {
  const win = document.getElementById("asst_win").getBoundingClientRect();
  const card = document.querySelector(".asst_ask");
  const cr = card.getBoundingClientRect();
  const ops = [...card.querySelectorAll(".asst_ask_op")].map(b => {
    const r = b.getBoundingClientRect();
    return { right: r.right, h: r.height, sw: b.scrollWidth, cw: b.clientWidth, ws: getComputedStyle(b).whiteSpace };
  });
  return { winRight: win.right, cardRight: cr.right, cardLeft: cr.left, ops };
});
ok("A 卡片不超面板右界", geoA.cardRight <= geoA.winRight + 1, geoA);
ok("A 每个选项右界不超卡片右界", geoA.ops.every(o => o.right <= geoA.cardRight + 1), geoA.ops);
ok("A 长选项文本不再横向溢出", geoA.ops.every(o => o.sw <= o.cw + 1), geoA.ops);
ok("A 长选项已换行(高度大于单行)", geoA.ops[0].h > geoA.ops[2].h + 10, geoA.ops.map(o => o.h));
ok("A 选项 white-space 已放行换行", geoA.ops.every(o => o.ws === "normal"), geoA.ops.map(o => o.ws));

/* ---------- B: 面板沉浸式 ---------- */
const fill = () => page.evaluate(() => {
  const box = document.getElementById("asst_msgs");
  for (let i = 0; i < 30; i++)
    asstSay("第" + (i + 1) + "条历史消息：这是一段足够长的答复文本，用来把小助手的对话区撑出可滚动的高度，让我们可以向上滑动翻看历史记录，验证沉浸式收起与恢复的完整链路。", i % 2 === 0);
  return { sh: box.scrollHeight, ch: box.clientHeight, st: box.scrollTop };
});
const dims = async () => page.evaluate(() => {
  const q = (sel) => { const el = document.querySelector(sel); return el ? el.offsetHeight : -1; };
  const box = document.getElementById("asst_msgs");
  return { head: q(".asst_head"), chips: q("#asst_chips"), input: q(".asst_input"),
           msgsH: box.clientHeight, st: box.scrollTop, sh: box.scrollHeight,
           dist: box.scrollHeight - box.clientHeight - box.scrollTop,
           imm: (typeof __asstImm !== "undefined" && __asstImm) ? __asstImm.on : null,
           armed: (typeof __asstImm !== "undefined" && __asstImm) ? __asstImm.armed : null };
});
const filled = await fill();
ok("B 对话区可滚动", filled.sh > filled.ch * 2, filled);
const d0 = await dims();
ok("B 进面板默认全显示", d0.head > 30 && d0.chips > 20 && d0.input > 30 && d0.imm === false, d0);

/* 程序化滚动 (未武装) 不许收起 */
await page.evaluate(() => { const b = document.getElementById("asst_msgs"); b.scrollTop = 0; });
await page.waitForTimeout(500);
let d = await dims();
ok("B 程序化滚到顶不收起(未武装)", d.imm === false && d.head > 30, d);
await page.evaluate(() => { const b = document.getElementById("asst_msgs"); b.scrollTop = b.scrollHeight; });
await page.waitForTimeout(300);

/* 真触摸链：在消息区上滑进入历史，触发真实 touchstart/move/end + 原生滚动 */
const cdp = await ctx.newCDPSession(page);
const touchSwipe = async (dy) => {
  const pt = await page.evaluate(() => {
    const r = document.getElementById("asst_msgs").getBoundingClientRect();
    return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
  });
  const steps = 8;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: pt.x, y: pt.y, id: 1 }] });
  for(let i = 1; i <= steps; i++){
    await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: pt.x, y: Math.round(pt.y + dy * i / steps), id: 1 }] });
    await page.waitForTimeout(25);
  }
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await page.waitForTimeout(120);
};
await touchSwipe(500); await touchSwipe(500); await touchSwipe(500);
await page.waitForTimeout(500);
d = await dims();
ok("B 上滑进历史后已武装并收起", d.armed === true && d.imm === true, d);
ok("B 标题行已收起", d.head <= 1, d);
ok("B chips 已收起", d.chips <= 1, d);
ok("B 输入行已收起", d.input <= 1, d);
ok("B 列表可见高度变大", d.msgsH > d0.msgsH + 100, { before: d0.msgsH, after: d.msgsH });

/* 停滑不自恢复 */
await page.waitForTimeout(1200);
d = await dims();
ok("B 停滑 1.2s 不自恢复", d.imm === true && d.head <= 1, d);

/* 点按正文恢复 (tap 落在消息文本上) */
const msgPt = await page.evaluate(() => {
  const box = document.getElementById("asst_msgs");
  const els = [...box.querySelectorAll(".asst_msg")];
  const vis = els.find(e => { const r = e.getBoundingClientRect(); const br = box.getBoundingClientRect();
    return r.bottom > br.top + 60 && r.top < br.bottom - 60; });
  const r = vis.getBoundingClientRect();
  return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + Math.min(20, r.height / 2)) };
});
await page.touchscreen.tap(msgPt.x, msgPt.y);
await page.waitForTimeout(600);
d = await dims();
ok("B 点按正文恢复 chrome", d.imm === false && d.head > 30 && d.input > 30, d);

/* 再收起, 然后滑到底恢复 */
await page.evaluate(() => { const b = document.getElementById("asst_msgs"); b.scrollTop = b.scrollHeight; });
await page.waitForTimeout(300);
await touchSwipe(500); await touchSwipe(500);
await page.waitForTimeout(400);
d = await dims();
ok("B 再次上滑收起", d.imm === true, d);
await touchSwipe(-600); await touchSwipe(-600); await touchSwipe(-600); await touchSwipe(-600);
await page.waitForTimeout(600);
d = await dims();
ok("B 滑到底恢复 chrome", d.imm === false && d.head > 30, d);

/* 生成中滑动不收起: 发起慢答, 趁在飞上滑 */
await page.fill("#asst_in", "慢答一下");
await page.evaluate(() => { sendAssistant(); }); /* 不等 Promise: evaluate 会等异步函数跑完, 就测不到在飞状态 */
await page.waitForFunction(() => {
  const b = document.getElementById("asst_stop");
  return b && b.style.display !== "none";
}, null, { timeout: 5000 });
await touchSwipe(500); await touchSwipe(500); await touchSwipe(500);
await page.waitForTimeout(400);
d = await dims();
ok("B 生成中上滑不收起(停止键可达)", d.imm === false && d.input > 30, d);
const stopVisible = await page.evaluate(() => {
  const b = document.getElementById("asst_stop");
  const r = b.getBoundingClientRect();
  return b.style.display !== "none" && r.height > 0;
});
ok("B 生成中停止键可见", stopVisible);
await page.waitForFunction(() => {
  const msgs = [...document.querySelectorAll(".asst_msg.ai")].map(e => e.textContent).join(" ");
  return msgs.includes("记下了");
}, null, { timeout: 8000 });
ok("B 慢答最终落地", true);

console.log("asstimm: " + pass + " pass, " + fail + " fail");
await browser.close();
process.exit(fail ? 1 : 0);
