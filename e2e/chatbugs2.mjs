/* 聊天体验二修 e2e（2026-12-14）：
 * 1) 流式回复必须「增量格式化」：markdown 与旁白/对白分排随 token 到达即时成型，
 *    不再先用 textContent 裸文本、等生成完再一次性 md。长回复（>1200 字）的打字机
 *    重播同理——播放中气泡里就得有 .seg / <b>，不许出现纯文本中间态。
 * 2) 沉浸态细输入条（#immstrip）滑动时让路，只有「滑到底（离底 <48px）+ 停稳
 *    （防抖 400ms）」才放回；停在历史中间不弹，底部停稳前也不许提前弹。
 * 网络：本地 0 端口 SSE 服务；只对带「流式格式测试」的请求流式输出，其余请求
 * （进场寒暄等）立即返回短回复，避免把进场也拖成 2 秒。 */
import { chromium, devices } from "playwright";
import http from "http";

const SSE = (text) => "data: " + JSON.stringify({ choices: [{ delta: { content: text } }] }) + "\n\n";
const LONG_TAIL = "雨声顺着檐角滴下来，一滴一滴，敲在青石板上，也敲在她心里。她把手贴在门框上，指尖被夜风吹得发凉，却仍旧没有收回来的意思。院里的灯影被雨丝切碎，落在她脸上明明灭灭，像许多年前某个同样潮湿的夜晚。她想起那日也是这样站在门口，等一个迟迟不归的人，等到灯芯烧短了一截，等到更漏都懒得再数。后来那人回来了，身上带着酒气和雨气，说了一句什么，她没听清，只记得自己忽然就笑了。如今再站到同一扇门前，门里门外都安静得很，只有雨还在下，只有她还在等。".repeat(3);

const FRAMES = [
  "雨停了。\n\n",
  "**「你来了。」**\n\n",
  "- 收起伞\n",
  "- 抖落袖口的雨\n\n",
  LONG_TAIL,
];

const server = http.createServer((req, res) => {
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "*",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
  let body = "";
  req.on("data", (d) => { body += d; });
  req.on("end", () => {
    if (!req.url.includes("/v1/chat/completions")) { res.writeHead(404, cors); return res.end(); }
    res.writeHead(200, { ...cors, "Content-Type": "text/event-stream", "Cache-Control": "no-cache" });
    /* 只对真正的流式正文请求（stream:true）逐帧输出；字段提取等后台请求立即收尾。 */
    if (!body.includes("流式格式测试") || !body.includes('"stream":true')) {
      res.write(SSE("开场。") + "data: [DONE]\n\n");
      return res.end();
    }
    let i = 0;
    const next = () => {
      if (i >= FRAMES.length) {
        res.write("data: [DONE]\n\n");
        return res.end();
      }
      const frame = FRAMES[i++];
      /* 前四帧（正文/markdown/列表）发完后停顿：测试在这段停顿里断言气泡已成型，
       * 证明格式不等全文。长尾再分几段慢慢发完，给打字机留出重播窗口。 */
      if (i === 4) {
        res.write(SSE(frame));
        setTimeout(next, 1500);
        return;
      }
      res.write(SSE(frame));
      setTimeout(next, i === FRAMES.length ? 30 : 90);
    };
    next();
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const API_PORT = server.address().port;

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond ? "" : " " + JSON.stringify(extra ?? "").slice(0, 400)));
};

const browser = await chromium.launch();

async function newPage() {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errs = [];
  page.on("dialog", (d) => d.accept().catch(() => {}));
  page.on("pageerror", (e) => errs.push(e.message));
  page.__errs = errs;
  await page.addInitScript((port) => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: `http://127.0.0.1:${port}/v1`, key: "k", model: "m" }));
    /* 打字机开着，专测长回复播放期的格式；世界模拟/导演关掉，避免后台请求抢流。 */
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: true, worldsim: false, director: false }));
  } catch (e) {} }, API_PORT);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 15000 });
  await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
  try {
    const op = page.locator("#opensheet.on .opitem").first();
    await op.waitFor({ state: "visible", timeout: 8000 });
    await op.tap();
  } catch (e) {}
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  return page;
}

/* ---------- 1) 流式增量格式化（automatic SSE） ---------- */
{
  console.log("group: streaming incremental formatting");
  const page = await newPage();
  await page.evaluate(() => { sendChatText("流式格式测试"); });

  await page.waitForSelector("#live", { timeout: 20000 });
  /* 生成仍停在 1.5s 停顿里，气泡就应该已经带 markdown / 旁白对白分排。 */
  await page.waitForFunction(() => {
    const el = document.getElementById("live");
    return !!el && !!el.querySelector(".seg-dlg") && !!el.querySelector("b")
      && !!el.querySelector("li") && el.textContent.includes("抖落袖口的雨");
  }, null, { timeout: 10000 });
  const live = await page.evaluate(() => {
    const el = document.getElementById("live");
    return {
      segd: el.classList.contains("segd"),
      segNar: !!el.querySelector(".seg-nar"),
      segDlg: !!el.querySelector(".seg-dlg"),
      bold: !!el.querySelector("b"),
      list: !!el.querySelector("li"),
      segChildren: el.children.length,
      text: el.textContent,
    };
  });
  ok("流式中：气泡已按 markdown 渲染（<b>/<li>）", live.bold && live.list, live);
  ok("流式中：旁白/对白分排已生效（.segd/.seg-dlg）", live.segd && live.segNar && live.segDlg && live.segChildren > 0, live);
  ok("流式中：未出现裸露 markdown（** / 列表连字符）", !/\*\*/.test(live.text) && !/(^|\n)- /.test(live.text), live.text.slice(0, 160));

  /* 生成完成 -> renderChat -> 打字机重播。长回复（>1200 字）播放期气泡也必须是格式化 HTML。 */
  await page.waitForFunction(() => !document.getElementById("live") && !!document.querySelector(".msg.typing .bubble"), null, { timeout: 20000 });
  await page.waitForTimeout(500);
  const tw = await page.evaluate(() => {
    const b = document.querySelector(".msg.typing .bubble");
    if (!b) return { gone: true };
    return {
      segd: b.classList.contains("segd"),
      seg: !!b.querySelector(".seg"),
      bold: !!b.querySelector("b"),
      leaked: /\*\*/.test(b.textContent),
      html: b.innerHTML.slice(0, 120),
    };
  });
  ok("打字机重播（长回复）播放中已格式化：.segd + .seg + <b>", !tw.gone && tw.segd && tw.seg && tw.bold, tw);
  ok("打字机重播播放中无裸露 markdown", !tw.gone && !tw.leaked, tw);
  ok("流式用例无页面异常", page.__errs.length === 0, page.__errs);
  await page.context().close();
}

/* ---------- 2) 细输入条：到底 + 停稳才回归 ---------- */
{
  console.log("group: immersive input strip reveal on bottom + settle");
  const page = await newPage();
  const LONG = "那日园子里摆了酒，众人说笑到半酣，她却悄悄离了席，沿着池边慢慢走，影子落在水里，碎成一片一片的亮。她想起前几日的事，心里说不出是什么滋味，只觉得风里的桂花香一阵一阵的，教人眼眶发热。";
  await page.evaluate(([LONG]) => {
    const k = chatHistKey();
    const hist = [];
    for (let i = 0; i < 14; i++) hist.push({ role: i % 2 ? "assistant" : "user", content: LONG + "（" + i + "）", ts: 1700000000000 + i * 60000 });
    saveHist(k, hist);
    try { twStop(); } catch (e) {}
    __chatRenderSig = null;
    renderChat(true);
  }, [LONG]);
  /* 字体是 font-display:swap，冷载时会把长正文高度从 2314 改为 3039。
   * 本例测停稳显隐而非字体加载：先等字体布局稳定，避免“到底”后字体换行离底。 */
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(700);

  /* 进沉浸：隐藏完整输入栏，细条出现；先确认它初始可见。 */
  await page.evaluate(() => window.__setHeadHidden(true));
  await page.waitForTimeout(350);
  const initial = await page.evaluate(() => {
    const s = document.getElementById("immstrip");
    return { exists: !!s, away: !!s && s.classList.contains("away"), display: s ? getComputedStyle(s).display : "", visible: window.__barsVisible };
  });
  ok("沉浸态细输入条在场且初始可见", initial.exists && !initial.away && initial.visible === false, initial);

  /* 真实滚动手势解锁 barsArmed，再把日志停在历史中间。 */
  const scrollMid = await page.evaluate(() => {
    const l = document.getElementById("chatlog");
    l.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -1 }));
    const max = l.scrollHeight - l.clientHeight;
    l.scrollTop = Math.round(max * 0.3);
    l.dispatchEvent(new Event("scroll")); /* 同步走一遍滚动监听：无头下原生 scroll 投递可能被节流/延后 */
    return { max, st: l.scrollTop };
  });
  await page.waitForTimeout(900); /* >400ms 防抖，旧实现 650ms 就会无条件弹回 */
  const mid = await page.evaluate(() => {
    const l = document.getElementById("chatlog"), s = document.getElementById("immstrip");
    return { away: s.classList.contains("away"), opacity: getComputedStyle(s).opacity,
      dist: Math.round((l.scrollHeight - l.clientHeight) - l.scrollTop) };
  });
  ok("滑到历史中间停稳：细输入条保持隐藏（不弹）", mid.away && mid.opacity === "0" && mid.dist > 48, mid);

  /* 底部停稳前的防抖窗口：刚到底 150ms 内仍隐藏。 */
  await page.evaluate(() => {
    const l = document.getElementById("chatlog");
    l.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 1 }));
    l.scrollTop = l.scrollHeight;
    l.dispatchEvent(new Event("scroll"));
  });
  await page.waitForTimeout(150);
  const early = await page.evaluate(() => {
    const l = document.getElementById("chatlog"), s = document.getElementById("immstrip");
    return { away: s.classList.contains("away"), dist: Math.round((l.scrollHeight - l.clientHeight) - l.scrollTop) };
  });
  ok("刚到低（<400ms）：细输入条仍让路", early.away && early.dist < 48, early);

  /* 400ms 防抖 + 260ms 淡入：等它真的可见（不靠固定等待，避免 CI 负载下读在半帧） */
  await page.waitForFunction(() => {
    const s = document.getElementById("immstrip");
    return s && !s.classList.contains("away") && parseFloat(getComputedStyle(s).opacity) > 0.5;
  }, null, { timeout: 3000 });
  const settled = await page.evaluate(() => {
    const l = document.getElementById("chatlog"), s = document.getElementById("immstrip");
    return { away: s.classList.contains("away"), opacity: getComputedStyle(s).opacity,
      dist: Math.round((l.scrollHeight - l.clientHeight) - l.scrollTop) };
  });
  ok("滑到底并停稳：细输入条放回", !settled.away && settled.opacity !== "0" && settled.dist < 48, settled);

  /* 离底阈值：200px 外停稳仍然不弹；30px 内停稳才弹。 */
  await page.evaluate(() => {
    const l = document.getElementById("chatlog");
    l.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -1 }));
    l.scrollTop = (l.scrollHeight - l.clientHeight) - 200;
    l.dispatchEvent(new Event("scroll"));
  });
  await page.waitForTimeout(800);
  const far = await page.evaluate(() => document.getElementById("immstrip").classList.contains("away"));
  ok("离底 200px 停稳：细输入条不弹", far, { far });

  await page.evaluate(() => {
    const l = document.getElementById("chatlog");
    l.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: 1 }));
    l.scrollTop = (l.scrollHeight - l.clientHeight) - 30;
    l.dispatchEvent(new Event("scroll"));
  });
  await page.waitForFunction(() => {
    const s = document.getElementById("immstrip");
    return s && !s.classList.contains("away") && parseFloat(getComputedStyle(s).opacity) > 0.5;
  }, null, { timeout: 3000 });
  const near = await page.evaluate(() => {
    const s = document.getElementById("immstrip");
    return { away: s.classList.contains("away"), opacity: getComputedStyle(s).opacity };
  });
  ok("离底 30px 停稳：细输入条放回", !near.away && near.opacity !== "0", near);

  ok("细输入条用例无页面异常", page.__errs.length === 0, page.__errs);
  await page.context().close();
}

await browser.close();
server.close();
console.log(`chatbugs2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
