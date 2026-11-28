/* P1-6 视觉回归：关键页 × 主题截图与基线做像素 diff。
 * 基线在 e2e/visual-baseline/；缺失即生成（首跑）。E2E_VISUAL_UPDATE=1 强制重写基线。
 * 失败时 diff 图落 e2e/visual-diff/ 供人工复核。易变元素（日期分隔、模拟条的
 * 实时时辰）在截图前隐藏，避免时钟噪声。末尾有灵敏度自检：故意改背景色必须被抓。 */
import { chromium, devices } from "playwright";
import { PNG } from "pngjs";
import pixelmatch from "pixelmatch";
import fs from "node:fs";
import path from "node:path";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const BDIR = path.join(import.meta.dirname, "visual-baseline");
const DDIR = path.join(import.meta.dirname, "visual-diff");
const UPDATE = process.env.E2E_VISUAL_UPDATE === "1";
const THRESH = 0.003; /* 允许 0.3% 像素差（抗锯齿噪声） */
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };
fs.mkdirSync(BDIR, { recursive: true });

const browser = await chromium.launch();
async function shot(theme, nav) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript((th) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_theme_v1", th);
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
    } catch (e) {}
  }, theme);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof setNav === "function", null, { timeout: 15000 });
  if (nav === "chat") {
    await page.evaluate(() => {
      startChat("honglou_full", "林黛玉");
      const h = [];
      for (let i = 0; i < 10; i++) h.push({ role: i % 2 ? "user" : "assistant", content: "视觉基线消息 " + i + "，" + "潇湘馆里竹影横窗，黛玉掩了泪痕起身让坐。".repeat(2), ts: 1730000000000 + i * 60000 });
      saveHist("nd_chat_honglou_full_林黛玉", h);
      __chatRenderSig = null; renderChat();
    });
    await page.waitForSelector("#chatlog .msg", { timeout: 15000 });
  } else {
    await page.evaluate((n) => setNav(n), nav);
  }
  await page.evaluate(() => {
    for (const sel of [".daysep", "#simbar"]) document.querySelectorAll(sel).forEach(el => el.style.visibility = "hidden");
    return document.fonts ? document.fonts.ready : null;
  });
  await page.waitForTimeout(700);
  const buf = await page.screenshot({ type: "png" });
  await ctx.close();
  return buf;
}
function diffRatio(aBuf, bBuf, diffOut) {
  const a = PNG.sync.read(aBuf), b = PNG.sync.read(bBuf);
  if (a.width !== b.width || a.height !== b.height) return 1;
  const diff = new PNG({ width: a.width, height: a.height });
  const n = pixelmatch(a.data, b.data, diff.data, a.width, a.height, { threshold: 0.12 });
  if (diffOut) { fs.mkdirSync(DDIR, { recursive: true }); fs.writeFileSync(diffOut, PNG.sync.write(diff)); }
  return n / (a.width * a.height);
}

for (const theme of ["moye", "xuanzhi"]) {
  for (const nav of ["product", "chat", "me"]) {
    const name = `${theme}-${nav}.png`;
    const bp = path.join(BDIR, name);
    const buf = await shot(theme, nav);
    if (UPDATE || !fs.existsSync(bp)) {
      fs.writeFileSync(bp, buf);
      console.log(`  baseline ${UPDATE ? "updated" : "created"}: ${name}`);
      pass++;
      continue;
    }
    const r = diffRatio(fs.readFileSync(bp), buf, path.join(DDIR, name));
    t(`${name} 与基线差 ${(r * 100).toFixed(2)}% ≤ 0.3%`, r <= THRESH, { ratio: r });
    if (r <= THRESH) fs.rmSync(path.join(DDIR, name), { force: true });
  }
}
/* 灵敏度自检：把聊天页背景改成洋红，diff 必须超阈值 */
{
  const bp = path.join(BDIR, "moye-chat.png");
  if (fs.existsSync(bp)) {
    const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
    const page = await ctx.newPage();
    page.on("dialog", d => d.accept().catch(() => {}));
    await page.addInitScript(() => { try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
    } catch (e) {} });
    await page.goto(BASE);
    await page.waitForFunction(() => typeof startChat === "function", null, { timeout: 15000 });
    await page.evaluate(() => {
      startChat("honglou_full", "林黛玉");
      saveHist("nd_chat_honglou_full_林黛玉", [{ role: "assistant", content: "视觉基线消息 0", ts: 1730000000000 }]);
      __chatRenderSig = null; renderChat();
      document.body.style.background = "#ff00ff";
      document.querySelector("#view").style.background = "#ff00ff";
    });
    await page.waitForTimeout(500);
    const buf = await page.screenshot({ type: "png" });
    const r = diffRatio(fs.readFileSync(bp), buf, null);
    t("灵敏度自检：故意改背景能被抓", r > THRESH, { ratio: r });
    await ctx.close();
  }
}
await browser.close();
console.log(`visual: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
