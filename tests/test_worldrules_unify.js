/* 原著线 P1-o · 统一行动校验入口与角色态/拒绝原因真实生效回归。
 * 覆盖：统一入口返回结构与来源日志（model/judge/fallback/manual）、幂等去重；
 * 逐项拒绝（无知识/低可信/timeOk/busy/能力/资源/死亡/非事件角色）且不改事件/分支；
 * 有效证据+时间+能力资源默认1 → accepted 限跳失效与分支/幕间；重复 duplicate；
 * plknow/judge learn 的 confidence 落账与保存读取保留；真实第2轮+空 plact 兜底、
 * 第1轮质疑/天亮再定不触发；UI 行动校验记录（最近10条/esc/无内联事件）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const PB = require(path.join(WWW, "rp", "plotbranch.js"));
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
const appChrSrc = fs.readFileSync(path.join(WWW, "js", "app_character.js"), "utf8");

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
const ROUND2_REAL = "岭下借宿 / 沂岭脚下王婆家院中，王婆提灯来请，李逵将老娘放下，先探过铺草干湿，又数出几枚铜钱摊在掌心，王婆把买卖应下；老娘饮汤时问起岭上大虫。";
const ROUND1_REAL = "李逵问王婆家怎么走、几文钱一盏灯，说天亮再定，先把娘安置在王婆家院外。人已朝王婆家方向偏了半步。";
const K_TIGER = { actorId:"actor-李逵", factId:"k-yiling-tiger", text:"岭上有猛虎",
  tags:["hazard", "place:yiling", "yiling_tiger"], source:"traveler", confidence:0.8 };
const GOOD = { type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
  requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true };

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
      calls.push({ cfg, msgs, extra });
      return impl(cfg, msgs, temp, model, extra);
    }
  };
  ctx.LLM = { resolve: role => ({ base:"http://judge.local", key:"k", model:"judge-m", role }) };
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
function assertAppliedState(st, T){
  const ev = st.worldTick.events;
  const brief = PB.buildRippleBrief(st, T.plotEventsFor(st));
  const okStatus = ev.e707.status === "invalidated" && ev.e708.status === "invalidated"
    && ev.e709.status === "at_risk" && ev.e711.status === "canon" && ev.e720.status === "canon"
    && invCount(st) === 2 && invCount(st) <= 8;
  const okBranch = st.branch.active === true && st.branch.state === "branch"
    && st.branch.brokenAnchors.length === 1 && st.branch.brokenAnchors[0].kind === "event_prevented"
    && st.branch.brokenAnchors[0].refId === "e707"
    && st.branch.invalidatedEventIds.indexOf("e707") >= 0
    && st.branch.invalidatedEventIds.indexOf("e708") >= 0
    && st.branch.invalidatedEventIds.indexOf("e720") < 0
    && st.branch.invalidatedEventIds.length <= 8;
  const okBrief = brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.cues.some(c => c.eventId === "e707");
  return { okStatus, okBranch, okBrief, ok: okStatus && okBranch && okBrief };
}
function isUnifiedResult(r){
  return !!r && ["accepted","applied","duplicate","violations","messages","reasonCode","state","branch"]
    .every(k => Object.prototype.hasOwnProperty.call(r, k));
}
function logShapeOk(rec){
  return !!rec && typeof rec.source === "string"
    && Array.isArray(rec.actions) && Array.isArray(rec.results)
    && rec.results.length > 0
    && rec.results.every(r => r && Object.prototype.hasOwnProperty.call(r, "accepted")
      && Object.prototype.hasOwnProperty.call(r, "applied")
      && Object.prototype.hasOwnProperty.call(r, "duplicate")
      && Object.prototype.hasOwnProperty.call(r, "messages")
      && Object.prototype.hasOwnProperty.call(r, "reasonCode"));
}
function stateCore(st){
  return json({
    events: Object.keys(st.worldTick.events).sort().map(id => ({
      id, status: st.worldTick.events[id].status
    })),
    inv: st.branch && st.branch.invalidatedEventIds || [],
    anchors: st.branch && st.branch.brokenAnchors || [],
    active: st.branch && st.branch.active,
    appliedIds: st.worldTick.appliedActionIds || [],
    actionLog: st.worldTick.actionLog || []
  });
}
function hasZh(msgs){
  return Array.isArray(msgs) && msgs.length > 0 && msgs.every(m => /[\u4e00-\u9fff]/.test(String(m)));
}

(async function main(){
/* ---------- 0. 导出与结果结构 ---------- */
{
  const { T } = mkPureCtx();
  t("traverse 导出统一入口 applyPlotActionCandidate 且保留 propose/apply",
    typeof T.applyPlotActionCandidate === "function"
    && typeof T.proposePlotAction === "function" && typeof T.applyPlotAction === "function");
}

/* ---------- 1. 逐项校验拒绝：状态/branch/inv/actionLog 不动，原因码与中文消息可读 ---------- */
async function rejectCase(label, code, setup, candidate){
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  if(setup) setup(T, P, st, trav);
  const before = P.load(st.id);
  const snapBefore = stateCore(before);
  const res = T.applyPlotActionCandidate(trav, candidate || GOOD, { source:"manual" }, {});
  const after = P.load(st.id);
  const ok = isUnifiedResult(res)
    && res.accepted === false && res.applied === false && res.duplicate === false
    && res.reasonCode === code
    && Array.isArray(res.violations) && res.violations.some(v => v && v.code === code)
    && hasZh(res.messages)
    && !!res.state && !!res.branch
    && invCount(after) === 0 && after.branch.active === false
    && after.worldTick.events.e707.status !== "invalidated"
    && stateCore(after) === snapBefore
    && Array.isArray(after.plotActionLog) && after.plotActionLog.length === 1
    && logShapeOk(after.plotActionLog[0])
    && after.plotActionLog[0].source === "manual"
    && after.plotActionLog[0].results[0].accepted === false
    && after.plotActionLog[0].results[0].reasonCode === code;
  t("拒绝[" + label + "] → " + code + "：不改事件/branch/inv/actionLog，写手动拒绝日志", ok,
    json({ code: res && res.reasonCode, ev: after.worldTick.events.e707.status,
      inv: invCount(after), branch: after.branch, log: after.plotActionLog,
      violation: res && res.violations }));
}
{
  await rejectCase("无知识", "no_evidence", null, GOOD);
  await rejectCase("低可信(0.3)", "low_confidence", (T, P, st, trav) => {
    addTiger(T, trav, { confidence: 0.3 });
  }, GOOD);
  await rejectCase("候选 timeOk=false", "no_time", (T, P, st, trav) => { addTiger(T, trav); },
    Object.assign({}, GOOD, { timeOk: false }));
  await rejectCase("actor busy", "no_time", (T, P, st, trav) => {
    addTiger(T, trav);
    const s = P.load(st.id);
    s.worldTick.actors["actor-李逵"].busy = true;
    P.save(s);
  }, GOOD);
  await rejectCase("actor timeOk=false", "no_time", (T, P, st, trav) => {
    addTiger(T, trav);
    const s = P.load(st.id);
    s.worldTick.actors["actor-李逵"].timeOk = false;
    P.save(s);
  }, GOOD);
  await rejectCase("ability=0", "insufficient_ability", (T, P, st, trav) => {
    addTiger(T, trav);
    const s = P.load(st.id);
    s.worldTick.actors["actor-李逵"].attrs = { ability: 0, resource: 1 };
    P.save(s);
  }, GOOD);
  await rejectCase("resource=0", "insufficient_resource", (T, P, st, trav) => {
    addTiger(T, trav);
    const s = P.load(st.id);
    s.worldTick.actors["actor-李逵"].attrs = { ability: 1, resource: 0 };
    P.save(s);
  }, GOOD);
  await rejectCase("actor_dead", "actor_dead", (T, P, st, trav) => {
    addTiger(T, trav);
    const s = P.load(st.id);
    s.worldTick.actors["actor-李逵"].alive = false;
    P.save(s);
  }, GOOD);
  await rejectCase("非事件角色", "not_event_actor", (T, P, st, trav) => {
    T.addPlotKnowledge(trav, [Object.assign({}, K_TIGER, { actorId:"actor-其他", factId:"k-other" })], {});
  }, Object.assign({}, GOOD, { actorId:"actor-其他", requires:{ factId:"k-other", minConfidence:0.6 } }));
}

/* ---------- 2. 有效证据 + timeOk + 默认能力资源(1) → accepted / 重复 duplicate ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const before = P.load(st.id);
  const res = T.applyPlotActionCandidate(trav, GOOD, { source:"manual" }, {});
  const s1 = P.load(st.id);
  const stt = assertAppliedState(s1, T);
  t("有效候选走统一入口 accepted：默认 ability/resource=1 通过，e707/e708 inv、e709 at_risk、e711/e720 canon、branch/ripple 正确",
    isUnifiedResult(res) && res.accepted === true && res.applied === true
    && res.duplicate === false && res.reasonCode === "applied"
    && hasZh(res.messages) && stt.ok
    && s1.plotActionLog.length === 1 && logShapeOk(s1.plotActionLog[0])
    && s1.plotActionLog[0].source === "manual"
    && s1.worldTick.actionLog.length === 1
    && s1.worldTick.actionLog[0].type === "action"
    && s1.worldTick.actionLog[0].eventId === "e707"
    && s1.worldTick.actionLog[0].source === "manual"
    && before.worldTick.events.e707.status === "at_risk",
    json({ res: { accepted: res && res.accepted, applied: res && res.applied,
      reasonCode: res && res.reasonCode }, ev: s1.worldTick.events, branch: s1.branch,
      log: s1.plotActionLog, actionLog: s1.worldTick.actionLog }));
  const snap1 = stateCore(s1);
  const logLen1 = s1.plotActionLog.length;
  const res2 = T.applyPlotActionCandidate(trav, GOOD, { source:"manual" }, {});
  const s2 = P.load(st.id);
  t("重复候选 duplicate：不重复 apply/invalidated/日志/锚点（按 actor+event+fact+type）",
    isUnifiedResult(res2) && res2.accepted === true && res2.applied === false
    && res2.duplicate === true && res2.reasonCode === "duplicate"
    && s2.worldTick.events.e707.status === "invalidated"
    && invCount(s2) === 2 && s2.branch.brokenAnchors.length === 1
    && stateCore(s2) === snap1 && s2.plotActionLog.length === logLen1,
    json({ res2: { accepted: res2 && res2.accepted, duplicate: res2 && res2.duplicate,
      reasonCode: res2 && res2.reasonCode }, log: s2.plotActionLog }));
}

/* ---------- 3. 四路径统一：model / fallback / judge / manual 同一入口、同一日志结构 ---------- */
{
  /* model <plact> 非空 */
  {
    const { T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav);
    const raw = "李逵点了点头。\n<!-- <plact>" + json({ actions:[GOOD] }) + "</plact> -->";
    const r = T.applyPlotBranchReply(raw, trav, { textFallback:true });
    const s = P.load(st.id);
    const stt = assertAppliedState(s, T);
    t("路径 model：非空 <plact> 走统一入口，日志来源 model，状态/分支/幕间正确",
      r.auto === "model_action" && r.recorded === 1 && !r.judgePromise
      && r.syncFallback !== true && !r.duplicates
      && stt.ok && invCount(s) === 2 && s.worldTick.events.e707.status === "invalidated"
      && s.worldTick.events.e708.status === "invalidated"
      && s.worldTick.events.e709.status === "at_risk"
      && s.worldTick.events.e711.status === "canon"
      && s.worldTick.events.e720.status === "canon"
      && s.plotActionLog.length === 1 && logShapeOk(s.plotActionLog[0])
      && s.plotActionLog[0].source === "model"
      && s.plotActionLog[0].results[0].accepted === true
      && s.plotActionLog[0].results[0].applied === true,
      json({ auto: r.auto, ev: s.worldTick.events, branch: s.branch, log: s.plotActionLog }));
  }
  /* empty plact → fallback（真实第2轮文本仍命中） */
  {
    const { T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav);
    const reply = ROUND2_REAL + "\n<!-- <plact>{\"actions\":[]}</plact> -->";
    const r = T.applyPlotBranchReply(reply, trav, { textFallback:true });
    if(r && r.judgePromise) await r.judgePromise;
    const s = P.load(st.id);
    const stt = assertAppliedState(s, T);
    t("路径 fallback：空 plact 不短路，真实第2轮文本兜底命中，日志来源 fallback，同结构",
      r.recorded === 1 && r.syncFallback === true && stt.ok
      && invCount(s) === 2 && s.worldTick.events.e707.status === "invalidated"
      && s.worldTick.events.e709.status === "at_risk"
      && s.plotActionLog.length === 1 && logShapeOk(s.plotActionLog[0])
      && s.plotActionLog[0].source === "fallback"
      && s.plotActionLog[0].results[0].accepted === true
      && s.plotActionLog[0].results[0].applied === true,
      json({ auto: r.auto, rec: r.recorded, sync: r.syncFallback, log: s.plotActionLog }));
  }
  /* judge actions */
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.resolve(json({ breaks:[], learn:[],
      actions:[{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
        factId:"k-yiling-tiger", confidence:0.8, timeOk:true, evidence:"应下这一宿" }] })), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav);
    const r = T.applyPlotBranchReply("李逵沉默片刻，没有立刻答应。", trav, { textFallback:true });
    const jr = await r.judgePromise;
    const s = P.load(st.id);
    const stt = assertAppliedState(s, T);
    t("路径 judge：actions 走统一入口，日志来源 judge，状态/分支/幕间正确",
      calls.length === 1 && jr && jr.auto === "judge" && jr.recorded === 1
      && jr.actionResults && isUnifiedResult(jr.actionResults[0])
      && jr.actionResults[0].accepted === true && jr.actionResults[0].applied === true
      && stt.ok && invCount(s) === 2
      && s.plotActionLog.length === 1 && logShapeOk(s.plotActionLog[0])
      && s.plotActionLog[0].source === "judge"
      && s.plotActionLog[0].results[0].accepted === true
      && s.plotActionLog[0].results[0].applied === true,
      json({ jr: { auto: jr && jr.auto, rec: jr && jr.recorded }, log: s.plotActionLog }));
  }
  /* manual */
  {
    const { T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav);
    const res = T.applyPlotActionCandidate(trav, GOOD, { source:"manual" }, {});
    const s = P.load(st.id);
    const stt = assertAppliedState(s, T);
    t("路径 manual：手动候选走同一统一入口，日志来源 manual，同结构/状态正确",
      isUnifiedResult(res) && res.accepted === true && res.applied === true
      && res.source === "manual" && stt.ok && invCount(s) === 2
      && s.plotActionLog.length === 1 && logShapeOk(s.plotActionLog[0])
      && s.plotActionLog[0].source === "manual"
      && s.plotActionLog[0].results[0].reasonCode === "applied",
      json({ res: { accepted: res && res.accepted, source: res && res.source },
        log: s.plotActionLog }));
  }
}

/* ---------- 4. 真实第1轮质疑/天亮再定不触发；confidence 写入/读取保留 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(json({ breaks:[], learn:[], actions:[] })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const r = T.applyPlotBranchReply(ROUND1_REAL, trav, { textFallback:true });
  const jr = await r.judgePromise;
  const s = P.load(st.id);
  t("第1轮质疑文本/「天亮再定」不触发，e707 仍 at_risk，无 invalidated/分支/日志",
    jr && jr.recorded === 0 && (!jr.actions || jr.actions.length === 0)
    && s.worldTick.events.e707.status === "at_risk"
    && invCount(s) === 0 && s.branch.active === false
    && s.branch.brokenAnchors.length === 0
    && !(s.plotActionLog && s.plotActionLog.length),
    json({ jr: { auto: jr && jr.auto, rec: jr && jr.recorded }, ev: s.worldTick.events }));
}
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  const reply = "正文。\n<!-- <plknow>" + json({ learn:[Object.assign({}, K_TIGER, { confidence:0.3 })] }) + "</plknow> -->";
  const kr = T.applyPlotKnowReply(reply, trav, {});
  const s1 = P.load(st.id);
  const conf1 = s1.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence;
  /* 重新从 localStorage 读取仍保留 confidence 0.3 */
  const conf2 = P.load(st.id).worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence;
  const rej = T.applyPlotActionCandidate(trav, GOOD, { source:"manual" }, {});
  const s2 = P.load(st.id);
  t("plknow 写入 confidence=0.3 保存/读取后仍保留，低可信行动被低可信拒绝且事件保持 at_risk",
    kr.ok && conf1 === 0.3 && conf2 === 0.3
    && rej.accepted === false && rej.reasonCode === "low_confidence"
    && s2.worldTick.events.e707.status === "at_risk"
    && invCount(s2) === 0 && s2.branch.active === false,
    json({ conf1, conf2, code: rej.reasonCode, ev: s2.worldTick.events.e707.status }));
}
{
  const parsed = PB.parseBreakJudgeReply(json({ breaks:[], learn:[
    { actorId:"actor-李逵", factId:"k-low", text:"传闻未必真", source:"rumor", confidence:0.25 }
  ] }));
  t("judge learn 解析保留合法 confidence，过滤越界值",
    parsed.learn.length === 1 && parsed.learn[0].confidence === 0.25
    && (() => {
      const p2 = PB.parseBreakJudgeReply(json({ breaks:[], learn:[
        { actorId:"actor-李逵", factId:"k-bad", text:"假", source:"rumor", confidence:3 }
      ] }));
      return p2.learn.length === 1 && p2.learn[0].confidence === undefined;
    })());
}

/* ---------- 5. 日志长度受限/无 HTML；UI 行动校验记录最近10条/esc/无内联事件 ---------- */
{
  t("统一入口日志/UI 静态：四种来源 model/judge/fallback/manual 均映射，最近10条，esc 无内联事件",
    appChrSrc.indexOf("applyPlotActionCandidate") >= 0
    && appChrSrc.indexOf('source: "manual"') >= 0
    && appChrSrc.indexOf('model: "模型行动"') >= 0
    && appChrSrc.indexOf('judge: "自动判定"') >= 0
    && appChrSrc.indexOf('fallback: "兜底提取"') >= 0
    && appChrSrc.indexOf('manual: "手动提交"') >= 0
    && appChrSrc.indexOf("最近 10 条") >= 0
    && appChrSrc.indexOf("autoLog.length - 10") >= 0
    && appChrSrc.indexOf("esc(") >= 0
    && travSrc.indexOf("source: \"model\"") >= 0
    && travSrc.indexOf("maxLog") < 0);
  const idx = appChrSrc.indexOf("自动提取的候选行动");
  const snip = appChrSrc.slice(Math.max(0, idx - 200), idx + 1400);
  t("UI 行动记录片段无内联 onclick/onerror 且使用 esc 转义",
    idx >= 0 && snip.indexOf("onclick=") < 0 && snip.indexOf("onerror=") < 0
    && snip.indexOf("esc(") >= 0);
}

/* 伪 DOM：渲染最近10条/四来源/拒绝原因/转义；手动提交走统一入口写 manual 日志 */
{
  const ls = mkStore();
  const els = {};
  function mkEl(){
    return { innerHTML:"", textContent:"", value:"", checked:false, style:{}, dataset:{},
      classList:{ add(){}, remove(){}, toggle(){}, contains(){ return false; } },
      children:[], onclick:null, addEventListener(){}, removeEventListener(){},
      appendChild(){}, remove(){}, setAttribute(){}, getAttribute(){ return null; },
      removeAttribute(){}, closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      getBoundingClientRect(){ return { left:0, top:0, right:0, bottom:0, width:0, height:0 }; } };
  }
  const document = {
    body: mkEl(), head: mkEl(), documentElement: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => { const m = String(sel).match(/^#([\w-]+)$/); return m ? (els[m[1]] || (els[m[1]] = mkEl())) : null; },
    querySelectorAll: () => [], createElement: () => mkEl(),
    addEventListener(){}, removeEventListener(){}
  };
  const DATA = { index:[{ run_id:"r1", novel:"水浒", characters:["李逵","其他人物"], n_chunks:1 }],
    runs:{ r1:{ run_id:"r1", novel:"水浒", worldbook:[], relations:[], profiles:[] } }, rp_cards:{ r1:[] } };
  const ctx = { localStorage: ls, document, console,
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    setTimeout: () => 0, clearTimeout(){}, setInterval: () => 0, clearInterval(){},
    fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
    navigator:{ userAgent:"node" }, TextDecoder,
    Image: function(){ const el = mkEl(); el.src = ""; return el; },
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA; ctx.__WORLDCARD_r1 = WC;
  vm.createContext(ctx);
  const files = ["data.js", "icons.js", "data/char_plots.js", "rp/escutil.js", "rp/prompt.js", "rp/preset.js",
    "rp/persona.js", "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/plotrun.js", "rp/plotbranch.js",
    "rp/worldtick.js", "rp/worldrules.js", "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js",
    "rp/traverse.js", "rp/traverse2.js", ...__APP_FILES(WWW)];
  let loadErr = null;
  for(const f of files){
    try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
    catch(e){ loadErr = e; break; }
  }
  t("UI 伪 DOM 上下文载入不抛错", !loadErr, loadErr && loadErr.stack);
  if(!loadErr){
    vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
    const ev = code => vm.runInContext(code, ctx);
    const viewHTML = () => els.view.innerHTML;
    const TUI = ev("RP_TRAVERSE"), PUI = ev("RP_PLOTRUN");
    const stUI = PUI.start("r1", "stage-00");
    const travUI = TUI.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
      worldName:"《水浒传》", plotrunId: stUI.id, directorMode:"rewrite" });
    TUI.syncPlotBranch(travUI);
    TUI.syncWorldTick(travUI);
    ev("CHAT = {mode:'traverse', travId: '" + travUI.id + "'};");
    /* 注入12条记录：含四来源、拒绝原因、恶意 HTML，验证仅最近10条且 esc */
    const st0 = PUI.load(stUI.id);
    const sources = ["model", "judge", "fallback", "manual"];
    const logs = [];
    for(let i = 0; i < 12; i++){
      const src = sources[i % 4];
      logs.push({
        key: "k" + i, at: "2026-12-19T00:00:0" + (i % 10) + "Z", source: src, nodeId: "e707",
        actions: [{ type:"avoid_event", actorId:"<img src=x onerror=alert(1)>", eventId:"e707",
          factId:"k-<script>alert(1)</script>" }],
        results: [{ accepted: false, applied: false, duplicate: false, stage: "propose",
          reasonCode: "low_confidence", messages: ["信念置信度不足：<b>0.3</b> < 0.6"] }]
      });
    }
    st0.plotActionLog = logs;
    PUI.save(st0);
    ev("travBranchReview()");
    const html = viewHTML();
    const rows = (html.match(/pl-world-auto-action/g) || []).length;
    t("UI 展示行动校验记录：四来源标签、拒绝原因与最近10条上限，全部 esc 无裸 HTML/内联事件",
      html.indexOf("行动校验记录") >= 0
      && html.indexOf("模型行动(model)") >= 0 && html.indexOf("自动判定(judge)") >= 0
      && html.indexOf("兜底提取(fallback)") >= 0 && html.indexOf("手动提交(manual)") >= 0
      && html.indexOf("low_confidence") >= 0 && html.indexOf("拒绝") >= 0
      && rows > 0 && rows <= 10
      && html.indexOf("<script>") < 0 && html.indexOf("<img src=x") < 0
      && html.indexOf("<b>0.3</b>") < 0
      && html.indexOf("&lt;script&gt;") >= 0 && html.indexOf("&lt;img") >= 0
      && html.indexOf("&lt;b&gt;0.3&lt;/b&gt;") >= 0,
      json({ rows, hasModel: html.indexOf("模型行动(model)") >= 0,
        hasManual: html.indexOf("手动提交(manual)") >= 0, hasEsc: html.indexOf("&lt;script&gt;") >= 0 }));
    /* 手动表单：低可信拒绝 → 日志来源 manual；提高可信后通过 → 同来源日志更新 */
    TUI.addPlotKnowledge(travUI, [{ actorId:"actor-李逵", factId:"k-yiling-tiger",
      text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler", confidence:0.3 }], {});
    ev("travBranchReview()");
    document.getElementById("plActType").value = "avoid_event";
    document.getElementById("plActActor").value = "actor-李逵";
    document.getElementById("plActActorInput").value = "";
    document.getElementById("plActEvent").value = "e707";
    document.getElementById("plActEvidence").value = "k-yiling-tiger";
    document.getElementById("plActConfidence").value = "0.6";
    document.getElementById("plActTimeOk").value = "true";
    document.getElementById("plActTimeOk").checked = false;
    document.getElementById("plActSubmit").onclick();
    const stFail = PUI.load(stUI.id);
    const failLog = (stFail.plotActionLog || []).filter(x => x && x.source === "manual"
      && String(x.key || "").indexOf("actor-李逵") >= 0);
    t("UI 手动表单低可信提交：拒绝显示中文原因并写 manual 拒绝日志，事件仍 at_risk",
      stFail.worldTick.events.e707.status === "at_risk"
      && stFail.branch.active === false && invCount(stFail) === 0
      && String(els.plActFormMsg.textContent || "").indexOf("拒绝") >= 0
      && failLog.length === 1 && failLog[0].results[0].accepted === false
      && failLog[0].results[0].reasonCode === "low_confidence",
      json({ msg: els.plActFormMsg.textContent, log: failLog }));
    const stFix = PUI.load(stUI.id);
    stFix.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence = 0.9;
    PUI.save(stFix);
    ev("travBranchReview()");
    document.getElementById("plActType").value = "avoid_event";
    document.getElementById("plActActor").value = "actor-李逵";
    document.getElementById("plActActorInput").value = "";
    document.getElementById("plActEvent").value = "e707";
    document.getElementById("plActEvidence").value = "k-yiling-tiger";
    document.getElementById("plActConfidence").value = "0.6";
    document.getElementById("plActTimeOk").value = "true";
    document.getElementById("plActTimeOk").checked = false;
    document.getElementById("plActSubmit").onclick();
    const stOk = PUI.load(stUI.id);
    const okLogs = (stOk.plotActionLog || []).filter(x => x && x.source === "manual"
      && String(x.key || "").indexOf("actor-李逵") >= 0);
    t("UI 手动表单可信提交：走统一入口 apply，事件限跳失效、branch active、manual 日志通过",
      stOk.worldTick.events.e707.status === "invalidated"
      && stOk.worldTick.events.e708.status === "invalidated"
      && stOk.worldTick.events.e709.status === "at_risk"
      && stOk.worldTick.events.e711.status === "canon"
      && stOk.worldTick.events.e720.status === "canon"
      && stOk.branch.active === true && stOk.branch.brokenAnchors[0].refId === "e707"
      && stOk.branch.invalidatedEventIds.length <= 8
      && okLogs.length === 1 && okLogs[0].results[0].accepted === true
      && okLogs[0].results[0].applied === true
      && viewHTML().indexOf("已失效") >= 0,
      json({ ev: stOk.worldTick.events, branch: stOk.branch, logs: okLogs }));
  }
}

console.log("worldrules_unify: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
})().catch(e => {
  console.error("worldrules_unify fatal:", e && e.stack || e);
  process.exit(1);
});
