// UI 直观性三修 e2e：页签残留 / 消息提示跨页残留 / simbar chip 分层
// 跑法：PLAYWRIGHT_BROWSERS_PATH=~/workspace/pw-browsers node e2e/uifix.mjs（需 www 服务 8901）
import { chromium } from "playwright";
const BASE = "http://127.0.0.1:8901";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
await ctx.addInitScript(() => { try { localStorage.setItem("nd_onboarded", "1"); localStorage.setItem("nd_immguide", "1"); localStorage.removeItem("nd_msgtools_tip"); } catch (e) {} });
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("PAGEERROR:", String(e && e.message || e)));
await page.goto(BASE + "/index.html", { waitUntil: "load" });
await page.waitForFunction(() => typeof showRuns === "function" && typeof openRun === "function", null, { timeout: 20000 });

/* ---------- 1) 页签残留 ---------- */
await page.evaluate(() => openRun("honglou_full"));
await page.waitForTimeout(500);
t("书籍页 tabs 可见", await page.evaluate(() => !document.getElementById("tabs").classList.contains("hidden")));
/* 真实泄漏路径：书籍页开聊 → 退出聊天回选择页 */
await page.evaluate(() => chatWith("honglou_full", "林黛玉"));
await page.waitForFunction(() => document.querySelector("#opensheet .opitem") || document.getElementById("chatlog"), null, { timeout: 15000 });
await page.evaluate(() => { const o = document.querySelector("#opensheet .opitem"); if (o) o.click(); });
await page.waitForFunction(() => document.getElementById("chatlog"), null, { timeout: 15000 });
await page.evaluate(() => exitChat());
await page.waitForTimeout(600);
t("退出聊天到选择页 tabs 已隐藏", await page.evaluate(() => document.getElementById("tabs").classList.contains("hidden")));
/* 直达路径：书籍页 → showChatPicker / showRuns */
await page.evaluate(() => openRun("honglou_full"));
await page.waitForTimeout(400);
await page.evaluate(() => showChatPicker());
await page.waitForTimeout(600);
t("书籍页直达选择页 tabs 已隐藏", await page.evaluate(() => document.getElementById("tabs").classList.contains("hidden")));
await page.evaluate(() => openRun("honglou_full"));
await page.waitForTimeout(400);
await page.evaluate(() => showRuns());
await page.waitForTimeout(400);
t("书籍页回书架 tabs 已隐藏", await page.evaluate(() => document.getElementById("tabs").classList.contains("hidden")));
/* 回归：openRun/setTab 仍能显示 */
await page.evaluate(() => openRun("honglou_full"));
await page.waitForTimeout(400);
t("openRun 后 tabs 恢复可见", await page.evaluate(() => !document.getElementById("tabs").classList.contains("hidden")));
await page.evaluate(() => setTab("world"));
await page.waitForTimeout(500);
t("setTab 世界页正常渲染", await page.evaluate(() => document.getElementById("view").innerHTML.length > 200));

/* ---------- 2) 消息提示：只活在聊天页、不遮挡输入区 ---------- */
await page.evaluate(() => { localStorage.removeItem("nd_msgtools_tip"); chatWith("honglou_full", "林黛玉"); });
await page.waitForFunction(() => document.querySelector("#opensheet .opitem") || document.getElementById("chatlog"), null, { timeout: 15000 });
await page.evaluate(() => { const o = document.querySelector("#opensheet .opitem"); if (o) o.click(); });
await page.waitForFunction(() => document.getElementById("chatlog"), null, { timeout: 15000 });
let tipSeen = false;
for (let i = 0; i < 24 && !tipSeen; i++) {
  tipSeen = await page.evaluate(() => {
    const el = document.getElementById("msgtip") || document.getElementById("rpToast");
    return !!(el && el.textContent.includes("点一下消息") && el.getBoundingClientRect().height > 0 && getComputedStyle(el).opacity !== "0");
  });
  if (!tipSeen) await page.waitForTimeout(500);
}
t("聊天页能看到消息操作提示", tipSeen);
const overlap = await page.evaluate(() => {
  const el = document.getElementById("msgtip") || document.getElementById("rpToast");
  const bar = document.querySelector(".chatbar");
  if (!el || !bar) return null;
  const a = el.getBoundingClientRect(), b = bar.getBoundingClientRect();
  return !(a.bottom <= b.top || a.top >= b.bottom || a.right <= b.left || a.left >= b.right);
});
t("提示不遮挡输入栏", overlap === false);
await page.evaluate(() => setNav("traverse"));
await page.waitForTimeout(800);
t("切到穿越页后提示不存在", await page.evaluate(() => {
  const el = document.getElementById("msgtip");
  const toast = document.getElementById("rpToast");
  const toastGone = !toast || !toast.classList.contains("show") || !toast.textContent.includes("点一下消息");
  return !el && toastGone;
}));

/* ---------- 3) simbar 分层 + 场景输入标签 ---------- */
await page.evaluate(() => { chatWith("honglou_full", "林黛玉"); });
await page.waitForFunction(() => document.querySelector("#opensheet .opitem") || document.getElementById("chatlog"), null, { timeout: 15000 });
await page.evaluate(() => { const o = document.querySelector("#opensheet .opitem"); if (o) o.click(); });
await page.waitForFunction(() => document.getElementById("chatlog"), null, { timeout: 15000 });
await page.waitForFunction(() => { const b = document.getElementById("simbar"); return b && b.innerHTML.length > 10; }, null, { timeout: 15000 });
const sim = await page.evaluate(() => ({
  act: document.querySelectorAll("#simbar .simchip.simact").length,
  info: document.querySelectorAll("#simbar .siminfo").length,
  dirAct: !!document.querySelector("#simbar .dirchip.simact"),
  label: !!document.querySelector(".scenlabel"),
  ph: (document.getElementById("scenetext") || {}).placeholder || "",
}));
t("simbar 有可点药丸 chip", sim.act >= 1);
t("simbar 有弱化纯信息项", sim.info >= 2);
t("导演 chip 为可点样式", sim.dirAct);
t("场景输入有可见小标签", sim.label);
t("场景占位文案已换人话", sim.ph && !sim.ph.includes("地点/着装/活动"));

console.log(`uifix e2e: ${pass} pass, ${fail} fail`);
await browser.close();
process.exit(fail ? 1 : 0);
