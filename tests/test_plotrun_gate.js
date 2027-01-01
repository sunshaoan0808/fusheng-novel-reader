const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (name, fn) => { try { const r = fn(); if (r === false) throw new Error("returned false"); pass++; console.log("ok - " + name); } catch (e) { fail++; console.log("FAIL - " + name + " :: " + (e && e.stack || e)); } };
function mkStore(){ const m = {}; return { getItem:k=>(k in m?m[k]:null), setItem:(k,v)=>{m[k]=String(v);}, removeItem:k=>{delete m[k];}, clear:()=>{for(const k in m)delete m[k];}, key:i=>Object.keys(m)[i]||null, get length(){return Object.keys(m).length;} }; }
const WC = {
  name: "硬门槛测试",
  directorDefinitions: [{
    title: "硬门槛蓝图",
    stages: [{ id:"s0", title:"第一幕", description:"", nodeIds:["e0","e1"] }],
    nodes: [
      { id:"e0", stageId:"s0", title:"求她答应", intent:"她尚未信任你。", actorIds:["actor-甲"],
        execution:"foreground", conditions:[], dependsOn:[], constraints:[], sourceRefs:[],
        gate:{ label:"她的信任", requirements:[{type:"favor",actor:"甲",min:60}] } },
      { id:"e1", stageId:"s0", title:"出示证据", intent:"要有证据。", actorIds:["actor-甲"],
        execution:"background", conditions:[], dependsOn:["e0"], constraints:[], sourceRefs:[],
        gate:{ label:"证据门槛", requirements:[{type:"flag",key:"evidence_seen"},{type:"node",id:"e0"}] } }
    ],
    characters: [{ id:"actor-甲", name:"甲", aliases:[] }]
  }]
};
function mkCtx(favorInit){
  const ls = mkStore(), ctx = { console, JSON, Math, Date, localStorage: ls, getWorldcard:()=>WC };
  ctx.RP_WIRING = { favorOf: (runId, name)=> (name === "甲" ? favorInit : 0) };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
  return { ctx, P: ctx.RP_PLOTRUN, ls, setFavor: v => { ctx.RP_WIRING.favorOf = (r,n)=> (n === "甲" ? v : 0); } };
}
t("硬门槛未满足：canAdvance blocked，反复等待也不会被死锁保险放行", ()=>{
  const { P } = mkCtx(0); const st = P.start("r", "s0"); assert.strictEqual(st.currentNodeId, "e0");
  for (let i=0;i<6;i++){ const r = P.canAdvance(st, "e0", "我劝她答应我", {fromOption:true}); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, "gate"); assert.ok(r.missing.join(" ").includes("甲好感 0/60")); }
  assert.strictEqual((st.completedNodeIds||[]).length, 0); assert.strictEqual(st.currentNodeId, "e0");
});
t("硬门槛未满足：completeNode 拒绝推进", ()=>{
  const { P } = mkCtx(0); const st = P.start("r", "s0"); P.completeNode(st, "e0", "答应");
  assert.strictEqual((st.completedNodeIds||[]).length, 0); assert.strictEqual(st.currentNodeId, "e0");
});
t("硬门槛未满足：directorBlock 注入剧情硬门槛 + 关系硬门槛", ()=>{
  const { P } = mkCtx(0); const st = P.start("r", "s0"); const blk = P.directorBlock(st);
  assert.ok(blk.includes("剧情硬门槛·未解锁")); assert.ok(blk.includes("甲好感 0/60"));
  assert.ok(blk.includes("关系硬门槛·必须遵守")); assert.ok(blk.includes("疏远")); assert.ok(blk.includes("绝不接受"));
  assert.ok(blk.includes("玩家台词") || blk.includes("不认玩家"));
});
t("好感达标后：canAdvance 放行并推进；下一节点 flag 门槛仍需证据", ()=>{
  const { P, setFavor } = mkCtx(0); const st = P.start("r", "s0"); setFavor(60);
  let r = P.canAdvance(st, "e0", "我劝她", {fromOption:true}); assert.strictEqual(r.ok, true);
  P.completeNode(st, "e0", "同意"); assert.strictEqual(st.currentNodeId, "e1");
  r = P.canAdvance(st, "e1", "继续"); assert.strictEqual(r.ok, false); assert.strictEqual(r.reason, "gate");
  assert.ok(r.missing.join(" ").includes("evidence_seen"));
  P.markFlag(st, "evidence_seen", true);
  r = P.canAdvance(st, "e1", "继续"); assert.strictEqual(r.ok, true);
  P.completeNode(st, "e1"); assert.strictEqual(P.isFinished(st), true);
});
t("关系门槛文案随好感档位变化", ()=>{
  const { P, ctx, setFavor } = mkCtx(0); const st = P.start("r", "s0");
  let r = P.relationGate("r", "甲"); assert.strictEqual(r.favor, 0); assert.strictEqual(r.level, "疏远"); assert.strictEqual(r.locked, true);
  setFavor(40); r = P.relationGate("r", "甲"); assert.strictEqual(r.level, "友善"); assert.strictEqual(r.locked, true);
  setFavor(60); r = P.relationGate("r", "甲"); assert.strictEqual(r.level, "亲近"); assert.strictEqual(r.locked, false);
  setFavor(80); r = P.relationGate("r", "甲"); assert.strictEqual(r.level, "倾心");
  const p = P.relationGatePrompt(st, P.nodeById("r", "e0")); assert.ok(p.includes("倾心"));
});
t("RP_WIRING 未加载时不伪造关系门槛并保持旧行为", ()=>{
  const ls = mkStore(), ctx = { console, JSON, Math, Date, localStorage: ls, getWorldcard:()=>WC };
  vm.createContext(ctx); vm.runInContext(fs.readFileSync(WWW + "/rp/plotrun.js", "utf8"), ctx);
  const P = ctx.RP_PLOTRUN, st = P.start("r", "s0");
  assert.strictEqual(P.relationGate("r", "甲"), null);
  const r = P.canAdvance(st, "e0", "我劝她答应", {fromOption:true});
  assert.strictEqual(r.ok, false); /* 节点 favor 门槛读不到好感按 0 处理 */
});
if (fail) { console.log(fail + " failed, " + pass + " passed"); process.exit(1); }
console.log(pass + " pass, 0 fail");
