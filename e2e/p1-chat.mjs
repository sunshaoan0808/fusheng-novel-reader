import { chromium } from 'playwright';
import assert from 'node:assert/strict';
// P1-6/P1-8: real layout/RO/animation boundary without an LLM request.
const browser = await chromium.launch();
let pass = 0;
try {
  const page = await browser.newPage({viewport:{width:360,height:800}});
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.addInitScript(() => localStorage.setItem('nd_onboarded','1'));
  await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8901/index.html');
  await page.waitForFunction(() => typeof showChat === 'function');
  await page.evaluate(() => {
    CHAT = {mode:'single',runId:'honglou_full',name:'林黛玉'};
    NAV = 'chat';
    saveHist(chatHistKey(), Array.from({length:20}, (_,i)=>({mid:'p1-'+i,role:i%2?'assistant':'user',content:'安全区与历史回放验证。'.repeat(10),ts:1700000000000+i})));
    showChat();
  });
  await page.waitForSelector('#chatlog .msg');
  await page.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('.chatwrap')).getPropertyValue('--chatbar-fixed-h')) > 0);
  async function check(name, fn) { await fn(); pass++; console.log('ok: '+name); }
  await check('history has no per-message animation', async()=>assert(await page.evaluate(()=>[...document.querySelectorAll('#chatlog .msg')].every(m=>m.classList.contains('msg-noanim') && getComputedStyle(m).animationName==='none'))));
  await check('fixed composer aligns viewport and log padding', async()=>{
    const r = await page.evaluate(()=>{
      const bar=document.querySelector('.chatbar'), log=document.getElementById('chatlog');
      const rect=bar.getBoundingClientRect(), cs=getComputedStyle(bar);
      return {position:cs.position,left:rect.left,right:rect.right,bottom:rect.bottom,height:rect.height,pad:parseFloat(getComputedStyle(log).paddingBottom),input:document.querySelector('.cb-inputrow input')?.getBoundingClientRect().height,send:bar.querySelector('.cbsend')?.getBoundingClientRect().height};
    });
    assert.equal(r.position,'fixed'); assert(Math.abs(r.left)<1 && Math.abs(r.right-360)<1 && Math.abs(r.bottom-800)<1,JSON.stringify(r));
    assert(Math.abs(r.pad-r.height)<1,JSON.stringify(r)); assert(r.input>=44 && r.send>=44,JSON.stringify(r));
  });
  await check('live insert animates once, default refresh does not replay',async()=>{
    const r=await page.evaluate(()=>{
      const h=getHist(chatHistKey());h.push({mid:'p1-live',role:'user',content:'本次实时插入',ts:Date.now()});saveHist(chatHistKey(),h);renderChat(true,{realtime:true});
      const m=document.querySelector('[data-mid="p1-live"]'),cs=getComputedStyle(m);
      const first={count:document.querySelectorAll('.msg-new').length,name:cs.animationName,duration:cs.animationDuration};
      __chatRenderSig=null;renderChat(false);return {...first,replayed:document.querySelectorAll('.msg-new').length};
    });assert.deepEqual(r,{count:1,name:'msgin',duration:'0.18s',replayed:0});
  });
  await check('RO follows composer resize without polling',async()=>{
    await page.evaluate(()=>document.querySelector('.chatbar').style.minHeight='180px');
    await page.waitForFunction(()=>parseFloat(getComputedStyle(document.querySelector('.chatwrap')).getPropertyValue('--chatbar-fixed-h'))>=180);
    assert(await page.evaluate(()=>parseFloat(getComputedStyle(document.getElementById('chatlog')).paddingBottom)>=180));
  });
  await check('immersion preserves fixed composer height and restores interaction',async()=>{
    await page.evaluate(()=>{const l=document.getElementById('chatlog');l.scrollTop=200;__setHeadHidden(true);});
    await page.waitForTimeout(300);
    assert(await page.evaluate(()=>{const b=document.querySelector('.chatbar');return getComputedStyle(b).position==='fixed' && getComputedStyle(b).pointerEvents==='none' && b.getBoundingClientRect().top>=innerHeight && parseFloat(getComputedStyle(document.getElementById('chatlog')).paddingBottom)>=180;}));
    await page.evaluate(()=>__showBars());await page.waitForTimeout(300);
    assert(await page.evaluate(()=>!document.body.classList.contains('immersive') && getComputedStyle(document.querySelector('.chatbar')).pointerEvents!=='none'));
  });
  await check('wide viewport composer width equals view',async()=>{
    await page.setViewportSize({width:1000,height:800});
    assert(await page.evaluate(()=>Math.abs(document.querySelector('.chatbar').getBoundingClientRect().width-document.getElementById('view').getBoundingClientRect().width)<1));
  });
  await check('drawer contains scroll chain; no page errors',async()=>{
    assert.equal(await page.evaluate(()=>getComputedStyle(document.querySelector('.drawer')).overscrollBehavior),'contain');assert.deepEqual(errors,[]);
  });
  console.log(`p1-chat e2e: ${pass} passed, 0 failed`);
} finally { await browser.close(); }
