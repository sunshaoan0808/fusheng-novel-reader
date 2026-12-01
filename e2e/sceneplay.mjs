/* 浮生 · 走剧本整改五 e2e: 入戏编排层 (真浏览器, 假 LLM)
 * 开入戏 → 发送两轮 → 断言编排段随拍推进 (第1拍铺垫/第2拍)、
 * 强制 3 选项指令在请求里、横幅出现且带场景拍数。 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "黛玉轻轻点了点头。" }, finish_reason: null }] }) + "\n\n"
  + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n"
  + "data: [DONE]\n\n";

let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name); };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  } catch (e) {}
});
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e && e.message || e)));
const bodies = [];
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  if (req.method() === "POST") { try { bodies.push(req.postData() || ""); } catch (e) {} }
  await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
await page.waitForFunction(() => !!document.getElementById("chatlog") || !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });
ok("进入黛玉单聊", true);

/* 未开入戏先发一轮: 不应有编排段 */
async function sendAndGetBody(text) {
  const before = bodies.length;
  await page.evaluate((t) => window.sendChatText(t), text);
  await page.waitForFunction(() => {
    const log = document.getElementById("chatlog");
    return log && log.textContent.includes("黛玉轻轻点了点头。");
  }, null, { timeout: 25000 }).catch(() => {});
  await page.waitForTimeout(300);
  return bodies.slice(before).join("\n");
}
let b0 = await sendAndGetBody("你来了。");
ok("未开入戏无编排段", !b0.includes("【入戏编排】"));

/* 开入戏 */
await page.evaluate(() => RP_SCENEPLAY.setOn("honglou_full", "林黛玉", true));
let b1 = await sendAndGetBody("我们去园子里走走吧。");
ok("入戏第1拍编排段注入", b1.includes("【入戏编排】") && b1.includes("第1拍（铺垫）"));
ok("入戏强制3选项", b1.includes("3 个行动选项"));
let b2 = await sendAndGetBody("你看那株海棠。");
ok("入戏第2拍推进", b2.includes("第2拍（铺垫）"));

/* 横幅: 入戏中 + 场景拍数 (refreshSceneBanner 是开关/渲染的既定刷新入口) */
await page.evaluate(() => refreshSceneBanner());
await page.waitForTimeout(300);
const banner = await page.evaluate(() => {
  const bn = document.getElementById("spbanner");
  return bn ? bn.textContent : "";
});
ok("横幅出现且带拍数", banner.includes("入戏中") && /第\d+拍/.test(banner));

/* 关入戏: 编排段消失 */
await page.evaluate(() => RP_SCENEPLAY.setOn("honglou_full", "林黛玉", false));
let b3 = await sendAndGetBody("回去了。");
ok("关入戏后无编排段", !b3.includes("【入戏编排】"));

ok("无未捕获页面错误", pageErrors.length === 0);
if (pageErrors.length) console.log("pageerrors:", pageErrors.slice(0, 3).join(" | "));
await browser.close();
console.log("\nsceneplay e2e: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
