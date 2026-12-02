/* 旧梦怪诞 · 填坑补跑 (ultra): 与昨晚同条件续跑未测四轮
 * - 演员换 openrouter/nvidia/nemotron-3-ultra-550b-a55b:free (用户 12-02 拍板)
 * - 最后一幕直接走完 39/39 (与昨晚第 7/8 轮的完结后语境对齐)
 * - 历史注入昨晚第 4 轮(戒指)与第 6 轮(圆坑)的真实问答, 让新模型站在
 *   已填的坑上继续; 然后原样重跑第 7/8 轮问法 + 两轮新探坑(林栀/旧梦之门) */
import { chromium, devices } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RELAY = "http://127.0.0.1:8902/v1";
const ACTOR = "openrouter/nvidia/nemotron-3-ultra-550b-a55b:free";
const RUN = "jiumeng";
const PREV = "/home/hatch/workspace/your_files/plotfill-transcript.md";
const OUT = "/home/hatch/workspace/your_files/plotfill-ultra.md";

const env = fs.readFileSync(process.env.HOME + "/.hermes/.env", "utf8");
const KEY = (env.match(/^HERMES_CUSTOM_ZEN_CLAW_SSAN_ME_API_KEY=(.+)$/m) || [])[1]?.trim();

/* 探活 (ultra 偶发 401, 重试一次) */
let alive = false;
for (let i = 0; i < 2 && !alive; i++) {
  try {
    const r = await fetch("https://zen.claw.ssan.me/v1/chat/completions", {
      method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer " + KEY },
      body: JSON.stringify({ model: ACTOR, messages: [{ role: "user", content: "回一个字：好" }], max_tokens: 10 }),
      signal: AbortSignal.timeout(150000),
    });
    alive = r.ok;
    console.log("probe try", i + 1, "->", r.status);
  } catch (e) { console.log("probe try", i + 1, "ERR", e.message); }
}
if (!alive) { console.error("INFRA: ultra not reachable"); process.exit(2); }

/* 从昨晚实录里提取第 4/6 轮的问答作种子历史 */
function extractRound(md, n) {
  const sec = md.split("## 第" + n + "轮")[1];
  if (!sec) return null;
  const body = sec.split("\n## ")[0];
  const m = body.match(/\*\*我：\*\* (.+)\n\n([\s\S]+)/);
  if (!m) return null;
  return { user: m[1].trim(), asst: m[2].trim() };
}
const prevMd = fs.readFileSync(PREV, "utf8");
const seeds = [extractRound(prevMd, 4), extractRound(prevMd, 6)].filter(Boolean);
console.log("seeds:", seeds.map(s => s.user.slice(0, 12)).join(" | "));
if (seeds.length < 2) { console.error("seed extraction failed"); process.exit(1); }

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

const stage = await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise(r => setTimeout(r, 800));
  const stages = RP_PLOTRUN.listStages(run);
  return stages[stages.length - 1];
}, RUN);
console.log("last stage:", stage && stage.id, stage && stage.total);
await page.evaluate(({ run, stageId }) => { plotlineStart(run, stageId, ""); }, { run: RUN, stageId: stage.id });
await page.waitForFunction(() => {
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.indexOf("nd_plotrun_") === 0) return true; }
  return false;
}, null, { timeout: 15000 });

/* 走完 39/39 */
const ff = await page.evaluate(() => {
  let st = null;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_plotrun_") === 0) st = JSON.parse(localStorage.getItem(k)); }
  let guard = 0;
  while (st.currentNodeId && guard++ < 60) RP_PLOTRUN.completeNode(st, st.currentNodeId);
  return { done: (st.completedNodeIds || []).length, current: st.currentNodeId };
});
console.log("fast-forward all:", JSON.stringify(ff));

const readHist = () => page.evaluate(() => {
  let travId = null;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_trav_") === 0 && k.indexOf("state") < 0) { try { const s = JSON.parse(localStorage.getItem(k)); if (s && s.mode === "plotline") travId = s.id; } catch (e) {} } }
  if (!travId) return [];
  try { return JSON.parse(localStorage.getItem("nd_travchat_" + travId) || "[]"); } catch (e) { return []; }
});
async function waitSettled(prevCount) {
  let last = "", stable = 0;
  for (let i = 0; i < 200; i++) {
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

/* 等开局落盘后注入种子历史 (走 saveHist, 避 RP_STORE 影子) */
let h0 = await readHist();
if (!h0.filter(m => m.role === "assistant").length) { await waitSettled(0); h0 = await readHist(); }
const seedResult = await page.evaluate((seedPairs) => {
  let travId = null;
  for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i);
    if (k && k.indexOf("nd_trav_") === 0 && k.indexOf("state") < 0) { try { const s = JSON.parse(localStorage.getItem(k)); if (s && s.mode === "plotline") travId = s.id; } catch (e) {} } }
  if (!travId) return { err: "no trav" };
  const key = "nd_travchat_" + travId;
  const h = getHist(key);
  for (const p of seedPairs) { h.push({ role: "user", content: p.user }); h.push({ role: "assistant", content: p.asst }); }
  saveHist(key, h);
  return { len: h.length };
}, seeds);
console.log("seeded:", JSON.stringify(seedResult));

const lines = [];
lines.push("# 旧梦怪诞 · 填坑补跑（ultra）");
lines.push("演员: " + ACTOR + " | 最后一幕已走完 39/39, 历史含昨晚第 4/6 轮已填问答");
lines.push("");
let asstCount = (await readHist()).filter(m => m.role === "assistant").length;

const INPUTS = [
  "我问起老杨头，还有那部凭空出现的手机，和电话里深夜电台的声音。",
  "天亮之后，我去找老杨头，把手机和电台的事问个明白。",
  "我问起林栀——她出事那晚，直播里到底发生了什么？",
  "我试着像以前那样回到梦里，却发现旧梦之门推不开了——这是为什么？",
];
for (let i = 0; i < INPUTS.length; i++) {
  const before = asstCount;
  console.log("round", i + 1, "sending…");
  await page.evaluate((txt) => window.sendChatText(txt), INPUTS[i]);
  const reply = await waitSettled(before);
  asstCount = before + 1;
  lines.push("## 补跑第" + (i + 1) + "轮");
  lines.push("**我：** " + INPUTS[i] + "\n");
  lines.push((reply || "(空回复)") + "\n");
  console.log("  reply chars:", (reply || "").length);
}
lines.push("---");
lines.push("pageerrors: " + errors.length);
fs.writeFileSync(OUT, lines.join("\n"));
console.log("transcript ->", OUT);
await browser.close();
process.exit(0);
