// 书架一期 e2e：内置原著阅读（目录/翻章/进度）+ 上传只上架 + 蒸馏注入。
// 需先起 www 服务(8901)。跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/reader.mjs
import { chromium } from "playwright";
import fs from "node:fs";
const BASE = "http://127.0.0.1:8901";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); } catch (e) {} });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
await page.goto(BASE + "/index.html", { waitUntil: "load" });
await page.waitForFunction(() => typeof showRuns === "function" && document.getElementById("view"), null, { timeout: 20000 });

// 1) 书架有上传区
await page.evaluate(() => showRuns());
await page.waitForTimeout(400);
t("书架上传区在", await page.evaluate(() => document.getElementById("view").innerHTML.includes("我的书架 · 上传与原著")));

// 2) 内置原著：旧梦详情页有读原著入口，阅读器能翻章
await page.evaluate(() => openRun("jiumeng"));
await page.waitForTimeout(600);
t("详情页读原著按钮", await page.evaluate(() => !!document.querySelector(".runread button")));
await page.evaluate(() => document.querySelector(".runread button").click());
await page.waitForFunction(() => document.getElementById("rd_body"), null, { timeout: 15000 });
const ch1 = await page.evaluate(() => ({ title: document.querySelector(".rd-chtitle").textContent, len: document.getElementById("rd_body").innerText.length, sub: document.getElementById("sub") ? "" : "" }));
t("旧梦第一章有正文", ch1.len > 200);
await page.evaluate(() => rdGo(1));
await page.waitForTimeout(300);
const ch2 = await page.evaluate(() => document.querySelector(".rd-chtitle").textContent);
t("能翻到第二章", ch2 !== ch1.title && ch2.length > 0);
await page.evaluate(() => rdChapterList());
await page.waitForTimeout(300);
const nItems = await page.evaluate(() => document.querySelectorAll(".rd-chitem").length);
t("旧梦目录 17 章", nItems === 17);

// 3) 水浒第一回标题对
await page.evaluate(() => openReader("shuihu_full"));
await page.waitForFunction(() => document.getElementById("rd_body"), null, { timeout: 20000 });
const sh = await page.evaluate(() => document.querySelector(".rd-chtitle").textContent);
t("水浒有楔子或第一回", /楔子|第一回/.test(sh));

// 4) 上传只上架：造一本三章小书
const book = "第一章 起始\n" + "甲".repeat(600) + "\n第二章 发展\n" + "乙".repeat(600) + "\n第三章 结局\n" + "丙".repeat(600) + "\n";
fs.writeFileSync("/tmp/upbook.txt", book);
await page.evaluate(() => showRuns());
await page.waitForTimeout(300);
await page.setInputFiles("#up_file", "/tmp/upbook.txt");
await page.waitForTimeout(600);
t("上传后出现二选", await page.evaluate(() => document.getElementById("view").innerHTML.includes("只上架阅读")));
await page.evaluate(() => upShelfKeep());
await page.waitForTimeout(800);
const upTitle = await page.evaluate(() => {
  const reg = RP_ORIG.registry();
  return reg.length && reg[reg.length - 1].title;
});
t("注册表有《upbook》", upTitle === "upbook");
t("书架出现上传卡", await page.evaluate(() => document.getElementById("view").innerHTML.includes("上传作品 · 3 章")));
const upId = await page.evaluate(() => RP_ORIG.registry()[RP_ORIG.registry().length - 1].id);
await page.evaluate((id) => openReader(id), upId);
await page.waitForFunction(() => document.getElementById("rd_body"), null, { timeout: 10000 });
t("上传书能读", await page.evaluate(() => document.getElementById("rd_body").innerText.includes("甲甲")));

// 5) 上传卡「蒸馏」→ 蒸馏页带入文本
await page.evaluate(() => showRuns());
await page.waitForTimeout(300);
await page.evaluate((id) => upCardDistill(id), upId);
await page.waitForFunction(() => {
  const el = document.getElementById("d_fileinfo");
  return el && el.textContent.includes("来自书架");
}, null, { timeout: 30000 });
t("蒸馏页带入书架文本", await page.evaluate(() => { const el = document.getElementById("d_fileinfo"); return !!el && el.textContent.includes("来自书架"); }));

await browser.close();
console.log("reader e2e: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
