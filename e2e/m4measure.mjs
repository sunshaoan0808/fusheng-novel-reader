import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await ctx.addInitScript(() => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "http://127.0.0.1:9/v1", key: "dummy", model: "demo-model" }));
} catch (e) {} });
const page = await ctx.newPage();
page.on("pageerror", () => {});
await page.goto(BASE, { waitUntil: "load" });
await page.waitForTimeout(2200);
await page.evaluate(async () => {
  plotlinePickBook(); await new Promise(r => setTimeout(r, 400));
  plotlinePickStage("mingri_chongzhi"); await new Promise(r => setTimeout(r, 900));
  const st = RP_PLOTRUN.listStages("mingri_chongzhi");
  if (st && st.length) plotlineStart("mingri_chongzhi", st[0].id, "");
});
await page.waitForTimeout(2200);
const m = await page.evaluate(() => {
  const log = document.getElementById("chatlog");
  const head = document.querySelector(".chathead");
  const bar = document.querySelector(".chatbar");
  return { logH: log ? Math.round(log.getBoundingClientRect().height) : -1,
           headH: head ? Math.round(head.getBoundingClientRect().height) : -1,
           barH: bar ? Math.round(bar.getBoundingClientRect().height) : -1 };
});
console.log("MEASURE:", JSON.stringify(m));
await page.screenshot({ path: "/home/hatch/workspace/m4-ui-audit/preview04/after-real.png" });
await browser.close();
console.log("DONE");
