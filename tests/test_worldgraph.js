/* 原著线 P1-h · 事件隐式因果链与世界失效同步分支/幕间回归（纯 Node，无依赖、无网络）。
 * 覆盖：enrichEventGraph 同幕同 actor 链/保留原依赖/已有同幕依赖不补/不跨幕/无 actor 不补/
 * 防环/坏输入/不可变；李逵 e707→e709→e711→e720（e709 原依赖 event-e366）；
 * worldtick 知识→规避→下游传播；runWorldTick 同步 branch active/brokenAnchors/传播/幂等；
 * buildRippleBrief 无显式事件图时从 worldTick 合成 cue（含 e707，1–3 条）；canon 不激活。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const WT = require(path.join(WWW, "rp", "worldtick.js"));
const PB = require(path.join(WWW, "rp", "plotbranch.js"));

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? (" :: " + extra) : ""); }
}
const json = v => JSON.stringify(v);
function byId(list, id){
  for(const e of list || []) if(e && e.id === id) return e;
  return null;
}

/* ---------- 1. enrichEventGraph 纯函数 ---------- */
{
  t("RP_WORLDTICK.enrichEventGraph 已导出",
    typeof WT.enrichEventGraph === "function");

  const EVENTS = [
    { id:"e707", stageId:"stage-11", title:"李逵背娘夜过沂岭", actorIds:["actor-李逵"], dependsOn:[] },
    { id:"e709", stageId:"stage-11", title:"李逵杀四虎", actorIds:["actor-李逵"], dependsOn:["event-e366"] },
    { id:"e711", stageId:"stage-11", title:"猎户抬虎", actorIds:["actor-李逵"], dependsOn:[] },
    { id:"e720", stageId:"stage-11", title:"回山诉苦", actorIds:["actor-宋江", "actor-李逵"], dependsOn:[] }
  ];
  const before = json(EVENTS);
  const out = WT.enrichEventGraph(EVENTS);
  t("同幕同 actor 按顺序形成 e707→e709→e711→e720 链且 e709 保留 event-e366",
    byId(out, "e707").dependsOn.length === 0
    && byId(out, "e709").dependsOn.includes("event-e366")
    && byId(out, "e709").dependsOn.includes("e707")
    && byId(out, "e711").dependsOn.includes("e709")
    && byId(out, "e720").dependsOn.includes("e711"));
  t("enrichEventGraph 不修改原数组/对象（返回新事件对象）",
    json(EVENTS) === before && out !== EVENTS && out[0] !== EVENTS[0]
    && out[1].dependsOn !== EVENTS[1].dependsOn);

  const nearest = WT.enrichEventGraph([
    { id:"n1", stageId:"s", actorIds:["a"], dependsOn:[] },
    { id:"n2", stageId:"s", actorIds:["b"], dependsOn:[] },
    { id:"n3", stageId:"s", actorIds:["a", "c"], dependsOn:[] },
    { id:"n4", stageId:"s", actorIds:["a"], dependsOn:[] }
  ]);
  t("最近一个同 actor 前置事件（跳过不同 actor 的 n2）",
    byId(nearest, "n3").dependsOn.includes("n1")
    && byId(nearest, "n4").dependsOn.includes("n3")
    && byId(nearest, "n2").dependsOn.length === 0);

  const sameStageDep = WT.enrichEventGraph([
    { id:"s0", stageId:"s", actorIds:["x"], dependsOn:[] },
    { id:"s1", stageId:"s", actorIds:["a"], dependsOn:["s0"] },
    { id:"s2", stageId:"s", actorIds:["a"], dependsOn:["s0"] }
  ]);
  t("已有同幕依赖不补（s2 保留 s0，不追加 s1）",
    json(byId(sameStageDep, "s2").dependsOn) === json(["s0"]));

  const cross = [
    { id:"x0", stageId:"other", actorIds:["o"], dependsOn:[] },
    { id:"b1", stageId:"s", actorIds:["a"], dependsOn:[] },
    { id:"b2", stageId:"s", actorIds:["a"], dependsOn:["x0"] }
  ];
  const crossDefault = WT.enrichEventGraph(cross);
  const crossStrict = WT.enrichEventGraph(cross, { strict:true });
  t("跨幕依赖默认保留并补同幕边；strict 不补非空 dependsOn",
    json(byId(crossDefault, "b2").dependsOn) === json(["x0", "b1"])
    && json(byId(crossStrict, "b2").dependsOn) === json(["x0"]));

  const stageSep = WT.enrichEventGraph([
    { id:"m1", stageId:"s1", actorIds:["a"], dependsOn:[] },
    { id:"m2", stageId:"s2", actorIds:["a"], dependsOn:[] }
  ]);
  t("不同幕不跨", byId(stageSep, "m2").dependsOn.length === 0);

  const noActor = WT.enrichEventGraph([
    { id:"z1", stageId:"s", actorIds:["a"], dependsOn:[] },
    { id:"z2", stageId:"s", actorIds:[], dependsOn:[] }
  ]);
  t("无 actor 不补", byId(noActor, "z2").dependsOn.length === 0);

  const cyc = WT.enrichEventGraph([
    { id:"c1", stageId:"s", actorIds:["a"], dependsOn:["c2"] },
    { id:"c2", stageId:"s", actorIds:["a"], dependsOn:[] }
  ]);
  t("加边会成环则跳过", json(byId(cyc, "c2").dependsOn) === json([])
    && json(byId(cyc, "c1").dependsOn) === json(["c2"]));

  const badSrc = [
    { id:"k1", stageId:"s", actorIds:["a"], dependsOn:["z", "z"], meta:{ keep:1 } },
    null, 42, "x", { id:"__proto__", stageId:"s", actorIds:["a"] },
    { id:"k2", stageId:"s", actorIds:["a"], dependsOn:["z", "z"] }
  ];
  const badBefore = json(badSrc);
  let badOk = true, badOut = [];
  try{
    badOut = WT.enrichEventGraph(badSrc);
    WT.enrichEventGraph(null);
    WT.enrichEventGraph("x");
    WT.enrichEventGraph([undefined, {}, { id:"" }]);
  }catch(e){ badOk = false; }
  t("坏输入不抛且去重保留原依赖；原输入不变",
    badOk && badOut.length === 2
    && json(byId(badOut, "k1").dependsOn) === json(["z"])
    && json(byId(badOut, "k2").dependsOn) === json(["z", "k1"])
    && byId(badOut, "k1").meta && byId(badOut, "k1").meta.keep === 1
    && json(badSrc) === badBefore);
}

/* ---------- 2. 李逵 fixture 集成：worldtick → 分支 → 幕间 ---------- */
const NODES = [
  { id:"event-e366", stageId:"stage-05", title:"武松打虎", intent:"武松景阳冈打虎。",
    actorIds:["actor-武松"], execution:"background", conditions:[], dependsOn:[], constraints:[] },
  { id:"e707", stageId:"stage-11", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
    actorIds:["actor-李逵"], execution:"foreground", conditions:[], dependsOn:[], constraints:[] },
  { id:"e709", stageId:"stage-11", title:"李逵杀四虎", intent:"李逵怒杀四虎。",
    actorIds:["actor-李逵"], execution:"background", conditions:[], dependsOn:["event-e366"], constraints:[] },
  { id:"e711", stageId:"stage-11", title:"猎户抬虎", intent:"猎户将虎抬下山。",
    actorIds:["actor-李逵"], execution:"background", conditions:[], dependsOn:[], constraints:[] },
  { id:"e720", stageId:"stage-11", title:"回山诉苦", intent:"李逵回山诉说遭遇。",
    actorIds:["actor-宋江", "actor-李逵"], execution:"background", conditions:[], dependsOn:[], constraints:[] }
];
const WC = {
  name: "水浒传世界图测试",
  directorDefinitions: [{
    title: "水浒传",
    stages: [
      { id:"stage-11", title:"第十一幕", description:"李逵回乡。", nodeIds:["e707", "e709", "e711", "e720"], completion:false },
      { id:"stage-05", title:"第五幕", description:"武松打虎。", nodeIds:["event-e366"], completion:false }
    ],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n, { dependsOn:n.dependsOn.slice(), actorIds:n.actorIds.slice() })),
    characters: [
      { id:"actor-李逵", name:"李逵" },
      { id:"actor-宋江", name:"宋江" },
      { id:"actor-晁盖", name:"晁盖" },
      { id:"actor-武松", name:"武松" }
    ],
    coverage: { complete:true, gaps:[] }
  }]
};
function mkStore(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
}
function mkPureCtx(){
  const ls = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, localStorage: ls,
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/worldtick.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  const ev = s => vm.runInContext(s, ctx);
  return { ctx, ls, ev, T: ev("RP_TRAVERSE"), P: ev("RP_PLOTRUN"), W: ev("RP_WORLDTICK") };
}
function mkTrav(T, P, directorMode){
  const st = P.start("r1", "stage-11");
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: st.id, directorMode: directorMode || "rewrite" });
  T.syncPlotBranch(trav);
  return { st, trav };
}
{
  const { T, P, ls } = mkPureCtx();
  t("RP_TRAVERSE.enrichEventGraph 同样可用且一致",
    typeof T.enrichEventGraph === "function"
    && T.enrichEventGraph(NODES).find(e => e.id === "e709").dependsOn.includes("e707"));
  const { st, trav } = mkTrav(T, P, "rewrite");

  const evs = T.plotEventsFor(P.load(st.id));
  t("plotEventsFor 返回隐式链，且不修改 worldcard 原始 e709 依赖",
    byId(evs, "e709").dependsOn.includes("event-e366")
    && byId(evs, "e709").dependsOn.includes("e707")
    && byId(evs, "e711").dependsOn.includes("e709")
    && byId(evs, "e720").dependsOn.includes("e711")
    && json(WC.directorDefinitions[0].events.find(e => e.id === "e709").dependsOn) === json(["event-e366"]));
  const wevs = T.worldEventsForPlot(P.load(st.id));
  t("worldEventsForPlot 同步保留隐式边",
    byId(wevs, "e709").dependsOn.includes("event-e366")
    && byId(wevs, "e709").dependsOn.includes("e707")
    && byId(wevs, "e711").dependsOn.includes("e709")
    && byId(wevs, "e720").dependsOn.includes("e711"));

  T.syncWorldTick(trav);
  const seeded = P.load(st.id).worldTick;
  t("世界种子事件图含隐式链（e709 保留 event-e366）",
    seeded.events.e709.dependsOn.includes("event-e366")
    && seeded.events.e709.dependsOn.includes("e707")
    && seeded.events.e711.dependsOn.includes("e709")
    && seeded.events.e720.dependsOn.includes("e711"));

  const kres = T.addPlotKnowledge(trav, [{
    actorId:"actor-李逵", factId:"k-tiger", text:"沂岭有虎",
    tags:["yiling_tiger"], source:"traveler"
  }], { days:1 });
  t("知识→tick：e707 at_risk，下游暂未失效，分支未激活",
    kres.ok && kres.world.events.e707.status === "at_risk"
    && kres.world.events.e709.status === "canon"
    && P.load(st.id).branch.active === false);

  const avoidText = "李逵决定避开沂岭，另寻安顿，不再夜过沂岭。";
  const tickRes = T.runWorldTick(trav, { days:0, avoidText:avoidText });
  const wAfter = P.load(st.id).worldTick;
  t("规避→e707 invalidated，沿隐式链传播 e709/e711/e720，e366 仍 canon",
    tickRes.ok && wAfter.events.e707.status === "invalidated"
    && wAfter.events.e709.status === "invalidated"
    && wAfter.events.e711.status === "invalidated"
    && wAfter.events.e720.status === "invalidated"
    && wAfter.events["event-e366"].status === "canon");
  const rep = tickRes.report || P.load(st.id).worldTick && WT.reportState(wAfter);
  const changedIds = (rep.changedEvents || []).map(x => x.id);
  const e707chg = (rep.changedEvents || []).find(x => x.id === "e707");
  t("报告写清因人物获知风险并规避事件失效，且 e709/e711/e720 出现在 changedEvents",
    e707chg && /因人物获知风险并规避，事件失效/.test(e707chg.reason)
    && ["e707", "e709", "e711", "e720"].every(id => changedIds.includes(id)));

  const stAfter = P.load(st.id);
  const anchors = stAfter.branch.brokenAnchors || [];
  const invIds = stAfter.branch.invalidatedEventIds || [];
  t("runWorldTick 同步 branch active + brokenAnchors 含 e707 + 下游传播",
    stAfter.branch.active === true
    && anchors.some(a => a.kind === "event_prevented" && a.refId === "e707")
    && !anchors.some(a => a.kind === "event_prevented" && a.refId === "e709")
    && ["e707", "e709", "e711", "e720"].every(id => invIds.includes(id))
    && invIds.indexOf("event-e366") < 0
    && JSON.parse(ls.getItem("nd_plotrun_" + st.id)).branch.active === true);

  const brief = PB.buildRippleBrief(stAfter);
  t("buildRippleBrief 无显式事件图时从 worldTick 合成 active cue 1–3 含 e707",
    brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.cues.some(c => c.eventId === "e707")
    && brief.totalInvalidated === 4
    && brief.cues.some(c => /因人物获知风险并规避，事件失效/.test(c.reason || "")));
  const brief2 = PB.buildRippleBrief(stAfter, T.plotEventsFor(stAfter));
  t("显式事件图同样 active=true 且 cue 含 e707（最多 3）",
    brief2.active === true && brief2.cues.length >= 1 && brief2.cues.length <= 3
    && brief2.cues.some(c => c.eventId === "e707"));

  const anchorsBefore = json(stAfter.branch.brokenAnchors);
  const again = T.runWorldTick(trav, { days:1, avoidText:avoidText });
  const stAgain = P.load(st.id);
  t("重复 tick 不重复断点且不新增 anchor",
    again.ok && json(stAgain.branch.brokenAnchors) === anchorsBefore
    && stAgain.branch.brokenAnchors.length === anchors.length
    && again.branchSync && again.branchSync.attempted === false);

  const many = { branch:{ active:false, invalidatedEventIds:[] }, worldTick:{ events:{} } };
  for(let i = 0; i < 500; i++){
    many.worldTick.events["x" + i] = { id:"x" + i, status:"invalidated", title:"事件" + i, dependsOn:[] };
  }
  const bMany = PB.buildRippleBrief(many);
  t("无显式事件图时 500 条 worldTick 失效也只取 1–3 条",
    bMany.active === true && bMany.cues.length >= 1 && bMany.cues.length <= 3
    && bMany.totalInvalidated === 500);
}

/* ---------- 3. 原著档 canon 不从此路径激活分支/不改事件 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "canon");
  T.addPlotKnowledge(trav, [{
    actorId:"actor-李逵", factId:"k-tiger", text:"沂岭有虎",
    tags:["yiling_tiger"], source:"traveler"
  }], { days:1 });
  const res = T.runWorldTick(trav, { days:1, avoidText:"李逵决定避开沂岭，另寻安顿，不再夜过沂岭。" });
  const stC = P.load(st.id);
  const briefC = PB.buildRippleBrief(stC);
  t("canon 不激活分支、不产生 invalidated/断点/幕间",
    res.ok && stC.branch.active === false
    && stC.branch.brokenAnchors.length === 0
    && stC.branch.invalidatedEventIds.length === 0
    && stC.worldTick.events.e707.status === "canon"
    && stC.worldTick.events.e709.status === "canon"
    && stC.worldTick.events.e711.status === "canon"
    && stC.worldTick.events.e720.status === "canon"
    && briefC.active === false && briefC.cues.length === 0);
}

console.log("worldgraph: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
