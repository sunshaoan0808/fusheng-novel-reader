// Real Chromium smoke: rendered Chinese entry, escaped data attributes, early message scroll and deferred-bottom race.
const {chromium}=require('playwright');
const fs=require('fs'), assert=require('assert');
(async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  const page=await browser.newPage({viewport:{width:360,height:800}});
  await page.setContent('<main id="view"></main>');
  await page.addScriptTag({content:fs.readFileSync('www/rp/memory.js','utf8')});
  await page.addScriptTag({content:fs.readFileSync('www/js/app_memory.js','utf8')});
  await page.evaluate(()=>{
   window.CHAT={mode:'single',runId:'r',name:'甲'};
   window.esc=s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/'/g,'&#39;');
   window.hist=Array.from({length:40},(_,i)=>({mid:'m'+i,role:'user',content:'原文 '+i}));
   window.chatHistKey=()=> 'live'; window.getHist=()=>hist;
   window.rpToast=s=>window.notice=s; window.markProgScroll=()=>{};
   window.showChat=async()=>{document.querySelector('main').innerHTML='<div id="chatlog" style="height:600px;overflow:auto"></div>';requestAnimationFrame(()=>{const log=document.getElementById('chatlog');log.scrollTop=log.scrollHeight;});};
   window.renderChat=(bottom,opts)=>{if(!opts.all||!opts.force)throw Error('early messages not forced');document.getElementById('chatlog').innerHTML=hist.map((m,i)=>'<div style="height:150px" id="smsg-'+i+'">'+m.content+'</div>').join('');};
   const src={msgId:'m0',stamp:RP_MEM.sourceStamp(hist[0])};
   document.querySelector('main').innerHTML=memorySourceBadge({src},hist,'r','甲');
  });
  await page.getByRole('button',{name:'跳回原消息'}).click();
  await page.waitForSelector('#smsg-0'); await page.waitForTimeout(80);
  assert(await page.evaluate(()=>__searchUnfold.has('m0')&&document.getElementById('chatlog').scrollTop===0));
  console.log('memoa2 browser: 1 pass, 0 fail (real button click / unfold / early scroll / deferred-bottom)');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
