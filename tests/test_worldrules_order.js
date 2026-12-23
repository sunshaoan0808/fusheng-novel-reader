/* 原著线 P1-n · 兜底行动提取先于/独立于 judge 执行 + 知识先落账回归。
 * 覆盖：统一入口顺序（plknow 先落账再 action / plknow+plact 直接入口）；
 * 真实第2轮文本无 judge 或 judge pending/空/breaks 非空/learn-only 时同步命中 →
 * e707/e708 invalidated、e709 at_risk、e711/e720 canon、branch active broken e707、
 * inv≤8、ripple cues≤3；第1轮问路/天亮再定不触发、e707 保持 at_risk；
 * 无知识/否定/疑问/低可信不触发；幂等重放/重复 reply 不重复 apply/log；
 * 主模型 plact 优先不重复兜底；judge 永不 resolve 不阻塞兜底；坏输入不抛。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const PB = require(path.join(WWW, "rp", "plotbranch.js"));
const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");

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
const K_LOW = Object.assign({}, K_TIGER, { confidence: 0.3 });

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
function knowReply(learn, text){
  return (text || "正文。") + "\n<!-- <plknow>" + JSON.stringify({ learn: learn || [K_TIGER] }) + "</plknow> -->";
}
function invCount(st){
  const ev = (st && st.worldTick && st.worldTick.events) || {};
  return Object.keys(ev).filter(id => ev[id] && ev[id].status === "invalidated").length;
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
  return { okStatus, okBranch, okBrief, ok: okStatus && okBranch && okBrief };
}

(async function main(){
/* ---------- 1. chat.js 统一入口顺序：plknow 先落账，再 applyPlotBranchReply ---------- */
{
  const iKnow = chatSrc.indexOf("RP_TRAVERSE.applyPlotKnowReply(");
  const iBranch = chatSrc.indexOf("__plotBranchApplyFromReply(");
  const iBranchFallback = chatSrc.indexOf("RP_TRAVERSE.applyPlotBranchReply(");
  const iBranchAny = Math.min(
    iBranch >= 0 ? iBranch : Infinity,
    iBranchFallback >= 0 ? iBranchFallback : Infinity
  );
  t("chat.js 落盘路径：applyPlotKnowReply 调用先于 applyPlotBranchReply",
    iKnow >= 0 && iBranchAny < Infinity && iKnow < iBranchAny,
    json({ iKnow, iBranch, iBranchFallback }));
  t("chat.js 统一入口传 textFallback:true 且 _knowApplied 防重复写知识",
    chatSrc.indexOf("textFallback: true") >= 0 && chatSrc.indexOf("_knowApplied: true") >= 0);
}

/* ---------- 2. 真实第2轮无 judge：同步命中 → propose/apply 状态/分支/幕间 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(ROUND2_REAL, trav, { textFallback: true });
  /* 不 await judge：applyPlotBranchReply 返回时状态已落盘 */
  const sSync = P.load(st.id);
  const stSync = assertAppliedState(sSync, T);
  t("真实第2轮无 judge：同步先执行兜底 → e707/e708 invalidated、e709 at_risk、e711/e720 canon",
    res.auto === "judge_pending" && res.syncFallback === true && res.recorded === 1
    && Array.isArray(res.actions) && res.actions.length === 1
    && res.actions[0].type === "avoid_event" && res.actions[0].actorId === "actor-李逵"
    && (res.actions[0].eventId === "e707" || res.actions[0].eventId === "event-e707")
    && res.actionResults[0] && res.actionResults[0].accepted === true
    && res.actionResults[0].applied === true
    && sSync.worldTick.events.e707.status === "invalidated"
    && sSync.worldTick.events.e708.status === "invalidated"
    && sSync.worldTick.events.e709.status === "at_risk"
    && sSync.worldTick.events.e711.status === "canon"
    && sSync.worldTick.events.e720.status === "canon"
    && invCount(sSync) <= 8 && invCount(sSync) === 2,
    json({ auto: res.auto, sync: res.syncFallback, rec: res.recorded, acts: res.actions,
      ev: sSync.worldTick.events }));
  t("真实第2轮无 judge：同步分支 active broken e707、inv≤8、ripple active cues≤3",
    stSync.okBranch && stSync.okBrief && stSync.ok,
    json({ branch: sSync.branch, brief: PB.buildRippleBrief(sSync, T.plotEventsFor(sSync)) }));
  t("同步兜底已写候选日志（source=fallback）",
    Array.isArray(sSync.plotActionLog) && sSync.plotActionLog.length === 1
    && sSync.plotActionLog[0].source === "fallback"
    && sSync.plotActionLog[0].results[0].applied === true);
  const jr = await res.judgePromise;
  t("无 judge 时 judgePromise 正常 resolve 且合并同步结果（不重复 apply）",
    jr && jr.auto === "fallback" && jr.recorded === 1 && jr.duplicates === 0
    && invCount(P.load(st.id)) === 2
    && P.load(st.id).branch.brokenAnchors.length === 1);
}

/* ---------- 3. 第1轮文本：不触发 action，e707 保持 at_risk ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(ROUND1_REAL, trav, { textFallback: true });
  const s = P.load(st.id);
  const jr = await res.judgePromise;
  t("真实第1轮（问王婆家/几文钱/天亮再定/偏半步）：不触发 action、e707 at_risk、无 invalidated/分支/日志",
    jr && jr.recorded === 0 && (!jr.actions || jr.actions.length === 0)
    && s.worldTick.events.e707.status === "at_risk"
    && invCount(s) === 0 && s.branch.active === false
    && s.branch.brokenAnchors.length === 0
    && !(s.plotActionLog && s.plotActionLog.length));
}

/* ---------- 4. 知识先落账再 action：plknow 先写 at_risk，再同步兜底 invalidated ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  const kr = T.applyPlotKnowReply(knowReply([K_TIGER], ROUND2_REAL), trav, { reply: ROUND2_REAL });
  const s1 = P.load(st.id);
  t("chat 顺序第1步：plknow 落账（只到 at_risk、无 invalidated）",
    kr.learn.length === 1 && s1.worldTick.events.e707.status === "at_risk"
    && invCount(s1) === 0 && s1.branch.active === false);
  const res = T.applyPlotBranchReply(ROUND2_REAL, trav, { textFallback: true, _knowApplied: true });
  const s2 = P.load(st.id);
  const stt = assertAppliedState(s2, T);
  t("chat 顺序第2步：候选行动校验看到本轮新知识，同步兜底 propose→apply 生效",
    res.recorded === 1 && res.syncFallback === true && stt.ok,
    json({ rec: res.recorded, ev: s2.worldTick.events, branch: s2.branch }));
}

/* ---------- 5. 直接入口带 plknow+plact / plknow+fallback：内部也先知识后行动 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  const act = { actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true }] };
  const raw = "王婆应下买卖。\n<!-- <plknow>" + JSON.stringify({ learn:[K_TIGER] }) + "</plknow> -->\n"
    + "<!-- <plact>" + JSON.stringify(act) + "</plact> -->";
  const res = T.applyPlotBranchReply(raw, trav, { textFallback: true });
  const s = P.load(st.id);
  t("直接入口 plknow+plact：知识先落账→plact 校验通过并 apply（auto=model_action）",
    res.auto === "model_action" && res.recorded === 1
    && res.text === "王婆应下买卖。"
    && !!s.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"]
    && s.worldTick.events.e707.status === "invalidated"
    && s.worldTick.events.e708.status === "invalidated"
    && s.worldTick.events.e709.status === "at_risk"
    && s.worldTick.events.e711.status === "canon"
    && s.branch.active === true && s.branch.brokenAnchors[0].refId === "e707",
    json({ res: { auto: res.auto, rec: res.recorded, text: res.text }, st: s.worldTick.events }));

  const c2 = mkPureCtx();
  const x2 = mkTrav(c2.T, c2.P, "rewrite");
  const raw2 = ROUND2_REAL + "\n<!-- <plknow>" + JSON.stringify({ learn:[K_TIGER] }) + "</plknow> -->";
  const res2 = c2.T.applyPlotBranchReply(raw2, x2.trav, { textFallback: true });
  const s2 = c2.P.load(x2.st.id);
  const st2 = assertAppliedState(s2, c2.T);
  t("直接入口 plknow+真实第2轮文本：知识先落账→同步兜底命中（无需预先 addTiger）",
    res2.recorded === 1 && res2.syncFallback === true && st2.ok
    && s2.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence === 0.8,
    json({ rec: res2.recorded, sync: res2.syncFallback, ev: s2.worldTick.events }));
}

/* ---------- 6. judge 永不 resolve：兜底已同步生效，不被阻塞/不改状态 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  installJudge(ctx, () => new Promise(function(){}), []);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(ROUND2_REAL, trav, { textFallback: true });
  const s = P.load(st.id);
  const stt = assertAppliedState(s, T);
  t("judge 永不 resolve：applyPlotBranchReply 同步返回时 e707/e708 已 invalidated、分支已 active",
    res.auto === "judge_pending" && !!res.judgePromise
    && res.recorded === 1 && res.syncFallback === true && stt.ok);
  const res2 = T.applyPlotBranchReply(ROUND2_REAL + "（下一轮补充）", trav, { textFallback: true });
  const s2 = P.load(st.id);
  t("judge 悬而未决时下一轮：兜底仍执行（重复候选去重、不阻塞/不重复失效/不重复日志）",
    res2.auto === "judge_busy" && res2.duplicates === 1 && res2.recorded === 0
    && invCount(s2) === 2 && s2.branch.brokenAnchors.length === 1
    && s2.plotActionLog.length === 1,
    json({ auto: res2.auto, rec: res2.recorded, dup: res2.duplicates,
      inv: invCount(s2), log: s2.plotActionLog.length }));
}

/* ---------- 7. judge resolve 空 / breaks 非空 / learn-only：兜底结果保留、不重复 invalidated ---------- */
{
  async function withJudge(parsed, preKnow, reply){
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.resolve(typeof parsed === "string" ? parsed : JSON.stringify(parsed)), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    if(preKnow) addTiger(T, trav);
    const res = T.applyPlotBranchReply(reply || ROUND2_REAL, trav, { textFallback: true });
    const before = P.load(st.id);
    const jr = await res.judgePromise;
    const after = P.load(st.id);
    return { res, jr, before, after, calls, T };
  }
  {
    const r = await withJudge({ breaks:[], learn:[], actions:[] }, true);
    const stt = assertAppliedState(r.after, r.T);
    t("judge resolve 空：兜底结果仍存在、不重复 invalidated（e707/e708 各一次）、分支/日志正确",
      r.res.recorded === 1 && stt.ok && invCount(r.after) === 2
      && r.after.branch.brokenAnchors.length === 1
      && r.after.plotActionLog.length === 1
      && r.after.plotActionLog[0].source === "fallback"
      && r.after.worldTick.appliedActionIds.length === 1,
      json({ jr: { auto: r.jr.auto, rec: r.jr.recorded, dup: r.jr.duplicates },
        ev: r.after.worldTick.events, log: r.after.plotActionLog }));
  }
  {
    const r = await withJudge({
      breaks:[{ kind:"event_prevented", refId:"e707", label:"李逵岭下借宿", eventIds:["e707"] }],
      learn:[], actions:[]
    }, true);
    const stt = assertAppliedState(r.after, r.T);
    t("judge resolve breaks 非空：兜底结果保留、break 映射重复候选去重不重复 invalidated/log",
      r.res.recorded === 1 && r.jr && r.jr.auto === "judge" && r.jr.recorded === 0
      && r.jr.duplicates === 1 && stt.ok && invCount(r.after) === 2
      && r.after.branch.brokenAnchors.length === 1
      && r.after.plotActionLog.length === 1
      && r.after.plotActionLog[0].source === "fallback"
      && r.after.worldTick.appliedActionIds.length === 1,
      json({ jr: { auto: r.jr.auto, rec: r.jr.recorded, dup: r.jr.duplicates },
        inv: invCount(r.after), log: r.after.plotActionLog }));
  }
  {
    const r = await withJudge({
      breaks:[], learn:[K_TIGER], actions:[]
    }, true);
    const stt = assertAppliedState(r.after, r.T);
    t("judge resolve learn-only：兜底结果保留、知识幂等、不重复 invalidated/log、分支正确",
      r.res.recorded === 1 && r.jr && r.jr.auto === "fallback" && r.jr.recorded === 1
      && Array.isArray(r.jr.actions) && r.jr.actions.length === 1
      && stt.ok && invCount(r.after) === 2
      && r.after.branch.brokenAnchors.length === 1
      && r.after.plotActionLog.length === 1
      && r.after.worldTick.appliedActionIds.length === 1,
      json({ jr: { auto: r.jr.auto, rec: r.jr.recorded, acts: r.jr.actions },
        ev: r.after.worldTick.events, log: r.after.plotActionLog }));
  }
  {
    /* 无主 plknow 知识、仅 judge learn 提供知识：同步兜底 null，judge learn 落账后再兜底 */
    const r = await withJudge({ breaks:[], learn:[K_TIGER], actions:[] }, false);
    const stt = assertAppliedState(r.after, r.T);
    t("仅 judge learn 带知识：同步不强求等待，learn 落账后兜底补跑仍一次 apply",
      r.jr && r.jr.auto === "fallback" && r.jr.learnApplied === 1 && r.jr.recorded === 1
      && stt.ok && invCount(r.after) === 2
      && r.after.plotActionLog.length === 1);
  }
}

/* ---------- 8. 主模型 plact 优先：不再重复兜底同一 action ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const act = { actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true }] };
  const raw = ROUND2_REAL + "\n<!-- <plact>" + JSON.stringify(act) + "</plact> -->";
  const res = T.applyPlotBranchReply(raw, trav, { textFallback: true });
  const s = P.load(st.id);
  t("主模型输出 plact：走统一入口、来源 model 写日志且不重复兜底（无 judgePromise、仅一次 apply）",
    res.auto === "model_action" && res.recorded === 1 && !res.judgePromise
    && res.syncFallback !== true
    && s.worldTick.appliedActionIds.length === 1
    && invCount(s) === 2 && s.branch.brokenAnchors.length === 1
    && Array.isArray(s.plotActionLog) && s.plotActionLog.length === 1
    && s.plotActionLog[0].source === "model"
    && s.plotActionLog[0].results[0].accepted === true
    && s.plotActionLog[0].results[0].applied === true,
    json({ auto: res.auto, rec: res.recorded, log: s.plotActionLog }));
  const res2 = T.applyPlotBranchReply(raw, trav, { textFallback: true });
  const s2 = P.load(st.id);
  t("plact 重放幂等：duplicate 不重复 apply/invalidated",
    res2.auto === "model_action" && res2.recorded === 0 && res2.duplicates === 1
    && invCount(s2) === 2 && s2.branch.brokenAnchors.length === 1
    && s2.worldTick.appliedActionIds.length === 1
    && s2.plotActionLog.length === 1);
}

/* ---------- 9. 无知识/否定/疑问/低置信不触发 ---------- */
{
  async function noTrigger(opts){
    const { T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    if(opts.tiger) addTiger(T, trav, opts.tiger === true ? {} : opts.tiger);
    const res = T.applyPlotBranchReply(opts.reply, trav, { textFallback: true });
    const jr = await res.judgePromise;
    const s = P.load(st.id);
    return !!(res.recorded === 0 && jr && jr.recorded === 0
      && invCount(s) === 0 && s.branch.active === false
      && s.branch.brokenAnchors.length === 0
      && !(s.plotActionLog && s.plotActionLog.length)
      && s.worldTick.events.e707.status === opts.expectStatus);
  }
  const noKnow = await noTrigger({ reply: ROUND2_REAL, tiger: false, expectStatus: "canon" });
  const neg = await noTrigger({ reply: "李逵不住王婆屋中，也不借宿，连夜赶路，明日再上岭。", tiger: true, expectStatus: "at_risk" });
  const q = await noTrigger({ reply: "李逵问：「王婆家院中门朝哪边开？这沂岭上怎的有虎？」", tiger: true, expectStatus: "at_risk" });
  const undecided = await noTrigger({ reply: "李逵道：「先看后住，天亮再定。」", tiger: true, expectStatus: "at_risk" });
  const low = await noTrigger({ reply: ROUND2_REAL, tiger: K_LOW, expectStatus: "at_risk" });
  t("无知识/否定/疑问/未决/低置信均不触发 action，事件状态与无日志正确",
    noKnow && neg && q && undecided && low,
    json({ noKnow, neg, q, undecided, low }));
}

/* ---------- 10. 幂等重放/重复 reply 不重复 apply/log；坏输入不抛 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const r1 = T.applyPlotBranchReply(ROUND2_REAL, trav, { textFallback: true });
  const j1 = await r1.judgePromise;
  const s1 = P.load(st.id);
  const snap1 = json({ ev: s1.worldTick.events, branch: s1.branch,
    ids: s1.worldTick.appliedActionIds, log: s1.worldTick.actionLog });
  const r2 = T.applyPlotBranchReply(ROUND2_REAL, trav, { textFallback: true });
  let j2 = null;
  if(r2 && r2.judgePromise) j2 = await r2.judgePromise;
  const s2 = P.load(st.id);
  const snap2 = json({ ev: s2.worldTick.events, branch: s2.branch,
    ids: s2.worldTick.appliedActionIds, log: s2.worldTick.actionLog });
  t("同一 reply 幂等重放：duplicate、不重复 apply/锚点/失效/日志",
    j1 && j1.recorded === 1 && r2.auto === "duplicate" && r2.recorded === 0
    && r2.duplicates === 1 && (j2 ? j2.recorded === 0 : true)
    && snap1 === snap2 && s2.branch.brokenAnchors.length === 1
    && invCount(s2) === 2 && s2.plotActionLog.length === 1
    && s2.worldTick.appliedActionIds.length === 1,
    json({ r2: { auto: r2.auto, rec: r2.recorded, dup: r2.duplicates },
      j2: j2 && { rec: j2.recorded, dup: j2.duplicates } }));

  const c2 = mkPureCtx();
  const x2 = mkTrav(c2.T, c2.P, "rewrite");
  c2.T.addPlotKnowledge(x2.trav, [Object.assign({}, K_TIGER)], {});
  const before = json(c2.P.load(x2.st.id));
  let threw = false;
  const rNull = c2.T.applyPlotBranchReply(null, x2.trav, { textFallback: true });
  const rUndef = c2.T.applyPlotBranchReply(undefined, x2.trav, { textFallback: true });
  const rBad = c2.T.applyPlotBranchReply("正文\n<!-- <plact>{bad json</plact> -->", x2.trav, { textFallback: true });
  const rBadKnow = c2.T.applyPlotBranchReply("正文\n<!-- <plknow>{bad json</plknow> -->", x2.trav, { textFallback: true });
  const s3 = c2.P.load(x2.st.id);
  t("坏输入（null/undefined/坏 plact/坏 plknow）不抛且不误触发/不改事件",
    !threw && rNull && rUndef && rBad && rBadKnow
    && s3.worldTick.events.e707.status === "at_risk"
    && invCount(s3) === 0 && s3.branch.active === false
    && !(s3.plotActionLog && s3.plotActionLog.length),
    json({ rNull: rNull && rNull.auto, rUndef: rUndef && rUndef.auto }));
}

/* ---------- 11. 模型输出空 plact 块仍应走文本兜底（P1-o） ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const replyEmpty = ROUND2_REAL + "\n<!-- <plact>{\"actions\":[]}</plact> -->";
  const r = T.applyPlotBranchReply(replyEmpty, trav, { textFallback: true });
  if(r && r.judgePromise) await r.judgePromise;
  const s = P.load(st.id);
  t("空 plact 块不短路：仍同步兜底 → e707/e708 invalidated、branch active",
    invCount(s) === 2 && s.worldTick.events.e707.status === "invalidated"
    && s.worldTick.events.e708.status === "invalidated"
    && s.worldTick.events.e709.status === "at_risk"
    && s.worldTick.events.e711.status === "canon"
    && s.branch.active === true && s.branch.brokenAnchors.length === 1,
    json({ ev: s.worldTick.events, branch: s.branch }));
}

/* ---------- 12. 空 plact + 空 plbranch 双空块仍走文本兜底（P1-p） ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const replyBoth = ROUND2_REAL
    + "\n<!-- <plact>{\"actions\":[]}</plact> -->"
    + "\n<!-- <plbranch>{\"breaks\":[]}</plbranch> -->";
  const r = T.applyPlotBranchReply(replyBoth, trav, { textFallback: true });
  if(r && r.judgePromise) await r.judgePromise;
  const s = P.load(st.id);
  t("空 plact+空 plbranch 不短路：仍同步兜底 → e707/e708 invalidated",
    invCount(s) === 2 && s.worldTick.events.e707.status === "invalidated"
    && s.worldTick.events.e708.status === "invalidated"
    && s.branch.active === true && s.branch.brokenAnchors.length === 1,
    json({ ev: s.worldTick.events, branch: s.branch }));
}

console.log("worldrules_order: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
})().catch(e => {
  console.error("worldrules_order fatal:", e && e.stack || e);
  process.exit(1);
});
