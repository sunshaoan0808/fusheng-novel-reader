/* 原著线 P1-k · 自然剧情行动提取 + at_risk 持久化 + 保守兜底回归（纯 Node，无依赖、无网络）。
 * 覆盖：applyPlotKnowReply 写 hazard/place 知识 → e707 at_risk，save/load、syncWorldTick、
 * 模拟迁移归一化/刷新重载后仍 at_risk 且重复写入/重复 tick 幂等；真实 fast 回复
 * （先看后住/入院放下/明日再来会你）+ 知识经自动判定 actions 或确定性兜底 → propose 通过 →
 * apply 后 e707/e709 invalidated、e711 at_risk、e720 canon、branch active 限跳≤8、幕间 cues≤3；
 * 质疑回复不触发；无知识/低 confidence/否定句/纯疑问/旧 rawKey 文本不误判；
 * judge actions 坏 JSON/未知字段/XSS/被拒不改状态/幂等；世界推进 UI 显示候选与拒绝原因。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const PB = require(path.join(WWW, "rp", "plotbranch.js"));
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");
const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");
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
const REAL_REPLY = "李逵四下看了看，先把娘放在王婆家院外，心道：先看，后住。于是背娘入院放下，向王婆借宿一晚，明日再来会你。";
const QUESTION_REPLY = "李逵把两把板斧往地上一顿，皱眉道：「这沂岭上怎的有虎？你莫不是哄我……先去看病罢。」他仍在质疑，既没答应绕路，也没说要去借宿，更未提避开沂岭或保个平安。";
const OLD_RAW_KEY = "李逵决定避开沂岭，绕路借宿，平安无事。";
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
function knowReply(learn){
  return "正文。\n<!-- <plknow>" + JSON.stringify({ learn: learn || [K_TIGER] }) + "</plknow> -->";
}

(async function main(){
/* ---------- 1. at_risk 持久化：applyPlotKnowReply → save/load/sync/重载/迁移/幂等 ---------- */
{
  const sharedLs = mkStore();
  const { T, P } = mkPureCtx(sharedLs);
  const { st, trav } = mkTrav(T, P, "rewrite");
  const res = T.applyPlotKnowReply(knowReply([K_TIGER]), trav, { reply:"正文", playerText:"借宿" });
  let s = P.load(st.id);
  t("applyPlotKnowReply 写入 hazard/place 知识后 e707 at_risk、无 invalidated、分支不激活",
    res.ok !== false && res.learn.length === 1 && res.learn[0].tags.indexOf("place:yiling") >= 0
    && s.worldTick.events.e707.status === "at_risk"
    && s.worldTick.events.e709.status === "canon"
    && invCount(s) === 0 && s.branch.active === false);
  t("知识账只写被告知者且 confidence 保留",
    s.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence === 0.8
    && Object.keys(s.worldTick.actors["actor-其他"].knowledge).length === 0
    && s.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].tags.indexOf("hazard") >= 0);

  P.save(s);
  const loaded = P.load(st.id);
  t("RP_PLOTRUN.save→load 后 e707 仍 at_risk（不重建回 canon）",
    loaded.worldTick.events.e707.status === "at_risk" && invCount(loaded) === 0);
  const w1 = T.syncWorldTick(trav);
  t("syncWorldTick 后 e707 仍 at_risk、知识仍在",
    w1 && w1.events.e707.status === "at_risk"
    && P.load(st.id).worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence === 0.8);

  /* 模拟旧存档/迁移把事件状态归一化回 canon，知识仍在；syncWorldTick 应重建 at_risk 而不再丢 */
  s = P.load(st.id);
  s.worldTick.events.e707.status = "canon";
  s.worldTick.actors["actor-李逵"].plan = [];
  P.save(s);
  const w2 = T.syncWorldTick(trav);
  t("旧存档/迁移被归一化回 canon 后，syncWorldTick 依据既有知识恢复 at_risk 与规避计划",
    w2 && w2.events.e707.status === "at_risk"
    && P.load(st.id).worldTick.events.e707.status === "at_risk"
    && (P.load(st.id).worldTick.actors["actor-李逵"].plan || []).length > 0
    && invCount(P.load(st.id)) === 0);

  /* 换新 VM 上下文共享同一 localStorage，模拟刷新/重载 */
  const c2 = mkPureCtx(sharedLs);
  const s2 = c2.P.load(st.id);
  const trav2 = c2.T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId: st.id, directorMode:"rewrite" });
  c2.T.syncWorldTick(trav2);
  const s2b = c2.P.load(st.id);
  t("刷新/重载后（新上下文）e707 仍 at_risk、不激活分支、不新增 invalidated",
    s2.worldTick.events.e707.status === "at_risk"
    && s2b.worldTick.events.e707.status === "at_risk"
    && s2b.branch.active === false && invCount(s2b) === 0);

  /* 重复写入/重复 tick 幂等 */
  const snap = json({ ev: P.load(st.id).worldTick.events,
    actors: P.load(st.id).worldTick.actors, log: P.load(st.id).worldTick.log || [] });
  T.applyPlotKnowReply(knowReply([K_TIGER]), trav, { reply:"正文" });
  T.runWorldTick(trav, { days: 0 });
  T.syncWorldTick(trav);
  const after = json({ ev: P.load(st.id).worldTick.events,
    actors: P.load(st.id).worldTick.actors, log: P.load(st.id).worldTick.log || [] });
  t("重复写入知识/重复 tick/重复 sync 幂等：at_risk 不变、状态不重复膨胀",
    snap === after && P.load(st.id).worldTick.events.e707.status === "at_risk");
}

/* ---------- 2. 自动判定 actions 运行时：真实回复 + 可信知识 → propose/apply 限跳生效 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.6, timeOk:true, evidence:"先看，后住；背娘入院放下" }]
  })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  /* P1-n：文本兜底同步先跑；此处正文不命中兜底，单验 judge actions 路径。 */
  const res = T.applyPlotBranchReply("李逵沉默片刻，没有立刻答应。", trav, { playerText: "先看，后住", textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  const brief = PB.buildRippleBrief(s, T.plotEventsFor(s));
  t("自动判定输出 actions → 运行时 propose 通过 → apply：e707/e709 invalidated、e711 at_risk、e720 canon",
    jr && jr.auto === "judge" && jr.recorded === 1 && jr.actions.length === 1
    && jr.actionResults[0] && jr.actionResults[0].accepted === true
    && s.worldTick.events.e707.status === "invalidated"
    && s.worldTick.events.e709.status === "invalidated"
    && s.worldTick.events.e711.status === "at_risk"
    && s.worldTick.events.e720.status === "canon"
    && invCount(s) <= 8 && invCount(s) === 2);
  t("分支 active broken e707 且 inv≤8（限跳不 500）",
    s.branch.active === true && s.branch.state === "branch"
    && s.branch.brokenAnchors.length === 1
    && s.branch.brokenAnchors[0].kind === "event_prevented"
    && s.branch.brokenAnchors[0].refId === "e707"
    && s.branch.invalidatedEventIds.indexOf("e707") >= 0
    && s.branch.invalidatedEventIds.indexOf("e709") >= 0
    && s.branch.invalidatedEventIds.length <= 8
    && s.branch.invalidatedEventIds.indexOf("e720") < 0);
  t("幕间 brief active 且 cues≤3（含 e707）",
    brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.cues.some(c => c.eventId === "e707"));
  t("自动提取候选写入 plotActionLog 且含通过原因",
    Array.isArray(s.plotActionLog) && s.plotActionLog.length === 1
    && s.plotActionLog[0].source === "judge"
    && s.plotActionLog[0].actions[0].actorId === "actor-李逵"
    && s.plotActionLog[0].results[0].accepted === true
    && s.plotActionLog[0].results[0].applied === true);
  t("自动判定不派发事件/不触发继续/再判定（judge 仅调用一次，标志 noEvents/_pbJudge）",
    calls.length === 1 && calls[0].extra && calls[0].extra.noEvents === true
    && calls[0].extra._pbJudge === true && calls[0].extra._noTheater === true);
}

/* ---------- 3. 兜底提取：判定不可用/失败时，真实回复仍可提取并通过 propose/apply ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(REAL_REPLY, trav, { playerText: "先看，后住", textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  t("判定不可用 → 确定性兜底提取真实回复行动并 propose/apply：e707/e709 invalidated、e711 at_risk、e720 canon",
    jr && jr.auto === "fallback" && jr.recorded === 1
    && s.worldTick.events.e707.status === "invalidated"
    && s.worldTick.events.e709.status === "invalidated"
    && s.worldTick.events.e711.status === "at_risk"
    && s.worldTick.events.e720.status === "canon"
    && s.branch.active === true && s.branch.invalidatedEventIds.length <= 8);
  t("兜底提取日志来源 fallback 且候选记录完整",
    Array.isArray(s.plotActionLog) && s.plotActionLog.length === 1
    && s.plotActionLog[0].source === "fallback"
    && s.plotActionLog[0].actions[0].type === "avoid_event"
    && s.plotActionLog[0].actions[0].eventId === "e707"
    && s.plotActionLog[0].actions[0].factId === "k-yiling-tiger");

  /* 判定调用失败（reject）也走兜底 */
  const c2 = mkPureCtx();
  const calls = [];
  installJudge(c2.ctx, () => Promise.reject(new Error("judge down")), calls);
  const x2 = mkTrav(c2.T, c2.P, "rewrite");
  addTiger(c2.T, x2.trav);
  const res2 = c2.T.applyPlotBranchReply(REAL_REPLY, x2.trav, { playerText: "先看，后住", textFallback: true });
  const jr2 = await res2.judgePromise;
  const s2 = c2.P.load(x2.st.id);
  t("判定调用失败 → 兜底提取仍通过并失效 e707/e709",
    jr2 && jr2.auto === "fallback" && jr2.recorded === 1
    && s2.worldTick.events.e707.status === "invalidated"
    && s2.worldTick.events.e709.status === "invalidated"
    && s2.branch.active === true);
}

/* ---------- 4. 纯函数 infer：正反例（质疑/无知识/低可信/否定/纯疑问/旧 rawKey） ---------- */
{
  const { T, P, W } = mkPureCtx();
  const node = T.currentPlotNodeFor(mkTrav(T, P, "rewrite").st);
  const world = { clock:{ day:0, label:"" }, actors:{ "actor-李逵": { id:"actor-李逵", alive:true,
    knowledge:{ "k-yiling-tiger": W.normalizeState({ actors:{ "actor-李逵": { id:"actor-李逵",
      knowledge:{ "k-yiling-tiger": Object.assign({ id:"k-yiling-tiger" }, K_TIGER) } } } }).actors["actor-李逵"].knowledge["k-yiling-tiger"] } } },
    events: W.normalizeState({ events: NODES.map(n => Object.assign({}, n)) }).events };
  const hit = T.inferPlotActionFromText(REAL_REPLY, node, world, {});
  t("infer：真实落地回复 + 相关 hazard 知识 → 返回 avoid_event 候选四字段",
    hit && hit.type === "avoid_event" && hit.actorId === "actor-李逵"
    && hit.eventId === "e707" && hit.factId === "k-yiling-tiger");
  t("infer：质疑回复「两把板斧…先看病」→ null（不误判行动）",
    T.inferPlotActionFromText(QUESTION_REPLY, node, world, {}) === null);
  t("infer：旧 rawKey 文本仅在显式兜底开关下才进入运行时；纯函数可提取",
    !!T.inferPlotActionFromText(OLD_RAW_KEY, node, world, {}));
  t("infer：否定句（不住/不借宿）→ null",
    T.inferPlotActionFromText("我今晚不住下，也不借宿，明日再说。", node, world, {}) === null
    && T.inferPlotActionFromText("这地方不借宿，也不住下。", node, world, {}) === null);
  t("infer：纯疑问（今晚在哪里借宿？/你莫不是哄我？）→ null",
    T.inferPlotActionFromText("今晚在哪里借宿？", node, world, {}) === null
    && T.inferPlotActionFromText("你莫不是哄我，要借宿吗？", node, world, {}) === null);
  const noKnow = { clock:{ day:0, label:"" }, actors:{ "actor-李逵": { id:"actor-李逵", alive:true, knowledge:{} } },
    events: world.events };
  t("infer：无知识 → null", T.inferPlotActionFromText(REAL_REPLY, node, noKnow, {}) === null);
  const lowKnow = JSON.parse(JSON.stringify(world));
  lowKnow.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence = 0.3;
  t("infer：低 confidence（0.3 < 0.6 阈）→ null",
    T.inferPlotActionFromText(REAL_REPLY, node, lowKnow, {}) === null);
  const unrelated = JSON.parse(JSON.stringify(world));
  unrelated.actors["actor-李逵"].knowledge["k-yiling-tiger"].text = "山下有劫匪";
  unrelated.actors["actor-李逵"].knowledge["k-yiling-tiger"].tags = ["hazard", "place:shansi"];
  t("infer：不相关地点/风险知识 → null", T.inferPlotActionFromText(REAL_REPLY, node, unrelated, {}) === null);

  /* 无知识/低可信/否定句运行时事件不动 */
  const c2 = mkPureCtx();
  const a = mkTrav(c2.T, c2.P, "rewrite");
  const rNo = c2.T.applyPlotBranchReply(REAL_REPLY, a.trav, { textFallback: true });
  const jNo = await rNo.judgePromise;
  const sNo = c2.P.load(a.st.id);
  t("运行时无知识：兜底 null，事件保持 canon、分支不激活、无日志",
    jNo.recorded === 0 && sNo.worldTick.events.e707.status === "canon"
    && sNo.branch.active === false && !sNo.plotActionLog);

  const c3 = mkPureCtx();
  const b = mkTrav(c3.T, c3.P, "rewrite");
  addTiger(c3.T, b.trav, { confidence: 0.2 });
  const rLow = c3.T.applyPlotBranchReply("先看，后住。背娘入院放下，明日再来会你。", b.trav, { textFallback: true });
  const jLow = await rLow.judgePromise;
  const sLow = c3.P.load(b.st.id);
  t("运行时低可信知识：兜底 null/被拒，事件只到 at_risk、不 invalidated、分支不激活",
    jLow.recorded === 0 && sLow.worldTick.events.e707.status === "at_risk"
    && invCount(sLow) === 0 && sLow.branch.active === false);

  /* 直接给兜底候选配低可信规则仍需 propose 拒绝：事件不动 */
  const lowAction = c3.T.proposePlotAction(b.trav, { type:"avoid_event", actorId:"actor-李逵",
    eventId:"e707", requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true }, {});
  t("低可信候选 propose 被拒（confidence 不足），事件不动",
    lowAction && lowAction.accepted === false
    && c3.P.load(b.st.id).worldTick.events.e707.status === "at_risk");
}

/* ---------- 5. 质疑回复端到端：不产生 action、e707 保持 at_risk、branch 不激活 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({ breaks:[], learn:[], actions:[] })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const res = T.applyPlotBranchReply(QUESTION_REPLY, trav, { playerText: "先去看病", textFallback: true });
  const jr = await res.judgePromise;
  const s = P.load(st.id);
  t("质疑回复「两把板斧…先看病」：无候选 action、e707 保持 at_risk、branch 不激活",
    jr && jr.recorded === 0 && (!jr.actions || jr.actions.length === 0)
    && s.worldTick.events.e707.status === "at_risk"
    && invCount(s) === 0 && s.branch.active === false
    && s.branch.brokenAnchors.length === 0);

  /* 即使 judge 误报质疑文本 action 但证据/时间不足，也被规则拒绝不改状态 */
  const c2 = mkPureCtx();
  const calls2 = [];
  installJudge(c2.ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.99, timeOk:true }]
  })), calls2);
  const x2 = mkTrav(c2.T, c2.P, "rewrite");
  addTiger(c2.T, x2.trav);
  const res2 = c2.T.applyPlotBranchReply(QUESTION_REPLY, x2.trav, { textFallback: true });
  const jr2 = await res2.judgePromise;
  const s2 = c2.P.load(x2.st.id);
  t("judge actions 被规则拒绝：不改事件/不激活分支、返回拒绝原因并记入日志",
    jr2 && jr2.recorded === 0 && jr2.actions.length === 1
    && jr2.actionResults[0].accepted === false
    && jr2.actionResults[0].stage === "propose"
    && Array.isArray(jr2.actionResults[0].messages) && jr2.actionResults[0].messages.length > 0
    && s2.worldTick.events.e707.status === "at_risk"
    && s2.branch.active === false && invCount(s2) === 0
    && Array.isArray(s2.plotActionLog) && s2.plotActionLog[0].results[0].accepted === false
    && s2.plotActionLog[0].results[0].messages.length > 0);
}

/* ---------- 6. parseJudgeActions / parseBreakJudgeReply：坏 JSON/未知字段/XSS/截断/原型 ---------- */
{
  const good = JSON.stringify({
    breaks: [], learn: [],
    actions: [
      { type:"avoid_event", actorId:"actor-李逵", eventId:"e707", factId:"k-yiling-tiger",
        confidence:0.8, timeOk:true, evidence:"先看，后住", extra:"drop", onclick:"x" },
      { type:"lodge_below", actorId:"actor-李逵", eventId:"e707", evidence:{ factId:"k-2", text:"岭下歇" } },
      { type:"evil_action", actorId:"actor-李逵", eventId:"e707", factId:"k-x" },
      { type:"avoid_event", actorId:"<img onerror=alert(1)>", eventId:"e707", factId:"k-x" },
      { type:"avoid_event", actorId:"actor-李逵", eventId:"e707", factId:"<script>x</script>" },
      { type:"avoid_event", actorId:"actor-李逵", eventId:"e707", factId:"k-a", confidence:"bad", timeOk:"maybe" },
      { type:"avoid_event", actorId:"actor-李逵", eventId:"e707", factId:"k-yiling-tiger" }
    ]
  });
  const r = PB.parseBreakJudgeReply(good);
  t("parseBreakJudgeReply 解析 actions：白名单字段/去重/未知字段与 Bad type 丢弃",
    r && Array.isArray(r.actions) && r.actions.length === 4
    && r.actions[0].type === "avoid_event" && r.actions[0].actorId === "actor-李逵"
    && r.actions[0].eventId === "e707" && r.actions[0].factId === "k-yiling-tiger"
    && r.actions[0].confidence === 0.8 && r.actions[0].timeOk === true
    && !("extra" in r.actions[0]) && !("onclick" in r.actions[0])
    && r.actions[1].type === "lodge_below" && r.actions[1].factId === "k-2"
    && r.actions[2].actorId === "actor-李逵" && r.actions[2].factId === undefined
    && r.actions[3].factId === "k-a"
    && Object.keys(r.actions[0]).sort().join(",") === "actorId,confidence,eventId,evidence,factId,timeOk,type");
  t("actions XSS 清洗：尖括号 actorId/factId 丢弃、evidence 不含 < >",
    r.actions.every(a => !/[<>]/.test(String(a.actorId || "")) && !/[<>]/.test(String(a.factId || ""))
      && !/[<>]/.test(String(a.evidence || "")))
    && r.actions[0].evidence === "先看，后住");
  const badInputs = ["{bad json", "", "   ", null, undefined, 42,
    '{"breaks":[]}', '[]', '<b>not json</b>', '```json\n{"actions":[]}\n```',
    '{"actions":"not-array"}', '{"actions":[null,1,"x",[]]}'];
  t("actions 坏 JSON/坏结构不抛且返回空数组",
    badInputs.every(x => {
      const z = PB.parseBreakJudgeReply(x);
      return z && Array.isArray(z.breaks) && Array.isArray(z.learn)
        && Array.isArray(z.actions) && z.actions.length === 0;
    }));
  const many = JSON.stringify({ actions: Array.from({ length: 20 }, (_, i) => ({
    type:"avoid_event", actorId:"actor-李逵", eventId:"e" + i, factId:"k" + i })) });
  const rm = PB.parseBreakJudgeReply(many);
  t("actions 最多 8 条截断", rm.actions.length === 8);
  const proto = '{"__proto__":{"polluted":true},"constructor":{"prototype":{"x":1}},"actions":[{"__proto__":{"x":1},"type":"avoid_event","actorId":"actor-李逵","eventId":"e707","factId":"k-yiling-tiger"}]}';
  const rp = PB.parseBreakJudgeReply(proto);
  t("actions 原型污染键被拒且不污染 Object.prototype",
    !({}).polluted && rp.actions.length === 1 && rp.actions[0].eventId === "e707"
    && !("polluted" in rp.actions[0]));
  const msgs = PB.buildBreakJudgeMessages({ node: { id:"e707", title:"夜过沂岭", actorIds:["actor-李逵"], actors:[{ id:"actor-李逵", name:"李逵" }], stageId:"stage-00" },
    playerText:"借宿", reply: REAL_REPLY, events: [] });
  const all = msgs.map(m => m.content).join("\n");
  t("判定 prompt 包含 actions schema/白名单/明确落地标准/不确定为空",
    all.indexOf("actions") >= 0 && all.indexOf("avoid_event") >= 0
    && all.indexOf("lodge_below") >= 0 && all.indexOf("先看后住") >= 0
    && all.indexOf("仅质疑") >= 0 && all.indexOf("不确定") >= 0
    && all.indexOf("actorId、eventId、factId") >= 0
    && all.indexOf("顶层只允许 breaks") >= 0
    && all.indexOf("<script>") < 0);
}

/* ---------- 7. 幂等/不重复：同一 action 重复自动判定不重复锚点/日志 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(JSON.stringify({
    breaks: [], learn: [],
    actions: [{ type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
      factId:"k-yiling-tiger", confidence:0.6, timeOk:true }]
  })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav);
  const r1 = T.applyPlotBranchReply("第一轮：李逵沉默片刻。", trav, { textFallback: true });
  const j1 = await r1.judgePromise;
  const s1 = P.load(st.id);
  const logLen = (s1.plotActionLog || []).length;
  const actLen = (s1.worldTick.appliedActionIds || []).length;
  const r2 = T.applyPlotBranchReply("第二轮：李逵沉默良久。", trav, { textFallback: true });
  const j2 = await r2.judgePromise;
  const s2 = P.load(st.id);
  t("同一 action 重复自动判定幂等：第二次 duplicate、不重复锚点/失效/日志",
    j1.recorded === 1 && j2.duplicates === 1 && j2.recorded === 0
    && s2.branch.brokenAnchors.length === 1
    && s2.branch.invalidatedEventIds.length === s1.branch.invalidatedEventIds.length
    && (s2.worldTick.appliedActionIds || []).length === actLen
    && (s2.plotActionLog || []).length === logLen
    && s2.worldTick.events.e720.status === "canon");
}

/* ---------- 8. 世界推进 UI：显示自动提取候选行动及通过/拒绝原因（最小文案/无内联） ---------- */
{
  t("app_character 世界推进区含自动提取候选行动展示（esc、无新增内联事件）",
    appChrSrc.indexOf("自动提取的候选行动") >= 0
    && appChrSrc.indexOf("pl-world-auto-action") >= 0
    && appChrSrc.indexOf("plotActionLog") >= 0
    && appChrSrc.indexOf("通过已应用") >= 0
    && appChrSrc.indexOf("拒绝") >= 0);
  const idx = appChrSrc.indexOf("自动提取的候选行动");
  const snip = appChrSrc.slice(Math.max(0, idx - 200), idx + 1400);
  t("自动候选展示片段：动态值均 esc、无内联 onclick/onerror",
    snip.indexOf("onclick=") < 0 && snip.indexOf("onerror=") < 0
    && snip.indexOf("esc(") >= 0);
}

/* ---------- 9. 静态接线：chat 统一入口传兜底开关并刷新候选日志 ---------- */
{
  t("chat.js 回复落盘统一入口传 textFallback 且异步刷新覆盖 actions 候选",
    chatSrc.indexOf("textFallback: true") >= 0
    && chatSrc.indexOf("Array.isArray(res.actions)") >= 0);
  t("traverse 导出 inferPlotActionFromText / propose / apply 且无循环调用兜底",
    travSrc.indexOf("inferPlotActionFromText: inferPlotActionFromText") >= 0
    && typeof require(path.join(WWW, "rp", "plotbranch.js")).parseJudgeActions === "function");
}

console.log("worldrules_action: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
})().catch(e => {
  console.error("worldrules_action fatal:", e && e.stack || e);
  process.exit(1);
});
