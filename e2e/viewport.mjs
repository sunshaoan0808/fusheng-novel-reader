/* P1-5 多视口 × 字体放大矩阵：320/360/412px × nd_fontscale 1/1.3/1.6，
 * 书架/聊天/创作/我的四页断言无横向溢出（document 级 + 聊天底栏贴边检查）。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
let pass = 0, fail = 0;
const t = (name, cond, extra) => { cond ? pass++ : fail++; console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`); };
const WIDTHS = [{ w: 320, h: 720 }, { w: 360, h: 800 }, { w: 412, h: 915 }];
const FONTS = ["1", "1.3", "1.6"];
const browser = await chromium.launch();

for (const fs of FONTS) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  page.on("dialog", d => d.accept().catch(() => {}));
  await page.addInitScript((f) => {
    try {
      localStorage.setItem("nd_onboarded", "1");
      localStorage.setItem("nd_fontscale", f);
      localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
      localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false, worldsim: false, director: false }));
    } catch (e) {}
  }, fs);
  await page.goto(BASE);
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof setNav === "function", null, { timeout: 15000 });
  await page.evaluate(() => {
    startChat("honglou_full", "林黛玉");
    const h = [];
    for (let i = 0; i < 12; i++) h.push({ role: i % 2 ? "user" : "assistant", content: "矩阵种子消息 " + i + "，" + "较长的句子用来撑开气泡宽度看看会不会溢出屏幕。".repeat(2), ts: Date.now() - i * 1000 });
    saveHist("nd_chat_honglou_full_林黛玉", h);
    __chatRenderSig = null; renderChat();
  });
  await page.waitForSelector("#chatlog .msg", { timeout: 15000 });

  for (const vp of WIDTHS) {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    for (const nav of ["product", "chat", "create", "me"]) {
      await page.evaluate((n) => { if (n === "chat") { showChat(); } else setNav(n); }, nav);
      await page.waitForTimeout(350);
      const m = await page.evaluate((w) => {
        const de = document.documentElement;
        const bar = document.querySelector(".chatbar");
        return {
          docSW: de.scrollWidth, bodySW: document.body.scrollWidth, inner: window.innerWidth,
          barRight: bar ? Math.round(bar.getBoundingClientRect().right) : -1,
        };
      }, vp.w);
      t(`fs=${fs} w=${vp.w} ${nav} 无横向溢出`, m.docSW <= vp.w + 1 && m.bodySW <= vp.w + 1, m);
      if (nav === "chat") t(`fs=${fs} w=${vp.w} 聊天底栏不超界`, m.barRight <= vp.w + 1, m);
    }
  }
  t(`fs=${fs} 全程无未捕获异常`, errors.length === 0, errors.slice(0, 3));
  await ctx.close();
}
await browser.close();
console.log(`viewport: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
