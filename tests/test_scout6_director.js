/* scout6：导演软控制、偏离三值判定、软拉回与装配透视契约。 */
"use strict";
const fs = require("fs");
const vm = require("vm");
const assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function store(){ const m = {}; return {getItem:k=>k in m?m[k]:null,setItem:(k,v)=>m[k]=String(v),removeItem:k=>delete m[k],key:i=>Object.keys(m)[i]||null,get length(){return Object.keys(m).length;}}; }
const ls = store();
const ctx = {console, JSON, Math, Date, localStorage: ls, getRpCfg:()=>({director:true,directorTier:"full"}), RP_NET:{complete:async()=>ctx.__reply||"{}"}};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW+"/rp/director.js","utf8"),ctx);
vm.runInContext(fs.readFileSync(WWW+"/rp/plotbranch.js","utf8"),ctx);
const D = ctx.RP_DIRECTOR, PB = ctx.RP_PLOTBRANCH;
let pass=0, fail=0;
function t(name, fn){ try{ fn(); pass++; console.log("ok - "+name); }catch(e){ fail++; console.log("FAIL - "+name+": "+e.message); } }
const node = {id:"n1", title:"夜袭官军", intent:"官军夜袭，主角必须迎战", stageId:"s1", actorIds:["a1"], conditions:[{description:"官军已兵临山下"}], goal:"守住山寨", hooks:["密道尚未揭示"]};

t("judge 输出三值化并保留逐字证据", ()=>{
  const tr = D.judgeTranscript([{role:"user",content:"我绕开山寨，沿小路离开。"},{role:"assistant",content:"风雪遮住了来路。"}]);
  const r = D.parseJudgeOutput('{"status":"diverged","evidence":"我绕开山寨，沿小路离开。","reason":"绕开当前冲突"}', tr);
  assert.equal(r.status,"diverged"); assert.equal(r.diverged,true); assert.equal(r.evidence,"我绕开山寨，沿小路离开。");
});
t("无证据时偏离降为未达成", ()=>{
  const tr = D.judgeTranscript([{role:"user",content:"继续。"}]);
  const r = D.parseJudgeOutput('{"status":"diverged","evidence":"编造的引文"}', tr);
  assert.equal(r.status,"not_achieved"); assert.equal(r.reason,"evidence_guard");
});
t("明确暂离主线不算偏离", ()=>{
  const r = D.classifyIntent("我先去闲逛一会儿，暂时不推进夜袭。", node);
  assert.equal(r.kind,"aside"); assert.equal(r.counted,false);
});
t("明确改命直接走分支且不计偏离", ()=>{
  const r = D.classifyIntent("我不按原著走，确认分岔，改命救下他。", node);
  assert.equal(r.kind,"branch"); assert.equal(r.counted,false);
});
t("选项校验剔除同义假选项，保留有代价/关系后果的选项", ()=>{
  const r = D.validateOptions(["拔刀迎战", "拔刀迎战", "拔刀迎战并承担受伤后果", "退到门外观察"], {min:2});
  assert.deepEqual(r.options,["拔刀迎战","拔刀迎战并承担受伤后果","退到门外观察"]);
  assert.ok(r.removed.length===1 && r.removed[0].reasonCode==="duplicate_option");
});
t("候选事件四道门逐一阻断并留下原因码", ()=>{
  const r = D.validateCandidate({id:"e1",factIds:["f-missing"],knowledgeIds:["k-missing"],relation:{minTrust:8},memoryIds:["m-missing"]},{facts:{},knowledge:{},relations:{trust:2},memory:{}});
  assert.equal(r.ok,false); assert.deepEqual(r.reasonCodes,["fact_inconsistent","knowledge_forbidden","relation_forbidden","memory_inapplicable"]);
});
t("主线锚点结构化进入导演装配", ()=>{
  const a = D.anchorFor(node,{stageTitle:"第一幕",stageGoal:"守住山寨",unfulfilledHooks:["密道尚未揭示"]});
  assert.deepEqual(a,{stageId:"s1",stageTitle:"第一幕",nodeId:"n1",nodeTitle:"夜袭官军",goal:"守住山寨",actors:["a1"],unfulfilledHooks:["密道尚未揭示"]});
  assert.ok(D.renderAnchor(a).includes("主线锚点") && D.renderAnchor(a).includes("密道尚未揭示"));
});
t("judgeNode 对模型偏离保留证据和状态", async()=>{
  D._complete = async()=>'{"status":"diverged","evidence":"我离开山寨。","reason":"人物离场"}';
  const r = await D.judgeNode(node,[{role:"user",content:"我离开山寨。"}],{cfg:{base:"x",key:"k"}});
  assert.equal(r.status,"diverged"); assert.equal(r.ok,false); assert.equal(r.evidence,"我离开山寨。"); D._complete=null;
});

/* plotrun 只验证与导演控制新增的边界，既有状态机由 test_plotrun 覆盖。 */
const WC={directorDefinitions:[{stages:[{id:"s1",title:"第一幕",goal:"守住山寨",nodeIds:["n1"]}],nodes:[Object.assign({},node,{execution:"foreground"})],characters:[{id:"a1",name:"甲"}]}]};
const pctx={console,JSON,Math,Date,localStorage:store(),getWorldcard:()=>WC}; vm.createContext(pctx);
vm.runInContext(fs.readFileSync(WWW+"/rp/director.js","utf8"),pctx);
vm.runInContext(fs.readFileSync(WWW+"/rp/plotbranch.js","utf8"),pctx);
vm.runInContext(fs.readFileSync(WWW+"/rp/plotrun.js","utf8"),pctx);
const P=pctx.RP_PLOTRUN, realDirector=pctx.RP_DIRECTOR;
(async()=>{
  await (async()=>{
    const st=P.start("w","s1");
    st.worldTick={events:{sealed:{status:"canon"}},actors:{a1:{knowledge:{main:1},relations:{trust:2}}}}; P.save(st);
    pctx.RP_DIRECTOR={judgeNode:async()=>({ok:false,status:"diverged",diverged:true,evidence:"我绕开山寨。",source:"player",reason:"绕开冲突"})};
    let r=await P.judgeAdvance(st,"n1",[{role:"user",content:"我绕开山寨。"}],{cfg:{base:"x",key:"k"}});
    assert.equal(r.status,"diverged"); assert.equal(r.disposition,"soft_pull"); assert.equal(st.directorLedger.length,1);
    r=await P.judgeAdvance(st,"n1",[{role:"user",content:"我绕开山寨。"}],{cfg:{base:"x",key:"k"}});
    assert.equal(r.disposition,"choice_card"); assert.equal(r.recoveryCard.options.length,2);
    assert.ok(P.directorBlock(st).includes("软拉回") && P.directorBlock(st).includes("主线锚点"));
    pctx.RP_DIRECTOR={judgeNode:async()=>({ok:false,status:"aside",aside:true,evidence:"我先闲逛。",source:"player",reason:"explicit_aside"})};
    const before=(st.directorLedger||[]).length;
    r=await P.judgeAdvance(st,"n1",[{role:"user",content:"我先闲逛。"}],{cfg:{base:"x",key:"k"}});
    assert.equal(r.status,"aside"); assert.equal(r.ok,false); assert.equal((st.directorLedger||[]).length,before+1); assert.equal(st.directorLedger.at(-1).counted,false);
    st.worldTick.actors.a1.knowledge.side=1; st.worldTick.events.sealed.status="invalidated";
    pctx.RP_DIRECTOR={judgeNode:async()=>({ok:false,status:"return_main",returnMain:true,evidence:"我回到主线。",source:"player",reason:"explicit_return_main"})};
    r=await P.judgeAdvance(st,"n1",[{role:"user",content:"我回到主线。"}],{cfg:{base:"x",key:"k"}});
    assert.equal(r.status,"return_main"); assert.equal(st.directorTrack.mode,"main"); assert.equal(st.worldTick.events.sealed.status,"canon"); assert.equal(st.worldTick.actors.a1.knowledge.side,1);
    pctx.RP_DIRECTOR={judgeNode:async()=>({ok:false,status:"not_achieved",evidence:"",source:"assistant",reason:"未完成"})};
    r=await P.judgeAdvance(st,"n1",[{role:"user",content:"我只是问问。"}],{cfg:{base:"x",key:"k"}});
    assert.equal(r.status,"blocked"); assert.equal(r.diverged,undefined); assert.equal(st.divergenceRounds.n1,undefined);
    vm.runInContext(fs.readFileSync(WWW+"/rp/narrative_ledger.js","utf8"),pctx);
    pctx.RP_DIRECTOR=realDirector;
    r=await P.judgeAdvance(st,"n1",[{role:"user",content:"改命"}],{cfg:{base:"x",key:"k"}});
    assert.equal(st.severityState.byNode.n1.branch_confirmed,true);
    if(r.ok) P.completeNode(st,st.currentNodeId,"改命");
    assert.ok(!st.completedNodeIds.includes("n1"),"改命不能完成原正史节点");
    assert.equal(r.status,"branch"); assert.equal(r.ok,true); assert.equal(r.counted,false); assert.equal(st.branch.active,true); assert.ok(st.branch.invalidatedEventIds.indexOf("n1")>=0);
    console.log("ok - plotrun divergence ledger / aside / pullback / branch"); pass++;
  })();
  console.log("\nscout6_director: "+pass+" pass, "+fail+" fail"); process.exit(fail?1:0);
})().catch(e=>{console.error("FAIL - async: "+e.stack);process.exit(1);});
