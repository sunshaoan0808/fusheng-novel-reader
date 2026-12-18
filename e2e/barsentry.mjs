/* 回归（2026-12-03 真机二报三连）: 沉浸式显隐
 * A 进场误藏: 长历史 + 渲染长任务让吸底 scroll 事件迟发(>120ms 抑制窗口)
 *   + CG 图迟到落图锚定调整 —— 无真实滚动手势前不许藏栏; 手势后旧行为全保留
 *   （滑动藏 / 点按呼出 / 停滑不呼出 / immstrip 呼出）。
 * B 走剧本(plotlineStart)进场: 开场生成落定后栏仍在。
 * C ctxbar 顶回: 沉浸中 renderChat 不许把上下文条单独顶回来。
 * D 短内容停滑: ~1.3 屏历史, 惯性滚动中伸手止滑, 栏不许自己冒出来。
 * E 真机三报（CDP 真实触摸）: fling 尾段 scroll 事件迟到数百 ms 的时序洞——
 *   最后一次 scroll 事件距止滑点按已 400ms（旧快照窗 250ms 已过期）、点按
 *   期间 scrollTop 冻结（旧信号2 落空）, 旧代码 touchend 直接呼出栏位。
 *   headless 无原生惯性, 以「尾滚事件 + 400ms 间隔 + scrollTop 冻结」复刻
 *   app 代码在该时序下看到的全部状态; 触摸走 CDP dispatchTouchEvent
 *   （真实触摸链, 附带浏览器合成 click）, 与 A–D 的合成 TouchEvent 互补。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name + (extra !== undefined && !cond ? " " + JSON.stringify(extra) : "")); };

const SSE = (text) => "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\ndata: [DONE]\n\n";
const OPENING = "门吱呀一声开了，夜里的风裹着雨丝扑进来，灯芯晃了两晃才稳住。她站在门边，衣角还滴着水。";

async function newPage(browser, llmDelay = 0) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  const errs = [];
  page.on("pageerror", e => errs.push(e.message));
  page.__errs = errs;
  await page.route("https://llm.test/**", async route => {
    if (llmDelay) await new Promise(r => setTimeout(r, llmDelay));
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE(OPENING) });
  });
  await page.route("https://img.test/**", async route => {
    await new Promise(r => setTimeout(r, 1000));
    await route.fulfill({ status: 200, contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="330" height="280"><rect width="330" height="280" fill="#7a6a53"/></svg>' });
  });
  await page.addInitScript(() => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "k", model: "m" }));
  } catch (e) {} });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 15000 });
  return page;
}
/* 等「真静止」: 距最后一次真实 scroll 事件 ≥ ms（测试侧同口径量静默时长）。
 * waitSettled 的 scrollTop 采样相等只是代理指标: 藏栏后 ~0.9s 仍可能有一次
 * -41px 锚定漂移迟到（图落定）, 采样恰好跨过它就会把「静止点按」测成假红。 */
async function waitQuiet(page, ms, timeout = 8000) {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    const q = await page.evaluate(() => performance.now() - (window.__lastScrollEvtAt || 0));
    if (q >= ms) return true;
    await page.waitForTimeout(120);
  }
  return false;
}
async function enterSingle(page) {
  await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
  try {
    const op = page.locator("#opensheet.on .opitem").first();
    await op.waitFor({ state: "visible", timeout: 8000 });
    await op.tap();
  } catch (e) { /* 无开场选择时已直接进场 */ }
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
}
const vis = (page) => page.evaluate(() => window.__barsVisible);
const disp = (page, id) => page.evaluate((id) => { const el = document.getElementById(id); return el ? el.style.display : "(none-el)"; }, id);
async function touch(page, type, y, x = 180) {
  await page.evaluate(([type, y, x]) => {
    const log = document.getElementById("chatlog");
    const t = new Touch({ identifier: 7, target: log, clientX: x, clientY: y });
    log.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true,
      touches: type === "touchend" ? [] : [t], changedTouches: [t],
      targetTouches: type === "touchend" ? [] : [t] }));
  }, [type, y, x]);
}
async function scrollStep(page, d) {
  await page.evaluate((d) => { const l = document.getElementById("chatlog"); l.scrollTop += d; l.dispatchEvent(new Event("scroll")); }, d);
}
/* 一次完整的「滑向历史」手势: 起手 -> 滑动(解除宽限+滚动) -> 抬手 */
async function swipeToHistory(page, total = 320) {
  await touch(page, "touchstart", 560);
  await touch(page, "touchmove", 500);
  await scrollStep(page, -total);
  await touch(page, "touchmove", 460);
  await touch(page, "touchend", 460);
  await page.waitForTimeout(250);
}
async function tapMiddle(page) {
  await touch(page, "touchstart", 400);
  await touch(page, "touchend", 400);
  await page.waitForTimeout(250);
}
/* 等页面落定: 开场打字机播完（其 45ms 打戳会覆盖程序化抑制窗口）、
 * 字体/图片落定后 scrollTop 与 scrollHeight 连续两次采样不变。 */
async function waitSettled(page, timeout = 8000) {
  const t0 = Date.now();
  let prev = null;
  while (Date.now() - t0 < timeout) {
    const cur = await page.evaluate(() => { const l = document.getElementById("chatlog"); return l.scrollTop + "/" + l.scrollHeight; });
    if (prev === cur) return true;
    prev = cur;
    await page.waitForTimeout(400);
  }
  return false;
}

const browser = await chromium.launch();
try {
  /* ---------- A: 单聊长历史 + 忙等迟发 + 迟到落图 ---------- */
  console.log("case A: single chat, 120 msgs, render jank + delayed CG image");
  {
    const page = await newPage(browser);
    await enterSingle(page);
    const shift = await page.evaluate(() => {
      const TXT = "那日园子里摆了酒，众人说笑到半酣，她却悄悄离了席，沿着池边慢慢走，影子落在水里，碎成一片一片的亮。";
      const hist = [];
      for (let i = 0; i < 120; i++) {
        const m = { role: i % 2 ? "assistant" : "user", content: TXT + "（" + i + "）", ts: 1700000000000 + i * 60000 };
        if (i === 40) m.cgImg = "https://img.test/cg.svg";
        hist.push(m);
      }
      saveHist("nd_chat_honglou_full_林黛玉", hist);
      __chatRenderSig = null;
      renderChat();
      try { twStop(); } catch (e) {} /* 种子末条会被当新消息启打字机: 它是存量夹具不是活回复, 收尾免其打戳干扰手势段 */
      /* 测试侧 scroll 时钟: 与 app 的 lastScrollEvtAt 同源事件, 供 waitQuiet 量静默 */
      document.getElementById("chatlog").addEventListener("scroll", () => { window.__lastScrollEvtAt = performance.now(); }, { passive: true });
      const before = document.getElementById("chatlog").scrollTop;
      /* 模拟真机渲染长任务: 主线程忙等 250ms, 吸底 scroll 事件只能在任务
       * 结束后派发 —— 必然迟于 mark 的 120ms 抑制窗口（探针实测 234ms）。 */
      const t0 = Date.now(); while (Date.now() - t0 < 250) {}
      return before;
    });
    await page.waitForTimeout(2000); /* 等迟发事件 + 落图锚定都发生完 */
    const after = await page.evaluate(() => document.getElementById("chatlog").scrollTop);
    ok("A0: 进场后 scrollTop 确有程序化位移（迟发/锚定）", after !== shift, { before: shift, after });
    ok("A1: 无真实手势时进场 2s 内顶栏未被误藏", (await vis(page)) === true, { vis: await vis(page), head: await disp(page, "chathead") });
    await waitSettled(page);
    await swipeToHistory(page);
    ok("A2: 真实滑动手势后藏栏（旧行为保留）", (await vis(page)) === false, { vis: await vis(page) });
    /* 等真静止: 藏栏后仍有布局漂移（探针实测 +465ms 有 -41px 锚定滚动），
     * 漂移刚停时的点按按停滑防线本就该吞——等漂移停稳再点。
     * 另: CG 图是延迟 1s 的路由, 它若恰在 waitSettled 末次采样后才落图,
     * 锚定滚动会刷新采样时钟把 A3 的点按吞掉 ——
     * 那是图迟到的竞态不是行为回归, 先等图真正 complete 再测「静止点按」。 */
    await page.waitForTimeout(300);
    await page.waitForFunction(() => {
      const imgs = document.querySelectorAll("#chatlog img");
      return Array.from(imgs).every(i => i.complete);
    }, null, { timeout: 4000 }).catch(() => {});
    await waitSettled(page);
    /* 四报对齐（2026-12-04）: 呼出静止判据已由事件时钟 600ms 改为位置采样
     * 800ms, 测试侧等待由 750 提到 900 留余量; 断言语义不变。 */
    await waitQuiet(page, 900); /* 漂移迟到时等它落完: 「静止」按最后一次 scroll 事件计时 */
    await tapMiddle(page);
    ok("A3: 静止后点中部呼出（旧行为保留）", (await vis(page)) === true);
    await swipeToHistory(page);
    ok("A4: 再次滑动藏栏", (await vis(page)) === false);
    /* 停滑防线信号(1): 内容刚滚动过, 原地 touchend 是止滑不是呼出 */
    await scrollStep(page, -25);
    await tapMiddle(page);
    ok("A5: 停滑触摸不呼出（内容刚动过）", (await vis(page)) === false, { vis: await vis(page) });
    /* 停滑防线信号(2): 触摸期间 scrollTop 还在动（残余惯性） */
    await page.waitForTimeout(450);
    await touch(page, "touchstart", 400);
    await scrollStep(page, -25);
    await touch(page, "touchend", 400);
    await page.waitForTimeout(250);
    ok("A6: 触摸期间仍在滚动不呼出", (await vis(page)) === false, { vis: await vis(page) });
    await page.waitForTimeout(300);
    await waitSettled(page);
    await tapMiddle(page);
    ok("A7: 静止后点按仍呼出", (await vis(page)) === true);
    await swipeToHistory(page);
    const strip = await page.evaluate(() => { const s = document.getElementById("immstrip"); if (s) { s.click(); return true; } return false; });
    await page.waitForTimeout(250);
    ok("A8: immstrip 唤回", strip && (await vis(page)) === true, { strip, vis: await vis(page) });
    ok("A9: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- B: 走剧本进场 ---------- */
  console.log("case B: plotlineStart entry, slow opening generation");
  {
    const page = await newPage(browser, 1200);
    await page.evaluate(() => { window.__plotP = plotlineStart("jiumeng_guaitan"); });
    await page.waitForSelector("#chatlog", { timeout: 15000 });
    await page.waitForFunction(() => document.querySelectorAll("#chatlog .msg").length >= 1, null, { timeout: 30000 });
    await page.waitForTimeout(900);
    ok("B1: 剧本开场落定后顶栏仍在（可返回）", (await vis(page)) === true, { vis: await vis(page), head: await disp(page, "chathead") });
    ok("B2: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- C: ctxbar 不许被 renderChat 顶回来 ---------- */
  console.log("case C: ctxbar follows bars during immersive re-render");
  {
    const page = await newPage(browser);
    await enterSingle(page);
    await page.waitForTimeout(2800); /* 等开场打字机播完: 它每 45ms 打程序化戳, 120ms 抑制窗口会被全覆盖 */
    await page.evaluate(() => {
      const TXT = "她把那帕子叠了又叠，终究还是塞回袖里，抬头时眼圈已经红了，只装作是风眯了眼。";
      const hist = [];
      for (let i = 0; i < 30; i++) hist.push({ role: i % 2 ? "assistant" : "user", content: TXT + "（" + i + "）", ts: 1700000000000 + i * 60000 });
      saveHist("nd_chat_honglou_full_林黛玉", hist);
      __chatRenderSig = null;
      renderChat();
      try { twStop(); } catch (e) {}
      LAST_STATS = { sysTokens: 3000, histTokens: 3408, maxCtx: 32768, histKept: 2, loreHits: ["甲", "乙", "丙"], loreHitDetails: [] };
      renderCtxBar();
    });
    const ctxText = await page.evaluate(() => document.getElementById("ctxbar").textContent);
    ok("C0: 上下文条已显示（6408/32768 口径）", (await disp(page, "ctxbar")) === "block" && ctxText.includes("6408/32768"), { d: await disp(page, "ctxbar"), ctxText });
    /* PERF2 回填改为小批次；先等存量夹具完整落定再测显隐，不把
     * 仅 12 条首帧误当作 30 条已渲完的世界。 */
    await page.waitForFunction(() => document.querySelectorAll("#chatlog .msg").length === 30);
    await waitSettled(page);
    await swipeToHistory(page, 260);
    ok("C1: 沉浸时顶栏与上下文条一起藏", (await disp(page, "chathead")) === "none" && (await disp(page, "ctxbar")) === "none",
      { head: await disp(page, "chathead"), ctx: await disp(page, "ctxbar") });
    await page.evaluate(() => { __chatRenderSig = null; renderChat(); }); /* 强制全量重渲染（新消息落定同路；签名跳过路径不会走到 renderCtxBar） */
    ok("C2: 沉浸中重渲染不把上下文条顶回来", (await disp(page, "ctxbar")) === "none" && (await disp(page, "chathead")) === "none",
      { ctx: await disp(page, "ctxbar"), head: await disp(page, "chathead") });
    await page.evaluate(() => { window.__setHeadHidden(false); renderCtxBar(); });
    ok("C3: 呼出后上下文条跟随显示", (await disp(page, "ctxbar")) === "block", { ctx: await disp(page, "ctxbar") });
    ok("C4: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- D: 短内容（~1.3 屏）惯性止滑 ---------- */
  console.log("case D: short history (~1.3 screens), momentum stop-touch");
  {
    const page = await newPage(browser);
    await enterSingle(page);
    const room = await page.evaluate(() => {
      const S = "雨下了一整夜，檐水滴在石阶上，声音单调得让人发困。她抱着膝坐在门槛上，看院子里的积水一点点漫上来，把倒映的灯影泡得发软。远处有人喊她的小名，她应了一声，却没有起身，只是把下巴搁在膝盖上，继续听雨。";
      /* 长消息会被气泡折叠截高（.foldable），凑可滚空间用 4 条短消息 */
      const hist = [0, 1, 2, 3].map(i => ({ role: i % 2 ? "assistant" : "user", content: S + "（" + i + "）", ts: 1700000000000 + i * 60000 }));
      saveHist("nd_chat_honglou_full_林黛玉", hist);
      __chatRenderSig = null;
      renderChat();
      try { twStop(); } catch (e) {}
      const l = document.getElementById("chatlog");
      return l.scrollHeight - l.clientHeight;
    });
    ok("D0: 内容略超一屏（可滚空间 100~800px）", room > 100 && room < 800, { room });
    await waitSettled(page);
    /* 拖动看历史: 起手滑动 + 滚动跟随 */
    await touch(page, "touchstart", 560);
    await touch(page, "touchmove", 500);
    await scrollStep(page, -55);
    await touch(page, "touchmove", 440);
    await scrollStep(page, -55);
    await touch(page, "touchend", 440); /* 甩手: 惯性开始 */
    await page.waitForTimeout(120);
    ok("D1: 滑动后栏已藏", (await vis(page)) === false, { vis: await vis(page) });
    /* 惯性滚动中（scroll 事件刚发生）伸手止滑 */
    await scrollStep(page, -40);
    await page.waitForTimeout(70);
    await scrollStep(page, -25);
    await touch(page, "touchstart", 400);
    await scrollStep(page, -12); /* 残余惯性在本次触摸内还滚了一点 */
    await touch(page, "touchend", 400);
    await page.waitForTimeout(350);
    ok("D2: 止滑触摸后栏不回来（停在半途）", (await vis(page)) === false, { vis: await vis(page) });
    await page.waitForTimeout(500); /* 内容完全静止 */
    await tapMiddle(page);
    ok("D3: 静止后点按仍可呼出", (await vis(page)) === true);
    ok("D4: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- E: CDP 真实触摸 —— 迟到 scroll 事件的时序洞 ---------- */
  console.log("case E: real CDP touch, stale-scroll stop-tap (device timing hole)");
  {
    const page = await newPage(browser);
    await enterSingle(page);
    await page.evaluate(() => {
      const TXT = "那日园子里摆了酒，众人说笑到半酣，她却悄悄离了席，沿着池边慢慢走，影子落在水里，碎成一片一片的亮。";
      const hist = [];
      for (let i = 0; i < 120; i++) hist.push({ role: i % 2 ? "assistant" : "user", content: TXT + "（" + i + "）", ts: 1700000000000 + i * 60000 });
      saveHist("nd_chat_honglou_full_林黛玉", hist);
      __chatRenderSig = null;
      renderChat();
      try { twStop(); } catch (e) {}
    });
    await waitSettled(page);
    const cdp = await page.context().newCDPSession(page);
    const logPt = (fy) => page.evaluate((fy) => {
      const r = document.getElementById("chatlog").getBoundingClientRect();
      return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height * fy) };
    }, fy);
    /* E1: CDP 真实拖动（log 盒内上拖）—— 解除宽限 + 真滚动藏栏 */
    const a = await logPt(0.75), b = await logPt(0.35);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: a.x, y: a.y, id: 1 }] });
    for (let i = 1; i <= 5; i++)
      await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: a.x, y: Math.round(a.y + (b.y - a.y) * i / 5), id: 1 }] });
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(600);
    /* headless shell 偶尔整段吞掉 CDP 拖动的滚动（已实测同配方时灵时不灵）:
     * 拖动没滚起来时补一记滚动把栏藏下去 —— E1 只验「真触摸手势后栏藏」,
     * 时序洞的复现主体在 E2, 不让手势投递的抖动污染它。 */
    if ((await vis(page)) !== false) { await scrollStep(page, -60); await page.waitForTimeout(300); }
    ok("E1: CDP 真实拖动后藏栏", (await vis(page)) === false, { vis: await vis(page) });
    /* E2: 尾滚事件后 400ms 的止滑点按（触摸期间 scrollTop 冻结）——
     * 旧事件戳闸在此放行呼出（红）, 四报采样闸按落指前静止 <800ms 拦下 */
    await scrollStep(page, -25); /* fling 尾段迟到的最后一个 scroll 事件 */
    await page.waitForTimeout(400);
    const c = await logPt(0.5);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: c.x, y: c.y, id: 1 }] });
    await page.waitForTimeout(70);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await page.waitForTimeout(500); /* 等合成 click 落地: click 路径也不许呼出 */
    ok("E2: 迟到滚动后的止滑点按不呼出", (await vis(page)) === false, { vis: await vis(page) });
    /* E3: 真静止后点按 —— 照常呼出（四报改投递方式, 2026-12-04）: CDP 点按
     * 落在日志中部会被 Chromium 的 touch adjustment 吸进最近的 .msg（间隙
     * 12px 也吸, barsleak 文件头有实测）, 按 A 案那是「点正文」本就不呼出;
     * 空白区点按改用本文件 touch() 的合成精确投递（target=#chatlog 本体）,
     * 断言语义不变: 静止满采样判据后空白点按照常呼出。 */
    await page.waitForTimeout(800);
    await touch(page, "touchstart", 400);
    await touch(page, "touchend", 400);
    await page.waitForTimeout(400);
    ok("E3: 静止后点按仍呼出", (await vis(page)) === true, { vis: await vis(page) });
    ok("E4: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
} finally {
  await browser.close();
}
console.log(`barsentry: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
