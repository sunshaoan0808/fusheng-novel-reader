/* P0-3 随机遍历（猴子）：固定种子随机点按/滚动/切页，抓 pageerror 与白屏。
 * 平替 Play 预发布报告的 robo 爬测。破坏性按钮（删除/清空/重置类）按文案与
 * onclick 双过滤排除；LLM 请求一律拦截为即时空回复，避免真网络与长等待。
 * 失败时打印种子与最近动作序列，可按 E2E_MONKEY_SEED 复现。 */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const SEED = parseInt(process.env.E2E_MONKEY_SEED || "20261128", 10);
const STEPS = parseInt(process.env.E2E_MONKEY_STEPS || "120", 10);
let s = SEED;
const rnd = () => (s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
const pick = (arr) => arr[Math.floor(rnd() * arr.length)];

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
const errors = [];
let curStep = -1;
page.on("pageerror", e => errors.push({ step: curStep, msg: e.message }));
page.on("dialog", d => d.accept().catch(() => {}));
await page.route("**/chat/completions", (route) => route.fulfill({
  status: 200, contentType: "text/event-stream",
  body: `data: ${JSON.stringify({ choices: [{ delta: { content: "{}" } }] })}\n\ndata: [DONE]\n\n`,
}));
await page.addInitScript(() => {
  try {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
    localStorage.setItem("nd_rp_cfg_v1", JSON.stringify({ typewriter: false }));
  } catch (e) {}
});
await page.goto(BASE);
await page.waitForFunction(() => typeof NAV !== "undefined" && typeof startChat === "function", null, { timeout: 15000 });
/* 备一点数据：一段聊天 + 世界书，让遍历有东西可点 */
await page.evaluate(() => {
  startChat("honglou_full", "林黛玉");
  const k = "nd_chat_honglou_full_林黛玉";
  const h = [];
  for (let i = 0; i < 12; i++) h.push({ role: i % 2 ? "user" : "assistant", content: "遍历种子消息 " + i + "，" + "些许长文字。".repeat(6), ts: Date.now() - i * 1000 });
  saveHist(k, h);
  __chatRenderSig = null; renderChat();
});
await page.waitForSelector("#chatlog .msg", { timeout: 15000 });

const BAD_TEXT = /删除|清空|重置|移除|解散|注销|卸载|购买|支付|订阅|恢复出厂|退出登录/;
const BAD_FN = /del|clear|reset|wipe|remove|purge/i;
const history = [];
let whitescreens = 0;
for (let step = 0; step < STEPS; step++) {
  curStep = step;
  await page.evaluate((r2) => { window.__mkR2 = r2; }, rnd());
  const action = await page.evaluate(({ rndv, BAD_TEXT_SRC, BAD_FN_SRC }) => {
    const badT = new RegExp(BAD_TEXT_SRC), badF = new RegExp(BAD_FN_SRC);
    const roll = rndv;
    if (roll < 0.55) {
      const els = [...document.querySelectorAll("#view button, #view a, .chatbar button, .chathead button, .sheet button, .msgsheet button")]
        .filter(el => {
          const r = el.getBoundingClientRect();
          if (r.width < 4 || r.height < 4) return false;
          const st = getComputedStyle(el);
          if (st.display === "none" || st.visibility === "hidden") return false;
          const txt = (el.textContent || "").trim();
          if (badT.test(txt)) return false;
          if (badF.test(el.getAttribute("onclick") || "")) return false;
          return true;
        });
      if (!els.length) return { kind: "tap-none" };
      const target = els[Math.floor(window.__mkR2 * els.length) % els.length];
      const label = (target.textContent || target.className || "?").trim().slice(0, 24);
      target.scrollIntoView({ block: "center" });
      target.click();
      return { kind: "tap", label };
    }
    if (roll < 0.8) {
      const sc = document.querySelector("#chatlog") || document.scrollingElement;
      const dy = (rndv - 0.5) * 1600;
      if (sc) sc.scrollTop += dy;
      return { kind: "scroll", dy: Math.round(dy) };
    }
    const tabs = [...document.querySelectorAll(".tabbar button, .navbar button, [data-nav]")].filter(el => el.getBoundingClientRect().width > 4);
    if (tabs.length) { const tb = tabs[Math.floor(window.__mkR2 * tabs.length) % tabs.length]; const label = (tb.textContent || "?").trim().slice(0, 16); tb.click(); return { kind: "tab", label }; }
    return { kind: "noop" };
  }, { rndv: rnd(), BAD_TEXT_SRC: BAD_TEXT.source, BAD_FN_SRC: BAD_FN.source }).catch(e => ({ kind: "eval-error", label: e.message.slice(0, 80) }));
  history.push({ step, ...action });
  await page.waitForTimeout(150);
  const alive = await page.evaluate(() => {
    const v = document.querySelector("#view");
    return { nav: typeof NAV !== "undefined", viewLen: v ? v.textContent.trim().length : -1, sheet: !!document.querySelector(".sheet.on, .msgsheet.on, #opensheet.on") };
  }).catch(() => ({ nav: false, viewLen: -2, sheet: false }));
  if (!alive.nav || (alive.viewLen < 20 && !alive.sheet)) {
    await page.waitForTimeout(900); /* 懒加载/过渡态宽限：900ms 后仍空才算真白屏 */
    const again = await page.evaluate(() => {
      const v = document.querySelector("#view");
      return { nav: typeof NAV !== "undefined", viewLen: v ? v.textContent.trim().length : -1, sheet: !!document.querySelector(".sheet.on, .msgsheet.on, #opensheet.on"), head: v ? v.textContent.trim().slice(0, 40) : "" };
    }).catch(() => ({ nav: false, viewLen: -2, sheet: false, head: "" }));
    if (!again.nav || (again.viewLen < 20 && !again.sheet)) {
      whitescreens++;
      console.log(`  WHITE/DEAD at step ${step}: ${JSON.stringify(again)} after ${JSON.stringify(history.slice(-5))}`);
      if (whitescreens >= 3) break;
    }
  }
}
console.log(`monkey: seed=${SEED} steps=${history.length} pageerrors=${errors.length} whitescreens=${whitescreens}`);
if (errors.length) {
  console.log("  errors:", JSON.stringify(errors.slice(0, 6)));
  for (const e of errors.slice(0, 3)) console.log(`  around step ${e.step}:`, JSON.stringify(history.slice(Math.max(0, e.step - 3), e.step + 1)));
}
const ok = errors.length === 0 && whitescreens === 0;
console.log(ok ? "monkey: PASS" : "monkey: FAIL");
await browser.close();
process.exit(ok ? 0 : 1);
