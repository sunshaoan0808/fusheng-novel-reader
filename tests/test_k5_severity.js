/* K5 severity accumulation, intent confirmation, intervention ladder, and replay idempotence. */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function store(){ const m={}; return {getItem:k=>k in m?m[k]:null,setItem:(k,v)=>m[k]=String(v),removeItem:k=>delete m[k],key:i=>Object.keys(m)[i]||null,get length(){return Object.keys(m).length;}}; }
const node={id:"n1",stageId:"s1",title:"赴约",intent:"兑现约定",goal:"完成赴约",execution:"foreground"};
function context(){
  const c={console,JSON,Math,Date,localStorage:store(),getWorldcard:()=>({directorDefinitions:[{
    stages:[{id:"s1",title:"第一幕",goal:"完成赴约"}], nodes:[node], characters:[]
  }]})};
  vm.createContext(c);
  ["narrative_ledger.js","director.js","plotbranch.js","plotrun.js"].forEach(f=>vm.runInContext(fs.readFileSync(WWW+"/rp/"+f,"utf8"),c));
  return c;
}
function verdict(over){ return Object.assign({ok:false,status:"deviated",diverged:true,conflictType:"commitment",evidence:"我没有去桥边。",source:"player",playerIntent:"unknown",reason:"未兑现承诺"},over||{}); }
(async()=>{
  const c=context(), P=c.RP_PLOTRUN, history=[{id:"u1",role:"user",content:"我没有去桥边。"}];
  let st=P.start("k5", "s1"), calls=0;
  c.RP_DIRECTOR={judgeNode:async()=>{calls++;return verdict();}};
  let r=await P.judgeAdvance(st,"n1",history,{});
  assert.equal(r.intervention,"soft_hint");
  assert.equal(st.narrativeLedger.events[0].severity,1);
  assert.equal(st.narrativeLedger.events[0].severity_total,1);
  const secondHistory=[{id:"u2",role:"user",content:"我没有去桥边。"}];
  r=await P.judgeAdvance(st,"n1",secondHistory,{});
  assert.equal(r.intervention,"confirm");
  assert.equal(r.needsConfirmation,true);
  assert.equal(r.confirmationRequest.options.length,3);
  assert.deepEqual(r.confirmationRequest.options,["回主线","走分支","继续观察"]);
  assert.equal(st.narrativeLedger.events.length,2);
  assert.equal(st.narrativeLedger.events[1].severity_total,3);
  const before=st.narrativeLedger.events.length;
  r=await P.judgeAdvance(st,"n1",secondHistory,{});
  assert.equal(st.narrativeLedger.events.length,before,"same turn replay is idempotent");
  assert.equal(st.severityState.totals.n1,3,"replay does not double count");

  c.RP_DIRECTOR={judgeNode:async()=>({ok:true,status:"branch",branchIntent:true,evidence:"我确认分岔。",source:"player",reason:"explicit_branch_intent"})};
  r=await P.judgeAdvance(st,"n1",[{id:"u3",role:"user",content:"我确认分岔。"}],{})
  assert.equal(r.intervention,"none");
  assert.equal(st.narrativeLedger.events.at(-1).player_intent,"branch_confirmed");
  assert.equal(st.severityState.byNode.n1.branch_confirmed,true);
  assert.equal(st.branch.active,true);
  assert.ok(st.branch.invalidatedEventIds.includes('n1'));
  const branchEvents=st.narrativeLedger.events.length;
  assert.equal((await P.judgeAdvance(st,'n1',history,{})).status,'redirected');
  assert.equal(st.narrativeLedger.events.length,branchEvents);
  // 旧存档可能只有确认记录、没有激活分支，此时后续偏离仍需审计但不再计分。
  delete st.branch;
  c.RP_DIRECTOR={judgeNode:async()=>verdict()};
  r=await P.judgeAdvance(st,"n1",[{id:"u4",role:"user",content:"我没有去桥边。"}],{});
  assert.equal(r.status,'branch_confirmed');
  assert.equal(r.intervention,"none");
  assert.equal(st.severityState.totals.n1,3,"confirmed branch does not re-count");
  assert.ok(st.narrativeLedger.events.length > branchEvents,"the player turn remains auditable");

  const cPull=context(), PP=cPull.RP_PLOTRUN, sp=PP.start("k5-pullback","s1");
  cPull.RP_DIRECTOR={judgeNode:async()=>verdict()};
  await PP.judgeAdvance(sp,"n1",[{id:"p1",role:"user",content:"我没有去桥边。"}],{});
  r=await PP.judgeAdvance(sp,"n1",[{id:"p2",role:"user",content:"我没有去桥边。"}],{});
  assert.equal(r.intervention,"confirm");
  cPull.RP_DIRECTOR={judgeNode:async()=>({ok:false,status:"return_main",returnMain:true,evidence:"我回到主线。",source:"player"})};
  await PP.judgeAdvance(sp,"n1",[{id:"p3",role:"user",content:"我回到主线。"}],{});
  cPull.RP_DIRECTOR={judgeNode:async()=>verdict()};
  r=await PP.judgeAdvance(sp,"n1",[{id:"p4",role:"user",content:"我没有去桥边。"}],{});
  assert.equal(r.intervention,"soft_pullback");

  const c2=context(), P2=c2.RP_PLOTRUN, s2=P2.start("k5-fact","s1");
  c2.RP_DIRECTOR={judgeNode:async()=>verdict({conflictType:"fact",evidence:"我没有去桥边。"})};
  r=await P2.judgeAdvance(s2,"n1",history,{});
  assert.equal(r.intervention,"hard_refuse","certain immutable fact may hard refuse");
  assert.equal(r.confirmationRequest.options.length,3,"threshold events carry the three choice contract");

  const c3=context(), P3=c3.RP_PLOTRUN, s3=P3.start("k5-commitment","s1");
  c3.RP_DIRECTOR={judgeNode:async()=>verdict({conflictType:"commitment"})};
  r=await P3.judgeAdvance(s3,"n1",history,{});
  assert.notEqual(r.intervention,"hard_refuse");
  const c4=context(), P4=c4.RP_PLOTRUN, s4=P4.start("k5-evidence","s1");
  c4.RP_DIRECTOR={judgeNode:async()=>verdict({conflictType:"evidence_missing",evidence:""})};
  r=await P4.judgeAdvance(s4,"n1",[{id:"e1",role:"user",content:"我继续观察。"}],{});
  assert.notEqual(r.intervention,"hard_refuse");

  console.log("k5_severity: 20 passed, 0 failed");
})().catch(e=>{console.error(e.stack||e);process.exit(1);});
