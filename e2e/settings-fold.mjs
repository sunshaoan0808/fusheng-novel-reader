/* Settings fold regression: real Chromium, 360x800. */
import { chromium, devices } from "playwright";
const BASE = process.env.E2E_BASE || "http://127.0.0.1:8923/index.html";
const browser = await chromium.launch();
let pass = 0, fail = 0;
const t = (name, ok, detail) => { if(ok){ pass++; console.log("  ok:", name); } else { fail++; console.log("  FAIL:", name, detail ?? ""); } };
async function pageWithCleanState(){
  const ctx = await browser.newContext({...devices["Pixel 7"], viewport:{width:360,height:800}});
  const page = await ctx.newPage();
  await page.addInitScript(()=>{ localStorage.clear(); localStorage.setItem("nd_onboarded","1"); });
  await page.goto(BASE);
  await page.waitForFunction(()=>typeof setNav === "function" && typeof RP_THEME !== "undefined");
  await page.evaluate(()=>setNav("settings"));
  await page.waitForSelector("#set_q");
  return {ctx,page};
}
console.log("case: settings-fold");
{
  const {ctx,page}=await pageWithCleanState();
  const state=await page.evaluate(()=>({groups:[...document.querySelectorAll(".settings-fold")].map(g=>({id:g.dataset.fold,open:g.classList.contains("open"),count:Number(g.querySelector(".settings-fold-count")?.textContent)||0})),x:document.documentElement.scrollWidth>innerWidth}));
  t("首次进入默认展开最常用组(外观)",state.groups.length===6&&state.groups.filter(g=>g.open).length===1&&state.groups[0].open,state.groups);
  t("分组标题带正数条目计数",state.groups.length===6&&state.groups.every(g=>g.count>0),state.groups);
  t("折叠后页面无横向溢出",!state.x,state);
  const rendering=await page.evaluate(()=>[...document.querySelectorAll('.settings-fold')].map(g=>({cv:getComputedStyle(g).contentVisibility,cis:getComputedStyle(g).containIntrinsicSize,margin:getComputedStyle(g.querySelector('h2')).scrollMarginTop,panel:getComputedStyle(g.querySelector('.settings-fold-panel')).transitionProperty,inner:getComputedStyle(g.querySelector('.settings-fold-panel-inner')).transitionProperty})));
  t("首两组立即布局，后四组180px延迟",rendering.length===6&&rendering.slice(0,2).every(g=>g.cv==='visible')&&rendering.slice(2).every(g=>g.cv==='auto'&&g.cis.includes('180px')),rendering);
  t("折叠无布局过渡，标题留安全区",rendering.every(g=>g.panel==='none'&&g.inner==='none'&&parseFloat(g.margin)>=64),rendering);
  if(state.groups.length===6){
    const appearance=page.locator('.settings-fold[data-fold="appearance"] .settings-fold-toggle');
    await appearance.tap();
    await page.waitForFunction(()=>!document.querySelector('.settings-fold[data-fold="appearance"]').classList.contains("open"));
    const rememberedClosed=await page.evaluate(()=>localStorage.getItem("nd_settings_fold_v1"));
    await appearance.tap();
    await page.waitForFunction(()=>document.querySelector('.settings-fold[data-fold="appearance"]').classList.contains("open"));
    const remembered=await page.evaluate(()=>localStorage.getItem("nd_settings_fold_v1"));
    t("手动展开写入 localStorage",JSON.parse(rememberedClosed||"{}").appearance===false&&JSON.parse(remembered||"{}").appearance===true,remembered);
    await page.evaluate(()=>setNav("settings"));
    await page.waitForSelector("#set_q");
    t("再次进入恢复展开状态",await page.locator('.settings-fold[data-fold="appearance"]').evaluate(g=>g.classList.contains("open")));
    await page.locator("#set_q").fill("记忆整理周期");
    const search=await page.evaluate(()=>({open:document.querySelector('.settings-fold[data-fold="story"]').classList.contains("open"),hit:!!document.querySelector(".setting-hit"),display:document.querySelector("#r_memcycle")?.closest(".setcard")?.style.display}));
    t("搜索自动展开命中组并高亮定位",search.open&&search.hit&&search.display!=="none",search);
    t("搜索展开组和嵌套字段立即真实布局",await page.evaluate(()=>getComputedStyle(document.querySelector('.settings-fold[data-fold="story"]')).contentVisibility==='visible'&&getComputedStyle(document.querySelector('#r_memcycle').closest('.setcard')).contentVisibility==='visible'));
    await page.locator("#set_q").fill("");
    t("清空搜索恢复用户记忆态",await page.locator('.settings-fold[data-fold="appearance"]').evaluate(g=>g.classList.contains("open")));
    await page.evaluate(()=>setNav("settings","r_memcycle"));
    await page.waitForTimeout(80);
    const focus=await page.evaluate(()=>({open:document.querySelector('.settings-fold[data-fold="story"]').classList.contains("open"),mark:document.getElementById("r_memcycle")?.closest(".setcard")?.classList.contains("keyfocus"),scroll:document.getElementById("r_memcycle")?.closest(".setcard")?.getBoundingClientRect().top}));
    t("focus 深链自动展开目标组并定位高亮",focus.open&&focus.mark&&focus.scroll<180,focus);
  }else{
    ["手动展开写入 localStorage","再次进入恢复展开状态","搜索自动展开命中组并高亮定位","清空搜索恢复用户记忆态","focus 深链自动展开目标组并定位高亮"].forEach(n=>t(n,false,"分组尚未实现"));
  }
  await ctx.close();
}
await browser.close();
console.log(`settings-fold: ${pass} pass, ${fail} fail`);
process.exit(fail?1:0);
