/* 底栏四栏路由回归（2026-12-13 v134 真机实报）：
 *   现象：点「我的」却停在聊天选人页，其它底栏项也会被晚到的异步页覆盖。
 *   根因：聊天选人页/聊天页要按需拉 run 数据、字体与壁纸，await 回来后无条件
 *         重放旧页，把用户随后点的底栏页盖掉。
 *   本层用真实 Chromium + Pixel 7 触摸，逐项断言四个底栏到达正确页面；
 *   并把 run 数据延迟 1.2s，模拟真机慢加载，断言迟到渲染不再串页。
 * 用法：先 `python3 -m http.server 8901 --directory www`，再
 *   PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers E2E_BASE=http://127.0.0.1:8901/index.html \
 *   node e2e/bottom-nav.mjs
 */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN_DELAY_MS = 1200;
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`  ${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

/* 四栏各自的落点标记：title 与正文片段。home=0 固定旧书架，标题不随新首页名字变化。 */
const ROUTES = {
  product: { title: "浮生", text: "书架" },
  chat: { title: "选个角色开聊", text: "全部角色" },
  create: { title: "创作", text: "蒸馏" },
  me: { title: "我的", text: "我的浮生" },
};

async function newPage(browser, { delayRuns }) {
  const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    localStorage.setItem("nd_onboarded", "1");
    localStorage.setItem("nd_home_v11", "0");
    localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "https://llm.test/v1", key: "sk-test", model: "test-model" }));
  });
  if (delayRuns) {
    await page.route(/\/data\/run_[^/]+\.js$/, async (route) => {
      await new Promise((r) => setTimeout(r, RUN_DELAY_MS));
      await route.continue();
    });
  }
  await page.goto(BASE, { waitUntil: "load" });
  await page.waitForFunction(() => typeof NAV !== "undefined" && typeof setNav === "function", null, { timeout: 15000 });
  await page.waitForTimeout(250);
  return { ctx, page, errors };
}

function snapshot(page) {
  return page.evaluate(() => ({
    NAV,
    title: (document.getElementById("title") || {}).textContent || "",
    bodyClass: document.body.className,
    active: Array.from(document.querySelectorAll("#mainnav button.active")).map((b) => b.dataset.nav),
    text: ((document.getElementById("view") || {}).innerText || "").replace(/\s+/g, " "),
    pill: !!document.getElementById("runload_pill"),
  }));
}

function assertRoute(st, nav, label) {
  const want = ROUTES[nav];
  t(`${label}：到达「${nav}」`, st.NAV === nav && st.active.join() === nav, st);
  t(`${label}：标题「${want.title}」`, st.title === want.title, st);
  t(`${label}：内容含「${want.text}」`, st.text.includes(want.text), st);
}

const browser = await chromium.launch();
try {
  /* A. 静态逐项：页面稳定后逐个点，四个底栏都必须到达自己的页 */
  {
    const { ctx, page, errors } = await newPage(browser, { delayRuns: false });
    for (const nav of ["product", "chat", "create", "me"]) {
      await page.locator(`#mainnav button[data-nav="${nav}"]`).tap();
      await page.waitForTimeout(500);
      assertRoute(await snapshot(page), nav, `稳定-${nav}`);
    }
    t("稳定：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* B. 在飞加载中切页：先点聊天触发 run 数据加载，再立刻点另一栏；
   *    晚到的旧页必须作废，不能把目的地覆盖成聊天选人页。 */
  for (const nav of ["product", "chat", "create", "me"]) {
    const { ctx, page, errors } = await newPage(browser, { delayRuns: true });
    await page.locator('#mainnav button[data-nav="chat"]').tap();
    await page.locator(`#mainnav button[data-nav="${nav}"]`).tap();
    await page.waitForTimeout(RUN_DELAY_MS + 1400);
    const st = await snapshot(page);
    assertRoute(st, nav, `慢加载-${nav}`);
    t(`慢加载-${nav}：不高亮错栏`, st.active.join() === nav, st);
    t(`慢加载-${nav}：不残留加载浮层`, !st.pill, st);
    if (nav !== "chat") t(`慢加载-${nav}：清理 chatmode`, !/\bchatmode\b/.test(st.bodyClass), st);
    /* 再等一轮，确认没有第二个迟到回调把页面改回去 */
    await page.waitForTimeout(700);
    assertRoute(await snapshot(page), nav, `慢加载-${nav}-复验`);
    t(`慢加载-${nav}：无浏览器异常`, errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }

  /* C. 聊天页返回 -> 选人页开始全量加载 -> 立刻点「我的」 */
  {
    const { ctx, page, errors } = await newPage(browser, { delayRuns: true });
    await page.evaluate(() => startChat("honglou_full", "林黛玉"));
    await page.waitForSelector("#chatlog", { timeout: 15000 });
    await page.evaluate(() => exitChat());
    await page.locator('#mainnav button[data-nav="me"]').tap();
    await page.waitForTimeout(RUN_DELAY_MS + 1400);
    const st = await snapshot(page);
    assertRoute(st, "me", "返回后-我的");
    t("返回后-我的：无浏览器异常", errors.length === 0, errors.slice(0, 3));
    await ctx.close();
  }
} finally {
  await browser.close();
}
console.log(`bottom-nav: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
