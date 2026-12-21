/* 原著线 P2-a · 时间推进自动触发（跨天/离场/章末后台 tick）回归（纯 Node，无依赖、无网络）。
 * 覆盖：runBackgroundTick/advanceWorldDay 导出与幂等、跨天钩子、plotrun completeNode
 * 离场/章末（含 stage 切换）自动 tick、canon/非 plotline/无 plotrun/坏 trav 不触发不抛、
 * 无 LLM/judge 调用、不写聊天历史、不破坏 action 机制、旧存档兼容、UI 静态接线。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
const appChrSrc = fs.readFileSync(path.join(WWW, "js", "app_character.js"), "utf8");
const WT = require(path.join(WWW, "rp", "worldtick.js"));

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
    dump: () => Object.assign({}, m)
  };
}
const NODES = [
  { id:"e707", stageId:"stage-00", title:"李逵背娘夜过沂岭", intent:"李逵背母夜过沂岭回乡。",
    actorIds:["actor-李逵"], dependsOn:[], execution:"foreground", conditions:[], constraints:[] },
  { id:"e709", stageId:"stage-00", title:"李逵杀四虎", intent:"李逵怒杀四虎。",
    actorIds:["actor-李逵"], dependsOn:["e707"], execution:"background", conditions:[], constraints:[] },
  { id:"e801", stageId:"stage-01", title:"回山诉说", intent:"李逵回山诉说遭遇。",
    actorIds:["actor-李逵"], dependsOn:[], execution:"background", conditions:[], constraints:[] }
];
const WC = {
  name: "水浒传测试",
  directorDefinitions: [{
    title: "水浒传",
    stages: [
      { id:"stage-00", title:"第一幕", description:"李逵回乡。", nodeIds:["e707","e709"], completion:false },
      { id:"stage-01", title:"第二幕", description:"回山。", nodeIds:["e801"], completion:false }
    ],
    nodes: NODES,
    events: NODES.map(n => Object.assign({}, n)),
    characters: [{ id:"actor-李逵", name:"李逵" }, { id:"actor-其他", name:"其他人物" }],
    coverage: { complete:true, gaps:[] }
  }]
};
function mkPureCtx(){
  const ls = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, localStorage: ls,
    getWorldcard: id => (id === "r1" ? WC : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/worldtick.js", "rp/worldrules.js", "rp/traverse.js"]){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  const ev = s => vm.runInContext(s, ctx);
  return { ctx, ls, ev, T: ev("RP_TRAVERSE"), P: ev("RP_PLOTRUN"), W: ev("RP_WORLDTICK") };
}
function mkTrav(T, P, directorMode, stageId){
  const st = P.start("r1", stageId || "stage-00");
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: st.id, directorMode: directorMode || "rewrite" });
  T.syncPlotBranch(trav);
  return { st, trav };
}
function addTiger(T, trav, conf){
  return T.addPlotKnowledge(trav, [{
    actorId:"actor-李逵", factId:"k-yiling-tiger", text:"沂岭有虎",
    tags:["yiling_tiger"], source:"traveler", confidence: conf === undefined ? 0.9 : conf
  }], {});
}
function installCounters(ctx){
  const calls = { net: 0, llm: 0 };
  ctx.RP_NET = {
    complete: function(){ calls.net++; return Promise.resolve("{}"); }
  };
  ctx.LLM = { resolve: function(){ calls.llm++; return { base:"http://x", key:"k", model:"m" }; } };
  return calls;
}

/* ---------- 0. 静态接线与导出 ---------- */
{
  const { T, P } = mkPureCtx();
  t("traverse 导出 runBackgroundTick/advanceWorldDay/travForPlotrun",
    typeof T.runBackgroundTick === "function" && typeof T.advanceWorldDay === "function"
    && typeof T.travForPlotrun === "function"
    && ["runBackgroundTick","advanceWorldDay","travForPlotrun"].every(k => travSrc.indexOf(k) >= 0));
  t("app_character 点日程/日历跨天接线到 RP_TRAVERSE.advanceWorldDay",
    appChrSrc.indexOf("_plBgAfterDayAdvance") >= 0
    && appChrSrc.indexOf("RP_TRAVERSE.advanceWorldDay") >= 0
    && /pointsAdvance[\s\S]{0,1200}_plBgAfterDayAdvance/.test(appChrSrc)
    && /calendarNext[\s\S]{0,2200}_plBgAfterDayAdvance/.test(appChrSrc));
  t("worldtick 归一化/日志保留 reason/lastTickKey",
    WT.normalizeState({ lastTickKey:"leave_scene|node:n1", lastTickReason:"leave_scene",
      log:[{ day:1, reason:"leave_scene", changes:[] }] }).lastTickKey === "leave_scene|node:n1"
    && WT.normalizeState({ lastTickReason:"leave_scene" }).lastTickReason === "leave_scene"
    && WT.normalizeState({ log:[{ day:1, reason:"leave_scene", changes:[] }] }).log[0].reason === "leave_scene");
  t("plotrun 导出仍保持原有接口且 completeNode 存在", typeof P.completeNode === "function");
}

/* ---------- 1. 跨天后台 API：day+1/log reason/持久化/幂等/无 LLM/judge ---------- */
{
  const { ctx, ls, T, P } = mkPureCtx();
  const calls = installCounters(ctx);
  const { st, trav } = mkTrav(T, P, "rewrite");
  T.syncWorldTick(trav);
  t("初始 worldTick day=0 无 log/actionLog",
    P.load(st.id).worldTick.clock.day === 0
    && (P.load(st.id).worldTick.log || []).length === 0
    && (P.load(st.id).worldTick.actionLog || []).length === 0);
  const r1 = T.advanceWorldDay(trav, 1, "time_advance", { key: "points:r1:2026-01-01" });
  const s1 = P.load(st.id);
  t("advanceWorldDay 后台 tick：ok/changed/state.day+1/log reason/actionLog reason/branch",
    r1.ok === true && r1.changed === true && r1.duplicate === false
    && r1.state && r1.state.clock.day === 1
    && s1.worldTick.clock.day === 1
    && s1.worldTick.log.length === 1 && s1.worldTick.log[0].day === 1
    && s1.worldTick.log[0].reason === "time_advance"
    && Array.isArray(s1.worldTick.actionLog)
    && s1.worldTick.actionLog.some(e => e && e.reason === "time_advance")
    && json(r1.branch) === json(s1.branch)
    && s1.lastTickKey === "time_advance|points:r1:2026-01-01");
  const logLen = s1.worldTick.log.length, alogLen = s1.worldTick.actionLog.length;
  const r2 = T.advanceWorldDay(trav, 1, "time_advance", { key: "points:r1:2026-01-01" });
  const s2 = P.load(st.id);
  t("同 key 重复调用幂等：day 不变、log/actionLog 不重复",
    r2.ok === true && r2.changed === false && r2.duplicate === true
    && s2.worldTick.clock.day === 1
    && s2.worldTick.log.length === logLen
    && s2.worldTick.actionLog.length === alogLen);
  const r3 = T.runBackgroundTick(trav, { days: 1, reason: "time_advance", key: "points:r1:2026-01-02" });
  const s3 = P.load(st.id);
  t("不同日期 key 可继续跨天：day+1 且 log reason 追加",
    r3.ok && r3.changed && r3.duplicate === false
    && s3.worldTick.clock.day === 2
    && s3.worldTick.log.length === logLen + 1
    && s3.worldTick.log[s3.worldTick.log.length - 1].reason === "time_advance");
  t("后台 tick 无 LLM/judge 调用",
    calls.net === 0 && calls.llm === 0);
  /* 不写聊天历史/全局键：只允许 nd_plotrun_/nd_trav_ */
  const extraKeys = Object.keys(ls.dump()).filter(k => k.indexOf("nd_plotrun_") !== 0 && k.indexOf("nd_trav_") !== 0);
  t("后台 tick 不写聊天历史或其它全局键", extraKeys.length === 0);
  /* 重复 reason 无显式 key 也幂等（同原因+同世界日/触发） */
  const r4 = T.advanceWorldDay(trav, 1, "time_advance");
  const day4 = P.load(st.id).worldTick.clock.day;
  const log4 = P.load(st.id).worldTick.log.length;
  const r5 = T.advanceWorldDay(trav, 1, "time_advance");
  const s5 = P.load(st.id);
  t("缺省 key 重复同原因调用幂等，不重复推进/重复 log",
    r4.ok && r4.changed && day4 === 3
    && r5.ok && r5.duplicate === true && r5.changed === false
    && s5.worldTick.clock.day === 3 && s5.worldTick.log.length === log4);
  /* 恰好调用一次 wt.tick：包一层计数 */
  const origTick = ctx.RP_WORLDTICK.tick;
  let tickCount = 0;
  ctx.RP_WORLDTICK.tick = function(state, opts){ tickCount++; return origTick(state, opts); };
  const r6 = T.runBackgroundTick(trav, { days: 1, reason: "leave_scene", key: "node:r1:e999" });
  t("一次后台 tick 恰好调用 RP_WORLDTICK.tick 一次",
    r6.ok && r6.changed && tickCount === 1 && r6.state.clock.day === 4
    && r6.state.log[r6.state.log.length - 1].reason === "leave_scene");
  ctx.RP_WORLDTICK.tick = origTick;
}

/* ---------- 2. 背景 tick 按规则推进计划/事件，但知识不自动 invalidated ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = installCounters(ctx);
  const { st, trav } = mkTrav(T, P, "rewrite");
  T.syncWorldTick(trav);
  addTiger(T, trav, 0.9);
  const before = P.load(st.id);
  t("知识写入后仅 at_risk（既有原则）",
    before.worldTick.events.e707.status === "at_risk"
    && Object.values(before.worldTick.events).every(e => e.status !== "invalidated"));
  const r = T.runBackgroundTick(trav, { days: 1, reason: "time_advance", key: "day:1" });
  const after = P.load(st.id);
  t("背景 tick 推进时钟并保留计划/风险状态，不因知识自动 invalidated",
    r.ok && after.worldTick.clock.day === 1
    && after.worldTick.events.e707.status === "at_risk"
    && Object.values(after.worldTick.events).every(e => e.status !== "invalidated")
    && after.branch && after.branch.active === false
    && /另寻安顿|规避/.test((after.worldTick.actors["actor-李逵"].plan[0] || {}).label || ""));
  t("背景 tick 仍无 LLM/judge 调用", calls.net === 0 && calls.llm === 0);
  /* action 机制不受影响：已有/appliedActionIds 保留 */
  const good = { type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true };
  const app = T.applyPlotAction(trav, good, {});
  const sAct = P.load(st.id);
  t("背景 tick 不阻断 action 机制（失败语义/原有入口仍可应用）",
    app.ok === true && (app.applied === true || app.duplicate === true)
    && Array.isArray(sAct.worldTick.appliedActionIds) && sAct.worldTick.appliedActionIds.length === 1
    && sAct.worldTick.actionLog.some(e => e && e.type === "action" || (e && e.actionId)));
  const rAfterAct = T.runBackgroundTick(trav, { days: 1, reason: "time_advance", key: "day:2" });
  const sAfterAct = P.load(st.id);
  t("action 之后跨天仍保留 appliedActionIds 与既有 invalidated 结果",
    rAfterAct.ok && sAfterAct.worldTick.clock.day === 2
    && sAfterAct.worldTick.appliedActionIds.length === 1
    && sAfterAct.worldTick.events.e707.status === "invalidated");
}

/* ---------- 3. 跨天模拟 / 点日程 advanceDays 联动世界时钟（mock 日期推进） ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = installCounters(ctx);
  const { st, trav } = mkTrav(T, P, "rewrite");
  T.syncWorldTick(trav);
  /* mock 日历推进：同一日期 key 重复点击幂等；下一天继续推进 */
  const d1 = T.advanceWorldDay(trav, 1, "time_advance", { key: "calendar:r1::2026-01-02" });
  const d2 = T.advanceWorldDay(trav, 1, "time_advance", { key: "calendar:r1::2026-01-02" });
  const d3 = T.advanceWorldDay(trav, 1, "time_advance", { key: "calendar:r1::2026-01-03" });
  const s = P.load(st.id);
  t("mock 日期推进：day+1 一次，重复同 day 幂等，次日继续 day+1",
    d1.ok && d1.changed && d2.ok && d2.duplicate && !d2.changed
    && d3.ok && d3.changed && s.worldTick.clock.day === 2
    && s.worldTick.log.length === 2
    && s.worldTick.log.every(l => l.reason === "time_advance"));
  /* delta>1 一次推进多天 */
  const d4 = T.advanceWorldDay(trav, 3, "time_advance", { key: "calendar:r1::2026-01-06" });
  const s4 = P.load(st.id);
  t("advanceWorldDay(days=3) 一次 tick 推进 3 天",
    d4.ok && s4.worldTick.clock.day === 5
    && s4.worldTick.log[s4.worldTick.log.length - 1].day === 5);
  t("跨天模拟全程无 LLM/judge 调用", calls.net === 0 && calls.llm === 0);
}

/* ---------- 4. 离场（completeNode）与章末（幕完成/切换 stage）自动 tick ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = installCounters(ctx);
  const { st, trav } = mkTrav(T, P, "rewrite");
  T.syncWorldTick(trav);
  const histKey = "nd_hist_r1_默认";
  localStorageSeed(ctx, histKey, JSON.stringify([{ role:"user", content:"原历史" }]));
  const histBefore = ctx.localStorage.getItem(histKey);
  P.completeNode(st, "e707", "走");
  let s1 = P.load(st.id);
  t("离开节点（completeNode 非幕末）→ 后台 tick days=1 reason=leave_scene",
    s1.worldTick.clock.day === 1
    && s1.worldTick.log.length === 1
    && s1.worldTick.log[0].reason === "leave_scene"
    && s1.currentNodeId === "e709");
  const logLen = s1.worldTick.log.length;
  P.completeNode(st, "e707", "走");
  let s1b = P.load(st.id);
  t("同一节点重复 completeNode 不重复 tick",
    s1b.worldTick.clock.day === 1 && s1b.worldTick.log.length === logLen);
  P.completeNode(st, "e709", "杀虎");
  let s2 = P.load(st.id);
  t("章末（本幕最后一个节点完成）→ 一次 chapter_end tick",
    s2.worldTick.clock.day === 2
    && s2.worldTick.log.length === logLen + 1
    && s2.worldTick.log[s2.worldTick.log.length - 1].reason === "chapter_end"
    && s2.stageId === "stage-01" && s2.currentNodeId === "e801" && P.isFinished(s2) === false);
  const s2day = s2.worldTick.clock.day, s2log = s2.worldTick.log.length;
  P.completeNode(st, "e709", "杀虎");
  let s2b = P.load(st.id);
  t("章末重复 completeNode 不再 tick",
    s2b.worldTick.clock.day === s2day && s2b.worldTick.log.length === s2log);
  /* 已章末的旧幕不会在进入下一幕时重复 tick */
  const stNext = P.start("r1", "stage-01");
  const sOld = P.load(st.id);
  t("进入下一幕不重复 tick 已章末的旧幕",
    sOld.worldTick.clock.day === s2day && sOld.worldTick.log.length === s2log
    && stNext && stNext.stageId === "stage-01" && stNext.id !== st.id);
  /* 未完成时切换 stage（save 检测 stageId 变化）→ chapter_end tick 一次 */
  const { st: swSt, trav: swTrav } = mkTrav(T, P, "rewrite", "stage-00");
  T.syncWorldTick(swTrav);
  P.completeNode(swSt, "e707", "走"); /* 离场 day=1 */
  swSt.stageId = "stage-01";
  P.save(swSt);
  const sw1 = P.load(swSt.id);
  t("切换 stage 时后台 tick days=1 reason=chapter_end 一次",
    sw1.worldTick.clock.day === 2
    && sw1.worldTick.log[sw1.worldTick.log.length - 1].reason === "chapter_end");
  const swDay = sw1.worldTick.clock.day, swLog = sw1.worldTick.log.length;
  P.save(swSt);
  const sw2 = P.load(swSt.id);
  t("同一 stage 切换重复 save 不重复 tick",
    sw2.worldTick.clock.day === swDay && sw2.worldTick.log.length === swLog);
  t("离场/章末触发全程无 LLM/judge 调用", calls.net === 0 && calls.llm === 0);
  t("不写聊天历史", ctx.localStorage.getItem(histKey) === histBefore);
}

/* ---------- 5. canon / 非 plotline / 无 plotrun / 坏 trav 不触发不抛 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = installCounters(ctx);
  const { st, trav } = mkTrav(T, P, "canon");
  T.syncWorldTick(trav);
  const rCanon = T.runBackgroundTick(trav, { days: 1, reason: "time_advance", key: "x1" });
  const sCanon0 = P.load(st.id).worldTick;
  t("canon 原著档不触发后台 tick（day/log 不变，不改事件）",
    sCanon0.clock.day === 0 && (sCanon0.log || []).length === 0
    && rCanon.ok === false && rCanon.changed === false && rCanon.skipped === "canon"
    && Object.values(sCanon0.events).every(e => e.status === "canon"));
  /* canon 下 completeNode 也不触发 */
  P.completeNode(st, "e707", "走");
  const sCanon1 = P.load(st.id);
  t("canon 会话离场 completeNode 不触发后台 tick",
    sCanon1.worldTick.clock.day === 0 && (sCanon1.worldTick.log || []).length === 0);

  /* 非 plotline 会话 */
  const soul = T.newSession({ mode:"soul", worldKind:"book", worldId:"r1", plotrunId: st.id });
  const rSoul = T.runBackgroundTick(soul, { days: 1, reason: "time_advance", key: "x2" });
  const rBody = T.advanceWorldDay({ mode:"body", plotrunId: st.id }, 1, "leave_scene");
  t("非 plotline 会话不触发且不抛",
    rSoul.ok === false && rSoul.changed === false && rSoul.error === "not_plotline"
    && rBody.ok === false && rBody.changed === false);

  /* plotline 但无 plotrunId / 旧 trav 无 plotrun */
  const noRun = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId:"" });
  const rNoRun = T.runBackgroundTick(noRun, { days: 1, reason: "leave_scene", key: "x3" });
  t("plotline 无 plotrunId 旧 trav 不触发不抛",
    rNoRun.ok === false && rNoRun.changed === false && rNoRun.error === "not_plotline");
  const missingRun = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1", plotrunId:"ghost-pr" });
  const rMissing = T.runBackgroundTick(missingRun, { days: 1, reason: "leave_scene", key: "x4" });
  t("plotline 指向不存在 plotrun 不触发不抛",
    rMissing.ok === false && rMissing.changed === false && rMissing.error === "no_state");

  /* 坏 trav / 坏 opts 不抛 */
  let badOk = true;
  try{
    const bads = [null, undefined, "", 123, true, {}, { mode:"plotline" }, { mode:"plotline", plotrunId:{} },
      { mode:"plotline", plotrunId:"__proto__" }];
    for(const b of bads){
      const r = T.runBackgroundTick(b, { days: 1, reason: "leave_scene", key: "bad" });
      const r2 = T.advanceWorldDay(b, 1, "time_advance");
      if(!r || r.ok === true || !r2 || r2.ok === true) badOk = false;
    }
    /* 合法会话 + 坏 opts 不抛 */
    const good = mkTrav(T, P, "rewrite").trav;
    T.runBackgroundTick(good, null);
    T.runBackgroundTick(good, "bad-opts");
    T.runBackgroundTick(good, []);
    T.runBackgroundTick(good, { days:"abc", reason:{ bad:1 }, key:{} });
    T.advanceWorldDay(good, "abc", null);
    T.advanceWorldDay(good, -5, "leave_scene");
  }catch(e){ badOk = false; }
  t("坏 trav / 坏 opts / 坏 days 不抛", badOk);
  /* 无 plotrun 的旧 plotrun state completeNode 不抛也不写世界 */
  let legacyOk = true;
  try{
    const oldId = "oldpr";
    ctx.localStorage.setItem("nd_plotrun_" + oldId, JSON.stringify({
      v:1, id:oldId, runId:"r1", stageId:"stage-00", currentNodeId:"e707",
      completedNodeIds:[], choices:[], startedAt:1, updatedAt:1
    }));
    const old = P.load(oldId);
    P.completeNode(old, "e707", "走");
    legacyOk = P.load(oldId) && P.load(oldId).completedNodeIds.indexOf("e707") >= 0;
  }catch(e){ legacyOk = false; }
  t("无 plotrun 绑定的旧进度 completeNode 不抛、不写世界", legacyOk);
  t("不触发路径全程无 LLM/judge 调用", calls.net === 0 && calls.llm === 0);
}

/* ---------- 6. 旧存档 worldTick 兼容 + 幂等标记恢复 ---------- */
{
  const { ctx, T, P, W } = mkPureCtx();
  const oldId = "oldpr2";
  ctx.localStorage.setItem("nd_plotrun_" + oldId, JSON.stringify({
    v:1, id:oldId, runId:"r1", stageId:"stage-00", currentNodeId:"e707",
    completedNodeIds:[], choices:[], startedAt:1, updatedAt:1
  }));
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId:oldId, directorMode:"rewrite" });
  T.syncPlotBranch(trav);
  const r = T.runBackgroundTick(trav, { days: 1, reason: "time_advance", key: "old:1" });
  const saved = P.load(oldId);
  t("旧 plotrun 无 worldTick：后台 tick 自动初始化并推进 day+1",
    r.ok && r.changed && saved.worldTick && saved.worldTick.clock.day === 1
    && saved.worldTick.events.e707.status === "canon"
    && saved.worldTick.actors["actor-李逵"] && saved.worldTick.actors["actor-李逵"].name === "李逵"
    && saved.worldTick.log[saved.worldTick.log.length - 1].reason === "time_advance"
    && saved.lastTickKey === "time_advance|old:1");
  const rDup = T.runBackgroundTick(trav, { days: 1, reason: "time_advance", key: "old:1" });
  t("旧存档恢复 lastTickKey 后同 key 幂等",
    rDup.ok && rDup.duplicate === true && rDup.changed === false
    && P.load(oldId).worldTick.clock.day === 1);
  t("旧 worldTick 缺少 lastTickKey 归一化不抛",
    W.normalizeState({ clock:{day:2}, actors:[], events:[], log:[] }).clock.day === 2);
}

function localStorageSeed(ctx, key, value){
  ctx.localStorage.setItem(key, value);
}

console.log("worldtime_wire: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
