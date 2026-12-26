const assert = require("assert");
const fs = require("fs");
const html = fs.readFileSync(require("path").join(__dirname, "../www/index.html"), "utf8");
assert(/rp\/ending_anchor\.js/.test(html));
assert(/rp\/ending_judge\.js/.test(html));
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
  assert.strictEqual(duplicate.reason,"duplicate-hash");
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
  console.log("ending_judge: 8 pass");
}
main().catch(e=>{console.error(e);process.exitCode=1;});
