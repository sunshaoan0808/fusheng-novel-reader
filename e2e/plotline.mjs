/* 浮生 · 走原著线实玩回归（2026-12-01 新建）
 * 缺口背景：剧情线（plotrun 状态机 + 导演蓝图）此前只有假 DOM 单测，
 * 从没有一条端到端实玩记录。本 spec 在真浏览器里用真蓝图数据
 * （旧梦怪诞 worldcard）走完一整幕：穿越入口 → 选书 → 选幕 → 逐轮
 * 发送推进节点 → 走完，沿途断言：
 *  - 每轮请求里注入了当前节点的导演调度块（【剧情节点】+ 改编化用）
 *  - 未来节点的 intent 绝不出现在任何请求里（防剧透）
 *  - 每轮恰好完成一个节点，currentNode 的同幕 dependsOn 恒 ⊆ 已完成
 *    （跨幕依赖 = 前幕既成事实，不阻塞；该语义由本 spec 首跑抓到的
 *    stage-02 走满 13/39 死锁定版，单测 test_plotrun 同口径守卫）
 *  - 走完后 isFinished、进度 100%，刷新页面状态仍在（localStorage 持久）
 * LLM 用 page.route 拦截回固定 SSE（确定性；节点推进由发送动作驱动，
 * 不依赖模型输出质量）。用法：bash e2e/run-plotline.sh [www目录] */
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
await page.route("https://llm.test/**", async route => {
  try { reqBodies.push(route.request().postData() || ""); } catch (e) { reqBodies.push(""); }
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

/* 进入走原著线选幕（真实入口函数，与卡片 onclick 同路径） */
const stagePick = await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise(r => setTimeout(r, 800));
  const stages = RP_PLOTRUN.listStages(run);
  /* 选节点最少的一幕走完，控制回归时长 */
  let best = null;
  for (const s of stages) if (!best || s.total < best.total) best = s;
  return best;
}, RUN);
t("选幕：拿到幕列表并选定最短幕", !!stagePick && stagePick.total > 0, stagePick);

await page.evaluate(({ run, stageId }) => { plotlineStart(run, stageId, ""); },
  { run: RUN, stageId: stagePick.id });
await page.waitForFunction(() => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) return true;
  }
  return false;
}, null, { timeout: 10000 });

const readState = () => page.evaluate(() => {
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) return JSON.parse(localStorage.getItem(k));
  }
  return null;
});
const st0 = await readState();
t("开局：状态机建态，currentNode 为本幕首节点且未完成任何节点",
  !!st0 && !!st0.currentNodeId && (st0.completedNodeIds || []).length === 0, st0);

/* 蓝图参照：本幕节点表 + 末节点 intent（未来剧透探针） */
const bp = await page.evaluate((run) => {
  const wc = window["__WORLDCARD_" + run];
  const dd = wc.directorDefinitions[0];
  return { nodes: dd.nodes, stages: dd.stages };
}, RUN);
const stageNodes = bp.nodes.filter(n => n.stageId === st0.stageId);
const nodeById = {}; stageNodes.forEach(n => nodeById[n.id] = n);
const lastIntent = (stageNodes[stageNodes.length - 1] || {}).intent || "";
t("蓝图：本幕节点数与选幕一致", stageNodes.length === stagePick.total,
  { a: stageNodes.length, b: stagePick.total });

/* 逐轮推进走完一整幕 */
let turns = 0, advanceOk = true, antiSpoilerOk = true, injectOk = true;
const maxTurns = stageNodes.length + 3;
while (turns < maxTurns) {
  const st = await readState();
  if (!st || !st.currentNodeId) break;
  const cur = nodeById[st.currentNodeId];
  const before = (st.completedNodeIds || []).length;
  const reqMark = reqBodies.length;
  await page.evaluate((txt) => window.sendChatText(txt), "我环顾四周，决定先静观其变。");
  turns++;
  /* 本轮请求检查：注入当前节点调度块 + 不含未来节点 intent */
  const mine = reqBodies.slice(reqMark).join("\n");
  if (cur) {
    if (mine.indexOf("【剧情节点】") < 0 || mine.indexOf("改编化用") < 0
        || mine.indexOf(cur.title.slice(0, 12)) < 0) injectOk = false;
    if (lastIntent && st.currentNodeId !== stageNodes[stageNodes.length - 1].id
        && mine.indexOf(lastIntent) >= 0) antiSpoilerOk = false;
  }
  const st2 = await readState();
  if (!st2) { advanceOk = false; break; }
  const done = (st2.completedNodeIds || []).length;
  if (st2.currentNodeId) {
    const nxt = nodeById[st2.currentNodeId];
    const deps = ((nxt && nxt.dependsOn) || []).filter(d => nodeById[d]);
    if (!deps.every(d => (st2.completedNodeIds || []).includes(d))) advanceOk = false;
    if (done !== before + 1) advanceOk = false;
  } else if (done !== stageNodes.length) { advanceOk = false; }
}
t("注入：每轮请求带当前节点调度块（剧情节点+改编化用+节点名）", injectOk);
t("防剧透：未来节点 intent 从未出现在请求里", antiSpoilerOk);
t("推进：每轮恰好完成一个节点且依赖恒满足", advanceOk, { turns });

const stF = await readState();
const fin = await page.evaluate((id) => {
  const s = RP_PLOTRUN.load(id); return s ? RP_PLOTRUN.isFinished(s) : null;
}, stF && stF.id);
t("走完：整幕节点全部完成且 isFinished", fin === true && (stF.completedNodeIds || []).length === stageNodes.length,
  { done: stF && (stF.completedNodeIds || []).length, total: stageNodes.length, turns });

/* 持久化：刷新后仍是走完状态 */
await page.reload();
await page.waitForFunction(() => typeof RP_PLOTRUN !== "undefined", null, { timeout: 15000 });
const stR = await readState();
t("持久化：刷新后剧情进度仍在", !!stR && (stR.completedNodeIds || []).length === stageNodes.length);
t("无未捕获页面错误", pageErrors.length === 0, pageErrors.slice(0, 3));

console.log(`\nplotline e2e: ${pass} passed, ${fail} failed (${turns} turns walked)`);
await browser.close();
process.exit(fail ? 1 : 0);
