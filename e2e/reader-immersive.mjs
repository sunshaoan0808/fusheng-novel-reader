// 阅读沉浸 e2e（2026-12-03）：readermode 全屏接管、浮动 chrome 显隐、进度不回归。
// 需先起 www 服务(8901)。跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/reader-immersive.mjs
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

// 造一本长章书（每章约 3000 字，保证可滚）
const long = (ch, s) => ch + "\n" + (s.repeat(60) + "。\n").repeat(50);
const book = long("第一章 长夜", "月色") + long("第二章 远行", "山路") + long("第三章 归途", "灯火");
fs.writeFileSync("/tmp/immbook.txt", book);
await page.evaluate(() => showRuns());
await page.waitForTimeout(300);
await page.setInputFiles("#up_file", "/tmp/immbook.txt");
await page.waitForTimeout(600);
await page.evaluate(() => upShelfKeep());
await page.waitForTimeout(800);
const upId = await page.evaluate(() => RP_ORIG.registry()[RP_ORIG.registry().length - 1].id);

const chromeOff = () => page.evaluate(() => document.body.classList.contains("rd-chrome-off"));
const barOpacity = () => page.evaluate(() => getComputedStyle(document.querySelector(".rd-bar-top")).opacity);

await page.evaluate((id) => openReader(id), upId);
await page.waitForFunction(() => document.getElementById("rd_body"), null, { timeout: 10000 });
await page.waitForTimeout(300);

// 1) 全屏接管
t("body.readermode 在", await page.evaluate(() => document.body.classList.contains("readermode")));
t("主导航隐藏", await page.evaluate(() => getComputedStyle(document.getElementById("mainnav")).display === "none"));
t("App 顶栏隐藏", await page.evaluate(() => getComputedStyle(document.getElementById("topbar")).display === "none"));
t("浮动顶/底条都在", await page.evaluate(() => !!document.querySelector(".rd-bar-top") && !!document.querySelector(".rd-bar-bot")));

// 2) 进场 chrome 显示，短暂后自动淡出
t("进场 chrome 显示", !(await chromeOff()) && (await barOpacity()) === "1");
await page.screenshot({ path: "/tmp/rd-chrome-on.png" });
await page.waitForTimeout(3200);
t("进场约 2.6s 后自动隐藏", (await chromeOff()) && (await barOpacity()) === "0");
await page.screenshot({ path: "/tmp/rd-chrome-off.png" });

// 3) 点中部切换显隐
await page.touchscreen.tap(195, 422);
await page.waitForTimeout(400);
t("点中部唤回 chrome", !(await chromeOff()));
await page.touchscreen.tap(195, 422);
await page.waitForTimeout(400);
t("再点中部隐藏 chrome", await chromeOff());

// 4) 下滚隐藏、上滚唤回 + 进度文案真实
await page.evaluate(() => rdChromeShow());
await page.waitForTimeout(300);
await page.evaluate(() => window.scrollTo(0, 1600));
await page.waitForTimeout(500);
t("下滚后 chrome 隐藏", await chromeOff());
const prog = await page.evaluate(() => document.getElementById("rd_prog").textContent);
t("进度文案是本章百分比", /第 1\/3 章 · 本章 \d+%/.test(prog) && !prog.includes("本章 0%"));
await page.evaluate(() => window.scrollTo(0, 1000));
await page.waitForTimeout(500);
t("上滚后 chrome 唤回", !(await chromeOff()));

// 5) 进度保存/恢复不回归：滚到中段 → 退出 → 查落盘 → 重进落点
await page.evaluate(() => window.scrollTo(0, (document.documentElement.scrollHeight - innerHeight) * 0.5));
await page.waitForTimeout(900); // 等 400ms 防抖落盘
await page.evaluate(() => rdExit());
await page.waitForTimeout(300);
t("退出摘掉 readermode", await page.evaluate(() => !document.body.classList.contains("readermode")));
t("退出后主导航恢复", await page.evaluate(() => getComputedStyle(document.getElementById("mainnav")).display !== "none"));
const saved = await page.evaluate((id) => JSON.parse(localStorage.getItem("nd_read_prog_v1"))[id], upId);
t("进度已落盘（ratio≈0.5）", saved && Math.abs(saved.ratio - 0.5) < 0.08);
await page.evaluate((id) => openReader(id), upId);
await page.waitForFunction(() => document.getElementById("rd_body"), null, { timeout: 10000 });
await page.waitForTimeout(1200); // rdLand 落点
const landed = await page.evaluate(() => scrollY / Math.max(1, document.documentElement.scrollHeight - innerHeight));
t("重进恢复落点（≈0.5）", Math.abs(landed - 0.5) < 0.1);

// 6) 目录往返不回归
await page.evaluate(() => rdChapterList());
await page.waitForTimeout(300);
t("目录 3 章", (await page.evaluate(() => document.querySelectorAll(".rd-chitem").length)) === 3);
await page.evaluate(() => rdBackToText());
await page.waitForFunction(() => document.getElementById("rd_body"), null, { timeout: 10000 });
t("目录返回正文且仍在 readermode", await page.evaluate(() => document.body.classList.contains("readermode")));
await page.evaluate(() => rdExit());

await browser.close();
console.log("reader-immersive e2e: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
