// Serve www on :8956; use the same Chromium installation as k12-browser.cjs.
const assert = require('node:assert/strict');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || '/home/hatch/workspace/github/fusheng-novel-reader/e2e/node_modules/playwright');
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 try {
 const p=await browser.newPage();
 p.on('console',m=>{if(m.text().includes('relation')) console.log(m.text());});
 await p.addInitScript(()=>localStorage.setItem('nd_onboarded','1'));
 await p.goto(process.env.WIRE_URL || 'http://127.0.0.1:8956/index.html');
 await p.waitForFunction(()=>typeof sendChatText==='function');
 await p.evaluate(async()=>{
   CHAT={mode:'single',runId:'honglou_full',name:'林黛玉'};
   setPlotMode('free');
   const {runId,name}=CHAT, store=RP_RELATION_STATE.createStore();
   store.save(runId,name,RP_RELATION_STATE.migrate({data:{[name]:63}}));
   window.snapshot=()=>store.load(runId,name);
   saveHist(chatHistKey(),[{mid:'old',role:'assistant',content:'好久不见',ts:Date.now()-30*86400000}]);
   await showChat();
 });
 const state=()=>p.evaluate(()=>snapshot());
 const old=await state();
 assert.equal(old.relations.林黛玉.relation_base,43,'30 days on actual showChat');
 assert.deepEqual(old.events.slice(-2).map(e=>e.source.phase),['reunion','settlement']);
 await p.evaluate(()=>showChat()); assert.deepEqual(await state(),old);
 await p.evaluate(()=>{
   setRelationDifficulty('gentle');
   localStorage.setItem(CFG_KEY,JSON.stringify({key:'fixture',base:'http://127.0.0.1:8956',model:'fixture'}));
   let n=0;
   RP.send=async(run,name,text)=>({history:getHist(chatHistKey()).concat([
    {role:'user',mid:'u'+(++n),content:text,ts:Date.now()},
    {role:'assistant',mid:'a'+n,content:n===1?'请不要再逼我。':'好。',ts:Date.now()}
   ])});
 });
 await p.evaluate(()=>sendChatText('你必须答应我。'));
 const refused=await state();
 assert.equal(refused.story_clock,1);
 assert.equal(refused.events.at(-1).source.difficulty_mode,'gentle');
 assert.match(await p.evaluate(()=>relPlayerFeedback(CHAT.runId,CHAT.name,{})),/不要再逼我/);
 await p.evaluate(()=>sendChatText('我收回要求，不再逼你。'));
 const repaired=await state();
 assert.equal(repaired.events.at(-1).source.repair_status,'recorded');
 assert.ok(repaired.relations.林黛玉.guard<refused.relations.林黛玉.guard);
 assert.match(await p.evaluate(()=>relPlayerFeedback(CHAT.runId,CHAT.name,{})),/已记录修复行动/);
 await p.evaluate(()=>sendChatText('我背叛了你。'));
 assert.equal((await state()).relations.林黛玉.betrayed,true);
 assert.equal(await p.evaluate(()=>plotMode()),'free');
 console.log('PASS wire browser');
 } finally { await browser.close(); }
})().catch(e=>{console.error(e);process.exitCode=1;});
