/* 原著线 P1-l · 自然行动提取完成态回归（纯 Node，无依赖、无网络）。
 * 覆盖：真实两轮摘要（第1轮天亮再定+虎知识不触发；第2轮已进王婆屋中/老母应下借宿/
 * 灶前拨火/端粥 → 自动提取 avoid_event → propose/apply → e707/e709 invalidated、
 * e711 at_risk、e720 canon、branch/ripple 限跳）；judge 只返回 learn 时仍走文本兜底；
 * 完成态场景/人物结果与否定/疑问/未决排除；无知识/低可信/无关风险/非事件 actor 不触发；
 * 坏输入不抛；幂等不重复 apply。 */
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
    get length(){ return Object.keys(m).length; },
    dump: () => Object.assign({}, m),
    restore: d => { Object.keys(m).forEach(k => delete m[k]); Object.assign(m, d || {}); }
  };
}
const NODES = [
  { id:"e707", stageId:"stage-00", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
    actorIds:["actor-李逵"], dependsOn:[], execution:"foreground", conditions:[], constraints:[] },
  { id:"e709", stageId:"stage-00", title:"李逵杀四虎", intent:"李逵怒杀四虎。",
    actorIds:["actor-李逵"], dependsOn:["e707"], execution:"background", conditions:[], constraints:[] },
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
const ROUND1_REPLY = "李逵回「天亮再定」，先把娘安置在王婆家院外，未借宿，自己守在门外。";
const ROUND2_REPLY = "李逵进王婆屋中，老母替他应下借宿；李逵蹲在灶前拨火，王婆端瓦罐舀粥，影子在墙上拉长；李逵蹲到老母面前拨着灶火不再作声。";
const ROUND2_NO_COMMIT_WORD = "李逵进王婆屋中，蹲在灶前拨火，王婆端瓦罐舀粥，影子在墙上拉长。";
const QUESTION_REPLY = "李逵把两把板斧往地上一顿，皱眉道：「这沂岭上怎的有虎？你莫不是哄我……先去看病罢。」他仍在质疑，既没答应绕路，也没说要去借宿，更未提避开沂岭或保个平安。";
const K_TIGER = { actorId:"actor-李逵", factId:"k-yiling-tiger", text:"岭上有猛虎",
  tags:["hazard", "place:yiling", "yiling_tiger"], source:"traveler", confidence:0.8 };
const K_UNRELATED = { actorId:"actor-李逵", factId:"k-shansi-bandit", text:"山下有劫匪",
  tags:["hazard", "place:shansi"], source:"traveler", confidence:0.8 };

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
function mkWorld(W, fact, actorId){
  const aid = actorId || "actor-李逵";
  const actors = {};
  actors[aid] = { id: aid, alive: true, knowledge: {} };
  if(fact) actors[aid].knowledge[fact.factId || "k-yiling-tiger"] = Object.assign({ id: fact.factId || "k-yiling-tiger" }, fact);
  if(!actors["actor-李逵"]) actors["actor-李逵"] = { id:"actor-李逵", alive:true, knowledge:{} };
  return {
    clock: { day:0, label:"" },
    actors: W.normalizeState({ actors: actors }).actors,
    events: W.normalizeState({ events: NODES.map(n => Object.assign({}, n)) }).events
  };
}
function assertAppliedState(st, T){
  const brief = PB.buildRippleBrief(st, T.plotEventsFor(st));
  const okStatus = st.worldTick.events.e707.status === "invalidated"
    && st.worldTick.events.e709.status === "invalidated"
    && st.worldTick.events.e711.status === "at_risk"
    && st.worldTick.events.e720.status === "canon"
    && invCount(st) <= 8 && invCount(st) === 2;
  const okBranch = st.branch.active === true && st.branch.state === "branch"
    && st.branch.brokenAnchors.length === 1
    && st.branch.brokenAnchors[0].kind === "event_prevented"
    && st.branch.brokenAnchors[0].refId === "e707"
    && st.branch.invalidatedEventIds.indexOf("e707") >= 0
    && st.branch.invalidatedEventIds.indexOf("e709") >= 0
    && st.branch.invalidatedEventIds.length <= 8
    && st.branch.invalidatedEventIds.indexOf("e720") < 0;
  const okBrief = brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.cues.some(c => c.eventId === "e707");
  return { okStatus, okBranch, okBrief };
}

(async function main(){
/* ---------- 1. 纯函数 infer：真实两轮摘要 + 完成态正例 ---------- */
{
  const { T, P, W } = mkPureCtx();
  const node = T.currentPlotNodeFor(mkTrav(T, P, "rewrite").st);
  const world = mkWorld(W, K_TIGER);

  t("infer：第1轮「天亮再定」+虎知识 → null，不产生 action",
    T.inferPlotActionFromText(ROUND1_REPLY, node, world, {}) === null);

  const hit = T.inferPlotActionFromText(ROUND2_REPLY, node, world, {});
  t("infer：第2轮完整摘要（进王婆屋中/老母应下借宿/灶前拨火/端粥）→ avoid_event 四字段",
    hit && hit.type === "avoid_event" && hit.actorId === "actor-李逵"
    && hit.eventId === "e707" && hit.factId === "k-yiling-tiger");

  const doneReplies = [
    ROUND2_REPLY,
    ROUND2_NO_COMMIT_WORD,
    "李逵已进了王婆家，放下板斧，解下板斧，坐在灶前。",
    "老母替他应下住下，李逵已在屋中坐下，王婆端粥；宿钱已付。",
    "李逵进了王婆家院中，柴门外入内，灶前拨火。",
    "李逵进王婆屋里，坐在屋里，王婆端来热汤。",
    "李逵进王婆屋中，老母替他应下借宿。"
  ];
  t("infer：入住/留宿完成态场景与人物结果（含无「借宿」承诺词的纯完成摘要）均提取",
    doneReplies.every(r => {
      const c = T.inferPlotActionFromText(r, node, world, {});
      return c && c.type === "avoid_event" && c.actorId === "actor-李逵" && c.eventId === "e707";
    }));

  const noHits = [
    "李逵道：「天亮再定。」",
    "李逵心道：先看，后住。",
    "李逵道：先看后住。",
    "我今晚不住下，也不借宿，明日再说。",
    "这地方不借宿，也不住下。",
    "李逵不住王婆屋中，连夜赶路。",
    "李逵没进王婆家，连夜赶路。",
    "李逵不进王婆屋，只在门外等天亮。",
    "李逵宿钱未付，转身离开。",
    "今晚在哪里借宿？",
    "你莫不是哄我，要借宿吗？",
    "王婆屋中门朝哪边开?",
    "李逵问：「王婆家院中门朝哪边开？」",
    "李逵说：进了王婆屋中又如何？",
    QUESTION_REPLY
  ];
  t("infer：否定（不住/不借宿/连夜赶路/没进王婆家）、疑问、未决（天亮再定/先看后住）、质疑均 null",
    noHits.every(r => T.inferPlotActionFromText(r, node, world, {}) === null),
    json(noHits.filter(r => T.inferPlotActionFromText(r, node, world, {}) !== null)));

  t("infer：无知识 → null",
    T.inferPlotActionFromText(ROUND2_REPLY, node, mkWorld(W, null), {}) === null);
  const low = mkWorld(W, Object.assign({}, K_TIGER, { confidence: 0.3 }));
  t("infer：低 confidence（0.3 < 0.6）→ null",
    T.inferPlotActionFromText(ROUND2_REPLY, node, low, {}) === null);
  const unrelated = mkWorld(W, K_UNRELATED);
  t("infer：无关风险/地点知识 → null（不误配当前事件）",
    T.inferPlotActionFromText(ROUND2_REPLY, node, unrelated, {}) === null);
  const otherActor = mkWorld(W, Object.assign({}, K_TIGER, { actorId:"actor-其他" }), "actor-其他");
  t("infer：知识只在非事件 actor 身上 → null（action actor 必须是事件 actor）",
    T.inferPlotActionFromText(ROUND2_REPLY, node, otherActor, {}) === null);

  const bads = [null, undefined, 42, {}, [], "", "   ", "<script>alert(1)</script>", ROUND2_REPLY];
  t("infer：坏输入/坏节点/坏世界不抛且安全返回",
    bads.slice(0, 8).every(x => T.inferPlotActionFromText(x, node, world, {}) === null)
    && T.inferPlotActionFromText(ROUND2_REPLY, null, world, {}) === null
    && T.inferPlotActionFromText(ROUND2_REPLY, node, null, {}) === null
    && T.inferPlotActionFromText(ROUND2_REPLY, node, {}, {}) === null
    && T.inferPlotActionFromText(ROUND2_REPLY, node, world, null) !== null);
}

/* ---------- 2. 真实两轮运行时：judge 只回 learn 仍走兜底，自动 propose→apply ---------- */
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
  const res = T.applyPlotBranchReply(ROUND2_REPLY, trav, {
    playerText: "王婆提灯来请，先喝热汤，天亮前不上岭",
    textFallback: true,
    onAsyncResult: function(r){ asyncRes.push(r); }
  });
  t("无 plact 时统一入口返回异步 judgePromise（judge 待执行）",
    res.auto === "judge_pending" && !!res.judgePromise,
    json({ auto: res.auto, hasP: !!res.judgePromise }));
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  const stt = assertAppliedState(s, T);
  t("自动判定确实调用 judge 一次（noEvents/_pbJudge 防循环标志）",
    calls.length === 1 && calls[0].extra && calls[0].extra._pbJudge === true
    && calls[0].extra.noEvents === true,
    json({ calls: calls.length, extra: calls[0] && calls[0].extra }));
  t("judge 仅返回 learn 时仍触发完成态兜底：extract→propose 通过→apply，状态/分支/幕间正确",
    jr && jr.learnApplied === 1 && jr.recorded === 1 && jr.actions.length === 1
    && jr.actions[0].type === "avoid_event" && jr.actions[0].eventId === "e707"
    && jr.actionResults[0] && jr.actionResults[0].accepted === true
    && jr.actionResults[0].applied === true
    && stt.okStatus && stt.okBranch && stt.okBrief,
    json({ auto: jr && jr.auto, recorded: jr && jr.recorded, actions: jr && jr.actions,
      status: s.worldTick.events, branch: s.branch }));
  t("异步结果回调收到 applied 结果（chat 可刷新世界推进/分岔提示）",
    asyncRes.length === 1 && asyncRes[0].recorded === 1 && asyncRes[0].branchBecameActive === true);
  t("plotActionLog 记录 fallback 候选通过；worldTick actionLog/log 有 action/event 变更",
    Array.isArray(s.plotActionLog) && s.plotActionLog.length === 1
    && s.plotActionLog[0].source === "fallback"
    && s.plotActionLog[0].actions[0].actorId === "actor-李逵"
    && s.plotActionLog[0].actions[0].factId === "k-yiling-tiger"
    && s.plotActionLog[0].results[0].accepted === true
    && s.plotActionLog[0].results[0].applied === true
    && Array.isArray(s.worldTick.actionLog) && s.worldTick.actionLog.length >= 1
    && s.worldTick.actionLog[0].type === "action"
    && s.worldTick.actionLog[0].eventId === "e707"
    && Array.isArray(s.worldTick.actionLog[0].changes)
    && s.worldTick.actionLog[0].changes.some(c => c.kind === "event_status" && c.eventId === "e707" && c.to === "invalidated")
    && Array.isArray(s.worldTick.log)
    && s.worldTick.log.some(e => e && Array.isArray(e.changes)
      && e.changes.some(c => c && c.type === "event_status" && c.eventId === "e707")),
    json({ log: s.plotActionLog, actionLog: s.worldTick.actionLog, worldLog: s.worldTick.log }));
  t("候选日志字段精确记录 avoid_event/actor/event/fact",
    !!T.inferPlotActionFromText(ROUND2_REPLY, T.currentPlotNodeFor(s),
      s.worldTick, {})
    && s.worldTick.actionLog[0].actorId === "actor-李逵"
    && s.worldTick.actionLog[0].actionType === "avoid_event");
}

/* ---------- 3. 第1轮运行时：天亮再定 + 虎知识只 at_risk、不产生 action ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({ breaks:[], learn:[], actions:[] })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(ROUND1_REPLY, trav, { playerText: "天亮再定", textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  t("第1轮运行时：天亮再定不提取 action，e707 保持 at_risk、无 invalidated、分支不激活、无候选日志",
    jr && jr.recorded === 0 && (!jr.actions || jr.actions.length === 0)
    && s.worldTick.events.e707.status === "at_risk"
    && invCount(s) === 0 && s.branch.active === false
    && s.branch.brokenAnchors.length === 0
    && !(s.plotActionLog && s.plotActionLog.length));
}

/* ---------- 4. judge actions 显式路径：真实第2轮文本 actions 解析并应用 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.7, timeOk:true, evidence:"李逵进王婆屋中，老母应下借宿" }]
  })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  /* P1-n：文本兜底已同步先执行；此处用不命中兜底的正文单独验证 judge actions 路径。 */
  const res = T.applyPlotBranchReply("李逵沉默片刻，没有立刻答应。", trav, { textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  const stt = assertAppliedState(s, T);
  t("judge 显式 actions 解析→propose→apply 通过，状态/分支/幕间正确且日志来源 judge",
    calls.length === 1 && jr && jr.auto === "judge" && jr.recorded === 1
    && stt.okStatus && stt.okBranch && stt.okBrief
    && s.plotActionLog && s.plotActionLog[0].source === "judge"
    && s.plotActionLog[0].results[0].applied === true);
}

/* ---------- 5. 判定不可用/失败：纯完成态文本（无借宿承诺词）兜底也能 apply ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(ROUND2_NO_COMMIT_WORD, trav, { textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  const stt = assertAppliedState(s, T);
  t("判定不可用 → 纯完成态（进王婆屋中/灶前拨火/端粥，无「借宿」词）兜底提取并 apply",
    jr && jr.auto === "fallback" && jr.recorded === 1
    && stt.okStatus && stt.okBranch && stt.okBrief
    && s.plotActionLog && s.plotActionLog[0].source === "fallback");
}

/* ---------- 6. 运行时否定/疑问/质疑不触发，事件保持 at_risk ---------- */
{
  async function noTrigger(reply){
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.resolve(JSON.stringify({ breaks:[], learn:[], actions:[] })), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav);
    const res = T.applyPlotBranchReply(reply, trav, { textFallback: true });
    const jr = await res.judgePromise;
    const s = P.load(st.id);
    return !!(jr && jr.recorded === 0 && (!jr.actions || jr.actions.length === 0)
      && s.worldTick.events.e707.status === "at_risk"
      && invCount(s) === 0 && s.branch.active === false
      && !(s.plotActionLog && s.plotActionLog.length));
  }
  const okNeg = await noTrigger("李逵不住王婆屋中，连夜赶路，明日再说。");
  const okQ = await noTrigger("李逵问：「王婆屋中门朝哪边开?」");
  const okUndecided = await noTrigger("李逵道：「先看后住，天亮再定。」");
  const okQuestion = await noTrigger(QUESTION_REPLY);
  t("运行时否定（不住/连夜赶路）、疑问（门朝哪边开）、未决（先看后住/天亮再定）、旧质疑均不触发",
    okNeg && okQ && okUndecided && okQuestion);
}

/* ---------- 7. 幂等：同一候选重复 propose/apply 不重复失效/锚点/日志 ---------- */
{
  const { T, P, W } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const s0 = P.load(st.id);
  const node = T.currentPlotNodeFor(s0);
  const cand = T.inferPlotActionFromText(ROUND2_REPLY, node, s0.worldTick, {});
  const prop = T.proposePlotAction(trav, cand, {});
  const a1 = T.applyPlotAction(trav, cand, {});
  const s1 = P.load(st.id);
  const snap1 = json({ ev: s1.worldTick.events, branch: s1.branch, ids: s1.worldTick.appliedActionIds });
  const a2 = T.applyPlotAction(trav, cand, {});
  const s2 = P.load(st.id);
  const snap2 = json({ ev: s2.worldTick.events, branch: s2.branch, ids: s2.worldTick.appliedActionIds });
  t("同一候选重复 apply：第二次 duplicate、不重复锚点/失效/状态与 appliedActionIds",
    cand && prop && prop.accepted === true
    && a1.applied === true && a1.accepted === true
    && a2.accepted === true && a2.duplicate === true && a2.applied === false
    && snap1 === snap2
    && s2.branch.brokenAnchors.length === 1
    && s2.worldTick.events.e707.status === "invalidated"
    && s2.worldTick.events.e720.status === "canon");
}

console.log("worldrules_infer: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
})().catch(e => {
  console.error("worldrules_infer fatal:", e && e.stack || e);
  process.exit(1);
});
