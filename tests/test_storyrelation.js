/* P1-11 · Story 关系阶段规则纯模块回归
 * 直接运行：node tests/test_storyrelation.js
 * 覆盖：模块形态与纯模块边界、STAGES/索引、normalize/validate（含去重上限、
 * 危险键、不改入参）、get/records、canTransition（前进一阶、跳级、后退、
 * 同阶段、证据要求）、transition/applyToState 不变式、stageAtLeast/summary。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storyrelation.js");
const src = fs.readFileSync(MODULE_PATH, "utf8");
const R = require(MODULE_PATH);

let pass = 0, fail = 0;
function t(name, fn){
  try {
    fn();
    pass++;
  } catch(e){
    fail++;
    console.log("FAIL: " + name + " :: " + (e && e.stack || e));
  }
}
const json = v => JSON.stringify(v);
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const STAGES = ["陌生人", "普通同学", "朋友", "暧昧", "确认心意", "交往"];

/* ---------- 模块形态 / 边界 ---------- */
t("导出 API、版本与固定六阶段", function(){
  assert.strictEqual(typeof R.VERSION, "number");
  assert.strictEqual(R.MAX_EVIDENCE, 20);
  assert.deepStrictEqual(R.STAGES, STAGES);
  assert.ok(Array.isArray(R.STAGES));
  ["stageIndex", "stageName", "normalizeRecord", "validateRecord",
   "get", "records", "canTransition", "transition", "applyToState",
   "stageAtLeast", "summary"]
    .forEach(function(k){ assert.strictEqual(typeof R[k], "function", "缺少 API: " + k); });
  assert.strictEqual(globalThis.RP_STORYRELATION, R);
});

t("源码零 DOM/网络/定时器/外部依赖/动态执行，且不写死具体作品人物", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/Date\.now/.test(src));
  assert.ok(!/(测试人物|fixture|npc-1|story-1|老季|珺珺)/.test(src));
});

t("VM 经典脚本加载挂到 globalThis.RP_STORYRELATION，无兄弟依赖也能用", function(){
  const ctx = { console: console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYRELATION);
  assert.strictEqual(typeof ctx.RP_STORYRELATION.applyToState, "function");
  assert.strictEqual(ctx.RP_STORYRELATION.stageName(3), "暧昧");
  const st = { relationships: { npc: { stage: 0, evidence: [] } }, flags: { ok: true } };
  const r = ctx.RP_STORYRELATION.applyToState(st, "npc", "普通同学", ["同班"]);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state.relationships.npc.stage, "普通同学");
  assert.strictEqual(r.state.flags.ok, true);
  assert.strictEqual(st.relationships.npc.stage, 0);
});

t("STAGES 顺序、stageIndex 与 stageName", function(){
  STAGES.forEach(function(name, i){
    assert.strictEqual(R.stageIndex(name), i);
    assert.strictEqual(R.stageIndex(i), i);
    assert.strictEqual(R.stageName(i), name);
  });
  assert.strictEqual(R.stageIndex(" 朋友 "), 2);
  [-1, 1.5, 6, 99, "未知", "", "2", null, undefined, {}, [], NaN, true].forEach(function(v){
    assert.strictEqual(R.stageIndex(v), -1, "非法阶段应返回 -1: " + json(v));
  });
  [-1, 6, "未知", null, undefined, 1.5].forEach(function(v){
    assert.strictEqual(R.stageName(v), "");
  });
});

/* ---------- normalizeRecord / validateRecord ---------- */
t("normalizeRecord 规范化阶段、证据与 updated_at，且不修改入参", function(){
  const raw = {
    stage: "朋友",
    evidence: [" 证据一 ", "证据二", "证据一", "", "   ", "证据三"],
    updated_at: 123,
    extra: "应丢弃"
  };
  Object.defineProperty(raw, "__proto__", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  Object.defineProperty(raw, "constructor", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  const evBefore = raw.evidence.slice();
  const rawBefore = raw.stage + "|" + raw.updated_at + "|" + raw.extra;

  const out = R.normalizeRecord(raw);
  assert.deepStrictEqual(out, {
    stage: "朋友",
    evidence: ["证据一", "证据二", "证据三"],
    updated_at: 123
  });
  assert.strictEqual(raw.stage, "朋友");
  assert.strictEqual(raw.updated_at, 123);
  assert.strictEqual(raw.extra, "应丢弃");
  assert.strictEqual(raw.stage + "|" + raw.updated_at + "|" + raw.extra, rawBefore);
  assert.deepStrictEqual(raw.evidence, evBefore);
  assert.ok(raw.evidence !== out.evidence);
  assert.ok(!hasOwn(out, "__proto__"));
  assert.ok(!hasOwn(out, "constructor"));
  assert.ok(!hasOwn(out, "prototype"));
  assert.strictEqual(({}).polluted, undefined);

  out.evidence.push("后续修改");
  assert.deepStrictEqual(raw.evidence, evBefore, "修改输出污染了入参");

  assert.strictEqual(R.normalizeRecord({ stage: 0, evidence: [] }).stage, "陌生人");
  assert.strictEqual(R.normalizeRecord({ stage: 5, evidence: [] }).stage, "交往");
  assert.strictEqual(R.normalizeRecord({ stage: "朋友", evidence: [], updatedAt: 456 }).updated_at, 456);
  assert.deepStrictEqual(R.normalizeRecord({ stage: "朋友", evidence: "单条" }).evidence, ["单条"]);
  assert.ok(!hasOwn(R.normalizeRecord({ stage: "朋友", evidence: [], updated_at: -1 }), "updated_at"));
  assert.ok(!hasOwn(R.normalizeRecord({ stage: "朋友", evidence: [], updated_at: "now" }), "updated_at"));
});

t("normalizeRecord 未知阶段归一为空、非对象不抛", function(){
  assert.strictEqual(R.normalizeRecord({ stage: "不存在", evidence: ["e"] }).stage, "");
  assert.strictEqual(R.validateRecord(R.normalizeRecord({ stage: "不存在", evidence: ["e"] })).ok, false);
  [null, undefined, [], "x", 1, true].forEach(function(v){
    let out;
    assert.doesNotThrow(function(){ out = R.normalizeRecord(v); });
    assert.strictEqual(out.stage, "");
    assert.deepStrictEqual(out.evidence, []);
  });
});

t("normalizeRecord evidence 去重、过滤空/非字符串、上限 20 且不改入参", function(){
  const many = [];
  for(let i = 0; i < 25; i++) many.push("e" + i);
  const raw = { stage: "朋友", evidence: many };
  const before = many.slice();
  const out = R.normalizeRecord(raw);
  assert.strictEqual(out.evidence.length, 20);
  assert.strictEqual(out.evidence[0], "e0");
  assert.strictEqual(out.evidence[19], "e19");
  assert.deepStrictEqual(raw.evidence, before);
  assert.strictEqual(raw.evidence.length, 25);
  assert.ok(out.evidence !== raw.evidence);

  const mixed = R.normalizeRecord({
    stage: "暧昧",
    evidence: [1, null, {}, "", "  ", " a ", "a", "b", "a"]
  });
  assert.deepStrictEqual(mixed.evidence, ["a", "b"]);
});

t("validateRecord 合法/非法与错误结构，且不抛不修改入参", function(){
  const good = { stage: "朋友", evidence: ["e1"], updated_at: 10 };
  const before = json(good);
  const okRes = R.validateRecord(good);
  assert.strictEqual(okRes.ok, true);
  assert.deepStrictEqual(okRes.errors, []);
  assert.strictEqual(json(good), before);
  assert.strictEqual(R.validateRecord({ stage: 3, evidence: [] }).ok, true);
  assert.strictEqual(R.validateRecord({ stage: "朋友", evidence: ["e"], updatedAt: 0 }).ok, true);
  assert.strictEqual(R.validateRecord(R.normalizeRecord({ stage: "朋友", evidence: ["e", "e"] })).ok, true);

  const badCases = [
    null,
    undefined,
    [],
    "x",
    {},
    { stage: "不存在", evidence: [] },
    { stage: 6, evidence: [] },
    { stage: "朋友" },
    { stage: "朋友", evidence: "e" },
    { stage: "朋友", evidence: [1] },
    { stage: "朋友", evidence: [""] },
    { stage: "朋友", evidence: ["e", "e"] },
    { stage: "朋友", evidence: Array.from({ length: 21 }, (_, i) => "e" + i) },
    { stage: "朋友", evidence: [], updated_at: -1 },
    { stage: "朋友", evidence: [], updated_at: "now" }
  ];
  badCases.forEach(function(raw, i){
    let res;
    assert.doesNotThrow(function(){ res = R.validateRecord(raw); }, "非法用例 " + i + " 抛出");
    assert.strictEqual(res.ok, false, "应非法: " + i);
    assert.ok(Array.isArray(res.errors) && res.errors.length > 0, "缺少 errors: " + i);
    res.errors.forEach(function(e){
      assert.strictEqual(typeof e.code, "string");
      assert.strictEqual(typeof e.path, "string");
      assert.strictEqual(typeof e.message, "string");
    });
  });

  const dangerous = { stage: "朋友", evidence: [] };
  Object.defineProperty(dangerous, "__proto__", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  assert.strictEqual(R.validateRecord(dangerous).ok, false);
  assert.strictEqual(({}).polluted, undefined);

  const throwing = {};
  Object.defineProperty(throwing, "stage", {
    get(){ throw new Error("boom"); }, enumerable: true, configurable: true
  });
  let res2;
  assert.doesNotThrow(function(){ res2 = R.validateRecord(throwing); });
  assert.strictEqual(res2.ok, false);
});

/* ---------- get / records ---------- */
function baseState(){
  return {
    story_id: "story-x",
    state_version: 3,
    flags: { met: true },
    inventory: ["item-1"],
    nested: { deep: { arr: [1, 2] } },
    relationships: {
      "npc-1": { stage: "朋友", evidence: ["旧一", "旧一", "旧二"], updated_at: 10 },
      "npc-2": { stage: 2, evidence: ["旧三"], updatedAt: 20 },
      "npc-bad": { stage: "不存在", evidence: ["坏"] },
      "npc-bad2": []
    },
    updated_at: 42
  };
}

t("get 读取规范化记录、兼容索引与 updatedAt、缺失/非法返回 null", function(){
  const st = baseState();
  const before = json(st);
  const r1 = R.get(st, "npc-1");
  assert.deepStrictEqual(r1, { stage: "朋友", evidence: ["旧一", "旧二"], updated_at: 10 });
  const r2 = R.get(st, "npc-2");
  assert.deepStrictEqual(r2, { stage: "朋友", evidence: ["旧三"], updated_at: 20 });
  assert.strictEqual(R.get(st, "npc-bad"), null);
  assert.strictEqual(R.get(st, "npc-bad2"), null);
  assert.strictEqual(R.get(st, "missing"), null);
  assert.strictEqual(R.get(null, "npc-1"), null);
  assert.strictEqual(R.get([], "npc-1"), null);
  assert.strictEqual(R.get(st, ""), null);
  assert.strictEqual(R.get(st, 123), null);
  assert.strictEqual(json(st), before, "get 修改了 state");
  r1.evidence.push("篡改");
  assert.deepStrictEqual(st.relationships["npc-1"].evidence, ["旧一", "旧一", "旧二"]);

  assert.strictEqual(R.get({ relationships: [] }, "npc-1"), null);
  assert.strictEqual(R.get({}, "npc-1"), null);
});

t("records 返回独立的规范化记录映射并跳过坏记录", function(){
  const st = baseState();
  const before = json(st);
  const recs = R.records(st);
  assert.deepStrictEqual(Object.keys(recs).sort(), ["npc-1", "npc-2"]);
  assert.deepStrictEqual(recs["npc-1"], { stage: "朋友", evidence: ["旧一", "旧二"], updated_at: 10 });
  assert.deepStrictEqual(recs["npc-2"], { stage: "朋友", evidence: ["旧三"], updated_at: 20 });
  assert.strictEqual(json(st), before, "records 修改了 state");
  recs["npc-1"].stage = "交往";
  assert.strictEqual(R.get(st, "npc-1").stage, "朋友");

  assert.deepStrictEqual(R.records(null), {});
  assert.deepStrictEqual(R.records([]), {});
  assert.deepStrictEqual(R.records({}), {});
});

/* ---------- canTransition ---------- */
t("canTransition 前进一阶成功，字符串/数组证据均可用且不修改入参", function(){
  const ev = [" 相识 ", "相识", ""];
  const opts = { allowSkip: false };
  const evBefore = ev.slice();
  const optsBefore = json(opts);
  const r = R.canTransition("陌生人", "普通同学", ev, opts);
  assert.deepStrictEqual(r, {
    ok: true,
    from: "陌生人",
    to: "普通同学",
    changed: true,
    evidence: ["相识"]
  });
  assert.deepStrictEqual(ev, evBefore);
  assert.strictEqual(json(opts), optsBefore);

  const r2 = R.canTransition(0, 1, "同班");
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.from, "陌生人");
  assert.strictEqual(r2.to, "普通同学");
  assert.deepStrictEqual(r2.evidence, ["同班"]);
});

t("canTransition 前进/后退均要求非空 evidence", function(){
  const cases = [undefined, null, "", "   ", [], ["", "  "], [1, null, {}], 123];
  cases.forEach(function(ev){
    const r = R.canTransition("陌生人", "普通同学", ev);
    assert.strictEqual(r.ok, false, "应要求 evidence: " + json(ev));
    assert.strictEqual(r.code, "evidence_required");
  });
  assert.strictEqual(R.canTransition("朋友", "陌生人", [], { allowRollback: true }).code, "evidence_required");
  assert.strictEqual(R.canTransition("朋友", "陌生人", "  ", { allowRollback: true }).code, "evidence_required");
});

t("canTransition 同阶段约定为 no_change", function(){
  const r = R.canTransition("朋友", "朋友", ["证据"]);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "no_change");
  assert.strictEqual(r.changed, false);
  assert.strictEqual(R.canTransition(2, "朋友", []).code, "no_change");
  assert.strictEqual(R.canTransition("朋友", "朋友", []).code, "no_change");
});

t("canTransition 跳级默认拒绝，allowSkip 显式允许", function(){
  const ev = ["越级证据"];
  const r = R.canTransition("陌生人", "朋友", ev);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "skip_not_allowed");
  const r2 = R.canTransition("陌生人", "朋友", ev, { allowSkip: false });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "skip_not_allowed");
  const r3 = R.canTransition("陌生人", "朋友", ev, { allowSkip: "true" });
  assert.strictEqual(r3.ok, false);
  const r4 = R.canTransition("陌生人", "朋友", ev, { allowSkip: true });
  assert.strictEqual(r4.ok, true);
  assert.strictEqual(r4.from, "陌生人");
  assert.strictEqual(r4.to, "朋友");
  assert.strictEqual(r4.changed, true);
  assert.deepStrictEqual(r4.evidence, ["越级证据"]);
  assert.strictEqual(R.canTransition("朋友", "交往", ev, { allowSkip: true }).ok, true);
});

t("canTransition 后退默认拒绝，allowRollback 显式允许且需 evidence", function(){
  const ev = ["拒绝/撤回"];
  const r = R.canTransition("朋友", "普通同学", ev);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "rollback_not_allowed");
  assert.strictEqual(R.canTransition("朋友", "陌生人", ev, { allowRollback: false }).code, "rollback_not_allowed");
  assert.strictEqual(R.canTransition("朋友", "陌生人", ev, { allowRollback: "true" }).code, "rollback_not_allowed");
  const r2 = R.canTransition("朋友", "陌生人", ev, { allowRollback: true });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.from, "朋友");
  assert.strictEqual(r2.to, "陌生人");
  assert.strictEqual(r2.changed, true);
  assert.deepStrictEqual(r2.evidence, ["拒绝/撤回"]);
  assert.strictEqual(R.canTransition("交往", "陌生人", ev, { allowRollback: true }).ok, true);
  assert.strictEqual(R.canTransition("朋友", "陌生人", [], { allowRollback: true }).code, "evidence_required");
});

t("canTransition 未知/非法阶段返回 unknown_stage", function(){
  const cases = [
    ["未知", "朋友", ["e"]],
    ["朋友", "未知", ["e"]],
    [null, "朋友", ["e"]],
    ["朋友", 6, ["e"]],
    [-1, "朋友", ["e"]],
    [undefined, undefined, ["e"]]
  ];
  cases.forEach(function(c){
    const r = R.canTransition(c[0], c[1], c[2]);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "unknown_stage");
  });
});

/* ---------- transition ---------- */
t("transition 成功生成新记录并合并证据，不修改原 record 与 opts", function(){
  const rec = { stage: "陌生人", evidence: ["旧证据"], updated_at: 5 };
  const recBefore = json(rec);
  const ev = ["新证据", "旧证据", " "];
  const evBefore = ev.slice();
  const r = R.transition(rec, "普通同学", ev);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.from, "陌生人");
  assert.strictEqual(r.to, "普通同学");
  assert.deepStrictEqual(r.evidence, ["新证据", "旧证据"]);
  assert.deepStrictEqual(r.record, {
    stage: "普通同学",
    evidence: ["旧证据", "新证据"],
    updated_at: 5
  });
  assert.strictEqual(json(rec), recBefore, "transition 修改了原 record");
  assert.deepStrictEqual(ev, evBefore, "transition 修改了 evidence");
  assert.ok(r.record !== rec);
  assert.ok(r.record.evidence !== rec.evidence);
  r.record.evidence.push("篡改");
  assert.deepStrictEqual(rec.evidence, ["旧证据"]);

  const opts = { updated_at: 99 };
  const optsBefore = json(opts);
  const r2 = R.transition(rec, 1, "新证据", opts);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.record.updated_at, 99);
  assert.strictEqual(json(opts), optsBefore);
});

t("transition 失败返回 code 且不修改原 record", function(){
  const rec = { stage: "陌生人", evidence: ["旧证据"] };
  const before = json(rec);
  const skip = R.transition(rec, "朋友", ["e"]);
  assert.strictEqual(skip.ok, false);
  assert.strictEqual(skip.code, "skip_not_allowed");
  assert.strictEqual(json(rec), before);

  const noEv = R.transition(rec, "普通同学", []);
  assert.strictEqual(noEv.ok, false);
  assert.strictEqual(noEv.code, "evidence_required");
  assert.strictEqual(json(rec), before);

  const same = R.transition({ stage: "朋友", evidence: [] }, "朋友", ["e"]);
  assert.strictEqual(same.ok, false);
  assert.strictEqual(same.code, "no_change");

  const unknown = R.transition({ stage: "未知", evidence: [] }, "朋友", ["e"]);
  assert.strictEqual(unknown.ok, false);
  assert.strictEqual(unknown.code, "unknown_stage");

  let nul;
  assert.doesNotThrow(function(){ nul = R.transition(null, "朋友", ["e"]); });
  assert.strictEqual(nul.ok, false);
  assert.strictEqual(nul.code, "unknown_stage");

  const rollback = R.transition({ stage: "朋友", evidence: ["旧"] }, "普通同学", ["拒绝"], { allowRollback: true });
  assert.strictEqual(rollback.ok, true);
  assert.strictEqual(rollback.record.stage, "普通同学");
  assert.deepStrictEqual(rollback.record.evidence, ["旧", "拒绝"]);
});

/* ---------- applyToState ---------- */
t("applyToState 成功返回新 state，保留其他字段且不修改原 state", function(){
  const st = baseState();
  const before = json(st);
  const r = R.applyToState(st, "npc-1", "确认心意", ["一起回家"]);
  // 朋友(2) -> 确认心意(4) 是跳级，应拒绝
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "skip_not_allowed");
  assert.strictEqual(json(st), before, "失败修改了原 state");

  const r2 = R.applyToState(st, "npc-1", "暧昧", ["一起回家"]);
  assert.strictEqual(r2.ok, true, json(r2));
  assert.ok(r2.state !== st, "成功应返回新 state");
  assert.ok(r2.state.relationships !== st.relationships);
  assert.strictEqual(json(st), before, "applyToState 修改了原 state");
  assert.deepStrictEqual(r2.state.relationships["npc-1"], {
    stage: "暧昧",
    evidence: ["旧一", "旧二", "一起回家"],
    updated_at: 10
  });
  assert.deepStrictEqual(r2.state.relationships["npc-2"], st.relationships["npc-2"]);
  assert.strictEqual(r2.state.story_id, "story-x");
  assert.strictEqual(r2.state.state_version, 3);
  assert.deepStrictEqual(r2.state.flags, { met: true });
  assert.deepStrictEqual(r2.state.inventory, ["item-1"]);
  assert.deepStrictEqual(r2.state.nested, { deep: { arr: [1, 2] } });
  assert.strictEqual(r2.state.updated_at, 42);

  r2.state.nested.deep.arr.push(3);
  r2.state.flags.met = false;
  r2.state.relationships["npc-2"].stage = "交往";
  assert.deepStrictEqual(st.nested, { deep: { arr: [1, 2] } });
  assert.strictEqual(st.flags.met, true);
  assert.strictEqual(st.relationships["npc-2"].stage, 2);
});

t("applyToState 未知 characterId 从陌生人起步并遵守一阶规则", function(){
  const st = baseState();
  const before = json(st);
  const skip = R.applyToState(st, "npc-new", "朋友", ["越级"]);
  assert.strictEqual(skip.ok, false);
  assert.strictEqual(skip.code, "skip_not_allowed");
  assert.strictEqual(json(st), before);
  assert.strictEqual(hasOwn(st.relationships, "npc-new"), false);

  const r = R.applyToState(st, "npc-new", "普通同学", ["初次见面"]);
  assert.strictEqual(r.ok, true, json(r));
  assert.deepStrictEqual(r.state.relationships["npc-new"], {
    stage: "普通同学",
    evidence: ["初次见面"]
  });
  assert.strictEqual(json(st), before);
  assert.strictEqual(hasOwn(st.relationships, "npc-new"), false);

  const skipAllowed = R.applyToState(st, "npc-new2", "交往", ["提前表白"], { allowSkip: true });
  assert.strictEqual(skipAllowed.ok, true);
  assert.strictEqual(skipAllowed.state.relationships["npc-new2"].stage, "交往");

  const same = R.applyToState(st, "npc-new3", "陌生人", ["无变化"]);
  assert.strictEqual(same.ok, false);
  assert.strictEqual(same.code, "no_change");
  assert.strictEqual(json(st), before);
});

t("applyToState 支持缺失 relationships、保留其他字段、坏 state 不抛", function(){
  const st = { story_id: "s", flags: { a: 1 } };
  const r = R.applyToState(st, "npc", "普通同学", ["初识"]);
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.state.relationships, {
    npc: { stage: "普通同学", evidence: ["初识"] }
  });
  assert.strictEqual(r.state.story_id, "s");
  assert.deepStrictEqual(r.state.flags, { a: 1 });
  assert.strictEqual(hasOwn(st, "relationships"), false);

  const badRel = { relationships: [] };
  const r2 = R.applyToState(badRel, "npc", "普通同学", ["初识"]);
  assert.strictEqual(r2.ok, true);
  assert.deepStrictEqual(badRel.relationships, []);
  assert.strictEqual(r2.state.relationships.npc.stage, "普通同学");

  let r3;
  assert.doesNotThrow(function(){ r3 = R.applyToState(null, "npc", "普通同学", ["e"]); });
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, "invalid_state");
  assert.strictEqual(r3.state, null);

  let r4;
  assert.doesNotThrow(function(){ r4 = R.applyToState([], "npc", "普通同学", ["e"]); });
  assert.strictEqual(r4.ok, false);
  assert.strictEqual(r4.code, "invalid_state");
});

t("applyToState 失败不改 state：证据缺失/未知阶段/坏记录/非法角色/危险键", function(){
  const st = baseState();
  const before = json(st);

  const noEv = R.applyToState(st, "npc-1", "暧昧", []);
  assert.strictEqual(noEv.ok, false);
  assert.strictEqual(noEv.code, "evidence_required");
  assert.strictEqual(json(st), before);

  const unknown = R.applyToState(st, "npc-1", "未知", ["e"]);
  assert.strictEqual(unknown.ok, false);
  assert.strictEqual(unknown.code, "unknown_stage");
  assert.strictEqual(json(st), before);

  const rollback = R.applyToState(st, "npc-1", "陌生人", ["拒绝"]);
  assert.strictEqual(rollback.ok, false);
  assert.strictEqual(rollback.code, "rollback_not_allowed");
  assert.strictEqual(json(st), before);

  const badRec = R.applyToState(st, "npc-bad", "普通同学", ["e"], { allowSkip: true });
  assert.strictEqual(badRec.ok, false);
  assert.strictEqual(badRec.code, "invalid_record");
  assert.strictEqual(json(st), before);

  const badChar = R.applyToState(st, "", "普通同学", ["e"]);
  assert.strictEqual(badChar.ok, false);
  assert.strictEqual(badChar.code, "invalid_character_id");
  const protoChar = R.applyToState(st, "__proto__", "普通同学", ["e"]);
  assert.strictEqual(protoChar.ok, false);
  assert.strictEqual(protoChar.code, "invalid_character_id");
  assert.strictEqual(({}).stage, undefined);
  assert.strictEqual(json(st), before);
});

t("applyToState 支持 allowRollback/updated_at 与危险键清理", function(){
  const st = baseState();
  Object.defineProperty(st, "__proto__", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  const opts = { allowRollback: true, updated_at: 777 };
  const optsBefore = json(opts);
  const r = R.applyToState(st, "npc-1", "陌生人", ["关系撤回"], opts);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.state.relationships["npc-1"].stage, "陌生人");
  assert.deepStrictEqual(r.state.relationships["npc-1"].evidence, ["旧一", "旧二", "关系撤回"]);
  assert.strictEqual(r.state.relationships["npc-1"].updated_at, 777);
  assert.ok(!hasOwn(r.state, "__proto__"));
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(json(opts), optsBefore);
  assert.strictEqual(st.relationships["npc-1"].stage, "朋友");
});

/* ---------- stageAtLeast / summary ---------- */
t("stageAtLeast 按阶段顺序比较，缺失/非法返回 false", function(){
  const st = baseState();
  assert.strictEqual(R.stageAtLeast(st, "npc-1", "陌生人"), true);
  assert.strictEqual(R.stageAtLeast(st, "npc-1", "普通同学"), true);
  assert.strictEqual(R.stageAtLeast(st, "npc-1", "朋友"), true);
  assert.strictEqual(R.stageAtLeast(st, "npc-1", 2), true);
  assert.strictEqual(R.stageAtLeast(st, "npc-1", "暧昧"), false);
  assert.strictEqual(R.stageAtLeast(st, "npc-1", 3), false);
  assert.strictEqual(R.stageAtLeast(st, "npc-1", "未知"), false);
  assert.strictEqual(R.stageAtLeast(st, "missing", "陌生人"), false);
  assert.strictEqual(R.stageAtLeast(st, "npc-bad", "陌生人"), false);
  assert.strictEqual(R.stageAtLeast(null, "npc-1", "陌生人"), false);
});

t("summary 只读摘要包含当前阶段/顺序/证据数且不改 state", function(){
  const st = baseState();
  const before = json(st);
  const s = R.summary(st);
  assert.deepStrictEqual(s, {
    total: 2,
    records: {
      "npc-1": { character_id: "npc-1", stage: "朋友", order: 2, evidence_count: 2 },
      "npc-2": { character_id: "npc-2", stage: "朋友", order: 2, evidence_count: 1 }
    }
  });
  assert.strictEqual(json(st), before);
  s.records["npc-1"].stage = "交往";
  assert.strictEqual(R.get(st, "npc-1").stage, "朋友");

  const next = R.applyToState(st, "npc-2", "暧昧", ["新证据"], { allowSkip: true });
  assert.strictEqual(next.ok, true);
  const s2 = R.summary(next.state);
  assert.strictEqual(s2.records["npc-2"].stage, "暧昧");
  assert.strictEqual(s2.records["npc-2"].order, 3);
  assert.strictEqual(s2.records["npc-2"].evidence_count, 2);
  assert.strictEqual(R.summary(st).records["npc-2"].stage, "朋友");

  assert.deepStrictEqual(R.summary(null), { total: 0, records: {} });
  assert.deepStrictEqual(R.summary({}), { total: 0, records: {} });
});

console.log("storyrelation: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
