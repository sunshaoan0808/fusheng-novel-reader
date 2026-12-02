/* 浮生 · 小助手一档补强 e2e: 问题卡点选续跑 + 改动单 diff + 执行后撤销 */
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
  let content = "（无脚本）";
  try {
    const body = JSON.parse(route.request().postData() || "{}");
    const msgs = body.messages || [];
    const users = msgs.filter(m => m.role === "user" && !String(m.content || "").startsWith("[工具结果"));
    const lastUser = users.length ? String(users[users.length - 1].content || "") : "";
    if (lastUser.includes("处理一下")) content = '<tool>{"name":"ask_user","args":{"question":"你想先处理哪件？","options":["换个主题","看看进度"],"recommend":"换个主题"}}</tool>';
    else if (lastUser.includes("换个主题")) content = '<tool>{"name":"set_theme","args":{"theme":"宣纸"}}</tool>';
    else if (msgs.some(m => String(m.content || "").includes("[工具结果·set_theme]"))) content = "主题换好了。";
  } catch (e) {}
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });
const theme0 = await page.evaluate(() => localStorage.getItem("nd_theme_v1"));

/* 场景1: 问题卡出现 → 点推荐项 → 续跑出改动单(带 diff) */
await page.fill("#asst_in", "帮我处理一下");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_ask", { timeout: 10000 });
ok("问题卡出现", true);
const askTxt = await page.evaluate(() => document.querySelector(".asst_ask").textContent);
ok("问题卡带推荐标记", askTxt.includes("推荐") && askTxt.includes("换个主题"));
await page.evaluate(() => {
  const bs = [...document.querySelectorAll(".asst_ask_op")];
  bs.find(b => b.textContent.includes("换个主题")).click();
});
await page.waitForSelector(".asst_confirm", { timeout: 10000 });
ok("点选后出改动单", true);
const diffTxt = await page.evaluate(() => document.querySelector(".asst_confirm").textContent);
ok("改动单带 diff(主题旧→新)", diffTxt.includes("主题") && diffTxt.includes("宣纸"));

/* 场景2: 执行 → 主题落盘 → 撤销行 → 点撤销 → 主题恢复 */
await page.evaluate(() => {
  const bs = [...document.querySelectorAll(".asst_confirm .btn")];
  bs.find(b => b.textContent === "执行").click();
});
await page.waitForFunction(() => localStorage.getItem("nd_theme_v1") && localStorage.getItem("nd_theme_v1") !== "ink" || document.querySelector(".asst_undo"), null, { timeout: 10000 }).catch(() => {});
await page.waitForSelector(".asst_undo", { timeout: 10000 });
ok("执行后出现撤销行", true);
const theme1 = await page.evaluate(() => localStorage.getItem("nd_theme_v1"));
ok("主题已落盘(非初始)", !!theme1 && theme1 !== theme0);
await page.evaluate(() => document.querySelector(".asst_undo .btn").click());
await page.waitForFunction((t0) => localStorage.getItem("nd_theme_v1") === t0, theme0, { timeout: 8000 });
ok("撤销后主题恢复", true);

console.log(fail ? ("ASSTTIER1 FAIL x" + fail) : "ASSTTIER1 ALL PASS (" + pass + ")");
await browser.close();
process.exit(fail ? 1 : 0);
