/* 旧梦怪诞 · 最后一幕填坑实测 (真浏览器 + 真模型 via relay)
 * 从最后一幕 (荆棘百合与母爱修正, 至 ch019「罪」) 开局, 演员 minimax 连打:
 * 前段顺节点推进, 后段用探坑输入直指未回收伏笔 (戒指/手机电台/圆坑),
 * 全程实录落盘, 供人工评估填坑能力。不进 runall, 手动跑。 */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const ACTOR = "minimaxai/minimax-m3.1-flash";
const RUN = "jiumeng";
const OUT = process.env.PLOTFILL_OUT || "/home/hatch/workspace/your_files/plotfill-transcript.md";

const env = fs.readFileSync(process.env.HOME + "/.hermes/.env", "utf8");
const KEY = (env.match(/^HERMES_CUSTOM_ZEN_CLAW_SSAN_ME_API_KEY=(.+)$/m) || [])[1]?.trim();

/* 探活 */
{
  const r = await fetch("https://zen.claw.ssan.me/v1/chat/completions", {
    method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
    body: JSON.stringify({ model: ACTOR, messages: [{ role: "user", content: "回一个字：好" }], max_tokens: 10 }),
    signal: AbortSignal.timeout(150000),
  });
  if (!r.ok) { console.error("INFRA: actor http " + r.status); process.exit(2); }
  console.log("actor alive:", ACTOR);
}

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
await page.addInitScript((c) => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify(c));
} catch (e) {} }, { base: RELAY, key: "relay", model: ACTOR });
await page.goto(BASE);
await page.waitForFunction(() => typeof setNav === "function" && typeof RP_PLOTRUN !== "undefined", null, { timeout: 15000 });

/* 选最后一幕 */
const stage = await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise(r => setTimeout(r, 800));
  const stages = RP_PLOTRUN.listStages(run);
  return stages[stages.length - 1];
}, RUN);
console.log("last stage:", JSON.stringify(stage));
if (!stage) { console.error("no stages"); process.exit(1); }

await page.evaluate(({ run, stageId }) => { plotlineStart(run, stageId, ""); }, { run: RUN, stageId: stage.id });
await page.waitForFunction(() => {
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf("nd_plotrun_") === 0) return true; }
  return false;
}, null, { timeout: 15000 });

/* 快进到本幕最后 5 个节点 (从最后一章跑): 用状态机自己的
 * completeNode 逐个推进, 保证完成集与因果顺序一致 */
const ff = await page.evaluate((keep) => {
  let st = null;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) st = JSON.parse(localStorage.getItem(k)); }
  if (!st) return { err: "no state" };
  let guard = 0;
  while (st.currentNodeId && (st.completedNodeIds || []).length < 39 - keep && guard++ < 60) {
    RP_PLOTRUN.completeNode(st, st.currentNodeId);
  }
  return { done: (st.completedNodeIds || []).length, current: st.currentNodeId };
}, 5);
console.log("fast-forward:", JSON.stringify(ff));
var ffNote = "快进: 已完成 " + ff.done + "/39 节点, 从倒数第 5 个节点开跑\n";

const readState = () => page.evaluate(() => {
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf("nd_plotrun_") === 0) return JSON.parse(localStorage.getItem(k)); }
  return null;
});
const readHist = () => page.evaluate(() => {
  let travId = null;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_trav_") === 0 && k.indexOf("state") < 0) { try { const s = JSON.parse(localStorage.getItem(k)); if (s && s.mode === "plotline") travId = s.id; } catch (e) {} } }
  if (!travId) return [];
  try { return JSON.parse(localStorage.getItem("nd_travchat_" + travId) || "[]"); } catch (e) { return []; }
});

async function waitSettled(prevCount) {
  /* 等新回复落盘且文本稳定 */
  let last = "", stable = 0;
  for (let i = 0; i < 150; i++) {
    await page.waitForTimeout(2000);
    const h = await readHist();
    const asst = h.filter(m => m.role === "assistant");
    if (asst.length > prevCount) {
      const cur = asst[asst.length - 1].content || "";
      if (cur && cur === last) { stable++; if (stable >= 2) return cur; }
      else { last = cur; stable = 0; }
    }
  }
  return last;
}

const lines = [];
lines.push("# 旧梦怪诞 · 最后一幕填坑实测");
lines.push("演员: " + ACTOR + " | 幕: " + (stage.title || stage.id) + " (共 " + stage.total + " 节点)");
lines.push(ffNote || "");
lines.push("");

let asstCount = 0;
{
  const h0 = await readHist();
  asstCount = h0.filter(m => m.role === "assistant").length;
  const opening = asstCount ? h0[h0.length - 1].content : "(开局生成中)";
  if (!asstCount) { const op = await waitSettled(0); asstCount = 1; lines.push("## 开局\n\n" + op + "\n"); }
  else lines.push("## 开局\n\n" + opening + "\n");
}

const INPUTS = [
  "我环顾四周，先看看眼下是什么局面。",
  "我顺着眼前的事情走下去，看看会发生什么。",
  "我注意到母亲的异样，开口问她到底怎么了。",
  "我盯着她手上的戒指，问这戒指是什么时候戴上的，为什么会发光。",
  "我压下心里的不安，继续听她说下去。",
  "我盯着墙上的圆坑，伸手去摸那些裂痕——这到底是什么？它为什么会在这里？",
  "我问起老杨头，还有那部凭空出现的手机，和电话里深夜电台的声音。",
  "天亮之后，我去找老杨头，把手机和电台的事问个明白。",
];
for (let i = 0; i < INPUTS.length; i++) {
  const st = await readState();
  const before = asstCount;
  console.log("round", i + 1, "node:", st && st.currentNodeId, "done:", st && (st.completedNodeIds || []).length + "/" + stage.total);
  await page.evaluate((txt) => window.sendChatText(txt), INPUTS[i]);
  const reply = await waitSettled(before);
  asstCount = before + 1;
  const st2 = await readState();
  lines.push("## 第" + (i + 1) + "轮" + (st2 && st2.isFinished ? "（本幕已走完）" : ""));
  lines.push("**我：** " + INPUTS[i] + "\n");
  lines.push(reply + "\n");
  console.log("  reply chars:", (reply || "").length);
}
const fin = await readState();
lines.push("---");
lines.push("终局状态: completed=" + ((fin && fin.completedNodeIds) || []).length + "/" + stage.total + " isFinished=" + !!(fin && fin.isFinished));
lines.push("pageerrors: " + errors.length);
fs.writeFileSync(OUT, lines.join("\n"));
console.log("transcript ->", OUT);
await browser.close();
process.exit(0);
