/* P1-7: real renderer, delayed/failed images must not move following controls. */
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
const BASE = process.env.E2E_BASE || 'http://127.0.0.1:8937/index.html';
const browser = await chromium.launch();
let pass = 0;
try {
  const page = await browser.newPage({viewport:{width:360,height:800},hasTouch:true});
  await page.addInitScript(()=>localStorage.setItem('nd_onboarded','1'));
  await page.goto(BASE);
  await page.waitForFunction(()=>typeof openRun === 'function');
  await page.locator('.wh-seg-b').filter({hasText:'书架'}).tap();
  await page.locator('.bw-card').first().locator('.bw-name').tap();
  await page.waitForSelector('.runbanner');
  async function checkGeometry(container, ratio, next, failure) {
    const box = ()=>page.locator(container).evaluate((el,selector)=>{
      const r=el.getBoundingClientRect(), n=document.querySelector(selector)?.getBoundingClientRect();
      return {width:r.width,height:r.height,next:n?.top};
    },next);
    const before = await box();
    assert.ok(before.height>0 && (ratio ? Math.abs(before.width/before.height-ratio)<0.02 : before.height>=220),container+' initial contract');
    pass++;
    let release;
    const pending = new Promise(resolve=>{release=resolve;});
    await page.route('**/p1-media-delayed.jpg',async route=>{await pending;await route.abort();});
    await page.locator(container+' img').evaluate(el=>{el.src='/p1-media-delayed.jpg';});
    await page.waitForTimeout(100);
    const delayed = await box();
    assert.ok(Math.abs(delayed.height-before.height)<1 && Math.abs(delayed.next-before.next)<1,container+' delayed geometry');
    pass++;
    release();
    await page.waitForFunction(({container,failure})=>{
      const img=document.querySelector(container+' img');
      return img && img.src.endsWith(failure) && img.complete && img.naturalWidth>0;
    },{container,failure});
    const after = await box();
    assert.ok(Math.abs(after.height-before.height)<1 && Math.abs(after.next-before.next)<1,container+' fallback geometry');
    pass++;
    await page.unroute('**/p1-media-delayed.jpg');
  }
  await checkGeometry('.runbanner',16/7,'#view .btnrow','bg/book_cover_default.jpg');
  await page.evaluate(()=>{
    const p=RUN.profiles[0];
    window.CHARIMG=Object.assign({},window.CHARIMG,{[RUN.novel+'|'+p.name]:'bg/avatar_default.jpg'});
    openChar(p.name);
  });
  await page.waitForSelector('.charhero-link');
  await checkGeometry('.charhero-link',3/4,'#view .btnrow','bg/avatar_default.jpg');
  assert.ok(await page.locator('.charhero-link').evaluate(el=>el.getAttribute('href')==='bg/avatar_default.jpg' && el.textContent.includes('查看原图')),'original image entry retained');
  pass++;
  await page.evaluate(()=>{
    saveCfg({base:'https://media-e2e.test/v1',key:'sk-test-only',keyBase:'https://media-e2e.test/v1',model:'test'});
    travVisionSetup('bg/avatar_default.jpg');
  });
  await page.waitForSelector('.media-upload-preview');
  await checkGeometry('.media-upload-preview',null,'#view .btnrow','bg/avatar_default.jpg');
  console.log(`p1-media-browser: ${pass} pass, 0 fail`);
} finally { await browser.close(); }
