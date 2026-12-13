/* 回归（2026-12-13 真机旧报复燃）：聊天页点一下正文，页面会「回弹一下（跳动）」。
 *
 * 真浏览器实测（360x800 / Pixel 7 触摸仿真，本文件可复跑）：
 *  A. 触摸链点正文前后 300ms：chatlog.scrollTop、首条可见消息顶边、DOM 子节点数
 *     全部不变（Δ0px），沉浸/栏位/asst_fab.away 都没动 —— 排除「工具条撑高→滚动锚定 /
 *     沉浸显隐补偿 / 点击触发 renderChat / away 类显隐」四个候选。
 *  B. 真正在动的是按压态：a11y.js 给带 onclick 的 .msg 补 role="button"，
 *     ui42.css 的 [role="button"]:active{transform:scale(.97)} 于是命中整条消息。
 *     实测 332px 宽的消息按下后 getBoundingClientRect 变成 x+4.7 / width-9.3 /
 *     y+1.5 / height-1.5（transform:matrix(.9718…)），松手 .12s 过渡弹回。
 *     7ef0ca6 只摘掉了 .bubble:active，这条 a11y→[role="button"] 链仍在，故「老毛病没改掉」。
 *  C. 附带：点按短的我方消息时 .msgtools 的固有宽度把 shrink-to-fit 的 .msg.me 撑宽，
 *     气泡 x -67px / width +67px（工具条消失再弹回 = 横向跳动）。
 *
 * headless shell 的触摸链不派发 :active（项目 7ef0ca6 提交里已记录），
 * 所以 B 用真实浏览器鼠标按压激活同一个 :active 规则；A/C 仍走 CDP 真实触摸链。
 *
 * 跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/tap-rebound.mjs
 *      （需先起 www 静态服务，默认 8901） */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra === undefined ? "" : " " + JSON.stringify(extra).slice(0, 400)));
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errs = [];
page.on("pageerror", e => errs.push(e.message));
await page.addInitScript(() => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "k", model: "m" }));
} catch (e) {} });
await page.goto(BASE);
await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 15000 });
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
try {
  const op = page.locator("#opensheet.on .opitem").first();
  await op.waitFor({ state: "visible", timeout: 5000 });
  await op.tap();
} catch (e) { /* 无开场选择时已直接进场 */ }
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });

/* 夹具：短我方消息 + 中等 AI 消息交替，足够可滚 */
await page.evaluate(() => {
  const U = ["嗯。", "好。", "继续。", "我在。"];
  const A = ["她点点头，没有再多说什么，只是把窗子推开了一点，让夜里的凉风慢慢灌进来。", "风从院子里灌进来，吹得灯芯微微发抖，她把袖子拢了拢，仍旧坐着没有动。"];
  const h = [];
  for (let i = 0; i < 22; i++) h.push(i % 2
    ? { role: "assistant", content: A[i % A.length] + "（" + i + "）", ts: 1700000000000 + i * 60000 }
    : { role: "user", content: U[i % U.length], ts: 1700000000000 + i * 60000 });
  saveHist("nd_chat_honglou_full_林黛玉", h);
  __chatRenderSig = null;
  renderChat();
  try { twStop(); } catch (e) {}
});
await page.waitForTimeout(1000);

const hideTools = () => page.evaluate(() => document.querySelectorAll("#chatlog .msg.show-tools").forEach(m => m.classList.remove("show-tools")));
const setScroll = (v) => page.evaluate((v) => { document.getElementById("chatlog").scrollTop = v; }, v);
const cdp = await ctx.newCDPSession(page);
async function touchTap(x, y, hold = 80) {
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y, id: 1 }] });
  await page.waitForTimeout(hold);
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}
async function pointOf(idx) {
  return page.evaluate((idx) => {
    const el = [...document.querySelectorAll("#chatlog .msg")][idx];
    const b = el.querySelector(".bubble").getBoundingClientRect();
    return { x: Math.round(b.x + b.width / 2), y: Math.round(b.y + Math.min(b.height / 2, 22)) };
  }, idx);
}

/* ---------- A. 触摸链点正文：滚动与首行稳定 ---------- */
console.log("case A: 360x800 触摸链点正文，scrollTop / 首行位置前后 300ms");
await hideTools();
await setScroll(700);
await page.waitForTimeout(450);
const target = await page.evaluate(() => {
  const l = document.getElementById("chatlog"), lr = l.getBoundingClientRect();
  const msgs = [...l.querySelectorAll(".msg")];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i], r = m.getBoundingClientRect();
    if (!m.classList.contains("me") && r.top > lr.top + 100 && r.bottom < lr.bottom - 40 && r.height < 160) return i;
  }
  return msgs.length - 1;
});
await page.evaluate((idx) => {
  const el = [...document.querySelectorAll("#chatlog .msg")][idx];
  const l = document.getElementById("chatlog");
  window.__samples = [];
  const t0 = performance.now();
  (function tick() {
    const r = el.getBoundingClientRect(), b = el.querySelector(".bubble").getBoundingClientRect(), lr = l.getBoundingClientRect();
    let first = null;
    for (const m of l.querySelectorAll(".msg")) { const rr = m.getBoundingClientRect(); if (rr.bottom > lr.top + 1) { first = { id: m.id, top: +rr.top.toFixed(2) }; break; } }
    window.__samples.push({ t: Math.round(performance.now() - t0), st: +l.scrollTop.toFixed(2), msgTop: +r.top.toFixed(2), bubTop: +b.top.toFixed(2),
      bubX: +b.x.toFixed(2), bubW: +b.width.toFixed(2), first, imm: document.body.classList.contains("immersive"),
      bars: window.__barsVisible, away: (document.getElementById("asst_fab") || {}).className || "", children: l.children.length,
      tools: el.classList.contains("show-tools") });
    if (performance.now() - t0 < 650) requestAnimationFrame(tick);
  })();
}, target);
const pt = await pointOf(target);
await touchTap(pt.x, pt.y);
await page.waitForTimeout(420);
const S = await page.evaluate(() => window.__samples);
const range = (k) => Math.max(...S.map(s => s[k])) - Math.min(...S.map(s => s[k]));
const firstRange = Math.max(...S.map(s => s.first.top)) - Math.min(...S.map(s => s.first.top));
t("A1: 点正文后 scrollTop 不动（Δ" + range("st").toFixed(2) + "px）", range("st") <= 1, { range: range("st") });
t("A2: 首条可见消息顶边不动（Δ" + firstRange.toFixed(2) + "px）", firstRange <= 1, { firstRange });
t("A3: 被点消息顶边/气泡顶边不动（Δ" + range("msgTop").toFixed(2) + "/" + range("bubTop").toFixed(2) + "px）", range("msgTop") <= 1 && range("bubTop") <= 1, { msgTop: range("msgTop"), bubTop: range("bubTop") });
t("A4: 不触发沉浸/栏位显隐（bars 恒显示、immersive 恒 false）", S.every(s => s.bars === true && s.imm === false), { bars: S.map(s => s.bars), imm: S.map(s => s.imm) });
t("A5: 不触发 renderChat（#chatlog 子节点数不变）", range("children") === 0, { children: [...new Set(S.map(s => s.children))] });
t("A6: 不触发 away 类（asst_fab 恒不 away）", S.every(s => !/\baway\b/.test(s.away)), { away: [...new Set(S.map(s => s.away))] });
t("A7: 工具条确实按点按弹出", S[S.length - 1].tools === true, { tools: S[S.length - 1].tools });

/* ---------- B. 按压态：整条消息不许缩放回弹 ---------- */
console.log("case B: 按住正文 120ms —— [role=\"button\"]:active 的整条消息缩放");
await hideTools();
await setScroll(700);
await page.waitForTimeout(400);
const idxB = await page.evaluate(() => {
  const l = document.getElementById("chatlog"), lr = l.getBoundingClientRect();
  const msgs = [...l.querySelectorAll(".msg")];
  for (let i = 0; i < msgs.length; i++) {
    const r = msgs[i].getBoundingClientRect();
    if (r.top > lr.top + 80 && r.bottom < lr.bottom - 120) return i;
  }
  return 0;
});
const ptB = await pointOf(idxB);
const roleB = await page.evaluate((i) => [...document.querySelectorAll("#chatlog .msg")][i].getAttribute("role"), idxB);
const beforeB = await page.evaluate((i) => {
  const m = [...document.querySelectorAll("#chatlog .msg")][i], b = m.querySelector(".bubble").getBoundingClientRect();
  const cs = getComputedStyle(m);
  return { tf: cs.transform, trans: cs.transitionProperty, x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
}, idxB);
await page.mouse.move(ptB.x, ptB.y);
await page.mouse.down();
await page.waitForTimeout(140);
const duringB = await page.evaluate((i) => {
  const m = [...document.querySelectorAll("#chatlog .msg")][i], b = m.querySelector(".bubble").getBoundingClientRect();
  return { active: m.matches(":active"), tf: getComputedStyle(m).transform, x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
}, idxB);
await page.mouse.up();
await page.waitForTimeout(70);
const afterB = await page.evaluate((i) => {
  const m = [...document.querySelectorAll("#chatlog .msg")][i], b = m.querySelector(".bubble").getBoundingClientRect();
  return { tf: getComputedStyle(m).transform, x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
}, idxB);
await page.waitForTimeout(220);
const settledB = await page.evaluate((i) => {
  const m = [...document.querySelectorAll("#chatlog .msg")][i], b = m.querySelector(".bubble").getBoundingClientRect();
  return { tf: getComputedStyle(m).transform, x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
}, idxB);
const isIdentity = (tf) => tf === "none" || /^matrix\(1, 0, 0, 1, 0, 0\)$/.test(tf);
t("B0: .msg 走 a11y 的 role=button 链（本 bug 的前提）", roleB === "button", { role: roleB });
t("B1: 按住正文时消息不缩放（transform=" + duringB.tf + "）", isIdentity(duringB.tf), { during: duringB, before: beforeB });
t("B2: 按压期间气泡几何不变（Δx/Δw/Δy/Δh ≤ 0.5px）",
  Math.abs(duringB.x - beforeB.x) <= 0.5 && Math.abs(duringB.w - beforeB.w) <= 0.5 &&
  Math.abs(duringB.y - beforeB.y) <= 0.5 && Math.abs(duringB.h - beforeB.h) <= 0.5,
  { before: beforeB, during: duringB });
t("B3: 松手 70ms 内无缩放残留（" + afterB.tf + "）", isIdentity(afterB.tf), { after: afterB });
t("B4: 300ms 后完全还原（Δx/Δw ≤ 0.5px）", Math.abs(settledB.x - beforeB.x) <= 0.5 && Math.abs(settledB.w - beforeB.w) <= 0.5, { before: beforeB, settled: settledB });
t("B5: 消息行 transition 不含 transform（实际 " + beforeB.trans + "）", !/transform/.test(beforeB.trans), { trans: beforeB.trans });

/* ---------- C. 短我方消息：工具条出现不许撑宽气泡 ---------- */
console.log("case C: 点按短我方消息，工具条浮现不改变气泡横向几何");
await hideTools();
await setScroll(700);
await page.waitForTimeout(400);
const idxC = await page.evaluate(() => {
  const l = document.getElementById("chatlog"), lr = l.getBoundingClientRect();
  const msgs = [...l.querySelectorAll(".msg")];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i], r = m.getBoundingClientRect();
    if (m.classList.contains("me") && !m.classList.contains("narr") && r.top > lr.top + 120 && r.bottom < lr.bottom - 120 && m.querySelector(".bubble").getBoundingClientRect().width < 200) return i;
  }
  return -1;
});
if (idxC < 0) {
  t("C0: 夹具里能找到一条可见的短我方消息", false);
} else {
  const beforeC = await page.evaluate((i) => {
    const m = [...document.querySelectorAll("#chatlog .msg")][i], b = m.querySelector(".bubble").getBoundingClientRect();
    return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2) };
  }, idxC);
  const ptC = await pointOf(idxC);
  await touchTap(ptC.x, ptC.y);
  await page.waitForTimeout(380);
  const afterC = await page.evaluate((i) => {
    const m = [...document.querySelectorAll("#chatlog .msg")][i], b = m.querySelector(".bubble").getBoundingClientRect();
    return { x: +b.x.toFixed(2), y: +b.y.toFixed(2), w: +b.width.toFixed(2), h: +b.height.toFixed(2), tools: m.classList.contains("show-tools") };
  }, idxC);
  t("C1: 工具条已弹出", afterC.tools === true);
  t("C2: 短我方气泡 x/宽不动（Δx " + (afterC.x - beforeC.x).toFixed(2) + "px / Δw " + (afterC.w - beforeC.w).toFixed(2) + "px）",
    Math.abs(afterC.x - beforeC.x) <= 0.5 && Math.abs(afterC.w - beforeC.w) <= 0.5, { before: beforeC, after: afterC });
  t("C3: 气泡顶边不动（Δy " + (afterC.y - beforeC.y).toFixed(2) + "px）", Math.abs(afterC.y - beforeC.y) <= 0.5, { before: beforeC, after: afterC });
}

t("D1: 无页面异常", errs.length === 0, errs);
await browser.close();
console.log(`tap-rebound: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
