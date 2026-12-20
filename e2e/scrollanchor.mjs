/* 聊天滚动锚点回归：重渲染与历史分批回填必须保留用户正在看的消息位置。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log((cond ? "  ok: " : "  FAIL: ") + name + (cond || extra === undefined ? "" : " " + JSON.stringify(extra).slice(0, 500)));
};
const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", e => errors.push(e.message));
await page.addInitScript(() => {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "k", model: "m" }));
});
await page.goto(BASE);
await page.waitForFunction(() => typeof chatWith === "function", null, { timeout: 15000 });
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
try {
  const op = page.locator("#opensheet.on .opitem").first();
  await op.waitFor({ state: "visible", timeout: 5000 });
  await op.tap();
} catch (_) {}
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });

await page.evaluate(() => {
  const h = [];
  for (let i = 0; i < 72; i++) h.push({
    mid: "anchor-" + i,
    role: i % 2 ? "assistant" : "user",
    content: (i % 2 ? "她看了我一眼，把茶盏往旁边推了推。" : "我继续等着她回答。") + " 第" + i + "条。",
    ts: 1700000000000 + i * 60000
  });
  saveHist("nd_chat_honglou_full_林黛玉", h);
  __chatRenderSig = null;
  renderChat();
  try { twStop(); } catch (_) {}
});
await page.waitForFunction(() => document.querySelectorAll("#chatlog .msg[data-mid]").length === 72, null, { timeout: 12000 });

const before = await page.evaluate(() => {
  const log = document.getElementById("chatlog");
  const target = document.querySelector('#chatlog [data-mid="anchor-30"]');
  target.scrollIntoView({ block: "center" });
  const lr = log.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  return { mid: target.dataset.mid, offset: tr.top - lr.top, top: log.scrollTop };
});
await page.evaluate(() => {
  const k = "nd_chat_honglou_full_林黛玉";
  const h = getHist(k);
  h[h.length - 1].content += "（触发重渲染）";
  saveHist(k, h);
  __chatRenderSig = null;
  renderChat();
});
await page.waitForFunction(() => {
  const target = document.querySelector('#chatlog [data-mid="anchor-30"]');
  return target && document.querySelectorAll("#chatlog .msg[data-mid]").length === 72;
}, null, { timeout: 12000 });
await page.waitForTimeout(500);
const after = await page.evaluate(() => {
  const log = document.getElementById("chatlog");
  const target = document.querySelector('#chatlog [data-mid="anchor-30"]');
  const lr = log.getBoundingClientRect();
  const tr = target.getBoundingClientRect();
  return { mid: target.dataset.mid, offset: tr.top - lr.top, top: log.scrollTop, count: document.querySelectorAll("#chatlog .msg[data-mid]").length };
});
t("重渲染后仍保留原消息锚点", before.mid === after.mid, { before, after });
t("重渲染后锚点视口位置不跳", Math.abs(before.offset - after.offset) <= 2, { before, after, delta: after.offset - before.offset });
t("测试过程无页面异常", errors.length === 0, errors);
console.log(`test_scrollanchor_e2e: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
