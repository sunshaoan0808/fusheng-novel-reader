/* 世界书编辑器条目注入实证（手动脚本，不进 runall）:
 * 复刻真 bug 场景——条目只以世界书编辑器 loreSave 的落盘形状 (name/key)
 * 存在于 nd_lore_<runId>，无 title/keys 双拼写兜底。假 LLM 抓主聊天请求体，
 * 验证: ①无关键词轮次不注入 ②命中关键词轮次真注入 ③未提及的条目不注入。
 * 修前预期: 断言②红 (条目永不进 prompt); 修后预期: 全绿。
 * 用法: bash e2e/run-lore-inject.sh  (自起静态服务) */
import { chromium } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SSE = "data: " + JSON.stringify({ choices: [{ delta: { content: "林冲点了点头。" }, finish_reason: null }] }) + "\n\n"
  + "data: " + JSON.stringify({ choices: [{ delta: {}, finish_reason: "stop" }] }) + "\n\n"
  + "data: [DONE]\n\n";
let pass = 0, fail = 0;
const ok = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name); };

/* 编辑器 loreSave 的真实落盘形状 (app_lore.js): name/key, 无 title/keys */
const EDITOR_LORE = [
  { id: "u1700000000001", name: "柴房暗号", key: ["柴房"], content: "柴房门后刻着一道刀痕，是自己人留的记号。",
    comment: "", enabled: true, constant: false, probability: 100, minMessages: 0,
    case_sensitive: false, matchWholeWords: true, keysecondary: [], selectiveLogic: 0,
    inclusionGroup: [], groupWeight: 100, knowers: [], prioritizeInclusion: false,
    placement: "default", placementPosition: "after", depth: null, priority: 1 },
  { id: "u1700000000002", name: "雪山旧事", key: ["雪山"], content: "雪山上有座破庙，庙里供着断剑。",
    comment: "", enabled: true, constant: false, probability: 100, minMessages: 0,
    case_sensitive: false, matchWholeWords: true, keysecondary: [], selectiveLogic: 0,
    inclusionGroup: [], groupWeight: 100, knowers: [], prioritizeInclusion: false,
    placement: "default", placementPosition: "after", depth: null, priority: 2 },
];
const MARK_HIT = "柴房门后刻着一道刀痕";
const MARK_MISS = "雪山上有座破庙";

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript((lore) => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false }));
    localStorage.setItem("nd_lore_shuihu_full", JSON.stringify(lore));
  } catch (e) {}
}, EDITOR_LORE);
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
const bodies = [];
await page.route("https://llm.test/**", async (route) => {
  const req = route.request();
  let body = {};
  try { body = JSON.parse(req.postData() || "{}"); } catch (e) {}
  if (req.method() === "POST") bodies.push(body);
  if (body.stream) { await route.fulfill({ status: 200, contentType: "text/event-stream", body: SSE }); return; }
  await route.fulfill({ status: 200, contentType: "application/json",
    body: JSON.stringify({ choices: [{ message: { role: "assistant", content: "好。" }, finish_reason: "stop" }] }) });
});

await page.goto(BASE, { waitUntil: "load" });
await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 20000 });
await page.evaluate(() => chatWith("shuihu_full", "林冲"));
try {
  const op = page.locator("#opensheet.on .opitem").first();
  await op.waitFor({ state: "visible", timeout: 7000 });
  await op.tap();
} catch (e) { /* 无开场选择时已直接进场 */ }
await page.waitForSelector("#chatlog", { timeout: 20000 });
ok("进入林冲单聊", true);
const seeded = await page.evaluate(() => getLore("shuihu_full", "林冲").length);
ok("编辑器形状种子落盘 2 条", seeded === 2);

async function sendAndGrab(text) {
  const mark = bodies.length;
  const aBefore = await page.evaluate(() => { try { return getHistSafe(chatHistKey()).filter(m => m.role === "assistant").length; } catch (e) { return 0; } });
  await page.evaluate((tx) => { const inp = document.querySelector("#chat_in"); inp.value = tx; sendChat(); }, text);
  const t0 = Date.now();
  while (Date.now() - t0 < 60000) {
    await page.waitForTimeout(1000);
    const done = await page.evaluate((ab) => {
      let h = []; try { h = getHistSafe(chatHistKey()); } catch (e) {}
      return h.filter(m => m.role === "assistant").length > ab && !document.querySelector("#typing");
    }, aBefore);
    if (done) break;
  }
  for (let j = bodies.length - 1; j >= mark; j--) {
    const s = JSON.stringify(bodies[j]);
    if (s.includes("你是林冲") && s.includes(text.slice(0, 10))) return s;
  }
  return "";
}

/* 第一轮: 不带任何触发词 -> 两条都不许进 */
const b1 = await sendAndGrab("今日天气晴好，正适合去校场练枪。");
ok("无关键词轮次抓到主请求", !!b1);
ok("无关键词轮次: 柴房条目不注入", !!b1 && !b1.includes(MARK_HIT));
ok("无关键词轮次: 雪山条目不注入", !!b1 && !b1.includes(MARK_MISS));

/* 第二轮: 命中「柴房」 -> 柴房条目必须进, 雪山条目仍不进 */
const b2 = await sendAndGrab("咱们去柴房那边看看，柴房里可还藏着什么东西？");
ok("关键词轮次抓到主请求", !!b2);
ok("命中关键词: 编辑器条目真进聊天提示词", !!b2 && b2.includes(MARK_HIT));
ok("未提及条目不注入", !!b2 && !b2.includes(MARK_MISS));

console.log("lore-editor-inject: " + pass + " pass, " + fail + " fail");
await browser.close();
process.exit(fail ? 1 : 0);
