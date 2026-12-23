// UI 直观批 e2e：副标题人话 / 关系章回 chip / 开场卡片+取消降级 / 书架空态瘦身
import { chromium } from "playwright";
const BASE = "http://127.0.0.1:8901";
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra || "")); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
await page.goto(BASE + "/index.html", { waitUntil: "load" });
await page.waitForFunction(() => typeof showRuns === "function" && document.getElementById("view"), null, { timeout: 20000 });

// 1) 书架空态瘦身：无聊过记录时空态高度小、无大图
await page.evaluate(() => showRuns());
await page.waitForTimeout(400);
const empty = await page.evaluate(() => {
  const el = document.querySelector(".shelf-empty");
  if (!el) return null;
  return { h: el.getBoundingClientRect().height, img: !!el.querySelector("img"), slim: el.classList.contains("shelf-empty-slim"), text: el.textContent };
});
t("书架有空态", !!empty);
t("空态带 slim 类", empty && empty.slim, JSON.stringify(empty));
t("空态无大图", empty && !empty.img);
t("空态高度 < 70px（原约 200px）", empty && empty.h < 70, empty && ("h=" + empty.h));
t("空态文案一行含「还没有聊过的人」", empty && empty.text.includes("还没有聊过的人"));

// 2) 书页副标题人话
await page.evaluate(() => openRun("honglou_full"));
await page.waitForTimeout(800);
const sub = await page.evaluate(() => document.getElementById("sub").textContent);
t("副标题不含 run_id", !sub.includes("honglou_full"), sub);
t("副标题不含「块」", !sub.includes("块"), sub);
t("副标题含「位角色」", sub.includes("位角色"), sub);
t("副标题含「有原著可读」", sub.includes("有原著可读"), sub);
console.log("副标题:", sub);

// 3) 关系页签 chip 人话
await page.evaluate(() => setTab("relations"));
await page.waitForTimeout(600);
const rel = await page.evaluate(() => {
  const badges = Array.from(document.querySelectorAll(".rel-badges .badge")).map(b => b.textContent);
  return { badges, html: document.getElementById("view").innerHTML };
});
t("关系卡有同现 badge", rel.badges.some(b => /同现 \d+ 次/.test(b)), JSON.stringify(rel.badges.slice(0, 4)));
t("关系卡有「跨第 … 回」badge", rel.badges.some(b => /跨第 \d+–\d+ 回/.test(b)), JSON.stringify(rel.badges.slice(0, 4)));
t("关系卡无 ch 内部编号", !rel.badges.some(b => /ch\d/.test(b)), JSON.stringify(rel.badges.slice(0, 4)));

// 4) 开场选择：卡片化 + 取消降级 + .opitem 仍可点进聊
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
await page.waitForFunction(() => !!document.querySelector("#opensheet.on .opitem"), null, { timeout: 20000 });
const sheet = await page.evaluate(() => {
  const sh = document.getElementById("opensheet");
  const op = sh.querySelector(".opitem");
  const cancel = sh.querySelector(".mscancel");
  const rand = sh.querySelector(".oprand");
  const cs = getComputedStyle(op);
  return {
    nOps: sh.querySelectorAll(".opitem").length,
    opIsCard: op.classList.contains("opcard") && cs.borderTopWidth === "1px",
    oppClamp: getComputedStyle(op.querySelector(".opp")).webkitLineClamp,
    cancelW: cancel.getBoundingClientRect().width,
    sheetW: sh.getBoundingClientRect().width,
    cancelLite: cancel.classList.contains("mscancel-lite"),
    randIsCard: !!rand && rand.classList.contains("opcard"),
    cancelAfterOps: (cancel.compareDocumentPosition(op) & Node.DOCUMENT_POSITION_PRECEDING) !== 0,
  };
});
t("开场 .opitem 存在", sheet.nOps >= 1, JSON.stringify(sheet));
t("开场是卡片（opcard + 边框）", sheet.opIsCard, JSON.stringify(sheet));
t("开场预览两行截断", sheet.oppClamp === "2", JSON.stringify(sheet));
t("随机开场同款卡片", sheet.randIsCard);
t("取消带 lite 降级类", sheet.cancelLite);
t("取消宽度远小于面板（非整行大按钮）", sheet.cancelW < sheet.sheetW * 0.5, `cancel=${sheet.cancelW} sheet=${sheet.sheetW}`);
t("取消排在开场之后（底部）", sheet.cancelAfterOps);
await page.locator("#opensheet.on .opitem").first().tap();
await page.waitForSelector("#chatlog", { timeout: 15000 });
t("点 .opitem 仍能进聊", await page.evaluate(() => !!document.getElementById("chatlog")));

console.log(`uiclarity e2e: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
