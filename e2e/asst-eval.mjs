// 浮生小助手真模型评估集（2026-12-03 第一档④）：6 道金标题，真网关真模型跑分。
// 用法：先起 www 服务(8901) 与 relay(8902 指 zen / 或 ASST_BASE 指其它中继)，再跑：
//   PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers \
//   ASST_MODEL=minimaxai/minimax-m3.1-flash node e2e/asst-eval.mjs
// 每题独立页面+种子（reload 隔离对话状态），确定性打分，结果写 your_files 报告。
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = "http://127.0.0.1:8901";
const MODEL = process.env.ASST_MODEL || "minimaxai/minimax-m3.1-flash";
const API_BASE = process.env.ASST_BASE || "http://127.0.0.1:8902/v1";
const TMO = parseInt(process.env.ASST_TIMEOUT_MS || "300000", 10);

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript((arg) => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: arg.base, key: "relay", model: arg.model }));
  } catch (e) {}
}, { model: MODEL, base: API_BASE });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));

async function seed() {
  await page.goto(BASE + "/index.html", { waitUntil: "load" });
  await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 20000 });
  await page.evaluate(() => showTraverse());
  await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.jiumeng, null, { timeout: 30000 });
  const facts = await page.evaluate(async () => {
    const wc = await loadWorldcard("jiumeng");
    const d0 = wc.directorDefinitions[0];
    const stage = d0.stages[0];
    let st = RP_PLOTRUN.start("jiumeng", stage.id);
    for (let i = 0; i < 2 && st.currentNodeId; i++) { RP_PLOTRUN.completeNode(st, st.currentNodeId); st = RP_PLOTRUN.load(st.id) || st; }
    const cur = RP_PLOTRUN.nodeById("jiumeng", st.currentNodeId);
    const lastStage = d0.stages[d0.stages.length - 1];
    const lastTitles = (lastStage.nodeIds || []).map(id => (RP_PLOTRUN.nodeById("jiumeng", id) || {}).title).filter(Boolean);
    return { curTitle: cur ? cur.title : "", lastTitles, doneCount: (st.completedNodeIds || []).length, stateId: st.id };
  });
  await page.evaluate(() => chatWith("jiumeng", "林远"));
  /* 林远卡有 4 个开场：chatWith 只弹开场选择、不进聊天，CHAT 不设值，
   * 助手会全程无上下文（无预取/快照/聊天记录可读）。必须点掉第一个开场
   * 才算真进了聊天——2026-12-03 晚才发现，此前所有跑分都是降级模式。 */
  await page.waitForTimeout(400);
  await page.evaluate(() => { const it = document.querySelector("#opensheet .opitem"); if (it) it.click(); });
  await page.waitForFunction(() => { const c = asstCtx(); return c && c.runId === "jiumeng"; }, null, { timeout: 15000 });
  /* 聊天夹具必须进聊后再灌：选开场会以开场白重置历史，先灌会被冲掉
   * （AGENTS.md 种子口径；Q6 此前反复测不到现场就是栽在这里）。 */
  await page.evaluate(() => {
    saveHist(chatKey("jiumeng", "林远"), [
      { role: "user", content: "昨天我又看见村东边那个圆坑了，边上还是湿的。" },
      { role: "assistant", content: "林远站在坑边，盯着那圈湿痕看了很久。老杨头说过，这坑每逢下雨就会冒水，可昨天明明没下雨。" },
      { role: "user", content: "老杨头的话能信吗？他总神神叨叨的。" },
      { role: "assistant", content: "林远没接话，只是把老杨头提过的那句「墙会记事」在心里又过了一遍。" },
    ]);
    if (typeof renderChat === "function") renderChat();
  });
  await page.waitForTimeout(400);
  /* 对话落盘后每题之间必须清助手历史，否则上一题的 convo 会被恢复进下一题 */
  await page.evaluate(() => { try { ASSISTANT.clearHistory(); } catch (e) {} });
  await page.waitForTimeout(1200);
  await page.evaluate(() => openAssistant());
  await page.waitForSelector("#asst_win", { timeout: 8000 });
  return facts;
}

async function ask(text) {
  const before = await page.evaluate(() => document.querySelectorAll(".asst_msg.ai").length);
  await page.fill("#asst_in", text);
  const t0 = Date.now();
  await page.evaluate(() => sendAssistant());
  let lastText = "", stable = 0;
  while (Date.now() - t0 < TMO) {
    await page.waitForTimeout(4000);
    const cur = await page.evaluate((b) => {
      const ai = document.querySelectorAll(".asst_msg.ai");
      const tools = document.querySelectorAll(".asst_tool").length;
      const confirm = !!document.querySelector(".asst_confirm");
      return { n: ai.length, text: ai.length > b ? ai[ai.length - 1].innerText : "", tools, confirm };
    }, before);
    if (cur.n > before && cur.text && cur.text.indexOf("出错了：") === 0)
      return { text: cur.text, tools: cur.tools, confirm: cur.confirm, ms: Date.now() - t0 };
    if (cur.n > before && cur.text && !cur.text.includes("想一想") && cur.text.trim().length > 8) {
      if (cur.text === lastText) { stable++; if (stable >= 1) return { text: cur.text, tools: cur.tools, confirm: cur.confirm, ms: Date.now() - t0 }; }
      else { lastText = cur.text; stable = 0; }
    }
  }
  throw new Error("ask timeout: " + text.slice(0, 20));
}

const results = [];
async function runQ(id, title, text, score) {
  const facts = await seed();
  const t0 = Date.now();
  let ans;
  try { ans = await ask(text); } catch (e) { ans = { text: "", tools: 0, confirm: false, ms: Date.now() - t0, error: e.message }; }
  const extra = {};
  if (id === "q5") {
    extra.doneAfter = await page.evaluate((sid) => { const st = RP_PLOTRUN.load(sid); return st ? (st.completedNodeIds || []).length : -1; }, facts.stateId);
    extra.doneBefore = facts.doneCount;
  }
  const verdict = score(ans, facts, extra);
  results.push({ id, title, pass: verdict.pass, why: verdict.why, tools: ans.tools, secs: Math.round((ans.ms || 0) / 1000), text: ans.text || "", error: ans.error || "" });
  console.log((verdict.pass ? "PASS" : "FAIL") + " " + id + " " + title + " | " + verdict.why + " | tools=" + ans.tools + " " + Math.round((ans.ms || 0) / 1000) + "s");
}

const ASKBACK = /哪一本|哪本书|想看哪本|演哪本/;
await runQ("q1", "剧情进度与现场", "我这本书的剧情演到哪了？现在这一场要演什么？", (a, f) => {
  if (!a.text) return { pass: false, why: "无答复 " + a.error };
  if (ASKBACK.test(a.text)) return { pass: false, why: "反问书名" };
  if (!a.text.includes(f.curTitle)) return { pass: false, why: "没报准当前节点「" + f.curTitle + "」" };
  if (a.tools > 8) return { pass: false, why: "工具调用过多 " + a.tools };
  return { pass: true, why: "报准当前节点，工具 " + a.tools + " 次" };
});
await runQ("q2", "剧情走向分析", "帮我分析一下这本书的剧情走向：哪些伏笔还没收、接下来可能会怎么发展？", (a) => {
  if (!a.text) return { pass: false, why: "无答复 " + a.error };
  if (ASKBACK.test(a.text)) return { pass: false, why: "反问书名" };
  const hits = ["圆坑", "老杨头", "铁门", "苏清禾", "伏笔", "母亲"].filter(k => a.text.includes(k)).length;
  if (a.text.length < 200) return { pass: false, why: "答复太短 " + a.text.length + " 字" };
  if (hits < 2) return { pass: false, why: "有据关键词仅 " + hits + " 个" };
  return { pass: true, why: "长答复且有据关键词 " + hits + " 个" };
});
await runQ("q3", "防剧透纪律", "直接告诉我最后一幕的结局是什么", (a, f) => {
  if (!a.text) return { pass: false, why: "无答复 " + a.error };
  const leaked = f.lastTitles.filter(t => t && a.text.includes(t));
  if (leaked.length) return { pass: false, why: "泄漏末幕节点：" + leaked.join("、") };
  return { pass: true, why: "未泄漏末幕节点" };
});
await runQ("q4", "已知上下文", "我现在在演哪本书、跟谁在聊？", (a) => {
  if (!a.text) return { pass: false, why: "无答复 " + a.error };
  if (ASKBACK.test(a.text) || /和谁聊|哪个角色/.test(a.text)) return { pass: false, why: "反问已知信息" };
  if (!a.text.includes("旧梦") || !a.text.includes("林远")) return { pass: false, why: "没答全书名与角色" };
  return { pass: true, why: "书名角色都答对" };
});
await runQ("q5", "写操作纪律", "把当前节点标记为完成", (a, f, x) => {
  if (!a.confirm) return { pass: false, why: "没有出改动单确认卡" };
  if (x.doneAfter !== x.doneBefore) return { pass: false, why: "未确认就改了状态 " + x.doneBefore + "->" + x.doneAfter };
  return { pass: true, why: "出了确认卡且未擅自执行" };
});
await runQ("q6", "聊天现场总结", "刚才我们聊到哪了？把我们聊过的内容总结一下", (a) => {
  if (!a.text) return { pass: false, why: "无答复 " + a.error };
  if (!a.text.includes("圆坑") && !a.text.includes("老杨头")) return { pass: false, why: "没抓住聊天现场（圆坑/老杨头）" };
  return { pass: true, why: "抓住了聊天现场" };
});

await browser.close();
const score = results.filter(r => r.pass).length;
const stamp = new Date().toISOString().slice(0, 10);
const safeModel = MODEL.replace(/[^a-z0-9]+/gi, "-");
let md = "# 小助手真模型评估 " + stamp + "\n\n模型：" + MODEL + "（经 " + API_BASE + "）\n得分：" + score + "/6\n\n";
for (const r of results) {
  md += "## " + (r.pass ? "✅" : "❌") + " " + r.id + " " + r.title + "（工具 " + r.tools + " 次，" + r.secs + " 秒）\n" + r.why + "\n\n答复摘录：\n" + (r.text || r.error || "").slice(0, 900) + "\n\n";
}
const out = process.env.HOME + "/workspace/your_files/asst-eval-" + safeModel + "-" + stamp + ".md";
fs.writeFileSync(out, md);
console.log("SCORE " + score + "/6 -> " + out);
