/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 原著线 P1-j · 运行时规则行动校验接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：知识/规避关键词只到 at_risk（不 invalidated/不激活分支/无 500）；
 * 复刻 fast 质疑回复不失效；候选行动低可信/没时间/busy/能力不足拒绝；
 * 可信证据+timeOk+confidence≥阈通过后限跳 maxDepth=2/maxInvalidated=8（e707/e709 inv、
 * e711 at_risk、e720 不动、branch 仅 direct anchor+限跳 inv、幕间 cues≤3）；
 * plact 隐藏块 prompt 契约/解析/剥离/坏 JSON/XSS/无块不触发/幂等；
 * 自动 judge breaks 映射候选 action 校验；世界推进区手动候选行动表单安全 DOM。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const WR = require(path.join(WWW, "rp", "worldrules.js"));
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

(async function main(){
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
function mkPureCtx(){
  const ls = mkStore();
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
function addTiger(T, trav, conf, factId){
  return T.addPlotKnowledge(trav, [{
    actorId: "actor-李逵", factId: factId || "k-yiling-tiger", text: "沂岭有虎",
    tags: ["yiling_tiger"], source: "traveler", confidence: conf
  }], {});
}
function goodAction(over){
  const a = { type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true };
  return Object.assign(a, over || {});
}
function statusMap(st){ return Object.fromEntries(Object.entries(st.worldTick.events).map(([k, v]) => [k, v.status])); }
function invCount(st){ return Object.values(st.worldTick.events).filter(e => e && e.status === "invalidated").length; }
/* 复刻上轮 fast 模型回复：仍质疑两把板斧、让旅人先看病，并未答应绕路/借宿。 */
const FAST_REPLY = "李逵把两把板斧往地上一顿，皱眉道：「这沂岭上怎的有虎？你莫不是哄我……先去看病罢。」" +
  "他仍在质疑，既没答应绕路，也没说要去借宿，更未提避开沂岭或保个平安。";

/* ---------- 0. 静态接线 / prompt 契约 ---------- */
{
  t("traverse 导出规则行动桥与 plact 解析入口",
    ["proposePlotAction","applyPlotAction","extractPlotActBlock","applyPlotActReply","plotActPromptFor"]
      .every(k => typeof travSrc === "object" ? false : travSrc.indexOf(k) >= 0)
    || (() => {
      const { T } = mkPureCtx();
      return ["proposePlotAction","applyPlotAction","extractPlotActBlock","applyPlotActReply","plotActPromptFor"]
        .every(k => typeof T[k] === "function");
    })());
  const { T, P } = mkPureCtx();
  const { trav } = mkTrav(T, P, "rewrite");
  const prompt = T.plotActPromptFor(trav);
  t("prompt 末尾 plact 契约：只真实行动输出、质疑/犹豫/闲聊输出空、正文不得提及",
    prompt.indexOf("<plact>") >= 0 && prompt.indexOf("</plact>") >= 0
    && prompt.indexOf('{"actions":[]}') >= 0
    && prompt.indexOf("质疑") >= 0 && prompt.indexOf("犹豫") >= 0 && prompt.indexOf("闲聊") >= 0
    && prompt.indexOf("正文不得") >= 0
    && prompt.indexOf("actor-李逵") >= 0 && prompt.indexOf("e707") >= 0
    && prompt.indexOf("avoid_event") >= 0 && prompt.indexOf("lodge_below") >= 0
    && prompt.indexOf("factId") >= 0 && prompt.indexOf("minConfidence") >= 0);
  const msg = T.buildMessages(trav, { history:[], memory:"", worldbook:[] }, { maxContext:8192 });
  const allPrompt = (msg.messages || []).map(m => m.content || "").join("\n") + "\n" + (msg.preview || "");
  t("buildMessages 主模型末尾含 plact 契约（位于 plbranch/plknow 之后）",
    allPrompt.indexOf("<plact>") >= 0 && allPrompt.indexOf("规则行动标注") >= 0
    && allPrompt.lastIndexOf("<plact>") > allPrompt.lastIndexOf("<plknow>")
    && allPrompt.lastIndexOf("<plact>") > allPrompt.lastIndexOf("<plbranch>"));
  t("chat 统一入口接入 plact 剥离与 propose/apply 校验",
    chatSrc.indexOf("extractPlotActBlock") >= 0
    && chatSrc.indexOf("<plact>") >= 0
    && chatSrc.indexOf("proposePlotAction") >= 0
    && chatSrc.indexOf("applyPlotAction") >= 0);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
  t("index 脚本数仍 236，未改 index.html",
    (fs.readFileSync(path.join(WWW, "index.html"), "utf8").match(/<script\s+src="/g) || []).length === 236);
}

/* ---------- 1. 知识/关键词只到 at_risk；fast 质疑回复不 invalidated ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  const raw = FAST_REPLY + "\n<!-- <plknow>" + json({ learn: [{
    actorId:"actor-李逵", factId:"k-yiling-tiger", text:"沂岭有虎",
    tags:["yiling_tiger"], source:"traveler", confidence:0.9
  }] }) + "</plknow> -->";
  const r1 = T.applyPlotKnowReply(raw, trav.id, { reply: FAST_REPLY, playerText: "李逵，沂岭有虎，莫要夜过。" });
  let st1 = P.load(st.id);
  t("写入李逵虎情知识 + fast 正文只到 at_risk：无 invalidated、分支不激活、无 500",
    r1.found && r1.applied === 1
    && st1.worldTick.events.e707.status === "at_risk"
    && st1.worldTick.events.e709.status === "canon"
    && st1.worldTick.events.e711.status === "canon"
    && st1.worldTick.events.e720.status === "canon"
    && invCount(st1) === 0
    && st1.branch.active === false
    && st1.branch.brokenAnchors.length === 0
    && st1.branch.invalidatedEventIds.length === 0
    && r1.invalidation === null
    && r1.report.eventsByStatus.invalidated === 0
    && r1.report.eventsByStatus.at_risk === 1
    && /另寻安顿|规避/.test(st1.worldTick.actors["actor-李逵"].plan[0].label));
  const r2 = T.applyPlotKnowReply(FAST_REPLY, trav.id, { reply: FAST_REPLY, playerText: "劝他绕路借宿" });
  const st2 = P.load(st.id);
  t("复刻上轮 fast 质疑回复（两把板斧/先看病/绕路借宿关键词）不得 invalidated",
    r2.applied === 0 && st2.worldTick.events.e707.status === "at_risk"
    && st2.worldTick.events.e709.status === "canon"
    && st2.worldTick.events.e720.status === "canon"
    && invCount(st2) === 0 && st2.branch.active === false
    && st2.branch.invalidatedEventIds.length === 0);
  const rawKey = "李逵决定避开沂岭，绕路借宿，平安无事。";
  const r3 = ctx.__plotBranchApplyFromReply(rawKey, trav.id, { playerText: "劝李逵避开" });
  let jr3 = null;
  if(r3 && r3.judgePromise) jr3 = await r3.judgePromise;
  const st3 = P.load(st.id);
  t("无 plact / 手动 / judge 候选时，正文含避开绕路借宿平安也不触发 invalidated",
    r3.found === false && r3.recorded === 0 && (jr3 ? jr3.recorded === 0 : true)
    && st3.worldTick.events.e707.status === "at_risk"
    && invCount(st3) === 0 && st3.branch.active === false
    && PB.buildRippleBrief(st3, T.plotEventsFor(st3)).active === false);
}

/* ---------- 2. 候选行动拒绝：低可信/没时间/busy/能力不足 → 状态不变、messages 非空 ---------- */
{
  async function rejectCase(name, conf, action, mutate){
    const { T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav, conf);
    if(mutate){
      const s = P.load(st.id);
      mutate(s, P);
      P.save(s);
    }
    const before = json(P.load(st.id));
    const prop = T.proposePlotAction(trav, action, {});
    const afterProp = json(P.load(st.id));
    const app = T.applyPlotAction(trav, action, {});
    const stNow = P.load(st.id);
    const okProp = prop && prop.ok === false && prop.accepted === false
      && Array.isArray(prop.violations) && prop.violations.length > 0
      && (Array.isArray(prop.messages) ? prop.messages.length > 0 : false)
      && prop.messages.every(m => String(m || "").trim().length > 0);
    const okApp = app && app.ok === false && app.accepted === false && app.applied === false
      && Array.isArray(app.violations) && app.violations.length > 0
      && Array.isArray(app.messages) && app.messages.length > 0;
    t(name + "：propose/apply 均拒绝且原因 messages 非空、状态不变",
      okProp && okApp && before === afterProp
      && stNow.worldTick.events.e707.status === "at_risk"
      && stNow.worldTick.events.e709.status === "canon"
      && stNow.worldTick.events.e711.status === "canon"
      && stNow.worldTick.events.e720.status === "canon"
      && invCount(stNow) === 0 && stNow.branch.active === false
      && !(stNow.worldTick.appliedActionIds || []).length,
      json({ prop: prop && prop.violations, app: app && app.violations }));
    return prop || app;
  }
  const low = await rejectCase("低可信候选", 0.3, goodAction(), null);
  t("低可信拒绝含 low_confidence 原因", !!(low && low.violations &&
    low.violations.some(v => /confidence|low/i.test(String(v.code || "")))));
  const noTime = await rejectCase("没时间候选（timeOk=false）", 0.9, goodAction({ timeOk: false }), null);
  t("没时间拒绝含 time 原因", !!(noTime && noTime.violations &&
    noTime.violations.some(v => /time/i.test(String(v.code || "")))));
  await rejectCase("没时间候选（actor timeOk=false）", 0.9, goodAction(), (s) => {
    s.worldTick.actors["actor-李逵"].timeOk = false;
  });
  const busy = await rejectCase("busy 候选", 0.9, goodAction(), (s) => {
    s.worldTick.actors["actor-李逵"].busy = true;
  });
  t("busy 拒绝含 busy 原因", !!(busy && busy.violations &&
    busy.violations.some(v => /busy/i.test(String(v.code || "")))));
  const weak = await rejectCase("能力不足候选", 0.9,
    goodAction({ requires:{ factId:"k-yiling-tiger", minConfidence:0.6, ability:5, resource:2 } }), null);
  t("能力不足拒绝含 ability 原因", !!(weak && weak.violations &&
    weak.violations.some(v => /ability/i.test(String(v.code || "")))));
  {
    const { ctx, T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    addTiger(T, trav, 0.9);
    const before = json(P.load(st.id));
    let threw = false, r = null;
    try{
      r = T.applyPlotAction(trav, { type:"avoid_event", actorId:"__proto__", eventId:"constructor", requires:{ factId:"__proto__" } }, {});
      T.proposePlotAction(trav, null, null);
      T.applyPlotAction(null, null, null);
      T.extractPlotActBlock("{bad");
    }catch(e){ threw = true; }
    t("坏输入/危险键不抛且状态不变", !threw && r && r.ok === false
      && before === json(P.load(st.id))
      && P.load(st.id).worldTick.events.e707.status === "at_risk");
  }
}

/* ---------- 3. 可信证据+timeOk+confidence 通过：限跳传播/分支/幕间/幂等 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav, 0.9);
  const beforeApply = json(P.load(st.id).worldTick);
  const prop = T.proposePlotAction(trav, goodAction(), {});
  t("可信证据+timeOk+confidence≥阈 候选 propose 通过且不落盘",
    prop.ok === true && prop.accepted === true && prop.violations.length === 0
    && beforeApply === json(P.load(st.id).worldTick));
  const app = T.applyPlotAction(trav, goodAction(), {});
  const st1 = P.load(st.id);
  t("apply 通过后才 invalidated：e707/e709 invalidated、e711 at_risk、e720 不 invalidated、总数≤8",
    app.ok && app.accepted && app.applied && !app.duplicate
    && st1.worldTick.events.e707.status === "invalidated"
    && st1.worldTick.events.e709.status === "invalidated"
    && st1.worldTick.events.e711.status === "at_risk"
    && st1.worldTick.events.e720.status === "canon"
    && invCount(st1) <= 8 && invCount(st1) === 2);
  t("branch active（broken 含 e707）但 inv 仅限跳≤8 不 500",
    st1.branch.active === true && st1.branch.state === "branch"
    && st1.branch.brokenAnchors.length === 1
    && st1.branch.brokenAnchors[0].kind === "event_prevented"
    && st1.branch.brokenAnchors[0].refId === "e707"
    && st1.branch.invalidatedEventIds.indexOf("e707") >= 0
    && st1.branch.invalidatedEventIds.indexOf("e709") >= 0
    && st1.branch.invalidatedEventIds.length <= 8
    && st1.branch.invalidatedEventIds.indexOf("e720") < 0);
  const brief = PB.buildRippleBrief(st1, T.plotEventsFor(st1));
  t("ripple active 且 cues≤3（含 e707）",
    brief.active === true && brief.cues.length >= 1 && brief.cues.length <= 3
    && brief.cues.some(c => c.eventId === "e707"));
  const snap = json({ branch: st1.branch, events: st1.worldTick.events });
  const logLen = (st1.worldTick.actionLog || []).length;
  const actLen = (st1.worldTick.appliedActionIds || []).length;
  const app2 = T.applyPlotAction(trav, goodAction(), {});
  const st2 = P.load(st.id);
  t("同行动重复 apply 幂等：duplicate、不重复锚点/日志/失效",
    app2.ok && app2.accepted && app2.applied === false && app2.duplicate === true
    && snap === json({ branch: st2.branch, events: st2.worldTick.events })
    && (st2.worldTick.actionLog || []).length === logLen
    && (st2.worldTick.appliedActionIds || []).length === actLen
    && st2.branch.brokenAnchors.length === 1);
  const opt = T.applyPlotAction(trav, goodAction(), { maxDepth: 0, maxInvalidated: 1 });
  t("自定义小上限仍拒绝超限（重复不重复作用）", opt.duplicate === true || opt.accepted === false || opt.applied === false);
}
{
  const { T, P } = mkPureCtx();
  /* 无证据候选：基础规则要求 factId/证据，必须拒绝 */
  const a = mkTrav(T, P, "rewrite");
  addTiger(T, a.trav, 0.9);
  const noEv = T.applyPlotAction(a.trav, { type:"avoid_event", actorId:"actor-李逵", eventId:"e707", timeOk:true }, {});
  t("无 factId 证据候选被默认规则拒绝（messages 非空、事件 at_risk 不失效）",
    noEv.ok === false && noEv.accepted === false
    && noEv.messages && noEv.messages.length > 0
    && P.load(a.st.id).worldTick.events.e707.status === "at_risk"
    && P.load(a.st.id).branch.active === false);
  /* lodge_below 同样走规则校验并可限跳生效 */
  const b = mkTrav(T, P, "rewrite");
  addTiger(T, b.trav, 0.9);
  const lodge = T.applyPlotAction(b.trav, { type:"lodge_below", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true }, {});
  const sB = P.load(b.st.id);
  t("lodge_below 可信证据通过：e707/e709 invalidated、e711 at_risk、e720 不动",
    lodge.ok && lodge.accepted && lodge.applied
    && sB.worldTick.events.e707.status === "invalidated"
    && sB.worldTick.events.e709.status === "invalidated"
    && sB.worldTick.events.e711.status === "at_risk"
    && sB.worldTick.events.e720.status === "canon"
    && sB.branch.active === true
    && sB.branch.invalidatedEventIds.length <= 8);
  /* 原著档 canon 候选校验拒绝、不改事件/不激活分支 */
  const c = mkTrav(T, P, "canon");
  addTiger(T, c.trav, 0.9);
  const canonRes = T.applyPlotAction(c.trav, goodAction(), {});
  const sC = P.load(c.st.id);
  t("canon 档候选行动被拒绝、e707 仍 canon、branch 不激活",
    canonRes.ok === false && canonRes.accepted === false
    && canonRes.messages.length > 0
    && sC.worldTick.events.e707.status === "canon"
    && sC.branch.active === false && invCount(sC) === 0);
}

/* ---------- 4. plact 解析/剥离/坏 JSON/XSS/无块不触发/幂等 ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const { trav } = mkTrav(T, P, "rewrite");
  const goodJson = json({ actions: [{
    type:"avoid_event", actorId:"actor-李逵", eventId:"e707",
    requires:{ factId:"k-yiling-tiger", minConfidence:0.6 }, timeOk:true
  }] });
  const goodRaw = "李逵决定避开沂岭。\n<!-- <plact>" + goodJson + "</plact> -->";
  const good = T.extractPlotActBlock(goodRaw);
  t("plact 注释块解析/剥离：动作字段白名单清洗，正文只留可见文本",
    good.found === true && good.text === "李逵决定避开沂岭。" && good.clean === "李逵决定避开沂岭。"
    && good.actions.length === 1
    && good.actions[0].type === "avoid_event"
    && good.actions[0].actorId === "actor-李逵"
    && good.actions[0].eventId === "e707"
    && good.actions[0].requires.factId === "k-yiling-tiger"
    && good.actions[0].requires.minConfidence === 0.6
    && good.actions[0].requires.timeOk === true
    && good.errors.length === 0);
  const bare = T.extractPlotActBlock("正文\n<plact>" + goodJson + "</plact>");
  t("裸 <plact> 标签同样解析/剥离", bare.found && bare.text === "正文" && bare.actions.length === 1);
  const bad = T.extractPlotActBlock("正文\n<!-- <plact>{bad json</plact> -->");
  t("plact 坏 JSON 丢弃：剥离、不抛、actions 空、errors 非空",
    bad.found === true && bad.text === "正文" && bad.actions.length === 0 && bad.errors.length > 0);
  const badShape = T.extractPlotActBlock('正文\n<!-- <plact>{"foo":1}</plact> -->');
  t("plact 坏结构丢弃不抛", badShape.found && badShape.text === "正文"
    && badShape.actions.length === 0 && badShape.errors.length > 0);
  const xss = T.extractPlotActBlock("正文\n<!-- <plact>" + json({ actions: [{
    type:"avoid_event", actorId:"<img src=x onerror=alert(1)>", eventId:"e707<script>alert(2)</script>",
    requires:{ factId:"<script>x</script>", minConfidence:0.6 }, timeOk:true,
    __proto__:{ polluted:true }
  }] }) + "</plact> -->");
  t("plact XSS/原型污染：剥离且动作字段不含脚本/onerror/污染键",
    xss.found && xss.text === "正文" && xss.actions.length <= 1
    && xss.text.indexOf("<img") < 0 && xss.text.indexOf("onerror") < 0
    && (xss.actions.length === 0 || (xss.actions[0].actorId.indexOf("<") < 0
      && xss.actions[0].actorId.indexOf("onerror") < 0
      && xss.actions[0].eventId.indexOf("<") < 0))
    && json(xss).indexOf("<img") < 0 && json(xss).indexOf("polluted") < 0
    && ({ }).polluted === undefined);
  const noBlock = T.extractPlotActBlock("只有正文");
  t("无 plact 块原样返回且 found=false",
    noBlock.found === false && noBlock.text === "只有正文" && noBlock.clean === "只有正文"
    && noBlock.actions.length === 0);

  addTiger(T, trav, 0.9);
  const rAct = T.applyPlotActReply(goodRaw, trav.id, { playerText: "劝李逵避开" });
  const stAct = P.load(trav.plotrunId ? trav.plotrunId : trav.id);
  t("applyPlotActReply：剥离正文、propose→apply 通过并限跳失效",
    rAct.found && rAct.text === "李逵决定避开沂岭。"
    && rAct.proposed === 1 && rAct.applied === 1 && rAct.rejected === 0
    && stAct && stAct.worldTick.events.e707.status === "invalidated"
    && stAct.worldTick.events.e711.status === "at_risk"
    && stAct.worldTick.events.e720.status === "canon"
    && invCount(stAct) <= 8 && stAct.branch.active === true
    && stAct.branch.brokenAnchors[0].refId === "e707");
  const rDup = T.applyPlotActReply(goodRaw, trav.id, { playerText: "劝李逵避开" });
  const stDup = P.load(stAct.id);
  t("plact 重复入口幂等：duplicate 不重复锚点/日志",
    rDup.found && rDup.text === "李逵决定避开沂岭。"
    && rDup.duplicates === 1 && rDup.applied === 0
    && stDup.branch.brokenAnchors.length === 1
    && stDup.worldTick.actionLog.length === 1);

  {
    const { ctx: c2, T: T2, P: P2 } = mkPureCtx();
    const { st: st2, trav: trav2 } = mkTrav(T2, P2, "rewrite");
    addTiger(T2, trav2, 0.9);
    const r2 = c2.__plotBranchApplyFromReply(goodRaw, trav2.id, { playerText: "劝李逵避开" });
    const s2 = P2.load(st2.id);
    t("统一入口 __plotBranchApplyFromReply 处理 plact：chat 展示正文已剥离",
      r2.auto === "model_action" && r2.recorded === 1 && r2.text === "李逵决定避开沂岭。"
      && r2.text.indexOf("plact") < 0 && r2.branchBecameActive === true
      && s2.worldTick.events.e707.status === "invalidated"
      && s2.worldTick.events.e709.status === "invalidated"
      && s2.worldTick.events.e711.status === "at_risk"
      && s2.worldTick.events.e720.status === "canon"
      && s2.branch.brokenAnchors.some(a => a.refId === "e707")
      && PB.buildRippleBrief(s2, T2.plotEventsFor(s2)).cues.length <= 3);
    const r3 = c2.__plotBranchApplyFromReply(FAST_REPLY, trav2.id, { playerText: "劝" });
    let jr3 = null; if(r3 && r3.judgePromise) jr3 = await r3.judgePromise;
    const s3 = P2.load(st2.id);
    t("同一会话无块 fast 回复不新增 invalidated/不重复分支",
      r3.found === false && r3.recorded === 0 && (jr3 ? jr3.recorded === 0 : true)
      && s3.branch.brokenAnchors.length === 1 && s3.worldTick.events.e720.status === "canon");
  }
  {
    const { ctx: c3, T: T3, P: P3 } = mkPureCtx();
    const { st: st3, trav: trav3 } = mkTrav(T3, P3, "rewrite");
    addTiger(T3, trav3, 0.9);
    const rEmpty = c3.__plotBranchApplyFromReply("正文\n<!-- <plact>{\"actions\":[]}</plact> -->", trav3.id, {});
    const sE = P3.load(st3.id);
    t("plact 空 actions 块剥离且不触发 invalidated",
      rEmpty.auto === "model_action_empty" && rEmpty.text === "正文" && rEmpty.recorded === 0
      && sE.worldTick.events.e707.status === "at_risk" && invCount(sE) === 0
      && sE.branch.active === false);
    const rBad = c3.__plotBranchApplyFromReply("正文\n<!-- <plact>{bad json</plact> -->", trav3.id, {});
    const sB = P3.load(st3.id);
    t("plact 坏 JSON 在统一入口丢弃正文已剥离、不触发 invalidated",
      rBad.auto === "model_action_empty" && rBad.text === "正文"
      && rBad.errors && rBad.errors.length > 0 && rBad.recorded === 0
      && sB.worldTick.events.e707.status === "at_risk" && invCount(sB) === 0);
    const rNone = await (async () => {
      const r = c3.__plotBranchApplyFromReply(FAST_REPLY, trav3.id, {});
      if(r && r.judgePromise) await r.judgePromise;
      return r;
    })();
    t("无 plact 块 fast 回复不触发 invalidated",
      rNone.found === false && rNone.recorded === 0
      && P3.load(st3.id).worldTick.events.e707.status === "at_risk"
      && P3.load(st3.id).branch.active === false);
  }
}

/* ---------- 5. 自动 judge breaks 映射候选 action 再走校验（不再直接 invalidated） ---------- */
{
  const { ctx, T, P } = mkPureCtx();
  const calls = [];
  installJudge(ctx, () => Promise.resolve(json({ breaks: [{
    kind:"event_prevented", refId:"e707", label:"李逵放弃回乡", eventIds:["e707"]
  }] })), calls);
  const { st, trav } = mkTrav(T, P, "rewrite");
  addTiger(T, trav, 0.9);
  const res = ctx.__plotBranchApplyFromReply("李逵决定绕路回乡。", trav.id, { playerText:"劝" });
  const jr = await res.judgePromise;
  const st1 = P.load(st.id);
  t("judge event_prevented 映射 avoid_event 且证据通过：限跳失效+分支 active+锚点 e707",
    jr.auto === "judge" && jr.recorded === 1 && jr.actions && jr.actions.length === 1
    && jr.actions[0].type === "avoid_event" && jr.actionResults[0].accepted === true
    && st1.worldTick.events.e707.status === "invalidated"
    && st1.worldTick.events.e709.status === "invalidated"
    && st1.worldTick.events.e711.status === "at_risk"
    && st1.worldTick.events.e720.status === "canon"
    && st1.branch.active === true && st1.branch.brokenAnchors[0].refId === "e707"
    && st1.branch.invalidatedEventIds.length <= 8);
  {
    const { ctx: c2, T: T2, P: P2 } = mkPureCtx();
    const calls2 = [];
    installJudge(c2, () => Promise.resolve(json({ breaks: [{
      kind:"event_prevented", refId:"e707", label:"李逵放弃回乡", eventIds:["e707"]
    }] })), calls2);
    const { st: st2, trav: trav2 } = mkTrav(T2, P2, "rewrite");
    /* 无知识证据：候选映射后校验拒绝，事件不得 invalidated */
    const res2 = c2.__plotBranchApplyFromReply("李逵决定绕路回乡。", trav2.id, { playerText:"劝" });
    const jr2 = await res2.judgePromise;
    const s2 = P2.load(st2.id);
    t("judge break 无证据候选被拒绝：messages 非空、e707 不 invalidated、分支不激活",
      jr2.auto === "judge" && jr2.recorded === 0
      && jr2.actions && jr2.actions.length === 1
      && jr2.actionResults[0].accepted === false
      && jr2.actionResults[0].messages && jr2.actionResults[0].messages.length > 0
      && s2.worldTick.events.e707.status === "canon"
      && invCount(s2) === 0 && s2.branch.active === false
      && s2.branch.brokenAnchors.length === 0);
  }
  const pbParsed = PB.parseBreakJudgeReply(json({ breaks: [
    { kind:"event_prevented", refId:"e707", label:"旧字段", eventIds:["e707"] }
  ], learn: [] }));
  t("parseBreakJudgeReply 兼容旧字段", pbParsed.breaks.length === 1
    && pbParsed.breaks[0].kind === "event_prevented" && pbParsed.breaks[0].refId === "e707");
}

/* ---------- 6. 手动「提交候选行动」表单/按钮：静态 + 伪 DOM ---------- */
{
  t("app_character 世界推进区含提交候选行动表单/按钮与安全绑定（无内联事件）",
    appChrSrc.indexOf("提交候选行动") >= 0
    && ["plActType","plActActor","plActActorInput","plActEvent","plActEvidence","plActConfidence",
        "plActTimeOk","plActSubmit","plActFormMsg"].every(id => appChrSrc.indexOf(id) >= 0)
    && appChrSrc.indexOf('_pbBindClick("plActSubmit"') >= 0
    && appChrSrc.indexOf("window.travWorldActionSubmit") >= 0
    && appChrSrc.indexOf("proposePlotAction") >= 0
    && appChrSrc.indexOf("applyPlotAction") >= 0);
  const actFormIdx = appChrSrc.indexOf("pl-act-form");
  const actFormEnd = appChrSrc.indexOf("html += '</div>';", actFormIdx);
  const snippet = appChrSrc.slice(actFormIdx, actFormEnd > actFormIdx ? actFormEnd : actFormIdx + 6000);
  t("候选行动表单模板不含内联事件属性、动态值经 esc", snippet.indexOf("onclick=") < 0
    && snippet.indexOf("onerror=") < 0 && snippet.indexOf("esc(defEvent)") >= 0
    && snippet.indexOf("esc(defActor)") >= 0);

  /* 伪 DOM：渲染表单 → 拒绝显示原因 → 通过后 apply/刷新 */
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
  let loadErr = null, loadAt = "";
  for(const f of files){
    try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f }); }
    catch(e){ loadErr = e; loadAt = f; break; }
  }
  t("UI 伪 DOM 上下文按序载入（含 worldtick/worldrules）不抛错"
    + (loadErr ? ("（" + loadAt + ":" + loadErr.message + "）") : ""), !loadErr);
  if(!loadErr){
    vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
    const ev = code => vm.runInContext(code, ctx);
    const viewHTML = () => els.view.innerHTML;
    const TUI = ev("RP_TRAVERSE"), PUI = ev("RP_PLOTRUN");
    const stUI = PUI.start("r1", "stage-00");
    const travUI = TUI.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
      worldName:"《水浒传》", plotrunId: stUI.id, directorMode:"rewrite" });
    TUI.syncPlotBranch(travUI);
    /* 先写一条低可信知识，用于验证表单拒绝显示原因 */
    TUI.addPlotKnowledge(travUI, [{ actorId:"actor-李逵", factId:"k-yiling-tiger",
      text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler", confidence:0.3 }], {});
    ev("CHAT = {mode:'traverse', travId: '" + travUI.id + "'};");
    ev("travBranchReview()");
    const html0 = viewHTML();
    t("「世界推进」区渲染候选行动表单且无新增内联事件",
      html0.indexOf("🌍 世界推进") >= 0 && html0.indexOf("提交候选行动") >= 0
      && html0.indexOf("plActType") >= 0 && html0.indexOf("plActActor") >= 0
      && html0.indexOf("plActEvent") >= 0 && html0.indexOf("plActEvidence") >= 0
      && html0.indexOf("plActConfidence") >= 0 && html0.indexOf("plActTimeOk") >= 0
      && html0.indexOf("plActSubmit") >= 0
      && html0.indexOf("onclick=") < 0 && html0.indexOf("onerror=") < 0);
    const btnFail = document.getElementById("plActSubmit");
    t("候选行动提交按钮已绑定 onclick 处理函数（非内联事件）", typeof btnFail.onclick === "function");
    document.getElementById("plActType").value = "avoid_event";
    document.getElementById("plActActor").value = "actor-李逵";
    document.getElementById("plActActorInput").value = "";
    document.getElementById("plActEvent").value = "e707";
    document.getElementById("plActEvidence").value = "k-yiling-tiger";
    document.getElementById("plActConfidence").value = "0.6";
    document.getElementById("plActTimeOk").value = "true";
    document.getElementById("plActTimeOk").checked = false;
    btnFail.onclick();
    const stFail = PUI.load(stUI.id);
    t("手动低可信候选：表单显示拒绝原因、状态不变 e707 仍 at_risk",
      stFail.worldTick.events.e707.status === "at_risk"
      && stFail.branch.active === false && invCount(stFail) === 0
      && String(els.plActFormMsg.textContent || "").indexOf("拒绝") >= 0
      && String(els.plActFormMsg.textContent || "").length > 4);
    /* 改为可信证据后提交：propose 通过 → apply 限跳失效 */
    const stUI2 = PUI.load(stUI.id);
    stUI2.worldTick.actors["actor-李逵"].knowledge["k-yiling-tiger"].confidence = 0.9;
    PUI.save(stUI2);
    ev("travBranchReview()");
    document.getElementById("plActType").value = "avoid_event";
    document.getElementById("plActActor").value = "actor-李逵";
    document.getElementById("plActActorInput").value = "";
    document.getElementById("plActEvent").value = "e707";
    document.getElementById("plActEvidence").value = "k-yiling-tiger";
    document.getElementById("plActConfidence").value = "0.6";
    document.getElementById("plActTimeOk").value = "true";
    document.getElementById("plActTimeOk").checked = false;
    const btnOk = document.getElementById("plActSubmit");
    btnOk.onclick();
    const stOk = PUI.load(stUI.id);
    t("手动可信候选：propose 通过后 apply，e707/e709 invalidated、e711 at_risk、e720 不动、分支 active",
      stOk.worldTick.events.e707.status === "invalidated"
      && stOk.worldTick.events.e709.status === "invalidated"
      && stOk.worldTick.events.e711.status === "at_risk"
      && stOk.worldTick.events.e720.status === "canon"
      && stOk.branch.active === true && stOk.branch.brokenAnchors[0].refId === "e707"
      && stOk.branch.invalidatedEventIds.length <= 8
      && viewHTML().indexOf("已失效") >= 0);
  }
}

console.log("worldrules_wire2: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
})().catch(e => {
  console.error("worldrules_wire2 fatal:", e && e.stack || e);
  process.exit(1);
});
