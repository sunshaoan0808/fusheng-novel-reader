/* P1-2 · WorldState / 幂等提交 / 乐观锁纯模块回归
 * 直接运行：node tests/test_storystate.js
 * 覆盖：模块形态与纯模块边界、create/normalize/validate 往返、snake/camel 兼容、
 * 不修改入参、成功提交合并、幂等重复、乐观锁冲突、delta 白名单/危险键/类型拒绝、
 * 稳定去重、applied_turn_ids/turn_log 上限、snapshot/restore 独立副本、
 * localStorage 会话隔离与 Node 无 localStorage 导入。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storystate.js");
const src = fs.readFileSync(MODULE_PATH, "utf8");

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
const clone = v => JSON.parse(JSON.stringify(v));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);

/* Node 默认无 localStorage：先验证可导入与空存储行为 */
const hadLS = hasOwn(global, "localStorage");
const prevLS = global.localStorage;
delete global.localStorage;
const S = require(MODULE_PATH);

const store = Object.create(null);
const stub = {
  getItem(k){ return hasOwn(store, k) ? store[k] : null; },
  setItem(k, v){ store[k] = String(v); },
  removeItem(k){ delete store[k]; }
};
process.on("exit", function(){
  try {
    if(hadLS) global.localStorage = prevLS;
    else delete global.localStorage;
  } catch(e){}
});

function baseState(overrides){
  return Object.assign(S.create({
    storyId: "story-1",
    storyVersion: 2,
    sessionId: "sess-1",
    chapterId: "ch-1",
    sceneId: "sc-1",
    checkpointId: "ch-1-start"
  }), overrides || {});
}

/* ---------- 模块形态 / 边界 / 无 localStorage ---------- */
t("导出 API 与 VERSION", function(){
  assert.strictEqual(typeof S.VERSION, "number");
  ["create", "normalizeState", "validateState", "commitProposal",
   "snapshot", "restore", "load", "save", "keyOf", "storageKey"]
    .forEach(function(k){ assert.strictEqual(typeof S[k], "function", "缺少 API: " + k); });
});

t("源码零 DOM/网络/定时器/外部依赖/动态执行，且不写死具体作品", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(测试故事|fixture-source|role-a|ch-1|老季|珺珺|爱与家庭)/.test(src));
});

t("VM 经典脚本加载挂到 globalThis.RP_STORYSTATE", function(){
  const ctx = { console: console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYSTATE);
  assert.strictEqual(typeof ctx.RP_STORYSTATE.commitProposal, "function");
  assert.strictEqual(typeof ctx.RP_STORYSTATE.normalizeState, "function");
});

t("Node 无 localStorage 可导入，load/save 安全返回 null 不抛", function(){
  const st = baseState();
  assert.strictEqual(typeof S.load, "function");
  assert.strictEqual(S.load("sess-1"), null);
  assert.strictEqual(S.save(st), null);
});

/* ---------- create / normalize / validate ---------- */
t("create 生成初始 state 且字段齐全、state_version=0", function(){
  const opts = {
    storyId: "story-1", storyVersion: 2, sessionId: "sess-1",
    chapterId: "ch-1", sceneId: "sc-1", checkpointId: "ch-1-start"
  };
  const before = json(opts);
  const st = S.create(opts);
  assert.deepStrictEqual(st, {
    v: 1,
    story_id: "story-1",
    story_version: 2,
    session_id: "sess-1",
    state_version: 0,
    chapter_id: "ch-1",
    scene_id: "sc-1",
    time: "",
    location: "",
    inventory: [],
    character_states: {},
    completed_events: [],
    established_facts: [],
    anchors_completed: [],
    player_contributions: [],
    relationships: {},
    flags: {},
    applied_turn_ids: [],
    turn_log: [],
    checkpoint_id: "ch-1-start",
    updated_at: 0
  });
  assert.strictEqual(json(opts), before);
  assert.strictEqual(S.validateState(st).ok, true);
  assert.strictEqual(S.validateState(st).errors.length, 0);
});

t("create 兼容 snake/camel 键，默认值稳定", function(){
  const a = S.create({ story_id: "s", story_version: 3, session_id: "x", chapter_id: "c", scene_id: "sc", checkpoint_id: "cp" });
  assert.strictEqual(a.story_id, "s");
  assert.strictEqual(a.story_version, 3);
  assert.strictEqual(a.session_id, "x");
  assert.strictEqual(a.chapter_id, "c");
  assert.strictEqual(a.scene_id, "sc");
  assert.strictEqual(a.checkpoint_id, "cp");
  assert.strictEqual(a.state_version, 0);
  const b = S.create();
  assert.strictEqual(b.v, 1);
  assert.strictEqual(b.state_version, 0);
  assert.strictEqual(b.story_version, 1);
  assert.strictEqual(S.validateState(b).ok, true);
});

t("normalizeState 往返、snake/camel 兼容、去危险键且不修改入参", function(){
  const raw = JSON.parse(json({
    storyId: "story-1",
    storyVersion: 2,
    sessionId: "sess-1",
    stateVersion: 4,
    chapterId: "ch-1",
    sceneId: "sc-1",
    time: "夜晚",
    location: "城南",
    inventory: ["item-1"],
    characterStates: { "npc-1": { mood: "calm" } },
    completedEvents: ["E1", "E2", "E1"],
    establishedFacts: [{ id: "F1", text: "事实一" }],
    anchorsCompleted: ["A1"],
    playerContributions: ["role-a"],
    relationships: { "npc-1": { trust: 1 } },
    flags: { met: true },
    appliedTurnIds: ["t1", "t1", "t2"],
    turnLog: [{
      turnId: "t1", version: 1, text: "x",
      eventEvidence: [{ event_id: "E1" }], deltaKeys: ["flags"]
    }],
    checkpointId: "cp-1",
    updatedAt: 123,
    nested: { ok: 1 }
  }));
  Object.defineProperty(raw, "__proto__", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  Object.defineProperty(raw.nested, "__proto__", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  const before = json(raw);

  const out = S.normalizeState(raw);
  assert.strictEqual(json(raw), before, "normalizeState 修改了入参");
  assert.strictEqual(out.v, 1);
  assert.strictEqual(out.story_id, "story-1");
  assert.strictEqual(out.story_version, 2);
  assert.strictEqual(out.session_id, "sess-1");
  assert.strictEqual(out.state_version, 4);
  assert.strictEqual(out.chapter_id, "ch-1");
  assert.strictEqual(out.scene_id, "sc-1");
  assert.strictEqual(out.time, "夜晚");
  assert.strictEqual(out.location, "城南");
  assert.deepStrictEqual(out.inventory, ["item-1"]);
  assert.deepStrictEqual(out.character_states, { "npc-1": { mood: "calm" } });
  assert.deepStrictEqual(out.completed_events, ["E1", "E2"]);
  assert.deepStrictEqual(out.established_facts, [{ id: "F1", text: "事实一" }]);
  assert.deepStrictEqual(out.anchors_completed, ["A1"]);
  assert.deepStrictEqual(out.player_contributions, ["role-a"]);
  assert.deepStrictEqual(out.relationships, { "npc-1": { trust: 1 } });
  assert.deepStrictEqual(out.flags, { met: true });
  assert.deepStrictEqual(out.applied_turn_ids, ["t1", "t2"]);
  assert.strictEqual(out.turn_log.length, 1);
  assert.strictEqual(out.turn_log[0].turn_id, "t1");
  assert.strictEqual(out.turn_log[0].version, 1);
  assert.deepStrictEqual(out.turn_log[0].event_evidence, [{ event_id: "E1" }]);
  assert.deepStrictEqual(out.turn_log[0].delta_keys, ["flags"]);
  assert.strictEqual(out.checkpoint_id, "cp-1");
  assert.strictEqual(out.updated_at, 123);
  assert.strictEqual(out.storyId, undefined);
  assert.strictEqual(out.completedEvents, undefined);
  assert.ok(!hasOwn(out, "__proto__"));
  assert.ok(!hasOwn(out.nested, "__proto__"));
  assert.strictEqual(out.nested.ok, 1);
  assert.strictEqual(({}).polluted, undefined);
  assert.strictEqual(S.validateState(out).ok, true);
  assert.strictEqual(S.validateState(raw).ok, false);

  out.relationships["npc-1"].trust = 99;
  out.completed_events.push("E9");
  assert.strictEqual(raw.relationships["npc-1"].trust, 1);
  assert.strictEqual(raw.completedEvents.length, 3);

  const roundtrip = S.normalizeState(S.create({
    storyId: "story-1", storyVersion: 2, sessionId: "sess-1",
    chapterId: "ch-1", sceneId: "sc-1", checkpointId: "ch-1-start"
  }));
  assert.strictEqual(roundtrip.story_id, "story-1");
  assert.strictEqual(S.validateState(roundtrip).ok, true);
});

t("normalizeState 同名 snake/camel 同时存在时 snake 优先", function(){
  const raw = S.create({ storyId: "snake-id", storyVersion: 1, sessionId: "sess-1", chapterId: "c-1", sceneId: "s-1" });
  raw.storyId = "camel-id";
  raw.chapterId = "camel-ch";
  const out = S.normalizeState(raw);
  assert.strictEqual(out.story_id, "snake-id");
  assert.strictEqual(out.chapter_id, "c-1");
  assert.ok(!hasOwn(out, "storyId"));
});

t("validateState 对非法输入返回结构清晰且不崩", function(){
  const nullRes = S.validateState(null);
  assert.strictEqual(nullRes.ok, false);
  assert.ok(Array.isArray(nullRes.errors) && nullRes.errors.length > 0);
  assert.ok(nullRes.errors.every(e => e && typeof e.code === "string" && typeof e.path === "string" && typeof e.message === "string"));

  const emptyRes = S.validateState({});
  assert.strictEqual(emptyRes.ok, false);
  assert.ok(emptyRes.errors.some(e => e.path === "state_version"));
  assert.ok(emptyRes.errors.some(e => e.path === "story_id"));

  const good = baseState();
  const badCases = [
    ["state_version", Object.assign({}, good, { state_version: "1" })],
    ["state_version", Object.assign({}, good, { state_version: -1 })],
    ["inventory", Object.assign({}, good, { inventory: "x" })],
    ["relationships", Object.assign({}, good, { relationships: [] })],
    ["completed_events", Object.assign({}, good, { completed_events: "E1" })],
    ["turn_log", Object.assign({}, good, { turn_log: "x" })],
    ["flags", Object.assign({}, good, { flags: null })],
    ["updated_at", Object.assign({}, good, { updated_at: "now" })],
    ["v", Object.assign({}, good, { v: 2 })]
  ];
  badCases.forEach(function(pair){
    const before = json(pair[1]);
    const r = S.validateState(pair[1]);
    assert.strictEqual(r.ok, false, pair[0]);
    assert.ok(r.errors.some(e => e.path === pair[0]), "缺 path: " + pair[0] + " -> " + json(r.errors));
    assert.strictEqual(json(pair[1]), before, "validateState 修改入参");
  });

  const danger = JSON.parse('{"v":1,"__proto__":{"x":1}}');
  const dr = S.validateState(danger);
  assert.strictEqual(dr.ok, false);
  assert.ok(dr.errors.some(e => e.code === "dangerous_key"));

  const camel = {
    v: 1, storyId: "s", storyVersion: 1, sessionId: "x", stateVersion: 0,
    chapterId: "c", sceneId: "sc", time: "", location: "",
    inventory: [], characterStates: {}, completedEvents: [],
    establishedFacts: [], anchorsCompleted: [], playerContributions: [],
    relationships: {}, flags: {}, appliedTurnIds: [], turnLog: [],
    checkpointId: "cp", updatedAt: 0
  };
  assert.strictEqual(S.validateState(camel).ok, true);
});

/* ---------- 成功提交 ---------- */
t("成功 commit：版本 0→1，合并字段并记录 turn_log", function(){
  const st = baseState();
  const proposal = {
    turnId: "turn-1",
    baseVersion: 0,
    text: "玩家检查了房间并拿走钥匙",
    proposedDelta: {
      chapterId: "ch-2",
      sceneId: "sc-2",
      time: "清晨",
      location: "城南旅店",
      addItems: ["item-1", "item-2"],
      completedEvents: ["E1", "E2"],
      establishedFacts: ["F1", { id: "F2", text: "事实二" }],
      anchorsCompleted: ["A1"],
      playerContributions: [{ event_id: "E1", role: "role-a" }],
      relationships: { "npc-1": { familiarity: 1, trust: 2 } },
      characterStates: { "npc-1": { mood: "calm", hp: 10 } },
      flags: { met_npc: true },
      checkpointId: "ch-2-start"
    },
    eventEvidence: [{ event_id: "E1", kind: "action", note: "picked key" }]
  };
  const beforeState = json(st);
  const beforeProposal = json(proposal);

  const r = S.commitProposal(st, proposal);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.code, undefined);
  assert.strictEqual(r.version, 1);
  assert.strictEqual(r.state.state_version, 1);
  assert.strictEqual(r.state.story_id, "story-1");
  assert.strictEqual(r.state.story_version, 2);
  assert.strictEqual(r.state.session_id, "sess-1");
  assert.strictEqual(r.state.chapter_id, "ch-2");
  assert.strictEqual(r.state.scene_id, "sc-2");
  assert.strictEqual(r.state.time, "清晨");
  assert.strictEqual(r.state.location, "城南旅店");
  assert.deepStrictEqual(r.state.inventory, ["item-1", "item-2"]);
  assert.deepStrictEqual(r.state.completed_events, ["E1", "E2"]);
  assert.deepStrictEqual(r.state.established_facts, ["F1", { id: "F2", text: "事实二" }]);
  assert.deepStrictEqual(r.state.anchors_completed, ["A1"]);
  assert.deepStrictEqual(r.state.player_contributions, [{ event_id: "E1", role: "role-a" }]);
  assert.deepStrictEqual(r.state.relationships, { "npc-1": { familiarity: 1, trust: 2 } });
  assert.deepStrictEqual(r.state.character_states, { "npc-1": { mood: "calm", hp: 10 } });
  assert.deepStrictEqual(r.state.flags, { met_npc: true });
  assert.deepStrictEqual(r.state.applied_turn_ids, ["turn-1"]);
  assert.strictEqual(r.state.checkpoint_id, "ch-2-start");
  assert.ok(r.state.updated_at > st.updated_at);
  assert.strictEqual(r.state.turn_log.length, 1);
  const entry = r.state.turn_log[0];
  assert.strictEqual(entry.turn_id, "turn-1");
  assert.strictEqual(entry.version, 1);
  assert.strictEqual(entry.text, proposal.text);
  assert.deepStrictEqual(entry.event_evidence, proposal.eventEvidence);
  assert.ok(Array.isArray(entry.delta_keys));
  ["chapter_id", "scene_id", "time", "location", "add_items",
   "completed_events", "established_facts", "anchors_completed",
   "player_contributions", "relationships", "character_states",
   "flags", "checkpoint_id"].forEach(function(k){
    assert.ok(entry.delta_keys.indexOf(k) >= 0, "delta_keys 缺 " + k);
  });
  assert.strictEqual(entry.delta_keys.length, 13);
  assert.deepStrictEqual(r.turn, entry);
  assert.notStrictEqual(r.turn, entry, "turn 应为独立副本");
  assert.strictEqual(json(st), beforeState, "commitProposal 修改了 state 入参");
  assert.strictEqual(json(proposal), beforeProposal, "commitProposal 修改了 proposal 入参");
  assert.strictEqual(S.validateState(r.state).ok, true);
});

t("commit 只提交 delta 里的字段，不凭空生成 completed*", function(){
  const base = baseState({ chapter_id: "ch-9", scene_id: "sc-9", time: "正午", location: "旧地",
    inventory: ["keep"], completed_events: ["E0"], anchors_completed: ["A0"],
    established_facts: ["F0"], player_contributions: ["role-0"], checkpoint_id: "cp-9" });
  const r = S.commitProposal(base, {
    turnId: "turn-flags",
    baseVersion: 0,
    proposedDelta: { flags: { lit: true } }
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state.chapter_id, "ch-9");
  assert.strictEqual(r.state.scene_id, "sc-9");
  assert.strictEqual(r.state.time, "正午");
  assert.strictEqual(r.state.location, "旧地");
  assert.deepStrictEqual(r.state.inventory, ["keep"]);
  assert.deepStrictEqual(r.state.completed_events, ["E0"]);
  assert.deepStrictEqual(r.state.anchors_completed, ["A0"]);
  assert.deepStrictEqual(r.state.established_facts, ["F0"]);
  assert.deepStrictEqual(r.state.player_contributions, ["role-0"]);
  assert.strictEqual(r.state.checkpoint_id, "cp-9");
  assert.deepStrictEqual(r.state.flags, { lit: true });

  const rEmpty = S.commitProposal(base, {
    turnId: "turn-empty",
    baseVersion: 0,
    proposedDelta: {}
  });
  assert.strictEqual(rEmpty.ok, true);
  assert.strictEqual(rEmpty.state.state_version, 1);
  assert.deepStrictEqual(rEmpty.state.completed_events, ["E0"]);
  assert.deepStrictEqual(rEmpty.state.anchors_completed, ["A0"]);
  assert.deepStrictEqual(rEmpty.state.flags, {});
  assert.deepStrictEqual(rEmpty.state.turn_log[0].delta_keys, []);
});

t("text 只截断记录到 turn_log，不当作完成证据", function(){
  const st = baseState();
  const longText = "完成".repeat(1500);
  const r = S.commitProposal(st, {
    turnId: "turn-text",
    baseVersion: 0,
    text: longText,
    proposedDelta: {}
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state.turn_log[0].text.length, 2000);
  assert.strictEqual(r.state.turn_log[0].text, longText.slice(0, 2000));
  assert.deepStrictEqual(r.state.completed_events, []);
  assert.deepStrictEqual(r.state.anchors_completed, []);
  assert.deepStrictEqual(r.state.player_contributions, []);
  assert.deepStrictEqual(r.state.turn_log[0].event_evidence, []);
});

t("跨回合合并：去重保序、关系/人物深合并、flags 覆盖", function(){
  const r1 = S.commitProposal(baseState(), {
    turnId: "turn-1",
    baseVersion: 0,
    proposedDelta: {
      addItems: ["item-1"],
      completedEvents: ["E1", "E2"],
      establishedFacts: ["F1"],
      anchorsCompleted: ["A1"],
      playerContributions: ["role-a"],
      relationships: { "npc-1": { familiarity: 1, trust: 2 }, "npc-2": { trust: 0 } },
      characterStates: { "npc-1": { mood: "calm", hp: 10 } },
      flags: { met: true, keep: 1 }
    }
  });
  assert.strictEqual(r1.ok, true);
  const r2 = S.commitProposal(r1.state, {
    turnId: "turn-2",
    baseVersion: 1,
    proposedDelta: {
      addItems: ["item-1", "item-2", "item-2"],
      completedEvents: ["E3", "E1", "E2", "E3"],
      establishedFacts: ["F1", "F2", "F2"],
      anchorsCompleted: ["A2", "A1"],
      playerContributions: ["role-b", "role-a"],
      relationships: { "npc-1": { trust: 5, stage: "ally" }, "npc-3": { trust: 1 } },
      characterStates: { "npc-1": { mood: "tense" }, "npc-2": { hp: 5 } },
      flags: { met: false, second: true }
    }
  });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.state.state_version, 2);
  assert.deepStrictEqual(r2.state.inventory, ["item-1", "item-2"]);
  assert.deepStrictEqual(r2.state.completed_events, ["E1", "E2", "E3"]);
  assert.deepStrictEqual(r2.state.established_facts, ["F1", "F2"]);
  assert.deepStrictEqual(r2.state.anchors_completed, ["A1", "A2"]);
  assert.deepStrictEqual(r2.state.player_contributions, ["role-a", "role-b"]);
  assert.deepStrictEqual(r2.state.relationships, {
    "npc-1": { familiarity: 1, trust: 5, stage: "ally" },
    "npc-2": { trust: 0 },
    "npc-3": { trust: 1 }
  });
  assert.deepStrictEqual(r2.state.character_states, {
    "npc-1": { mood: "tense", hp: 10 },
    "npc-2": { hp: 5 }
  });
  assert.deepStrictEqual(r2.state.flags, { met: false, keep: 1, second: true });
  assert.deepStrictEqual(r2.state.applied_turn_ids, ["turn-1", "turn-2"]);
  assert.strictEqual(r2.state.turn_log.length, 2);
  assert.strictEqual(json(r1.state.completed_events), json(["E1", "E2"]));
});

t("乱序/重复 values 去重保持稳定顺序（首次出现顺序）", function(){
  const r = S.commitProposal(baseState(), {
    turnId: "turn-order",
    baseVersion: 0,
    proposedDelta: {
      completedEvents: ["B", "A", "B", "C", "A"],
      anchorsCompleted: ["Z", "Y", "Z"],
      playerContributions: ["role-b", "role-a", "role-b"],
      establishedFacts: ["F-b", "F-a", "F-b"],
      addItems: ["i-b", "i-a", "i-b"]
    }
  });
  assert.strictEqual(r.ok, true);
  assert.deepStrictEqual(r.state.completed_events, ["B", "A", "C"]);
  assert.deepStrictEqual(r.state.anchors_completed, ["Z", "Y"]);
  assert.deepStrictEqual(r.state.player_contributions, ["role-b", "role-a"]);
  assert.deepStrictEqual(r.state.established_facts, ["F-b", "F-a"]);
  assert.deepStrictEqual(r.state.inventory, ["i-b", "i-a"]);
});

t("snake/camel 提案字段与 delta 键均可读取", function(){
  const r = S.commitProposal(baseState(), {
    turn_id: "turn-snake",
    base_version: 0,
    event_evidence: ["evidence-string"],
    proposed_delta: {
      chapter_id: "ch-s",
      add_items: ["item-s"],
      completed_events: ["E-s"],
      relationships: { "npc-s": { trust: 1 } },
      character_states: { "npc-s": { mood: "ok" } },
      flags: { s: true },
      checkpoint_id: "cp-s"
    }
  });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.state.chapter_id, "ch-s");
  assert.strictEqual(r.state.checkpoint_id, "cp-s");
  assert.deepStrictEqual(r.state.completed_events, ["E-s"]);
  assert.deepStrictEqual(r.state.turn_log[0].event_evidence, ["evidence-string"]);
  assert.ok(r.state.turn_log[0].delta_keys.indexOf("completed_events") >= 0);
});

/* ---------- 幂等 / 乐观锁 ---------- */
t("同 turnId 再次提交返回 duplicate，不重复记账、不增版本", function(){
  const first = S.commitProposal(baseState(), {
    turnId: "turn-1",
    baseVersion: 0,
    text: "第一次",
    proposedDelta: {
      addItems: ["item-1"],
      completedEvents: ["E1"],
      anchorsCompleted: ["A1"],
      playerContributions: ["role-a"],
      relationships: { "npc-1": { trust: 1 } },
      characterStates: { "npc-1": { mood: "calm" } },
      flags: { f: 1 }
    }
  });
  assert.strictEqual(first.ok, true);
  const beforeDup = json(first.state);

  const dupStale = S.commitProposal(first.state, {
    turnId: "turn-1",
    baseVersion: 0,
    text: "重放",
    proposedDelta: {
      addItems: ["item-1"],
      completedEvents: ["E1", "E2"],
      anchorsCompleted: ["A1", "A2"],
      playerContributions: ["role-a", "role-b"],
      relationships: { "npc-1": { trust: 9 } },
      flags: { f: 9 }
    }
  });
  assert.strictEqual(dupStale.ok, true);
  assert.strictEqual(dupStale.duplicate, true);
  assert.strictEqual(dupStale.version, 1);
  assert.strictEqual(dupStale.code, undefined);
  assert.strictEqual(dupStale.state.state_version, 1);
  assert.strictEqual(json(dupStale.state), beforeDup);
  assert.deepStrictEqual(dupStale.state.applied_turn_ids, ["turn-1"]);
  assert.strictEqual(dupStale.state.turn_log.length, 1);
  assert.deepStrictEqual(dupStale.state.completed_events, ["E1"]);
  assert.deepStrictEqual(dupStale.state.anchors_completed, ["A1"]);
  assert.deepStrictEqual(dupStale.state.player_contributions, ["role-a"]);
  assert.strictEqual(dupStale.turn.turn_id, "turn-1");
  assert.strictEqual(json(first.state), beforeDup, "duplicate 修改了入参 state");

  const dupCurrent = S.commitProposal(first.state, {
    turnId: "turn-1",
    baseVersion: 1,
    proposedDelta: {}
  });
  assert.strictEqual(dupCurrent.ok, true);
  assert.strictEqual(dupCurrent.duplicate, true);
  assert.strictEqual(dupCurrent.version, 1);
  assert.strictEqual(json(dupCurrent.state), beforeDup);
});

t("旧 baseVersion 返回 version_conflict 且不修改状态", function(){
  const c = S.commitProposal(baseState(), {
    turnId: "turn-1", baseVersion: 0, proposedDelta: { flags: { a: 1 } }
  });
  assert.strictEqual(c.ok, true);
  const before = json(c.state);
  const conflict = S.commitProposal(c.state, {
    turnId: "turn-2",
    baseVersion: 0,
    proposedDelta: { completedEvents: ["E-new"], flags: { a: 2 } }
  });
  assert.strictEqual(conflict.ok, false);
  assert.strictEqual(conflict.duplicate, false);
  assert.strictEqual(conflict.code, "version_conflict");
  assert.strictEqual(conflict.currentVersion, 1);
  assert.strictEqual(conflict.version, 1);
  assert.strictEqual(conflict.state.state_version, 1);
  assert.strictEqual(json(conflict.state), before);
  assert.strictEqual(json(c.state), before);
  assert.deepStrictEqual(conflict.state.applied_turn_ids, ["turn-1"]);
  assert.strictEqual(conflict.state.turn_log.length, 1);
  assert.deepStrictEqual(conflict.state.completed_events, []);
});

t("非法 proposal / turnId / baseVersion 校验且不修改入参", function(){
  const st = baseState();
  const before = json(st);
  const bad = [
    null,
    [],
    { turnId: "", baseVersion: 0, proposedDelta: {} },
    { turnId: "   ", baseVersion: 0, proposedDelta: {} },
    { turnId: 123, baseVersion: 0, proposedDelta: {} },
    { baseVersion: 0, proposedDelta: {} },
    { turnId: "t1", proposedDelta: {} },
    { turnId: "t1", baseVersion: 0.5, proposedDelta: {} },
    { turnId: "t1", baseVersion: "0", proposedDelta: {} },
    { turnId: "t1", baseVersion: NaN, proposedDelta: {} },
    { turnId: "t1", baseVersion: 0, text: 123, proposedDelta: {} },
    { turnId: "t1", baseVersion: 0, proposedDelta: {}, eventEvidence: "bad" },
    { turnId: "t1", baseVersion: 0, proposedDelta: {}, eventEvidence: [123] },
    { turnId: "t1", baseVersion: 0, proposedDelta: {}, eventEvidence: [{}] }
  ];
  bad.forEach(function(p, idx){
    const r = S.commitProposal(st, p);
    assert.strictEqual(r.ok, false, "case " + idx);
    assert.strictEqual(r.duplicate, false, "case " + idx);
    assert.strictEqual(r.code, "invalid_proposal", "case " + idx + " -> " + r.code);
    assert.strictEqual(r.version, 0);
    assert.strictEqual(json(r.state), before);
  });
  assert.strictEqual(json(st), before);

  const notState = S.commitProposal(null, { turnId: "t1", baseVersion: 0, proposedDelta: {} });
  assert.strictEqual(notState.ok, false);
  assert.strictEqual(notState.code, "invalid_state");
  assert.strictEqual(notState.duplicate, false);
});

/* ---------- 非法 delta 拒绝 ---------- */
t("非法 delta：未知键/类型错误/数组缺失/危险键均拒绝且不修改状态", function(){
  const st = baseState();
  const before = json(st);
  const sparse = [];
  sparse[1] = "E1";
  const protoDelta = JSON.parse('{"__proto__":{"polluted":true}}');
  const protoNested = { relationships: JSON.parse('{"__proto__":{"trust":1}}') };
  const constructorNested = { flags: { x: JSON.parse('{"constructor":1}') } };
  const badDeltas = [
    undefined,
    null,
    [],
    "completedEvents",
    { bogus: 1 },
    { completedEvents: "E1" },
    { completedEvents: null },
    { completedEvents: sparse },
    { chapterId: 123 },
    { sceneId: true },
    { time: [] },
    { checkpointId: {} },
    { addItems: "item" },
    { establishedFacts: [123] },
    { anchorsCompleted: [""] },
    { playerContributions: [null] },
    { relationships: [] },
    { relationships: "x" },
    { characterStates: null },
    { flags: "x" },
    { relationships: { "npc-1": { trust: Infinity } } },
    { flags: { a: () => 1 } },
    { flags: { bad: {} } },
    protoDelta,
    protoNested,
    constructorNested,
    { completedEvents: ["E1"], unknownField: true }
  ];
  badDeltas.forEach(function(delta, idx){
    const proposal = { turnId: "turn-bad-" + idx, baseVersion: 0, proposedDelta: delta };
    if(delta === undefined) delete proposal.proposedDelta;
    const r = S.commitProposal(st, proposal);
    assert.strictEqual(r.ok, false, "delta case " + idx);
    assert.strictEqual(r.duplicate, false, "delta case " + idx);
    assert.strictEqual(r.code, "invalid_delta", "delta case " + idx + " -> " + r.code);
    assert.strictEqual(r.version, 0);
    assert.strictEqual(json(r.state), before, "delta case " + idx + " 改变了状态");
  });
  assert.strictEqual(({}).polluted, undefined);
  assert.deepStrictEqual(st.applied_turn_ids, []);
  assert.strictEqual(st.turn_log.length, 0);
});

t("delta 同时给同一字段 snake/camel 别名视为非法且不修改", function(){
  const st = baseState();
  const before = json(st);
  const r = S.commitProposal(st, {
    turnId: "turn-dup-alias",
    baseVersion: 0,
    proposedDelta: { completedEvents: ["E1"], completed_events: ["E2"] }
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "invalid_delta");
  assert.strictEqual(json(r.state), before);
});

/* ---------- 上限 / 去重 ---------- */
t("applied_turn_ids 保留最近 100 条、turn_log 保留最近 50 条且去重", function(){
  let st = baseState({ session_id: "sess-limits" });
  for(let i = 1; i <= 105; i++){
    const r = S.commitProposal(st, {
      turnId: "turn-" + i,
      baseVersion: st.state_version,
      text: "t" + i,
      proposedDelta: { flags: { n: i } }
    });
    assert.strictEqual(r.ok, true, "commit " + i);
    assert.strictEqual(r.duplicate, false);
    assert.strictEqual(r.version, i);
    st = r.state;
  }
  assert.strictEqual(st.state_version, 105);
  assert.strictEqual(st.applied_turn_ids.length, 100);
  assert.strictEqual(st.applied_turn_ids[0], "turn-6");
  assert.strictEqual(st.applied_turn_ids[99], "turn-105");
  assert.strictEqual(new Set(st.applied_turn_ids).size, 100);
  assert.strictEqual(st.turn_log.length, 50);
  assert.strictEqual(st.turn_log[0].turn_id, "turn-56");
  assert.strictEqual(st.turn_log[0].version, 56);
  assert.strictEqual(st.turn_log[49].turn_id, "turn-105");
  assert.strictEqual(st.turn_log[49].version, 105);
  assert.strictEqual(st.flags.n, 105);

  const norm = S.normalizeState({
    v: 1,
    story_id: "s", story_version: 1, session_id: "x", state_version: 1,
    chapter_id: "", scene_id: "", time: "", location: "",
    inventory: [], character_states: {}, completed_events: [],
    established_facts: [], anchors_completed: [], player_contributions: [],
    relationships: {}, flags: {},
    applied_turn_ids: ["a", "b", "a", "c"],
    turn_log: [], checkpoint_id: "", updated_at: 0
  });
  assert.deepStrictEqual(norm.applied_turn_ids, ["a", "b", "c"]);
});

/* ---------- snapshot / restore ---------- */
t("snapshot/restore 返回独立副本，修改副本不污染原状态", function(){
  const r = S.commitProposal(baseState(), {
    turnId: "turn-snap",
    baseVersion: 0,
    text: "快照前",
    proposedDelta: {
      addItems: ["item-1"],
      completedEvents: ["E1"],
      relationships: { "npc-1": { trust: 1 } },
      characterStates: { "npc-1": { mood: "calm" } },
      flags: { a: 1 },
      checkpointId: "cp-snap"
    },
    eventEvidence: [{ event_id: "E1" }]
  });
  const st = r.state;
  const before = json(st);
  const snap = S.snapshot(st);
  assert.deepStrictEqual(snap, st);
  assert.notStrictEqual(snap, st);
  assert.strictEqual(json(st), before);

  snap.inventory.push("mutated");
  snap.completed_events.push("E9");
  snap.relationships["npc-1"].trust = 99;
  snap.character_states["npc-1"].mood = "bad";
  snap.flags.a = 99;
  assert.strictEqual(json(st), before, "修改 snapshot 污染了原 state");

  const snap2 = S.snapshot(st);
  const snap2Before = json(snap2);
  const restored = S.restore(snap2);
  assert.deepStrictEqual(restored, st);
  assert.notStrictEqual(restored, snap2);
  assert.strictEqual(json(snap2), snap2Before, "restore 修改了 snapshot 入参");
  restored.inventory.push("restored-mut");
  restored.relationships["npc-1"].trust = 77;
  assert.strictEqual(json(snap2), snap2Before, "修改 restored 污染了 snapshot");
  assert.strictEqual(json(st), before, "修改 restored 污染了原 state");
  assert.strictEqual(S.restore(JSON.stringify(snap2)).state_version, st.state_version);
});

t("snapshot/restore 对非法输入安全返回 null 不抛", function(){
  assert.strictEqual(S.snapshot(null), null);
  assert.strictEqual(S.snapshot({}), null);
  assert.strictEqual(S.restore(null), null);
  assert.strictEqual(S.restore({}), null);
  assert.strictEqual(S.restore("{bad json"), null);
  const bad = baseState({ inventory: "not-array" });
  assert.strictEqual(S.snapshot(bad), null);
  assert.strictEqual(S.restore(bad), null);
  const danger = JSON.parse('{"v":1,"__proto__":{"x":1}}');
  assert.strictEqual(S.restore(danger), null);
});

/* ---------- localStorage ---------- */
t("localStorage stub 下 save/load 会话隔离、独立副本、损坏数据安全", function(){
  global.localStorage = stub;
  Object.keys(store).forEach(k => delete store[k]);

  const s1 = baseState({ session_id: "sess-a" });
  const c1 = S.commitProposal(s1, {
    turnId: "turn-a",
    baseVersion: 0,
    proposedDelta: { flags: { who: "a" }, completedEvents: ["E-a"] }
  }).state;
  const s2 = baseState({ session_id: "sess-b" });
  const c2 = S.commitProposal(s2, {
    turnId: "turn-b",
    baseVersion: 0,
    proposedDelta: { flags: { who: "b" }, completedEvents: ["E-b"] }
  }).state;

  assert.strictEqual(S.keyOf("sess-a"), "nd_storystate_sess-a");
  assert.strictEqual(S.storageKey("sess-a"), "nd_storystate_sess-a");

  const before1 = json(c1);
  const saved1 = S.save(c1);
  assert.ok(saved1 && saved1.session_id === "sess-a");
  assert.strictEqual(json(c1), before1, "save 修改了入参 state");
  assert.ok(hasOwn(store, S.keyOf("sess-a")));
  assert.strictEqual(JSON.parse(store[S.keyOf("sess-a")]).session_id, "sess-a");

  assert.ok(S.save(c2));
  assert.ok(hasOwn(store, S.keyOf("sess-b")));

  const loaded1 = S.load("sess-a");
  const loaded2 = S.load("sess-b");
  assert.deepStrictEqual(loaded1, c1);
  assert.deepStrictEqual(loaded2, c2);
  assert.strictEqual(loaded1.flags.who, "a");
  assert.strictEqual(loaded2.flags.who, "b");
  assert.strictEqual(S.load("sess-unknown"), null);
  assert.strictEqual(S.load(""), null);

  loaded1.inventory.push("local-mut");
  loaded1.flags.who = "changed";
  const loaded1Again = S.load("sess-a");
  assert.deepStrictEqual(loaded1Again, c1, "load 返回副本应独立");

  store[S.keyOf("sess-bad-json")] = "{broken";
  assert.strictEqual(S.load("sess-bad-json"), null);
  store[S.keyOf("sess-bad-shape")] = JSON.stringify({ v: 1 });
  assert.strictEqual(S.load("sess-bad-shape"), null);
  assert.ok(S.save({}) === null);
  assert.ok(S.save(baseState({ session_id: "   " })) === null);

  delete global.localStorage;
  assert.strictEqual(S.load("sess-a"), null);
  assert.strictEqual(S.save(c1), null);

  global.localStorage = {
    getItem(){ throw new Error("denied"); },
    setItem(){ throw new Error("denied"); },
    removeItem(){ throw new Error("denied"); }
  };
  assert.strictEqual(S.load("sess-a"), null);
  assert.strictEqual(S.save(c1), null);

  global.localStorage = stub;
});

console.log("storystate: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
