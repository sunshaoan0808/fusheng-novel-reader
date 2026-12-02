// 三期 NPC 主动消息 e2e：关系够深 + 缺席 8 小时 + 非静默时段 ->
// 打开单聊时角色主动发来一条消息（走 RP_HB 心跳生成）；当日上限拦第二次。
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:8901/index.html";
const PROACTIVE = "今儿园子里花开得正好，想起你前儿说的那句话了。";
const SSE = `data: ${JSON.stringify({ choices: [{ delta: { content: "（测试回复）" } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
let hbCalls = 0;
let fails = 0;
const ok = (name, cond) => { console.log((cond ? "  ✓ " : "  ✗ ") + name); if (!cond) fails++; };

const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await context.newPage();
page.on("pageerror", (e) => console.log("  [pageerror]", String(e).slice(0, 160)));
await page.addInitScript(() => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
});
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
  if (body.stream) { await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE }); return; }
  const all = (body.messages || []).map(m => String(m.content || "")).join("\n");
  let content = '{"issues":[]}';
  if (all.includes("心跳检查器")) { hbCalls++; content = JSON.stringify({ need: true, message: PROACTIVE }); }
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content }, finish_reason: "stop" }] }) });
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.honglou_full, null, { timeout: 20000 });

/* 种子：好感 75（亲近）、已有历史、8 小时前打开过这个聊天 */
await page.evaluate(() => {
  RP_WIRING.setFavor("honglou_full", "林黛玉", 75);
  saveHist("nd_chat_honglou_full_林黛玉", [
    { role: "user", content: "今儿身子可好些了？", ts: Date.now() - 9 * 3600 * 1000 },
    { role: "assistant", content: "老样子，你不必总惦记。", ts: Date.now() - 9 * 3600 * 1000 }]);
  localStorage.setItem("nd_ambient_v1", JSON.stringify({
    opens: { "nd_chat_honglou_full_林黛玉": Date.now() - 8 * 3600 * 1000 } }));
});
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
await page.waitForFunction(() => !!document.getElementById("chatlog") || !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const op = page.locator("#opensheet.on .opitem").first();
if (await op.count()) await op.tap();
await page.waitForSelector("#chatlog", { timeout: 20000 });

/* 主动消息应被生成并落进历史 */
await page.waitForFunction(() => {
  const h = getHist("nd_chat_honglou_full_林黛玉") || [];
  return h.some(m => m.proactive);
}, null, { timeout: 20000 }).catch(() => {});
const st = await page.evaluate(() => {
  const h = getHist("nd_chat_honglou_full_林黛玉") || [];
  const amb = JSON.parse(localStorage.getItem("nd_ambient_v1") || "{}");
  return { pro: h.filter(m => m.proactive), digest: h.filter(m => m.digest),
    u: ((amb.chars || {})["honglou_full|林黛玉"] || {}).u || 0, lastDay: amb.lastDay || "" };
});
ok("心跳被调用恰一次", hbCalls === 1);
ok("主动消息落进历史", st.pro.length === 1 && st.pro[0].content.includes("花开得正好"));
ok("缺席 8h 不出离线摘要（门槛 12h）", st.digest.length === 0);
ok("未回复计数 u=1 且记下当日已发", st.u === 1 && st.lastDay.length > 0);

/* 再触发一次：当日全局上限拦住，不再生成 */
await page.evaluate(() => ambientOnOpen());
await new Promise(r => setTimeout(r, 1200));
const st2 = await page.evaluate(() => (getHist("nd_chat_honglou_full_林黛玉") || []).filter(m => m.proactive).length);
ok("当日上限：第二次打开不再发", st2 === 1 && hbCalls === 1);

await browser.close();
console.log(fails === 0 ? "AMBIENT E2E ALL PASS" : `AMBIENT E2E ${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
