/* 浮生 · 选幕折叠 + 穿越徽章回归（2026-12-03 新建）
 * 背景：选幕页每幕卡把整段梗概（数百字）全量摊开 = 文字墙 + 全剧透，
 * 且进度文案是「0/36 节点（0%）」黑话；穿越模式卡右上角单字金徽章
 * （迹/魂/身/异/众）看不懂。本 spec 在真浏览器里断言：
 *  - 选幕卡梗概默认两行截断（scrollHeight > clientHeight），进度为人话
 *    （「共 N 段 · 未开始」/「已走 a/b 段」），且不含「节点（」
 *  - 「详情」按钮展开全文、文案变「收起」，且点它不进幕（stopPropagation）
 *  - 「收起」恢复截断；整卡点击仍可进幕（生成 nd_plotrun_ 状态）
 *  - 穿越主页模式卡无 .tm-seal，五种模式标题齐全
 * 用法：bash e2e/run-stagefold.sh [www目录] */
import { chromium, devices } from "playwright";

const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const RUN = process.env.E2E_RUN || "shuihu_full";

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  if (cond) { pass++; console.log("  ok:", name); }
  else { fail++; console.log("  FAIL:", name, extra !== undefined ? JSON.stringify(extra) : ""); }
};

const browser = await chromium.launch();
const ctx = await browser.newContext({ ...devices["Pixel 7"], viewport: { width: 360, height: 800 } });
const page = await ctx.newPage();
page.on("dialog", d => d.accept().catch(() => {}));
const pageErrors = [];
page.on("pageerror", e => pageErrors.push(e.message));

await page.addInitScript(() => {
  try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {}
});
await page.goto(BASE);
await page.waitForFunction(() => typeof showTraverse === "function" && typeof plotlinePickStage === "function",
  null, { timeout: 15000 });

/* ---------- 穿越主页：徽章已去、标题齐全 ---------- */
await page.evaluate(() => showTraverse());
await page.waitForSelector(".travmodes .travmode", { timeout: 15000 });
const trav = await page.evaluate(() => {
  const box = document.querySelector(".travmodes");
  return {
    seals: box.querySelectorAll(".tm-seal").length,
    noseal: box.classList.contains("travmodes-noseal"),
    names: Array.from(box.querySelectorAll(".tm-name")).map(e => e.textContent.trim()),
  };
});
t("穿越：模式卡无单字徽章 .tm-seal", trav.seals === 0, trav);
t("穿越：容器带 travmodes-noseal（收回印章预留位）", trav.noseal === true);
t("穿越：五种模式标题齐全",
  ["走原著线", "魂穿", "肉身穿越", "异世界穿越", "组团穿越"].every(n => trav.names.includes(n)), trav.names);

/* ---------- 选幕页：折叠 + 人话进度 + 展开/进幕 ---------- */
await page.evaluate(run => plotlinePickStage(run), RUN);
await page.waitForSelector(".pls-syn", { timeout: 20000 });

const cards = await page.evaluate(() => Array.from(document.querySelectorAll(".card.card--tap")).map(c => {
  const syn = c.querySelector(".pls-syn");
  const btn = c.querySelector(".pls-more");
  return {
    meta: (c.querySelector(".meta") || {}).textContent || "",
    hasSyn: !!syn,
    folded: syn ? syn.scrollHeight > syn.clientHeight + 10 : false,
    synH: syn ? syn.clientHeight : 0,
    synFullH: syn ? syn.scrollHeight : 0,
    btnVisible: btn ? getComputedStyle(btn).display !== "none" : false,
    btnText: btn ? btn.textContent.trim() : "",
  };
}));
const longIdx = cards.findIndex(c => c.hasSyn && c.folded && c.btnVisible);
t("选幕：存在长梗概卡（默认折叠且有可见的详情按钮）", longIdx >= 0, cards.slice(0, 3));
t("选幕：折叠态梗概被截断（scrollHeight > clientHeight）",
  longIdx >= 0 && cards[longIdx].synFullH > cards[longIdx].synH + 10, cards[longIdx]);
t("选幕：进度为人话（共N段·未开始 / 已走a/b段）",
  cards.length > 0 && cards.every(c => /共 \d+ 段 · 未开始|已走 \d+\/\d+ 段/.test(c.meta)), cards.map(c => c.meta).slice(0, 3));
t("选幕：进度文案不再有「节点（」黑话",
  cards.length > 0 && cards.every(c => !c.meta.includes("节点")), cards.map(c => c.meta).slice(0, 3));
t("选幕：详情按钮初始文案为「详情」", longIdx >= 0 && cards[longIdx].btnText === "详情", cards[longIdx]);

if (longIdx >= 0) {
  const cardLoc = page.locator(".card.card--tap").nth(longIdx);
  await cardLoc.locator(".pls-more").click();
  const opened = await page.evaluate(i => {
    const c = document.querySelectorAll(".card.card--tap")[i];
    const syn = c.querySelector(".pls-syn");
    return {
      open: syn.classList.contains("pls-open"),
      full: syn.clientHeight >= syn.scrollHeight - 2,
      btn: c.querySelector(".pls-more").textContent.trim(),
      stillPicking: !!document.querySelector(".pls-syn") && document.body.textContent.includes("选一幕"),
      inChat: (() => { try { return typeof CHAT !== "undefined" && !!CHAT && CHAT.mode === "traverse"; } catch (e) { return false; } })(),
    };
  }, longIdx);
  t("选幕：点详情展开全文（pls-open 且高度放行）", opened.open && opened.full, opened);
  t("选幕：展开后按钮变「收起」", opened.btn === "收起", opened);
  t("选幕：点详情不进幕（仍在选幕页、未建穿越会话）", opened.stillPicking && !opened.inChat, opened);

  await cardLoc.locator(".pls-more").click();
  const closed = await page.evaluate(i => {
    const syn = document.querySelectorAll(".card.card--tap")[i].querySelector(".pls-syn");
    return { open: syn.classList.contains("pls-open"), folded: syn.scrollHeight > syn.clientHeight + 10 };
  }, longIdx);
  t("选幕：点收起恢复两行截断", !closed.open && closed.folded, closed);

  /* 整卡点击仍可进幕 */
  await cardLoc.locator(".name").click();
  let entered = false;
  try {
    await page.waitForFunction(() => {
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k && k.indexOf("nd_plotrun_") === 0) return true;
      }
      return false;
    }, null, { timeout: 10000 });
    entered = true;
  } catch (e) {}
  t("选幕：整卡点击仍可进幕（生成 nd_plotrun_ 状态）", entered);
}

t("全程无 pageerror", pageErrors.length === 0, pageErrors);

await browser.close();
console.log(`stagefold e2e: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
