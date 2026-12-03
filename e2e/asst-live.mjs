/* 小助手真模型实跑（手动工具，不进 runall）：真网关（经 relay）+ 真数据（旧梦怪诞）。
 * 种子：走剧本存档（第一幕，完成 2 个节点）+ 林远单聊历史几条。
 * 问两题：1) 剧情进度与当前现场 2) 剧情分析与建议。产出截图与记录。 */
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const MODEL = process.env.ASST_MODEL || "minimaxai/minimax-m3.1-flash";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript((arg) => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: arg.base, key: "relay", model: arg.model }));
  } catch (e) {}
}, { model: MODEL, base: process.env.ASST_BASE || "http://127.0.0.1:8902/v1" });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof NAV !== "undefined" && document.getElementById("view") && document.getElementById("view").innerHTML.length > 100, null, { timeout: 20000 });
await page.evaluate(() => showTraverse());
await page.waitForFunction(() => window.__DATA__ && window.__DATA__.runs && window.__DATA__.runs.jiumeng, null, { timeout: 30000 });

const seed = await page.evaluate(async () => {
  const wc = await loadWorldcard("jiumeng");
  const dd = wc.directorDefinitions[0];
  const stage = dd.stages[0];
  let st = RP_PLOTRUN.start("jiumeng", stage.id);
  const doneTitles = [];
  for (let i = 0; i < 2 && st.currentNodeId; i++) {
    const n = RP_PLOTRUN.nodeById("jiumeng", st.currentNodeId);
    RP_PLOTRUN.completeNode(st, st.currentNodeId);
    doneTitles.push(n ? n.title : "?");
    st = RP_PLOTRUN.load(st.id) || st;
  }
  const cur = st.currentNodeId ? RP_PLOTRUN.nodeById("jiumeng", st.currentNodeId) : null;
  const hist = [
    { role: "user", content: "林远，村西头那个圆坑，你小时候见过吗？", ts: Date.now() - 900000 },
    { role: "assistant", name: "林远", content: "见过。那坑邪性，村里老人都不让小孩靠近。我小时候在那附近摔过一跤，爬起来发现鞋上全是黑灰，洗都洗不掉。", ts: Date.now() - 840000 },
    { role: "user", content: "老杨头跟圆坑有什么关系？", ts: Date.now() - 780000 },
    { role: "assistant", name: "林远", content: "他守着那一带。村里人说他年轻时在那坑边出过事，从那以后就有点疯疯癫癫的，可他对我不坏，总塞给我糖。", ts: Date.now() - 720000 },
  ];
  saveHist(chatKey("jiumeng", "林远"), hist);
  return { stageTitle: stage.title, stageNodes: (dd.nodes || []).filter(n => n.stageId === stage.id).length, doneTitles, curTitle: cur ? cur.title : null };
});
console.log("SEED:", JSON.stringify(seed));

await page.evaluate(() => chatWith("jiumeng", "林远"));
await page.waitForTimeout(1500);
await page.evaluate(() => openAssistant());
await page.waitForSelector("#asst_win", { timeout: 8000 });

async function ask(q, tag) {
  const before = await page.evaluate(() => document.querySelectorAll(".asst_msg.ai").length);
  await page.fill("#asst_in", q);
  await page.evaluate(() => sendAssistant());
  let lastText = "", stable = 0;
  const t0 = Date.now();
  while (Date.now() - t0 < 540000) {
    await page.waitForTimeout(4000);
    const cur = await page.evaluate((b) => {
      const ai = [...document.querySelectorAll(".asst_msg.ai")];
      const tools = [...document.querySelectorAll(".asst_tool")].map(e => e.textContent);
      const last = ai.length > b ? ai[ai.length - 1] : null;
      return { n: ai.length, tools, text: last ? last.innerText : "", html: last ? last.innerHTML : "" };
    }, before);
    if (cur.n > before && cur.text && !cur.text.includes("想一想") && cur.text.trim().length > 8) {
      if (cur.text === lastText) { stable++; if (stable >= 2) { await page.screenshot({ path: "e2e/shot-asst-live-" + tag + ".png" }); return cur; } }
      else stable = 0;
      lastText = cur.text;
    }
  }
  throw new Error("ask timeout: " + tag);
}

const ONLY = process.env.ONLY || "";
const r1 = ONLY === "q2" ? { tools: [], text: "(本轮跳过)" }
  : await ask("我这本书的剧情演到哪了？现在这一场要演什么？", "q1");
if (ONLY !== "q2") { console.log("=== Q1 TOOLS:", JSON.stringify(r1.tools)); console.log("=== Q1 ANSWER:\n" + r1.text); }
const r2 = await ask("帮我分析一下接下来的剧情走向：还有哪些伏笔没收、我该先推进哪条线？给我有依据的建议。", "q2");
console.log("=== Q2 TOOLS:", JSON.stringify(r2.tools.slice(r1.tools.length)));
console.log("=== Q2 ANSWER:\n" + r2.text);
fs.writeFileSync(process.env.HOME + "/workspace/your_files/asst-live-transcript.md",
  "# 小助手实跑记录（" + MODEL + "，旧梦怪诞）\n\n种子：第一幕《" + seed.stageTitle + "》共 " + seed.stageNodes + " 节点，已完成：" + seed.doneTitles.join("、") + "；当前节点：" + seed.curTitle + "\n\n## Q1 剧情演到哪了\n\n工具：" + r1.tools.join(" / ") + "\n\n" + r1.text + "\n\n## Q2 剧情分析\n\n工具：" + r2.tools.slice(r1.tools.length).join(" / ") + "\n\n" + r2.text + "\n");
await browser.close();
console.log("DONE");
