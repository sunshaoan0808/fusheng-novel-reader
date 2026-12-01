/* 浮生 · 走剧本整改三 e2e: 人生阶段随章节进度自动切换 (真浏览器, 假 LLM)
 * 链路: 章节进度 (localStorage nd_chapter_*) -> sendOpts.chapterIdx ->
 * stageAutoCtx -> RP_STAGE.effectiveSel (手动 > 自动) -> 阶段段注入请求。
 * 断言: 第1章自动幼年 / 第2章自动青年 / 手动选段压过自动 / 无指针零回归。 */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "嗯，我在。" }, finish_reason: null }] }) + "\n\n"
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

await page.evaluate(() => chatWith("jiumeng", "林远"));
/* run 数据按需加载是异步的: 等开场半屏或聊天页任一出现 */
await page.waitForFunction(() => !!document.getElementById("chatlog") || !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });
ok("进入林远单聊", true);

async function sendAndGetBody(text) {
  const before = bodies.length;
  await page.evaluate((t) => window.sendChatText(t), text);
  await page.waitForFunction((n) => {
    const log = document.getElementById("chatlog");
    return log && log.textContent.includes("嗯，我在。");
  }, before, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(300);
  return bodies.slice(before).join("\n");
}

/* 1) 第1章 -> 自动幼年 */
await page.evaluate(() => localStorage.setItem("nd_chapter_jiumeng_林远", "0"));
let b1 = await sendAndGetBody("妈去哪了？");
ok("自动切段: 第1章注入幼年阶段段", b1.includes("【人生阶段：幼年"));

/* 2) 第2章 -> 自动青年 */
await page.evaluate(() => localStorage.setItem("nd_chapter_jiumeng_林远", "1"));
let b2 = await sendAndGetBody("管理局是什么地方？");
ok("自动切段: 第2章注入青年阶段段", b2.includes("【人生阶段：青年"));
ok("自动切段: 第2章不再是幼年", !b2.includes("【人生阶段：幼年"));

/* 3) 手动选段压过自动 */
await page.evaluate(() => RP_STAGE.setSel("jiumeng", "林远", "少年"));
let b3 = await sendAndGetBody("我们去网吧吧。");
ok("手动优先: 选少年后第2章仍注入少年", b3.includes("【人生阶段：少年"));

/* 4) 清手动 + 清章节 -> 无阶段段 (零回归) */
await page.evaluate(() => { RP_STAGE.setSel("jiumeng", "林远", ""); localStorage.removeItem("nd_chapter_jiumeng_林远"); });
let b4 = await sendAndGetBody("随便聊聊。");
ok("零回归: 无选段无章节时不注入阶段段", !b4.includes("【人生阶段："));

ok("无未捕获页面错误", pageErrors.length === 0);
if (pageErrors.length) console.log("pageerrors:", pageErrors.slice(0, 3).join(" | "));
await browser.close();
console.log("\nstageauto e2e: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
