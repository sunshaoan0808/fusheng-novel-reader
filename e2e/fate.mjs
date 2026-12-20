/* 浮生 · 命运骰一期全链验收（2026-12-02 新建）
 * 真浏览器 + 真蓝图（红楼 stage-07 定情节点 event-e436）：
 * 把 plotrun 当前节点拨到命运节点后发一轮，断言——
 *  - 本轮请求注入了【命运骰】裁定指令（导演素材层）
 *  - plotrun 状态里落盘了掷骰记录（roll/chance/tier），刷新不重掷
 *  - 聊天历史里落了一张命运骰卡（m.fate）
 *  - 节点完成给在场演员事件落账（贾宝玉好感 +8，里程碑通道）
 * LLM 用 page.route 拦截回固定 SSE。用法：bash e2e/run-fate.sh [www目录] */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN = "honglou_full";
const STAGE = "stage-07";
const NODE = "event-e436";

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
await page.route("https://llm.test/**", async route => {
  try { reqBodies.push(route.request().postData() || ""); } catch (e) { reqBodies.push(""); }
  const sse =
    'data: {"choices":[{"delta":{"content":"廊下相见，彼此都是一怔。"}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":"他解下汗巾递过来，眼里有笑。"}}]}\n\n' +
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
  && typeof RP_FATE !== "undefined" && typeof RP_ADJUDICATE !== "undefined",
  null, { timeout: 15000 });
t("模块在场：RP_FATE / RP_ADJUDICATE 已加载", await page.evaluate(() => typeof RP_FATE !== "undefined" && typeof RP_ADJUDICATE !== "undefined"));

/* 走真实入口（选书/选幕会把 worldcard 数据装载进页面，plotrun 才能读到蓝图） */
await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise(r => setTimeout(r, 800));
}, RUN);
await page.waitForFunction((nodeId) => {
  try { return !!RP_PLOTRUN.nodeById("honglou_full", nodeId); } catch (e) { return false; }
}, NODE, { timeout: 15000 });
await page.evaluate(({ run, stage }) => { plotlineStart(run, stage, ""); }, { run: RUN, stage: STAGE });
await page.waitForFunction(() => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) {
      const st = JSON.parse(localStorage.getItem(k));
      if (st && st.currentNodeId) return true;
    }
  }
  return false;
}, null, { timeout: 10000 });

/* 把当前节点拨到命运节点（定情），清掉可能已有的骰记录 */
const setup = await page.evaluate((nodeId) => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) {
      const st = JSON.parse(localStorage.getItem(k));
      st.currentNodeId = nodeId;
      st.fate = {}; st.fateStreak = 0;
      localStorage.setItem(k, JSON.stringify(st));
      return { id: st.id, runId: st.runId };
    }
  }
  return null;
}, NODE);
t("拨节点：plotrun 当前 = 定情节点", !!setup, setup);

const reqMark = reqBodies.length;
await page.evaluate((txt) => window.sendChatText(txt), "我笑着迎上去，与他叙话。");
await page.waitForTimeout(600);

const mine = reqBodies.slice(reqMark).join("\n");
t("注入：本轮请求带【命运骰】裁定指令", mine.indexOf("【命运骰】") >= 0 && mine.indexOf("不可更改") >= 0);

const after = await page.evaluate((nodeId) => {
  let st = null;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) st = JSON.parse(localStorage.getItem(k));
  }
  let fateMsg = null;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k || k.indexOf("nd_travchat_") !== 0) continue;
    try {
      const h = JSON.parse(localStorage.getItem(k));
      if (Array.isArray(h)) for (const m of h) if (m && m.fate && m.fate.nodeId === nodeId) fateMsg = m.fate;
    } catch (e) {}
  }
  return { rec: st && st.fate ? st.fate[nodeId] : null, fateMsg,
    favor: (typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf) ? RP_WIRING.favorOf("honglou_full", "贾宝玉") : null };
}, NODE);
t("落盘：掷骰记录在 plotrun 状态里", !!after.rec && after.rec.roll >= 1 && after.rec.roll <= 100
  && ["great", "success", "costly", "twist"].indexOf(after.rec.tier) >= 0, after.rec);
t("落卡：聊天历史里有命运骰卡", !!after.fateMsg && after.fateMsg.roll === (after.rec && after.rec.roll), after.fateMsg);
t("落账：贾宝玉好感 +8（里程碑事件）", after.favor === 8, after.favor);

/* 刷新后骰记录不变（不重掷） */
await page.reload();
await page.waitForFunction(() => typeof RP_PLOTRUN !== "undefined", null, { timeout: 15000 });
const rec2 = await page.evaluate((nodeId) => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) {
      const st = JSON.parse(localStorage.getItem(k));
      return st.fate ? st.fate[nodeId] : null;
    }
  }
  return null;
}, NODE);
t("持久：刷新后骰值不变", !!rec2 && !!after.rec && rec2.roll === after.rec.roll && rec2.tier === after.rec.tier);
t("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));

console.log(`\nfate e2e: ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
