import { chromium } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
const page=await browser.newPage();
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.addInitScript(()=>localStorage.setItem('nd_onboarded','1'));
await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8901/index.html');
await page.waitForFunction(()=>typeof mountModal==='function' && typeof cfDialog==='function');
let pass=0;
async function check(name,fn){await fn();pass++;console.log('ok: '+name);}
try{
 await check('cold boot has no page animation',async()=>assert(await page.evaluate(()=>![...document.querySelectorAll('#view > *')].some(el=>getComputedStyle(el).animationName==='inkin'))));
 await check('first modal entry uses two frames and 260ms',async()=>{
  const result=await page.evaluate(async()=>{
   RP_MOTION.setPreset('soft');RP_MOTION.setSpeed('std');
   const d=document.createElement('div');d.id='animation-test-modal';d.className='cfcheck';d.innerHTML='<div class="cfbox"><button>OK</button></div>';window.testModal=d;mountModal(d);
   const immediate=d.classList.contains('on');await new Promise(requestAnimationFrame);const first=d.classList.contains('on');await new Promise(requestAnimationFrame);
   return {immediate,first,on:d.classList.contains('on'),duration:getComputedStyle(d).transitionDuration};
  });assert.deepEqual(result,{immediate:false,first:false,on:true,duration:'0.26s'});
 });
 await check('exit waits 180ms then removes',async()=>{
  const result=await page.evaluate(()=>{unmountModal(testModal);return {connected:testModal.isConnected,on:testModal.classList.contains('on'),duration:getComputedStyle(testModal).transitionDuration,inert:testModal.inert};});
  assert.deepEqual(result,{connected:true,on:false,duration:'0.18s',inert:true});await page.waitForFunction(()=>!testModal.isConnected);
 });
 await check('closing pending first entry never revives',async()=>{
  await page.evaluate(()=>{const d=document.createElement('div');d.className='cfcheck';window.testModal=d;mountModal(d);unmountModal(d);});
  await page.waitForTimeout(300);assert(await page.evaluate(()=>!testModal.isConnected && !testModal.classList.contains('on')));
 });
 await check('reopen cancels stale removal and keeps qcfg mounted',async()=>{
  await page.evaluate(()=>{const d=document.createElement('div');d.className='qcfg';window.testModal=d;mountModal(d);});await page.waitForFunction(()=>testModal.classList.contains('on'));
  await page.evaluate(()=>{unmountModal(testModal,true);mountModal(testModal);});await page.waitForTimeout(300);assert(await page.evaluate(()=>testModal.isConnected && testModal.classList.contains('on') && getComputedStyle(testModal).visibility==='visible'));
  await page.evaluate(()=>unmountModal(testModal,true));await page.waitForFunction(()=>testModal.style.visibility==='hidden');await page.evaluate(()=>testModal.remove());
 });
 await check('turbo exit uses computed duration and bounded fallback',async()=>{
  const result=await page.evaluate(async()=>{RP_MOTION.setSpeed('turbo');const d=document.createElement('div');d.className='cfcheck';window.testModal=d;mountModal(d);await new Promise(requestAnimationFrame);await new Promise(requestAnimationFrame);unmountModal(d);return getComputedStyle(d).transitionDuration;});assert.equal(result,'0.081s');await page.waitForFunction(()=>!testModal.isConnected);
 });
 await check('saved vivid plus system reduce covers every CSS and pseudo',async()=>{
  await page.evaluate(()=>{RP_MOTION.setPreset('vivid');RP_MOTION.setSpeed('std');const d=document.createElement('div');d.id='animation-samples';d.innerHTML='<div class="pushmask"><div class="pushcard"></div></div><div class="skel"></div><div class="wh-panel"></div><div class="sw-sheet"></div><div class="polaroid developing"><img class="sct-img"></div>';document.body.appendChild(d);});
  await page.emulateMedia({reducedMotion:'reduce'});
  const values=await page.evaluate(()=>[...document.querySelectorAll('#animation-samples > *,#animation-samples .pushcard')].flatMap(el=>[getComputedStyle(el),getComputedStyle(el,'::after')]).map(s=>[s.animationName,s.animationDelay,s.transitionDuration]));
  assert(values.every(([name,delay,duration])=>name==='none'&&delay==='0s'&&duration==='0s'),JSON.stringify(values));
  const immediate=await page.evaluate(()=>{const d=document.createElement('div');d.className='cfcheck';mountModal(d);unmountModal(d);return !d.isConnected;});assert(immediate);
 });
 await check('still independently disables motion',async()=>{
  await page.emulateMedia({reducedMotion:'no-preference'});await page.evaluate(()=>RP_MOTION.setPreset('still'));
  assert(await page.evaluate(()=>[...document.querySelectorAll('#animation-samples > *')].every(el=>getComputedStyle(el).animationName==='none'&&getComputedStyle(el).transitionDuration==='0s')));
 });
 await check('Escape resolves confirm and restores focus',async()=>{
  await page.evaluate(()=>{RP_MOTION.setPreset('soft');const b=document.createElement('button');b.id='animation-focus';b.textContent='open';document.body.appendChild(b);b.focus();window.testConfirmed='pending';uiConfirm('Test','Body').then(v=>window.testConfirmed=v);});await page.waitForFunction(()=>document.querySelector('.cfcheck.on'));
  await page.keyboard.press('Escape');await page.waitForFunction(()=>testConfirmed!=='pending');assert.equal(await page.evaluate(()=>testConfirmed),null);await page.waitForFunction(()=>!document.querySelector('.cfcheck'));assert.equal(await page.evaluate(()=>document.activeElement.id),'animation-focus');
 });
 await check('assistant Escape removes panel and scrim together',async()=>{
  await page.evaluate(()=>openAssistant());await page.waitForFunction(()=>document.getElementById('asst_win')?.classList.contains('on'));
  await page.keyboard.press('Escape');await page.waitForTimeout(300);assert(await page.evaluate(()=>!document.querySelector('#asst_win,#asst_scrim')));
 });
 await check('seven fills use fixed width plus scale and switch moves by 22px',async()=>{
  await page.evaluate(()=>{RP_MOTION.setPreset('soft');const d=document.createElement('div');d.id='animation-progress';d.style.width='160px';d.innerHTML='<div class="mu-fill" style="transform:scaleX(.25)"></div><div class="voicebub"><span class="vb-bar"><span class="vb-fg" style="transform:scaleX(.25)"></span></span></div><div class="ctxbar-fg" style="transform:scaleX(.25)"></div><div class="tokbar-fg" style="transform:scaleX(.25)"></div><div class="storbar-fg" style="transform:scaleX(.25)"></div><div class="rd-tot"><i style="transform:scaleX(.25)"></i></div><div class="favbar"><i style="transform:scaleX(.25)"></i></div><button class="pswitch on"></button>';document.body.appendChild(d);});await page.waitForTimeout(300);
  const result=await page.evaluate(()=>{const d=document.getElementById('animation-progress');const fills=[...d.querySelectorAll('.mu-fill,.vb-fg,.ctxbar-fg,.tokbar-fg,.storbar-fg,.rd-tot i,.favbar i')];const knob=getComputedStyle(d.querySelector('.pswitch'),'::after');return {ratios:fills.map(el=>el.getBoundingClientRect().width/parseFloat(getComputedStyle(el).width)),properties:fills.map(el=>getComputedStyle(el).transitionProperty),knobLeft:knob.left,knobShift:new DOMMatrix(knob.transform).m41};});
  assert.equal(result.ratios.length,7);assert(result.ratios.every(r=>Math.abs(r-.25)<.001),JSON.stringify(result));assert.equal(result.properties[5],'none');assert.equal(result.knobLeft,'6px');assert.equal(result.knobShift,22);
 });
 await check('same navigation refresh does not replay page entry',async()=>{
  await page.evaluate(()=>{NAV='product';setNav('me');});assert(await page.evaluate(()=>document.querySelector('#view > .page-enter')!==null));
  await page.evaluate(()=>setNav('me'));assert(await page.evaluate(()=>document.querySelector('#view > .page-enter')===null));
 });
 await check('no uncaught page errors' ,async()=>assert.deepEqual(errors,[]));
 console.log(`animation e2e: ${pass} passed, 0 failed`);
}finally{await browser.close();}
