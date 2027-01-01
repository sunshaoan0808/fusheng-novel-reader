import { chromium, devices } from 'playwright';
const browser = await chromium.launch();
const page = await browser.newPage({...devices['Pixel 7'], viewport:{width:360,height:800}});
let release;
const held = new Promise(r=>release=r);
await page.route('https://llm.test/**', async route=>{
  await held;
  await route.fulfill({contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content:'她点了点头。'}}]})+'\n\ndata: [DONE]\n\n'});
});
await page.addInitScript(()=>{
  localStorage.setItem('nd_rp_cfg_v1',JSON.stringify({typewriter:false,worldsim:false,director:false,optCards:true}));
  localStorage.setItem('nd_onboarded','1');
  localStorage.setItem('nd_api_cfg_v1',JSON.stringify({base:'https://llm.test/v1',key:'k',model:'m'}));
});
await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8936/index.html');
await page.waitForFunction(()=>typeof chatWith==='function');
await page.evaluate(()=>chatWith('honglou_full','林黛玉'));
try{await page.locator('#opensheet.on .opitem').first().tap({timeout:5000});}catch{}
await page.waitForSelector('#chatlog .msg');
await page.evaluate(async ()=>{
 const h=Array.from({length:72},(_,i)=>({mid:'scrollfix-'+i,role:i%2?'assistant':'user',content:'第'+i+'条。'+ '她把茶盏轻轻放下，等着回答。'.repeat(8),ts:1700000000000+i*60000}));
 h[71].content+='\n<small>\n请选择你的下一步行动：\n1️⃣ 上前问个明白\n2️⃣ 先等一等\n3️⃣ 转身离开\ntips: "选择"\n</small>';
 const saved=saveHist(chatHistKey(),h); if(saved.pending) await saved.pending;
 __chatRenderSig=null; renderChat(true,{all:true});twStop();
});
await page.locator('.optbtn').last().scrollIntoViewIfNeeded();
await page.waitForTimeout(800);
await page.evaluate(()=>RP_DIAG.setEnabled(true));
await page.locator('.optbtn').last().tap();
await page.waitForTimeout(1000);
const metrics=()=>page.evaluate(()=>{const l=document.getElementById('chatlog');return {top:l.scrollTop,height:l.scrollHeight,client:l.clientHeight,gap:l.scrollHeight-l.clientHeight-l.scrollTop,streaming:STREAMING};});
const waiting=await metrics(); console.log('real-option-wait',waiting);
let failed=waiting.gap>3 || !waiting.streaming;
// A same-data redraw during the active forced-follow window must honor that window.
// Simulate a layout displacement, not a user gesture, while the network is held.
await page.evaluate(()=>{const l=document.getElementById('chatlog');l.scrollTop=Math.max(0,l.scrollTop-400);renderChat();});
const after=await metrics();console.log('same-signature-wait',after);
failed ||= after.gap>3;
// History reading stays anchored once the explicit action window expires.
const anchor=await page.evaluate(()=>{
 window.__forceBottomUntil=0; window.__optionPinUntil=0; window.__optionUserScrolled=true;
 const l=document.getElementById('chatlog');l.scrollTop=500;
 const point=__chatAnchorRead(l); __chatRenderSig=null;renderChat(false,{all:true}); return point;
});
await page.waitForTimeout(200);
const history=await metrics();console.log('history-anchor',history);
const anchorAfter=await page.evaluate(()=>__chatAnchorRead(document.getElementById('chatlog')));
failed ||= anchorAfter.mid!==anchor.mid || Math.abs(anchorAfter.offset-anchor.offset)>3;
const fallback=await page.evaluate(()=>{
 const read=__chatAnchorRead, restore=__chatAnchorRestore;
 const l=document.getElementById('chatlog');const top=l.scrollTop;
 __chatAnchorRead=()=>null; __chatAnchorRestore=()=>false;
 __chatRenderSig=null;renderChat(false,{all:true});
 return new Promise(resolve=>setTimeout(()=>{const after=l.scrollTop;__chatAnchorRead=read;__chatAnchorRestore=restore;resolve({top,after});},100));
});
console.log('missing-anchor-fallback',fallback);
failed ||= Math.abs(fallback.top-fallback.after)>3 || fallback.after===0;
const diag=await page.evaluate(()=>({text:RP_DIAG.text(),events:RP_DIAG.events().filter(e=>e.type==='chat-scroll')}));
failed ||= !diag.text.includes('"stick":true') || !diag.events.some(e=>e.phase==='anchor' && typeof e.restored==='boolean');
const off=await page.evaluate(()=>{RP_DIAG.setEnabled(false);const n=RP_DIAG.events().length;__chatRenderSig=null;renderChat();return RP_DIAG.events().length===n;});
failed ||= !off;
release();
await browser.close();
console.log('scrollfix e2e:',failed?'FAIL':'PASS');
if(failed) process.exitCode=1;
