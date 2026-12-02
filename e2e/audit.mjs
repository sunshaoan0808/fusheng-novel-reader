// 自洽审计消费 e2e：走原著线 stage-02 发送后，导演素材应带裁定口径
// （hard 条目）与称谓矩阵；benign 条目绝不出现。
// 数据用路由桩注入（与管线产出的文件同格式）。
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:8901/index.html";
const RUN = "honglou_full";
const CONS = "window.__CONSISTENCY_honglou_full=" + JSON.stringify({ contradictions: [
  { subject: "林黛玉", predicate: "age", disposition: "hard",
    ruling: "黛玉入府年龄以第三回为准", claims: [] },
  { subject: "林黛玉", predicate: "count", disposition: "benign",
    ruling: "不应出现的裁定XYZ", claims: [] },
]}) + ";";
const APPS = "window.__APPELLATIONS_honglou_full=" + JSON.stringify([
  { speaker: "林黛玉", addressee: "贾宝玉", term: "宝哥哥", quote: "q" },
  { speaker: "薛宝钗", addressee: "贾宝玉", term: "宝玉", quote: "q" },
]) + ";";
const SSE = `data: ${JSON.stringify({ choices: [{ delta: { content: "宝钗笑吟吟地让茶，黛玉垂眸应了。" } }] })}\n\ndata: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] })}\n\ndata: [DONE]\n\n`;
const bodies = [];
let fails = 0;
const ok = (name, cond) => { console.log((cond ? "  ✓ " : "  ✗ ") + name); if (!cond) fails++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("  [pageerror]", String(e).slice(0, 160)));
await page.addInitScript(() => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
});
await page.route("**/data/consistency_honglou_full.js", async (route) => {
  await route.fulfill({ status: 200, contentType: "application/javascript", body: CONS });
});
await page.route("**/data/appellations_honglou_full.js", async (route) => {
  await route.fulfill({ status: 200, contentType: "application/javascript", body: APPS });
});
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
  if (req.method() === "POST") bodies.push(body);
  if (body.stream) { await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE }); return; }
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content: '{"issues":[]}' }, finish_reason: "stop" }] }) });
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 15000 });
await page.evaluate(() => { plotlinePickBook(); });
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.honglou_full, null, { timeout: 20000 });
await page.evaluate((run) => { plotlinePickStage(run); }, RUN);
await page.waitForFunction(() => {
  const wc = window.__WORLDCARD_honglou_full;
  return wc && document.body.innerText.includes("红楼梦");
}, null, { timeout: 20000 });
ok("审计数据已随选书预热加载", await page.evaluate(() =>
  !!(window.__CONSISTENCY_honglou_full && window.__APPELLATIONS_honglou_full)));
await page.evaluate(() => { plotlineStart("honglou_full", "stage-02", ""); });
await page.waitForSelector("#chatlog", { timeout: 20000 });
await page.waitForFunction(() => {
  const travs = Object.keys(localStorage).filter(k => k.startsWith("nd_trav_") && !k.startsWith("nd_travchat_") && !k.startsWith("nd_travws_"));
  return travs.length > 0;
}, null, { timeout: 20000 });
ok("进入 stage-02 走原著线", true);

const sysOf = (b) => (b.messages || []).map(m => String(m.content || "")).join("\n");
await page.evaluate(() => window.sendChatText("我向黛玉笑了笑，请她坐下说话。"));
await page.waitForFunction(() => {
  const k = Object.keys(localStorage).find(x => x.startsWith("nd_travchat_"));
  if (!k) return false;
  try { const h = JSON.parse(localStorage.getItem(k) || "[]"); return h.some(m => m.role === "assistant" && (m.content || "").includes("让茶")); }
  catch (e) { return false; }
}, null, { timeout: 30000 }).catch(() => {});
const chatBodies = bodies.filter(b => b.stream && sysOf(b).includes("请她坐下说话"));
ok("抓到聊天请求", chatBodies.length >= 1);
const sys = chatBodies.map(sysOf).join("\n");
ok("导演块带裁定口径", sys.includes("【原著口径】") && sys.includes("黛玉入府年龄以第三回为准"));
ok("benign 条目不注入", !sys.includes("不应出现的裁定XYZ"));
ok("导演块带称谓矩阵", sys.includes("【称谓】") && sys.includes("林黛玉称贾宝玉为「宝哥哥」"));

await browser.close();
console.log(fails === 0 ? "AUDIT E2E ALL PASS" : `AUDIT E2E ${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
