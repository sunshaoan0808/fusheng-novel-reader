/* 真浏览器：小助手改动单 -> 真实重生链 -> 新消息落盘 -> 工具结果回填。假 LLM。 */
import { chromium } from 'playwright';
const browser=await chromium.launch();
let pass=0,fail=0;const t=(n,c)=>{c?pass++:fail++;console.log((c?'PASS ':'FAIL ')+n);};
const idea='让她拒绝邀约，独自调查密信', fresh='黛玉婉拒邀约，独自拆开密信，发现信上另有暗记。';
const ctx=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
await ctx.addInitScript(()=>{
 localStorage.setItem('nd_onboarded','1');
 localStorage.setItem('nd_api_cfg_v1',JSON.stringify({base:'https://llm.test/v1',key:'test',model:'test'}));
 localStorage.setItem('nd_rp_cfg_v1',JSON.stringify({typewriter:false,worldsim:false,director:false,apex:false,temporal:false,ppaMode:'off'}));
});
const page=await ctx.newPage();let prompts=[],results=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('https://llm.test/**',async route=>{
 const b=JSON.parse(route.request().postData()||'{}'),ms=b.messages||[],all=ms.map(m=>m.content||'').join('\n');
 let content;
 if(all.includes('【本轮重新回复要求】')){prompts.push(all);content=fresh;}
 else if(all.includes('[工具结果·chat_regen]')){results.push(all);content=all.includes(fresh)?'已经按你的思路改好：'+fresh:'未取得新正文';}
 else content='<tool>'+JSON.stringify({name:'chat_regen',args:{instruction:idea}})+'</tool>';
 const msg=JSON.stringify({choices:[{message:{role:'assistant',content},finish_reason:'stop'}]});
 if(b.stream) await route.fulfill({status:200,contentType:'text/event-stream',body:'data: '+JSON.stringify({choices:[{delta:{content},finish_reason:null}]})+'\n\ndata: [DONE]\n\n'});
 else await route.fulfill({status:200,contentType:'application/json',body:msg});
});
try{
 await page.goto(process.env.E2E_BASE||'http://127.0.0.1:8901/index.html',{waitUntil:'load'});
 await page.waitForFunction(()=>typeof startChat==='function');
 await page.evaluate(async()=>{await RP_LAZY.ensureRun('honglou_full');startChat('honglou_full','林黛玉');});
 await page.waitForSelector('#chatlog');
 await page.evaluate(()=>{
 saveHist(chatHistKey(),[{role:'user',content:'邀她同行'},{role:'assistant',content:'黛玉应允，随你同行。',extraPrompt:'旧骰签：邀约成功'}]);renderChat();openAssistant();
 });
 await page.waitForFunction(()=>typeof ASSISTANT!=='undefined'&&typeof RP_TOOLREG!=='undefined');
 /* 懒加载 openAssistant 先拉组再挂面板：等抽屉真正打开且不忙再发，避免填到未就绪状态。 */
 await page.waitForSelector('#asst_win.on #asst_in',{state:'visible'});
 await page.waitForFunction(()=>!__asstBusy);
 await page.evaluate(()=>ASSISTANT.clearHistory());
 await page.fill('#asst_in','请按我的思路重新回复：'+idea);
 await page.evaluate(()=>sendAssistant());
 await page.waitForFunction(()=>!__asstBusy);
 await page.waitForSelector('.asst_confirm');
 t('确认单包含具体改写思路',(await page.locator('.asst_confirm').textContent()).includes(idea));
 t('确认前保留原回复',await page.evaluate(()=>getHist(chatHistKey()).at(-1).content==='黛玉应允，随你同行。'));
 await page.locator('.asst_confirm .btn:not(.ghost)').click();
 await page.waitForFunction(()=>!__asstBusy,null,{timeout:30000});
 const h=await page.evaluate(()=>getHist(chatHistKey()));
 t('请求携带用户思路与旧骰签',prompts.length>0&&prompts[0].includes(idea)&&prompts[0].includes('旧骰签'));
 t('不新增用户回合，原地替换新回复',h.length===2&&h[1].content===fresh);
 t('旧回复保留候选，新候选选中',h[1].candidates?.[0]==='黛玉应允，随你同行。'&&h[1].candidates?.[h[1].ci]===fresh);
 t('工具结果带新正文回喂助手',results.length>0&&results[0].includes('[新回复]')&&results[0].includes(fresh));
 t('助手最终汇报包含新内容',(await page.locator('#asst_msgs').textContent()).includes(fresh));
 t('无页面异常',errors.length===0);
}catch(e){fail++;console.error(e);console.log('诊断：',JSON.stringify({prompts:prompts.length,results:results.length,errors}));console.log('页面：',await page.locator('body').textContent());}
finally{await browser.close();console.log(`${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;}
