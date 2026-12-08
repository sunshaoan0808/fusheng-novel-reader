import { chromium } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8901/index.html";
const OUT = "/home/hatch/workspace/m4-ui-audit/preview04";
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
await ctx.addInitScript(() => { try {
  localStorage.setItem("nd_onboarded", "1");
  localStorage.setItem("nd_api_cfg_v1", JSON.stringify({ base: "http://127.0.0.1:9/v1", key: "dummy", model: "demo-model" }));
} catch (e) {} });
const page = await ctx.newPage();
page.on("pageerror", () => {});
const sleep = (ms) => page.waitForTimeout(ms);
await page.goto(BASE, { waitUntil: "load" });
await sleep(2200);
await page.evaluate(async () => {
  plotlinePickBook(); await new Promise(r => setTimeout(r, 400));
  plotlinePickStage("mingri_chongzhi"); await new Promise(r => setTimeout(r, 900));
  const st = RP_PLOTRUN.listStages("mingri_chongzhi");
  if (st && st.length) plotlineStart("mingri_chongzhi", st[0].id, "");
});
await sleep(2200);
const measure = () => page.evaluate(() => {
  const log = document.getElementById("chatlog");
  const r = log ? log.getBoundingClientRect() : null;
  const head = document.querySelector(".chathead");
  const scen = document.getElementById("scenbar");
  return { logH: r ? Math.round(r.height) : -1,
           headH: head ? Math.round(head.getBoundingClientRect().height) : -1,
           scenH: scen ? Math.round(scen.getBoundingClientRect().height) : -1 };
});
console.log("BEFORE:", JSON.stringify(await measure()));
await page.screenshot({ path: `${OUT}/before.png` });
// 方案: 顶栏紧凑化 —— 头像/标题行收紧 + 场景条单行瘦身
await page.evaluate(() => {
  const st = document.createElement("style");
  st.id = "prev04";
  st.textContent = `
    .chathead{ padding-top:6px !important; padding-bottom:6px !important; }
    .chathead .avatar, .chathead [class*=avatar]{ width:34px !important; height:34px !important; }
    #scenbar{ padding:3px 12px !important; font-size:12px !important; line-height:1.5 !important; min-height:0 !important; }
    #chatlog{ padding-top:6px !important; }
  `;
  document.head.appendChild(st);
});
await sleep(600);
console.log("AFTER:", JSON.stringify(await measure()));
await page.screenshot({ path: `${OUT}/after.png` });
await browser.close();
console.log("DONE");
