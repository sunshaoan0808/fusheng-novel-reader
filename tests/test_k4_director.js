/* K4 two-stage director adjudication and K1 ledger wiring regressions. */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function store(){ const m={}; return {getItem:k=>k in m?m[k]:null,setItem:(k,v)=>m[k]=String(v),removeItem:k=>delete m[k],key:i=>Object.keys(m)[i]||null,get length(){return Object.keys(m).length;}}; }
const node={id:"n1",stageId:"s1",title:"赴约",intent:"兑现约定，在约定地点见面",goal:"完成赴约",conditions:[{description:"双方按约定时间到场"}],commitments:["玩家承诺黄昏前到桥边"],execution:"foreground"};
function context(){
  const c={console,JSON,Math,Date,localStorage:store(),getRpCfg:()=>({director:true,directorTier:"full"})};
  vm.createContext(c);
  vm.runInContext(fs.readFileSync(WWW+"/rp/narrative_ledger.js","utf8"),c);
  vm.runInContext(fs.readFileSync(WWW+"/rp/director.js","utf8"),c);
  return c;
}
(async()=>{
  const c=context(), D=c.RP_DIRECTOR, calls=[];
  D._complete=async(_cfg,msgs)=>{calls.push(msgs[0].content);return calls.length===1?
    JSON.stringify({status:"deviated",conflict_type:"commitment",player_action_type:"action",player_intent:"continue",target_id:"n1",evidence:"我没有去桥边。",reason:"未兑现承诺"}):
    JSON.stringify({status:"deviated",supported:true,evidence:"我没有去桥边。",reason:"承诺未兑现"});};
  const history=[{id:"u1",role:"user",content:"我没有去桥边。"},{id:"a1",role:"assistant",content:"天色渐暗。"}];
  let r=await D.judgeNode(node,history,{cfg:{base:"x",key:"k"}});
  assert.strictEqual(calls.length,2,"must run extraction then semantic verification");
  assert(calls[0].includes("固定 schema")&&calls[0].includes("双方按约定时间到场")&&calls[0].includes("玩家承诺黄昏前到桥边"),"inject reference node and commitments");
  assert.strictEqual(r.status,"diverged"); assert.strictEqual(r.conflictType,"commitment"); assert.strictEqual(r.targetId,"n1");
  D._complete=async(_cfg,msgs)=>msgs[0].content.includes("二次")?
    JSON.stringify({status:"not_yet",supported:false,evidence:"我没有去桥边。",reason:"证据不证明偏离"}):
    JSON.stringify({status:"deviated",conflict_type:"commitment",player_action_type:"action",player_intent:"continue",target_id:"n1",evidence:"我没有去桥边。",reason:"偏离"});
  r=await D.judgeNode(node,history,{cfg:{base:"x",key:"k"}});
  assert.strictEqual(r.status,"pending_confirmation","disagreement must never advance or pull back");
  assert.strictEqual(r.needsConfirmation,true);
  assert.strictEqual(r.conflictType,"commitment","pending verdict preserves the first-pass conflict category for the ledger");
  let mismatchPass=0;
  D._complete=async()=>++mismatchPass===1?
    JSON.stringify({status:"deviated",conflict_type:"fact",player_action_type:"action",player_intent:"continue",target_id:"n1",evidence:"我没有去桥边。",reason:"偏离"}):
    JSON.stringify({supported:true,status:"deviated",evidence:"天色渐暗。",reason:"另一个片段支持偏离"});
  r=await D.judgeNode(node,history,{cfg:{base:"x",key:"k"}});
  assert.strictEqual(r.status,"pending_confirmation","second pass must verify the exact evidence that will be recorded");
  D._complete=async()=>JSON.stringify({status:"deviated",conflict_type:"fact",player_action_type:"action",player_intent:"continue",target_id:"n1",evidence:"编造的证据",reason:"偏离"});
  r=await D.judgeNode(node,history,{cfg:{base:"x",key:"k"}});
  assert.strictEqual(r.status,"not_yet","unlocated evidence cannot confirm deviation");
  assert.strictEqual(r.conflictType,"evidence_missing");
  const replayCases=[
    {name:"fact conflict",reply:{status:"deviated",conflict_type:"fact",player_action_type:"action",player_intent:"continue",target_id:"n1",evidence:"我没有去桥边。",reason:"事实与节点相反"},confirmed:{supported:true,status:"deviated",evidence:"我没有去桥边。"},want:"diverged"},
    {name:"not played yet",reply:{status:"not_yet",conflict_type:"none",player_action_type:"dialogue",player_intent:"continue",target_id:"n1",evidence:"天色渐暗。",reason:"目标尚未发生"},confirmed:{supported:true,status:"not_yet",evidence:"天色渐暗。"},want:"not_achieved"}
  ];
  for(const item of replayCases){
    let passNo=0; D._complete=async()=>++passNo===1?JSON.stringify(item.reply):JSON.stringify(item.confirmed);
    const replay=await D.judgeNode(node,history,{cfg:{base:"x",key:"k"}});
    assert.strictEqual(replay.status,item.want,item.name+" replay");
  }
  assert.strictEqual(D.classifyIntent("我确认分岔，决定改命救下他。",node).kind,"branch","intentional rewrite replay stays player-owned");

  const p=context(); p.getWorldcard=()=>({directorDefinitions:[{stages:[{id:"s1",title:"第一幕",goal:"兑现约定"}],nodes:[node],characters:[]}]});
  vm.runInContext(fs.readFileSync(WWW+"/rp/plotbranch.js","utf8"),p);
  vm.runInContext(fs.readFileSync(WWW+"/rp/plotrun.js","utf8"),p);
  const P=p.RP_PLOTRUN, st=P.start("w","s1");
  p.RP_DIRECTOR={judgeNode:async()=>({ok:false,status:"pending_confirmation",needsConfirmation:true,conflictType:"commitment",targetId:"n1",evidence:"我没有去桥边。",source:"player",reason:"second_judge_disagreed"})};
  r=await P.judgeAdvance(st,"n1",history,{cfg:{base:"x",key:"k"}});
  assert.strictEqual(r.status,"pending_confirmation"); assert.strictEqual(st.divergenceRounds,undefined);
  assert.strictEqual(st.narrativeLedger.events.length,1,"every verdict should be recorded in K1 ledger");
  assert.strictEqual(st.narrativeLedger.events[0].status,"not_yet");
  assert.strictEqual(st.narrativeLedger.events[0].conflict_type,"commitment");
  assert.strictEqual(st.narrativeLedger.events[0].needs_confirmation,true);
  assert.strictEqual(P.load(st.id).narrativeLedger.events.length,1,"ledger persists in plotrun snapshot");
  for (const fault of ['advance','branch','delete','read','session']) {
    const old=P.start('w','s1'), key='nd_plotrun_'+old.id;
    let release, alive=true;
    p.RP_DIRECTOR.judgeNode=()=>new Promise(resolve=>{release=resolve;});
    const waiting=P.judgeAdvance(old,'n1',history,{isCurrent:()=>alive});
    const newer=P.load(old.id);
    if(fault==='advance') P.completeNode(newer,'n1','newer');
    if(fault==='branch'){ newer.choices.push('newer'); P.save(newer); }
    if(fault==='delete') p.localStorage.removeItem(key);
    if(fault==='session') alive=false;
    const get=p.localStorage.getItem;
    const expected=get(key);
    if(fault==='read') p.localStorage.getItem=k=>{if(k===key) throw Error('read');return get(k);};
    release({ok:false,status:'pending_confirmation',needsConfirmation:true,evidence:'我没有去桥边。'});
    const result=await waiting;
    p.localStorage.getItem=get;
    assert.strictEqual(get(key),expected,`${fault}: late judge must not write any snapshot`);
    assert.strictEqual(result.reason,{read:'read-failed',delete:'missing'}[fault] || 'stale');
    assert.strictEqual(old.nodeJudgments,undefined);
  }
  console.log("k4_director: 26 passed, 0 failed");
})().catch(e=>{console.error(e.stack||e);process.exit(1);});
