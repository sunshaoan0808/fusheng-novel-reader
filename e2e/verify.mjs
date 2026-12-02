// 二期验货 e2e：走剧本回复写出关系越阶（低阶段宣称成亲）→ 硬校验命中 →
// fix 重写一次 → 历史里落的是修后文本；全程假 LLM 确定性。
import { chromium } from "playwright";
import http from "node:http";

const BAD = "是夜月明如水，二人情投意合，当夜便拜堂成亲，喜结连理。";
const FIXED = "宝玉只是含笑看着她，半晌没有说话，廊下的风把灯影吹得轻轻晃。";
let fixCalls = 0;
const server = http.createServer((req, res) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Headers", "*");
  res.setHeader("Access-Control-Allow-Methods", "*");
  if (req.method === "OPTIONS") { res.end(); return; }
  let body = "";
  req.on("data", c => body += c);
  req.on("end", () => {
    let j = {}; try { j = JSON.parse(body); } catch (e) {}
    const sysAll = (j.messages || []).map(m => String(m.content || "")).join("\n");
    if (j.stream === false) {
      if (sysAll.includes("重写下面的回复")) { fixCalls++; res.end(JSON.stringify({ choices: [{ message: { content: FIXED } }] })); return; }
      res.end(JSON.stringify({ choices: [{ message: { content: "{\"issues\": []}" } }] })); return;
    }
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const chunk = (c, fr) => "data: " + JSON.stringify({ choices: [{ delta: c ? { content: c } : {}, finish_reason: fr || null }] }) + "\n\n";
    res.write(chunk(BAD)); res.write(chunk(null, "stop")); res.write("data: [DONE]\n\n"); res.end();
  });
});
await new Promise(r => server.listen(0, "127.0.0.1", r));
const LLM = "http://127.0.0.1:" + server.address().port + "/v1";

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
const errs = [];
page.on("pageerror", e => errs.push(String(e)));
await page.addInitScript((llm) => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: llm, key: "sk-test", model: "test-model" }));
}, LLM);
await page.goto("http://127.0.0.1:8901/index.html", { waitUntil: "load" });
await page.waitForTimeout(1200);

let pass = 0, fail = 0;
const t = (n, c, x) => { c ? pass++ : (fail++, console.log("FAIL:", n, x !== undefined ? JSON.stringify(x) : "")); };

// 走真实入口进红楼 stage-07 开走剧本（与 fate.mjs 同一路径）
await page.evaluate(async () => {
  plotlinePickBook();
  await new Promise(r => setTimeout(r, 300));
  plotlinePickStage("honglou_full");
  await new Promise(r => setTimeout(r, 800));
});
await page.waitForFunction(() => {
  try { return !!RP_PLOTRUN.nodeById("honglou_full", "event-e436"); } catch (e) { return false; }
}, null, { timeout: 15000 });
const cur = await page.evaluate(() => {
  plotlineStart("honglou_full", "stage-07", "");
  const trav = RP_TRAVERSE.get(CHAT.travId);
  const st = RP_PLOTRUN.load(trav.plotrunId);
  window.__tid = trav.id;
  return { nodeId: st.currentNodeId, travId: trav.id };
});
t("已进入走剧本节点", !!cur.nodeId, cur);

await page.evaluate(() => { window.sendChatText("继续"); });
await page.waitForFunction(() => {
  const h = getHist("nd_travchat_" + window.__tid) || [];
  return h.some(m => m.role === "assistant" && String(m.content || "").length > 10);
}, null, { timeout: 20000 });
await page.waitForTimeout(600);
const after = await page.evaluate(() => {
  const h = getHist("nd_travchat_" + window.__tid) || [];
  const last = h.filter(m => m.role === "assistant").pop();
  return { content: last ? String(last.content || "") : "" };
});
t("fix 被调用一次", fixCalls === 1, fixCalls);
t("历史落的是修后文本", after.content.includes("灯影"), after.content);
t("越阶宣称已被清掉", !after.content.includes("成亲"), after.content);
t("无页面错误", errs.length === 0, errs);

console.log("verify e2e:", pass + " pass,", fail + " fail");
await browser.close();
server.close();
process.exit(fail ? 1 : 0);
