// 四期目标线 e2e：走原著线 stage-02（首节点演员含林黛玉）-> 发送后
// 导演素材应带黛玉的图谋线（目标+当前里程碑）与图谋推进 beat；
// 未来里程碑（stage 30）绝不出现；beat 只触发一次。
// schemes 数据用路由桩注入（与管线产出的文件同格式）。
import { chromium } from "playwright";

const BASE = "http://127.0.0.1:8901/index.html";
const RUN = "honglou_full";
const FIXTURE = "window.__SCHEMES_honglou_full=" + JSON.stringify({
  "林黛玉": { goal: "求宝玉引自己为唯一知己", drives: ["自尊", "真情"], source: "llm",
    milestones: [ { stage: 0, text: "初入贾府谨言慎行" },
                  { stage: 2, text: "与宝钗同住一处，暗中较量知己之位" },
                  { stage: 30, text: "未来绝密焚稿断情" } ] }
}) + ";";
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
await page.route("**/data/schemes_honglou_full.js", async (route) => {
  await route.fulfill({ status: 200, contentType: "application/javascript", body: FIXTURE });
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
/* 同一轮有主生成 + PPA 对齐等多次请求，导演素材只在主生成里：取并集断言 */
const sys = chatBodies.map(sysOf).join("\n");
ok("图谋线注入（目标）", sys.includes("【人物图谋") && sys.includes("求宝玉引自己为唯一知己"));
ok("当前里程碑已解锁（stage 2）", sys.includes("暗中较量知己之位"));
ok("图谋推进 beat 触发", sys.includes("【图谋推进】"));
ok("未来里程碑绝不泄漏（stage 30）", !sys.includes("未来绝密焚稿断情"));

/* 第二轮：beat 不重复触发 */
bodies.length = 0;
await page.evaluate(() => window.sendChatText("我又陪她说起诗社的事。"));
await new Promise(r => setTimeout(r, 2500));
const sys2 = bodies.filter(b => b.stream).map(sysOf).join("\n");
ok("beat 一次性：第二轮不再出现", sys2.length > 0 && !sys2.includes("【图谋推进】"));
ok("图谋线常驻：第二轮仍在", sys2.includes("求宝玉引自己为唯一知己"));

await browser.close();
console.log(fails === 0 ? "SCHEME E2E ALL PASS" : `SCHEME E2E ${fails} FAILED`);
process.exit(fails === 0 ? 0 : 1);
