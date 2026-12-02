/* 浮生 · 小助手二档 e2e: 原生 function calling 列计划+打勾 / 长期记忆落盘 / 上下文面板 */
import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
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
await page.route("https://llm.test/**", async (route) => {
  let payload = { choices: [{ message: { role: "assistant", content: "（无脚本）" }, finish_reason: "stop" }] };
  try {
    const body = JSON.parse(route.request().postData() || "{}");
    const msgs = body.messages || [];
    const all = msgs.map(m => String(m.content || "")).join("\n");
    const users = msgs.filter(m => m.role === "user" && !String(m.content || "").startsWith("[工具结果"));
    const lastUser = users.length ? String(users[users.length - 1].content || "") : "";
    const tc = (name, args) => ({ choices: [{ message: { role: "assistant", content: "",
      tool_calls: [{ id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] }, finish_reason: "tool_calls" }] });
    if (lastUser.includes("列个计划")) {
      if (!all.includes("[工具结果·make_plan]")) payload = tc("make_plan", { steps: ["查进度", "查伏笔"] });
      else if (!all.includes("[工具结果·plan_update]")) payload = tc("plan_update", { index: 1, status: "done" });
      else payload = { choices: [{ message: { role: "assistant", content: "计划推进完毕。" }, finish_reason: "stop" }] };
    } else if (lastUser.includes("记住")) {
      if (all.includes("[工具结果·remember]")) payload = { choices: [{ message: { role: "assistant", content: "记好了。" }, finish_reason: "stop" }] };
      else payload = { choices: [{ message: { role: "assistant", content: '<tool>{"name":"remember","args":{"text":"用户喜欢慢热文风"}}</tool>' }, finish_reason: "stop" }] };
    }
  } catch (e) {}
  await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(payload) });
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });

/* 场景1: 原生 FC 列计划 → 计划卡出现 → 自动打勾 */
await page.fill("#asst_in", "列个计划巡检一下");
await page.evaluate(() => sendAssistant());
await page.waitForSelector("#asst_plan_card", { timeout: 12000 });
ok("计划卡出现", true);
await page.waitForFunction(() => {
  const c = document.getElementById("asst_plan_card");
  return c && c.textContent.includes("✓") && c.textContent.includes("查伏笔");
}, null, { timeout: 12000 });
ok("计划卡含两步且第一步已打勾(原生FC)", true);

/* 场景2: 记住 → 改动单 → 执行 → 落盘 */
await page.fill("#asst_in", "记住我喜欢慢热文风");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 10000 });
await page.evaluate(() => {
  const bs = [...document.querySelectorAll(".asst_confirm .btn")];
  bs.find(b => b.textContent === "执行").click();
});
await page.waitForFunction(() => (localStorage.getItem("nd_asst_memory_v1") || "").includes("慢热"), null, { timeout: 10000 });
ok("长期记忆落盘", true);

/* 场景3: 上下文面板 */
await page.evaluate(() => asstToggleCtx());
await page.waitForFunction(() => {
  const p = document.getElementById("asst_ctx");
  return p && p.style.display !== "none" && p.textContent.includes("长期记忆：1 条");
}, null, { timeout: 8000 });
ok("上下文面板显示记忆条数", true);

console.log(fail ? ("ASSTTIER2 FAIL x" + fail) : "ASSTTIER2 ALL PASS (" + pass + ")");
await browser.close();
process.exit(fail ? 1 : 0);
