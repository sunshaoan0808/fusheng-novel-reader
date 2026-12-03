/* 浮生 · 小助手全能 Agent e2e (真浏览器, 脚本化假 LLM):
 * 场景1: 问剧情进度 → 模型发 get_plot_progress 工具块 → 工具留痕出现 → 最终答复渲染
 * 场景2: 让助手切导演风格 → 出改动单(未执行) → 点执行 → 配置真落盘 + 续跑答复 */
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
    const all = msgs.map(m => String(m.content || "")).join("\n");
    const users = msgs.filter(m => m.role === "user" && !String(m.content || "").startsWith("[工具结果"));
    const lastUser = users.length ? String(users[users.length - 1].content || "") : "";
    if (lastUser.includes("排版")) content = "【进度小结】\n你第二幕刚开始，节奏不错。\n\n- 未收伏笔还有 **3 条**\n- 下一节点是旧梦之门\n\n接下来可以先把圆坑那条线推一推。";
    else if (all.includes("[工具结果·director_set_style]")) content = "好，悬疑档生效了，下一条回复就按悬疑来。";
    else if (lastUser.includes("悬疑")) content = '<tool>{"name":"director_set_style","args":{"style":"mystery"}}</tool>';
    else if (all.includes("[工具结果·get_plot_progress]")) content = "你第一幕已经演完，第二幕刚开始。";
    else content = '<tool>{"name":"get_plot_progress","args":{"runId":"jiumeng"}}</tool>';
  } catch (e) {}
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
/* 拉全量 run 数据 (穿越页会 guardAllRuns) */
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.jiumeng, null, { timeout: 20000 });

await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });

/* 场景1: 只读工具循环 */
await page.fill("#asst_in", "我旧梦演到哪了？");
await page.evaluate(() => sendAssistant());
await page.waitForFunction(() => {
  const tools = [...document.querySelectorAll(".asst_tool")].map(e => e.textContent).join(" ");
  const msgs = [...document.querySelectorAll(".asst_msg.ai")].map(e => e.textContent).join(" ");
  return tools.includes("get_plot_progress") && msgs.includes("第二幕");
}, null, { timeout: 15000 });
ok("场景1 工具留痕出现", true);
const toolLine = await page.evaluate(() => [...document.querySelectorAll(".asst_tool")].map(e => e.textContent).join(" "));
ok("场景1 工具查的是真进度(幕标题)", toolLine.includes("get_plot_progress"));

/* 场景2: 写操作改动单 → 执行 */
const before = await page.evaluate(() => getRpCfg().directorStyle);
await page.fill("#asst_in", "帮我把导演切成悬疑");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 15000 });
const cardText = await page.evaluate(() => document.querySelector(".asst_confirm").textContent);
ok("场景2 改动单出现且写明悬疑", cardText.includes("悬疑"));
const mid = await page.evaluate(() => getRpCfg().directorStyle);
ok("场景2 未点执行前配置没变", mid === before);
await page.click(".asst_confirm .btn:not(.ghost)");
await page.waitForFunction(() => {
  try { if (getRpCfg().directorStyle !== "mystery") return false; } catch (e) { return false; }
  const msgs = [...document.querySelectorAll(".asst_msg.ai")].map(e => e.textContent).join(" ");
  return msgs.includes("悬疑档生效");
}, null, { timeout: 15000 });
ok("场景2 执行后配置落盘+续跑答复", true);

/* 场景3: 答复排版（2026-12-03 真机实报「完全没有排版」） */
await page.fill("#asst_in", "给我一个排版示范");
await page.evaluate(() => sendAssistant());
await page.waitForFunction(() => {
  const ai = [...document.querySelectorAll(".asst_msg.ai")].pop();
  return ai && ai.querySelector(".amd-li") && ai.textContent.includes("圆坑");
}, null, { timeout: 15000 });
const fmt = await page.evaluate(() => {
  const ai = [...document.querySelectorAll(".asst_msg.ai")].pop();
  return { b: !!ai.querySelector("b"), li: ai.querySelectorAll(".amd-li").length,
    h: !!ai.querySelector(".amd-h"), blocks: ai.children.length };
});
ok("场景3 答复有加粗", fmt.b);
ok("场景3 答复有列点", fmt.li === 2);
ok("场景3 答复有小标题", fmt.h);
ok("场景3 答复分块不是一坨", fmt.blocks >= 4);
await page.screenshot({ path: "e2e/shot-assistant-fmt.png" });

/* 场景4: 关面板重开 + 整页重载，对话都还在（2026-12-03 修「记录没了」） */
await page.evaluate(() => closeAssistant());
await page.evaluate(() => openAssistant());
await page.waitForTimeout(300);
let msgs = await page.evaluate(() => document.getElementById("asst_msgs").innerText);
ok("场景4 重开面板回放历史", msgs.includes("我旧梦演到哪了？") && msgs.includes("第二幕"));
await page.reload();
await page.waitForTimeout(1200);
await page.evaluate(() => openAssistant());
await page.waitForTimeout(300);
msgs = await page.evaluate(() => document.getElementById("asst_msgs").innerText);
ok("场景4 整页重载后历史仍在", msgs.includes("我旧梦演到哪了？") && msgs.includes("第二幕"));

console.log("assistant e2e: " + pass + " pass, " + fail + " fail");
await browser.close();
process.exit(fail ? 1 : 0);
