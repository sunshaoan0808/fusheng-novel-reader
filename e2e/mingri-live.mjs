/* 明日重置 · 走剧本真模型实跑（手动工具，不进 runall）：
 * 真 App 页 + 本地中继(relay-go 8904) + OpenCode Go deepseek-v4.1-flash。
 * 用户扮江逾白发 3 轮，AI 扮导演/顾云澜，落盘对话全文与截图。 */
import { chromium } from "playwright";
import fs from "node:fs";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN = "mingri_chongzhi";
const OUT = "/home/hatch/workspace/mingri_live_test";
fs.mkdirSync(OUT, { recursive: true });

const TURNS = [
  "（我笑着坐下，端起粥碗）妈，我说真的——今天已经是第三遍了。不信我考考你：你接下来会先白我一眼，再说一句\"考完试就疯了\"，然后起身去拿咸菜。对不对？",
  "你看，全应验了吧？这个世界到了明天就会重置，只有我一个人记得。陪我疯一天，干什么都不留痕迹——吃完饭先陪我去把那辆机车提了，怎么样？",
  "（我凑近一点，压低声音）其实我最想知道一件事——毕业寄语那封信，你到底写了什么？今天破个例，让我看看呗。",
];

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "http://127.0.0.1:8904/v1", key: "relay", model: "deepseek-v4.1-flash" }));
  } catch (e) {}
});
const page = await ctx.newPage();
const pageErrors = [];
page.on("pageerror", (e) => pageErrors.push(String(e && e.message || e)));
const bodies = [];
page.on("request", (req) => {
  if (req.url().includes("127.0.0.1:8904") && req.method() === "POST") {
    try { bodies.push(req.postData() || ""); } catch (e) {}
  }
});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof plotlinePickBook === "function" && typeof RP_PLOTRUN !== "undefined", null, { timeout: 20000 });

const stagePick = await page.evaluate(async (run) => {
  plotlinePickBook();
  await new Promise((r) => setTimeout(r, 300));
  plotlinePickStage(run);
  await new Promise((r) => setTimeout(r, 800));
  const stages = RP_PLOTRUN.listStages(run);
  return stages && stages.length ? { id: stages[0].id, title: stages[0].title, total: stages[0].total, n: stages.length } : null;
}, RUN);
console.log("stagePick:", JSON.stringify(stagePick));
if (!stagePick) { console.log("FAIL: 无幕列表"); await browser.close(); process.exit(1); }

await page.evaluate(({ run, stageId }) => { plotlineStart(run, stageId, ""); }, { run: RUN, stageId: stagePick.id });
await page.waitForSelector("#chatlog", { timeout: 20000 });

async function logText() {
  return page.evaluate(() => {
    const el = document.getElementById("chatlog");
    return el ? el.innerText : "";
  });
}
async function waitStable(prevLen, timeoutMs) {
  const t0 = Date.now();
  let last = "", stable = 0;
  while (Date.now() - t0 < timeoutMs) {
    const t = await logText();
    if (t === last && t.length > prevLen) { if (++stable >= 4) return t; }
    else stable = 0;
    last = t;
    await page.waitForTimeout(1000);
  }
  return last;
}

let transcript = `# 明日重置 走剧本实跑 第1幕《${stagePick.title}》（共 ${stagePick.n} 幕, 本幕 ${stagePick.total} 节点）\n`;
let cur = await waitStable(0, 120000);
transcript += `\n--- 开场 ---\n${cur}\n`;
console.log("开场已出, 长度", cur.length);

for (let i = 0; i < TURNS.length; i++) {
  const prevLen = (await logText()).length;
  await page.evaluate((t) => window.sendChatText(t), TURNS[i]);
  const after = await waitStable(prevLen, 240000);
  const delta = after.slice(prevLen);
  transcript += `\n--- 第${i + 1}轮 ---\n[江逾白] ${TURNS[i]}\n[回复增量]\n${delta}\n`;
  console.log(`第${i + 1}轮完成, 增量 ${delta.length} 字`);
  await page.screenshot({ path: `${OUT}/turn${i + 1}.png` });
}
await page.screenshot({ path: `${OUT}/final.png`, fullPage: false });
fs.writeFileSync(`${OUT}/transcript.md`, transcript);
fs.writeFileSync(`${OUT}/bodies.json`, JSON.stringify(bodies, null, 1));
console.log("pageErrors:", pageErrors.length, pageErrors.slice(0, 2).join(" | "));
console.log("请求数:", bodies.length);
console.log("DONE ->", OUT);
await browser.close();
