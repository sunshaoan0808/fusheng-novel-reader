/* 回归（2026-12-04 用户实报「点正文回缩 + 输入栏自己弹出来」仪器化排查）:
 * 四条技术嫌疑排除后, 用户四报定性: 滑动被误判点按（真机 WebView 惯性滚动时
 * scroll 事件被节流/合并, 事件时间戳闸在真机失灵）+ 点正文呼出与工具条预期
 * 冲突。四报定版契约（2026-12-04）:
 * L1 静置: 藏栏后无任何输入, 栏不许自己回来（无定时器呼出路径）。
 * L2 流式: 流式回复期间/结束后, 栏不许自己回来（跟随滚动不呼出）。
 * L3 止滑+迟到 click（空白区点按, 隔离采样闸本身）: 止滑点按被采样闸拦下后,
 *    迟到 850ms 的 click 不许把栏复活; 真静止后空白点按照常呼出（对照）。
 * L4 消息内交互元素: 沉浸中点「展开全文」按钮, 栏不许回来且折叠要展开
 *    （immTapInteractive 豁免, 第一下直达）。
 * L5 A 案（四报拍板）: 静止点按消息正文不呼出栏, 只弹本条消息的工具条,
 *    日志可视高不变（无『回缩』）; 呼出热区只剩空白区/immstrip/键盘。
 * L6 事件饥饿（四报核心）: capture 相吞掉 #chatlog 的全部 scroll 事件, 再用
 *    rAF 连改 scrollTop 模拟真机节流下「内容在动、事件不到」——旧事件戳闸
 *    在此必红（戳已陈旧 >600ms 仍放行）; 新采样闸看 scrollTop 本身, 落指前
 *    800ms 内动过即拦。无头模拟不了节流的真实分布, 本条验的是构造性差异:
 *    事件时钟陈旧与采样时钟新鲜在同一时刻并存。
 * 空白区点按的投递（2026-12-04 实测）: CDP 真实触摸在密集日志里投递不出
 * 「点在日志本体」——Chromium 的 touch adjustment 会把间隙落点吸附进最近的
 * 可触元素（实测: 上下消息间 12px 间隙、横向偏 8px, elementsFromPoint 明明
 * 是 chatlog, touch target 仍被吸成 .msg 内的 msgcol）。故空白点按统一用
 * 合成 TouchEvent 精确投递 #chatlog 本体（barsentry 既有惯例）; 被测变量
 * （采样闸/事件饥饿/正文分流）与投递机制无关, 拖动滑动仍走 CDP 真手势。 */
import { chromium, devices } from "playwright";
import http from "http";

const slow = http.createServer((req, res) => {
  if (req.method === "OPTIONS") { res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "*" }); return res.end(); }
  if (req.url.includes("/v1/chat/completions")) {
    res.writeHead(200, { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*" });
    let i = 0;
    const iv = setInterval(() => {
      i++;
      if (i > 30) { res.write("data: [DONE]\n\n"); clearInterval(iv); return res.end(); }
      res.write("data: " + JSON.stringify({ choices: [{ delta: { content: "她把话听完，半晌没有作声。" } }] }) + "\n\n");
    }, 350);
    return;
  }
  res.writeHead(404); res.end();
});
await new Promise(r => slow.listen(8903, r));

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name + (extra !== undefined && !cond ? " " + JSON.stringify(extra) : "")); };
const SSE = (text) => "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\ndata: [DONE]\n\n";
const LONG = "那日园子里摆了酒，众人说笑到半酣，她却悄悄离了席，沿着池边慢慢走，影子落在水里，碎成一片一片的亮。她想起前几日的事，心里说不出是什么滋味，只觉得风里的桂花香一阵一阵的，教人眼眶发热。";

async function newPage(browser) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  page.__errs = [];
  page.on("pageerror", e => page.__errs.push(e.message));
  await page.route("https://llm.test/**", async route => {
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE("开场。") });
  });
  await page.addInitScript(() => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "k", model: "m" }));
  } catch (e) {} });
  await page.goto(BASE);
  await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 15000 });
  await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
  try { const op = page.locator("#opensheet.on .opitem").first(); await op.waitFor({ state: "visible", timeout: 8000 }); await op.tap(); } catch (e) {}
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  return page;
}
async function seed(page, n, withFold) {
  await page.evaluate(([n, LONG, withFold]) => {
    const hist = [];
    for (let i = 0; i < n; i++) hist.push({ role: i % 2 ? "assistant" : "user", content: LONG + "（" + i + "）", ts: 1700000000000 + i * 60000 });
    if (withFold) { hist.push({ role: "assistant", content: (LONG + " ").repeat(14), ts: 1700000000000 + n * 60000 }); hist.push({ role: "user", content: "嗯。", ts: 1700000000000 + (n + 1) * 60000 }); }
    saveHist("nd_chat_honglou_full_林黛玉", hist);
    __chatRenderSig = null; renderChat();
    try { twStop(); } catch (e) {}
    document.getElementById("chatlog").addEventListener("scroll", () => { window.__lastScrollEvtAt = Date.now(); }, { passive: true });
  }, [n, LONG, withFold]);
  await page.waitForTimeout(700);
}
async function cdpTouch(cdp, type, x, y, id = 1) {
  const map = { touchstart: "touchStart", touchmove: "touchMove", touchend: "touchEnd" };
  await cdp.send("Input.dispatchTouchEvent", { type: map[type], touchPoints: type === "touchend" ? [] : [{ x, y, id }] });
}
async function dragToHistory(page, cdp, rounds = 2) {
  const pt = (fy) => page.evaluate((fy) => { const r = document.getElementById("chatlog").getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height * fy) }; }, fy);
  for (let k = 0; k < rounds; k++) {
    const a = await pt(0.30), b = await pt(0.72);
    await cdpTouch(cdp, "touchstart", a.x, a.y);
    for (let i = 1; i <= 6; i++) { await cdpTouch(cdp, "touchmove", a.x, Math.round(a.y + (b.y - a.y) * i / 6)); await page.waitForTimeout(25); }
    await cdpTouch(cdp, "touchend", a.x, b.y);
    await page.waitForTimeout(350);
  }
}
async function waitQuiet(page, ms = 850) {
  const t0 = Date.now();
  while (Date.now() - t0 < 9000) {
    const q = await page.evaluate(() => Date.now() - (window.__lastScrollEvtAt || 0));
    if (q >= ms) return true;
    await page.waitForTimeout(120);
  }
  return false;
}
const vis = (page) => page.evaluate(() => window.__barsVisible);
async function visibleMsgPoint(page) {
  return page.evaluate(() => {
    for (const m of document.querySelectorAll("#chatlog .msg")) {
      const b = m.querySelector(".bubble") || m;
      const r = b.getBoundingClientRect();
      if (r.top > 140 && r.bottom < 660 && r.height > 30) return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + 24) };
    }
    return null;
  });
}
/* 空白区点按: 合成 TouchEvent 精确投递 #chatlog 本体（CDP 真触摸会被 touch
 * adjustment 吸进消息, 见文件头）。坐标取窗口中部（isTap 的 20%~80% 区）,
 * touchstart/touchend 同点、间隔 70ms（呼出时长判据 300ms 内）。 */
async function synthTapLog(page) {
  await page.evaluate(() => {
    const log = document.getElementById("chatlog");
    const x = Math.round(innerWidth / 2), y = Math.round(innerHeight / 2);
    const mk = (type) => {
      const t = new Touch({ identifier: 9, target: log, clientX: x, clientY: y });
      return new TouchEvent(type, { bubbles: true, cancelable: true, composed: true,
        touches: type === "touchend" ? [] : [t], changedTouches: [t],
        targetTouches: type === "touchend" ? [] : [t] });
    };
    log.dispatchEvent(mk("touchstart"));
    setTimeout(() => log.dispatchEvent(mk("touchend")), 70);
  });
  await page.waitForTimeout(200);
}
async function tapAt(page, cdp, x, y) {
  await cdpTouch(cdp, "touchstart", x, y);
  await page.waitForTimeout(70);
  await cdpTouch(cdp, "touchend", x, y);
  await page.waitForTimeout(450);
}

const browser = await chromium.launch();
try {
  /* ---------- L1: 静置不许自呼出 ---------- */
  console.log("case L1: idle after hide");
  {
    const page = await newPage(browser); await seed(page, 40, false);
    const cdp = await page.context().newCDPSession(page);
    await dragToHistory(page, cdp);
    ok("L1a: 滑动后藏栏", (await vis(page)) === false);
    let flipped = false;
    for (let i = 0; i < 16; i++) { await page.waitForTimeout(500); if (await vis(page)) { flipped = true; break; } }
    ok("L1b: 静置 8s 栏不自回来", !flipped && (await vis(page)) === false);
    ok("L1c: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- L2: 流式不许自呼出 ---------- */
  console.log("case L2: streaming while immersive");
  {
    const page = await newPage(browser); await seed(page, 40, false);
    const cdp = await page.context().newCDPSession(page);
    await page.evaluate(() => localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "http://127.0.0.1:8903/v1", key: "k", model: "m" })));
    await page.fill("#chat_in", "后来呢？");
    await page.click(".cbsend");
    await page.waitForTimeout(2500); /* 流进行中 */
    await dragToHistory(page, cdp);
    ok("L2a: 流式中滑去历史藏栏", (await vis(page)) === false, { vis: await vis(page) });
    let flipped = false, ended = false;
    for (let i = 0; i < 44 && !ended; i++) {
      await page.waitForTimeout(500);
      if (await vis(page)) flipped = true;
      const sf = await page.evaluate(() => typeof STREAMING !== "undefined" ? STREAMING : "?");
      if (sf === false && i > 6) ended = true;
    }
    await page.waitForTimeout(3000);
    if (await vis(page)) flipped = true;
    ok("L2b: 流结束全程 + 3s 栏不自回来", !flipped && (await vis(page)) === false);
    ok("L2c: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- L3: 止滑 + 迟到 click 不许复活 ---------- */
  console.log("case L3: stop-tap + delayed click");
  {
    const page = await newPage(browser); await seed(page, 40, false);
    const cdp = await page.context().newCDPSession(page);
    await dragToHistory(page, cdp);
    await page.evaluate(() => { const l = document.getElementById("chatlog"); l.scrollTop -= 25; }); /* fling 尾滚 */
    await page.waitForTimeout(50);
    const t0 = Date.now();
    await synthTapLog(page);
    ok("L3a: 止滑点按不呼出", (await vis(page)) === false);
    const remain = 850 - (Date.now() - t0);
    if (remain > 0) await page.waitForTimeout(remain);
    await page.evaluate(() => { const log = document.getElementById("chatlog"); log.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: innerWidth / 2, clientY: innerHeight / 2 })); });
    await page.waitForTimeout(400);
    ok("L3b: 迟到 850ms 的 click 不复活栏位", (await vis(page)) === false, { vis: await vis(page) });
    /* 对照: 等采样时钟证明静止 ≥900ms 后再点（新契约的静止口径就是采样时钟） */
    let quiet3 = false;
    for (let i = 0; i < 40 && !quiet3; i++) {
      quiet3 = await page.evaluate(() => (typeof window.__barsLastMoveAt === "function") && (Date.now() - window.__barsLastMoveAt()) >= 900);
      if (!quiet3) await page.waitForTimeout(150);
    }
    await synthTapLog(page);
    ok("L3c: 对照: 静止后空白区点按仍呼出", (await vis(page)) === true);
    ok("L3d: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- L4: 消息内按钮豁免 ---------- */
  console.log("case L4: fold toggle exemption");
  {
    const page = await newPage(browser); await seed(page, 10, true);
    const cdp = await page.context().newCDPSession(page);
    await dragToHistory(page, cdp, 1);
    await page.evaluate(() => {
      const l = document.getElementById("chatlog");
      const btn = document.querySelector(".bubble.foldable .foldtoggle");
      const lr = l.getBoundingClientRect(), br = btn.getBoundingClientRect();
      l.scrollTop += (br.top - lr.top) - 380;
    });
    await waitQuiet(page, 850);
    const pt = await page.evaluate(() => { const b = document.querySelector(".bubble.foldable .foldtoggle"); const r = b.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; });
    await tapAt(page, cdp, pt.x, pt.y);
    ok("L4a: 点展开全文栏不回来", (await vis(page)) === false, { vis: await vis(page) });
    ok("L4b: 折叠第一下即展开", await page.evaluate(() => !document.querySelector(".bubble.foldable").classList.contains("collapsed")));
    ok("L4c: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- L5: A 案（点正文不呼出, 只弹工具条） ---------- */
  console.log("case L5: tap on text = tools only, no reveal (A-plan)");
  {
    const page = await newPage(browser); await seed(page, 40, false);
    const cdp = await page.context().newCDPSession(page);
    await dragToHistory(page, cdp);
    await waitQuiet(page, 850);
    const hB = await page.evaluate(() => document.getElementById("chatlog").getBoundingClientRect().height);
    const pt = await visibleMsgPoint(page);
    await tapAt(page, cdp, pt.x, pt.y);
    ok("L5a: 静止点按正文不呼出栏（A 案）", (await vis(page)) === false, { vis: await vis(page) });
    ok("L5b: 点按正文弹出本条消息工具条（未被呼出逻辑误吞）",
      await page.evaluate(([x, y]) => { const el = document.elementFromPoint(x, y); const m = el && el.closest ? el.closest(".msg") : null; return !!m && m.classList.contains("show-tools"); }, [pt.x, pt.y]));
    const hA = await page.evaluate(() => document.getElementById("chatlog").getBoundingClientRect().height);
    ok("L5c: 日志可视高不变（无『回缩』）", Math.abs(hA - hB) < 5, { hB, hA });
    ok("L5d: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
  /* ---------- L6: 事件饥饿（真机节流模拟） ---------- */
  console.log("case L6: scroll-event starvation vs position sampler");
  {
    const page = await newPage(browser); await seed(page, 40, false);
    const cdp = await page.context().newCDPSession(page);
    await dragToHistory(page, cdp);
    ok("L6a0: 滑动后藏栏", (await vis(page)) === false);
    /* 备足上滚空间, 再装饥饿层: capture 相吞掉 #chatlog 的全部 scroll 事件
     * （app 与测试侧监听同被饿死）, 然后 rAF 连改 scrollTop 造惯性尾段。 */
    await page.evaluate(() => {
      const l = document.getElementById("chatlog");
      l.scrollTop = Math.max(1200, l.scrollTop);
      window.__starveScroll = (e) => { if (e.target && e.target.id === "chatlog") e.stopPropagation(); };
      window.addEventListener("scroll", window.__starveScroll, true);
      window.__fling = true;
      const step = () => { if (!window.__fling) return; l.scrollTop = Math.max(0, l.scrollTop - 6); requestAnimationFrame(step); };
      requestAnimationFrame(step);
    });
    await page.waitForTimeout(1300); /* 惯性尾段持续运动 ~1.3s, 事件全被吞 */
    await page.evaluate(() => { window.__fling = false; }); /* 手指落下止滑: 内容冻结 */
    await page.waitForTimeout(450);
    const clocks = await page.evaluate(() => ({
      evtAge: Date.now() - (window.__lastScrollEvtAt || 0),
      smpAge: (typeof window.__barsLastMoveAt === "function") ? (Date.now() - window.__barsLastMoveAt()) : -1,
    }));
    ok("L6a: 事件时钟已陈旧（>600ms, 饥饿成立）", clocks.evtAge > 600, clocks);
    ok("L6b: 采样时钟新鲜（<800ms, 采样抓住了事件漏掉的运动）", clocks.smpAge >= 0 && clocks.smpAge < 800, clocks);
    await synthTapLog(page);
    ok("L6c: 事件饥饿下的止滑点按不呼出（采样闸）", (await vis(page)) === false, { vis: await vis(page) });
    /* 收尾对照: 摘掉饥饿层, 等采样静止 ≥900ms, 空白点按恢复呼出 */
    await page.evaluate(() => { window.removeEventListener("scroll", window.__starveScroll, true); });
    let quiet = false;
    for (let i = 0; i < 40 && !quiet; i++) {
      quiet = await page.evaluate(() => (typeof window.__barsLastMoveAt === "function") && (Date.now() - window.__barsLastMoveAt()) >= 900);
      if (!quiet) await page.waitForTimeout(150);
    }
    await synthTapLog(page);
    ok("L6d: 对照: 真静止后空白点按仍呼出（闸不粘死）", (await vis(page)) === true, { vis: await vis(page) });
    ok("L6e: 无页面异常", page.__errs.length === 0, page.__errs);
    await page.context().close();
  }
} finally { await browser.close(); slow.close(); }
console.log(`barsleak: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
