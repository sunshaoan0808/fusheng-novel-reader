/* P1-13 · Story 章末结算纯视图模型回归
 * 直接运行：node tests/test_storysettle.js
 * 覆盖：模块形态与静态边界、依赖缺失/坏入参不抛、未完成/allowIncomplete、
 * 完成结算计数与关系/事实摘要、无剧透下一章与 revealNext/reveal、
 * 末章 next:null、未知章、关系对象/数组兼容、长度数组限制、输入只读与输出隔离、
 * toText/validateResult/summary 辅助。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storysettle.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const SETTLE = require(MODULE_PATH);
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

/* 合成两章 fixture：不引用真实作品、人物或地名。 */
function fixture(){
  return {
    story_id: "story-settle-fx",
    title: "合成结算故事",
    source_ref: "synthetic",
    version: 1,
    mode: "restore",
    arcs: [{
      arc_id: "arc-1", title: "测试卷", chapter_ids: ["ch-1", "ch-2"]
    }],
    chapters: [
      {
        chapter_id: "ch-1", order: 1, arc_id: "arc-1",
        title: "第一章", objective: "目标一",
        cost: "代价一", opponent: "对手一", deadline: "天亮前",
        deadline_turns: 12, end_hook: "钩子一", next_question: "问题一",
        scene_ids: ["sc-1"], required_anchor_ids: ["A1", "M1"],
        optional_anchor_ids: ["O1"], unlock_if: [], checkpoint: "cp-1"
      },
      {
        chapter_id: "ch-2", order: 2, arc_id: "arc-1",
        title: "第二章", objective: "目标二",
        cost: "代价二", opponent: "对手二", deadline: "日落前",
        deadline_turns: 8, end_hook: "钩子二", next_question: "问题二",
        scene_ids: ["sc-2"], required_anchor_ids: ["A2"],
        optional_anchor_ids: [], unlock_if: [], checkpoint: "cp-2"
      }
    ],
    scenes: [
      {
        scene_id: "sc-1", chapter_id: "ch-1", location: "地点一",
        time_window: "白天", allowed_actions: ["查看"], skippable: false,
        anchor_ids: ["A1", "M1", "O1"]
      },
      {
        scene_id: "sc-2", chapter_id: "ch-2", location: "地点二",
        time_window: "夜晚", allowed_actions: ["等待"], skippable: true,
        anchor_ids: ["A2"]
      }
    ],
    anchors: [
      {
        event_id: "A1", type: "fixed", required: true, chapter_id: "ch-1",
        predecessors: [], fixed_facts: ["固定事实一"],
        required_player_roles: [], completion_predicate: "done-a1",
        recovery_policy: []
      },
      {
        event_id: "M1", type: "mandatory_participation", required: true,
        chapter_id: "ch-1", predecessors: ["A1"], fixed_facts: [],
        required_player_roles: ["role-1"], completion_predicate: "player-done",
        recovery_policy: ["invite"]
      },
      {
        event_id: "O1", type: "optional", required: false, chapter_id: "ch-1",
        predecessors: [], fixed_facts: [], required_player_roles: [],
        completion_predicate: "optional", recovery_policy: []
      },
      {
        event_id: "A2", type: "fixed", required: true, chapter_id: "ch-2",
        predecessors: ["A1", "M1"], fixed_facts: ["固定事实二"],
        required_player_roles: [], completion_predicate: "done-a2",
        recovery_policy: []
      }
    ]
  };
}
function baseState(extra){
  const st = STATE.create({
    storyId: "story-settle-fx", storyVersion: 1, sessionId: "sess-fx",
    chapterId: "ch-1", sceneId: "sc-1", checkpointId: "cp-1"
  });
  if(extra){
    Object.keys(extra).forEach(k => { st[k] = extra[k]; });
  }
  return st;
}
function doneState1(){
  return baseState({
    completed_events: ["A1", "M1", "O1"],
    anchors_completed: ["A1", "M1", "O1"],
    player_contributions: [{ event_id: "M1", role: "role-1", contributed: true }],
    established_facts: ["事实一", "事实一", { id: "F2", text: "事实二" }],
    relationships: {
      "char-1": { stage: "ally", trust: 2, familiarity: 1 },
      "char-2": { stage: "wary" }
    }
  });
}
function doneState2(){
  const st = baseState({
    chapter_id: "ch-2", scene_id: "sc-2", checkpoint_id: "cp-2",
    completed_events: ["A2"], anchors_completed: ["A2"]
  });
  return st;
}

/* ---------- 模块形态 / 静态边界 ---------- */
t("导出 API 与 VERSION，并挂到 globalThis.RP_STORYSETTLE", function(){
  assert.strictEqual(typeof SETTLE.VERSION, "number");
  ["settle", "previewNext", "toText", "validateResult", "summary"]
    .forEach(k => assert.strictEqual(typeof SETTLE[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_STORYSETTLE, SETTLE);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(story-settle-fx|ch-1|ch-2|A1|M1|O1|A2|第一章|第二章|合成结算故事|role-1)/.test(src));
});

t("VM 经典脚本挂到 globalThis，缺依赖返回 missing_dependency 不抛", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYSETTLE && typeof ctx.RP_STORYSETTLE.settle === "function");
  let threw = false, r = null;
  try {
    r = ctx.RP_STORYSETTLE.settle(fixture(), baseState());
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  assert.strictEqual(ctx.RP_STORYSETTLE.previewNext(fixture(), baseState()), null);
});

t("VM 仅有 Story/State 且缺 chapterCompletion 时返回 missing_dependency", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  ctx.RP_STORY = {
    validateStory: STORY.validateStory,
    normalizeStory: STORY.normalizeStory
  };
  ctx.RP_STORYSTATE = STATE;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const r = ctx.RP_STORYSETTLE.settle(fixture(), doneState1());
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
});

t("VM 提供 RP_STORY/RP_STORYSTATE 即可结算，不依赖引擎或 FateLine", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  ctx.RP_STORY = STORY;
  ctx.RP_STORYSTATE = STATE;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const r = ctx.RP_STORYSETTLE.settle(fixture(), doneState1());
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-1");
  assert.strictEqual(r.complete, true);
  assert.strictEqual(r.counts.completed, 2);
});

/* ---------- fixture / 初始与未完成 ---------- */
const story = fixture();
let st0;
t("fixture 合法且初始 state 通过校验", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true, json(STORY.validateStory(story)));
  st0 = baseState();
  assert.strictEqual(STATE.validateState(st0).ok, true, json(STATE.validateState(st0)));
});

t("当前章未完成默认返回 chapter_incomplete，且不泄露未来章锚点", function(){
  let threw = false, r = null;
  try { r = SETTLE.settle(story, st0); } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "chapter_incomplete");
  assert.strictEqual(r.chapter_id, "ch-1");
  assert.strictEqual(r.complete, false);
  assert.ok(!json(r).includes("A2"));
  assert.strictEqual(r.next, undefined);
});

t("allowIncomplete 返回完整进行中视图与安全下一章", function(){
  const r = SETTLE.settle(story, st0, { allowIncomplete: true });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-1");
  assert.strictEqual(r.title, "第一章");
  assert.strictEqual(r.objective, "目标一");
  assert.strictEqual(r.cost, "代价一");
  assert.strictEqual(r.opponent, "对手一");
  assert.strictEqual(r.deadline, "天亮前");
  assert.strictEqual(r.deadline_turns, 12);
  assert.strictEqual(r.end_hook, "钩子一");
  assert.strictEqual(r.next_question, "问题一");
  assert.strictEqual(r.complete, false);
  assert.deepStrictEqual(r.completed_anchors, []);
  assert.deepStrictEqual(r.required_anchors, ["A1", "M1"]);
  assert.deepStrictEqual(r.optional_anchors, ["O1"]);
  assert.deepStrictEqual(r.counts, { completed: 0, required: 2, optionalCompleted: 0 });
  assert.deepStrictEqual(r.facts, []);
  assert.deepStrictEqual(r.relationships, []);
  assert.deepStrictEqual(r.next, { chapter_id: "ch-2", order: 2, locked: true });
  assert.ok(!json(r).includes("A2"));
  assert.ok(!json(r.next).includes("第二章") && !json(r.next).includes("目标二"));
});

t("allowIncomplete 只把真正完成的锚点列入 completed_anchors（强制参与需贡献）", function(){
  const st = baseState({
    completed_events: ["A1", "M1"],
    anchors_completed: ["A1", "M1"],
    player_contributions: []
  });
  const r = SETTLE.settle(story, st, { allowIncomplete: true });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.complete, false);
  assert.deepStrictEqual(r.completed_anchors, ["A1"]);
  assert.deepStrictEqual(r.required_anchors, ["A1", "M1"]);
  assert.deepStrictEqual(r.counts, { completed: 1, required: 2, optionalCompleted: 0 });
});

/* ---------- 完成章结算 ---------- */
t("完成当前章后 settle 成功：元数据、锚点、计数、事实、关系正确", function(){
  const st = doneState1();
  const r = SETTLE.settle(story, st);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-1");
  assert.strictEqual(r.title, "第一章");
  assert.strictEqual(r.objective, "目标一");
  assert.strictEqual(r.cost, "代价一");
  assert.strictEqual(r.opponent, "对手一");
  assert.strictEqual(r.deadline, "天亮前");
  assert.strictEqual(r.deadline_turns, 12);
  assert.strictEqual(r.complete, true);
  assert.deepStrictEqual(r.completed_anchors, ["A1", "M1", "O1"]);
  assert.deepStrictEqual(r.required_anchors, ["A1", "M1"]);
  assert.deepStrictEqual(r.optional_anchors, ["O1"]);
  assert.deepStrictEqual(r.counts, { completed: 2, required: 2, optionalCompleted: 1 });
  assert.deepStrictEqual(r.facts, ["事实一", { id: "F2", text: "事实二" }]);
  assert.deepStrictEqual(r.relationships, [
    { character_id: "char-1", stage: "ally", trust: 2, familiarity: 1 },
    { character_id: "char-2", stage: "wary" }
  ]);
  assert.strictEqual(r.end_hook, "钩子一");
  assert.strictEqual(r.next_question, "问题一");
  assert.ok(!json(r).includes("A2"), "不应泄露未来章锚点");
});

t("下一章默认只给安全字段，不泄露 title/objective；revealNext:true 才揭示", function(){
  const r = SETTLE.settle(story, doneState1());
  assert.ok(r.next && typeof r.next === "object");
  assert.deepStrictEqual(Object.keys(r.next).sort(), ["chapter_id", "locked", "order"]);
  assert.strictEqual(r.next.chapter_id, "ch-2");
  assert.strictEqual(r.next.order, 2);
  assert.strictEqual(r.next.locked, false);
  assert.ok(!json(r.next).includes("第二章"));
  assert.ok(!json(r.next).includes("目标二"));
  assert.ok(!json(r).includes("第二章"));
  assert.ok(!json(r).includes("目标二"));

  const rv = SETTLE.settle(story, doneState1(), { revealNext: true });
  assert.strictEqual(rv.next.chapter_id, "ch-2");
  assert.strictEqual(rv.next.title, "第二章");
  assert.strictEqual(rv.next.objective, "目标二");
  assert.strictEqual(rv.next.order, 2);
  assert.strictEqual(rv.next.locked, false);
});

t("previewNext 默认安全、reveal 才给 title/objective，未完成时 locked:true", function(){
  const p = SETTLE.previewNext(story, st0);
  assert.deepStrictEqual(Object.keys(p).sort(), ["chapter_id", "locked", "order"]);
  assert.strictEqual(p.chapter_id, "ch-2");
  assert.strictEqual(p.order, 2);
  assert.strictEqual(p.locked, true);
  assert.ok(!json(p).includes("第二章") && !json(p).includes("目标二"));

  const pv = SETTLE.previewNext(story, st0, { reveal: true });
  assert.strictEqual(pv.chapter_id, "ch-2");
  assert.strictEqual(pv.title, "第二章");
  assert.strictEqual(pv.objective, "目标二");
  assert.strictEqual(pv.locked, true);

  const pd = SETTLE.previewNext(story, doneState1());
  assert.strictEqual(pd.chapter_id, "ch-2");
  assert.strictEqual(pd.locked, false);
});

t("末章无下一章：settle next:null，previewNext 返回 null", function(){
  const r = SETTLE.settle(story, doneState2());
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter_id, "ch-2");
  assert.strictEqual(r.complete, true);
  assert.strictEqual(r.next, null);
  assert.deepStrictEqual(r.completed_anchors, ["A2"]);
  assert.deepStrictEqual(r.required_anchors, ["A2"]);
  assert.strictEqual(SETTLE.previewNext(story, doneState2()), null);

  const inc = SETTLE.settle(story, baseState({ chapter_id: "ch-2", scene_id: "sc-2" }),
    { allowIncomplete: true });
  assert.strictEqual(inc.ok, true, json(inc));
  assert.strictEqual(inc.complete, false);
  assert.strictEqual(inc.next, null);
});

/* ---------- 章节定位 / 错误分支 ---------- */
t("未知章、opts.chapterId 覆盖与缺失章节不返回未来锚点", function(){
  const u1 = SETTLE.settle(story, baseState({ chapter_id: "ch-404" }));
  assert.strictEqual(u1.ok, false);
  assert.strictEqual(u1.code, "unknown_chapter");
  assert.ok(!json(u1).includes("A2"));

  const u2 = SETTLE.settle(story, doneState1(), { chapterId: "ch-404" });
  assert.strictEqual(u2.ok, false);
  assert.strictEqual(u2.code, "unknown_chapter");

  const over = SETTLE.settle(story, doneState1(), { chapterId: "ch-2", allowIncomplete: true });
  assert.strictEqual(over.ok, true, json(over));
  assert.strictEqual(over.chapter_id, "ch-2");
  assert.strictEqual(over.complete, false);
  assert.deepStrictEqual(over.required_anchors, ["A2"]);
  assert.strictEqual(over.next, null);
  assert.strictEqual(SETTLE.previewNext(story, doneState1(), { chapterId: "ch-404" }), null);
  assert.strictEqual(SETTLE.previewNext(null, st0), null);
});

t("坏 story/坏 state/空输入不抛且返回明确错误", function(){
  let threw = false;
  const cases = [];
  try {
    cases.push(SETTLE.settle(null, st0));
    cases.push(SETTLE.settle({ title: "缺 ID" }, st0));
    cases.push(SETTLE.settle(story, null));
    cases.push(SETTLE.settle(story, { v: 1 }));
    cases.push(SETTLE.settle(story, { chapter_id: "ch-1" }));
    cases.push(SETTLE.settle(story, baseState({ relationships: "坏值" })));
    cases.push(SETTLE.settle(story, baseState({ relationships: [] }),
      { allowIncomplete: true }));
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
  assert.strictEqual(cases[5].ok, false);
  assert.strictEqual(cases[5].code, "invalid_state");
  assert.strictEqual(cases[6].ok, true, "空 relationships 数组应兼容");
  assert.strictEqual(SETTLE.previewNext(story, null), null);
  assert.strictEqual(SETTLE.previewNext({ title: "缺 ID" }, st0), null);
});

/* ---------- 关系兼容 / 限制 / 输入输出隔离 ---------- */
t("state.relationships 兼容数组并归一为摘要数组", function(){
  const st = baseState({
    completed_events: ["A1", "M1"], anchors_completed: ["A1", "M1"],
    player_contributions: [{ event_id: "M1", role: "role-1", contributed: true }],
    relationships: [
      { character_id: "char-1", stage: "ally", trust: 3 },
      { character_id: "char-2", stage: "wary" }
    ]
  });
  assert.strictEqual(STATE.validateState(st).ok, false,
    "原始 STATE 校验不接受数组关系（由本模块兼容）");
  const r = SETTLE.settle(story, st);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.relationships.length, 2);
  assert.strictEqual(r.relationships[0].character_id, "char-1");
  assert.strictEqual(r.relationships[0].stage, "ally");
  assert.strictEqual(r.relationships[0].trust, 3);
  assert.strictEqual(r.relationships[1].character_id, "char-2");
  assert.strictEqual(r.relationships[1].stage, "wary");
});

t("事实去重截断、关系去重有序、数组/字符串限量", function(){
  const manyFacts = [];
  for(let i = 0; i < SETTLE.MAX_FACTS + 15; i++) manyFacts.push("重复事实");
  const longFact = "长".repeat(SETTLE.MAX_TEXT + 80);
  manyFacts.push("唯一长事实：" + longFact);
  const facts = ["事实甲", "事实甲", longFact].concat(manyFacts);
  const relationships = {};
  for(let i = 0; i < SETTLE.MAX_RELATIONSHIPS + 10; i++){
    relationships["char-" + i] = { stage: "s", trust: i };
  }
  const st = doneState1();
  st.established_facts = facts;
  st.relationships = relationships;
  const r = SETTLE.settle(story, st);
  assert.strictEqual(r.ok, true, json(r));
  assert.ok(r.facts.length <= SETTLE.MAX_FACTS);
  assert.strictEqual(r.facts[0], "事实甲");
  assert.strictEqual(r.facts[1].length, SETTLE.MAX_TEXT);
  assert.strictEqual(new Set(r.facts.map(f => json(f))).size, r.facts.length);
  assert.ok(r.relationships.length <= SETTLE.MAX_RELATIONSHIPS);
  assert.strictEqual(r.relationships[0].character_id, "char-0");
  assert.ok(!Object.prototype.hasOwnProperty.call(r.relationships[0], "__proto__"));
});

t("opts.memories 原样过滤副本限量；fateLine 只读摘要不改 state", function(){
  const memories = [];
  for(let i = 0; i < SETTLE.MAX_MEMORIES + 5; i++){
    memories.push({ id: "m-" + i, text: "回忆" + i, long: "长".repeat(600) });
  }
  const fateLine = {
    costPaid: "代价已付",
    vars: { a: 1, b: [1, 2], secret: "x" }
  };
  const st = doneState1();
  const beforeState = json(st);
  const beforeMem = json(memories);
  const beforeFate = json(fateLine);
  const r = SETTLE.settle(story, st, {
    memories: memories, fateLine: fateLine
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.ok(Array.isArray(r.memories));
  assert.ok(r.memories.length <= SETTLE.MAX_MEMORIES);
  assert.strictEqual(r.memories[0].text, "回忆0");
  assert.strictEqual(r.memories[0].long.length, SETTLE.MAX_TEXT);
  assert.strictEqual(r.costPaid, "代价已付");
  assert.deepStrictEqual(r.vars, { a: 1, b: [1, 2], secret: "x" });
  assert.strictEqual(json(st), beforeState, "不得修改 state");
  assert.strictEqual(json(memories), beforeMem);
  assert.strictEqual(json(fateLine), beforeFate);

  const plain = SETTLE.settle(story, st);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(plain, "memories"), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(plain, "costPaid"), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(plain, "vars"), false);
});

t("所有公开 API 不修改入参，输出修改不影响再次结算", function(){
  const st = doneState1();
  const opts = {
    allowIncomplete: true, revealNext: true,
    memories: [{ id: "m1", text: "回忆" }],
    fateLine: { costPaid: "代价", vars: { x: 1 } }
  };
  const beforeStory = json(story);
  const beforeState = json(st);
  const beforeOpts = json(opts);
  const r = SETTLE.settle(story, st, opts);
  assert.strictEqual(r.ok, true, json(r));
  SETTLE.previewNext(story, st, opts);
  SETTLE.toText(r);
  SETTLE.validateResult(r);
  SETTLE.summary(story, st, opts);
  SETTLE.summary(r);
  assert.strictEqual(json(story), beforeStory, "修改了 story");
  assert.strictEqual(json(st), beforeState, "修改了 state");
  assert.strictEqual(json(opts), beforeOpts, "修改了 opts");

  r.completed_anchors.push("GHOST");
  r.required_anchors[0] = "GHOST";
  r.optional_anchors.push("GHOST");
  r.facts.push("GHOST");
  r.relationships[0].stage = "被篡改";
  r.next.title = "被篡改";
  r.counts.completed = 99;
  r.vars.x = 99;
  r.memories[0].text = "被篡改";
  const again = SETTLE.settle(story, st, { revealNext: true, memories: opts.memories });
  assert.deepStrictEqual(again.completed_anchors, ["A1", "M1", "O1"]);
  assert.deepStrictEqual(again.required_anchors, ["A1", "M1"]);
  assert.deepStrictEqual(again.optional_anchors, ["O1"]);
  assert.deepStrictEqual(again.facts, ["事实一", { id: "F2", text: "事实二" }]);
  assert.strictEqual(again.relationships[0].stage, "ally");
  assert.strictEqual(again.next.title, "第二章");
  assert.deepStrictEqual(again.counts, { completed: 2, required: 2, optionalCompleted: 1 });
  assert.strictEqual(again.memories[0].text, "回忆");
  assert.strictEqual(json(story), beforeStory);
  assert.strictEqual(json(st), beforeState);
  assert.strictEqual(json(opts), beforeOpts);
});

t("章节数组乱序时按 order 选择下一章", function(){
  const s = JSON.parse(json(story));
  s.chapters = [s.chapters[1], s.chapters[0]];
  assert.strictEqual(STORY.validateStory(s).ok, true, json(STORY.validateStory(s)));
  const r = SETTLE.settle(s, doneState1());
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.next.chapter_id, "ch-2");
  assert.strictEqual(r.next.order, 2);
  assert.strictEqual(SETTLE.previewNext(s, st0).chapter_id, "ch-2");
});

/* ---------- 辅助 API ---------- */
t("toText 输出短中文纯文本，不泄露未揭示的下一章内容", function(){
  const r = SETTLE.settle(story, doneState1());
  const text = SETTLE.toText(r);
  assert.strictEqual(typeof text, "string");
  assert.ok(text.includes("第一章"));
  assert.ok(text.includes("目标一"));
  assert.ok(text.includes("代价一"));
  assert.ok(text.includes("对手一"));
  assert.ok(text.includes("天亮前"));
  assert.ok(text.includes("2/2"));
  assert.ok(text.includes("可选完成：1"));
  assert.ok(text.includes("钩子一"));
  assert.ok(text.includes("问题一"));
  assert.ok(text.includes("下一章：ch-2"));
  assert.ok(!text.includes("第二章"));
  assert.ok(!text.includes("目标二"));
  assert.ok(!/<script|<div/i.test(text));

  const rv = SETTLE.settle(story, doneState1(), { revealNext: true });
  const text2 = SETTLE.toText(rv);
  assert.ok(text2.includes("第二章"));
  assert.ok(text2.includes("目标二"));
  assert.strictEqual(SETTLE.toText(null), "");
  assert.strictEqual(SETTLE.toText({ ok: false, code: "chapter_incomplete" }), "");
  assert.strictEqual(SETTLE.toText(SETTLE.settle(story, st0)), "");
});

t("validateResult 校验结算结果结构，坏对象返回 false", function(){
  const good = SETTLE.settle(story, doneState1());
  assert.strictEqual(SETTLE.validateResult(good).ok, true,
    json(SETTLE.validateResult(good)));
  const rv = SETTLE.settle(story, doneState1(), { revealNext: true });
  assert.strictEqual(SETTLE.validateResult(rv).ok, true);
  assert.strictEqual(SETTLE.validateResult(null).ok, false);
  assert.strictEqual(SETTLE.validateResult({}).ok, false);
  const bad = JSON.parse(json(good));
  bad.counts.completed = -1;
  assert.strictEqual(SETTLE.validateResult(bad).ok, false);
  const badArr = JSON.parse(json(good));
  badArr.required_anchors = "A1";
  assert.strictEqual(SETTLE.validateResult(badArr).ok, false);
});

t("summary 返回精简摘要且错误结果透传", function(){
  const s = SETTLE.summary(story, doneState1());
  assert.strictEqual(s.ok, true);
  assert.strictEqual(s.chapter_id, "ch-1");
  assert.deepStrictEqual(s.counts, { completed: 2, required: 2, optionalCompleted: 1 });
  assert.deepStrictEqual(Object.keys(s.next).sort(), ["chapter_id", "locked", "order"]);
  const fromR = SETTLE.summary(SETTLE.settle(story, doneState1()));
  assert.strictEqual(fromR.ok, true);
  assert.strictEqual(fromR.chapter_id, "ch-1");
  const inc = SETTLE.summary(story, st0);
  assert.strictEqual(inc.ok, false);
  assert.strictEqual(inc.code, "chapter_incomplete");
});

console.log(`storysettle: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
