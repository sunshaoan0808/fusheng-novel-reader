/* P1-15 · Story 场景时间/期限适配器纯模块回归
 * 直接运行：node tests/test_storyworld.js
 * 覆盖：模块形态与静态边界、依赖缺失/坏入参不抛、sceneInfo 当前信息与无剧透、
 * 未知章/场景拒绝、opts 指定章/场景、allowedActions/isActionAllowed 精确与空白、
 * deadline 有/无 deadline_turns、used 传入/来自 state、remaining/expired 边界、
 * advanceTime HH:MM 推进与拒绝、summary 安全摘要、输入只读与输出副本隔离。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storyworld.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const WORLD = require(MODULE_PATH);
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

/* 合成两章 fixture：不引用真实作品、人物或地名。 */
function fixture(){
  return {
    story_id: "story-world-fx",
    title: "合成世界故事",
    source_ref: "synthetic",
    version: 1,
    mode: "restore",
    arcs: [{
      arc_id: "arc-1", title: "测试卷", chapter_ids: ["ch-a", "ch-b"]
    }],
    chapters: [
      {
        chapter_id: "ch-a", order: 1, arc_id: "arc-1",
        title: "首章标题", objective: "首章目标",
        cost: "首章代价", opponent: "首章对手",
        deadline: "天亮前", deadline_turns: 3,
        end_hook: "首章钩子", next_question: "首章问题",
        scene_ids: ["sc-a1", "sc-a2"],
        required_anchor_ids: ["A1"], optional_anchor_ids: [],
        unlock_if: [], checkpoint: "cp-a"
      },
      {
        chapter_id: "ch-b", order: 2, arc_id: "arc-1",
        title: "次章标题", objective: "次章目标",
        cost: "次章代价", opponent: "次章对手",
        deadline: "日落后", deadline_turns: 5,
        end_hook: "次章钩子", next_question: "次章问题",
        scene_ids: ["sc-b1"],
        required_anchor_ids: ["B1"], optional_anchor_ids: [],
        unlock_if: [], checkpoint: "cp-b"
      }
    ],
    scenes: [
      {
        scene_id: "sc-a1", chapter_id: "ch-a", location: "旧码头",
        time_window: "清晨", allowed_actions: ["观察", "询问", "Look"],
        skippable: false, anchor_ids: ["A1"]
      },
      {
        scene_id: "sc-a2", chapter_id: "ch-a", location: "暗室",
        time_window: "深夜", allowed_actions: ["躲藏"],
        skippable: true, anchor_ids: []
      },
      {
        scene_id: "sc-b1", chapter_id: "ch-b", location: "远山",
        time_window: "黄昏", allowed_actions: ["赶路"],
        skippable: false, anchor_ids: ["B1"]
      }
    ],
    anchors: [
      {
        event_id: "A1", type: "fixed", required: true, chapter_id: "ch-a",
        predecessors: [], fixed_facts: ["事实甲"],
        required_player_roles: [], completion_predicate: "done-a1",
        recovery_policy: []
      },
      {
        event_id: "B1", type: "fixed", required: true, chapter_id: "ch-b",
        predecessors: ["A1"], fixed_facts: ["事实乙"],
        required_player_roles: [], completion_predicate: "done-b1",
        recovery_policy: []
      }
    ]
  };
}
function baseState(overrides){
  const st = STATE.create({
    storyId: "story-world-fx", storyVersion: 1, sessionId: "sess-world",
    chapterId: "ch-a", sceneId: "sc-a1", checkpointId: "cp-a",
    time: "08:00", location: "旧码头"
  });
  if(overrides){
    Object.keys(overrides).forEach(k => { st[k] = overrides[k]; });
  }
  return st;
}
function turnEntry(n){
  return {
    turn_id: "turn-" + n, version: n, text: "行动记录",
    event_evidence: [], delta_keys: []
  };
}
const story = fixture();
const st0 = baseState();

/* ---------- 模块形态 / 静态边界 ---------- */
t("导出 API 与 VERSION，并挂到 globalThis.RP_STORYWORLD", function(){
  assert.strictEqual(typeof WORLD.VERSION, "number");
  ["sceneInfo", "allowedActions", "isActionAllowed", "deadline",
   "advanceTime", "summary"]
    .forEach(k => assert.strictEqual(typeof WORLD[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_STORYWORLD, WORLD);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(story-world-fx|ch-a|ch-b|sc-a1|sc-a2|sc-b1|A1|B1|首章标题|次章标题|旧码头|远山|合成世界故事)/.test(src));
});

t("VM 经典脚本挂到 globalThis，缺依赖返回 missing_dependency 不抛", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYWORLD && typeof ctx.RP_STORYWORLD.sceneInfo === "function");
  let threw = false, r = null, d = null, s = null;
  try {
    r = ctx.RP_STORYWORLD.sceneInfo(fixture(), baseState());
    d = ctx.RP_STORYWORLD.deadline(fixture(), baseState());
    s = ctx.RP_STORYWORLD.summary(fixture(), baseState());
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  assert.strictEqual(d.ok, false);
  assert.strictEqual(d.code, "missing_dependency");
  assert.strictEqual(s.ok, false);
  assert.strictEqual(s.code, "missing_dependency");
  const emptyActions = ctx.RP_STORYWORLD.allowedActions(fixture(), baseState());
  assert.strictEqual(Array.isArray(emptyActions), true);
  assert.strictEqual(emptyActions.length, 0);
  assert.strictEqual(ctx.RP_STORYWORLD.isActionAllowed(fixture(), baseState(), "观察"), false);
});

t("VM 仅有 Story 或缺少 State normalize 时返回 missing_dependency", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  ctx.RP_STORY = STORY;
  ctx.RP_STORYSTATE = { validateState: STATE.validateState };
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const r = ctx.RP_STORYWORLD.sceneInfo(fixture(), baseState());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
});

t("VM 提供 RP_STORY/RP_STORYSTATE 即可返回当前信息", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  ctx.RP_STORY = STORY;
  ctx.RP_STORYSTATE = STATE;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const r = ctx.RP_STORYWORLD.sceneInfo(fixture(), baseState());
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-a");
  assert.strictEqual(r.scene_id, "sc-a1");
});

/* ---------- fixture ---------- */
t("fixture 合法且初始 state 通过校验", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true,
    json(STORY.validateStory(story)));
  assert.strictEqual(STATE.validateState(st0).ok, true,
    json(STATE.validateState(st0)));
});

/* ---------- sceneInfo ---------- */
t("sceneInfo 返回当前章/场景完整安全信息", function(){
  const r = WORLD.sceneInfo(story, st0);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-a");
  assert.strictEqual(r.scene_id, "sc-a1");
  assert.strictEqual(r.title, "首章标题");
  assert.strictEqual(r.objective, "首章目标");
  assert.strictEqual(r.cost, "首章代价");
  assert.strictEqual(r.opponent, "首章对手");
  assert.strictEqual(r.location, "旧码头");
  assert.strictEqual(r.time_window, "清晨");
  assert.strictEqual(r.deadline, "天亮前");
  assert.strictEqual(r.deadline_turns, 3);
  assert.deepStrictEqual(r.allowed_actions, ["观察", "询问", "Look"]);
  assert.strictEqual(r.chapter_order, 1);
});

t("sceneInfo 不泄漏未来章或其他场景内容", function(){
  const r = WORLD.sceneInfo(story, st0);
  const text = json(r);
  ["次章标题", "次章目标", "次章代价", "次章对手", "日落后", "ch-b",
   "sc-b1", "远山", "黄昏", "赶路", "暗室", "深夜", "躲藏"]
    .forEach(word => assert.ok(!text.includes(word), "泄漏了: " + word));
  assert.ok(!text.includes("B1"));
});

t("opts 可指定 chapter/scene（camel、snake 与简写）", function(){
  const r1 = WORLD.sceneInfo(story, st0, { chapterId: "ch-b", sceneId: "sc-b1" });
  assert.strictEqual(r1.ok, true, json(r1));
  assert.strictEqual(r1.chapter_id, "ch-b");
  assert.strictEqual(r1.scene_id, "sc-b1");
  assert.strictEqual(r1.title, "次章标题");
  assert.strictEqual(r1.location, "远山");
  assert.strictEqual(r1.deadline, "日落后");
  assert.strictEqual(r1.deadline_turns, 5);
  assert.strictEqual(r1.chapter_order, 2);
  const r2 = WORLD.sceneInfo(story, st0, { chapter_id: "ch-b", scene_id: "sc-b1" });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.scene_id, "sc-b1");
  const r3 = WORLD.sceneInfo(story, st0, { chapter: "ch-a", scene: "sc-a2" });
  assert.strictEqual(r3.ok, true, json(r3));
  assert.strictEqual(r3.scene_id, "sc-a2");
  assert.strictEqual(r3.location, "暗室");
  assert.deepStrictEqual(r3.allowed_actions, ["躲藏"]);
});

t("未知章/未知场景/跨章场景被拒绝且不抛", function(){
  const noChapter = baseState({ chapter_id: "ch-none" });
  const r1 = WORLD.sceneInfo(story, noChapter);
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "unknown_chapter");
  const r2 = WORLD.sceneInfo(story, st0, { chapterId: "ch-none" });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "unknown_chapter");
  const noScene = baseState({ scene_id: "sc-none" });
  const r3 = WORLD.sceneInfo(story, noScene);
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, "unknown_scene");
  const r4 = WORLD.sceneInfo(story, st0, { sceneId: "sc-b1" });
  assert.strictEqual(r4.ok, false);
  assert.strictEqual(r4.code, "unknown_scene");
  const emptyScene = baseState({ scene_id: "" });
  const r5 = WORLD.sceneInfo(story, emptyScene);
  assert.strictEqual(r5.ok, false);
  assert.strictEqual(r5.code, "unknown_scene");
  const emptyChapter = baseState({ chapter_id: "" });
  const r6 = WORLD.sceneInfo(story, emptyChapter);
  assert.strictEqual(r6.ok, false);
  assert.strictEqual(r6.code, "unknown_chapter");
});

t("坏 story/state 返回 invalid_* 且所有 API 不抛", function(){
  const badInputs = [null, {}, 42, "x", []];
  badInputs.forEach(function(bad){
    let threw = false, r = null;
    try { r = WORLD.sceneInfo(bad, st0); } catch(e){ threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "invalid_story");
    try { r = WORLD.sceneInfo(story, bad); } catch(e){ threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "invalid_state");
    assert.deepStrictEqual(WORLD.allowedActions(bad, st0), []);
    assert.deepStrictEqual(WORLD.allowedActions(story, bad), []);
    assert.strictEqual(WORLD.isActionAllowed(bad, st0, "观察"), false);
    assert.strictEqual(WORLD.isActionAllowed(story, bad, "观察"), false);
    const d = WORLD.deadline(story, bad);
    assert.strictEqual(d.ok, false);
    const s = WORLD.summary(bad, st0);
    assert.strictEqual(s.ok, false);
  });
  const badStory = clone(story);
  badStory.chapters[0].scene_ids = ["missing-scene"];
  const r = WORLD.sceneInfo(badStory, st0);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "invalid_story");
});

t("sceneInfo/allowedActions/summary 不修改入参，输出副本隔离", function(){
  const storyBefore = json(story);
  const stateBefore = json(st0);
  const opts = { chapterId: "ch-a", sceneId: "sc-a1", used_turns: 1 };
  const optsBefore = json(opts);
  const r = WORLD.sceneInfo(story, st0, opts);
  r.allowed_actions.push("篡改");
  r.location = "篡改地点";
  const a = WORLD.allowedActions(story, st0, opts);
  assert.deepStrictEqual(a, ["观察", "询问", "Look"]);
  a.push("篡改二");
  assert.deepStrictEqual(WORLD.allowedActions(story, st0, opts), ["观察", "询问", "Look"]);
  const s = WORLD.summary(story, st0, opts);
  s.allowed_actions.push("篡改三");
  WORLD.deadline(story, st0, opts);
  WORLD.isActionAllowed(story, st0, "观察", opts);
  assert.strictEqual(json(story), storyBefore);
  assert.strictEqual(json(st0), stateBefore);
  assert.strictEqual(json(opts), optsBefore);
  assert.strictEqual(WORLD.sceneInfo(story, st0, opts).location, "旧码头");
});

/* ---------- allowedActions / isActionAllowed ---------- */
t("allowedActions 返回当前场景数组副本，未知返回 []", function(){
  const list = WORLD.allowedActions(story, st0);
  assert.deepStrictEqual(list, ["观察", "询问", "Look"]);
  assert.notStrictEqual(list, story.scenes[0].allowed_actions);
  assert.deepStrictEqual(WORLD.allowedActions(story, st0, { sceneId: "sc-a2" }), ["躲藏"]);
  assert.deepStrictEqual(WORLD.allowedActions(story, st0, { sceneId: "sc-b1" }), []);
  assert.deepStrictEqual(WORLD.allowedActions(story, st0, { chapterId: "ch-none" }), []);
  assert.deepStrictEqual(WORLD.allowedActions(story, baseState({ scene_id: "missing" })), []);
});

t("isActionAllowed 字符串去首尾空白后精确匹配、区分大小写", function(){
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "观察"), true);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "观察 "), true);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "  观察  "), true);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "Look"), true);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "look"), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "观 察"), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "离开"), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, ""), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "   "), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, null), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, undefined), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, 42), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, ["观察"]), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "躲藏"), false);
  assert.strictEqual(WORLD.isActionAllowed(story, st0, "躲藏", { sceneId: "sc-a2" }), true);
});

/* ---------- deadline ---------- */
t("deadline 读取当前章 deadline/deadline_turns，初始未到期", function(){
  const r = WORLD.deadline(story, st0);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.deadline, "天亮前");
  assert.ok(typeof r.label === "string" && r.label.includes("天亮前") && r.label.includes("3"));
  assert.strictEqual(r.limit, 3);
  assert.strictEqual(r.used, 0);
  assert.strictEqual(r.remaining, 3);
  assert.strictEqual(r.expired, false);
});

t("deadline used 优先取 opts.used_turns/usedTurns（非负整数）", function(){
  const r1 = WORLD.deadline(story, st0, { used_turns: 2 });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.used, 2);
  assert.strictEqual(r1.remaining, 1);
  assert.strictEqual(r1.expired, false);
  const r2 = WORLD.deadline(story, st0, { usedTurns: 3 });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.used, 3);
  assert.strictEqual(r2.remaining, 0);
  assert.strictEqual(r2.expired, true);
  const r3 = WORLD.deadline(story, st0, { used_turns: 9 });
  assert.strictEqual(r3.used, 9);
  assert.strictEqual(r3.remaining, 0);
  assert.strictEqual(r3.expired, true);
  const stateUsed = baseState({
    applied_turn_ids: ["t1", "t2"],
    turn_log: [turnEntry(1), turnEntry(2)]
  });
  const r4 = WORLD.deadline(story, stateUsed, { used_turns: 0 });
  assert.strictEqual(r4.used, 0);
  assert.strictEqual(r4.remaining, 3);
  assert.strictEqual(r4.expired, false);
});

t("deadline used 从 state 已有轮次计数读取，不累加/不修改 state", function(){
  const stateApplied = baseState({
    applied_turn_ids: ["t1", "t2"],
    turn_log: [turnEntry(1)]
  });
  const before = json(stateApplied);
  const r1 = WORLD.deadline(story, stateApplied);
  assert.strictEqual(r1.ok, true, json(r1));
  assert.strictEqual(r1.used, 2);
  assert.strictEqual(r1.remaining, 1);
  assert.strictEqual(r1.expired, false);
  assert.strictEqual(json(stateApplied), before);

  const stateLog = baseState({
    applied_turn_ids: [],
    turn_log: [turnEntry(1), turnEntry(2), turnEntry(3)]
  });
  const r2 = WORLD.deadline(story, stateLog);
  assert.strictEqual(r2.used, 3);
  assert.strictEqual(r2.remaining, 0);
  assert.strictEqual(r2.expired, true);

  const stateBoundary = baseState({
    applied_turn_ids: ["t1", "t2"],
    turn_log: [turnEntry(1), turnEntry(2)]
  });
  const r3 = WORLD.deadline(story, stateBoundary);
  assert.strictEqual(r3.used, 2);
  assert.strictEqual(r3.remaining, 1);
  assert.strictEqual(r3.expired, false);
});

t("deadline 非法 used 选项回退 state 计数", function(){
  const stateApplied = baseState({
    applied_turn_ids: ["t1", "t2"],
    turn_log: []
  });
  [-1, 1.5, NaN, Infinity, "2", null, {}].forEach(function(bad){
    const r = WORLD.deadline(story, stateApplied, { used_turns: bad });
    assert.strictEqual(r.ok, true, json(r));
    assert.strictEqual(r.used, 2);
  });
});

t("无 deadline_turns 时 limit:0, remaining:null, expired:false", function(){
  const noTurns = clone(story);
  delete noTurns.chapters[0].deadline_turns;
  assert.strictEqual(STORY.validateStory(noTurns).ok, true);
  const before = json(noTurns);
  const r = WORLD.deadline(noTurns, st0, { used_turns: 99 });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.deadline, "天亮前");
  assert.strictEqual(r.limit, 0);
  assert.strictEqual(r.used, 99);
  assert.strictEqual(r.remaining, null);
  assert.strictEqual(r.expired, false);
  assert.strictEqual(json(noTurns), before);
});

t("deadline opts.chapterId 生效，未知章返回 unknown_chapter", function(){
  const r = WORLD.deadline(story, st0, { chapterId: "ch-b" });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.deadline, "日落后");
  assert.strictEqual(r.limit, 5);
  const bad = WORLD.deadline(story, st0, { chapterId: "ch-none" });
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, "unknown_chapter");
});

/* ---------- advanceTime ---------- */
t("advanceTime 只接受严格 HH:MM，按 24 小时推进并返回新 state", function(){
  const st = baseState({ time: "08:00" });
  const before = json(st);
  const r1 = WORLD.advanceTime(st, 90);
  assert.strictEqual(r1.ok, true, json(r1));
  assert.strictEqual(r1.time, "09:30");
  assert.strictEqual(r1.previous_time, "08:00");
  assert.strictEqual(r1.day_offset, 0);
  assert.strictEqual(r1.state.time, "09:30");
  assert.strictEqual(r1.state.chapter_id, "ch-a");
  assert.strictEqual(json(st), before);
  assert.notStrictEqual(r1.state, st);
  const r2 = WORLD.advanceTime(baseState({ time: "23:50" }), 30);
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.time, "00:20");
  assert.strictEqual(r2.day_offset, 1);
  assert.strictEqual(r2.state.time, "00:20");
  const r3 = WORLD.advanceTime(baseState({ time: "23:59" }), 1);
  assert.strictEqual(r3.time, "00:00");
  assert.strictEqual(r3.day_offset, 1);
  const r4 = WORLD.advanceTime(baseState({ time: "08:00" }), 0);
  assert.strictEqual(r4.ok, true);
  assert.strictEqual(r4.time, "08:00");
  assert.strictEqual(r4.day_offset, 0);
});

t("advanceTime 拒绝不支持的时间与非负整数外的 minutes，不抛不改入参", function(){
  const badTimes = ["", "8:00", "24:00", "08:60", "08:00:00", " 08:00 ", 800, null, undefined];
  badTimes.forEach(function(tm){
    const st = baseState();
    st.time = tm;
    const before = json(st);
    let threw = false, r = null;
    try { r = WORLD.advanceTime(st, 30); } catch(e){ threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "unsupported_time");
    assert.strictEqual(json(st), before);
  });
  const st = baseState({ time: "08:00" });
  const before = json(st);
  [-1, 1.5, NaN, Infinity, "30", null, undefined].forEach(function(m){
    const r = WORLD.advanceTime(st, m);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "invalid_minutes");
  });
  const badState = WORLD.advanceTime(null, 30);
  assert.strictEqual(badState.ok, false);
  assert.strictEqual(badState.code, "invalid_state");
  const minimal = { time: "08:00", other: "值" };
  const minimalBefore = json(minimal);
  const r = WORLD.advanceTime(minimal, 15);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.time, "08:15");
  assert.strictEqual(r.state.other, "值");
  assert.strictEqual(json(minimal), minimalBefore);
  assert.strictEqual(json(st), before);
});

/* ---------- summary ---------- */
t("summary 返回当前场景安全摘要且不泄漏未来章/其他场景", function(){
  const r = WORLD.summary(story, st0);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-a");
  assert.strictEqual(r.scene_id, "sc-a1");
  assert.strictEqual(r.location, "旧码头");
  assert.strictEqual(r.time_window, "清晨");
  assert.strictEqual(r.time, "08:00");
  assert.strictEqual(r.deadline, "天亮前");
  assert.strictEqual(r.deadline_turns, 3);
  assert.deepStrictEqual(r.allowed_actions, ["观察", "询问", "Look"]);
  assert.strictEqual(r.used_turns, 0);
  assert.strictEqual(r.remaining_turns, 3);
  assert.strictEqual(r.expired, false);
  assert.strictEqual(r.deadline_info.limit, 3);
  const text = json(r);
  ["次章标题", "次章目标", "次章代价", "次章对手", "日落后", "ch-b",
   "sc-b1", "远山", "黄昏", "赶路", "暗室", "深夜", "躲藏", "B1"]
    .forEach(word => assert.ok(!text.includes(word), "泄漏了: " + word));
});

t("summary 支持 opts 与 used_turns，并返回对应错误码", function(){
  const stateUsed = baseState({
    applied_turn_ids: ["t1", "t2"],
    turn_log: [turnEntry(1), turnEntry(2)]
  });
  const r = WORLD.summary(story, stateUsed);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.used_turns, 2);
  assert.strictEqual(r.remaining_turns, 1);
  assert.strictEqual(r.expired, false);
  const r2 = WORLD.summary(story, stateUsed, { used_turns: 3 });
  assert.strictEqual(r2.used_turns, 3);
  assert.strictEqual(r2.remaining_turns, 0);
  assert.strictEqual(r2.expired, true);
  const r3 = WORLD.summary(story, st0, { chapterId: "ch-b", sceneId: "sc-b1" });
  assert.strictEqual(r3.ok, true, json(r3));
  assert.strictEqual(r3.chapter_id, "ch-b");
  assert.strictEqual(r3.location, "远山");
  assert.strictEqual(r3.deadline, "日落后");
  const badChapter = WORLD.summary(story, st0, { chapterId: "ch-none" });
  assert.strictEqual(badChapter.ok, false);
  assert.strictEqual(badChapter.code, "unknown_chapter");
  const badScene = WORLD.summary(story, st0, { sceneId: "sc-b1" });
  assert.strictEqual(badScene.ok, false);
  assert.strictEqual(badScene.code, "unknown_scene");
});

console.log(`storyworld: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
