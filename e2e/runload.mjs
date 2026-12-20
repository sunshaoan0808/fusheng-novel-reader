// 点书闪烁 e2e：书架点懒加载的书时不许掀掉书架页（整页「正在加载…数据…」占位），
// 只挂 #runload_pill 浮层；加载失败才走整页错误页+重试。
// 需先起 www 服务(8901)。跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/runload.mjs
import { chromium } from "playwright";
const BASE = "http://127.0.0.1:8901";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const browser = await chromium.launch();

const BOOKS = [
  { id: "honglou_full", novel: "红楼梦", lazy: false },
  { id: "shuihu_full", novel: "水浒传", lazy: true },
  { id: "qinganlu", novel: "清安录", lazy: true },
  { id: "jiumeng", novel: "旧梦怪诞", lazy: true },
];

/* 装观察器：抓 #view 是否出现过整页加载占位、浮层是否出现过及其文案 */
const OBSERVER = () => {
  window.__sawPlaceholder = false;
  window.__pillSeen = false;
  window.__pillTexts = [];
  const view = document.getElementById("view");
  const check = () => {
    if (view && view.children.length === 1) {
      const c = view.children[0];
      if (c.classList && c.classList.contains("empty") && c.textContent.includes("正在加载")) window.__sawPlaceholder = true;
    }
    const pill = document.getElementById("runload_pill");
    if (pill) { window.__pillSeen = true; const tx = pill.textContent; if (!window.__pillTexts.includes(tx)) window.__pillTexts.push(tx); }
  };
  new MutationObserver(check).observe(document.body, { childList: true, subtree: true, characterData: true });
  window.__obsCheck = check;
};

async function openBookPage(book, routeSetup) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await ctx.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
  if (routeSetup) await routeSetup(page);
  await page.goto(BASE + "/index.html", { waitUntil: "load" });
  await page.waitForFunction(() => typeof showRuns === "function" && document.getElementById("view"), null, { timeout: 20000 });
  await page.evaluate(() => showRuns());
  await page.waitForTimeout(400);
  await page.evaluate(OBSERVER);
  return { ctx, page };
}

for (const book of BOOKS) {
  const { ctx, page } = await openBookPage(book, async (p) => {
    /* 人为放慢 run 数据文件，让懒加载窗口足够被观察到 */
    await p.route("**/data/run_*.js", async (route) => {
      await new Promise((r) => setTimeout(r, 700));
      await route.continue();
    });
  });
  t(book.novel + "：书架已渲染", await page.evaluate(() => document.getElementById("view").innerHTML.includes("bookwall")));
  await page.evaluate((id) => {
    window.__sawPlaceholder = false; window.__pillSeen = false; window.__pillTexts = [];
    document.querySelector('.bw-card[onclick*="' + id + '"]').click();
  }, book.id);
  /* 最终进书页：RUN 切到该书且浮层已撤 */
  await page.waitForFunction((id) => typeof RUN !== "undefined" && RUN && RUN.run_id === id && !document.getElementById("runload_pill"), book.id, { timeout: 20000 });
  const res = await page.evaluate(() => ({ ph: window.__sawPlaceholder, pill: window.__pillSeen, texts: window.__pillTexts, viewStart: document.getElementById("view").innerHTML.slice(0, 60) }));
  t(book.novel + "：全程无整页加载占位", res.ph === false);
  if (book.lazy) {
    t(book.novel + "：加载浮层出现过", res.pill === true);
    t(book.novel + "：浮层文案对书", res.texts.some((x) => x.includes("《" + book.novel + "》")));
  }
  t(book.novel + "：进的是书页（角色墙）", await page.evaluate(() => document.getElementById("view").innerHTML.length > 200));
  await ctx.close();
}

/* 加载失败：拦截清安录 run 文件 → 整页错误页 + 重试按钮，浮层撤除 */
{
  const { ctx, page } = await openBookPage(null, async (p) => {
    await p.route("**/data/run_qinganlu.js", (route) => route.abort());
  });
  await page.evaluate(() => {
    window.__sawPlaceholder = false; window.__pillSeen = false; window.__pillTexts = [];
    document.querySelector('.bw-card[onclick*="qinganlu"]').click();
  });
  await page.waitForFunction(() => document.getElementById("view").textContent.includes("数据加载失败"), null, { timeout: 20000 });
  const res = await page.evaluate(() => ({
    retry: [...document.querySelectorAll("#view button")].some((b) => b.textContent.trim() === "重试"),
    pill: !!document.getElementById("runload_pill"),
    pillWasSeen: window.__pillSeen,
  }));
  t("失败：浮层曾出现（先挂浮层）", res.pillWasSeen === true);
  t("失败：整页错误页出现", await page.evaluate(() => document.getElementById("view").textContent.includes("数据加载失败")));
  t("失败：有重试按钮", res.retry === true);
  t("失败：浮层已撤除", res.pill === false);
  await ctx.close();
}

await browser.close();
console.log("runload e2e: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
