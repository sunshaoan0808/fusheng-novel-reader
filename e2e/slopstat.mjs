/* 浮生 · 统计型反 slop e2e（2026-12-02 新建）
 * 假 LLM 每轮都回带「嘴角微微上扬」的句子（句子各不相同，只共享口头禅）：
 * 前 3 次发送的请求里不应有文风提醒，第 4 次发送时计数到 3，
 * 请求体里必须出现【文风提醒（系统统计）】与该短语。
 * 走穿越（走原著线）路径，验证 traverse extraPrompt 接线。
 * 用法：bash e2e/run-slopstat.sh [www目录] */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN = process.env.E2E_RUN || "jiumeng";

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra) : ""); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
const pageErrors = [];
page.on("pageerror", e => pageErrors.push(e.message));

const reqBodies = [];
const replies = [
  "他嘴角微微上扬，望着窗外飘落的梧桐叶，久久没有出声。",
  "她嘴角微微上扬，转身看向门口那串被风吹响的铃铛。",
  "他嘴角微微上扬，把手里的茶杯轻轻搁回了桌面上。",
  "她嘴角微微上扬，抬手拢了拢被夜风吹乱的头发。",
];
let replyIdx = 0;
await page.route("https://llm.test/**", async route => {
  try { reqBodies.push(route.request().postData() || ""); } catch (e) { reqBodies.push(""); }
  const text = replies[Math.min(replyIdx++, replies.length - 1)];
  const sse =
    'data: {"choices":[{"delta":{"content":"' + text + '"}}]}\n\n' +
    'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
    "data: [DONE]\n\n";
  await route.fulfill({ status: 200, contentType: "text/event-stream", body: sse });
});

await page.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify(
      { base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  } catch (e) {}
});
await page.goto(BASE);
await page.waitForFunction(() => typeof setNav === "function" && typeof RP_PLOTRUN !== "undefined"
  && typeof RP_SLOPSTAT !== "undefined", null, { timeout: 15000 });

const stages = await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise(r => setTimeout(r, 800));
  return RP_PLOTRUN.listStages(run);
}, RUN);
await page.evaluate(({ run, stageId }) => { plotlineStart(run, stageId, ""); },
  { run: RUN, stageId: stages[0].id });
await page.waitForFunction(() => {
  try { return getHist(chatHistKey()).length >= 1; } catch (e) { return false; }
}, null, { timeout: 20000 });

/* 连发 4 条：每条发送前记下请求数，发送后该轮新增请求即本轮请求体 */
const perTurn = [];
for (let i = 0; i < 4; i++) {
  const mark = reqBodies.length;
  await page.evaluate((txt) => window.sendChatText(txt), "我点点头，继续听下去。");
  perTurn.push(reqBodies.slice(mark).join("\n"));
  await page.waitForFunction(() => {
    try { return !document.getElementById("live"); } catch (e) { return true; }
  }, null, { timeout: 20000 }).catch(() => {});
}
t("前 3 轮请求无文风提醒", perTurn.slice(0, 3).every(b => !b.includes("文风提醒")),
  perTurn.map(b => b.includes("文风提醒")));
t("第 4 轮请求带文风提醒与口头禅短语", perTurn[3].includes("【文风提醒（系统统计）】")
  && perTurn[3].includes("嘴角微微上扬"), perTurn[3].slice(-300));
const stat = await page.evaluate(() => {
  const all = JSON.parse(localStorage.getItem("nd_slopstat_v1") || "{}");
  const keys = Object.keys(all);
  return { keys: keys.length, phrases: keys.length ? all[keys[0]].phrases : {} };
});
t("本地统计已落盘且计数≥3", stat.keys >= 1 && (stat.phrases["嘴角微微上扬"] || 0) >= 3, stat);
t("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));

console.log(`\nslopstat e2e: ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
