/* 原著线 P1-g · RP_WORLDTICK 接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：世界状态初始化/持久化/旧 plotrun 兼容；plknow 解析/剥离/坏 JSON/XSS/只写被告知者；
 * 主模型 prompt 末尾 plknow 契约；judge learn 解析+应用/不循环/不重复；
 * 李逵 e707 端到端（知识→at_risk→规避/event_prevented→invalidated 及下游传播→报告/幕间）；
 * 负例（闲聊不触发、其他人不知道、原著档只记账不改事件）；
 * 手动知识/推进按钮与「🌍 世界推进」UI（伪 DOM + XSS 转义）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
const WT = require(path.join(WWW, "rp", "worldtick.js"));
const PB = require(path.join(WWW, "rp", "plotbranch.js"));
const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");
const travSrc = fs.readFileSync(path.join(WWW, "rp", "traverse.js"), "utf8");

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
  { id:"e711", stageId:"stage-00", title:"猎户抬虎", intent:"猎户将虎抬下山。",
    actorIds:[], dependsOn:["e709"], execution:"background", conditions:[], constraints:[] },
  { id:"e720", stageId:"stage-00", title:"回山诉苦", intent:"李逵回山诉说遭遇。",
    actorIds:["actor-李逵"], dependsOn:["e707"], execution:"background", conditions:[], constraints:[] }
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
  for(const f of ["rp/escutil.js", "rp/prompt.js", "rp/plotrun.js", "rp/plotbranch.js", "rp/worldtick.js", "rp/worldrules.js", "rp/traverse.js"]){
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
  return { st, trav };
}
function learnBlock(learn){
  return "正文一行。\n<!-- <plknow>" + JSON.stringify({ learn: learn }) + "</plknow> -->";
}

/* ---------- 0. 静态接线与纯模块边界 ---------- */
{
  t("worldtick 导出 defaultRules/applyAvoidance 且仍纯",
    typeof WT.defaultRules === "function" && typeof WT.applyAvoidance === "function");
  t("traverse 暴露 syncWorldTick/plknow/judge 世界推进入口",
    ["syncWorldTick","worldTickFor","extractPlotKnowBlock","plotKnowPromptFor","applyPlotKnowReply",
     "addPlotKnowledge","runWorldTick","advanceWorldTick","defaultWorldTickRules"].every(k => travSrc.indexOf(k) >= 0));
  t("chat 回复落盘入口接入 plknow 剥离/应用与异步刷新",
    chatSrc.indexOf("extractPlotKnowBlock") >= 0
    && chatSrc.indexOf("applyPlotKnowReply") >= 0
    && chatSrc.indexOf("__plWorldTickRefresh") >= 0
    && chatSrc.indexOf("res.learnApplied") >= 0);
}

/* ---------- 1. 通用规则：知识命中 actor 的事件才 at_risk；规避只动 at_risk ---------- */
{
  const st0 = WT.normalizeState({
    actors: [{ id:"a1", name:"甲", alive:true, goals:["赶路"], plan:["走大路"] },
             { id:"a2", name:"乙", plan:["看店"] }],
    events: [
      { id:"ev1", title:"夜宿山寺", intent:"甲夜宿山寺。", actorIds:["a1"], dependsOn:[] },
      { id:"ev2", title:"集市卖货", intent:"乙去集市卖货。", actorIds:["a2"], dependsOn:[] },
      { id:"ev3", title:"饮酒作乐", intent:"甲去饮酒。", actorIds:["a1"], dependsOn:[] }
    ]
  });
  const known = WT.addKnowledge(st0, "a1", { id:"k1", text:"山寺有劫匪", tags:["hazard","place:shansi"], source:"traveler" });
  const rules = WT.defaultRules(known.state, { nodeId:"ev1", stageId:"" });
  const tick = WT.tick(known.state, { days:0, rules: rules });
  t("知识命中 actor 事件标题词 → ev1 at_risk + 计划改规避/另寻安顿",
    rules.length === 1 && rules[0].actorId === "a1"
    && tick.state.events.ev1.status === "at_risk"
    && tick.state.events.ev2.status === "canon"
    && tick.state.events.ev3.status === "canon"
    && /另寻安顿|规避/.test(tick.state.actors.a1.plan[0].label)
    && tick.state.actors.a2.plan[0].label === "看店");
  t("他人不知情：a2 知识账为空且 ev2 保持 canon",
    Object.keys(tick.state.actors.a2.knowledge).length === 0
    && tick.state.events.ev2.status === "canon");
  const noMatch = WT.defaultRules(WT.normalizeState({
    actors: [{ id:"a1", name:"甲", knowledge:{ k:{ id:"k", text:"今天天气不错", tags:["生活"], source:"rumor" } } }],
    events: [{ id:"ev1", title:"夜宿山寺", intent:"甲夜宿山寺。", actorIds:["a1"] }]
  }), {});
  t("普通信息无共同关键词 → 不产出规则", noMatch.length === 0);
  /* 规避语只把 at_risk 变 invalidated，不直接动 canon */
  const avCanon = WT.applyAvoidance(known.state, "甲决定避开山寺，另寻安顿", { nodeId:"ev1" });
  t("规避语对 canon 事件不直接 invalidated（保守）",
    avCanon.invalidated.length === 0 && avCanon.state.events.ev1.status === "canon");
  const avRisk = WT.applyAvoidance(tick.state, "甲决定避开山寺，另寻安顿", { nodeId:"ev1" });
  t("规避语对 at_risk 事件 → invalidated（经 tick 传播）",
    avRisk.invalidated.indexOf("ev1") >= 0 && avRisk.state.events.ev1.status === "invalidated");
  const casual = WT.applyAvoidance(tick.state, "今天天气不错，大家闲聊", { nodeId:"ev1" });
  t("普通闲聊规避规则不触发", casual.invalidated.length === 0);
}

/* ---------- 2. syncWorldTick 初始化/持久化/旧 plotrun 兼容/不覆盖已有世界 ---------- */
{
  const { T, P, ls } = mkPureCtx();
  const oldId = "oldpr";
  ls.setItem("nd_plotrun_" + oldId, JSON.stringify({
    v:1, id:oldId, runId:"r1", stageId:"stage-00", currentNodeId:"e707",
    completedNodeIds:[], choices:[], startedAt:1, updatedAt:1
  }));
  const trav = T.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
    worldName:"《水浒传》", plotrunId:oldId, directorMode:"rewrite" });
  const w = T.syncWorldTick(trav);
  t("旧 plotrun 无 worldTick/branch：syncWorldTick 初始化并返回 world",
    !!w && w.clock.day === 0
    && ["e707","e709","e711","e720"].every(id => w.events[id] && w.events[id].status === "canon")
    && w.events.e707.title === "李逵背娘夜过沂岭"
    && w.events.e707.intent.indexOf("沂岭") >= 0
    && w.events.e707.stageId === "stage-00"
    && w.events.e707.actorIds.indexOf("actor-李逵") >= 0
    && w.events.e709.dependsOn[0] === "e707"
    && w.actors["actor-李逵"] && w.actors["actor-李逵"].name === "李逵"
    && w.actors["actor-其他"] && w.actors["actor-其他"].name === "其他人物");
  const saved = P.load(oldId);
  t("世界状态只落盘在 plotrun.worldTick（无全局/聊天历史新键）",
    !!saved.worldTick && saved.worldTick.events.e707.status === "canon"
    && Object.keys(ls.dump()).every(k => k.indexOf("nd_plotrun_") === 0 || k.indexOf("nd_trav_") === 0));
  /* 已有世界状态不覆盖（day/知识/状态保留） */
  const st = P.load(oldId);
  const w2 = WT.addKnowledge(WT.ensureWorld(st.worldTick), "actor-李逵",
    { id:"k-keep", text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler" }).state;
  w2.clock.day = 5;
  w2.events.e707.status = "at_risk";
  st.worldTick = w2;
  P.save(st);
  const after = T.syncWorldTick(trav);
  t("已有世界状态 sync 不覆盖 day/知识/事件状态",
    after.clock.day === 5 && after.events.e707.status === "at_risk"
    && !!after.actors["actor-李逵"].knowledge["k-keep"]);
  t("worldEventsForPlot 构造稳定事件 schema",
    (() => {
      const evs = T.worldEventsForPlot(P.load(oldId));
      return evs.length === 4 && evs.every(e => e.id && typeof e.title === "string"
        && typeof e.intent === "string" && Array.isArray(e.dependsOn)
        && Array.isArray(e.actorIds) && typeof e.stageId === "string");
    })());
}

/* ---------- 3. plknow 解析/剥离/坏 JSON/XSS/只写指定 actor + prompt 契约 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  const prompt = T.plotKnowPromptFor(trav);
  t("主模型 prompt 末尾含 plknow 隐藏块契约 + actorId 候选 + 空块格式",
    prompt.indexOf("<plknow>") >= 0 && prompt.indexOf("</plknow>") >= 0
    && prompt.indexOf("{\"learn\":[]}") >= 0
    && prompt.indexOf("actor-李逵") >= 0 && prompt.indexOf("李逵") >= 0
    && prompt.indexOf("正文不得解释") >= 0 && prompt.indexOf("禁止全员广播") >= 0);
  const msg = T.buildMessages(trav, { history:[], memory:"", worldbook:[] }, { maxContext:8192 });
  const allPrompt = (msg.messages || []).map(m => m.content || "").join("\n") + "\n" + (msg.preview || "");
  t("buildMessages 主模型消息含 plknow 契约且在 plbranch 契约之后/末尾附近",
    allPrompt.indexOf("plknow") >= 0 && allPrompt.indexOf("人物知识标注") >= 0
    && (!allPrompt.includes("<plbranch>") || allPrompt.lastIndexOf("plknow") > allPrompt.lastIndexOf("<plbranch>")));

  const good = T.extractPlotKnowBlock("正文一段\n<!-- <plknow>{\"learn\":[{\"actorId\":\"actor-李逵\",\"factId\":\"k-x\",\"text\":\"沂岭有虎\",\"tags\":[\"hazard\",\"place:yiling\"],\"source\":\"traveler\"}]}</plknow> -->");
  t("extractPlotKnowBlock 解析合法 learn 并剥离隐藏块",
    good.found === true && good.learn.length === 1
    && good.text === "正文一段" && good.clean === "正文一段"
    && good.learn[0].actorId === "actor-李逵" && good.learn[0].factId === "k-x"
    && good.learn[0].text === "沂岭有虎" && good.learn[0].source === "traveler"
    && good.learn[0].tags.length === 2 && good.text.indexOf("plknow") < 0);
  const bare = T.extractPlotKnowBlock("正文\n<plknow>{\"learn\":[{\"actorId\":\"a1\",\"text\":\"消息\"}]}</plknow>");
  t("裸 <plknow> 标签同样解析/剥离", bare.found && bare.learn.length === 1 && bare.text === "正文" && bare.clean === "正文");
  const bad = T.extractPlotKnowBlock("正文\n<!-- <plknow>{bad json</plknow> -->");
  t("坏 JSON：剥离块、不抛、learn 为空", bad.found === true && bad.learn.length === 0
    && bad.text === "正文" && bad.clean === "正文" && bad.errors.length > 0);
  const xss = T.extractPlotKnowBlock("正文\n<!-- <plknow>{\"learn\":[" +
    "{\"actorId\":\"actor-李逵\",\"text\":\"<img src=x onerror=alert(1)>沂岭有虎<script>alert(1)</script>\",\"tags\":[\"<b>hazard</b>\"],\"source\":\"traveler\"}," +
    "{\"actorId\":\"<script>x</script>\",\"text\":\"坏\"}," +
    "{\"actorId\":\"__proto__\",\"text\":\"坏\"}," +
    "{\"actorId\":\"actor-其他\",\"text\":\"\"}" +
    "]}</plknow> -->");
  t("plknow XSS/坏项：只留下合法项且 text/tags 去标签",
    xss.found && xss.learn.length === 1
    && xss.learn[0].actorId === "actor-李逵"
    && xss.learn[0].text.indexOf("<") < 0 && xss.learn[0].text.indexOf("onerror") < 0
    && xss.learn[0].text.indexOf("沂岭有虎") >= 0
    && xss.learn[0].tags.length === 1 && xss.learn[0].tags[0].indexOf("<") < 0);
  const noBlock = T.extractPlotKnowBlock("只有正文");
  t("无块原样返回且 found=false", noBlock.found === false && noBlock.text === "只有正文" && noBlock.clean === "只有正文" && noBlock.learn.length === 0);

  const raw = learnBlock([{ actorId:"actor-李逵", factId:"k-yiling", text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler" }]);
  const res = T.applyPlotKnowReply(raw, trav.id, { reply:"正文一行。", playerText:"我告诉李逵沂岭有虎" });
  const world = P.load(st.id).worldTick;
  t("applyPlotKnowReply：剥离正文、写知识账只写被告知者、tick 后 e707 at_risk",
    res.found && res.text === "正文一行。"
    && res.applied === 1 && !!world.actors["actor-李逵"].knowledge["k-yiling"]
    && Object.keys(world.actors["actor-其他"].knowledge).length === 0
    && json(WT.whoKnows(world, "k-yiling")) === json(["actor-李逵"])
    && world.events.e707.status === "at_risk"
    && /另寻安顿|规避/.test(world.actors["actor-李逵"].plan[0].label));
  const badRes = T.applyPlotKnowReply("正文\n<!-- <plknow>{bad</plknow> -->", trav.id, {});
  t("applyPlotKnowReply 坏 JSON 不抛且不改知识账",
    badRes.text === "正文" && Object.keys(P.load(st.id).worldTick.actors["actor-李逵"].knowledge).length === 1);
  /* 原著档：知识可记录，但规则不改事件/计划 */
  const c = mkTrav(T, P, "canon");
  const cr = T.applyPlotKnowReply(learnBlock([{ actorId:"actor-李逵", factId:"k-canon", text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler" }]),
    c.trav.id, { reply:"正文", playerText:"我告诉李逵沂岭有虎" });
  const cw = P.load(c.st.id).worldTick;
  t("原著档负例：知识可记录但不改事件状态/计划（canon 不改写）",
    cr.applied === 1 && !!cw.actors["actor-李逵"].knowledge["k-canon"]
    && cw.events.e707.status === "canon"
    && (!cw.actors["actor-李逵"].plan || cw.actors["actor-李逵"].planId === "")
    && cr.tick && cr.tick.mode === "canon");
  const cav = T.applyPlotKnowReply("李逵决定避开沂岭，另寻安顿。", c.trav.id, { reply:"李逵决定避开沂岭，另寻安顿。", playerText:"劝" });
  t("原著档负例：规避回复也不改事件", P.load(c.st.id).worldTick.events.e707.status === "canon"
    && cav.invalidation === null);
}

/* ---------- 4. 李逵 e707 端到端：知识→at_risk→规避→invalidated+下游/报告/幕间 ---------- */
{
  const { T, P } = mkPureCtx();
  const { st, trav } = mkTrav(T, P, "rewrite");
  const raw = learnBlock([{ actorId:"actor-李逵", factId:"k-yiling", text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler" }]);
  const r1 = T.applyPlotKnowReply(raw, trav.id, { reply:"正文一行。", playerText:"我告诉李逵沂岭有虎" });
  t("E2E 1：知识只到李逵；tick 后计划改规避、e707 at_risk（未直接 invalidated）",
    r1.found && r1.applied === 1
    && json(WT.whoKnows(r1.world, "k-yiling")) === json(["actor-李逵"])
    && r1.world.events.e707.status === "at_risk"
    && r1.world.events.e709.status === "canon"
    && /另寻安顿|规避/.test(r1.world.actors["actor-李逵"].plan[0].label));
  t("E2E 1：changedEvents 报告 e707 原定→生变",
    (() => { const ce = (r1.report.changedEvents || []).find(x => x.id === "e707");
      return !!ce && ce.status === "at_risk" && r1.report.eventsByStatus.at_risk === 1; })());
  const r2 = T.applyPlotKnowReply("李逵决定避开沂岭，另寻安顿，不再夜过沂岭。", trav.id, {
    reply:"李逵决定避开沂岭，另寻安顿，不再夜过沂岭。", playerText:"我劝李逵绕开沂岭"
  });
  const wEnd = P.load(st.id).worldTick;
  t("E2E 2：P1-j 规避回复不再直推 invalidated，事件保持 at_risk、下游不动、分支不激活",
    r2.invalidation === null
    && wEnd.events.e707.status === "at_risk"
    && wEnd.events.e709.status === "canon"
    && wEnd.events.e711.status === "canon"
    && wEnd.events.e720.status === "canon"
    && P.load(st.id).branch.active === false
    && P.load(st.id).branch.brokenAnchors.length === 0
    && P.load(st.id).branch.invalidatedEventIds.length === 0);
  t("E2E 2：报告无 invalidated，e707 仍为生变风险",
    r2.report.eventsByStatus.invalidated === 0
    && r2.report.eventsByStatus.at_risk === 1
    && (r2.report.changedEvents || []).some(x => x.id === "e707" && x.status === "at_risk"));
  const brief = PB.buildRippleBrief(P.load(st.id), T.plotEventsFor(P.load(st.id)));
  t("E2E 3：无 invalidated/分支未激活时不产幕间 cue",
    brief.active === false && brief.cues.length === 0 && brief.totalInvalidated === 0);
  /* 大量失效事件也最多弹 1–3 条 */
  const many = { branch:{ active:false, invalidatedEventIds:[] }, worldTick:{ events:{} } };
  const manyEvents = [];
  for(let i = 0; i < 500; i++){
    many.worldTick.events["x" + i] = { id:"x" + i, status:"invalidated" };
    manyEvents.push({ id:"x" + i, title:"事件" + i, intent:"", dependsOn:[] });
  }
  const bMany = PB.buildRippleBrief(many, manyEvents);
  t("500 条 worldtick 失效事件幕间仍只取 1–3 条", bMany.active && bMany.cues.length <= 3
    && bMany.totalInvalidated === 500);
  /* 普通闲聊不触发 */
  const casual = T.applyPlotKnowReply("大家闲聊了几句天气。", trav.id, { reply:"大家闲聊了几句天气。", playerText:"你好" });
  t("负例：普通闲聊不产生新变更/不改变 at_risk 状态",
    casual.learn.length === 0 && casual.changes.length === 0
    && casual.world.events.e707.status === "at_risk");
  /* 空 learn 块不写知识 */
  const empty = T.applyPlotKnowReply('正文\n<!-- <plknow>{"learn":[]}</plknow> -->', trav.id, { reply:"正文" });
  t("plknow 空 learn 剥离且不写知识", empty.found && empty.text === "正文" && empty.applied === 0
    && json(WT.whoKnows(P.load(st.id).worldTick, "k-yiling")) === json(["actor-李逵"]));
}

/* ---------- 5. judge learn 解析/应用（不循环/不重复） + event_prevented 同步 ---------- */
(async function main(){
  {
    const parsed = PB.parseBreakJudgeReply(JSON.stringify({
      breaks: [],
      learn: [
        { actorId:"actor-李逵", factId:"k-j1", text:"沂岭有虎<script>x</script>", tags:["yiling_tiger","<b>x</b>"], source:"traveler" },
        { actorId:"__proto__", factId:"k-bad", text:"坏", source:"traveler" },
        { actorId:"actor-其他", factId:"k-bad2", text:"", source:"traveler" },
        { actorId:"actor-其他", factId:"k-bad3", text:"坏源", source:"hacker" },
        { actorId:"actor-其他", factId:"k-ok", text:"山下有劫匪", tags:["hazard"], source:"rumor" }
      ]
    }));
    t("parseBreakJudgeReply 保留/校验 learn：只留合法项、去标签、丢弃非法源/空 text/proto",
      parsed.learn.length === 2
      && parsed.learn[0].actorId === "actor-李逵" && parsed.learn[0].text.indexOf("<") < 0
      && parsed.learn[0].text.indexOf("沂岭有虎") >= 0
      && parsed.learn[0].tags[1].indexOf("<") < 0
      && parsed.learn[1].actorId === "actor-其他" && parsed.learn[1].source === "rumor");
    const bad = PB.parseBreakJudgeReply('{"learn":"not-array","breaks":[]}');
    t("learn 非数组时丢弃不抛", bad.breaks.length === 0 && bad.learn.length === 0);
    const msgs = PB.buildBreakJudgeMessages({ node: NODES[0], playerText:"", reply:"", events: NODES });
    const all = msgs.map(m => m.content).join("\n");
    t("轻判定 prompt 允许同时含 breaks/learn 并给出 schema 与 actorId 候选",
      all.indexOf("learn") >= 0 && all.indexOf('"learn":[{"actorId"') >= 0
      && all.indexOf("actor-李逵") >= 0 && all.indexOf("顶层只允许 breaks") >= 0);
  }
  {
    const { ctx, T, P } = mkPureCtx();
    const calls = [], asyncRes = [];
    installJudge(ctx, () => Promise.resolve(JSON.stringify({ breaks: [], learn: [
      { actorId:"actor-李逵", factId:"k-judge", text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler" }
    ] })), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const reply = "李逵停下歇脚，问店家讨碗水喝。";
    const res = ctx.__plotBranchApplyFromReply(reply, trav.id, {
      playerText:"我陪李逵歇脚", onAsyncResult: r => asyncRes.push(r)
    });
    t("无块且规则未命中：挂 judgePromise 不阻塞",
      res.found === false && res.auto === "judge_pending" && res.recorded === 0 && typeof res.judgePromise.then === "function");
    const jr = await res.judgePromise;
    const w = P.load(st.id).worldTick;
    t("judge 只返回 learn：结果回来后写知识+tick+持久化+回调（不循环）",
      jr.auto === "judge" && jr.recorded === 0 && jr.learnApplied === 1
      && calls.length === 1 && asyncRes.length === 1 && asyncRes[0].learnApplied === 1
      && !!w.actors["actor-李逵"].knowledge["k-judge"]
      && Object.keys(w.actors["actor-其他"].knowledge).length === 0
      && w.events.e707.status === "at_risk"
      && !!P.load(st.id).worldTick && calls[0].extra._pbJudge === true);
    const dup = ctx.__plotBranchApplyFromReply(reply, trav.id, { playerText:"我陪李逵歇脚" });
    await Promise.resolve();
    t("同 node+reply 不重复判定/不重复写知识（不循环）",
      dup.auto === "duplicate" && calls.length === 1 && asyncRes.length === 1
      && Object.keys(P.load(st.id).worldTick.actors["actor-李逵"].knowledge).length === 1);
  }
  {
    /* judge 同时返回 event_prevented + learn → 分支断点 + worldtick 同步 invalidated */
    const { ctx, T, P } = mkPureCtx();
    const calls = [];
    installJudge(ctx, () => Promise.resolve(JSON.stringify({
      breaks: [{ kind:"event_prevented", refId:"e707", label:"阻止夜过沂岭", eventIds:["e707"] }],
      learn: [{ actorId:"actor-李逵", factId:"k-j2", text:"沂岭有虎", tags:["yiling_tiger"], source:"traveler" }]
    })), calls);
    const { st, trav } = mkTrav(T, P, "rewrite");
    const res = ctx.__plotBranchApplyFromReply("李逵点点头，背起行囊往山下走去。", trav.id, {
      playerText:"我把沂岭有虎的消息告诉他"
    });
    const jr = await res.judgePromise;
    const st2 = P.load(st.id);
    t("judge event_prevented+learn：断点落盘 + worldtick e707/下游 invalidated + 知识入账",
      jr.recorded === 1 && jr.branchBecameActive === true && jr.learnApplied === 1
      && st2.branch.active === true
      && st2.worldTick.events.e707.status === "invalidated"
      && st2.worldTick.events.e709.status === "invalidated"
      && st2.worldTick.events.e720.status === "invalidated"
      && !!st2.worldTick.actors["actor-李逵"].knowledge["k-j2"]
      && Object.keys(st2.worldTick.actors["actor-其他"].knowledge).length === 0);
  }
  {
    /* 主模型自带 plbranch event_prevented 时也同步 worldtick */
    const { ctx, T, P } = mkPureCtx();
    const { st, trav } = mkTrav(T, P, "rewrite");
    const raw = '李逵绕道下山。\n<!-- <plbranch>{"breaks":[{"kind":"event_prevented","refId":"e707","label":"改道","eventIds":["e707"]}]}</plbranch> -->';
    const r = ctx.__plotBranchApplyFromReply(raw, trav.id, { playerText:"我劝李逵改道" });
    const st2 = P.load(st.id);
    t("主模型 plbranch event_prevented → recordBreak + worldtick 同步 invalidated",
      r.auto === "model_block" && r.recorded === 1
      && st2.branch.active === true
      && st2.worldTick && st2.worldTick.events.e707.status === "invalidated"
      && st2.worldTick.events.e709.status === "invalidated");
  }
  {
    /* 手动知识/推进 + UI 伪 DOM */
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
      "rp/worldtick.js", "rp/chat.js", "rp/aifill.js", "rp/group.js", "rp/cardexport.js", "rp/cardimport.js",
      "rp/traverse.js", "rp/traverse2.js", ...__APP_FILES(WWW)];
    let loadErr = null, loadAt = "";
    for(const f of files){
      try{ vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename:f }); }
      catch(e){ loadErr = e; loadAt = f; break; }
    }
    t("UI 上下文按序载入（含 worldtick）不抛错" + (loadErr ? "（" + loadAt + ":" + loadErr.message + "）" : ""), !loadErr);
    vm.runInContext("window.__DATA__ = " + JSON.stringify(DATA) + "; INDEX = window.__DATA__.index; window.__WORLDCARD_r1 = __WORLDCARD_r1;", ctx);
    const ev = code => vm.runInContext(code, ctx);
    const viewHTML = () => els.view.innerHTML;
    const TUI = ev("RP_TRAVERSE"), PUI = ev("RP_PLOTRUN");
    const stUI = PUI.start("r1", "stage-00");
    const travUI = TUI.newSession({ mode:"plotline", worldKind:"book", worldId:"r1",
      worldName:"《水浒传》", plotrunId: stUI.id, directorMode:"rewrite" });
    TUI.syncPlotBranch(travUI);
    ev("CHAT = {mode:'traverse', travId: '" + travUI.id + "'};");
    ev("travBranchReview()");
    const html0 = viewHTML();
    t("「我改变了什么」含 🌍 世界推进区；未初始化显示未初始化 + 手动表单/推进按钮",
      html0.indexOf("🌍 世界推进") >= 0 && html0.indexOf("世界状态尚未初始化") >= 0
      && html0.indexOf("plKnowActor") >= 0 && html0.indexOf("plKnowText") >= 0
      && html0.indexOf("plKnowTags") >= 0 && html0.indexOf("plKnowSubmit") >= 0
      && html0.indexOf("plWorldAdvance1") >= 0 && html0.indexOf("plWorldAdvance3") >= 0
      && html0.indexOf("记录一条知识") >= 0);
    t("UI HTML 无新增内联事件属性（onclick=/onerror= 等不来自模板）",
      html0.indexOf("onclick=") < 0 && html0.indexOf("onerror=") < 0);
    const actorOpts = (html0.match(/<option value="actor-李逵"/g) || []).length;
    t("actorId 下拉含当前节点人物 actor-李逵", actorOpts >= 1);

    /* 手动记录知识（带 XSS 文本） */
    document.getElementById("plKnowActor").value = "actor-李逵";
    document.getElementById("plKnowActorInput").value = "";
    document.getElementById("plKnowFactId").value = "k-manual";
    document.getElementById("plKnowText").value = "沂岭有虎<img src=x onerror=alert(1)>";
    document.getElementById("plKnowTags").value = "yiling_tiger, hazard";
    ev("travWorldKnowledgeSubmit()");
    const wUI = PUI.load(stUI.id).worldTick;
    t("手动记录知识：只写所选 actor、tag/source 正确、tick 后 e707 at_risk、报告刷新",
      !!wUI && !!wUI.actors["actor-李逵"].knowledge["k-manual"]
      && wUI.actors["actor-李逵"].knowledge["k-manual"].tags.indexOf("hazard") >= 0
      && wUI.actors["actor-李逵"].knowledge["k-manual"].source === "traveler"
      && Object.keys(wUI.actors["actor-其他"].knowledge).length === 0
      && wUI.events.e707.status === "at_risk");
    const html1 = viewHTML();
    t("手动记录后报告展示 day/状态统计/changed events/计划与知识摘要",
      html1.indexOf("第 0 天") >= 0 && html1.indexOf("生变风险") >= 0
      && html1.indexOf("已变更事件（原定 → 现在）") >= 0
      && html1.indexOf("e707") >= 0 && html1.indexOf("另寻安顿（规避风险）") >= 0
      && html1.indexOf("k-manual") < 0 && html1.indexOf("沂岭有虎") >= 0);
    t("UI 输出转义 XSS：原始 <img/onerror 不泄漏", html1.indexOf("<img src=x") < 0
      && html1.indexOf("onerror=alert(1)") >= 0);

    /* 按钮绑定走 el.onclick（非内联属性），点 1天 + 3天 = day 4 */
    const btn1 = document.getElementById("plWorldAdvance1");
    const btn3 = document.getElementById("plWorldAdvance3");
    t("推进按钮绑定 onclick 处理函数（非内联事件）",
      typeof btn1.onclick === "function" && typeof btn3.onclick === "function");
    btn1.onclick();
    t("推进 1 天：day=1 并持久化", PUI.load(stUI.id).worldTick.clock.day === 1
      && viewHTML().indexOf("第 1 天") >= 0);
    btn3.onclick();
    t("推进 3 天：day=4 并持久化", PUI.load(stUI.id).worldTick.clock.day === 4
      && viewHTML().indexOf("第 4 天") >= 0);
    t("刷新钩子存在且可调用不抛", (() => {
      let ok = true;
      try{ ev("window.__plWorldTickRefresh()"); }catch(e){ ok = false; }
      return ok && typeof ctx.__plWorldTickRefresh === "function";
    })());
  }

  console.log("worldtick_wire: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.error("worldtick_wire fatal:", e && e.stack || e);
  process.exit(1);
});
