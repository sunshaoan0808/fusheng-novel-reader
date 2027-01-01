/* P1-3 · StoryEngine 章节推进与证据编排回归
 * 直接运行：node tests/test_storyengine.js
 * 覆盖：init 合法/非法、当前章场景、章节解锁与状态、proposeTurn 白名单/目标/贡献校验、
 * 幂等与乐观锁透传、失败不改入参、advanceChapter 完成门/切章/重复/无下一章、
 * getCurrentEvidence 当前章过滤与只读副本、纯模块边界。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storyengine.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const ENGINE = require(MODULE_PATH);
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
function completeState(story, currentState, i, turnId){
  const r = ENGINE.proposeTurn(story, currentState, {
    turnId, baseVersion: currentState.state_version,
    text: "玩家完成了本章行动。", proposedDelta: deltaFor(i)
  });
  assert.strictEqual(r.ok, true, "completeState propose 失败: " + json(r));
  return r;
}

/* ---------- 模块形态 / 边界 ---------- */
t("导出 API 与 VERSION", function(){
  assert.strictEqual(typeof ENGINE.VERSION, "number");
  ["init", "currentChapter", "currentScene", "chapterUnlocked", "chapterStatus",
   "proposeTurn", "advanceChapter", "getCurrentEvidence"]
    .forEach(k => assert.strictEqual(typeof ENGINE[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_STORYENGINE, ENGINE);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(story-fx|ch-1|A1|M1|合成测试故事|role-1)/.test(src));
});

/* ---------- init / current / chapterStatus / chapterUnlocked ---------- */
const story = fixture();
let st0;
t("fixture 通过 RP_STORY 校验", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true);
});

t("init 合法 Story：首章首场景建 state，不自动完成锚点", function(){
  const before = json(story);
  const r = ENGINE.init(story, { sessionId: "sess-fx" });
  assert.strictEqual(r.ok, true, json(r));
  assert.ok(r.state);
  assert.strictEqual(r.state.story_id, "story-fx");
  assert.strictEqual(r.state.story_version, 2);
  assert.strictEqual(r.state.session_id, "sess-fx");
  assert.strictEqual(r.state.state_version, 0);
  assert.strictEqual(r.state.chapter_id, "ch-1");
  assert.strictEqual(r.state.scene_id, "sc-1");
  assert.strictEqual(r.state.checkpoint_id, "checkpoint-1");
  assert.deepStrictEqual(r.state.completed_events, []);
  assert.deepStrictEqual(r.state.anchors_completed, []);
  assert.strictEqual(STATE.validateState(r.state).ok, true);
  assert.strictEqual(json(story), before, "init 修改了 story");
  st0 = r.state;
});

t("init 非法/无章节/空输入均返回 ok:false 且不抛", function(){
  const bad = ENGINE.init({ title: "缺 ID" });
  assert.strictEqual(bad.ok, false);
  assert.ok(Array.isArray(bad.errors) && bad.errors.length > 0);
  assert.strictEqual(bad.state, undefined);
  const empty = fixture();
  empty.chapters = []; empty.scenes = []; empty.anchors = []; empty.arcs = [];
  const r2 = ENGINE.init(empty);
  assert.strictEqual(r2.ok, false);
  assert.ok(Array.isArray(r2.errors) && r2.errors.length > 0);
  let threw = false;
  try { ENGINE.init(null); } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

t("currentChapter / currentScene 返回首章首场景，未知/空 state 返回 null", function(){
  const ch = ENGINE.currentChapter(story, st0);
  const sc = ENGINE.currentScene(story, st0);
  assert.strictEqual(ch && ch.chapter_id, "ch-1");
  assert.strictEqual(ch && ch.objective, "目标1");
  assert.strictEqual(sc && sc.scene_id, "sc-1");
  assert.strictEqual(sc && sc.location, "地点1");
  const gone = clone(st0);
  gone.chapter_id = "ch-404"; gone.scene_id = "sc-404";
  assert.strictEqual(ENGINE.currentChapter(story, gone), null);
  assert.strictEqual(ENGINE.currentScene(story, gone), null);
  assert.strictEqual(ENGINE.currentChapter(story, null), null);
  assert.strictEqual(ENGINE.currentScene(story, null), null);
});

t("chapterStatus 直接返回 chapterCompletion 结构", function(){
  const r = ENGINE.chapterStatus(story, st0, "ch-1");
  const direct = STORY.chapterCompletion(story, "ch-1", st0);
  assert.deepStrictEqual(r, direct);
  assert.strictEqual(r.complete, false);
  assert.ok(r.missing.includes("A1") && r.missing.includes("M1"));
  assert.ok(r.reasons.length > 0);
});

t("chapterUnlocked：首章 true，前置未完成/未知章 false，不按 order 放行", function(){
  assert.strictEqual(ENGINE.chapterUnlocked(story, st0, "ch-1"), true);
  assert.strictEqual(ENGINE.chapterUnlocked(story, st0, "ch-2"), false);
  assert.strictEqual(ENGINE.chapterUnlocked(story, st0, "ch-3"), false);
  assert.strictEqual(ENGINE.chapterUnlocked(story, st0, "ch-404"), false);
});

/* ---------- proposeTurn 拒绝规则 ---------- */
t("proposeTurn 未知事件拒绝：unknown_event，state 原样返回且不改入参", function(){
  const before = json(st0);
  const r1 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-unknown-1", baseVersion: 0,
    proposedDelta: { completedEvents: ["A1", "GHOST"] }
  });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "unknown_event");
  assert.strictEqual(json(r1.state), before);
  assert.strictEqual(json(st0), before);
  const r2 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-unknown-2", baseVersion: 0,
    proposedDelta: { anchorsCompleted: ["A1", "GHOST"] }
  });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "unknown_event");
  assert.strictEqual(json(st0), before);
});

t("proposeTurn 跳未来章/未解锁下一章拒绝：invalid_target", function(){
  const before = json(st0);
  const r1 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-target-1", baseVersion: 0,
    proposedDelta: { chapterId: "ch-3", sceneId: "sc-3" }
  });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "invalid_target");
  assert.strictEqual(json(r1.state), before);
  const r2 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-target-2", baseVersion: 0,
    proposedDelta: { chapterId: "ch-2", sceneId: "sc-2" }
  });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "invalid_target");
  assert.strictEqual(json(r2.state), before);
  const r3 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-target-3", baseVersion: 0,
    proposedDelta: { sceneId: "sc-3" }
  });
  assert.strictEqual(r3.ok, false);
  assert.strictEqual(r3.code, "invalid_target");
  assert.strictEqual(json(st0), before);
});

t("proposeTurn 未知 playerContributions 引用拒绝：invalid_contribution", function(){
  const before = json(st0);
  const r1 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-contrib-1", baseVersion: 0,
    proposedDelta: { playerContributions: ["GHOST_ROLE"] }
  });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "invalid_contribution");
  assert.strictEqual(json(r1.state), before);
  const r2 = ENGINE.proposeTurn(story, st0, {
    turnId: "t-contrib-2", baseVersion: 0,
    proposedDelta: { playerContributions: [{ event_id: "GHOST", role: "role-1" }] }
  });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "invalid_contribution");
  assert.strictEqual(json(r2.state), before);
  assert.strictEqual(json(st0), before);
});

t("空 text / 无 evidence 的 turn 只写日志，不完成 mandatory 锚点", function(){
  const before = json(st0);
  const r = ENGINE.proposeTurn(story, st0, {
    turnId: "t-text", baseVersion: 0, text: "",
    eventEvidence: [], proposedDelta: {}
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.version, 1);
  assert.strictEqual(r.state.chapter_id, "ch-1");
  assert.deepStrictEqual(r.state.completed_events, []);
  assert.deepStrictEqual(r.state.anchors_completed, []);
  assert.deepStrictEqual(r.state.player_contributions, []);
  assert.strictEqual(r.chapter.complete, false);
  assert.ok(r.chapter.missing.includes("M1"));
  assert.strictEqual(json(st0), before);
  assert.strictEqual(r.state.turn_log[0].text, "");
});

t("仅完成 mandatory 事件但无真实玩家贡献：章节仍不完成", function(){
  const fresh = ENGINE.init(story, { sessionId: "sess-fx" });
  assert.strictEqual(fresh.ok, true);
  const before = json(fresh.state);
  const r = ENGINE.proposeTurn(story, fresh.state, {
    turnId: "t-no-contrib", baseVersion: 0, text: "正文声称已经完成",
    proposedDelta: {
      completedEvents: ["A1", "M1"], anchorsCompleted: ["A1", "M1"],
      playerContributions: []
    }
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter.complete, false);
  assert.ok(r.chapter.missing.includes("M1"));
  assert.ok(r.chapter.reasons.some(x => x.indexOf("player contribution") >= 0));
  assert.strictEqual(json(fresh.state), before);
});

/* ---------- proposeTurn 合法提交 / 幂等 / 冲突 ---------- */
let stText, stComplete;
t("proposeTurn 合法提交：合并 delta 并计算当前章完成", function(){
  const initial = ENGINE.init(story, { sessionId: "sess-fx" });
  const rText = ENGINE.proposeTurn(story, initial.state, {
    turnId: "t-text-0", baseVersion: 0, text: "开场", proposedDelta: {}
  });
  assert.strictEqual(rText.ok, true);
  stText = rText.state;

  const before = json(stText);
  const r = ENGINE.proposeTurn(story, stText, {
    turnId: "t-1", baseVersion: stText.state_version,
    text: "完成本章。", proposedDelta: deltaFor(1)
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.version, stText.state_version + 1);
  assert.strictEqual(r.state.state_version, r.version);
  assert.deepStrictEqual(r.state.completed_events, ["A1", "M1"]);
  assert.deepStrictEqual(r.state.anchors_completed, ["A1", "M1"]);
  assert.strictEqual(r.state.player_contributions.length, 1);
  assert.strictEqual(r.chapter.complete, true, json(r.chapter));
  assert.deepStrictEqual(r.chapter.missing, []);
  assert.deepStrictEqual(r.chapter.reasons, []);
  assert.strictEqual(json(stText), before, "proposeTurn 修改了入参 state");
  stComplete = r.state;
});

t("重复 turnId 幂等：旧 baseVersion 也返回 duplicate 且 state/version 不变", function(){
  const before = json(stComplete);
  const replay = {
    turnId: "t-1", baseVersion: 1,
    text: "完成本章。", proposedDelta: deltaFor(1)
  };
  const r = ENGINE.proposeTurn(story, stComplete, replay);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.duplicate, true);
  assert.strictEqual(r.version, stComplete.state_version);
  assert.strictEqual(json(r.state), before);
  assert.strictEqual(r.chapter.complete, true);
  assert.strictEqual(json(stComplete), before);
});

t("旧 baseVersion 冲突：version_conflict 透传，state 不变", function(){
  const before = json(stComplete);
  const r = ENGINE.proposeTurn(story, stComplete, {
    turnId: "t-conflict", baseVersion: 1, text: "过期提交",
    proposedDelta: { completedEvents: ["A1"] }
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "version_conflict");
  assert.strictEqual(r.currentVersion, stComplete.state_version);
  assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(stComplete), before);
});

t("前置完成后 chapterUnlocked 解锁下一章，但不越过未完成的再下一章", function(){
  assert.strictEqual(ENGINE.chapterUnlocked(story, stComplete, "ch-1"), true);
  assert.strictEqual(ENGINE.chapterUnlocked(story, stComplete, "ch-2"), true);
  assert.strictEqual(ENGINE.chapterUnlocked(story, stComplete, "ch-3"), false);
  assert.strictEqual(ENGINE.chapterStatus(story, stComplete, "ch-1").complete, true);
});

/* ---------- advanceChapter ---------- */
let stAdvanced;
t("advanceChapter 当前章未完成拒绝：chapter_incomplete，不改 state", function(){
  const before = json(st0);
  const r = ENGINE.advanceChapter(story, st0, { turnId: "adv-bad", baseVersion: 0 });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "chapter_incomplete");
  assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(st0), before);
});

t("advanceChapter 旧 baseVersion 冲突透传，不改 state", function(){
  const before = json(stComplete);
  const r = ENGINE.advanceChapter(story, stComplete, {
    turnId: "adv-old", baseVersion: 0
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "version_conflict");
  assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(stComplete), before);
});

t("advanceChapter 完成后切到下一章首场景，不自动完成下一章锚点", function(){
  const before = json(stComplete);
  const r = ENGINE.advanceChapter(story, stComplete, {
    turnId: "adv-1", baseVersion: stComplete.state_version, text: "进入下一章"
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.state.chapter_id, "ch-2");
  assert.strictEqual(r.state.scene_id, "sc-2");
  assert.strictEqual(r.state.state_version, stComplete.state_version + 1);
  assert.ok(r.state.applied_turn_ids.includes("adv-1"));
  assert.ok(!r.state.completed_events.includes("A2"));
  assert.ok(!r.state.completed_events.includes("M2"));
  assert.ok(!r.state.anchors_completed.includes("A2"));
  assert.ok(!r.state.anchors_completed.includes("M2"));
  assert.strictEqual(json(stComplete), before, "advanceChapter 修改了入参 state");
  assert.strictEqual(ENGINE.chapterUnlocked(story, r.state, "ch-3"), false);
  stAdvanced = r.state;
});

t("advanceChapter 重复 turnId 幂等：返回 duplicate，不再次切章", function(){
  const before = json(stAdvanced);
  const replay = {
    turnId: "adv-1", baseVersion: stComplete.state_version,
    text: "进入下一章"
  };
  const r = ENGINE.advanceChapter(story, stAdvanced, replay);
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.duplicate, true);
  assert.strictEqual(r.version, stAdvanced.state_version);
  assert.strictEqual(r.state.chapter_id, "ch-2");
  assert.strictEqual(r.state.scene_id, "sc-2");
  assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(stAdvanced), before);
});

let stAtThird, stThirdComplete;
t("advanceChapter 未显式 turnId 时生成 chapter:<当前>:<下一>", function(){
  const r2 = completeState(story, stAdvanced, 2, "t-2");
  assert.strictEqual(r2.chapter.complete, true);
  const before = json(r2.state);
  const adv = ENGINE.advanceChapter(story, r2.state, {
    baseVersion: r2.state.state_version
  });
  assert.strictEqual(adv.ok, true, json(adv));
  assert.strictEqual(adv.duplicate, false);
  assert.strictEqual(adv.state.chapter_id, "ch-3");
  assert.strictEqual(adv.state.scene_id, "sc-3");
  const last = adv.state.turn_log[adv.state.turn_log.length - 1];
  assert.strictEqual(last.turn_id, "chapter:ch-2:ch-3");
  assert.ok(!adv.state.completed_events.includes("A3"));
  assert.ok(!adv.state.completed_events.includes("M3"));
  assert.strictEqual(json(r2.state), before);
  stAtThird = adv.state;
  const r3 = completeState(story, stAtThird, 3, "t-3");
  assert.strictEqual(r3.chapter.complete, true);
  stThirdComplete = r3.state;
});

t("advanceChapter 无下一章返回 no_next_chapter，state 不变", function(){
  const before = json(stThirdComplete);
  const r = ENGINE.advanceChapter(story, stThirdComplete, {
    turnId: "adv-end", baseVersion: stThirdComplete.state_version
  });
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "no_next_chapter");
  assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(stThirdComplete), before);
});

/* ---------- getCurrentEvidence ---------- */
t("getCurrentEvidence 只返回当前章证据，过滤未来/其他章内容且为只读副本", function(){
  const polluted = STATE.normalizeState(Object.assign({}, stComplete, {
    completed_events: ["A1", "M1", "A2", "M2"],
    anchors_completed: ["A1", "M1", "M2", "M3"],
    player_contributions: [
      { event_id: "M1", role: "role-1" },
      { event_id: "M2", role: "role-2" },
      "role-1", "role-2"
    ]
  }));
  const before = json(polluted);
  const ev = ENGINE.getCurrentEvidence(story, polluted);
  assert.strictEqual(ev.chapterId, "ch-1");
  assert.strictEqual(ev.chapter_id, "ch-1");
  assert.deepStrictEqual(ev.completedEvents, ["A1", "M1"]);
  assert.deepStrictEqual(ev.anchorsCompleted, ["A1", "M1"]);
  assert.strictEqual(ev.playerContributions.length, 2);
  assert.strictEqual(ev.playerContributions[0].event_id, "M1");
  assert.strictEqual(ev.playerContributions[1], "role-1");
  assert.ok(!json(ev).includes("A2"));
  assert.ok(!json(ev).includes("M2"));
  assert.ok(!json(ev).includes("M3"));
  assert.ok(!json(ev).includes("role-2"));
  assert.strictEqual(json(polluted), before);

  ev.completedEvents.push("A3");
  ev.playerContributions[0].role = "changed";
  assert.strictEqual(json(polluted), before, "证据副本被修改后污染了 state");
});

t("getCurrentEvidence 在后续章节不返回旧章或未来章内容", function(){
  const ev = ENGINE.getCurrentEvidence(story, stAtThird);
  assert.strictEqual(ev.chapterId, "ch-3");
  assert.deepStrictEqual(ev.completedEvents, []);
  assert.deepStrictEqual(ev.anchorsCompleted, []);
  assert.deepStrictEqual(ev.playerContributions, []);
  assert.ok(!json(ev).includes("A1"));
  assert.ok(!json(ev).includes("M2"));
});

console.log(`storyengine: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
