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
  assert.equal(scripts.length, 226);
  assert(scripts.indexOf("rp/relation_state.js") < scripts.indexOf("rp/relation_attribution.js"));
  assert(scripts.indexOf("rp/relation_attribution.js") < scripts.indexOf("rp/relation_updater.js"));
});

t("浏览器全局导出和 startup bundle 可编译", () => {
  const ctx = {};
  vm.createContext(ctx);
  for (const file of ["relation_state.js", "relation_attribution.js", "relation_updater.js"]) {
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
  assert.notEqual(repair.relations.甲.relation_mode, "blackened");
});

console.log(`relation_updater: ${pass} pass, ${fail} fail`);
process.exitCode = fail ? 1 : 0;
