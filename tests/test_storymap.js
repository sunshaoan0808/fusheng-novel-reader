/* P1-10 · StoryMap 章节地图纯视图模型回归
 * 直接运行：node tests/test_storymap.js
 * 覆盖：模块形态与静态边界、缺失依赖/坏入参不抛、初始章节地图与锁定无剧透、
 * 完成/推进后状态切换与 percent、current/summary/nextChapter/progressFor、
 * revealLockedTitles/revealObjective/revealAnchors 选项、order 排序、引擎缺失回退、
 * 入参只读与输出副本隔离。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storymap.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const ENGINE = require(path.join(ROOT, "www", "rp", "storyengine.js"));
const MAP = require(MODULE_PATH);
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
const clone = v => JSON.parse(JSON.stringify(v));

function fixture(){
  const chapters = [], scenes = [], anchors = [];
  for(let i = 1; i <= 3; i++){
    const ch = `ch-${i}`, sc = `sc-${i}`, a = `A${i}`, m = `M${i}`, role = `role-${i}`;
    chapters.push({
      chapter_id: ch, order: i, arc_id: "arc-1",
      title: `第${i}章`, objective: `目标${i}`,
      scene_ids: [sc], required_anchor_ids: [a, m],
      optional_anchor_ids: [], unlock_if: [],
      checkpoint: `checkpoint-${i}`
    });
    scenes.push({
      scene_id: sc, chapter_id: ch, location: `地点${i}`,
      time_window: "白天", allowed_actions: ["观察"], skippable: false,
      anchor_ids: [a, m]
    });
    anchors.push({
      event_id: a, type: "fixed", required: true, chapter_id: ch,
      predecessors: [], fixed_facts: [`事实${i}`],
      required_player_roles: [], completion_predicate: "event-observed",
      recovery_policy: []
    });
    anchors.push({
      event_id: m, type: "mandatory_participation", required: true,
      chapter_id: ch, predecessors: [a], fixed_facts: [],
      required_player_roles: [role], completion_predicate: "player-contributed",
      recovery_policy: []
    });
  }
  return {
    story_id: "story-fx", title: "合成测试故事", source_ref: "synthetic",
    version: 2, mode: "restore",
    arcs: [{ arc_id: "arc-1", title: "卷", chapter_ids: ["ch-1", "ch-2", "ch-3"] }],
    chapters, scenes, anchors
  };
}
function deltaFor(i){
  return {
    completedEvents: [`A${i}`, `M${i}`],
    anchorsCompleted: [`A${i}`, `M${i}`],
    playerContributions: [{ event_id: `M${i}`, role: `role-${i}`, contributed: true }]
  };
}
function completeAndAdvance(story, state, i, tag){
  const r = ENGINE.proposeTurn(story, state, {
    turnId: `${tag}-complete-${i}`,
    baseVersion: state.state_version,
    text: "玩家完成了本章行动。",
    proposedDelta: deltaFor(i)
  });
  assert.strictEqual(r.ok, true, "proposeTurn 失败: " + json(r));
  const a = ENGINE.advanceChapter(story, r.state, { turnId: `${tag}-advance-${i}` });
  assert.strictEqual(a.ok, true, "advanceChapter 失败: " + json(a));
  return { completedState: r.state, advancedState: a.state };
}
function byId(map, id){
  return map.chapters.find(c => c.chapter_id === id);
}

/* ---------- 模块形态 / 静态边界 ---------- */
t("导出 API 与 VERSION，并挂到 globalThis.RP_STORYMAP", function(){
  assert.strictEqual(typeof MAP.VERSION, "number");
  ["build", "current", "summary", "nextChapter", "progressFor"]
    .forEach(k => assert.strictEqual(typeof MAP[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_STORYMAP, MAP);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(story-fx|ch-1|A1|M1|合成测试故事|role-1)/.test(src));
});

t("VM 经典脚本加载挂到 globalThis.RP_STORYMAP，缺依赖返回 missing_dependency 不抛", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYMAP && typeof ctx.RP_STORYMAP.build === "function");
  let threw = false, r = null;
  try { r = ctx.RP_STORYMAP.build(fixture(), {}); } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  assert.strictEqual(ctx.RP_STORYMAP.current(fixture(), {}), null);
});

t("VM 只有 RP_STORY 和 RP_STORYSTATE（无引擎）时按前章完成回退解锁", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  ctx.RP_STORY = STORY;
  ctx.RP_STORYSTATE = STATE;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const story = fixture();
  const init = ENGINE.init(story, { sessionId: "sess-vm" });
  assert.strictEqual(init.ok, true);
  const r0 = ctx.RP_STORYMAP.build(story, init.state);
  assert.strictEqual(r0.ok, true, json(r0));
  assert.strictEqual(byId(r0, "ch-1").status, "current");
  assert.strictEqual(byId(r0, "ch-2").locked, true);
  const c1 = ENGINE.proposeTurn(story, init.state, {
    turnId: "vm-complete-1", baseVersion: init.state.state_version,
    proposedDelta: deltaFor(1)
  });
  assert.strictEqual(c1.ok, true, json(c1));
  const r1 = ctx.RP_STORYMAP.build(story, c1.state);
  assert.strictEqual(r1.ok, true, json(r1));
  assert.strictEqual(byId(r1, "ch-1").complete, true);
  assert.strictEqual(byId(r1, "ch-2").locked, false);
  assert.strictEqual(byId(r1, "ch-2").status, "available");
  assert.strictEqual(byId(r1, "ch-3").locked, true);
});

/* ---------- 初始状态 ---------- */
const story = fixture();
let st0;
t("fixture 合法并通过 RP_STORY/STATE/ENGINE 初始化", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true);
  const init = ENGINE.init(story, { sessionId: "sess-fx" });
  assert.strictEqual(init.ok, true, json(init));
  assert.strictEqual(STATE.validateState(init.state).ok, true);
  st0 = init.state;
});

t("初始 build：ch-1 current，ch-2/ch-3 locked，summary 正确", function(){
  const r = MAP.build(story, st0);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.story_id, "story-fx");
  assert.strictEqual(r.version, 2);
  assert.ok(Array.isArray(r.chapters) && r.chapters.length === 3);
  assert.ok(Array.isArray(r.arcs) && r.arcs.length === 1);
  assert.strictEqual(byId(r, "ch-1").locked, false);
  assert.strictEqual(byId(r, "ch-1").status, "current");
  assert.strictEqual(byId(r, "ch-1").current, true);
  assert.strictEqual(byId(r, "ch-1").complete, false);
  assert.strictEqual(byId(r, "ch-1").title, "第1章");
  assert.strictEqual(byId(r, "ch-1").objective, "目标1");
  assert.deepStrictEqual(byId(r, "ch-1").progress, { completed: 0, required: 2, total: 2 });
  assert.strictEqual(byId(r, "ch-2").locked, true);
  assert.strictEqual(byId(r, "ch-2").status, "locked");
  assert.strictEqual(byId(r, "ch-3").locked, true);
  assert.strictEqual(byId(r, "ch-3").status, "locked");
  assert.deepStrictEqual(r.summary, {
    total: 3, complete: 0, unlocked: 1, current: 1, percent: 0
  });
  assert.deepStrictEqual(MAP.summary(story, st0), {
    total: 3, complete: 0, unlocked: 1, currentChapterId: "ch-1", percent: 0
  });
});

t("locked 章节只返回最小字段，无 objective/anchors/events/scenes/progress/title", function(){
  const r = MAP.build(story, st0);
  for(const id of ["ch-2", "ch-3"]){
    const v = byId(r, id);
    assert.deepStrictEqual(Object.keys(v).sort(), ["chapter_id", "locked", "order", "status"]);
    assert.strictEqual(v.locked, true);
    assert.strictEqual(v.status, "locked");
    const s = json(v);
    assert.ok(!s.includes("目标"));
    assert.ok(!s.includes("第2章") && !s.includes("第3章"));
    assert.ok(!s.includes("A2") && !s.includes("M2") && !s.includes("A3") && !s.includes("M3"));
    assert.ok(!s.includes("sc-2") && !s.includes("sc-3"));
    ["objective", "anchors", "events", "scenes", "progress", "title"]
      .forEach(k => assert.strictEqual(Object.prototype.hasOwnProperty.call(v, k), false, "锁定章不应含 " + k));
  }
});

t("revealLockedTitles/revealObjective/revealAnchors 按选项放行且仍不泄露锁定章内部", function(){
  const r = MAP.build(story, st0, {
    revealLockedTitles: true, revealObjective: false, revealAnchors: true
  });
  const locked = byId(r, "ch-2");
  assert.deepStrictEqual(Object.keys(locked).sort(), ["chapter_id", "locked", "order", "status", "title"]);
  assert.strictEqual(locked.title, "第2章");
  const cur = byId(r, "ch-1");
  assert.strictEqual(Object.prototype.hasOwnProperty.call(cur, "objective"), false);
  assert.deepStrictEqual(cur.anchors, ["A1", "M1"]);
  const hidden = MAP.build(story, st0);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(byId(hidden, "ch-1"), "anchors"), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(byId(hidden, "ch-2"), "title"), false);
});

t("current/nextChapter 初始与非法输入行为正确", function(){
  const cur = MAP.current(story, st0);
  assert.strictEqual(cur && cur.chapter_id, "ch-1");
  assert.strictEqual(cur.status, "current");
  assert.deepStrictEqual(MAP.nextChapter(story, st0), { chapter_id: "ch-2", order: 2 });
  const next = MAP.nextChapter(story, st0);
  assert.deepStrictEqual(Object.keys(next).sort(), ["chapter_id", "order"]);
  assert.strictEqual(MAP.current(null, st0), null);
  assert.strictEqual(MAP.nextChapter(story, null), null);
});

t("progressFor：已解锁章给必选锚点计数，锁定章拒绝且不泄露锚点", function(){
  assert.deepStrictEqual(MAP.progressFor(story, st0, "ch-1"), {
    completed: 0, required: 2, total: 2
  });
  const a = MAP.progressFor(story, st0, "ch-1", { revealAnchors: true });
  assert.deepStrictEqual(a, { completed: 0, required: 2, total: 2, anchors: ["A1", "M1"] });
  const l = MAP.progressFor(story, st0, "ch-2", { revealAnchors: true });
  assert.strictEqual(l.ok, false);
  assert.strictEqual(l.code, "locked");
  assert.strictEqual(l.locked, true);
  assert.strictEqual(l.completed, 0);
  assert.strictEqual(l.required, 0);
  assert.strictEqual(l.total, 0);
  assert.ok(!json(l).includes("A2") && !json(l).includes("M2"));
  const u = MAP.progressFor(story, st0, "ch-404");
  assert.strictEqual(u.ok, false);
  assert.strictEqual(u.code, "unknown_chapter");
});

t("完成 ch-1 后：ch-1 complete/current，ch-2 unlocked，ch-3 locked，percent=33", function(){
  const r = ENGINE.proposeTurn(story, st0, {
    turnId: "fx-complete-1", baseVersion: st0.state_version,
    proposedDelta: deltaFor(1)
  });
  assert.strictEqual(r.ok, true, json(r));
  const st1 = r.state;
  const m = MAP.build(story, st1);
  assert.strictEqual(m.ok, true, json(m));
  const c1 = byId(m, "ch-1"), c2 = byId(m, "ch-2"), c3 = byId(m, "ch-3");
  assert.strictEqual(c1.current, true);
  assert.strictEqual(c1.complete, true);
  assert.strictEqual(c1.status, "current");
  assert.deepStrictEqual(c1.progress, { completed: 2, required: 2, total: 2 });
  assert.strictEqual(c2.locked, false);
  assert.strictEqual(c2.current, false);
  assert.strictEqual(c2.complete, false);
  assert.strictEqual(c2.status, "available");
  assert.deepStrictEqual(c2.progress, { completed: 0, required: 2, total: 2 });
  assert.strictEqual(c3.locked, true);
  assert.strictEqual(c3.status, "locked");
  assert.deepStrictEqual(m.summary, {
    total: 3, complete: 1, unlocked: 2, current: 1, percent: 33
  });
  assert.strictEqual(MAP.progressFor(story, st1, "ch-1").completed, 2);
  assert.deepStrictEqual(MAP.nextChapter(story, st1), { chapter_id: "ch-2", order: 2 });
});

t("advance 到 ch-2：ch-1 complete，ch-2 current，current/nextChapter/summary 正确", function(){
  const r = ENGINE.proposeTurn(story, st0, {
    turnId: "fx-complete-1b", baseVersion: st0.state_version,
    proposedDelta: deltaFor(1)
  });
  assert.strictEqual(r.ok, true, json(r));
  const a = ENGINE.advanceChapter(story, r.state, { turnId: "fx-advance-1" });
  assert.strictEqual(a.ok, true, json(a));
  const st2 = a.state;
  const m = MAP.build(story, st2);
  const c1 = byId(m, "ch-1"), c2 = byId(m, "ch-2"), c3 = byId(m, "ch-3");
  assert.strictEqual(c1.current, false);
  assert.strictEqual(c1.complete, true);
  assert.strictEqual(c1.status, "complete");
  assert.strictEqual(c2.current, true);
  assert.strictEqual(c2.complete, false);
  assert.strictEqual(c2.status, "current");
  assert.strictEqual(c3.locked, true);
  assert.deepStrictEqual(m.summary, {
    total: 3, complete: 1, unlocked: 2, current: 1, percent: 33
  });
  assert.deepStrictEqual(MAP.summary(story, st2), {
    total: 3, complete: 1, unlocked: 2, currentChapterId: "ch-2", percent: 33
  });
  assert.strictEqual(MAP.current(story, st2).chapter_id, "ch-2");
  assert.deepStrictEqual(MAP.nextChapter(story, st2), { chapter_id: "ch-3", order: 3 });
});

t("完成 ch-2 并推进到 ch-3：percent=67；完成 ch-3 后 percent=100 且 current 优先", function(){
  const step1 = completeAndAdvance(story, st0, 1, "fx");
  const step2 = completeAndAdvance(story, step1.advancedState, 2, "fx");
  const st3 = step2.advancedState;
  const m = MAP.build(story, st3);
  assert.strictEqual(byId(m, "ch-1").status, "complete");
  assert.strictEqual(byId(m, "ch-2").status, "complete");
  assert.strictEqual(byId(m, "ch-3").status, "current");
  assert.strictEqual(byId(m, "ch-3").locked, false);
  assert.deepStrictEqual(m.summary, {
    total: 3, complete: 2, unlocked: 3, current: 1, percent: 67
  });
  assert.deepStrictEqual(MAP.summary(story, st3), {
    total: 3, complete: 2, unlocked: 3, currentChapterId: "ch-3", percent: 67
  });
  assert.strictEqual(MAP.nextChapter(story, st3), null);
  assert.deepStrictEqual(MAP.progressFor(story, st3, "ch-3"), {
    completed: 0, required: 2, total: 2
  });

  const done3 = ENGINE.proposeTurn(story, st3, {
    turnId: "fx-complete-3", baseVersion: st3.state_version,
    proposedDelta: deltaFor(3)
  });
  assert.strictEqual(done3.ok, true, json(done3));
  const mEnd = MAP.build(story, done3.state);
  const c3 = byId(mEnd, "ch-3");
  assert.strictEqual(c3.current, true);
  assert.strictEqual(c3.complete, true);
  assert.strictEqual(c3.status, "current");
  assert.deepStrictEqual(c3.progress, { completed: 2, required: 2, total: 2 });
  assert.deepStrictEqual(mEnd.summary, {
    total: 3, complete: 3, unlocked: 3, current: 1, percent: 100
  });
  assert.strictEqual(MAP.nextChapter(story, done3.state), null);
});

t("章节数组乱序时按 order 升序生成视图，锁定按排序后的前章判定", function(){
  const s = clone(story);
  s.chapters = [s.chapters[2], s.chapters[0], s.chapters[1]];
  assert.strictEqual(STORY.validateStory(s).ok, true);
  const m = MAP.build(s, st0);
  assert.strictEqual(m.ok, true, json(m));
  assert.deepStrictEqual(m.chapters.map(c => c.chapter_id), ["ch-1", "ch-2", "ch-3"]);
  assert.strictEqual(m.chapters[0].status, "current");
  assert.strictEqual(m.chapters[1].locked, true);
  assert.strictEqual(m.chapters[2].locked, true);
});

t("build/current/summary/nextChapter/progressFor 不修改入参，输出修改不影响再次构建", function(){
  const bStory = json(story), bState = json(st0);
  const r = MAP.build(story, st0, { revealLockedTitles: true, revealAnchors: true });
  assert.strictEqual(json(story), bStory, "build 修改了 story");
  assert.strictEqual(json(st0), bState, "build 修改了 state");
  MAP.current(story, st0);
  MAP.summary(story, st0);
  MAP.nextChapter(story, st0);
  MAP.progressFor(story, st0, "ch-1", { revealAnchors: true });
  assert.strictEqual(json(story), bStory);
  assert.strictEqual(json(st0), bState);
  r.chapters[0].title = "被篡改";
  r.chapters[0].progress.completed = 99;
  r.chapters[0].anchors.push("GHOST");
  r.summary.percent = 77;
  const again = MAP.build(story, st0);
  assert.strictEqual(again.chapters[0].title, "第1章");
  assert.strictEqual(again.chapters[0].progress.completed, 0);
  assert.strictEqual(again.summary.percent, 0);
  assert.strictEqual(json(story), bStory);
  assert.strictEqual(json(st0), bState);
});

t("坏 story / 坏 state / 空输入不抛且返回明确错误", function(){
  let threw = false;
  const cases = [];
  try {
    cases.push(MAP.build(null, st0));
    cases.push(MAP.build({ title: "缺 ID" }, st0));
    cases.push(MAP.build(story, null));
    cases.push(MAP.build(story, { v: 1 }));
    cases.push(MAP.build(story, { chapter_id: "ch-1" }));
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(cases[0].ok, false);
  assert.strictEqual(cases[0].code, "invalid_story");
  assert.ok(cases[0].errors.length > 0);
  assert.strictEqual(cases[1].ok, false);
  assert.strictEqual(cases[1].code, "invalid_story");
  assert.strictEqual(cases[2].ok, false);
  assert.strictEqual(cases[2].code, "invalid_state");
  assert.strictEqual(cases[3].ok, false);
  assert.strictEqual(cases[3].code, "invalid_state");
  assert.strictEqual(cases[4].ok, false);
  assert.strictEqual(cases[4].code, "invalid_state");

  const sBad = MAP.summary(null, st0);
  assert.strictEqual(sBad.ok, false);
  assert.strictEqual(sBad.code, "invalid_story");
  assert.strictEqual(MAP.current(null, st0), null);
  assert.strictEqual(MAP.nextChapter(story, null), null);
  const pBad = MAP.progressFor(story, null, "ch-1");
  assert.strictEqual(pBad.ok, false);
  assert.strictEqual(pBad.code, "invalid_state");
});

t("坏 story/state 不污染原对象，progressFor 未知章节与锁定章拒绝", function(){
  const badStory = { title: "缺 ID" };
  const badState = { v: 1 };
  const bs = json(badStory), bt = json(badState);
  MAP.build(badStory, badState);
  assert.strictEqual(json(badStory), bs);
  assert.strictEqual(json(badState), bt);
  const p = MAP.progressFor(story, st0, "ch-404");
  assert.strictEqual(p.ok, false);
  assert.strictEqual(p.code, "unknown_chapter");
  const l = MAP.progressFor(story, st0, "ch-3");
  assert.strictEqual(l.ok, false);
  assert.strictEqual(l.code, "locked");
});

console.log(`storymap: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
