/* P1-9 · Story 检查点/回滚纯模块回归
 * 直接运行：node tests/test_storycheckpoint.js
 * 覆盖：模块形态与纯模块边界、create 快照独立性/确定性 id/created_at、
 * validate 结构/Story/版本/章节/场景/快照/requireChapter/requireScene、
 * restore 成功与错误 Story/版本/sessionId/非法快照、add 去重上限、latest 选择、
 * serialize/parse 往返、缺失依赖与非法输入不抛。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storycheckpoint.js");
const src = fs.readFileSync(MODULE_PATH, "utf8");

const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const CP = require(MODULE_PATH);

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

function fixture(){
  return {
    story_id: "story-fx",
    title: "合成测试故事",
    source_ref: "synthetic",
    version: 2,
    mode: "restore",
    arcs: [{ arc_id: "arc-1", title: "卷", chapter_ids: ["ch-1", "ch-2"] }],
    chapters: [
      {
        chapter_id: "ch-1", order: 1, arc_id: "arc-1",
        title: "第一章", objective: "目标一",
        scene_ids: ["sc-1"], required_anchor_ids: [], optional_anchor_ids: [],
        unlock_if: [], checkpoint: "cp-1-start"
      },
      {
        chapter_id: "ch-2", order: 2, arc_id: "arc-1",
        title: "第二章", objective: "目标二",
        scene_ids: ["sc-2"], required_anchor_ids: [], optional_anchor_ids: [],
        unlock_if: [], checkpoint: "cp-2-start"
      }
    ],
    scenes: [
      {
        scene_id: "sc-1", chapter_id: "ch-1", location: "地点一",
        time_window: "白天", allowed_actions: ["观察"], skippable: false, anchor_ids: []
      },
      {
        scene_id: "sc-2", chapter_id: "ch-2", location: "地点二",
        time_window: "夜晚", allowed_actions: ["观察"], skippable: false, anchor_ids: []
      }
    ],
    anchors: []
  };
}
function makeState(overrides){
  const st = STATE.create({
    storyId: "story-fx",
    storyVersion: 2,
    sessionId: "sess-fx",
    chapterId: "ch-1",
    sceneId: "sc-1",
    checkpointId: "cp-1-start",
    time: "清晨",
    location: "地点一"
  });
  st.state_version = 3;
  st.inventory = ["item-1"];
  st.completed_events = ["A1"];
  st.relationships = { "npc-1": { trust: 2 } };
  st.flags = { met: true };
  st.updated_at = 42;
  return Object.assign(st, overrides || {});
}
const story = fixture();
const state = makeState();

/* ---------- 模块形态 / 边界 ---------- */
t("导出 API 与 VERSION", function(){
  assert.strictEqual(typeof CP.VERSION, "number");
  assert.strictEqual(CP.CHECKPOINT_VERSION, 1);
  ["create", "validate", "restore", "add", "latest", "serialize", "parse"]
    .forEach(function(k){ assert.strictEqual(typeof CP[k], "function", "缺少 API: " + k); });
  assert.strictEqual(globalThis.RP_STORYCHECKPOINT, CP);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/Date\.now/.test(src));
  assert.ok(!/(story-fx|ch-1|sc-1|sess-fx|合成测试故事|地点一)/.test(src));
});

t("VM 经典脚本加载挂到 globalThis.RP_STORYCHECKPOINT，缺依赖时安全失败", function(){
  const ctx = { console: console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYCHECKPOINT);
  assert.strictEqual(typeof ctx.RP_STORYCHECKPOINT.create, "function");
  const r = ctx.RP_STORYCHECKPOINT.create(fixture(), makeState());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
  const v = ctx.RP_STORYCHECKPOINT.validate({}, {});
  assert.strictEqual(v.ok, false);
  assert.strictEqual(v.code, "missing_dependency");
  assert.ok(Array.isArray(v.errors));
});

t("fixture 通过 RP_STORY 与 RP_STORYSTATE 校验", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true, json(STORY.validateStory(story)));
  assert.strictEqual(STATE.validateState(state).ok, true, json(STATE.validateState(state)));
});

/* ---------- create ---------- */
t("create 成功生成完整 checkpoint，默认确定性 id 与 created_at=0", function(){
  const sb = json(story), stb = json(state);
  const r = CP.create(story, state);
  assert.strictEqual(r.ok, true, json(r));
  const cp = r.checkpoint;
  assert.deepStrictEqual(Object.keys(cp).sort(), [
    "chapter_id", "created_at", "id", "label", "scene_id",
    "snapshot", "state_version", "story_id", "story_version", "version"
  ]);
  assert.strictEqual(cp.version, 1);
  assert.strictEqual(cp.id, "cp:ch-1:sc-1:3");
  assert.strictEqual(cp.label, "");
  assert.strictEqual(cp.story_id, "story-fx");
  assert.strictEqual(cp.story_version, 2);
  assert.strictEqual(cp.chapter_id, "ch-1");
  assert.strictEqual(cp.scene_id, "sc-1");
  assert.strictEqual(cp.state_version, 3);
  assert.strictEqual(cp.created_at, 0);
  assert.deepStrictEqual(cp.snapshot, STATE.normalizeState(state));
  assert.strictEqual(json(story), sb, "create 修改了 story");
  assert.strictEqual(json(state), stb, "create 修改了 state");
});

t("create 支持 opts.id/label/created_at 且不修改 opts 与全局", function(){
  const opts = { id: "cp-custom", label: "章首", created_at: 1700000000000 };
  const ob = json(opts);
  const keysBefore = Object.keys(globalThis).sort().join("|");
  const r = CP.create(story, state, opts);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.checkpoint.id, "cp-custom");
  assert.strictEqual(r.checkpoint.label, "章首");
  assert.strictEqual(r.checkpoint.created_at, 1700000000000);
  assert.strictEqual(json(opts), ob, "create 修改了 opts");
  assert.strictEqual(Object.keys(globalThis).sort().join("|"), keysBefore, "create 改了全局");
  const r2 = CP.create(story, state, { id: "", created_at: -1 });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.checkpoint.id, "cp:ch-1:sc-1:3");
  assert.strictEqual(r2.checkpoint.created_at, 0);
});

t("create 的 snapshot 与 state 相互独立", function(){
  const st = makeState();
  const r = CP.create(story, st);
  assert.strictEqual(r.ok, true);
  const before = json(r.checkpoint.snapshot);
  st.inventory.push("item-2");
  st.relationships["npc-1"].trust = 99;
  st.flags.extra = true;
  st.completed_events.push("A2");
  assert.strictEqual(json(r.checkpoint.snapshot), before, "state 修改污染了 checkpoint");
  r.checkpoint.snapshot.inventory.push("item-3");
  r.checkpoint.snapshot.relationships["npc-1"].trust = 7;
  assert.strictEqual(st.inventory.indexOf("item-3"), -1, "checkpoint 修改污染了 state");
  assert.strictEqual(st.relationships["npc-1"].trust, 99, "checkpoint 修改污染了 state");
  assert.strictEqual(r.checkpoint.snapshot.inventory.indexOf("item-2"), -1);
});

t("create 校验 Story/State 一致性：story_id 或 version 不一致拒绝", function(){
  const stA = makeState({ story_id: "story-other" });
  const r1 = CP.create(story, stA);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "state_story_mismatch");
  const stB = makeState({ story_version: 9 });
  const r2 = CP.create(story, stB);
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "state_story_mismatch");
});

t("create 非法 Story/State 返回 ok:false 不抛", function(){
  const r1 = CP.create(null, state);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "invalid_story");
  assert.ok(Array.isArray(r1.errors) && r1.errors.length > 0);
  const r2 = CP.create(story, {});
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "invalid_state");
  assert.ok(Array.isArray(r2.errors) && r2.errors.length > 0);
  let threw = false;
  try { CP.create(undefined, undefined, undefined); } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

t("create/validate/restore 在全局依赖缺失时返回 missing_dependency", function(){
  const savedStory = globalThis.RP_STORY;
  const savedState = globalThis.RP_STORYSTATE;
  try {
    delete globalThis.RP_STORY;
    let r = CP.create(story, state);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "missing_dependency");
    r = CP.validate({}, story);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "missing_dependency");
    r = CP.restore({}, story);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "missing_dependency");
    globalThis.RP_STORY = savedStory;
    delete globalThis.RP_STORYSTATE;
    r = CP.create(story, state);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "missing_dependency");
    r = CP.validate({}, story);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "missing_dependency");
    r = CP.restore({}, story);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "missing_dependency");
  } finally {
    globalThis.RP_STORY = savedStory;
    globalThis.RP_STORYSTATE = savedState;
  }
});

/* ---------- validate ---------- */
const baseCp = CP.create(story, state, { label: "章首" }).checkpoint;

t("validate 合法 checkpoint 通过且不修改输入", function(){
  const cb = json(baseCp), sb = json(story);
  const opts = { requireChapter: "ch-1", requireScene: "sc-1" };
  const r = CP.validate(baseCp, story, opts);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.errors.length, 0);
  assert.strictEqual(json(baseCp), cb, "validate 修改了 checkpoint");
  assert.strictEqual(json(story), sb, "validate 修改了 story");
});

t("validate 拒绝非对象/坏结构/缺失字段/危险键", function(){
  assert.strictEqual(CP.validate(null, story).ok, false);
  assert.strictEqual(CP.validate(null, story).code, "invalid_checkpoint");
  assert.strictEqual(CP.validate([], story).ok, false);
  const bad1 = clone(baseCp); delete bad1.id;
  const r1 = CP.validate(bad1, story);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "invalid_checkpoint");
  assert.ok(r1.errors.some(e => e.path === "id"));
  const bad2 = clone(baseCp); bad2.chapter_id = "";
  assert.strictEqual(CP.validate(bad2, story).ok, false);
  const bad3 = clone(baseCp); bad3.snapshot = "not-an-object";
  const r3 = CP.validate(bad3, story);
  assert.strictEqual(r3.ok, false);
  assert.ok(r3.errors.some(e => e.code === "invalid_snapshot"));
  const bad4 = clone(baseCp); delete bad4.snapshot;
  const r4 = CP.validate(bad4, story);
  assert.strictEqual(r4.ok, false);
  assert.ok(r4.errors.some(e => e.code === "invalid_snapshot"));
  const bad5 = clone(baseCp);
  Object.defineProperty(bad5, "__proto__", {
    value: { polluted: true }, enumerable: true, configurable: true, writable: true
  });
  const r5 = CP.validate(bad5, story);
  assert.strictEqual(r5.ok, false);
  assert.ok(r5.errors.some(e => e.code === "invalid_checkpoint"));
  assert.strictEqual(({}).polluted, undefined);
});

t("validate 拒绝错误 checkpoint version / story_id / story_version", function(){
  const v = clone(baseCp); v.version = 2;
  const rv = CP.validate(v, story);
  assert.strictEqual(rv.ok, false);
  assert.strictEqual(rv.code, "invalid_checkpoint_version");
  const a = clone(baseCp);
  a.story_id = "story-other";
  a.snapshot.story_id = "story-other";
  const ra = CP.validate(a, story);
  assert.strictEqual(ra.ok, false);
  assert.strictEqual(ra.code, "story_mismatch");
  const b = clone(baseCp);
  b.story_version = 9;
  b.snapshot.story_version = 9;
  const rb = CP.validate(b, story);
  assert.strictEqual(rb.ok, false);
  assert.strictEqual(rb.code, "story_version_mismatch");
  assert.strictEqual(CP.validate(baseCp, { title: "坏故事" }).code, "invalid_story");
});

t("validate 拒绝未知章、场景归属错误与坏 snapshot", function(){
  const ch = clone(baseCp);
  ch.chapter_id = "ch-404";
  ch.snapshot.chapter_id = "ch-404";
  const rch = CP.validate(ch, story);
  assert.strictEqual(rch.ok, false);
  assert.strictEqual(rch.code, "unknown_chapter");
  assert.ok(rch.errors.some(e => e.code === "unknown_chapter"));

  const sc = clone(baseCp);
  sc.scene_id = "sc-2";
  sc.snapshot.scene_id = "sc-2";
  const rsc = CP.validate(sc, story);
  assert.strictEqual(rsc.ok, false);
  assert.strictEqual(rsc.code, "scene_chapter_mismatch");

  const snap = clone(baseCp);
  delete snap.snapshot.flags;
  const rsnap = CP.validate(snap, story);
  assert.strictEqual(rsnap.ok, false);
  assert.strictEqual(rsnap.code, "invalid_snapshot");

  const mismatch = clone(baseCp);
  mismatch.snapshot.state_version = 99;
  const rmm = CP.validate(mismatch, story);
  assert.strictEqual(rmm.ok, false);
  assert.strictEqual(rmm.code, "invalid_snapshot");
});

t("validate 的 requireChapter/requireScene 匹配与不匹配", function(){
  assert.strictEqual(CP.validate(baseCp, story, { requireChapter: "ch-1" }).ok, true);
  assert.strictEqual(CP.validate(baseCp, story, { requireScene: "sc-1" }).ok, true);
  const rc = CP.validate(baseCp, story, { requireChapter: "ch-2" });
  assert.strictEqual(rc.ok, false);
  assert.strictEqual(rc.code, "chapter_mismatch");
  const rs = CP.validate(baseCp, story, { requireScene: "sc-2" });
  assert.strictEqual(rs.ok, false);
  assert.strictEqual(rs.code, "scene_mismatch");
  const both = CP.validate(baseCp, story, { requireChapter: "ch-2", requireScene: "sc-2" });
  assert.strictEqual(both.ok, false);
  assert.ok(both.errors.some(e => e.code === "chapter_mismatch"));
  assert.ok(both.errors.some(e => e.code === "scene_mismatch"));
});

/* ---------- restore ---------- */
t("restore 成功返回与 state 等价且独立的副本，不修改入参", function(){
  const cb = json(baseCp), sb = json(story);
  const r = CP.restore(baseCp, story);
  assert.strictEqual(r.ok, true, json(r));
  assert.deepStrictEqual(r.state, STATE.normalizeState(state));
  assert.strictEqual(json(baseCp), cb, "restore 修改了 checkpoint");
  assert.strictEqual(json(story), sb, "restore 修改了 story");
  const rb = json(r.state);
  r.state.inventory.push("mutated");
  r.state.relationships["npc-1"].trust = 777;
  r.state.flags.changed = true;
  assert.notStrictEqual(json(r.state), rb);
  assert.deepStrictEqual(baseCp.snapshot, STATE.normalizeState(state));
  assert.strictEqual(json(baseCp), cb, "修改恢复结果污染了 checkpoint");
});

t("restore 拒绝错误 Story / 版本", function(){
  const storyB = clone(story); storyB.story_id = "story-other";
  const r1 = CP.restore(baseCp, storyB);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "story_mismatch");
  assert.strictEqual(r1.state, undefined);

  const storyV = clone(story); storyV.version = 9;
  const r2 = CP.restore(baseCp, storyV);
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "story_version_mismatch");
  assert.strictEqual(r2.state, undefined);

  const badStory = { title: "坏故事" };
  const r3 = CP.restore(baseCp, badStory);
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, "invalid_story");
  assert.strictEqual(r3.state, undefined);
});

t("restore 校验 sessionId：匹配通过，不匹配拒绝", function(){
  const ok = CP.restore(baseCp, story, { sessionId: "sess-fx" });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.state.session_id, "sess-fx");
  const bad = CP.restore(baseCp, story, { sessionId: "sess-other" });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, "session_mismatch");
  assert.strictEqual(bad.state, undefined);
});

t("restore 对非法 snapshot 或 restore 返回非法值返回 invalid_snapshot", function(){
  const bad = clone(baseCp);
  delete bad.snapshot.flags;
  const r1 = CP.restore(bad, story);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "invalid_snapshot");
  assert.strictEqual(r1.state, undefined);

  const origRestore = STATE.restore;
  try {
    STATE.restore = function(){ return null; };
    const r2 = CP.restore(baseCp, story);
    assert.strictEqual(r2.ok, false);
    assert.strictEqual(r2.code, "invalid_snapshot");
    STATE.restore = function(){ return { v: 1 }; };
    const r3 = CP.restore(baseCp, story);
    assert.strictEqual(r3.ok, false);
    assert.strictEqual(r3.code, "invalid_snapshot");
  } finally {
    STATE.restore = origRestore;
  }
});

/* ---------- add / latest ---------- */
const cpV1 = { id: "cp-a", state_version: 1, created_at: 10 };
const cpV2 = { id: "cp-b", state_version: 2, created_at: 20 };
const cpV3 = { id: "cp-c", state_version: 3, created_at: 30 };

t("add 返回新数组、去重、按 state_version 降序且不改原数组", function(){
  const list = [cpV1, cpV2];
  const before = json(list);
  const out = CP.add(list, cpV2);
  assert.strictEqual(json(list), before, "add 修改了原数组");
  assert.notStrictEqual(out, list);
  assert.strictEqual(out.length, 2);
  assert.deepStrictEqual(out.map(c => c.id), ["cp-b", "cp-a"]);
  assert.deepStrictEqual(out[1], cpV1);
  assert.notStrictEqual(out[1], cpV1, "add 应返回条目副本");

  const sameIdOld = { id: "cp-x", state_version: 1, created_at: 1 };
  const sameIdNew = { id: "cp-x", state_version: 4, created_at: 2 };
  const replaced = CP.add([sameIdOld], sameIdNew);
  assert.strictEqual(replaced.length, 1);
  assert.strictEqual(replaced[0].id, "cp-x");
  assert.strictEqual(replaced[0].state_version, 4);

  const ignoredOld = CP.add([sameIdNew], sameIdOld);
  assert.strictEqual(ignoredOld.length, 1);
  assert.strictEqual(ignoredOld[0].state_version, 4);

  const sameVerA = { id: "ver-a", state_version: 5, created_at: 1 };
  const sameVerB = { id: "ver-b", state_version: 5, created_at: 2 };
  const dedupVer = CP.add([sameVerA], sameVerB);
  assert.strictEqual(dedupVer.length, 1);
  assert.strictEqual(dedupVer[0].id, "ver-b");
});

t("add 遵守 max 上限并保留最新条目，非法 max/输入不抛", function(){
  const capped = CP.add([cpV1, cpV2, cpV3], null, 2);
  assert.strictEqual(capped.length, 2);
  assert.deepStrictEqual(capped.map(c => c.state_version), [3, 2]);
  assert.deepStrictEqual(CP.add([cpV1], cpV2, 0), []);
  assert.strictEqual(CP.add([cpV1, cpV2, cpV3], null, "bad").length, 3);

  const many = [];
  for(let i = 1; i <= 25; i++){
    many.push({ id: "cp-" + i, state_version: i, created_at: i });
  }
  const def = CP.add(many, null);
  assert.strictEqual(def.length, CP.DEFAULT_MAX);
  assert.strictEqual(def[0].state_version, 25);
  assert.strictEqual(def[def.length - 1].state_version, 6);

  let threw = false;
  try {
    assert.deepStrictEqual(CP.add(null, null), []);
    assert.strictEqual(CP.add("bad", null).length, 0);
    assert.deepStrictEqual(CP.add([{}, null, "x"], null), []);
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

t("latest 选择最高 state_version 或指定 id，不修改入参", function(){
  const list = [cpV1, cpV3, cpV2];
  const before = json(list);
  const top = CP.latest(list);
  assert.ok(top);
  assert.strictEqual(top.id, "cp-c");
  assert.strictEqual(top.state_version, 3);
  const byId = CP.latest(list, { id: "cp-a" });
  assert.ok(byId);
  assert.strictEqual(byId.id, "cp-a");
  assert.strictEqual(CP.latest(list, { id: "missing" }), null);
  assert.strictEqual(json(list), before, "latest 修改了入参");
  assert.notStrictEqual(byId, cpV1, "latest 应返回条目副本");

  const tieA = { id: "tie-a", state_version: 7, created_at: 1 };
  const tieB = { id: "tie-b", state_version: 7, created_at: 5 };
  assert.strictEqual(CP.latest([tieA, tieB]).id, "tie-b");
  assert.strictEqual(CP.latest([tieB, tieA]).id, "tie-b");
  assert.strictEqual(CP.latest(null), null);
  assert.strictEqual(CP.latest([]), null);
  assert.strictEqual(CP.latest([{}, null, "x"]), null);
});

/* ---------- serialize / parse ---------- */
t("serialize/parse JSON 往返，非法输入不抛", function(){
  const text = CP.serialize(baseCp);
  assert.strictEqual(typeof text, "string");
  const parsed = CP.parse(text);
  assert.deepStrictEqual(parsed, baseCp);
  assert.strictEqual(CP.parse("not-json"), null);
  assert.strictEqual(CP.parse(""), null);
  assert.strictEqual(CP.parse(null), null);
  assert.strictEqual(CP.parse("[]"), null);
  assert.strictEqual(CP.parse("123"), null);
  assert.strictEqual(CP.serialize(null), null);
  assert.strictEqual(CP.serialize("x"), null);
  const cyclic = { id: "cycle" };
  cyclic.self = cyclic;
  assert.strictEqual(CP.serialize(cyclic), null);
  const proto = CP.parse('{"id":"x","__proto__":{"polluted":true}}');
  assert.ok(proto);
  assert.ok(!hasOwn(proto, "__proto__"));
  assert.strictEqual(({}).polluted, undefined);
});

console.log("storycheckpoint: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
