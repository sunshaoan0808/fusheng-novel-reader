/* 浮生 · 幕生命周期套件 e2e（2026-12-02 新建）
 * 断言：走完一幕的当轮，历史里落一张幕末结算卡（关键事件/下一幕预告），
 * DOM 渲染出 .stageend；点「进入下一幕」后新会话第一条是转场分隔卡
 * （第 2 幕 + 前情提要），且第一幕进场时没有分隔卡。
 * 手法与 plotfill 同：真蓝图（旧梦）+ 假 LLM 路由；节点用
 * RP_PLOTRUN.completeNode 快进到只剩最后一个，再发一条真消息触发
 * 发送链路的幕末结算接线。用法：bash e2e/run-stagelifecycle.sh [www目录] */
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

await page.route("https://llm.test/**", async route => {
  const sse =
    'data: {"choices":[{"delta":{"content":"夜色里，事情正按着看不见的线索往前走。"}}]}\n\n' +
    'data: {"choices":[{"delta":{"content":"他站在门口，望着远处的灯火，久久没有说话。"}}]}\n\n' +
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
await page.waitForFunction(() => typeof setNav === "function" && typeof RP_PLOTRUN !== "undefined",
  null, { timeout: 15000 });

const stages = await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise(r => setTimeout(r, 800));
  return RP_PLOTRUN.listStages(run);
}, RUN);
t("选幕：至少两幕（需要下一幕做预告）", stages.length >= 2, stages.length);
const s0 = stages[0], s1 = stages[1];

await page.evaluate(({ run, stageId }) => { plotlineStart(run, stageId, ""); },
  { run: RUN, stageId: s0.id });
/* 等开场白落盘（第一幕不应有转场卡） */
await page.waitForFunction(() => {
  try { return getHist(chatHistKey()).length >= 1; } catch (e) { return false; }
}, null, { timeout: 20000 });
const hist0 = await page.evaluate(() => getHist(chatHistKey()));
t("第一幕进场：有开场白且无转场分隔卡", hist0.length >= 1 && !hist0[0].stageDiv, hist0.length);

/* 快进到只剩最后一个节点 */
const ff = await page.evaluate((runId) => {
  const st = RP_PLOTRUN.latestFor(runId, undefined) || null;
  const all = RP_PLOTRUN.allStates().filter(s => s.runId === runId);
  const mine = all.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))[0];
  if (!mine) return { err: "no state" };
  let stt = RP_PLOTRUN.load(mine.id), guard = 0;
  const total = RP_PLOTRUN.progress(stt).total;
  while (stt.currentNodeId && guard++ < 600) {
    const done = (stt.completedNodeIds || []).length;
    if (total - done <= 1) break;
    const node = RP_PLOTRUN.nodeById(runId, stt.currentNodeId);
    RP_PLOTRUN.completeNode(stt, stt.currentNodeId,
      node && node.execution === "foreground" ? "顺势而为" : undefined);
    stt = RP_PLOTRUN.load(mine.id);
  }
  return { id: mine.id, done: (stt.completedNodeIds || []).length, total, cur: stt.currentNodeId };
}, RUN);
t("快进：只剩最后一个节点", !!ff.cur && ff.total - ff.done === 1, ff);

/* 发一条真消息，走完本幕 → 结算卡应落进历史 */
await page.evaluate((txt) => window.sendChatText(txt), "我点点头，按下心头的疑惑，继续往前走。");
await page.waitForFunction((id) => {
  const s = RP_PLOTRUN.load(id); return s && RP_PLOTRUN.isFinished(s);
}, ff.id, { timeout: 30000 });
await page.waitForFunction(() => {
  try { return getHist(chatHistKey()).some(m => m && m.stageEnd); } catch (e) { return false; }
}, null, { timeout: 10000 });
const hist1 = await page.evaluate(() => getHist(chatHistKey()));
const settleMsg = hist1.find(m => m && m.stageEnd);
t("结算：历史里有 stageEnd 且指向下一幕", !!settleMsg && settleMsg.stageEnd.next
  && settleMsg.stageEnd.next.id === s1.id, settleMsg && settleMsg.stageEnd);
t("结算：关键事件非空、完成数=总数", !!settleMsg && settleMsg.stageEnd.keyEvents.length > 0
  && settleMsg.stageEnd.done === settleMsg.stageEnd.total,
  settleMsg && { d: settleMsg.stageEnd.done, t: settleMsg.stageEnd.total, k: settleMsg.stageEnd.keyEvents.length });

const dom = await page.evaluate(() => {
  const el = document.querySelector(".stageend");
  return { has: !!el, text: el ? el.textContent : "",
    btn: !!document.querySelector(".stageend-go") };
});
t("结算：DOM 渲染出结算卡与进入下一幕按钮", dom.has && dom.text.includes("本幕走完")
  && dom.text.includes("下一幕") && dom.btn, dom.text.slice(0, 80));

/* 点「进入下一幕」→ 新会话第一条应是转场分隔卡 */
await page.click(".stageend-go");
await page.waitForFunction((title0) => {
  try {
    const h = getHist(chatHistKey());
    return h.length >= 2 && h[0].stageDiv && h[0].stageDiv.prevTitle === title0;
  } catch (e) { return false; }
}, s0.title, { timeout: 20000 });
const hist2 = await page.evaluate(() => getHist(chatHistKey()));
t("转场：新会话首条为第 2 幕分隔卡且带前情", !!hist2[0].stageDiv
  && hist2[0].stageDiv.stageNo === 2 && !!hist2[0].stageDiv.prevRecap, hist2[0].stageDiv);
const dom2 = await page.evaluate(() => {
  const el = document.querySelector(".stagediv");
  return { has: !!el, text: el ? el.textContent : "" };
});
t("转场：DOM 渲染出分隔卡与前情提要", dom2.has && dom2.text.includes("前情"), dom2.text.slice(0, 80));
t("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));

console.log(`\nstagelifecycle e2e: ${pass} passed, ${fail} failed`);
await browser.close();
process.exit(fail ? 1 : 0);
