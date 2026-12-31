const test=require('node:test'), assert=require('node:assert/strict'), vm=require('vm');
const src=f=>require('fs').readFileSync(`${__dirname}/../www/${f}.js`,'utf8');
const ui=src('js/app_plotline');
test('F2 non-host aborts on failed durable commit',async()=>{
 const c=env({single:false,isGroupHost:false,r:{history:[]},k:'k',commitSingle:async()=>false,saveHist:()=>({ok:false})});
 const s=ui.slice(ui.indexOf('if(single){',ui.indexOf('/* 主持单人提交已在')),ui.indexOf('/* 主持取消/失败在提交'));
 assert.equal(await c.run(`(async()=>{${s}return true})()`),false);
});
test('F3 failed binding stops opening',async()=>{const c=session();c.RP_TRAVERSE.save=()=>false;c.saveHist=()=>{c.writes++};await stage(c);assert.equal(c.writes,0)});
test('F4 branch refuses save=false',()=>{
 const s=src('rp/traverse').split('function recordBranchBreak(')[1].split('cur = st;\n    } else if(!errs.length)')[0];
 const c=env({RP_PLOTRUN:{save:()=>false},st:{}});
 assert.equal(c.run(`(()=>{${s.slice(s.lastIndexOf('      ',s.indexOf('RP_PLOTRUN.save')-1))}return {ok:true}})()`).ok,false);
});
test('F5 delayed branch cannot resurrect truncated reply',async()=>{
 const s=src('rp/chat'), c=session();Object.assign(c,{travId:'t',trav:{},text:'x',h:[{mid:'m',content:'old'}],amT:{mid:'m'},regenLast:null,saveHist:()=>c.writes++});
 c.run(s.slice(s.lastIndexOf('  /* P1-e：',s.indexOf('var __pbOpts =')),s.indexOf('    onAsyncResult:'))+s.slice(s.indexOf('    onAsyncResult:'),s.indexOf('\n  };',s.indexOf('    onAsyncResult:'))+5));
 await Promise.resolve();await c.__pbOpts.onAsyncResult({branchBecameActive:true});assert.equal(c.writes,0);
});
function plot(){
 const c=env({getWorldcard:()=>({directorDefinitions:[{stages:['a','b'].map(id=>({id,nodeIds:[id]})),nodes:['a','b'].map(id=>({id,stageId:id,execution:'background'}))}]})});
 c.run(src('rp/director'));c.run(src('rp/plotrun'));const p=c.RP_PLOTRUN;return {c,p,s:p.start('r','a')};
}
test('F6 aside freezes background node',async()=>{const {p,s}=plot();s.directorTrack.mode='aside';p.save(s);assert.equal((await p.judgeAdvance(s,'a',[])).ok,false);assert.equal(p.completeNode(s,'a','x',true).ok,false)});
test('F6 aside never appends achieved evidence',async()=>{
 const {c,p,s}=plot();c.run(src('rp/narrative_ledger'));s.directorTrack.mode='aside';p.save(s);
 c.RP_DIRECTOR.judgeNode=async()=>({ok:true,status:'achieved',achieved:true,evidence:'城门打开'});
 await p.judgeAdvance(s,'a',[{role:'assistant',mid:'m',content:'城门打开'}]);assert.equal(s.narrativeLedger?.events?.length||0,0);
});
test('F7 literal exit',()=>assert.equal(plot().c.RP_DIRECTOR.classifyIntent('回主线').kind,'return_main'));
test('F8 soul manual ending',()=>{const c=session();c.RP_TRAVERSE.get=()=>({mode:'soul',plotrunId:'p'});c.RP_PLOTRUN.load=()=>({});c.offerPlotEnding=()=>true;assert.equal(c.run(ui.slice(ui.indexOf('function manualPlotEnding'),ui.indexOf('async function offerPlotEnding'))+'manualPlotEnding()'),true)});
test('F9 settled freezes progress',async()=>{const {p,s}=plot();s.ending={status:'settled'};p.save(s);assert.equal((await p.judgeAdvance(s,'a',[])).ok,false);assert.equal(p.completeNode(s,'a','x',true).ok,false)});
test('F10 corrupt storage preserved',()=>{const {c,p}=plot();c.run(src('rp/ending_flow'));for(const bad of ['{}','{','null','']){c.db.nd_ending_gallery_v1=bad;c.db.nd_ngplus_r=bad;assert.throws(()=>c.run('RP_ENDING_FLOW.album()'),/损坏/);assert.throws(()=>p.recordNgPlus('r',{},'n'),/损坏/);assert.equal(c.db.nd_ngplus_r,bad)}});
test('F11 reject wrong mid and failed undo',()=>{const {c,p,s}=plot();p.completeNode(s,'a','x',true,'m');assert.ok(!p.revertLast(s,'other'));c.localStorage.setItem=()=>{throw Error('quota')};assert.ok(!p.revertLast(s,'m'));assert.equal(s.choices.length,1)});
test('F12 removed mid invalidates evidence and progression',()=>{const {p,s}=plot();p.completeNode(s,'a','x',true,'m');s.narrativeLedger={events:[{status:'achieved',evidence_spans:[{message_id:'m',quote:'old'}]}]};p.save(s);p.invalidateTurns?.(s,['m']);assert.equal(s.narrativeLedger.events.length,0);assert.equal(s.currentNodeId,'a');assert.equal(s.choices.length,0)});
test('F13 regen appends user only once',async()=>{const c=session();let rows=[{role:'user',content:'x'},{role:'assistant',content:'y'}];Object.assign(c,{STREAMING:false,document:{getElementById:()=>null},chatRevision:()=>()=>true,renderChat(){},getHist:()=>rows,saveHist:(k,h)=>{rows=h;return {ok:true}},sendChatText:async content=>rows.push({role:'user',content})});c.run(ui.slice(ui.indexOf('function saveChangedTurns'),ui.indexOf('/* 2026-11-23: 失败提示')));await c.regenMsgAt(1);assert.equal(rows.length,1)});
test('F14 rolled stage remains finished',()=>{const {c,p,s}=plot();p.completeNode(s,'a','x',true,'m');assert.equal(s.stageId,'b');c.localStorage.length=Object.keys(c.db).length;c.localStorage.key=i=>Object.keys(c.db)[i];assert.equal(p.listStages('r')[0].finished,true)});
test('F15 corrupt schedule survives ensure',()=>{const {c}=plot();c.db.nd_director_x='{';c.RP_DIRECTOR.ensure('x');assert.equal(c.db.nd_director_x,'{')});
test('F15 failed dequeue emits nothing',async()=>{const {c}=plot(),d=c.RP_DIRECTOR,s=d.ensure('x');s.delayed=[{fireAt:1,beat:'城门忽然打开'}];d.save('x',s);c.localStorage.setItem=()=>{throw Error('quota')};assert.equal(await d.onUserMessage('x',{cfg:{base:'x',key:'k'}}),'');assert.equal(d.get('x').delayed.length,1)});
function env(extra={}){
 const db={}, c={console, localStorage:{getItem:k=>db[k]??null,setItem:(k,v)=>db[k]=v},db,...extra};
 c.window=c; vm.createContext(c); c.run=s=>vm.runInContext(s,c); return c;
}
function stage(c){c.run(ui.slice(ui.indexOf('async function plotHistorySaved'),ui.indexOf('/* 从选幕列表')));return c.__plotlineNextStageImpl('r','b');}
function session(){return env({CHAT:{travId:'t'},rpToast(){},chatHistKey:()=> 'k',getHistSafe:()=>[],getHist:()=>[],writes:0,
 RP_PLOTRUN:{start:()=>({id:'p'}),listStages:()=>[]}, RP_TRAVERSE:{get:()=>({id:'t',mode:'soul',worldKind:'book',worldId:'r'}),save:()=>true,genOpening:async()=> 'hi',parseWsBlock:()=>({})}});}
test('F1 strict read and no navigation after failed write',async()=>{
 for(const failRead of [true,false]){const c=session();if(failRead)c.getHist=()=>{throw Error('IO')};c.saveHist=()=>{c.writes++;return {ok:false}};c.setNav=()=>c.nav=true;await stage(c);assert.equal(c.writes,failRead?0:1);assert.ok(!c.nav);}
});
