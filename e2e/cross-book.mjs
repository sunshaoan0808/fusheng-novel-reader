import { chromium, devices } from 'playwright';
import assert from 'node:assert/strict';
const browser=await chromium.launch();
const page=await browser.newPage({...devices['Pixel 7'],viewport:{width:360,height:800}});
let pass=0; const errors=[];
page.on('pageerror',e=>errors.push(e.message));
const t=(name,condition)=>{assert(condition,name);pass++;console.log('ok:',name);};
await page.addInitScript(()=>localStorage.setItem('nd_onboarded','1'));
try{
await page.goto(process.env.E2E_BASE || 'http://127.0.0.1:8936/index.html');
await page.waitForFunction(()=>typeof setNav==='function');
const ids=await page.evaluate(async()=>{
 await RP_LAZY.ensureGroup('distill');
 const guest=DISTILL_PACKAGE.createPackage('水浒传<串门>');
 guest.characters=[{name:'林冲',tier:'lead'}];DISTILL_PACKAGE.updatePackage(guest);
 DISTILL_PACKAGE.saveCharacterCard(guest.id,'林冲',{name:'林冲',_distill:{core_identity:'枪棒教头',core_traits:'隐忍重义'},description:'禁军教头'});
 DISTILL_PACKAGE.saveData(guest.id,'worldbook',[{title:'原书污染',rules:'梁山规则不应注入',constant:true}]);
 ND_CLASSICS.toggle(guest.id,'林冲',guest.novel);
 const target=DISTILL_PACKAGE.createPackage('目标书');
 target.characters=[{name:'林冲',tier:'lead'},{name:'目标二',tier:'lead'},{name:'配角',tier:'supporting'}];DISTILL_PACKAGE.updatePackage(target);
 for(const c of target.characters)DISTILL_PACKAGE.saveCharacterCard(target.id,c.name,{name:c.name,_distill:{core_identity:'目标书居民'}});
 DISTILL_PACKAGE.saveData(target.id,'worldbook',[{title:'目标规则',rules:'目标世界专属规则',constant:true}]);
 setNav('distill'); window.distillBackToPackages();return {guest:guest.id,target:'distill_'+target.id};
});
await page.getByRole('button',{name:'送TA串门',exact:true}).tap();
await page.getByText('仅群聊：1 位访客',{exact:false}).waitFor({state:'visible'});
t('收录架按钮真点通',await page.getByText('仅群聊：1 位访客',{exact:false}).isVisible());
t('目标选择排除来源包',await page.locator(`[data-dact="crossTarget"][data-dtarget="distill_${ids.guest}"]`).count()===0);
await page.locator(`[data-dact="crossTarget"][data-dtarget="${ids.target}"]`).tap();
t('目标仅显示主角',await page.locator('#cross_hosts input').count()===2);
await page.locator('#cross_hosts input').first().check();
await page.getByRole('button',{name:'开始串门群聊',exact:true}).tap();
await page.waitForSelector('#chatlog');
const state=await page.evaluate(()=>({mode:CHAT.mode,run:CHAT.runId,world:CHAT.worldRunId,members:CHAT.members,card:RP.findCard(CHAT.runId,CHAT.members[0]),wb:window.__DATA__.runs[CHAT.runId].worldbook}));
t('目标run/world绑定与同名访客消歧',state.mode==='group'&&state.run===ids.target&&state.world===ids.target&&state.members[0]!==state.members[1]);
t('访客取原pkg卡不带世界书',state.card.originPkgId===ids.guest&&state.card.fields.core_identity==='枪棒教头'&&state.card.worldbook.length===0);
t('目标世界不含原包世界',JSON.stringify(state.wb).includes('目标世界专属规则')&&!JSON.stringify(state.wb).includes('梁山'));
t('串门群聊界面可见',await page.locator('.cname').innerText().then(s=>s.includes('串门群聊')));
/* 不耗真实模型：捕获真正发言管线 buildMessages 后交给网络的消息。 */
const generated=await page.evaluate(async()=>{
 if(!saveCfg({base:'https://example.invalid/v1',key:'e2e-only',model:'mock'})) throw new Error('fixture config failed');
 let captured=[]; RP_NET.stream=async(c,m,o,on)=>{captured=captured.concat(m);if(typeof on==='function')on('串门访客回应。');return '串门访客回应。';};
 RP_NET.complete=async(c,m)=>{captured=captured.concat(m);return '串门访客回应。';};
 RP_GROUP_HOST.setNext(chatHistKey(),CHAT.runId,CHAT.members,CHAT.members[0]);
 const r=await sendChatText('看看目标世界规则');
 return {prompt:captured.map(m=>m.content).join('\n'),h:getHist(chatHistKey()),failed:r===false||!!r.failed};
});
t('真群聊生成：世界门禁+目标规则，无来源世界书',!generated.failed&&generated.prompt.includes('串门·世界门禁')&&generated.prompt.includes('目标世界专属规则')&&!generated.prompt.includes('梁山规则不应注入'));
t('访客发言落盘',generated.h.some(m=>m.role==='assistant'&&m.speaker===state.members[0]));
await page.reload();await page.waitForFunction(()=>typeof setNav==='function');
await page.evaluate(s=>{CHAT={mode:'group',runId:s.run,worldRunId:s.world,members:s.members,name:null};setNav('chat');},state);
await page.waitForSelector('#chatlog');
t('刷新重进重载蒸馏模块与来源卡',await page.evaluate(()=>typeof DISTILL_PACKAGE!=='undefined'&&RP.findCard(CHAT.runId,CHAT.members[0]).fields.core_identity==='枪棒教头'));
t('无页面异常/XSS',errors.length===0);
console.log(`cross_book e2e: ${pass} pass, 0 fail`);
}finally{await browser.close();}
