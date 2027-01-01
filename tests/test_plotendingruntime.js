/* P2 · PlotendingRuntime 适配器回归
 * 直接运行：node tests/test_plotendingruntime.js
 * 覆盖：模块形态/静态边界/缺依赖不抛；buildPlan 当前章锚点映射、statusById、
 * 空计划、未知章、入参不可变；candidates 数组副本/无副作用/空候选；
 * settle -> status/prompt 读写、runId 约定、无结算 prompt、错误码；坏输入不抛。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "plotendingruntime.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const PE = require(path.join(ROOT, "www", "rp", "plotending.js"));
const RUNTIME = require(MODULE_PATH);
const src = fs.readFileSync(MODULE_PATH, "utf8");

let pass = 0, fail = 0;
function t(name, fn){
  try { fn(); pass++; }
  catch(e){
    fail++;
    console.log("FAIL: " + name + " :: " + (e && e.stack || e));
  }
}
const json = v => JSON.stringify(v);

/* 合成两章 fixture，不引用真实作品、人物或地名。 */
function fixture(){
  return {
    story_id: "story-pe-fx",
    title: "合成结局故事",
    source_ref: "synthetic",
    version: 1,
    mode: "restore",
    arcs: [{
      arc_id: "arc-1", title: "测试卷", chapter_ids: ["ch-1", "ch-2"]
    }],
    chapters: [
      {
        chapter_id: "ch-1", order: 1, arc_id: "arc-1",
        title: "首章", objective: "首章目标",
        scene_ids: ["sc-1"],
        required_anchor_ids: ["a-1", "a-2"], optional_anchor_ids: [],
        unlock_if: [], checkpoint: "cp-1"
      },
      {
        chapter_id: "ch-2", order: 2, arc_id: "arc-1",
        title: "次章", objective: "次章目标",
        scene_ids: ["sc-2"],
        required_anchor_ids: [], optional_anchor_ids: [],
        unlock_if: [], checkpoint: "cp-2"
      }
    ],
    scenes: [
      {
        scene_id: "sc-1", chapter_id: "ch-1", location: "甲地",
        time_window: "清晨", allowed_actions: ["观察"],
        skippable: false, anchor_ids: ["a-1"]
      },
      {
        scene_id: "sc-2", chapter_id: "ch-2", location: "乙地",
        time_window: "黄昏", allowed_actions: ["观察"],
        skippable: false, anchor_ids: []
      }
    ],
    anchors: [
      {
        event_id: "a-1", type: "fixed", required: true, chapter_id: "ch-1",
        predecessors: [], fixed_facts: ["事实甲"],
        required_player_roles: [], completion_predicate: "完成甲",
        recovery_policy: []
      },
      {
        event_id: "a-2", type: "fixed", required: true, chapter_id: "ch-1",
        predecessors: ["a-1"], fixed_facts: [],
        required_player_roles: [], completion_predicate: "完成乙",
        recovery_policy: []
      }
    ]
  };
}
function baseState(overrides){
  const st = STATE.create({
    storyId: "story-pe-fx", storyVersion: 1, sessionId: "sess-pe",
    chapterId: "ch-1", sceneId: "sc-1", checkpointId: "cp-1",
    time: "08:00", location: "甲地"
  });
  if(overrides){
    Object.keys(overrides).forEach(k => { st[k] = overrides[k]; });
  }
  return st;
}
function branchState(){
  const st = baseState();
  st.branch = {
    active: true, mode: "rewrite", state: "branch",
    brokenAnchors: [{
      kind: "event_prevented", refId: "a-1", label: "事实甲", eventIds: ["a-1"]
    }],
    invalidatedEventIds: ["a-1"]
  };
  return st;
}
function makeStore(){
  const m = Object.create(null), log = [];
  return {
    m, log,
    getItem(k){ log.push(["get", k]); return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v){ log.push(["set", k]); m[k] = String(v); },
    removeItem(k){ log.push(["remove", k]); delete m[k]; },
    key(i){ const ks = Object.keys(m); return i < ks.length ? ks[i] : null; },
    get length(){ return Object.keys(m).length; }
  };
}

/* ---------- 模块形态 / 静态边界 / 缺依赖 ---------- */
t("导出 API 与 VERSION，并挂到 globalThis.RP_PLOTENDINGRUNTIME", function(){
  assert.strictEqual(typeof RUNTIME.VERSION, "number");
  ["buildPlan", "candidates", "settle", "prompt", "status"]
    .forEach(k => assert.strictEqual(typeof RUNTIME[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_PLOTENDINGRUNTIME, RUNTIME);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(story-pe-fx|ch-1|ch-2|sc-1|sc-2|a-1|a-2|事实甲|完成甲|首章|次章|甲地|乙地|合成结局故事)/.test(src));
});

t("VM 无依赖不抛：buildPlan missing_dependency，其余返回安全空值", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const R = ctx.RP_PLOTENDINGRUNTIME;
  assert.ok(R && typeof R.buildPlan === "function");
  let threw = false, plan = null, cands = null, settled = null, text = null, st = null;
  try {
    plan = R.buildPlan(fixture(), baseState());
    cands = R.candidates(fixture(), baseState());
    settled = R.settle(fixture(), baseState(), { id: "x", title: "结局" });
    text = R.prompt(fixture(), baseState());
    st = R.status(fixture(), baseState());
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(plan.ok, false);
  assert.strictEqual(plan.code, "missing_dependency");
  assert.strictEqual(Array.isArray(cands), true);
  assert.strictEqual(cands.length, 0);
  assert.strictEqual(settled.ok, false);
  assert.strictEqual(settled.code, "missing_dependency");
  assert.strictEqual(text, "");
  assert.strictEqual(json(st), json({ run_id: "sess-pe", hasSettled: false, endingId: "", title: "" }));
});

t("VM 有 Story/State 但缺 Plotending 时 buildPlan 返回 missing_dependency", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  ctx.RP_STORY = STORY;
  ctx.RP_STORYSTATE = STATE;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const R = ctx.RP_PLOTENDINGRUNTIME;
  const r = R.buildPlan(fixture(), baseState());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
  const vmCands = R.candidates(fixture(), baseState());
  assert.strictEqual(Array.isArray(vmCands), true);
  assert.strictEqual(vmCands.length, 0);
  assert.strictEqual(R.prompt(fixture(), baseState()), "");
  assert.strictEqual(R.settle(fixture(), baseState(), { title: "结局" }).code, "missing_dependency");
});

/* ---------- buildPlan ---------- */
t("buildPlan 默认 canon 不伪造重排计划（空 plan），返回 run_id/chapter_id", function(){
  const story = fixture();
  const st = baseState();
  const storyBefore = json(story), stateBefore = json(st);
  const r = RUNTIME.buildPlan(story, st);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.run_id, "sess-pe");
  assert.strictEqual(r.chapter_id, "ch-1");
  assert.deepStrictEqual(r.plan, []);
  assert.strictEqual(json(story), storyBefore);
  assert.strictEqual(json(st), stateBefore);
});

t("buildPlan 按当前章锚点映射事件并重排：statusById 覆盖 status，依赖顺序保持", function(){
  const story = fixture();
  const st = baseState();
  const opts = { statusById: { "a-1": "invalidated", "a-2": "replaced" }, maxEvents: 8 };
  const optsBefore = json(opts);
  const r = RUNTIME.buildPlan(story, st, opts);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.run_id, "sess-pe");
  assert.strictEqual(r.chapter_id, "ch-1");
  assert.strictEqual(r.plan.length, 2);
  assert.strictEqual(r.plan.map(p => p.eventId).join(","), "a-1,a-2");
  assert.strictEqual(r.plan[0].original.title, "事实甲");
  assert.strictEqual(r.plan[1].original.title, "a-2");
  assert.deepStrictEqual(r.plan[1].original.dependsOn, ["a-1"]);
  assert.strictEqual(r.plan[0].status, "invalidated");
  assert.strictEqual(r.plan[1].status, "replaced");
  assert.ok(r.plan[0].replacement.title.length > 0
    && r.plan[0].replacement.title !== r.plan[0].original.title);
  assert.ok(r.plan[1].replacement.dependsOn.indexOf("a-1") < 0);
  assert.strictEqual(json(opts), optsBefore);
});

t("buildPlan 事件映射字段最小且准确（仅映射当前章锚点）", function(){
  const saved = globalThis.RP_PLOTENDING;
  let captured = null, capturedOpts = null, capturedWorld = null;
  globalThis.RP_PLOTENDING = {
    rearrangeEvents: function(run, state, branch, worldTick, opts){
      capturedWorld = worldTick;
      captured = worldTick && worldTick.events;
      capturedOpts = opts;
      return [{ eventId: "stub", status: "invalidated" }];
    }
  };
  try {
    const opts = { statusById: { "a-1": "invalidated", "a-2": "replaced" }, maxEvents: 5 };
    const r = RUNTIME.buildPlan(fixture(), baseState(), opts);
    assert.strictEqual(r.ok, true, json(r));
    assert.deepStrictEqual(r.plan, [{ eventId: "stub", status: "invalidated" }]);
    assert.ok(Array.isArray(captured) && captured.length === 2);
    assert.deepStrictEqual(captured[0], {
      id: "a-1", title: "事实甲", intent: "完成甲", status: "invalidated",
      dependsOn: [], actorIds: [], stageId: "ch-1", tags: []
    });
    assert.deepStrictEqual(captured[1], {
      id: "a-2", title: "a-2", intent: "完成乙", status: "replaced",
      dependsOn: ["a-1"], actorIds: [], stageId: "ch-1", tags: []
    });
    assert.deepStrictEqual(Object.keys(captured[0]).sort(),
      ["actorIds", "dependsOn", "id", "intent", "stageId", "status", "tags", "title"]);
    assert.strictEqual(capturedOpts.maxEvents, 5);
    assert.strictEqual(capturedWorld.events, captured);
  } finally {
    globalThis.RP_PLOTENDING = saved;
  }
});

t("buildPlan 无锚点章节返回空计划，不串入其他章锚点", function(){
  const story = fixture();
  const st = baseState({ chapter_id: "ch-2", scene_id: "sc-2", location: "乙地" });
  const r = RUNTIME.buildPlan(story, st, {
    statusById: { "a-1": "invalidated", "a-2": "invalidated", "b-1": "invalidated" }
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-2");
  assert.deepStrictEqual(r.plan, []);
});

t("buildPlan 未知章/缺章不抛返回 unknown_chapter；缺字段安全默认", function(){
  const story = fixture();
  let threw = false, r1 = null, r2 = null;
  try {
    r1 = RUNTIME.buildPlan(story, baseState({ chapter_id: "ch-none" }));
    r2 = RUNTIME.buildPlan(story, baseState({ chapter_id: "" }));
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "unknown_chapter");
  assert.strictEqual(r1.chapter_id, "ch-none");
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "unknown_chapter");
});

t("buildPlan 支持 opts.runId 覆盖 run_id，且不修改 Story/State", function(){
  const story = fixture();
  const st = baseState();
  const beforeStory = json(story), beforeState = json(st);
  const r = RUNTIME.buildPlan(story, st, { runId: "run-plan", statusById: { "a-1": "invalidated" } });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.run_id, "run-plan");
  assert.strictEqual(r.plan.length, 1);
  assert.strictEqual(r.plan[0].eventId, "a-1");
  assert.strictEqual(json(story), beforeStory);
  assert.strictEqual(json(st), beforeState);
});

t("buildPlan 坏输入/缺字段不抛，非法 Story/State 返回错误码", function(){
  const story = fixture();
  const st = baseState();
  let threw = false;
  const results = [];
  try {
    results.push(RUNTIME.buildPlan({}, st));
    results.push(RUNTIME.buildPlan(story, {}));
    [null, undefined, 0, "x", []].forEach(v => {
      results.push(RUNTIME.buildPlan(v, v, v));
    });
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(results[0].ok, false);
  assert.strictEqual(results[0].code, "invalid_story");
  assert.strictEqual(results[1].ok, false);
  assert.strictEqual(results[1].code, "invalid_state");
  results.slice(2).forEach(r => assert.strictEqual(r.ok, false));
});

/* ---------- candidates ---------- */
t("candidates 有分支态时返回候选数组副本且无副作用", function(){
  const story = fixture();
  const st = branchState();
  const storyBefore = json(story), stateBefore = json(st);
  const cands = RUNTIME.candidates(story, st);
  assert.ok(Array.isArray(cands));
  assert.ok(cands.length >= 2 && cands.length <= 3, json(cands));
  assert.ok(cands.every(c => c && c.canonical === false
    && typeof c.id === "string" && typeof c.title === "string"));
  assert.strictEqual(json(story), storyBefore);
  assert.strictEqual(json(st), stateBefore);
  const originalTitle = cands[0].title;
  cands[0].title = "被调用方改动";
  cands.push({});
  const again = RUNTIME.candidates(story, st);
  assert.strictEqual(again.length, 3);
  assert.notStrictEqual(again[0].title, "被调用方改动");
  assert.strictEqual(again[0].title, originalTitle);
});

t("candidates 无分支返回 []，opts.maxCandidates 透传，坏输入不抛", function(){
  const story = fixture();
  const st = baseState();
  assert.deepStrictEqual(RUNTIME.candidates(story, st), []);
  const branch = branchState();
  assert.strictEqual(RUNTIME.candidates(story, branch, { maxCandidates: 2 }).length, 2);
  let threw = false;
  try {
    [null, undefined, 0, "x", []].forEach(v => {
      const r = RUNTIME.candidates(v, v, v);
      assert.ok(Array.isArray(r));
    });
    assert.deepStrictEqual(RUNTIME.candidates(story, st, null), []);
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

/* ---------- settle -> status / prompt ---------- */
t("settle 使用 state.session_id 为缺省 runId，写入后可被 status/prompt 读取", function(){
  const story = fixture();
  const st = baseState();
  const stateBefore = json(st);
  const store = makeStore();
  const beforeStatus = RUNTIME.status(story, st, { storage: store });
  assert.deepStrictEqual(beforeStatus, {
    run_id: "sess-pe", hasSettled: false, endingId: "", title: ""
  });
  assert.strictEqual(RUNTIME.prompt(story, st, { storage: store }), "");

  const cand = RUNTIME.candidates(story, branchState())[0];
  const candBefore = json(cand);
  const r = RUNTIME.settle(story, st, cand, {
    storage: store, settledAt: "2026-01-02T03:04:05.000Z"
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.run_id, "sess-pe");
  assert.ok(r.settled && r.settled.id === cand.id && r.settled.title === cand.title);
  assert.strictEqual(r.settled.settledAt, "2026-01-02T03:04:05.000Z");
  assert.ok(store.m["nd_rp_plotending_v1::sess-pe"]);
  assert.strictEqual(json(st), stateBefore);
  assert.strictEqual(json(cand), candBefore);

  const stRes = RUNTIME.status(story, st, { storage: store });
  assert.deepStrictEqual(stRes, {
    run_id: "sess-pe", hasSettled: true,
    endingId: cand.id, title: cand.title
  });
  const text = RUNTIME.prompt(story, st, { storage: store });
  assert.strictEqual(typeof text, "string");
  assert.ok(text.length > 0 && text.indexOf(cand.title) >= 0);
  assert.ok(text.length <= 280);
});

t("settle 优先 opts.runId，覆盖 state.session_id；结算隔离且可清空", function(){
  const story = fixture();
  const st = baseState({ session_id: "sess-state" });
  const store = makeStore();
  const cand = {
    id: "branch-rebuild", title: "另起新局",
    summary: "改写之后另起新局。", basis: "重排 2 件", canonical: false
  };
  const r1 = RUNTIME.settle(story, st, cand, { storage: store, runId: "run-explicit" });
  assert.strictEqual(r1.ok, true, json(r1));
  assert.strictEqual(r1.run_id, "run-explicit");
  assert.ok(store.m["nd_rp_plotending_v1::run-explicit"]);
  assert.ok(!store.m["nd_rp_plotending_v1::sess-state"]);

  const statusExplicit = RUNTIME.status(story, st, { storage: store, runId: "run-explicit" });
  assert.strictEqual(statusExplicit.hasSettled, true);
  assert.strictEqual(statusExplicit.endingId, "branch-rebuild");
  const promptExplicit = RUNTIME.prompt(story, st, { storage: store, runId: "run-explicit" });
  assert.ok(promptExplicit.indexOf("另起新局") >= 0);
  assert.strictEqual(RUNTIME.prompt(story, st, { storage: store }), "");
  assert.strictEqual(RUNTIME.status(story, st, { storage: store }).hasSettled, false);

  const cleared = RUNTIME.settle(story, st, null, { storage: store, runId: "run-explicit" });
  assert.strictEqual(cleared.ok, true, json(cleared));
  assert.strictEqual(cleared.run_id, "run-explicit");
  assert.strictEqual(cleared.settled, null);
  assert.strictEqual(RUNTIME.status(story, st, { storage: store, runId: "run-explicit" }).hasSettled, false);
  assert.strictEqual(RUNTIME.prompt(story, st, { storage: store, runId: "run-explicit" }), "");
});

t("settle 错误码：缺 runId、非法 runId、非法结局、无存储均不抛", function(){
  const story = fixture();
  const st = baseState();
  const cand = { id: "branch-open", title: "未竟留白", summary: "摘要", basis: "依据" };
  const store = makeStore();

  const noRun = RUNTIME.settle(story, baseState({ session_id: "" }), cand, {
    storage: store, runId: ""
  });
  assert.strictEqual(noRun.ok, false);
  assert.strictEqual(noRun.code, "missing_run_id");

  const badRun = RUNTIME.settle(story, st, cand, {
    storage: store, runId: "__proto__"
  });
  assert.strictEqual(badRun.ok, false);
  assert.strictEqual(badRun.code, "invalid_run_id");

  const badEnding = RUNTIME.settle(story, st, { title: "   " }, {
    storage: store, runId: "run-bad-ending"
  });
  assert.strictEqual(badEnding.ok, false);
  assert.strictEqual(badEnding.code, "invalid_ending");

  const noStore = RUNTIME.settle(story, st, cand, {
    storage: null, runId: "run-no-store"
  });
  assert.strictEqual(noStore.ok, false);
  assert.strictEqual(noStore.code, "storage_unavailable");
});

t("prompt/status 无结算返回空串/未结算摘要，坏输入不抛", function(){
  const story = fixture();
  const st = baseState();
  const store = makeStore();
  assert.strictEqual(RUNTIME.prompt(story, st, { storage: store }), "");
  assert.strictEqual(RUNTIME.prompt(null, null, null), "");
  assert.strictEqual(RUNTIME.prompt(story, st, { storage: store, runId: "__proto__" }), "");
  assert.deepStrictEqual(RUNTIME.status(story, st, { storage: store }), {
    run_id: "sess-pe", hasSettled: false, endingId: "", title: ""
  });
  assert.deepStrictEqual(RUNTIME.status(null, null, null), {
    run_id: "", hasSettled: false, endingId: "", title: ""
  });
  assert.strictEqual(RUNTIME.status(story, st, { storage: store, runId: "__proto__" }).hasSettled, false);
  let threw = false;
  try {
    [null, undefined, 0, "x", []].forEach(v => {
      RUNTIME.settle(v, v, v, v);
      RUNTIME.prompt(v, v, v);
      RUNTIME.status(v, v, v);
    });
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

console.log(`plotendingruntime: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
