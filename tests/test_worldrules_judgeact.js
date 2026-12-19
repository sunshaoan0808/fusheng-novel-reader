/* 原著线 P1-m · 自动判定 actions 生效 + 真实第2轮完成态兜底回归。
 * 覆盖：真实 fast 模型第2轮文本（应下这一宿/往坡下走/门槛前/明日天亮自己上岭）→
 * infer → propose → apply（e707/e708 invalidated、e709 at_risk、e711/e720 canon、
 * branch active broken e707 inv≤8、ripple active cues≤3）；第1轮问路+天亮再定不触发、
 * e707 保持 at_risk；judge prompt actions 完整 schema/完成态标准；parse 合法/坏 JSON/
 * 未知字段/XSS/超长；judge actions 自动 propose/apply、learn-only 仍走兜底；
 * 被拒 action 不改状态；重复不重复 apply。 */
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
const NODES = [
  { id:"e707", stageId:"stage-00", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
    actorIds:["actor-李逵"], dependsOn:[], execution:"foreground", conditions:[], constraints:[] },
  { id:"e708", stageId:"stage-00", title:"老母沂岭遇虎", intent:"老母在沂岭被虎所害。",
    actorIds:["actor-李逵"], dependsOn:["e707"], execution:"background", conditions:[], constraints:[] },
  { id:"e709", stageId:"stage-00", title:"李逵杀四虎", intent:"李逵怒杀四虎。",
    actorIds:["actor-李逵"], dependsOn:["e708"], execution:"background", conditions:[], constraints:[] },
  { id:"e711", stageId:"stage-00", title:"猎户抬虎", intent:"猎户将虎抬下山。",
    actorIds:[], dependsOn:["e709"], execution:"background", conditions:[], constraints:[] },
  { id:"e720", stageId:"stage-00", title:"回山诉苦", intent:"李逵回山诉说遭遇。",
    actorIds:["actor-李逵"], dependsOn:["e711"], execution:"background", conditions:[], constraints:[] }
];
const WC = {
  name: "水浒传测试",
  directorDefinitions: [{
    title: "水浒传",
    stages: [{ id:"stage-00", title:"第一幕", description:"李逵回乡。", nodeIds:NODES.map(n => n.id), completion:false }],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n)),
    characters: [{ id:"actor-李逵", name:"李逵" }, { id:"actor-其他", name:"其他人物" }],
    coverage: { complete:true, gaps:[] }
  }]
};
const ROUND2_REAL = "李逵把娘往上颠了颠，应下这一宿，撂话明日天亮自己上岭看个明白。一行人往坡下走，王婆在门槛前挑灯相候，柴扉半掩。";
const ROUND1_REAL = "李逵问王婆家怎么走、几文钱一盏灯，说天亮再定，先把娘安置在王婆家院外。";
const K_TIGER = { actorId:"actor-李逵", factId:"k-yiling-tiger", text:"岭上有猛虎",
  tags:["hazard", "place:yiling", "yiling_tiger"], source:"traveler", confidence:0.8 };

function mkPureCtx(store){
  const ls = store || mkStore();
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
function installJudge(ctx, impl, calls){
  ctx.RP_NET = {
    complete: function(cfg, msgs, temp, model, extra){
      calls.push({ cfg: cfg, msgs: msgs, extra: extra });
      return impl(cfg, msgs, temp, model, extra);
    }
  };
  ctx.LLM = { resolve: function(role){ return { base:"http://judge.local", key:"k", model:"judge-m", role:role }; } };
}
function mkTrav(T, P, directorMode){
  const st = P.start("r1", "stage-00");
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: st.id, directorMode: directorMode || "rewrite" });
  T.syncPlotBranch(trav);
  T.syncWorldTick(trav);
  return { st, trav };
}
function addTiger(T, trav, entry){
  return T.addPlotKnowledge(trav, [Object.assign({}, K_TIGER, entry || {})], {});
}
function invCount(st){
  const ev = (st && st.worldTick && st.worldTick.events) || {};
  return Object.keys(ev).filter(id => ev[id] && ev[id].status === "invalidated").length;
}
function mkWorld(W, fact){
  const aid = "actor-李逵";
  const actors = {};
  actors[aid] = { id: aid, alive: true, knowledge: {} };
  if(fact) actors[aid].knowledge[fact.factId || "k-yiling-tiger"] = Object.assign({ id: fact.factId || "k-yiling-tiger" }, fact);
  return {
    clock: { day:0, label:"" },
    actors: W.normalizeState({ actors: actors }).actors,
    events: W.normalizeState({ events: NODES.map(n => Object.assign({}, n)) }).events
  };
}
function assertAppliedState(st, T){
  const ev = st.worldTick.events;
  const brief = PB.buildRippleBrief(st, T.plotEventsFor(st));
  const okStatus = ev.e707.status === "invalidated"
    && ev.e708.status === "invalidated"
    && ev.e709.status === "at_risk"
    && ev.e711.status === "canon"
    && ev.e720.status === "canon"
    && invCount(st) <= 8 && invCount(st) === 2;
  const okBranch = st.branch.active === true && st.branch.state === "branch"
    && st.branch.brokenAnchors.length === 1
    && st.branch.brokenAnchors[0].kind === "event_prevented"
    && st.branch.brokenAnchors[0].refId === "e707"
    && st.branch.invalidatedEventIds.indexOf("e707") >= 0
    && st.branch.invalidatedEventIds.indexOf("e708") >= 0
    && st.branch.invalidatedEventIds.length <= 8
    && st.branch.invalidatedEventIds.indexOf("e720") < 0;
  const okBrief = brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.cues.some(c => c.eventId === "e707");
  return { okStatus, okBranch, okBrief };
}

(async function main(){
/* ---------- 1. 真实第2轮文本 infer 命中；第1轮/否定/疑问/未绝不命中 ---------- */
{
  const { T, P, W } = mkPureCtx();
  const node = T.currentPlotNodeFor(mkTrav(T, P, "rewrite").st);
  const world = mkWorld(W, K_TIGER);
  const hit = T.inferPlotActionFromText(ROUND2_REAL, node, world, {});
  t("真实第2轮完整文本（应下这一宿/往坡下走/门槛前/明日天亮自己上岭）→ avoid_event actor-李逵 event-e707 factId",
    hit && hit.type === "avoid_event" && hit.actorId === "actor-李逵"
    && (hit.eventId === "e707" || hit.eventId === "event-e707")
    && hit.factId === "k-yiling-tiger", json(hit));
  const positives = [
    ROUND2_REAL,
    "李逵把娘往上颠了颠，应下这一宿，撂话明日天亮自己上岭看个明白。",
    "一行人往坡下走，王婆在门槛前挑灯相候。",
    "众人在坡下住下，歇这一宿。",
    "李逵一家在坡下歇脚，住这一宿。",
    "王婆在门槛前笑着迎入院中。",
    "李逵应下这宿，明日自己上岭。"
  ];
  t("完成态扩展短语（应下这一宿/往坡下走/坡下住歇/门槛前进院/歇住这一宿/明日上岭）均命中",
    positives.every(r => {
      const c = T.inferPlotActionFromText(r, node, world, {});
      return c && c.type === "avoid_event" && c.actorId === "actor-李逵"
        && (c.eventId === "e707" || c.eventId === "event-e707");
    }), json(positives.map(r => !!T.inferPlotActionFromText(r, node, world, {}))));
  const negatives = [
    ROUND1_REAL,
    "李逵问王婆家怎么走、几文钱一盏灯，天亮再定。",
    "李逵道：先看后住，天亮再定。",
    "李逵不应下这一宿，连夜赶路。",
    "一行人没往坡下走，连夜赶路。",
    "李逵没在坡下住，也没歇这一宿。",
    "王婆在门槛前没进院。",
    "李逵问：明日天亮自己上岭吗？",
    "一行人在门槛前是否进院？"
  ];
  t("第1轮问路/天亮再定、先看后住、否定（不应下/没往坡下/没住/没进院）、疑问均 null",
    negatives.every(r => T.inferPlotActionFromText(r, node, world, {}) === null),
    json(negatives.filter(r => T.inferPlotActionFromText(r, node, world, {}) !== null)));
}

/* ---------- 2. 真实第2轮 judge learn-only 兜底 → propose/apply 状态正确 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [{
      actorId:"actor-李逵", factId:"k-yiling-tiger", text:"岭上有猛虎",
      tags:["hazard", "place:yiling"], source:"traveler"
    }], actions: []
  })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  const asyncRes = [];
  const res = T.applyPlotBranchReply(ROUND2_REAL, trav, {
    playerText: "王婆提灯来请，先喝热汤，天亮前不上岭",
    textFallback: true,
    onAsyncResult: function(r){ asyncRes.push(r); }
  });
  t("无 plact 时统一入口进入异步 judge", res.auto === "judge_pending" && !!res.judgePromise);
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  const stt = assertAppliedState(s, T);
  t("judge 只返回 learn 时兜底提取真实第2轮 → propose 通过 → apply：e707/e708 invalidated、e709 at_risk、e711/e720 canon",
    jr && jr.learnApplied === 1 && jr.recorded === 1 && jr.auto === "fallback"
    && Array.isArray(jr.actions) && jr.actions.length === 1
    && jr.actions[0].actorId === "actor-李逵"
    && (jr.actions[0].eventId === "e707" || jr.actions[0].eventId === "event-e707")
    && jr.actionResults[0] && jr.actionResults[0].accepted === true
    && jr.actionResults[0].applied === true
    && stt.okStatus && stt.okBranch && stt.okBrief,
    json({ auto: jr && jr.auto, recorded: jr && jr.recorded, actions: jr && jr.actions,
      status: s.worldTick.events, branch: s.branch, brief: PB.buildRippleBrief(s, T.plotEventsFor(s)) }));
  t("异步结果回调收到 applied/branchBecameActive，plotActionLog 记录 fallback 通过",
    asyncRes.length === 1 && asyncRes[0].recorded === 1 && asyncRes[0].branchBecameActive === true
    && Array.isArray(s.plotActionLog) && s.plotActionLog.length === 1
    && s.plotActionLog[0].source === "fallback"
    && s.plotActionLog[0].results[0].accepted === true
    && s.plotActionLog[0].results[0].applied === true);
}

/* ---------- 3. 第1轮运行时：问王婆/天亮再定不产生 action，e707 保持 at_risk ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({ breaks:[], learn:[], actions:[] })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(ROUND1_REAL, trav, { playerText: "问王婆家怎么走，几文钱，天亮再定", textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  t("第1轮运行时：无 action、e707 保持 at_risk、无 invalidated、分支不激活、无候选日志",
    jr && jr.recorded === 0 && (!jr.actions || jr.actions.length === 0)
    && s.worldTick.events.e707.status === "at_risk"
    && invCount(s) === 0 && s.branch.active === false
    && s.branch.brokenAnchors.length === 0
    && !(s.plotActionLog && s.plotActionLog.length));
}

/* ---------- 4. judge 显式 actions 运行时自动 propose/apply + event 别名解析 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.8, timeOk:true, evidence:"应下这一宿，往坡下走" }]
  })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const before = P.load(st.id);
  const aliasProp = T.proposePlotAction(trav, { type:"avoid_event", actorId:"actor-李逵",
    eventId:"event-e707", factId:"k-yiling-tiger", confidence:0.8, timeOk:true }, {});
  t("propose 接受 event-e707 ↔ e707 别名并校验通过",
    aliasProp && aliasProp.accepted === true && aliasProp.action && aliasProp.action.eventId === "e707",
    json(aliasProp));
  t("propose 不改状态（仍 at_risk、无 invalidated）",
    P.load(st.id).worldTick.events.e707.status === "at_risk"
    && invCount(P.load(st.id)) === 0 && before.branch.active === false);
  /* P1-n：文本兜底同步先跑；此处正文不命中兜底，单验 judge actions 路径。 */
  const res = T.applyPlotBranchReply("李逵沉默片刻，没有立刻答应。", trav, { textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  const stt = assertAppliedState(s, T);
  t("judge 显式 actions 解析→逐个 propose→apply：状态/分支/幕间正确，日志来源 judge",
    calls.length === 1 && jr && jr.auto === "judge" && jr.recorded === 1
    && jr.actions.length === 1 && jr.actionResults[0].accepted === true
    && stt.okStatus && stt.okBranch && stt.okBrief
    && s.plotActionLog.length === 1 && s.plotActionLog[0].source === "judge"
    && s.plotActionLog[0].results[0].applied === true);
  t("judge 调用为直连轻判定（_pbJudge/noEvents/_noTheater，单次）",
    calls.length === 1 && calls[0].extra && calls[0].extra._pbJudge === true
    && calls[0].extra.noEvents === true && calls[0].extra._noTheater === true);
}

/* ---------- 5. 被拒 action 不改状态、记录原因；重复不重复 apply ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-其他", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.8, timeOk:true, evidence:"不该通过" }]
  })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply("李逵沉默片刻，没有立刻答应。", trav, { textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  t("judge action 被规则拒绝：不改事件/不激活分支，返回拒绝原因并写入候选日志",
    jr && jr.recorded === 0 && jr.actions.length === 1
    && jr.actionResults[0].accepted === false
    && Array.isArray(jr.actionResults[0].messages) && jr.actionResults[0].messages.length > 0
    && s.worldTick.events.e707.status === "at_risk"
    && invCount(s) === 0 && s.branch.active === false
    && Array.isArray(s.plotActionLog) && s.plotActionLog[0].results[0].accepted === false
    && s.plotActionLog[0].results[0].messages.length > 0,
    json({ jr: jr && jr.actionResults, log: s.plotActionLog, ev: s.worldTick.events.e707 }));

  const c2 = mkPureCtx();
  const calls2 = [];
  installJudge(c2.ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.8, timeOk:true, evidence:"应下这一宿" }]
  })), calls2);
  const a2 = mkTrav(c2.T, c2.P, "rewrite");
  addTiger(c2.T, a2.trav);
  const r1 = c2.T.applyPlotBranchReply("第一轮：李逵沉默片刻。", a2.trav, { textFallback: true });
  const j1 = await r1.judgePromise;
  const s1 = c2.P.load(a2.st.id);
  const snap1 = json({ ev: s1.worldTick.events, branch: s1.branch,
    ids: s1.worldTick.appliedActionIds, anchors: s1.branch.brokenAnchors.length });
  const r2 = c2.T.applyPlotBranchReply("第二轮：李逵沉默良久。", a2.trav, { textFallback: true });
  const j2 = await r2.judgePromise;
  const s2 = c2.P.load(a2.st.id);
  const snap2 = json({ ev: s2.worldTick.events, branch: s2.branch,
    ids: s2.worldTick.appliedActionIds, anchors: s2.branch.brokenAnchors.length });
  t("同一 action 重复自动判定：第二次 duplicate、不重复失效/锚点/appliedActionIds",
    j1.recorded === 1 && j2.duplicates === 1 && j2.recorded === 0
    && snap1 === snap2 && s2.branch.brokenAnchors.length === 1
    && s2.worldTick.events.e707.status === "invalidated"
    && s2.worldTick.events.e720.status === "canon",
    json({ j1: { rec: j1.recorded, dup: j1.duplicates }, j2: { rec: j2.recorded, dup: j2.duplicates } }));
}

/* ---------- 6. judge prompt 完整 schema/完成态标准；parse 合法/坏 JSON/未知/XSS/超长 ---------- */
{
  const msgs = PB.buildBreakJudgeMessages({
    node: { id:"e707", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
      actorIds:["actor-李逵"], actors:[{ id:"actor-李逵", name:"李逵" }], stageId:"stage-00" },
    playerText: "王婆提灯来请，天亮前不上岭", reply: ROUND2_REAL,
    events: NODES.map(n => Object.assign({}, n))
  });
  const all = msgs.map(m => m.content).join("\n");
  t("judge prompt 含完整 breaks/learn/actions schema 与 actions 字段示例",
    all.indexOf('"actions":[{"type":"avoid_event"') >= 0
    && all.indexOf('"actorId":"actor-xxx"') >= 0
    && all.indexOf('"eventId":"event-xxx"') >= 0
    && all.indexOf('"factId":"k-..."') >= 0
    && all.indexOf('"confidence":0.8') >= 0
    && all.indexOf('"timeOk":true') >= 0
    && all.indexOf('"evidence"') >= 0
    && all.indexOf("顶层只允许 breaks") >= 0
    && all.indexOf("actorId、eventId、factId") >= 0);
  t("judge prompt 明确完成态标准（结果已发生/已答应/已进入住处/已留宿/已放弃原事件）与排除项",
    all.indexOf("结果是否已经发生") >= 0
    && all.indexOf("已答应") >= 0 && all.indexOf("已进入住处") >= 0
    && all.indexOf("已留宿") >= 0 && all.indexOf("已放弃原事件") >= 0
    && all.indexOf("应下这一宿") >= 0 && all.indexOf("往坡下走") >= 0
    && all.indexOf("先看后住") >= 0 && all.indexOf("天亮再定") >= 0
    && all.indexOf("否定") >= 0 && all.indexOf("actions:[]") >= 0
    && all.indexOf("<script>") < 0);

  const good = JSON.stringify({
    breaks: [],
    learn: [{ actorId:"actor-李逵", factId:"k-yiling-tiger", text:"岭上有猛虎",
      tags:["hazard", "place:yiling"], source:"traveler" }],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.8, timeOk:true, evidence:"应下这一宿，往坡下走",
      extra:"drop", onclick:"alert(1)" }]
  });
  const r = PB.parseBreakJudgeReply(good);
  t("parse 同时保留 breaks/learn/actions；合法 actions 字段与白名单正确、未知字段丢弃",
    r && Array.isArray(r.breaks) && r.breaks.length === 0
    && r.learn.length === 1 && r.learn[0].factId === "k-yiling-tiger"
    && r.actions.length === 1 && r.actions[0].type === "avoid_event"
    && r.actions[0].actorId === "actor-李逵" && r.actions[0].eventId === "e707"
    && r.actions[0].factId === "k-yiling-tiger" && r.actions[0].confidence === 0.8
    && r.actions[0].timeOk === true && r.actions[0].evidence === "应下这一宿，往坡下走"
    && Object.keys(r.actions[0]).sort().join(",") === "actorId,confidence,eventId,evidence,factId,timeOk,type");
  const bads = [
    "{bad json", "not json", "```json\n{\"actions\":[]}\n```",
    JSON.stringify({ actions: "nope" }),
    JSON.stringify({ actions: [null, 1, "x", [], { type:"avoid_event", actorId:"<img src=x onerror=alert(1)>", eventId:"e707" }] })
  ];
  t("parse 坏 JSON/坏结构/XSS actorId 不抛且丢弃坏项",
    bads.every(x => {
      const z = PB.parseBreakJudgeReply(x);
      return z && Array.isArray(z.actions) && z.actions.length === 0;
    }));
  const xss = JSON.stringify({ actions: [{
    type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    factId:"<img src=x onerror=alert(1)>", evidence:"<script>alert(1)</script>"
  }] });
  const rx = PB.parseBreakJudgeReply(xss);
  t("parse actions XSS 清洗：factId 尖括号丢弃、evidence 不含 < >",
    rx.actions.length === 1 && rx.actions[0].factId === undefined
    && !/[<>]/.test(String(rx.actions[0].evidence || ""))
    && !/[<>]/.test(json(rx.actions)));
  const long = JSON.stringify({ actions: [{ type:"avoid_event",
    actorId:"a".repeat(500), eventId:"e".repeat(500), factId:"k-".concat("x".repeat(500)),
    evidence:"证".repeat(500), confidence:9, timeOk:"maybe" }] });
  const rl = PB.parseBreakJudgeReply(long);
  t("parse actions 超长/坏 confidence/timeOk 截断或丢弃且不抛",
    rl.actions.length === 1 && rl.actions[0].actorId.length <= 120
    && rl.actions[0].eventId.length <= 120 && rl.actions[0].factId.length <= 120
    && rl.actions[0].evidence.length <= 200
    && rl.actions[0].confidence === undefined && rl.actions[0].timeOk === undefined);
}

console.log("worldrules_judgeact: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
})().catch(e => {
  console.error("worldrules_judgeact fatal:", e && e.stack || e);
  process.exit(1);
});
