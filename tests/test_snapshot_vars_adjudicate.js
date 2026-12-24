const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('www/js/app_saves.js', 'utf8');
function extract(name){
  const pats=[`function\\s+${name}\\s*\\(`,`(?:let|const|var)\\s+${name}\\s*=\\s*function\\s*\\(`,`${name}\\s*=\\s*async\\s*\\([^)]*\\)\\s*=>`];
  for(const p of pats){const m=src.match(new RegExp(p));if(!m)continue;let j=src.indexOf('{',m.index),d=0;for(let i=j;i<src.length;i++){if(src[i]==='{')d++;else if(src[i]==='}'&&! --d)return src.slice(m.index,i+1);}}
  throw Error('missing '+name);
}
let pass = 0, fail = 0;
async function test(name, fn){ try{ await fn(); pass++; }catch(e){ fail++; console.error('FAIL', name, e.message); } }
function harness(mode = 'single'){
  const data = {}, hist = {}, notices = [];
  const c = {console, document:{querySelector:()=>null}, CHAT:{mode,runId:'r1',name:'A',members:['A','B'],travId:'t1'},
    localStorage:{getItem:k=>data[k] ?? null,setItem:(k,v)=>{if(c.failKey===k) throw Error('quota');data[k]=String(v);},removeItem:k=>{if(c.failKey===k) throw Error('quota');delete data[k];}},
    chatHistKey:()=>mode+'-chat', getHist:k=>hist[k]||[],getHistSafe:k=>hist[k]||[],saveHist:(k,v)=>{hist[k]=v;},
    RP_MEM:{get:()=>({}),save:()=>{},clear:()=>{}}, getPlot:()=>null,savePlot:()=>{},
    getBranchSrc:()=>({}),setBranchSrc:()=>{},uiPrompt:async()=> 'test',confirmCheck:async()=>true,
    uiConfirm:async(t,b)=>{notices.push(b);return true;},uiMessage:(t,b)=>notices.push(t+b),esc:x=>String(x==null?'':x),
    rpToast:()=>{},renderSaves:()=>{},showChat:()=>{},achvUnlock:()=>{},window:null};
  c.window=c;vm.createContext(c);
  for(const f of ['status','adjudicate','vars','wiring']) vm.runInContext(fs.readFileSync('www/rp/'+f+'.js','utf8'),c);
  for(const f of ['saveMemCtx','cloneSnap','currentMemSnap','currentTravSnap','currentSingleSnap','restoreSingleSnap','restoreSaveMemory','restoreSaveTrav','wlHas','lsTextRaw','lsParseRaw','lsWriteRaw','wlSlotRead','currentWorldlineSnap','restoreWorldlineSnap','savesKey','savesStoreGet','savesStoreSet','getSaves','nextSaveId','savesPrune','newSaveSlot','loadSaveSlot']) vm.runInContext(extract(f),c);
  for(const f of ['saveRuntimeScope','saveRuntimeKeys','saveRuntimeAuditMatch','currentSaveRuntimeSnap','restoreSaveRuntimeSnap']) vm.runInContext(extract(f),c);
  c.window.newSaveSlot=c.newSaveSlot;c.window.loadSaveSlot=c.loadSaveSlot;
  const scope=c.RP_VARS.scopeFor(null,c.CHAT);
  return {c,data,hist,notices,scope,run:s=>vm.runInContext(s,c)};
}
(async()=>{
await test('single save/change/load rolls vars, pending ledger and audit back; backup captures future',async()=>{
 const h=harness(),{c,scope,data}=h;
 c.RP_VARS.save(scope,{nested:{score:1}});c.RP_WIRING.setFavor('r1','A',19);
 c.RP_WIRING.applyFavorDelta('r1','A',5,{source:'text'});
 c.RP_ADJUDICATE.recordAudit({scope:'r1|A',reason:'before'});
 await c.newSaveSlot();const saved=c.getSaves()[0];const before=data.rp_adjudicate_v1;
 c.RP_VARS.save(scope,{nested:{score:99}});c.RP_WIRING.applyFavorDelta('r1','A',5,{source:'text'});
 c.RP_ADJUDICATE.recordAudit({scope:'r1|A',reason:'future'});c.RP_ADJUDICATE.recordAudit({scope:'other',reason:'keep'});
 h.hist['single-chat']=[{role:'user',content:'future'}];await c.loadSaveSlot(saved.id);
 assert.equal(c.RP_VARS.load(scope).nested.score,1);
 assert.equal(data.rp_adjudicate_v1,before);
 assert.deepEqual(Array.from(c.RP_ADJUDICATE.getAuditLog({scope:'r1|A'}),x=>x.reason),['before']);
 assert.equal(c.RP_ADJUDICATE.getAuditLog({scope:'other'}).length,1);
 const bk=c.getSaves().find(x=>x.id!==saved.id);assert.equal(bk.runtime.vars.nested.score,99);
 c.RP_WIRING.applyFavorDelta('r1','A',1,{source:'text'});
 assert.equal(c.RP_WIRING.favorOf('r1','A'),19,'saved bank 5 must not unlock like cached future bank 10');
 assert.equal(JSON.parse(data.rp_adjudicate_v1)['r1|A'].A,6);
});
for(const mode of ['traverse','group']) await test(mode+' snapshot restores vars and scoped pending slots',async()=>{
 const h=harness(mode),{c,scope,data}=h; c.RP_VARS.save(scope,{score:2});
 const key=mode==='traverse'?'rp_adjudicate_trav_v1':'rp_adjudicate_v1';
 const slots=mode==='traverse'?{t1:{A:3},other:{Z:9}}:{'r1|A':{A:3},'r1|B':{B:4},'other|Z':{Z:9}};
 data[key]=JSON.stringify(slots);await c.newSaveSlot();const saved=c.getSaves()[0];
 c.RP_VARS.save(scope,{score:90});data[key]=JSON.stringify(Object.fromEntries(Object.keys(slots).map(k=>[k,{future:8}])));
 await c.loadSaveSlot(saved.id);assert.equal(c.RP_VARS.load(scope).score,2);
 const restored=JSON.parse(data[key]);assert.deepEqual(restored[mode==='traverse'?'t1':'r1|A'],{A:3});
 assert.deepEqual(restored[mode==='traverse'?'other':'other|Z'],{future:8});
});
await test('legacy clears current state, cached bank and audit, explicitly warns',async()=>{
 const h=harness(),{c,scope,data}=h;c.RP_VARS.save(scope,{score:8});c.RP_WIRING.setFavor('r1','A',19);
 c.RP_WIRING.applyFavorDelta('r1','A',5,{source:'text'});c.RP_ADJUDICATE.recordAudit({scope:'r1|A'});
 data[c.savesKey()]=JSON.stringify([{id:1,name:'legacy',history:[]}]);await c.loadSaveSlot(1);
 assert.equal(Object.keys(c.RP_VARS.load(scope)).length,0);assert.equal(c.RP_ADJUDICATE.getAuditLog({scope:'r1|A'}).length,0);
 assert(h.notices.some(x=>/变量.*裁定.*空账/.test(x)));
 c.RP_WIRING.applyFavorDelta('r1','A',0,{source:'event',milestone:true});assert.equal(c.RP_WIRING.favorOf('r1','A'),19);
});
await test('write failure aborts history load and compensates runtime state',async()=>{
 const h=harness(),{c,scope,data}=h;c.RP_VARS.save(scope,{score:1});await c.newSaveSlot();const saved=c.getSaves()[0];
 c.RP_VARS.save(scope,{score:9});data.rp_adjudicate_v1=JSON.stringify({'r1|A':{A:7}});
 h.hist['single-chat']=[{content:'keep'}];c.failKey='rp_adjudicate_v1';await c.loadSaveSlot(saved.id);
 assert.equal(c.RP_VARS.load(scope).score,9);assert.equal(h.hist['single-chat'][0].content,'keep');
 assert(h.notices.some(x=>/恢复失败/.test(x)));
});
for(const mode of ['single','group','traverse']) await test(mode+' absent state clears future and preserves unrelated vars',async()=>{
 const h=harness(mode),{c,scope,data}=h;
 await c.newSaveSlot();const saved=c.getSaves()[0];
 c.RP_VARS.save(scope,{score:99});c.RP_VARS.save('other-vars',{keep:1});
 const key=mode==='traverse'?'rp_adjudicate_trav_v1':'rp_adjudicate_v1';
 data[key]=JSON.stringify(mode==='traverse'?{t1:{A:8},other:{Z:2}}:{'r1|A':{A:8},'other|Z':{Z:2}});
 await c.loadSaveSlot(saved.id);assert.equal(Object.keys(c.RP_VARS.load(scope)).length,0);
 assert.equal(c.RP_VARS.load('other-vars').keep,1);
 assert(!JSON.parse(data[key])[mode==='traverse'?'t1':'r1|A']);
});
await test('worldline failure after runtime restore compensates vars, bank and audit',async()=>{
 const h=harness(),{c,scope,data}=h;
 c.RP_VARS.save(scope,{score:1});data['nd_epistemic_v1:single-chat']=JSON.stringify({n:1});await c.newSaveSlot();const saved=c.getSaves()[0];
 c.RP_VARS.save(scope,{score:9});data.rp_adjudicate_v1=JSON.stringify({'r1|A':{A:8}});
 c.RP_ADJUDICATE.recordAudit({scope:'r1|A',reason:'keep'});data['nd_epistemic_v1:single-chat']=JSON.stringify({n:9});
 h.hist['single-chat']=[{content:'keep'}];c.failKey='nd_epistemic_v1:single-chat';await c.loadSaveSlot(saved.id);
 assert.equal(c.RP_VARS.load(scope).score,9);assert.equal(JSON.parse(data.rp_adjudicate_v1)['r1|A'].A,8);
 assert.equal(c.RP_ADJUDICATE.getAuditLog({scope:'r1|A'})[0].reason,'keep');assert.equal(h.hist['single-chat'][0].content,'keep');
});
await test('silent runtime write loss is detected and history is not overwritten',async()=>{
 const h=harness(),{c,scope}=h;c.RP_VARS.save(scope,{score:1});await c.newSaveSlot();const saved=c.getSaves()[0];
 c.RP_VARS.save(scope,{score:9});h.hist['single-chat']=[{content:'keep'}];
 const set=c.localStorage.setItem;c.localStorage.setItem=(k,v)=>{if(k!==scope)set(k,v);};await c.loadSaveSlot(saved.id);
 assert.equal(c.RP_VARS.load(scope).score,9);assert.equal(h.hist['single-chat'][0].content,'keep');
 assert(h.notices.some(x=>/恢复失败/.test(x)));
});
console.log(`gap2 snapshot: ${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;
})();
