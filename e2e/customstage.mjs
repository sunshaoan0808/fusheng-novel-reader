/* 浮生 · 自定义幕 e2e (真浏览器, 脚本化假 LLM):
 * 助手对话建幕 → 改动单 → 执行 → plotrun 选幕列表多一幕且位置对 →
 * 原始世界卡零污染 → 刷新页面后自建幕还在 */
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
    const all = (body.messages || []).map(m => String(m.content || "")).join("\n");
    if (all.includes("[工具结果·add_stage]") && all.includes("已建好")) content = "新幕建好了，选幕列表里能看到。";
    else if (all.includes("[工具结果·list_custom_stages]")) content = '<tool>{"name":"add_stage","args":{"runId":"jiumeng","title":"回村对质","description":"林远回村找老杨头对质圆坑之事","afterStage":"1","nodes":[{"title":"敲老杨头家门","intent":"林远深夜敲门","actors":["林远","老杨头"]},{"title":"当面对质","intent":"林远问圆坑的来历","actors":["林远","老杨头"]}]}}</tool>';
    else content = '<tool>{"name":"list_custom_stages","args":{"runId":"jiumeng"}}</tool>';
  } catch (e) {}
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.jiumeng, null, { timeout: 20000 });
await page.evaluate(() => loadWorldcard("jiumeng"));
await page.waitForFunction(() => typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.listStages("jiumeng").length === 3, null, { timeout: 20000 });

await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 5000 });
await page.fill("#asst_in", "在第一幕后面加一幕，林远回村找老杨头对质");
await page.evaluate(() => sendAssistant());
await page.waitForSelector(".asst_confirm", { timeout: 15000 });
const cardText = await page.evaluate(() => document.querySelector(".asst_confirm").textContent);
ok("改动单写明新幕与节点数", cardText.includes("回村对质") && cardText.includes("2 个节点"));
const before = await page.evaluate(() => RP_PLOTRUN.listStages("jiumeng").length);
ok("执行前仍是3幕", before === 3);
await page.click(".asst_confirm .btn:not(.ghost)");
await page.waitForFunction(() => RP_PLOTRUN.listStages("jiumeng").length === 4, null, { timeout: 15000 });
const stages = await page.evaluate(() => RP_PLOTRUN.listStages("jiumeng").map(s => s.title + "(" + s.total + ")"));
ok("执行后4幕", stages.length === 4);
ok("新幕插在第一幕后且2节点", stages[1].includes("回村对质") && stages[1].includes("(2)"));
const pristine = await page.evaluate(() => window.__WORLDCARD_jiumeng.directorDefinitions[0].stages.length);
ok("原始世界卡仍是3幕(零污染)", pristine === 3);

/* 刷新后还在 (覆盖层持久化 + 出口合并) */
await page.reload({ waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.jiumeng, null, { timeout: 20000 });
await page.evaluate(() => loadWorldcard("jiumeng"));
await page.waitForFunction(() => typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.listStages("jiumeng").length === 4, null, { timeout: 20000 });
ok("刷新后自建幕还在", true);

console.log("customstage e2e: " + pass + " pass, " + fail + " fail");
await browser.close();
process.exit(fail ? 1 : 0);
