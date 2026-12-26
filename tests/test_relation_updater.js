"use strict";
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const R = require("../www/rp/relation_state.js");
const U = require("../www/rp/relation_updater.js");
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log("ok - " + name); } catch (e) { fail++; console.error("FAIL - " + name + ": " + e.message); } }
function state(base = 85, mood = 0, guard = 0, resentment = 0) {
  return R.migrate({data:{甲:base}}).relations.甲 && R.apply(R.migrate({data:{甲:base}}), {
    id:"seed", source:{event_id:"seed", kind:"fixture"}, changes:[{name:"甲", values:{relation_base:base, mood, guard, resentment, betrayed:false, relation_mode:"normal"}}]
  });
}
function event(id, patch = {}) {
  return Object.assign({id, source:{event_id:"n:" + id, kind:"dialogue"}, source_event_id:"n:" + id,
    target_id:"甲", category:"positive", dimensions:["relation_base", "mood"], story_clock:1,
    chapter_id:"一", semantic_confirmed:true, reason_code:"kept_promise", reason:"守诺"}, patch);
}

t("startup 接线顺序和脚本数门禁同步", () => {
  const html = fs.readFileSync("www/index.html", "utf8");
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  assert.equal(scripts.length, 231);
  assert(scripts.indexOf("rp/relation_state.js") < scripts.indexOf("rp/relation_attribution.js"));
  assert(scripts.indexOf("rp/relation_attribution.js") < scripts.indexOf("rp/relation_updater.js"));
});

t("浏览器全局导出和 startup bundle 可编译", () => {
  const ctx = {};
  vm.createContext(ctx);
  for (const file of ["calibration.js", "relation_state.js", "relation_attribution.js", "relation_updater.js"]) {
    vm.runInContext(fs.readFileSync("www/rp/" + file, "utf8"), ctx, {filename:file});
  }
  assert.equal(typeof ctx.RP_RELATION_STATE.apply, "function");
  assert.equal(typeof ctx.RP_RELATION_ATTRIBUTION.append, "function");
  assert.equal(typeof ctx.RP_RELATION_UPDATER.settle, "function");
});

t("无来源事件和无目标事件不写入", () => {
  assert.throws(() => U.settle(R.migrate(null), {id:"bad", category:"positive"}), /source|target/);
});

t("正向事件进入双层状态并记录 K9 来源", () => {
  const next = U.settle(R.migrate({data:{甲:38}}), event("good"));
  assert(next.relations.甲.relation_base > 38);
  assert(next.relations.甲.mood > 0);
  assert.equal(next.events.at(-1).id, "k9:good");
  assert.equal(next.events.at(-1).source.kind, "relation_updater");
});

t("同一事件重复结算完全幂等", () => {
  const first = U.settle(R.migrate({data:{甲:38}}), event("once"));
  const twice = U.settle(first, event("once"));
  assert.deepStrictEqual(twice, first);
});

t("显式 elapsed 使 mood 朝零基线回归且不改 base", () => {
  const first = U.settle(state(50, 40), event("warm", {category:"negative", elapsed:0}));
  const before = first.relations.甲.relation_base;
  const next = U.settle(first, event("cool", {category:"positive", elapsed:20}));
  assert(next.relations.甲.mood < first.relations.甲.mood);
  assert.equal(next.relations.甲.relation_base, before + U.defaults.baseGain.positive);
});

t("普通负面受当前阶段保护，不跨过阶段下限", () => {
  const next = U.settle(state(85), event("small-hurt", {category:"negative", severity:1}));
  assert(next.relations.甲.relation_base >= 80);
});

t("高严重度 impact 允许跨阶段下降", () => {
  const next = U.settle(state(85), event("betray", {category:"betrayal", severity:3, impact:true}));
  assert(next.relations.甲.relation_base < 80);
  assert.equal(next.relations.甲.betrayed, true);
});

t("无来源随机波动为零", () => {
  const next = U.settle(state(50), event("neutral", {category:"neutral", severity:0}));
  assert.equal(next.relations.甲.relation_base, 50);
  assert.equal(next.relations.甲.mood, 0);
});

t("戒备和仇怨独立否决，高好感不能抵消", () => {
  const relation = {relation_base:100, mood:100, guard:80, resentment:0, betrayed:false, relation_mode:"normal"};
  const guard = U.behaviorGate(relation);
  assert.equal(guard.allowed, false);
  assert(guard.reasons.some(x => x.includes("戒备")));
  const grudge = U.behaviorGate(Object.assign({}, relation, {guard:0, resentment:80}));
  assert.equal(grudge.allowed, false);
  assert(grudge.reasons.some(x => x.includes("仇怨")));
});

t("黑化进入和退出使用滞回，普通正向事件不自动清除", () => {
  const dark = U.settle(state(60), event("dark", {category:"betrayal", severity:3, impact:true}));
  assert.equal(dark.relations.甲.relation_mode, "blackened");
  const ordinary = U.settle(dark, event("talk", {category:"positive", severity:0}));
  assert.equal(ordinary.relations.甲.relation_mode, "blackened");
  const repair = U.settle(ordinary, event("repair", {category:"positive", action:"repair", repair_status:"recorded", elapsed:0}));
  assert.equal(repair.relations.甲.relation_mode, "blackened");
  const sustained = U.settle(repair, event("repair-2", {category:"positive", action:"repair", repair_status:"recorded", repair_type:"boundary", elapsed:0}));
  assert.equal(sustained.relations.甲.relation_mode, "blackened");
  const thresholdReached = U.settle(sustained, event("repair-3", {category:"positive", action:"repair", repair_status:"recorded", repair_type:"boundary", elapsed:0}));
  assert.equal(thresholdReached.relations.甲.relation_mode, "guarded_recovery");
});

t("K10 双时钟：剧情钟可推进，现实缺席不推进剧情钟", () => {
  const advanced = U.advanceStoryClock(R.migrate({data:{甲:50}}), {
    id:"clock-1", story_clock:12, source:{event_id:"scene-1", kind:"scene"}
  });
  assert.equal(advanced.story_clock, 12);
  const absent = U.settleAbsence(advanced, {
    id:"absence-1", target_id:"甲", from_real:0, to_real:24 * 60 * 60 * 1000,
    source:{event_id:"resume-1", kind:"reunion"}
  });
  assert.equal(absent.story_clock, 12);
  assert.equal(absent.absence_ledger[0].real_absence_ms, 24 * 60 * 60 * 1000);
});

t("K10 缺席分档：短缺席零影响，一周轻微生分，一月至多掉一档", () => {
  const seed = R.migrate({data:{甲:85}});
  const short = U.settleAbsence(seed, {id:"short", target_id:"甲", from_real:0, to_real:6 * 60 * 60 * 1000,
    source:{event_id:"resume-short", kind:"reunion"}});
  assert.equal(short.relations.甲.relation_base, 85);
  assert.equal(short.relations.甲.mood, 0);
  const week = U.settleAbsence(seed, {id:"week", target_id:"甲", from_real:0, to_real:7 * 24 * 60 * 60 * 1000,
    source:{event_id:"resume-week", kind:"reunion"}});
  assert(week.relations.甲.mood < 0);
  assert(week.relations.甲.relation_base >= 80);
  const month = U.settleAbsence(seed, {id:"month", target_id:"甲", from_real:0, to_real:30 * 24 * 60 * 60 * 1000,
    source:{event_id:"resume-month", kind:"reunion"}});
  assert(month.relations.甲.relation_base >= 60);
  assert(month.relations.甲.relation_base < 80);
  assert.deepEqual(month.relations.甲.stage, seed.relations.甲.stage);
});

t("K10 重逢事件先于缺席扣分事件，重复结算幂等且回拨按零", () => {
  const input = {id:"same", target_id:"甲", from_real:100, to_real:0, source:{event_id:"resume", kind:"reunion"}};
  const first = U.settleAbsence(state(85), input);
  const again = U.settleAbsence(first, input);
  assert.deepStrictEqual(again, first);
  const k10 = first.events.filter(e => e.source && e.source.updater === "K10");
  assert.equal(k10.length, 2);
  assert.equal(k10[0].source.kind, "absence_reunion");
  assert.equal(k10[1].source.kind, "absence_settlement");
  assert.equal(first.absence_ledger[0].real_absence_ms, 0);
});

t("K10 读取难度参数只缩放幅度，不改变独立状态与已有账", () => {
  const input = {id:"gentle-month", target_id:"甲", from_real:0, to_real:30 * 24 * 60 * 60 * 1000,
    source:{event_id:"resume-gentle", kind:"reunion"}};
  const canon = U.settleAbsence(state(85), input);
  const gentle = U.settleAbsence(state(85), Object.assign({}, input, {difficulty:{parameters:{consequenceScale:0.6, recoveryScale:1.25, cooldownScale:0.75}}}));
  assert(gentle.relations.甲.relation_base > canon.relations.甲.relation_base);
  assert(gentle.relations.甲.guard < canon.relations.甲.guard);
  assert(gentle.relations.甲.relation_mode === canon.relations.甲.relation_mode);
  assert.equal(gentle.relations.甲.betrayed, canon.relations.甲.betrayed);
});

t("K10 读取 K12 函数参数，且缺席衰减封顶、里程碑与独立模式不变", () => {
  const previous = global.getRelationDifficulty;
  global.getRelationDifficulty = () => ({mode:"gentle", parameters:{consequenceScale:0.6, recoveryScale:1.25, cooldownScale:0.75}});
  try {
    const marked = R.apply(state(85), {id:"milestone", source:{event_id:"milestone", kind:"fixture"},
      changes:[{name:"甲", values:{stage:{id:"stage-4", milestone:true}, relation_mode:"hostile", betrayed:true}}]});
    const month = {target_id:"甲", from_real:0, to_real:30 * 24 * 60 * 60 * 1000, source:{event_id:"resume-cap", kind:"reunion"}};
    const first = U.settleAbsence(marked, Object.assign({}, month, {id:"cap-1"}));
    const second = U.settleAbsence(first, Object.assign({}, month, {id:"cap-2", from_real:month.to_real, to_real:month.to_real * 2}));
    const third = U.settleAbsence(second, Object.assign({}, month, {id:"cap-3", from_real:month.to_real * 2, to_real:month.to_real * 3}));
    assert.equal(first.relations.甲.stage.id, "stage-4");
    assert.equal(first.relations.甲.relation_mode, "hostile");
    assert.equal(first.relations.甲.betrayed, true);
    assert(second.relations.甲.relation_base < first.relations.甲.relation_base);
    assert.equal(third.relations.甲.relation_base, second.relations.甲.relation_base);
    assert.equal(third.relations.甲.stage.id, "stage-4");
  } finally {
    if (previous) global.getRelationDifficulty = previous; else delete global.getRelationDifficulty;
  }
});

t("K11 四类修复动作分别结算且结果两两可区分", () => {
  const seed = state(60, -20, 50, 50);
  const types = ["apology", "compensation", "explanation", "boundary"];
  const results = types.map((repair_type, i) => U.settle(seed, event("repair-" + i, {
    action:"repair", repair_status:"recorded", repair_type, story_clock:10,
    category:"positive", elapsed:0
  })).relations.甲);
  const signatures = results.map(r => [r.relation_base, r.mood, r.guard, r.resentment].join("/"));
  assert.equal(new Set(signatures).size, 4);
});

t("K11 单次道歉有幅度上限且不清除背叛或敌对", () => {
  const seed = R.apply(state(70, -30, 78, 78), {id:"hostile-seed", source:{event_id:"hostile-seed", kind:"fixture"},
    changes:[{name:"甲", values:{betrayed:true, relation_mode:"hostile"}}]});
  const next = U.settle(seed, event("apology-once", {action:"repair", repair_status:"recorded",
    repair_type:"apology", story_clock:10, category:"positive", elapsed:0}));
  assert.equal(next.relations.甲.betrayed, true);
  assert.equal(next.relations.甲.relation_mode, "hostile");
  assert(next.relations.甲.guard > 0 && next.relations.甲.resentment > 0);
  assert(next.relations.甲.mood < 100);
});

t("K11 滞回带内普通正向事件不降档", () => {
  const seed = R.apply(state(70, 0, 45, 45), {id:"guarded-seed", source:{event_id:"guarded-seed", kind:"fixture"},
    changes:[{name:"甲", values:{betrayed:true, relation_mode:"guarded_recovery"}}]});
  const next = U.settle(seed, event("ordinary-in-band", {category:"positive", severity:0, elapsed:0}));
  assert.equal(next.relations.甲.relation_mode, "guarded_recovery");
  assert.equal(next.relations.甲.guard, 45);
  assert.equal(next.relations.甲.resentment, 45);
});

t("K11 guarded_recovery 再踩线可回 hostile 或 blackened", () => {
  const seed = R.apply(state(70, 0, 30, 30), {id:"guarded-reoffense-seed", source:{event_id:"guarded-reoffense-seed", kind:"fixture"},
    changes:[{name:"甲", values:{betrayed:true, relation_mode:"guarded_recovery"}}]});
  const next = U.settle(seed, event("reoffense", {category:"betrayal", severity:3, impact:true, elapsed:0}));
  assert(["hostile", "blackened"].includes(next.relations.甲.relation_mode));
  assert.equal(next.relations.甲.betrayed, true);
});

t("K11 改命修复单独记分支账且不改原事件", () => {
  const seed = U.settle(state(70, 0, 60, 60), event("timeline-original", {category:"negative", severity:1, elapsed:0}));
  const original = JSON.parse(JSON.stringify(seed.events));
  const branched = U.settle(seed, event("branch-repair", {action:"repair", repair_status:"recorded",
    repair_type:"boundary", branch_id:"what-if-1", story_clock:10, category:"positive", elapsed:0}));
  assert.deepStrictEqual(branched.events.slice(0, original.length), original);
  assert.equal(branched.events.at(-1).source.branch_id, "what-if-1");
  assert.equal(branched.events.at(-1).source.timeline, "branch");
  assert.equal(branched.impact_event.at(-1).branch_id, "what-if-1");
});

t("K11 同类修复重复结算收益递减并保持幂等", () => {
  const seed = state(70, 0, 50, 50);
  const first = U.settle(seed, event("repeat-1", {action:"repair", repair_status:"recorded",
    repair_type:"compensation", story_clock:10, category:"positive", elapsed:0}));
  const second = U.settle(first, event("repeat-2", {action:"repair", repair_status:"recorded",
    repair_type:"compensation", story_clock:20, category:"positive", elapsed:0}));
  assert(first.relations.甲.guard - second.relations.甲.guard > 0);
  assert(first.relations.甲.guard - second.relations.甲.guard < 14);
  assert.deepStrictEqual(U.settle(second, event("repeat-2", {action:"repair", repair_status:"recorded",
    repair_type:"compensation", story_clock:20, category:"positive", elapsed:0})), second);
});

t("K11 默认道歉重复递减只统计同类修复", () => {
  const seed = state(70, 0, 50, 50);
  const ordinary = U.settle(seed, event("before-apology", {category:"positive", elapsed:0}));
  const first = U.settle(ordinary, event("default-apology-1", {action:"repair", repair_status:"recorded", elapsed:0}));
  const second = U.settle(first, event("default-apology-2", {action:"repair", repair_status:"recorded", elapsed:0}));
  assert.equal(first.relations.甲.guard, 38);
  assert.equal(second.relations.甲.guard, 30.2);
});

t("K11 幂等指纹区分修复类型和分支", () => {
  const seed = state(70, 0, 50, 50);
  const apology = event("fingerprint", {action:"repair", repair_status:"recorded", repair_type:"apology", elapsed:0});
  const first = U.settle(seed, apology);
  assert.throws(() => U.settle(first, Object.assign({}, apology, {repair_type:"boundary"})), /event id conflict/);
  assert.throws(() => U.settle(first, Object.assign({}, apology, {branch_id:"alt"})), /event id conflict/);
});

t("K11 难度参数缩放修复与再踩线幅度，不改变背叛记录", () => {
  const seed = R.apply(state(70, 0, 30, 30), {id:"difficulty-seed", source:{event_id:"difficulty-seed", kind:"fixture"},
    changes:[{name:"甲", values:{betrayed:true, relation_mode:"guarded_recovery"}}]});
  const canonRepair = U.settle(seed, event("canon-repair", {action:"repair", repair_status:"recorded",
    repair_type:"compensation", story_clock:10, category:"positive", elapsed:0}));
  const gentleRepair = U.settle(seed, event("gentle-repair", {action:"repair", repair_status:"recorded",
    repair_type:"compensation", story_clock:10, category:"positive", elapsed:0,
    difficulty:{parameters:{recoveryScale:1.25, cooldownScale:0.75, consequenceScale:0.6}}}));
  assert(gentleRepair.relations.甲.guard < canonRepair.relations.甲.guard);
  assert(gentleRepair.relations.甲.mood > canonRepair.relations.甲.mood);
  assert.equal(gentleRepair.relations.甲.betrayed, true);
  const canonBad = U.settle(seed, event("canon-bad", {category:"betrayal", severity:2, impact:true, elapsed:0}));
  const gentleBad = U.settle(seed, event("gentle-bad", {category:"betrayal", severity:2, impact:true, elapsed:0,
    difficulty:{parameters:{recoveryScale:1.25, cooldownScale:0.75, consequenceScale:0.6}}}));
  assert(gentleBad.relations.甲.resentment < canonBad.relations.甲.resentment);
  assert.equal(gentleBad.relations.甲.betrayed, true);
});

console.log(`relation_updater: ${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
