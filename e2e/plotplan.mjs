/* 浮生 · 剧情计划 e2e: 聊天里与助手商定 → 钉计划 → 下一轮生成请求真带上计划 */
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "林远点了点头。" }, finish_reason: null }] }) + "\n\n"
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
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
const bodies = [];
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
  if (req.method() === "POST") bodies.push(body);
  if (body.stream) {
    await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE });
    return;
  }
  let content = "（无脚本）";
  const all = (body.messages || []).map(m => String(m.content || "")).join("\n");
  if (all.includes("[工具结果·set_plot_plan]")) content = "计划钉好了，接下来就照这个走。";
  else if (all.includes("[工具结果·get_plot_progress]")) content = '<tool>{"name":"set_plot_plan","args":{"text":"1. 林远先回村稳住老杨头\\n2. 圆坑只暗示不揭底\\n3. 第三幕前不要摊牌"}}</tool>';
  else content = '<tool>{"name":"get_plot_progress","args":{}}</tool>';
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.jiumeng, null, { timeout: 20000 });

/* 进林远单聊 */
await page.evaluate(() => chatWith("jiumeng", "林远"));
await page.waitForFunction(() => !!document.getElementById("chatlog") || !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });
ok("进入林远单聊", true);

/* 助手: 讨论 → 钉计划 */
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });
await page.fill("#asst_in", "商量好了就按刚才说的把计划钉上");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 12000 });
ok("钉计划出改动单", true);
await page.evaluate(() => {
  const bs = [...document.querySelectorAll(".asst_confirm .btn")];
  bs.find(b => b.textContent === "执行").click();
});
await page.waitForFunction(() => (localStorage.getItem("nd_plotplan_v1") || "").includes("圆坑只暗示"), null, { timeout: 12000 });
ok("计划落盘", true);
const planKey = await page.evaluate(() => {
  const o = JSON.parse(localStorage.getItem("nd_plotplan_v1") || "{}");
  return Object.keys(o)[0] || "";
});
ok("计划钉在本聊天 key 上", planKey === "nd_chat_jiumeng_林远");
await page.evaluate(() => closeAssistant());

/* 发一轮聊天: 生成请求必须带计划 */
const before = bodies.length;
await page.evaluate(() => window.sendChatText("我们出发吧"));
await page.waitForFunction((n) => {
  return document.getElementById("chatlog") && document.getElementById("chatlog").textContent.includes("林远点了点头");
}, null, { timeout: 20000 }).catch(() => {});
const streamBodies = bodies.slice(before).filter(b => b.stream);
ok("聊天请求已发出", streamBodies.length >= 1);
const sys = streamBodies.length ? String((streamBodies[streamBodies.length - 1].messages || [])[0]?.content || "") : "";
ok("系统提示带剧情计划段", sys.includes("【剧情计划") && sys.includes("圆坑只暗示不揭底"));

console.log(fail ? ("PLOTPLAN E2E FAIL x" + fail) : "PLOTPLAN E2E ALL PASS (" + pass + ")");
await browser.close();
process.exit(fail ? 1 : 0);
