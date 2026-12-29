const assert = require("assert");
const fs = require("fs");
const path = require("path");
const html = fs.readFileSync(path.join(__dirname, "../www/index.html"), "utf8");
const startup = fs.readFileSync(path.join(__dirname, "../www/startup.js"), "utf8");
assert(/rp\/ending_anchor\.js/.test(html));
assert(/rp\/ending_judge\.js/.test(html));
assert(/<!-- STARTUP-SOURCES[\s\S]*<script src="rp\/ending_judge\.js"><\/script>[\s\S]*END-STARTUP-SOURCES -->/.test(html));
assert(/\/\* STARTUP: rp\/ending_judge\.js \*\//.test(startup));
const A = require("../www/rp/ending_anchor.js");
global.RP_ENDING_ANCHOR = A;
const J = require("../www/rp/ending_judge.js");

const state = {completedNodeIds:["n1"], flags:{ready:true}};
const anchors = [
  {id:"far", conditions:{hardAll:[{type:"node", nodeId:"missing"}], soft:[{type:"text", text:"promise"}]}},
  {id:"near", priority:4, conditions:{hardAll:[{type:"node", nodeId:"n1"}], soft:[{type:"text", text:"promise"}]}}
];
const text = "她记得那句 promise，也决定继续同行。";
const proposal = {findings:[{conditionIndex:0, supported:true, evidence:"那句 promise", contextValid:true}]};

async function main(){
  let calls=0;
  const opts={hash:"h1", judge:async()=>{calls++;return proposal;}, confirm:async()=>({confirmed:true, findings:proposal.findings})};
  const first=await J.judgeNear(anchors,state,text,opts);
  assert.strictEqual(first.status,"qualified");
  assert.strictEqual(first.anchorId,"near");
  assert.strictEqual(first.findings[0].evidence,"那句 promise");
  assert.strictEqual(calls,1);
  const duplicate=await J.judgeNear(anchors,state,text,opts);
  assert.strictEqual(duplicate.status,"qualified");
  assert.strictEqual(calls,1);

  calls=0;
  const far=await J.judgeNear([anchors[0]],state,text,{hash:"far",judge:async()=>{calls++;return proposal;},confirm:async()=>({confirmed:true,findings:proposal.findings})});
  assert.strictEqual(far.reason,"no-near-anchor");
  assert.strictEqual(calls,0);
  const retriedNear=await J.judgeNear([anchors[1]],state,text,{hash:"far",judge:async()=>{calls++;return proposal;},confirm:async()=>({confirmed:true,findings:proposal.findings})});
  assert.strictEqual(retriedNear.status,"qualified");
  assert.strictEqual(calls,1);

  const bad=await J.judgeNear([anchors[1]],state,text,{hash:"bad",judge:async()=>({findings:[{conditionIndex:0,supported:true,evidence:"她决定同行",contextValid:true}]}),confirm:async()=>({confirmed:true,findings:proposal.findings})});
  assert.notStrictEqual(bad.status,"qualified");
  const disagree=await J.judgeNear([anchors[1]],state,text,{hash:"disagree",judge:async()=>proposal,confirm:async()=>({confirmed:false,findings:proposal.findings})});
  assert.notStrictEqual(disagree.status,"qualified");

  let release;
  const pending=J.judgeNear([anchors[1]],state,text,{hash:"race",version:7,getVersion:()=>8,judge:()=>new Promise(r=>{release=r;})});
  await Promise.resolve(); release(proposal);
  const raced=await pending;
  assert.strictEqual(raced.reason,"stale-state");

  let confirmRelease;
  let confirmVersion=11;
  const confirming=J.judgeNear([anchors[1]],state,text,{hash:"confirm-race",version:11,getVersion:()=>confirmVersion,judge:async()=>proposal,confirm:()=>new Promise(r=>{confirmRelease=r;})});
  await Promise.resolve();
  await Promise.resolve();
  confirmVersion=12;
  confirmRelease({confirmed:true,findings:proposal.findings});
  const confirmRaced=await confirming;
  assert.strictEqual(confirmRaced.reason,"stale-state");

  let roundCalls=0;
  const roundOpts={roundKey:"round-1",judge:async()=>{roundCalls++;return proposal;},confirm:async()=>({confirmed:true,findings:proposal.findings})};
  const roundFirst=await J.judgeNear([anchors[1]],state,text,{...roundOpts,hash:"round-h1"});
  const roundSecond=await J.judgeNear([anchors[1]],state,text,{...roundOpts,hash:"round-h2"});
  assert.strictEqual(roundFirst.status,"qualified");
  assert.strictEqual(roundSecond.status,"qualified");
  assert.strictEqual(roundCalls,1);
  const different=[{...anchors[1],conditions:{...anchors[1].conditions,soft:[{type:'text',text:'different'}]}}];
  await J.judgeNear(different,state,text,roundOpts);
  await J.judgeNear(anchors,state,text+' 新证据',roundOpts);
  await J.judgeNear(anchors,state,text,{...roundOpts,version:2});
  assert.strictEqual(roundCalls,4);

  for(const fault of ['judge','confirm','stale-judge','stale-confirm']){
    let version=1, calls=0, confirms=0, broken=true;
    const retry={version:1,getVersion:()=>version,roundKey:fault,
      judge:async()=>{calls++; if(broken && fault==='judge') throw Error(); if(broken && fault==='stale-judge') version++; return proposal;},
      confirm:async()=>{confirms++; if(broken && fault==='confirm') throw Error(); if(broken && fault==='stale-confirm') version++; return {confirmed:true,findings:proposal.findings};}};
    assert.notStrictEqual((await J.judgeNear(anchors,state,text,retry)).status,'qualified');
    version=1; broken=false;
    assert.strictEqual((await J.judgeNear(anchors,state,text,retry)).status,'qualified',fault);
    assert.strictEqual(calls,2); assert.ok(confirms>=1);
  }
  let concurrentCalls=0, concurrentConfirms=0;
  const shared={roundKey:'shared',judge:async()=>{concurrentCalls++;return proposal;},confirm:async()=>{concurrentConfirms++;return {confirmed:true,findings:proposal.findings};}};
  const both=await Promise.all([J.judgeNear(anchors,state,text,shared),J.judgeNear(anchors,state,text,shared)]);
  assert.ok(both.every(x=>x.status==='qualified')); assert.strictEqual(concurrentCalls,1); assert.strictEqual(concurrentConfirms,1);

  const mutableState = {completedNodeIds:["n1"], flags:{ready:true}};
  let stateRelease;
  const stateRace = J.judgeNear([anchors[1]],mutableState,text,{hash:"state-race",judge:()=>new Promise(r=>{stateRelease=r;}),confirm:async()=>({confirmed:true,findings:proposal.findings})});
  await Promise.resolve();
  mutableState.flags.ready = false;
  stateRelease(proposal);
  const stateRaced = await stateRace;
  assert.strictEqual(stateRaced.reason,"stale-state");
  const late={...shared,roundKey:'timeout',timeoutMs:5,judge:()=>new Promise(()=>{})};
  assert.strictEqual((await J.judgeNear(anchors,state,text,late)).reason,'timeout');
  assert.strictEqual((await J.judgeNear(anchors,state,text,{...late,judge:shared.judge})).status,'qualified');
  console.log("ending_judge: 17 pass");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
