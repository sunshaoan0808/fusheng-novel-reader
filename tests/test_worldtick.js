/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 原著线 P1-f · 世界推进纯模块 RP_WORLDTICK 回归（纯 Node，无依赖、无网络）。
 * 覆盖：模块形态/纯边界、旧坏数据归一化与原型污染防护、人物知识账隔离/去重/更新、
 * 目标/计划归一化、规则重算（首条命中、requires 各条件 / forbidKnowledge / fromPlanId / actorTag）、
 * 李逵 e707 案例（不知情 canon → 告知后计划改道、e707 及下游 invalidated）、
 * tick 时间推进/依赖传播/at_risk 不传播/replaced 下游不失效/环依赖终止/日志上限、
 * reportState 稳定排序、index 加载顺序与 214 脚本数门禁。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
function t(name, ok, extra){
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, extra !== undefined ? (" :: " + extra) : ""); }
}
const ROOT = path.join(__dirname, "..");
const WT = require(path.join(ROOT, "www", "rp", "worldtick.js"));
const src = fs.readFileSync(path.join(ROOT, "www", "rp", "worldtick.js"), "utf8");
const index = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
const json = v => JSON.stringify(v);

/* ---------- 0. 模块形态与纯模块边界 ---------- */
{
  t("VERSION=1 且 EVENT_STATUS 五态齐全",
    WT.VERSION === 1
    && WT.EVENT_STATUS.canon === "canon" && WT.EVENT_STATUS.at_risk === "at_risk"
    && WT.EVENT_STATUS.invalidated === "invalidated" && WT.EVENT_STATUS.replaced === "replaced"
    && WT.EVENT_STATUS.original === "original");
  t("KNOW_SOURCE 含 witness/traveler/rumor/investigation",
    ["witness", "traveler", "rumor", "investigation"].every(k => WT.KNOW_SOURCE[k] === k));
  t("API 齐全且同时支持 CommonJS / globalThis.RP_WORLDTICK",
    ["normalizeState", "ensureWorld", "addKnowledge", "whoKnows", "setGoal", "setPlan",
     "recomputePlans", "applyRules", "tick", "reportState"].every(k => typeof WT[k] === "function")
    && /module\.exports\s*=\s*api/.test(src)
    && /globalThis\.RP_WORLDTICK\s*=\s*api/.test(src));
  t("模块不含 DOM/本地存储/定时器/网络/eval/innerHTML",
    !/\b(?:document|localStorage|sessionStorage|XMLHttpRequest|setTimeout|setInterval|fetch|eval)\b/.test(src)
    && !/\.innerHTML\b/.test(src)
    && !/new\s+Function\b/.test(src)
    && !/RP_PLOTBRANCH\s*\.\s*(?:recordBreak|load|save)/.test(src));
  t("VM 经典脚本加载挂 globalThis.RP_WORLDTICK",
    (() => {
      const ctx = { console };
      ctx.globalThis = ctx;
      vm.createContext(ctx);
      vm.runInContext(src, ctx);
      return !!(ctx.RP_WORLDTICK && ctx.RP_WORLDTICK.VERSION === 1
        && typeof ctx.RP_WORLDTICK.tick === "function");
    })());
}

/* ---------- 1. normalizeState / ensureWorld ---------- */
{
  const input = {};
  const st0 = WT.normalizeState(input);
  t("normalizeState(null/{}) 补默认且不改入参",
    input.clock === undefined && st0.v === 1 && st0.clock.day === 0 && st0.clock.label === ""
    && st0.actors && st0.events && Array.isArray(st0.log) && st0.log.length === 0);
  const stNull = WT.normalizeState(null);
  t("normalizeState(null) 不抛并返回默认", stNull.v === 1 && stNull.clock.day === 0);
  const stStr = WT.normalizeState("{bad json");
  t("normalizeState 坏 JSON 字符串不抛", stStr.v === 1 && stStr.clock.day === 0);

  const oldRaw = {
    v: 0, id: "plotrun-1", mode: "rewrite", day: 3, label: "第三日",
    actors: [
      { id: "a1", name: "甲", alive: 1, goals: ["护送"], plan: "赶路", extra: "drop" },
      { id: "a2", name: "乙", alive: false, knowledge: [{ id: "k1", text: "旧闻", tags: ["rumor"], source: "rumor", day: 2 }] }
    ],
    events: [
      { id: "e1", title: "旧事件", status: "weird", dependsOn: ["e0", "e0", "missing"], extra: "drop" },
      { id: "e2", title: "次事件", status: "at_risk", dependsOn: [] }
    ],
    log: [{ day: 1, changes: [] }]
  };
  const beforeOld = json(oldRaw);
  const oldSt = WT.normalizeState(oldRaw);
  t("旧/散乱数据补默认并保留顶层字段以外的已知语义（未知字段丢弃）",
    oldSt.v === 1 && oldSt.clock.day === 3 && oldSt.clock.label === "第三日"
    && !("id" in oldSt) && !("mode" in oldSt) && json(oldRaw) === beforeOld);
  t("events 数组归一化为 map、默认 canon、依赖去重、未知依赖保留容错",
    oldSt.events.e1 && oldSt.events.e1.status === "canon"
    && oldSt.events.e1.dependsOn.length === 2
    && oldSt.events.e1.dependsOn[0] === "e0" && oldSt.events.e1.dependsOn[1] === "missing"
    && !("extra" in oldSt.events.e1) && oldSt.events.e2.status === "at_risk");
  t("actors 数组归一化字段、alive 布尔、goals/plan 对象形、knowledge 数组转 map",
    oldSt.actors.a1.name === "甲" && oldSt.actors.a1.alive === true
    && oldSt.actors.a1.goals[0].label === "护送"
    && oldSt.actors.a1.plan[0].label === "赶路" && oldSt.actors.a1.planId === "赶路"
    && !("extra" in oldSt.actors.a1)
    && oldSt.actors.a2.alive === false && oldSt.actors.a2.knowledge.k1.text === "旧闻"
    && oldSt.actors.a2.knowledge.k1.source === "rumor");
  const oldMap = WT.normalizeState({
    clock: { day: "5", label: "  " },
    actors: { b: { name: "乙", goals: [{ id: "g1", label: "守家", steps: ["巡逻"] }] } },
    events: { e9: { title: "九", status: "original" } }
  });
  t("actors/events map 形态同样兼容且 key 作 id",
    oldMap.clock.day === 5 && oldMap.actors.b.id === "b"
    && oldMap.actors.b.goals[0].id === "g1" && oldMap.actors.b.goals[0].steps[0] === "巡逻"
    && oldMap.events.e9.id === "e9" && oldMap.events.e9.status === "original");
  t("clock 数字/字符串天容错且负数归零",
    WT.normalizeState({ clock: 7 }).clock.day === 7
    && WT.normalizeState({ clock: { day: -3 } }).clock.day === 0
    && WT.normalizeState({ clock: "bad" }).clock.day === 0);
  const wrapped = WT.ensureWorld({ v: 1, id: "plotrun", runId: "r1", world: { v: 1, clock: { day: 4, label: "四" }, actors: [], events: [] } });
  t("ensureWorld 接受 plotrunOrState：world 内嵌与直接 state 均归一化",
    wrapped.clock.day === 4 && wrapped.clock.label === "四"
    && WT.ensureWorld(null).v === 1 && WT.ensureWorld({ clock: { day: 2 } }).clock.day === 2);
  const withOpts = WT.ensureWorld({}, { clock: { day: 9 }, events: [{ id: "x" }] });
  t("ensureWorld opts 可作缺省事件/时钟来源", withOpts.clock.day === 9 && withOpts.events.x.id === "x");

  const polluted = JSON.parse('{"v":1,"__proto__":{"polluted":true},"actors":{"__proto__":{"id":"__proto__","name":"x"},"constructor":{"id":"constructor"},"prototype":{"id":"prototype"},"a1":{"id":"a1","name":"甲","__proto__":{"hack":true},"knowledge":{"__proto__":{"id":"__proto__","text":"x"},"constructor":{"id":"constructor"},"k1":{"id":"k1","text":"ok","tags":["t"]}}}},"events":{"__proto__":{"id":"__proto__"},"constructor":{"id":"constructor"},"e1":{"id":"e1","title":"一","dependsOn":["__proto__","constructor","e1"]}},"log":[{"day":1,"changes":[{"type":"x","reason":"ok","__proto__":{"h":1}}]}]}');
  const pst = WT.normalizeState(polluted);
  t("原型污染防护：危险键丢弃且不污染 Object.prototype",
    ({}).polluted === undefined && ({}).hack === undefined && ({}).h === undefined
    && !Object.prototype.hasOwnProperty.call(pst.actors, "__proto__")
    && !Object.prototype.hasOwnProperty.call(pst.actors, "constructor")
    && !Object.prototype.hasOwnProperty.call(pst.actors, "prototype")
    && !Object.prototype.hasOwnProperty.call(pst.events, "__proto__")
    && pst.actors.a1 && pst.actors.a1.id === "a1"
    && pst.actors.a1.knowledge.k1 && pst.actors.a1.knowledge.k1.text === "ok"
    && pst.events.e1 && pst.events.e1.id === "e1"
    && pst.events.e1.dependsOn.length === 1 && pst.events.e1.dependsOn[0] === "e1"
    && !Object.prototype.hasOwnProperty.call(pst.events.e1.dependsOn, "__proto__"));
  const badActor = WT.addKnowledge(WT.normalizeState({}), "__proto__", { id: "k", text: "x" });
  t("危险 actorId 被拒绝且不建档", badActor.ok === false && badActor.added === false);

  const longStr = "x".repeat(1000);
  const longSt = WT.normalizeState({
    clock: { day: 1, label: longStr },
    actors: [{ id: longStr, name: longStr, goals: [longStr],
      plan: [{ id: longStr, label: longStr, steps: [longStr] }],
      knowledge: [{ id: longStr, text: longStr, tags: [longStr], source: longStr }] }],
    events: [{ id: longStr, title: longStr, status: "canon", dependsOn: [longStr] }],
    log: Array.from({ length: 80 }, (_, i) => ({ day: i, changes: [] }))
  });
  const longActorId = Object.keys(longSt.actors)[0];
  const longEventId = Object.keys(longSt.events)[0];
  t("超长输入安全截断且 log 只留最近 50 条",
    longSt.clock.label.length <= 80
    && longActorId.length <= 120 && longSt.actors[longActorId].name.length <= 80
    && longSt.events[longEventId].title.length <= 120
    && longSt.events[longEventId].dependsOn[0].length <= 120
    && longSt.log.length === 50 && longSt.log[0].day === 30 && longSt.log[49].day === 79);
  const hugeLogSt = WT.normalizeState({ log: [{ day: 1, changes: Array.from({ length: 300 }, () => ({ type: "x" })) }] });
  t("单条 log.changes 也有上限", hugeLogSt.log[0].changes.length <= 200);
}

/* ---------- 2. 知识账：隔离 / 去重 / 更新 / 自动建档 / 纯查询 ---------- */
{
  const base = WT.normalizeState({
    clock: { day: 1, label: "第一日" },
    actors: [{ id: "actor-李逵", name: "李逵", goals: ["送母回乡"], plan: ["夜过沂岭"] }],
    events: [{ id: "e707", title: "李逵背娘夜过沂岭", status: "canon", dependsOn: [] }]
  });
  const baseBefore = json(base);
  const r1 = WT.addKnowledge(base, "actor-李逵",
    { id: "k-tiger", text: "沂岭有虎", tags: ["yiling_tiger"], source: "traveler" },
    { day: 1 });
  t("addKnowledge 写入对象事实：ok/added/字段齐全且仅写入目标 actor",
    r1.ok === true && r1.added === true && r1.fact.id === "k-tiger"
    && r1.state.actors["actor-李逵"].knowledge["k-tiger"].text === "沂岭有虎"
    && r1.state.actors["actor-李逵"].knowledge["k-tiger"].source === "traveler"
    && r1.state.actors["actor-李逵"].knowledge["k-tiger"].tags[0] === "yiling_tiger"
    && r1.state.actors["actor-李逵"].knowledge["k-tiger"].day === 1
    && json(base) === baseBefore && r1.state !== base);
  t("whoKnows 按 factId 或 tag 查询，返回排序 actorId",
    json(WT.whoKnows(r1.state, "k-tiger")) === json(["actor-李逵"])
    && json(WT.whoKnows(r1.state, "yiling_tiger")) === json(["actor-李逵"])
    && WT.whoKnows(r1.state, "nope").length === 0
    && WT.whoKnows(null, "x").length === 0 && WT.whoKnows(r1.state, null).length === 0);
  const dup = WT.addKnowledge(r1.state, "actor-李逵", { id: "k-tiger", text: "沂岭有虎", tags: ["yiling_tiger"], source: "traveler" }, { day: 1 });
  t("同 actor 同 id 去重：不重复条目不标 added",
    dup.ok === true && dup.added === false && dup.updated === false
    && Object.keys(dup.state.actors["actor-李逵"].knowledge).length === 1);
  const upd = WT.addKnowledge(r1.state, "actor-李逵", { id: "k-tiger", text: "沂岭有虎，须绕行", tags: ["yiling_tiger"], source: "traveler" }, { day: 1 });
  t("同 actor 同 id 更新文本：仍一条记录且 updated=true",
    upd.ok === true && upd.added === false && upd.updated === true
    && Object.keys(upd.state.actors["actor-李逵"].knowledge).length === 1
    && upd.state.actors["actor-李逵"].knowledge["k-tiger"].text === "沂岭有虎，须绕行"
    && r1.state.actors["actor-李逵"].knowledge["k-tiger"].text === "沂岭有虎");
  const strFact = WT.addKnowledge(base, "actor-李逵", "浔阳江有风浪", { tags: ["river"], source: "rumor", day: 2 });
  t("字符串 fact 自动归一化为 id/text/tags/source/day",
    strFact.ok && strFact.added && strFact.fact.text === "浔阳江有风浪"
    && strFact.fact.id === "浔阳江有风浪" && strFact.fact.source === "rumor"
    && json(WT.whoKnows(strFact.state, "river")) === json(["actor-李逵"]));
  const auto = WT.addKnowledge(WT.normalizeState({}), "actor-new", { id: "k1", text: "新事实" });
  t("缺失 actor 自动建档案（默认 alive/空 goals/plan）",
    auto.ok === true && auto.added === true
    && auto.state.actors["actor-new"] && auto.state.actors["actor-new"].name === "actor-new"
    && auto.state.actors["actor-new"].alive === true
    && auto.state.actors["actor-new"].plan.length === 0 && auto.state.actors["actor-new"].planId === "");
  const both = WT.normalizeState({
    actors: [{ id: "a" }, { id: "b" }],
    events: []
  });
  const onlyB = WT.addKnowledge(both, "b", { id: "k-shared", text: "只告诉乙", tags: ["secret"], source: "witness" });
  t("知识账隔离：只写一个 actor，不广播给其他 actor",
    json(WT.whoKnows(onlyB.state, "k-shared")) === json(["b"])
    && json(WT.whoKnows(onlyB.state, "secret")) === json(["b"])
    && Object.keys(onlyB.state.actors.a.knowledge).length === 0
    && onlyB.state.actors.b.knowledge["k-shared"].text === "只告诉乙");
  let badOk = true;
  try {
    WT.addKnowledge(base, "", { id: "x", text: "y" });
    WT.addKnowledge(base, "actor-李逵", null);
    WT.addKnowledge(base, "actor-李逵", 123);
    WT.addKnowledge(base, "actor-李逵", { tags: [] });
    WT.addKnowledge(null, "a", "x");
    WT.addKnowledge(base, "actor-李逵", { id: "x", text: "y", tags: "not-array" }, { source: { bad: 1 } });
  } catch (e) { badOk = false; }
  t("坏 fact/actor/state 不抛", badOk);
  const badFact = WT.addKnowledge(base, "actor-李逵", { tags: ["x"] });
  t("无效 fact 返回 ok:false 且不产生知识", badFact.ok === false && badFact.added === false
    && Object.keys(badFact.state.actors["actor-李逵"].knowledge).length === 0);
}

/* ---------- 3. setGoal / setPlan ---------- */
{
  const base = WT.normalizeState({ actors: [{ id: "a", name: "甲" }] });
  const baseBefore = json(base);
  const g1 = WT.setGoal(base, "a", "守渡口");
  t("setGoal 归一化字符串且不可变",
    g1.ok && g1.state.actors.a.goals.length === 1
    && g1.state.actors.a.goals[0].id === "守渡口"
    && g1.state.actors.a.goals[0].label === "守渡口"
    && json(base) === baseBefore);
  const g2 = WT.setGoal(base, "a", [{ id: "g2", label: "寻亲", steps: ["问路", { label: "渡江" }] }]);
  t("setGoal 归一化对象/数组与 steps",
    g2.state.actors.a.goals[0].id === "g2" && g2.state.actors.a.goals[0].label === "寻亲"
    && json(g2.state.actors.a.goals[0].steps) === json(["问路", "渡江"]));
  const p1 = WT.setPlan(base, "a", "赶夜路");
  t("setPlan 字符串归一化并派生 planId", p1.ok && p1.planId === "赶夜路"
    && p1.state.actors.a.plan[0].label === "赶夜路" && json(base) === baseBefore);
  const p2 = WT.setPlan(base, "a", { id: "p-lodge", label: "岭下借宿", steps: ["岭下借宿", "绕行"] }, { planId: "p-lodge" });
  t("setPlan 对象/数组与 meta 归一化", p2.ok && p2.planId === "p-lodge"
    && p2.state.actors.a.plan[0].label === "岭下借宿"
    && p2.state.actors.a.plan[0].steps[1] === "绕行");
  const p3 = WT.setPlan(base, "a", [{ id: "s1", label: "A" }, { id: "s2", label: "B" }]);
  t("setPlan 数组多步保留顺序与首个 planId", p3.state.actors.a.plan.length === 2
    && p3.state.actors.a.planId === "s1");
  const autoG = WT.setGoal(base, "new-a", "新目标");
  t("setGoal 缺失 actor 自动建档", autoG.ok && autoG.state.actors["new-a"].goals[0].label === "新目标");
  let badOk = true;
  try {
    WT.setGoal(base, "", "x");
    WT.setGoal(null, "a", null);
    WT.setPlan(base, "", "x");
    WT.setPlan(base, "a", null, null);
    WT.setPlan(null, "a", { id: "__proto__", label: "x" });
  } catch (e) { badOk = false; }
  t("setGoal/setPlan 坏输入不抛", badOk && WT.setGoal(base, "", "x").ok === false
    && WT.setPlan(base, "", "x").ok === false);
}

/* ---------- 4. 李逵 e707 案例 fixture ---------- */
const LIKUI_EVENTS = [
  { id: "e707", title: "李逵背娘夜过沂岭", status: "canon", dependsOn: [] },
  { id: "e709", title: "李逵杀四虎", status: "canon", dependsOn: ["e707"] },
  { id: "e711", title: "猎户抬虎", status: "canon", dependsOn: ["e709"] },
  { id: "e720", title: "回山诉苦", status: "canon", dependsOn: ["e707"] }
];
const LIKUI_ACTORS = [
  { id: "actor-李逵", name: "李逵", alive: true, goals: ["送母回乡"], plan: ["夜过沂岭"] }
];
const LIKUI_RULES = [{
  id: "rule-yiling",
  actorId: "actor-李逵",
  requiresGoals: ["送母回乡"],
  requiresTags: ["yiling_tiger"],
  setPlan: { id: "plan-lodge", label: "岭下借宿", steps: ["岭下借宿", "绕行"] },
  reason: "李逵得知沂岭有虎，改道岭下借宿/绕行",
  eventEffects: [{ eventId: "e707", status: "invalidated", reason: "李逵改道，e707 不再按原著发生" }]
}];
{
  const base = WT.normalizeState({
    v: 1, clock: { day: 0, label: "开局" },
    actors: LIKUI_ACTORS, events: LIKUI_EVENTS
  });
  const baseBefore = json(base);
  t("李逵 fixture 初始态：e707..e720 canon、计划夜过沂岭、目标送母回乡",
    ["e707", "e709", "e711", "e720"].every(id => base.events[id].status === "canon")
    && base.events.e709.dependsOn[0] === "e707"
    && base.events.e711.dependsOn[0] === "e709"
    && base.events.e720.dependsOn[0] === "e707"
    && base.actors["actor-李逵"].planId === "夜过沂岭"
    && base.actors["actor-李逵"].goals[0].label === "送母回乡");

  const tick0 = WT.tick(base, { days: 1, rules: LIKUI_RULES });
  t("未告知：tick(1) 后 e707 仍 canon、计划不变、无 changes、原 state 不变",
    tick0.ok === true && tick0.state.clock.day === 1
    && tick0.state.events.e707.status === "canon"
    && tick0.state.actors["actor-李逵"].planId === "夜过沂岭"
    && tick0.changes.length === 0 && json(base) === baseBefore
    && tick0.state.log.length === 1 && tick0.state.log[0].day === 1
    && tick0.state.log[0].changes.length === 0);

  const known = WT.addKnowledge(base, "actor-李逵",
    { id: "k-tiger", text: "沂岭有虎", tags: ["yiling_tiger"], source: "traveler" });
  t("旅人告知写入 actor-李逵 知识账，whoKnows 仅返回李逵",
    known.ok && known.added
    && json(WT.whoKnows(known.state, "k-tiger")) === json(["actor-李逵"])
    && json(WT.whoKnows(known.state, "yiling_tiger")) === json(["actor-李逵"])
    && json(base) === baseBefore);

  const tick1 = WT.tick(known.state, { days: 1, rules: LIKUI_RULES });
  const li = tick1.state.actors["actor-李逵"];
  t("告知后 tick：计划变岭下借宿/绕行（planId=plan-lodge）",
    tick1.ok === true && tick1.state.clock.day === 1
    && li.planId === "plan-lodge" && li.plan[0].label === "岭下借宿"
    && li.plan[0].steps.indexOf("绕行") >= 0
    && li.knowledge["k-tiger"].source === "traveler");
  t("告知后 tick：e707 invalidated，沿 dependsOn e709/e711/e720 全部 invalidated",
    tick1.state.events.e707.status === "invalidated"
    && tick1.state.events.e709.status === "invalidated"
    && tick1.state.events.e711.status === "invalidated"
    && tick1.state.events.e720.status === "invalidated");
  t("changes 含计划重算 1 条 + e707 规则失效 1 条 + 下游传播 3 条",
    tick1.changes.filter(c => c.type === "plan").length === 1
    && tick1.changes.filter(c => c.type === "event_status" && c.eventId === "e707").length === 1
    && tick1.changes.filter(c => c.type === "event_status" && c.cause).length === 3
    && tick1.changes.length === 5);
  t("log 追加本次 tick 记录（day + changes）",
    tick1.state.log.length === 1 && tick1.state.log[0].day === 1
    && tick1.state.log[0].changes.length === 5);
  const rep = WT.reportState(tick1.state);
  t("reportState 反映李逵案例：day/状态计数/changedEvents/actorPlans",
    rep.day === 1
    && rep.eventsByStatus.canon === 0 && rep.eventsByStatus.invalidated === 4
    && rep.eventsByStatus.at_risk === 0 && rep.eventsByStatus.replaced === 0
    && rep.eventsByStatus.original === 0
    && json(rep.changedEvents.map(e => e.id)) === json(["e707", "e709", "e711", "e720"])
    && rep.changedEvents.every(e => e.title && e.status === "invalidated" && e.reason)
    && rep.actorPlans.length === 1 && rep.actorPlans[0].id === "actor-李逵"
    && rep.actorPlans[0].planId === "plan-lodge"
    && rep.actorPlans[0].planLabel === "岭下借宿/绕行"
    && rep.actorPlans[0].knowledgeCount === 1);
  t("planLabel 含 label+steps 去重拼接", rep.actorPlans[0].planLabel === "岭下借宿/绕行");
  t("告知后 tick 未修改 known.state（不可变）",
    known.state.events.e707.status === "canon" && known.state.clock.day === 0);
  const tickAgain = WT.tick(tick1.state, { days: 0, rules: LIKUI_RULES });
  t("相同 state 重复 tick(days=0) 幂等：无新 changes、不重复写 log",
    tickAgain.changes.length === 0 && tickAgain.state.log.length === tick1.state.log.length
    && tickAgain.state.events.e707.status === "invalidated");
  const tickAfter = WT.tick(tick1.state, { days: 1, rules: LIKUI_RULES });
  t("已推进后再次 tick(1) 幂等：无新 changes、状态保持、仅追加一条空变化日志",
    tickAfter.changes.length === 0
    && tickAfter.state.events.e709.status === "invalidated"
    && tickAfter.state.actors["actor-李逵"].planId === "plan-lodge"
    && tickAfter.state.log.length === 2 && tickAfter.state.log[1].changes.length === 0);
}

/* ---------- 5. 规则匹配细节：首条命中 / requiresKnowledge / forbid / fromPlanId / actorTag / applyRules ---------- */
{
  const st = WT.normalizeState({
    actors: [{
      id: "actor-lk", name: "李逵", tags: ["lk-tag"],
      goals: [{ id: "g-home", label: "送母回乡" }],
      knowledge: [
        { id: "k-tiger", text: "沂岭有虎", tags: ["yiling_tiger", "danger"] },
        { id: "k-rain", text: "大雨", tags: ["weather"] }
      ],
      plan: [{ id: "plan-night", label: "夜过沂岭" }]
    }],
    events: [{ id: "e707", status: "canon" }, { id: "e709", status: "canon", dependsOn: ["e707"] }]
  });
  const rules = [
    { id: "specific", actorId: "actor-lk", requiresKnowledge: ["k-tiger"], requiresGoals: ["送母回乡"],
      fromPlanId: "plan-night", setPlan: { id: "plan-lodge", label: "岭下借宿", steps: ["绕行"] } },
    { id: "general", actorId: "actor-lk", requiresKnowledge: ["yiling_tiger"],
      setPlan: { id: "plan-general", label: "通用方案" } }
  ];
  const r = WT.recomputePlans(st, rules);
  t("recomputePlans 同一 actor 首条命中（更具体规则覆盖后续规则），且不修改原 state",
    r.ok === true && r.state.actors["actor-lk"].planId === "plan-lodge"
    && r.changes.length === 1 && r.changes[0].ruleId === "specific"
    && st.actors["actor-lk"].planId === "plan-night");
  const rFirstFlipped = WT.recomputePlans(st, [rules[1], rules[0]]);
  t("规则顺序决定首条命中", rFirstFlipped.state.actors["actor-lk"].planId === "plan-general");
  const rForbid = WT.recomputePlans(st, [
    { actorId: "actor-lk", forbidKnowledge: ["k-rain"], setPlan: "不应命中" },
    { actorId: "actor-lk", requiresKnowledge: ["yiling_tiger"], setPlan: "应命中" }
  ]);
  t("forbidKnowledge 命中即跳过该规则（继续后面的规则）",
    rForbid.state.actors["actor-lk"].planId === "应命中");
  const rTag = WT.recomputePlans(st, [
    { actorTag: "lk-tag", requiresTags: ["danger"], plan: "按 actor 标签匹配" }
  ]);
  t("actorTag 匹配 actor tags/name/id，plan 字段别名支持",
    rTag.state.actors["actor-lk"].planId === "按 actor 标签匹配");
  const rName = WT.recomputePlans(st, [{ actorTag: "李逵", plan: "按名字" }]);
  t("actorTag 可匹配 actor 名字", rName.state.actors["actor-lk"].planId === "按名字");
  const same = WT.applyRules(st, []);
  t("无规则/不匹配返回同内容新 state（ok:true、changes 空、不改入参）",
    same.ok === true && same.changes.length === 0
    && json(same.state) === json(st) && same.state !== st);
  const noMatch = WT.recomputePlans(st, [{ requiresKnowledge: ["missing"], setPlan: "x" }]);
  t("不匹配规则不改变计划/事件", noMatch.changes.length === 0
    && noMatch.state.actors["actor-lk"].planId === "plan-night");
  let badOk = true;
  try {
    WT.recomputePlans(null, null);
    WT.recomputePlans(st, "bad");
    WT.recomputePlans(st, [null, "x", 5, { requiresKnowledge: [null, ""], setPlan: null }]);
    WT.recomputePlans(st, [{ get requiresKnowledge() { throw new Error("bad getter"); } }]);
    WT.tick(st, { days: "bad", rules: [null, { eventEffects: [null, { eventId: "missing", status: "invalidated" }] }] });
    WT.tick(st, { rules: [{ actorId: "actor-lk", eventEffects: [{ eventId: "e707", status: "nope" }] }] });
  } catch (e) { badOk = false; }
  t("坏 rules / 缺字段 / getter 抛错 / 未知 event 均不抛", badOk);
  const unknownEv = WT.tick(st, { days: 1, rules: [{ actorId: "actor-lk", eventEffects: [
    { eventId: "to-be-original", status: "invalidated" },
    { eventId: "e707", status: "at_risk", reason: "有风险" }
  ] }] });
  t("未知 eventEffect 忽略、合法 effect 生效，at_risk 不自动失效下游",
    unknownEv.state.events.e707.status === "at_risk"
    && unknownEv.state.events.e709.status === "canon"
    && !Object.prototype.hasOwnProperty.call(unknownEv.state.events, "to-be-original"));
  const unknownActor = WT.tick(WT.normalizeState({ actors: [{ id: "a" }], events: [] }),
    { days: 1, rules: [{ actorId: "missing-actor", setPlan: "x" }] });
  t("规则指向未知 actor 容错不建档", unknownActor.ok && Object.keys(unknownActor.state.actors).length === 1);
}

/* ---------- 6. tick 事件状态机边界：环依赖 / at_risk / replaced / 日志上限 ---------- */
{
  const cycle = WT.normalizeState({
    events: [
      { id: "a", status: "invalidated", dependsOn: ["c"] },
      { id: "b", status: "canon", dependsOn: ["a"] },
      { id: "c", status: "canon", dependsOn: ["b"] }
    ]
  });
  const cy = WT.tick(cycle, { days: 1 });
  t("环依赖不无限循环且传播终止（seed invalidated 沿环染红）",
    cy.ok && ["a", "b", "c"].every(id => cy.state.events[id].status === "invalidated")
    && cy.changes.length === 2);
  const cycleNoSeed = WT.tick(WT.normalizeState({
    events: [
      { id: "a", status: "canon", dependsOn: ["b"] },
      { id: "b", status: "canon", dependsOn: ["a"] }
    ]
  }), { days: 1 });
  t("无 seed 的环依赖保持 canon 且正常返回",
    cycleNoSeed.ok && cycleNoSeed.state.events.a.status === "canon"
    && cycleNoSeed.state.events.b.status === "canon");
  const unknownDep = WT.tick(WT.normalizeState({
    events: [{ id: "e1", status: "canon", dependsOn: ["does-not-exist"] }]
  }), { days: 1 });
  t("未知 dependsOn 事件容错不抛不改状态",
    unknownDep.ok && unknownDep.state.events.e1.status === "canon" && unknownDep.changes.length === 0);

  const atRisk = WT.tick(WT.normalizeState({
    actors: [{ id: "a" }],
    events: [
      { id: "e1", status: "canon", dependsOn: [] },
      { id: "e2", status: "canon", dependsOn: ["e1"] },
      { id: "e3", status: "at_risk", dependsOn: ["e1"] }
    ]
  }), { days: 1, rules: [{ actorId: "a", eventEffects: [{ eventId: "e1", status: "at_risk", reason: "风向变了" }] }] });
  t("at_risk 不传播失效：e1 at_risk、下游 e2 保持 canon、原 at_risk e3 保持 at_risk",
    atRisk.state.events.e1.status === "at_risk"
    && atRisk.state.events.e1.reason === "风向变了"
    && atRisk.state.events.e2.status === "canon"
    && atRisk.state.events.e3.status === "at_risk");

  const replaced = WT.normalizeState({
    actors: [{ id: "a" }],
    events: [
      { id: "r", title: "被替代", status: "replaced", dependsOn: [] },
      { id: "d", title: "依赖替代", status: "canon", dependsOn: ["r"] },
      { id: "x", title: "再下游", status: "canon", dependsOn: ["d"] }
    ]
  });
  const repTick = WT.tick(replaced, { days: 1, rules: [{ actorId: "a", eventEffects: [{ eventId: "r", status: "invalidated" }] }] });
  t("replaced 处理：下游不因依赖 replaced 失效，replaced 也不被 at_risk/invalidated 覆盖",
    repTick.state.events.r.status === "replaced"
    && repTick.state.events.d.status === "canon"
    && repTick.state.events.x.status === "canon"
    && repTick.changes.length === 0);
  const invThenRisk = WT.tick(WT.normalizeState({
    actors: [{ id: "a" }],
    events: [{ id: "e1", status: "invalidated" }]
  }), { days: 0, rules: [{ actorId: "a", eventEffects: [{ eventId: "e1", status: "at_risk" }] }] });
  t("invalidated 状态不被后续 at_risk 降级", invThenRisk.state.events.e1.status === "invalidated");

  let st = WT.normalizeState({ clock: { day: 0 }, events: [] });
  for (let i = 0; i < 60; i++) st = WT.tick(st, { days: 1 }).state;
  t("连续 60 次 tick：clock 正常推进、log 上限 ≤50（保留最近）",
    st.clock.day === 60 && st.log.length === 50
    && st.log[0].day === 11 && st.log[49].day === 60
    && st.log.every(r => typeof r.day === "number" && Array.isArray(r.changes)));
  t("tick 坏输入容错：null/坏 opts/负 days 不抛且 days 缺省为 1",
    (() => {
      let ok = true;
      try {
        const a = WT.tick(null, null);
        const b = WT.tick(undefined, { days: "abc" });
        const c = WT.tick({ clock: { day: 2 } }, { days: -5 });
        const d = WT.tick({ clock: { day: 2 } }, { days: 0, label: "停顿" });
        if (!a.ok || a.state.clock.day !== 1) ok = false;
        if (!b.ok || b.state.clock.day !== 0) ok = false;
        if (!c.ok || c.state.clock.day !== 2) ok = false;
        if (!d.ok || d.state.clock.label !== "停顿" || d.state.clock.day !== 2) ok = false;
      } catch (e) { ok = false; }
      return ok;
    })());
}

/* ---------- 7. reportState 稳定排序与计数 ---------- */
{
  const st = WT.normalizeState({
    clock: { day: 8, label: "第八日" },
    actors: [
      { id: "z", name: "末", plan: "最后" },
      { id: "a", name: "首", knowledge: [{ id: "k", text: "知" }] }
    ],
    events: [
      { id: "e9", title: "九", status: "canon" },
      { id: "e2", title: "二", status: "invalidated", reason: "原因二" },
      { id: "e1", title: "一", status: "at_risk", reason: "原因一" },
      { id: "e3", title: "三", status: "replaced", reason: "原因三" },
      { id: "e0", title: "零", status: "original" }
    ]
  });
  const rep = WT.reportState(st);
  t("reportState：day/eventsByStatus 五态计数",
    rep.day === 8
    && rep.eventsByStatus.canon === 1 && rep.eventsByStatus.at_risk === 1
    && rep.eventsByStatus.invalidated === 1 && rep.eventsByStatus.replaced === 1
    && rep.eventsByStatus.original === 1);
  t("reportState：changedEvents 按 id 稳定排序且含 id/title/status/reason",
    json(rep.changedEvents.map(e => e.id)) === json(["e1", "e2", "e3"])
    && rep.changedEvents.every(e => e.id && e.title && e.status && e.reason));
  t("reportState：actorPlans 按 id 排序且含 id/name/planId/planLabel/knowledgeCount",
    json(rep.actorPlans.map(p => p.id)) === json(["a", "z"])
    && rep.actorPlans[0].name === "首" && rep.actorPlans[0].knowledgeCount === 1
    && rep.actorPlans[1].name === "末" && rep.actorPlans[1].planLabel === "最后");
  let badOk = true;
  try { WT.reportState(null); WT.reportState("bad"); WT.reportState({ get events() { throw new Error("x"); } }); }
  catch (e) { badOk = false; }
  t("reportState 坏输入不抛", badOk);
}

/* ---------- 8. index 加载位置与脚本数门禁 ---------- */
{
  const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  t("index 加载 rp/worldtick.js 且位于 rp/plotbranch.js 之后（紧邻）",
    scripts.includes("rp/worldtick.js")
    && scripts.indexOf("rp/worldtick.js") === scripts.indexOf("rp/plotbranch.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
  t("index 静态脚本数为 236（基线 203 + rp/worldtick.js）且全部本地",
    scripts.length === 236 && scripts.every(s => !/^(?:https?:)?\/\//i.test(s)),
    "当前 " + scripts.length);
  const p1 = fs.readFileSync(path.join(ROOT, "tests", "test_p1_media.js"), "utf8");
  const pf6 = fs.readFileSync(path.join(ROOT, "tests", "test_pf6_lazy_groups.js"), "utf8");
  t("脚本数门禁断言同步 236 并注明 +rp/worldtick.js",
    p1.includes("<= 236") && p1.includes("+rp/worldtick.js")
    && pf6.includes("<= 236") && pf6.includes("+rp/worldtick.js"));
}

console.log("worldtick: " + pass + " pass, " + fail + " fail");
if (fail) process.exit(1);
