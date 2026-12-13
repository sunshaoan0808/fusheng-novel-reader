/* 真机两连回归（2026-12 用户实报），全部在 file:///…/www/index.html 上跑——
 * 真机 WebView 就是 file:// 页：fetch 不支持 file: 协议，这正是两处 bug 的现场。
 *
 * A 时序检索：
 *   A1 日历脚本可懒加载 → 往事块真的进 prompt（请求含【往事】/ 回目约束），不再报「事件日历加载失败」；
 *   A2 日历脚本缺失 → 静默降级：不弹用户提示、不每次重试（只拉一次脚本），聊天照常。
 * B 聊天背景反色：
 *   内置立绘在聊天背景层与角色资料页都按原画显示：无 inv 类、无 invert/sepia 滤镜、
 *   无 screen 混合（旧代码按 2026-10 的「白底线描」清单反相，2026-12 立绘已换成深色水墨肖像，
 *   清单过期导致每张立绘都被反相）。
 * 跑法: bash e2e/run-chatbugs.sh（无需静态服务） */
import { chromium, devices } from "playwright";
import path from "node:path";
import fs from "node:fs";

const WWW = path.resolve(process.env.E2E_WWW || "www");
const FILE_BASE = "file://" + path.join(WWW, "index.html");
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "夜雨敲窗，她抬眼看了看。" }, finish_reason: null }] }) + "\n\n"
  + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n"
  + "data: [DONE]\n\n";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
};

let pass = 0, fail = 0;
const ok = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (extra !== undefined && !cond ? " " + JSON.stringify(extra).slice(0, 400) : ""));
};

const browser = await chromium.launch();

/* 进单聊（开场选择单点第一个；没有开场选择时已直接进场） */
async function enterChat(page) {
  await page.evaluate(() => { window.__toasts = []; const o = window.rpToast; window.rpToast = (t) => { window.__toasts.push(String(t)); if (o) try { o(t); } catch (e) {} }; });
  await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
  try {
    const op = page.locator("#opensheet.on .opitem").first();
    await op.waitFor({ state: "visible", timeout: 6000 });
    await op.tap();
  } catch (e) { /* 单开场直接进场 */ }
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
}

async function boot({ blockCalendar }) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const pageErrors = [];
  const consoleWarns = [];
  const bodies = [];
  const scriptHits = [];
  page.on("pageerror", e => pageErrors.push(e.message));
  page.on("console", m => { if (m.type() === "warning") consoleWarns.push(m.text()); });
  page.on("request", r => { if (/event_calendar_honglou_full\.js/.test(r.url())) scriptHits.push(r.url()); });

  await page.route("https://llm.test/**", async route => {
    const req = route.request();
    if (req.method() === "OPTIONS") { await route.fulfill({ status: 204, headers: CORS }); return; }
    if (req.method() === "POST") { try { bodies.push(req.postData() || ""); } catch (e) {} }
    await route.fulfill({ status: 200, contentType: "text/event-stream", headers: CORS, body: SSE });
  });
  /* 模拟日历文件缺失（file:// 下资源不可用），验证降级路径 */
  if (blockCalendar) {
    await ctx.addInitScript(() => {
      window.__calBlocked = 0;
      const orig = Document.prototype.createElement;
      Document.prototype.createElement = function (tag, opts) {
        const el = orig.call(this, tag, opts);
        if (String(tag).toLowerCase() === "script") {
          Object.defineProperty(el, "src", {
            configurable: true,
            get() { return ""; },
            set(v) {
              if (String(v).indexOf("event_calendar_honglou_full.js") < 0) {
                const d = Object.getOwnPropertyDescriptor(HTMLScriptElement.prototype, "src");
                d.set.call(this, v);
                return;
              }
              window.__calBlocked++;
              setTimeout(() => { try { el.onerror && el.onerror(new Event("error")); } catch (e) {} }, 0);
            },
          });
        }
        return el;
      };
    });
  }
  await ctx.addInitScript(() => { try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false, temporal: true }));
  } catch (e) {} });
  await page.goto(FILE_BASE);
  await page.waitForFunction(() => typeof chatWith === "function" && typeof RP_TEMPORAL !== "undefined", null, { timeout: 20000 });
  return { ctx, page, pageErrors, consoleWarns, bodies, scriptHits };
}

const toastsMatching = (page, re) => page.evaluate((src) => (window.__toasts || []).filter(t => new RegExp(src).test(t)), re.source);
const waitInjected = async (bodies, timeout = 20000) => {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) {
    if (bodies.some(b => b.includes("【往事】"))) return true;
    await new Promise(r => setTimeout(r, 200));
  }
  return false;
};

/* ================= A1: file:// 下往事注入仍生效 ================= */
console.log("case A1: temporal injection on file:// (no fetch)");
{
  const { ctx, page, pageErrors, bodies, scriptHits } = await boot({ blockCalendar: false });
  await enterChat(page);
  const cal = await page.evaluate(async () => {
    const c = await RP_TEMPORAL.calendarFor("红楼梦");
    return { isArray: Array.isArray(c), n: c ? c.length : 0 };
  });
  ok("日历通过 script 懒加载（非 fetch json）", cal.isArray && cal.n > 3000, cal);
  ok("日历脚本只拉一次", scriptHits.length === 1, scriptHits);

  await page.evaluate(() => window.sendChatText("你昨夜可曾听见园子里的动静？"));
  const injected = await waitInjected(bodies);
  const body = bodies.join("\n");
  ok("聊天请求含【往事】注入", injected, body.slice(0, 200));
  ok("往事块带回目上限约束", /往事[\s\S]{0,120}绝不得提及/.test(body), body.match(/【往事】[^\n]*/) || "");
  ok("不再报事件日历加载失败", (await toastsMatching(page, /事件日历/)).length === 0);
  ok("无未捕获页面错误", pageErrors.length === 0, pageErrors);
  await ctx.close();
}

/* ================= A2: 日历缺失 → 静默降级、不刷屏 ================= */
console.log("case A2: missing calendar degrades silently");
{
  const { ctx, page, pageErrors, bodies, consoleWarns } = await boot({ blockCalendar: true });
  await enterChat(page);
  const calNull = await page.evaluate(async () => (await RP_TEMPORAL.calendarFor("红楼梦")) === null);
  ok("日历缺失返回 null（降级）", calNull);
  await page.evaluate(() => window.sendChatText("今天园子里可有什么新鲜事？"));
  await page.waitForFunction(() => document.getElementById("chatlog") && document.getElementById("chatlog").textContent.includes("夜雨敲窗"), null, { timeout: 20000 }).catch(() => {});
  const attempts1 = await page.evaluate(() => window.__calBlocked || 0);
  await page.evaluate(async () => { await RP_TEMPORAL.retrieveTemporal("nd_chat_honglou_full_林黛玉", null, "红楼梦", ["宝玉"], 5); });
  const attempts2 = await page.evaluate(() => window.__calBlocked || 0);
  ok("失败后不每次发消息重试（只 1 次）", attempts1 === 1 && attempts2 === 1, { attempts1, attempts2 });
  ok("降级不弹用户提示", (await toastsMatching(page, /事件日历/)).length === 0, await page.evaluate(() => window.__toasts));
  ok("降级只 console.warn 一次", consoleWarns.filter(w => /往事注入.*降级/.test(w)).length === 1, consoleWarns);
  ok("降级后聊天照常回复", bodies.length > 0 && pageErrors.length === 0, { bodies: bodies.length, pageErrors });
  await ctx.close();
}

/* ================= B: 立绘恢复原画（不反相） ================= */
console.log("case B: portrait is not inverted");
{
  const { ctx, page, pageErrors } = await boot({ blockCalendar: false });
  await enterChat(page);
  await page.waitForFunction(() => {
    const el = document.getElementById("chatbgchar");
    return el && el.classList.contains("on") && el.style.backgroundImage
      && parseFloat(getComputedStyle(el).opacity) > 0.2;
  }, null, { timeout: 15000 });
  const layer = await page.evaluate(() => {
    const el = document.getElementById("chatbgchar");
    const cs = getComputedStyle(el);
    return { cls: el.className, filter: cs.filter, blend: cs.mixBlendMode, url: el.style.backgroundImage, opacity: cs.opacity };
  });
  ok("聊天背景立绘没有 inv 类", !/\binv\b/.test(layer.cls), layer.cls);
  ok("聊天背景立绘无 invert/sepia 滤镜", layer.filter === "none", layer.filter);
  ok("聊天背景立绘无 screen 混合", layer.blend === "normal", layer.blend);
  ok("立绘层可见（真铺上了图）", !!layer.url && /lindaiyu/.test(layer.url) && parseFloat(layer.opacity) > 0.2, layer);

  await page.evaluate(() => charDetail("honglou_full", "林黛玉"));
  await page.waitForSelector(".chx-img", { timeout: 10000 });
  const hero = await page.evaluate(() => {
    const el = document.querySelector(".chx-img");
    return { cls: el.className, filter: getComputedStyle(el).filter, url: el.style.backgroundImage };
  });
  ok("角色页立绘没有 light 类", !/\blight\b/.test(hero.cls), hero.cls);
  ok("角色页立绘无做旧滤镜", hero.filter === "none", hero.filter);
  ok("角色页立绘为原画", /lindaiyu/.test(hero.url), hero.url);
  ok("无未捕获页面错误", pageErrors.length === 0, pageErrors);
  await ctx.close();
}

await browser.close();
console.log(`\nchatbugs: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
