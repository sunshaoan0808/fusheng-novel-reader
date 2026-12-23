/* 原著线 P1-q · 世界行动失效传播限跳回归（纯 Node，无依赖、无网络）。
 * 覆盖：大事件图（100+ 显式+隐式因果边）行动通过后 branch inv≤8、深度内 inv、
 * 深度外 at_risk/canon、无 500；重复 apply 幂等；recordBranchBreak bounded
 * maxDepth/maxInvalidated 边界/0/坏 opts/环/原型污染；旧手动路径全量兼容；
 * 世界日志/报告/ripple cues≤3 且 totalInvalidated 受限。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const PB = require(path.join(WWW, "rp", "plotbranch.js"));

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? (" :: " + extra) : ""); }
}
const json = v => JSON.stringify(v);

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

/* 大 fixture：e707 根；a000/a001/a002 同角色隐式链（无显式 dependsOn）；
 * e708→e709→e711→e720 显式链；f000..f119 为 e707 的 120 个直接下游；
 * c000..c119 为 e708 之后的 120 级长链。共 250+ 事件。 */
function bigNodes(){
  const A = "actor-李逵";
  const out = [
    { id:"e707", stageId:"stage-00", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
      actorIds:[A], dependsOn:[] },
    { id:"a000", stageId:"stage-00", title:"隐式下游一", intent:"同幕同角色隐式边一跳。",
      actorIds:[A], dependsOn:[] },
    { id:"a001", stageId:"stage-00", title:"隐式下游二", intent:"同幕同角色隐式边二跳。",
      actorIds:[A], dependsOn:[] },
    { id:"a002", stageId:"stage-00", title:"隐式下游三", intent:"同幕同角色隐式边三跳。",
      actorIds:[A], dependsOn:[] },
    { id:"e708", stageId:"stage-00", title:"老母沂岭遇虎", intent:"老母在沂岭被虎所害。",
      actorIds:[A], dependsOn:["e707"] },
    { id:"e709", stageId:"stage-00", title:"李逵杀四虎", intent:"李逵怒杀四虎。",
      actorIds:[A], dependsOn:["e708"] },
    { id:"e711", stageId:"stage-00", title:"猎户抬虎", intent:"猎户将虎抬下山。",
      actorIds:[], dependsOn:["e709"] },
    { id:"e720", stageId:"stage-00", title:"回山诉苦", intent:"李逵回山诉说遭遇。",
      actorIds:[A], dependsOn:["e711"] }
  ];
  for(let i = 0; i < 120; i++){
    out.push({ id:"f" + String(i).padStart(3, "0"), stageId:"stage-00",
      title:"枝叶" + i, intent:"e707 的直接下游枝叶" + i + "。", actorIds:[], dependsOn:["e707"] });
  }
  for(let i = 0; i < 120; i++){
    out.push({ id:"c" + String(i).padStart(3, "0"), stageId:"stage-00",
      title:"长链" + i, intent:"长链第" + i + "级。", actorIds:[],
      dependsOn:[i === 0 ? "e708" : ("c" + String(i - 1).padStart(3, "0"))] });
  }
  return out;
}
function mkCtx(nodes, characters){
  const ls = mkStore();
  const WC = {
    name: "测试世界",
    directorDefinitions: [{
      title: "测试蓝图",
      stages: [{ id:"stage-00", title:"第一幕", description:"测试。", nodeIds:nodes.map(n => n.id), completion:false }],
      nodes: nodes,
      events: nodes.map(n => Object.assign({}, n)),
      characters: characters || [{ id:"actor-李逵", name:"李逵" }, { id:"actor-其他", name:"其他人物" }],
      coverage: { complete:true, gaps:[] }
    }]
  };
  const ctx = { console, JSON, Math, Date, Promise, localStorage: ls,
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js",
    "rp/worldtick.js", "rp/worldrules.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  const ev = s => vm.runInContext(s, ctx);
  return { ctx, ls, ev, T: ev("RP_TRAVERSE"), P: ev("RP_PLOTRUN"), W: ev("RP_WORLDTICK") };
}
function mkTrav(T, P, directorMode){
  const st = P.start("r1", "stage-00");
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: st.id, directorMode: directorMode || "rewrite" });
  T.syncPlotBranch(trav);
  T.syncWorldTick(trav);
  return { st, trav };
}
function addTiger(T, trav, conf){
  return T.addPlotKnowledge(trav, [{
    actorId:"actor-李逵", factId:"k-yiling-tiger", text:"沂岭有虎",
    tags:["yiling_tiger"], source:"traveler", confidence: conf === undefined ? 0.9 : conf
  }], {});
}
function goodAction(over){
  return Object.assign({
    type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true
  }, over || {});
}
function invCount(st){
  return Object.values((st && st.worldTick && st.worldTick.events) || {})
    .filter(e => e && e.status === "invalidated").length;
}
function stateCore(st){
  return json({
    events: Object.keys(st.worldTick.events).sort().map(id => ({
      id, status: st.worldTick.events[id].status
    })),
    inv: (st.branch && st.branch.invalidatedEventIds) || [],
    anchors: (st.branch && st.branch.brokenAnchors) || [],
    active: !!(st.branch && st.branch.active),
    appliedIds: st.worldTick.appliedActionIds || [],
    actionLog: st.worldTick.actionLog || [],
    plotActionLog: st.plotActionLog || []
  });
}
const SMALL = [
  { id:"e0", stageId:"stage-00", title:"初遇", intent:"初遇。", actorIds:["actor-a"], dependsOn:[] },
  { id:"e1", stageId:"stage-00", title:"夜袭", intent:"夜袭。", actorIds:["actor-b"], dependsOn:["e0"] },
  { id:"e2", stageId:"stage-00", title:"庆功", intent:"庆功。", actorIds:[], dependsOn:["e1"] },
  { id:"e3", stageId:"stage-00", title:"终局", intent:"终局。", actorIds:["actor-b"], dependsOn:["e2"] }
];

/* ---------- 1. 大图行动路径：限跳≤8、深度外不 invalidated、幂等、ripple/日志 ---------- */
{
  const { T, P, W } = mkCtx(bigNodes());
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav, 0.9);
  const app = T.applyPlotActionCandidate(trav, goodAction(), { source:"manual" }, {});
  const s1 = P.load(st.id);
  const ev = s1.worldTick.events;
  const invIds = s1.branch.invalidatedEventIds || [];
  t("大图行动通过：branch inv≤8、world inv≤8，无 500 全量失效",
    app.ok && app.accepted && app.applied && !app.duplicate
    && s1.branch.active === true && s1.branch.state === "branch"
    && invIds.length <= 8 && invIds.length >= 1
    && invCount(s1) <= 8 && invCount(s1) === invIds.length
    && Object.keys(ev).length >= 240,
    json({ app: app.reasonCode, invLen: invIds.length, invCount: invCount(s1), total: Object.keys(ev).length }));
  t("大图深度内 invalidated：e707/e708 与隐式边 a000；总数不超限",
    ev.e707.status === "invalidated" && ev.e708.status === "invalidated"
    && ev.a000.status === "invalidated"
    && invIds.indexOf("e707") >= 0 && invIds.indexOf("e708") >= 0
    && invIds.indexOf("a000") >= 0
    && invIds.length <= 8,
    json({ statuses: { e707: ev.e707.status, e708: ev.e708.status, a000: ev.a000.status }, invIds }));
  t("大图深度外 at_risk/canon：e709/a001 at_risk、e711/e720/a002 canon、枝叶与长链不 invalidated",
    ev.e709.status === "at_risk" && ev.a001.status === "at_risk"
    && ev.e711.status === "canon" && ev.e720.status === "canon"
    && ev.a002.status === "canon"
    && !/^invalidated$/.test(ev.f050.status) && !/^invalidated$/.test(ev.c050.status)
    && ev.f050.status === "at_risk" && ev.c050.status === "canon",
    json({ e709: ev.e709.status, a001: ev.a001.status, e711: ev.e711.status,
      e720: ev.e720.status, a002: ev.a002.status, f050: ev.f050.status, c050: ev.c050.status }));
  t("大图 branch.brokenAnchors 只保留直接断点 e707，不膨胀",
    s1.branch.brokenAnchors.length === 1
    && s1.branch.brokenAnchors[0].kind === "event_prevented"
    && s1.branch.brokenAnchors[0].refId === "e707"
    && s1.branch.brokenAnchors[0].eventIds.length === 1);
  const brief = PB.buildRippleBrief(s1, T.plotEventsFor(s1));
  t("大图 ripple active cues≤3，totalInvalidated≤8 且与受限计数一致",
    brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.totalInvalidated <= 8 && brief.totalInvalidated === invIds.length
    && brief.cues.some(c => c.eventId === "e707"),
    json({ cues: brief.cues.map(c => c.eventId), total: brief.totalInvalidated }));
  const report = W.reportState ? W.reportState(s1.worldTick) : null;
  t("世界报告/日志受限：invalidated≤8、actionLog 仅1条、无重复候选日志",
    invCount(s1) <= 8
    && (s1.worldTick.actionLog || []).length === 1
    && (s1.plotActionLog || []).length === 1
    && (s1.worldTick.log || []).length <= 2
    && report && report.eventsByStatus && report.eventsByStatus.invalidated <= 8,
    json({ actionLog: (s1.worldTick.actionLog || []).length, plotActionLog: (s1.plotActionLog || []).length, logLen: (s1.worldTick.log || []).length, repInv: report && report.eventsByStatus ? report.eventsByStatus.invalidated : null }));
  const snap = stateCore(s1);
  const app2 = T.applyPlotActionCandidate(trav, goodAction(), { source:"manual" }, {});
  const s2 = P.load(st.id);
  t("大图重复 apply 幂等：duplicate、不重复锚点/inv/日志，状态逐字不变",
    app2.ok && app2.accepted && app2.applied === false && app2.duplicate === true
    && snap === stateCore(s2)
    && s2.branch.brokenAnchors.length === 1
    && (s2.worldTick.actionLog || []).length === 1
    && (s2.plotActionLog || []).length === 1
    && (s2.branch.invalidatedEventIds || []).length === invIds.length,
    json({ snap: snap.length, now: stateCore(s2).length }));
  /* 同一轮同时带 plact 与 plbranch 断点：仍走限跳，不回到旧 500 全图传播 */
  {
    const c = mkCtx(bigNodes());
    const m = mkTrav(c.T, c.P, "rewrite");
    addTiger(c.T, m.trav, 0.9);
    const reply = "罢，罢，罢，应下先下岭找王婆家。\n" +
      '<!-- <plact>{"actions":[{"type":"avoid_event","actorId":"actor-李逵","eventId":"e707","requires":{"factId":"k-yiling-tiger","minConfidence":0.6},"timeOk":true}]}</plact> -->\n' +
      '<!-- <plbranch>{"breaks":[{"kind":"event_prevented","refId":"e707","label":"李逵应下借宿","eventIds":["e707"]}]}</plbranch> -->';
    const r = c.ctx.__plotBranchApplyFromReply(reply, m.trav.id, { playerText: "劝李逵借宿" });
    const s3 = c.P.load(m.st.id);
    t("plact+plbranch 同轮：限跳生效、inv≤8、深度外不 invalidated、无重复 anchoring",
      r.recorded >= 1 && s3.branch.active === true
      && s3.branch.invalidatedEventIds.length <= 8
      && invCount(s3) <= 8
      && s3.worldTick.events.e707.status === "invalidated"
      && s3.worldTick.events.e708.status === "invalidated"
      && s3.worldTick.events.e709.status === "at_risk"
      && s3.worldTick.events.e711.status === "canon"
      && s3.worldTick.events.e720.status === "canon"
      && s3.branch.brokenAnchors.length === 1,
      json({ inv: s3.branch.invalidatedEventIds, invCount: invCount(s3),
        e709: s3.worldTick.events.e709.status, e711: s3.worldTick.events.e711.status }));
  }
}

/* ---------- 2. 旧手动记录路径（不传 opts）保留全量传播兼容 ---------- */
{
  const { T, P } = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }, { id:"actor-b", name:"乙" }]);
  const { st, trav } = mkTrav(T, P, "rewrite");
  const r = T.recordBranchBreak(trav, { kind:"event_prevented", refId:"e0", label:"初遇被阻止", eventIds:["e0"] });
  const s = P.load(st.id);
  t("旧手动 recordBranchBreak 不传 opts 保持全量传播兼容（e0..e3 全 invalidated）",
    r.ok && r.recorded === 1 && r.bounded === false
    && s.branch.invalidatedEventIds.length === 4
    && ["e0","e1","e2","e3"].every(id => s.branch.invalidatedEventIds.indexOf(id) >= 0)
    && s.worldTick.events.e3.status === "invalidated"
    && s.branch.brokenAnchors.length === 1);
  t("旧手动路径仍可显式 bounded:false 回退全量兼容",
    (() => {
      const c = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }]);
      const m = mkTrav(c.T, c.P, "rewrite");
      const rr = c.T.recordBranchBreak(m.trav, { kind:"event_prevented", refId:"e0", label:"初遇", eventIds:["e0"] }, { bounded:false });
      const ss = c.P.load(m.st.id);
      return rr.ok && rr.bounded === false && ss.branch.invalidatedEventIds.length === 4;
    })());
}

/* ---------- 3. recordBranchBreak bounded opts 边界/0/坏 opts/环/原型污染/幂等 ---------- */
{
  function boundedCase(over, check){
    const { T, P } = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }, { id:"actor-b", name:"乙" }]);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const payload = over.payload || { kind:"event_prevented", refId:"e0", label:"初遇被阻止", eventIds:["e0"] };
    const r = T.recordBranchBreak(trav, payload, over.opts);
    const s = P.load(st.id);
    return check(r, s, P, st);
  }
  t("bounded 默认 maxDepth=2/maxInvalidated=8：e0/e1 inv、e2 at_risk、e3 canon",
    boundedCase({ opts: { bounded:true } }, (r, s) => {
      const ev = s.worldTick.events;
      return r.ok && r.bounded === true && r.maxDepth === 2 && r.maxInvalidated === 8
        && s.branch.invalidatedEventIds.length === 2
        && ev.e0.status === "invalidated" && ev.e1.status === "invalidated"
        && ev.e2.status === "at_risk" && ev.e3.status === "canon"
        && s.branch.brokenAnchors.length === 1;
    }));
  t("bounded maxDepth=2：显式 opts 不传 bounded 也默认 2/8",
    boundedCase({ opts: { maxDepth:2, maxInvalidated:8 } }, (r, s) =>
      r.bounded === true && s.branch.invalidatedEventIds.length === 2
      && s.worldTick.events.e2.status === "at_risk" && s.worldTick.events.e3.status === "canon"));
  t("bounded maxDepth=0：仅直接断点 invalidated，下游不动不传播",
    boundedCase({ opts: { maxDepth:0, maxInvalidated:8 } }, (r, s) => {
      const ev = s.worldTick.events;
      return r.ok && r.maxDepth === 0
        && s.branch.invalidatedEventIds.length === 1
        && ev.e0.status === "invalidated"
        && ev.e1.status !== "invalidated" && ev.e2.status !== "invalidated" && ev.e3.status !== "invalidated";
    }));
  t("bounded maxDepth=1：根 inv、一跳 at_risk、更深不 invalidated",
    boundedCase({ opts: { maxDepth:1, maxInvalidated:8 } }, (r, s) => {
      const ev = s.worldTick.events;
      return r.maxDepth === 1 && s.branch.invalidatedEventIds.length === 1
        && ev.e0.status === "invalidated" && ev.e1.status === "at_risk"
        && ev.e2.status === "canon" && ev.e3.status === "canon";
    }));
  t("bounded maxInvalidated=1：根 inv、下游降 at_risk，总数≤1",
    boundedCase({ opts: { maxDepth:2, maxInvalidated:1 } }, (r, s) => {
      const ev = s.worldTick.events;
      return s.branch.invalidatedEventIds.length === 1 && invCount(s) <= 1
        && ev.e0.status === "invalidated" && ev.e1.status === "at_risk";
    }));
  t("bounded maxInvalidated=0：零 invalidated，无崩溃且不超限",
    boundedCase({ opts: { maxDepth:2, maxInvalidated:0 } }, (r, s) =>
      r.ok && s.branch.invalidatedEventIds.length === 0 && invCount(s) === 0));
  t("坏 opts（null/字符串/数组/NaN/负值/Infinity/空串）不抛且回退默认/钳制 0",
    (() => {
      const bads = [null, "bad", [], { maxDepth:NaN, maxInvalidated:"x" },
        { maxDepth:-5, maxInvalidated:-1 }, { maxDepth:Infinity, maxInvalidated:1e9 },
        { maxDepth:"", maxInvalidated:"" }, { get maxDepth(){ throw new Error("boom"); } }];
      return bads.every(o => {
        try{
          const c = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }]);
          const m = mkTrav(c.T, c.P, "rewrite");
          const r = c.T.recordBranchBreak(m.trav,
            { kind:"event_prevented", refId:"e0", label:"初遇", eventIds:["e0"] }, o);
          const s = c.P.load(m.st.id);
          return !!r && r.ok === true
            && s.branch.invalidatedEventIds.length <= 8
            && invCount(s) <= 8;
        }catch(e){ return false; }
      });
    })());
  t("bounded 大上限被钳制（maxInvalidated ≤500、maxDepth ≤20）",
    (() => {
      const { T, P } = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }]);
      const { st, trav } = mkTrav(T, P, "rewrite");
      const r = T.recordBranchBreak(trav,
        { kind:"event_prevented", refId:"e0", label:"初遇", eventIds:["e0"] },
        { maxDepth:1e9, maxInvalidated:1e9 });
      const s = P.load(st.id);
      return r.ok && r.maxDepth === 20 && r.maxInvalidated === 500
        && s.branch.invalidatedEventIds.length <= 500 && invCount(s) <= 500;
    })());
  t("有环因果图（e0↔e1、自环）不挂起、不重复计数",
    (() => {
      const cyc = [
        { id:"e0", stageId:"stage-00", title:"环一", intent:"环。", actorIds:["actor-a"], dependsOn:["e1"] },
        { id:"e1", stageId:"stage-00", title:"环二", intent:"环。", actorIds:["actor-a"], dependsOn:["e0"] },
        { id:"e2", stageId:"stage-00", title:"自环", intent:"自环。", actorIds:["actor-a"], dependsOn:["e2"] }
      ];
      const { T, P } = mkCtx(cyc, [{ id:"actor-a", name:"甲" }]);
      const { st, trav } = mkTrav(T, P, "rewrite");
      const r = T.recordBranchBreak(trav,
        { kind:"event_prevented", refId:"e0", label:"环断", eventIds:["e0"] },
        { bounded:true, maxDepth:2, maxInvalidated:8 });
      const s = P.load(st.id);
      const ids = s.branch.invalidatedEventIds;
      return r.ok && ids.length <= 8 && new Set(ids).size === ids.length
        && ids.indexOf("e0") >= 0 && ids.indexOf("e1") >= 0;
    })());
  t("bounded 重复记录幂等：anchor 不重复、inv 不重复、无重复日志/锚点",
    (() => {
      const { T, P } = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }]);
      const { st, trav } = mkTrav(T, P, "rewrite");
      const p = { kind:"event_prevented", refId:"e0", label:"初遇被阻止", eventIds:["e0"] };
      const r1 = T.recordBranchBreak(trav, p, { bounded:true, maxDepth:2, maxInvalidated:8 });
      const s1 = P.load(st.id);
      const snap = stateCore(s1);
      const r2 = T.recordBranchBreak(trav, p, { bounded:true, maxDepth:2, maxInvalidated:8 });
      const s2 = P.load(st.id);
      return r1.ok && r2.ok && r2.duplicates === 1 && r2.recorded === 0
        && snap === stateCore(s2)
        && s2.branch.brokenAnchors.length === 1
        && s2.branch.invalidatedEventIds.length === 2
        && new Set(s2.branch.invalidatedEventIds).size === 2;
    })());
  t("原型污染/危险 id 不污染 Object.prototype、不抛、状态安全",
    (() => {
      const { T, P } = mkCtx(SMALL, [{ id:"actor-a", name:"甲" }]);
      const { st, trav } = mkTrav(T, P, "rewrite");
      const badOpts = JSON.parse('{"__proto__":{"maxDepth":99,"maxInvalidated":99},"maxDepth":1}');
      const r1 = T.recordBranchBreak(trav,
        { kind:"event_prevented", refId:"__proto__", label:"x", eventIds:["__proto__","constructor"] },
        badOpts);
      const r2 = T.recordBranchBreak(trav,
        { kind:"event_prevented", refId:"e0", label:"ok", eventIds:["e0"] }, badOpts);
      const s = P.load(st.id);
      return r1.ok === false && r2.ok === true && r2.maxDepth === 1
        && s.branch.invalidatedEventIds.indexOf("__proto__") < 0
        && s.branch.invalidatedEventIds.indexOf("constructor") < 0
        && ({ }).maxDepth === undefined && ({ }).maxInvalidated === undefined
        && Object.prototype.polluted === undefined;
    })());
  t("plotbranch bounded 纯函数支持隐式边与防环（computeInvalidatedBounded）",
    (() => {
      const evs = [
        { id:"n0", stageId:"s", title:"一", intent:"一", actorIds:["a"], dependsOn:[] },
        { id:"n1", stageId:"s", title:"二", intent:"二", actorIds:["a"], dependsOn:[] },
        { id:"n2", stageId:"s", title:"三", intent:"三", actorIds:["a"], dependsOn:[] },
        { id:"x0", stageId:"s", title:"别", intent:"别", actorIds:["b"], dependsOn:["n2"] }
      ];
      const res = PB.computeInvalidatedBounded(evs,
        [{ kind:"event_prevented", refId:"n0", label:"断", eventIds:["n0"] }],
        { maxDepth:2, maxInvalidated:8 });
      return res.invalidated.indexOf("n0") >= 0 && res.invalidated.indexOf("n1") >= 0
        && res.atRisk.indexOf("n2") >= 0 && res.atRisk.indexOf("x0") < 0
        && res.invalidated.indexOf("x0") < 0;
    })());
}

console.log("worldrules_bound: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
