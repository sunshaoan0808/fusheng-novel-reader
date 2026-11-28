// 中止即时生效真浏览器回归 (2026-11-28 真机实报: 点中止+确认, 蒸馏没停):
// 一名角色的蒸馏请求故意挂起 (只在 opts.signal 中止时才失败, 模拟慢网关),
// 点「中止」并确认后, 整个 run 必须在数秒内真正停下 (旧实现要等超时×重试)。
import { chromium } from "playwright-core";

const BASE = "http://127.0.0.1:8901/www/index.html";
let pass = 0, fail = 0;
const ok = (c, m) => { c ? (pass++, console.log("  PASS", m)) : (fail++, console.log("  FAIL", m)); };

const NOVEL_A = [
  "第一章 汴梁雨夜", "",
  "沈砚秋站在屋檐下，看着雨水顺着瓦当滴落。沈砚秋想起十年前的那个夜晚。",
  "顾晚舟撑着伞走来，顾晚舟说，沈砚秋，你还是老样子。两人对视良久。",
  "沈砚秋道：顾晚舟，你不该回来。顾晚舟笑了笑，没有回答。",
  "沈砚秋转身进屋，顾晚舟跟在后面。沈砚秋给顾晚舟倒了一杯热茶。",
  "顾晚舟低声说起当年的事，沈砚秋静静听着。窗外雨声渐密。",
  "沈砚秋叹了口气：顾晚舟，过去的事就让它过去吧。顾晚舟点头。",
  "夜深了，顾晚舟起身告辞。沈砚秋送到门口，看着顾晚舟消失在雨幕里。",
  "沈砚秋关上门，心里五味杂陈。这一夜，沈砚秋没有睡好。",
].join("\n");

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true });
page.setDefaultTimeout(30000);
setTimeout(() => { console.log("[distill-abort] WATCHDOG 4min, force exit"); process.exit(2); }, 240000);
const errors = [];
page.on("pageerror", (e) => errors.push(String(e && e.message || e)));
page.on("dialog", (d) => d.accept());
await page.addInitScript(() => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof setNav === "function", null, { timeout: 15000 });
await page.evaluate(() => setNav("distill"));

await page.evaluate(() => {
  window.__installFake = () => {
    if (typeof DISTILL_LLM === "undefined" || !DISTILL_LLM.chat) return false;
    window.__sawSignal = false;
    DISTILL_LLM.chat = function (messages, opts) {
      const sys = (messages.find((m) => m.role === "system") || {}).content || "";
      const usr = (messages.find((m) => m.role === "user") || {}).content || "";
      const chars = [
        { name: "沈砚秋", aliases: [], importance: 9, reason: "主角" },
        { name: "顾晚舟", aliases: [], importance: 7, reason: "配角" }];
      if (sys.indexOf("角色识别器") >= 0) return Promise.resolve({ content: JSON.stringify({ characters: chars }) });
      if (sys.indexOf("去重器") >= 0) return Promise.resolve({ content: JSON.stringify({ characters: chars }) });
      if (sys.indexOf("蒸馏规划师") >= 0) return Promise.resolve({ content: JSON.stringify({ reasons: { "沈砚秋": "主角", "顾晚舟": "配角" } }) });
      let req = null;
      try { req = JSON.parse(usr); } catch (e) {}
      if (req && req.excerpt && req.characters && req.characters.length) {
        const name = req.characters[0];
        if (name === "顾晚舟") {
          /* 挂起: 只在中止信号到达时才失败 (模拟网关长时间不返回) */
          return new Promise((_, rej) => {
            if (opts && opts.signal) {
              window.__sawSignal = true;
              if (opts.signal.aborted) { rej(new Error("已中止")); return; }
              opts.signal.addEventListener("abort", () => rej(new Error("已中止")), { once: true });
            }
          });
        }
        return Promise.resolve({ content: "- core_identity: " + name + "是故事里的关键人物。\n- core_traits: 沉稳, 果断\n- speech_style: 言简意赅\n- appearance_feature: 身形挺拔，眉目清正\n" });
      }
      return Promise.resolve({ content: "{}" });
    };
    return true;
  };
});
await page.waitForFunction(() => window.__installFake && window.__installFake(), null, { timeout: 20000 });
await page.waitForSelector("#d_file", { timeout: 20000 });

const cardsOf = (novel) => page.evaluate((n) => {
  const pkgs = window.DISTILL_PACKAGE.listPackages().filter((p) => p.novel === n);
  if (!pkgs.length) return null;
  return window.DISTILL_PACKAGE.listCharacterCards(pkgs[0].id).filter((c) => c.hasCard).map((c) => c.name).sort();
}, novel);

console.log("[distill-abort] boot ok, 开跑");
await page.setInputFiles("#d_file", { name: "汴梁夜话.txt", mimeType: "text/plain", buffer: Buffer.from(NOVEL_A, "utf8") });
await page.waitForTimeout(600);
await page.tap("#d_next0");
await page.waitForTimeout(400);
if (await page.locator("#d_depth option[value='quick']").count()) await page.selectOption("#d_depth", "quick");
await page.tap("#d_todiscover");
await page.waitForFunction(() => document.querySelectorAll("[data-char]").length >= 2, null, { timeout: 30000 });
await page.tap("#d_plan");
await page.waitForSelector("#d_confirm");
await page.tap("#d_confirm");
/* 开跑后落在详情页; 回主页验一眼进度条在刷, 再进详情点中止 */
await page.waitForFunction(() => document.body.textContent.includes("返回主页"), null, { timeout: 20000 });
await page.evaluate(() => window.DISTILL_UI.showHome());
await page.waitForFunction(() => !!document.querySelector("[id^='d_strip_msg_']"), null, { timeout: 20000 });
let c1 = null;
try {
  await page.waitForFunction(() => {
    const pkgs = window.DISTILL_PACKAGE.listPackages().filter((p) => p.novel === "汴梁夜话");
    if (!pkgs.length) return false;
    return window.DISTILL_PACKAGE.listCharacterCards(pkgs[0].id).some((c) => c.hasCard);
  }, null, { timeout: 20000 });
  c1 = await cardsOf("汴梁夜话");
} catch (e) {}
ok(JSON.stringify(c1) === JSON.stringify(["沈砚秋"]), "中止前: 沈砚秋已落卡, 顾晚舟挂起中 " + JSON.stringify(c1));

const pkgId = await page.evaluate(() => window.DISTILL_PACKAGE.listPackages()[0].id);
await page.evaluate((id) => window.DISTILL_UI.openProgress(id), pkgId);
await page.waitForSelector("#d_abort");
const t0 = Date.now();
await page.tap("#d_abort");
let stopped = true;
await page.waitForFunction(() =>
  document.body.textContent.includes("这个蒸馏已经结束了"), null, { timeout: 15000 }).catch(() => { stopped = false; });
const dt = Date.now() - t0;
ok(stopped, "点中止+确认后 run 在 " + dt + "ms 内真正停下 (旧实现要等超时×重试, 远超 15s)");
ok(await page.evaluate(() => window.__sawSignal), "挂起的请求确实收到了中止信号");
await page.evaluate(() => window.DISTILL_UI.showHome());
let banner = false;
await page.waitForFunction(() =>
  !!document.querySelector("[data-dact='resumeDistill']"), null, { timeout: 10000 }).then(() => { banner = true; }).catch(() => {});
ok(banner, "主页出现未完成横幅, 可断点续蒸");
const c2 = await cardsOf("汴梁夜话");
ok(JSON.stringify(c2) === JSON.stringify(["沈砚秋"]), "中止后已落的卡保留 " + JSON.stringify(c2));
ok(errors.length === 0, "全程无 pageerror " + (errors[0] || ""));
console.log(`[distill-abort] ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
