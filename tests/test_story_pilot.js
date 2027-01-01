/* P1-6a · 试点 Story authoring（《爱与家庭》后续旧账三章）纯逻辑链回归
 * 直接运行：node tests/test_story_pilot.js
 * 覆盖：人工审核 authoring → RP_STORYCOMPILER → RP_STORY → RP_STORYENGINE → RP_STORYSTATE；
 * 元数据保留、ch-1/sc-1 初始化、无证据/无玩家贡献不完成、强制锚点与 fixed 锚点推进、
 * advanceChapter 切章/幂等/无下一章、未知事件与跳章拒绝。 */
"use strict";
const assert = require("assert");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const ENGINE = require(path.join(ROOT, "www", "rp", "storyengine.js"));
const COMPILER = require(path.join(ROOT, "www", "rp", "storycompiler.js"));
const PILOT = require(path.join(ROOT, "www", "data", "story_pilot_olddebt.js"));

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
const chapterOf = (story, id) => story.chapters.find(c => c.chapter_id === id);
const sceneOf = (story, id) => story.scenes.find(s => s.scene_id === id);
const anchorOf = (story, id) => story.anchors.find(a => a.event_id === id);

function proposeComplete(story, state, mandatoryId, fixedId, turnId){
  const r = ENGINE.proposeTurn(story, state, {
    turnId,
    baseVersion: state.state_version,
    text: "玩家完成本章行动。",
    proposedDelta: {
      completedEvents: [mandatoryId, fixedId],
      anchorsCompleted: [mandatoryId, fixedId],
      playerContributions: [{ event_id: mandatoryId, role: "江柏" }]
    }
  });
  assert.strictEqual(r.ok, true, "proposeTurn 失败: " + json(r));
  return r;
}

let story = null;
let st = null;

/* ---------- 模块挂载与 authoring 入口 ---------- */
t("四个 RP 模块与 pilot 全局导出均可用", function(){
  assert.strictEqual(globalThis.RP_STORY, STORY);
  assert.strictEqual(globalThis.RP_STORYSTATE, STATE);
  assert.strictEqual(globalThis.RP_STORYENGINE, ENGINE);
  assert.strictEqual(globalThis.RP_STORYCOMPILER, COMPILER);
  assert.strictEqual(globalThis.__FS_STORY_PILOT_AUTHORING__, PILOT);
  assert.strictEqual(PILOT.story_id, "distill_pkg_my43x5m2_bqf0");
  assert.strictEqual(PILOT.title, "爱与家庭 · 后续旧账");
  assert.strictEqual(PILOT.source_ref, "licensed-or-original-pilot");
  assert.strictEqual(PILOT.version, 1);
  assert.strictEqual(PILOT.mode, "restore");
  assert.strictEqual(PILOT.review.approved, true);
  assert.strictEqual(PILOT.north_star, "天亮前弄清 87 万旧账，把珺珺安全带回来");
});

/* ---------- compile → RP_STORY.validateStory ---------- */
t("compile(pilot) 成功且 Story 通过 RP_STORY.validateStory", function(){
  const before = json(PILOT);
  const res = COMPILER.compile(PILOT);
  assert.strictEqual(res.ok, true, json(res));
  assert.ok(Array.isArray(res.errors) && res.errors.length === 0);
  story = res.story;
  const vr = STORY.validateStory(story);
  assert.strictEqual(vr.ok, true, json(vr));
  assert.strictEqual(json(PILOT), before, "compile 不得修改 pilot authoring");
});

t("review 与 north_star 保留为规范字段", function(){
  assert.ok(story);
  assert.strictEqual(story.story_id, "distill_pkg_my43x5m2_bqf0");
  assert.strictEqual(story.title, "爱与家庭 · 后续旧账");
  assert.strictEqual(story.source_ref, "licensed-or-original-pilot");
  assert.strictEqual(story.version, 1);
  assert.strictEqual(story.mode, "restore");
  assert.strictEqual(story.north_star, "天亮前弄清 87 万旧账，把珺珺安全带回来");
  assert.strictEqual(story.northStar, undefined);
  assert.strictEqual(story.review.approved, true);
  assert.deepStrictEqual(story.review, PILOT.review);
  assert.deepStrictEqual(story.compile_meta.review, PILOT.review);
});

t("编译试点后保留 judge_rules 禁止词规则", function(){
  assert.ok(story);
  assert.ok(Array.isArray(story.judge_rules) && story.judge_rules.length >= 1);
  const rule = story.judge_rules.find(r => r
    && r.id === "pilot_forbidden_absences");
  assert.ok(rule, "缺少试点禁止词规则: " + json(story.judge_rules));
  assert.strictEqual(rule.kind, "forbidden_terms");
  assert.deepStrictEqual(rule.terms, ["去美国", "骑马去美国", "离开本市"]);
  assert.strictEqual(rule.mode, "hard");
  assert.strictEqual(rule.code, "forbidden_action");
  assert.strictEqual(rule.reason,
    "当前章行动必须留在旧账与旧码头线内，不能离开本市");
  assert.strictEqual(rule.decision_level, "L3");
});

t("三章章节目标元数据完整且统一为 snake_case", function(){
  assert.ok(story);
  const expected = [
    {
      id: "ch-1", title: "验纸", order: 1,
      objective: "拿到老季的底册，或确认老季肯当面验纸",
      cost: "童叶不能同行；江柏必须选谁留下看珺珺",
      opponent: "老方 / 老季的沉默 / 童叶",
      deadline: "天亮前", deadline_turns: 12,
      end_hook: "底册缺页，地址指向城南",
      next_question: "谁去城南，谁留下"
    },
    {
      id: "ch-2", title: "对账", order: 2,
      objective: "87 万的来路与签字人被证实",
      cost: "石望舒或童叶其中一个失去对局面的控制",
      opponent: "童叶 / 老方 / 背后签字人",
      deadline: "后半夜", deadline_turns: 14,
      end_hook: "签字人反咬，旧账升级",
      next_question: "谁背锅，公开多少"
    },
    {
      id: "ch-3", title: "收束", order: 3,
      objective: "旧账定性、珺珺安全；三人关系不可逆地重组",
      cost: "至少一个人离开 / 背责 / 失去信任",
      opponent: "最后期限 / 旧账本身",
      deadline: "天亮前", deadline_turns: 16,
      end_hook: "结局钩子",
      next_question: "下一段留白"
    }
  ];
  assert.strictEqual(story.chapters.length, 3);
  expected.forEach(function(exp){
    const ch = chapterOf(story, exp.id);
    assert.ok(ch, "缺少章节 " + exp.id);
    assert.strictEqual(ch.title, exp.title);
    assert.strictEqual(ch.order, exp.order);
    assert.strictEqual(ch.objective, exp.objective);
    assert.strictEqual(ch.cost, exp.cost);
    assert.strictEqual(ch.opponent, exp.opponent);
    assert.strictEqual(ch.deadline, exp.deadline);
    assert.strictEqual(ch.deadline_turns, exp.deadline_turns);
    assert.strictEqual(ch.end_hook, exp.end_hook);
    assert.strictEqual(ch.next_question, exp.next_question);
    assert.strictEqual(ch.deadlineTurns, undefined);
    assert.strictEqual(ch.endHook, undefined);
    assert.strictEqual(ch.nextQuestion, undefined);
  });
});

t("每章 1 scene；每章 mandatory + fixed，ch-1 另有 optional 不阻塞", function(){
  assert.ok(story);
  const spec = [
    { ch: "ch-1", sc: "sc-1", mandatory: "A1", fixed: "A2", optional: ["O1"] },
    { ch: "ch-2", sc: "sc-2", mandatory: "B1", fixed: "B2", optional: [] },
    { ch: "ch-3", sc: "sc-3", mandatory: "C1", fixed: "C2", optional: [] }
  ];
  spec.forEach(function(s){
    const ch = chapterOf(story, s.ch);
    assert.deepStrictEqual(ch.scene_ids, [s.sc]);
    const sc = sceneOf(story, s.sc);
    assert.ok(sc && sc.chapter_id === s.ch);
    assert.deepStrictEqual(ch.required_anchor_ids, [s.mandatory, s.fixed]);
    assert.deepStrictEqual(ch.optional_anchor_ids, s.optional);
    const mandatory = anchorOf(story, s.mandatory);
    assert.strictEqual(mandatory.type, "mandatory_participation");
    assert.strictEqual(mandatory.required, true);
    assert.strictEqual(mandatory.chapter_id, s.ch);
    assert.ok(mandatory.required_player_roles.indexOf("江柏") >= 0);
    assert.strictEqual(mandatory.completion_predicate, "player_contributed");
    const fixed = anchorOf(story, s.fixed);
    assert.strictEqual(fixed.type, "fixed");
    assert.strictEqual(fixed.required, true);
    assert.strictEqual(fixed.chapter_id, s.ch);
    assert.ok(Array.isArray(fixed.fixed_facts) && fixed.fixed_facts.length > 0);
    assert.ok(typeof fixed.completion_predicate === "string"
      && fixed.completion_predicate.trim().length > 0);
  });
  const o1 = anchorOf(story, "O1");
  assert.strictEqual(o1.type, "optional");
  assert.notStrictEqual(o1.required, true);
  assert.strictEqual(o1.chapter_id, "ch-1");
  assert.ok(anchorOf(story, "B1").predecessors.indexOf("A2") >= 0);
  assert.ok(anchorOf(story, "C1").predecessors.indexOf("B2") >= 0);
});

/* ---------- init / 无证据 / 无贡献 ---------- */
t("engine.init 从 ch-1/sc-1 创建 WorldState，不自动完成锚点", function(){
  assert.ok(story);
  const r = ENGINE.init(story, { sessionId: "pilot-sess-1" });
  assert.strictEqual(r.ok, true, json(r));
  st = r.state;
  assert.strictEqual(st.chapter_id, "ch-1");
  assert.strictEqual(st.scene_id, "sc-1");
  assert.strictEqual(st.state_version, 0);
  assert.deepStrictEqual(st.completed_events, []);
  assert.deepStrictEqual(st.anchors_completed, []);
  assert.strictEqual(STATE.validateState(st).ok, true);
  assert.strictEqual(ENGINE.currentChapter(story, st).chapter_id, "ch-1");
  assert.strictEqual(ENGINE.currentScene(story, st).scene_id, "sc-1");
  assert.strictEqual(ENGINE.chapterUnlocked(story, st, "ch-2"), false);
  assert.strictEqual(ENGINE.chapterUnlocked(story, st, "ch-3"), false);
});

t("无证据 proposeTurn 后 ch-1 不完成", function(){
  const before = json(st);
  const r = ENGINE.proposeTurn(story, st, {
    turnId: "pilot-empty", baseVersion: st.state_version,
    text: "只有正文，没有事件证据。", eventEvidence: [],
    proposedDelta: {}
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter.complete, false);
  assert.ok(r.chapter.missing.indexOf("A1") >= 0);
  assert.ok(r.chapter.missing.indexOf("A2") >= 0);
  assert.ok(r.chapter.reasons.length > 0);
  assert.strictEqual(r.state.chapter_id, "ch-1");
  assert.deepStrictEqual(r.state.completed_events, []);
  assert.strictEqual(json(st), before);
  st = r.state;
});

t("只有 fixed+mandatory 事件但无玩家贡献：mandatory 缺失且不能切章", function(){
  const before = json(st);
  const r = ENGINE.proposeTurn(story, st, {
    turnId: "pilot-no-contrib", baseVersion: st.state_version,
    text: "正文声称已完成。",
    proposedDelta: {
      completedEvents: ["A1", "A2"],
      anchorsCompleted: ["A1", "A2"],
      playerContributions: []
    }
  });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.chapter.complete, false);
  assert.ok(r.chapter.missing.indexOf("A1") >= 0);
  assert.ok(r.chapter.reasons.some(x => String(x).indexOf("player contribution") >= 0));
  assert.ok(r.chapter.missing.indexOf("O1") < 0);
  const adv = ENGINE.advanceChapter(story, r.state, {
    turnId: "pilot-adv-early", baseVersion: r.state.state_version
  });
  assert.strictEqual(adv.ok, false);
  assert.strictEqual(adv.code, "chapter_incomplete");
  assert.strictEqual(json(adv.state), json(r.state));
  assert.strictEqual(json(st), before);
  st = r.state;
});

/* ---------- 三章推进 ---------- */
t("补玩家贡献后 ch-1 完成，optional O1 未完成不阻塞", function(){
  const r = proposeComplete(story, st, "A1", "A2", "pilot-ch1-contrib");
  assert.strictEqual(r.chapter.complete, true, json(r.chapter));
  assert.deepStrictEqual(r.chapter.missing, []);
  assert.deepStrictEqual(r.chapter.reasons, []);
  assert.ok(r.state.completed_events.indexOf("A1") >= 0);
  assert.ok(r.state.completed_events.indexOf("A2") >= 0);
  assert.ok(!r.state.completed_events.includes("O1"));
  assert.ok(r.state.player_contributions.some(c =>
    c && c.event_id === "A1" && c.role === "江柏"));
  st = r.state;
});

t("ch-1 advanceChapter 切到 ch-2/sc-2，重复 turnId 幂等不重复切章", function(){
  const before = json(st);
  const adv = ENGINE.advanceChapter(story, st, {
    turnId: "pilot-adv-1", baseVersion: st.state_version, text: "进入对账"
  });
  assert.strictEqual(adv.ok, true, json(adv));
  assert.strictEqual(adv.duplicate, false);
  assert.strictEqual(adv.state.chapter_id, "ch-2");
  assert.strictEqual(adv.state.scene_id, "sc-2");
  assert.strictEqual(adv.state.state_version, st.state_version + 1);
  assert.ok(!adv.state.completed_events.includes("B1"));
  assert.ok(!adv.state.completed_events.includes("B2"));
  assert.strictEqual(ENGINE.chapterUnlocked(story, adv.state, "ch-3"), false);
  assert.strictEqual(json(st), before);

  const atCh2 = adv.state;
  const beforeDup = json(atCh2);
  const dup = ENGINE.advanceChapter(story, atCh2, {
    turnId: "pilot-adv-1", baseVersion: st.state_version, text: "进入对账"
  });
  assert.strictEqual(dup.ok, true, json(dup));
  assert.strictEqual(dup.duplicate, true);
  assert.strictEqual(dup.state.chapter_id, "ch-2");
  assert.strictEqual(dup.state.scene_id, "sc-2");
  assert.strictEqual(json(dup.state), beforeDup);
  assert.strictEqual(json(atCh2), beforeDup);
  st = atCh2;
});

t("ch-2 未完成时不能跳 ch-3；补贡献后完成并切到 ch-3/sc-3", function(){
  const atCh2 = st;
  const beforeSkip = json(atCh2);
  const skip = ENGINE.proposeTurn(story, atCh2, {
    turnId: "pilot-skip-ch3", baseVersion: atCh2.state_version,
    proposedDelta: { chapterId: "ch-3", sceneId: "sc-3" }
  });
  assert.strictEqual(skip.ok, false);
  assert.strictEqual(skip.code, "invalid_target");
  assert.strictEqual(json(skip.state), beforeSkip);
  assert.strictEqual(json(atCh2), beforeSkip);

  const r = proposeComplete(story, atCh2, "B1", "B2", "pilot-ch2-contrib");
  assert.strictEqual(r.chapter.complete, true, json(r.chapter));
  assert.deepStrictEqual(r.chapter.missing, []);
  const adv = ENGINE.advanceChapter(story, r.state, {
    baseVersion: r.state.state_version
  });
  assert.strictEqual(adv.ok, true, json(adv));
  assert.strictEqual(adv.duplicate, false);
  assert.strictEqual(adv.state.chapter_id, "ch-3");
  assert.strictEqual(adv.state.scene_id, "sc-3");
  const lastTurn = adv.state.turn_log[adv.state.turn_log.length - 1];
  assert.strictEqual(lastTurn.turn_id, "chapter:ch-2:ch-3");
  assert.ok(!adv.state.completed_events.includes("C1"));
  assert.ok(!adv.state.completed_events.includes("C2"));
  st = adv.state;
});

t("ch-3 完成后 advanceChapter 返回 no_next_chapter，不伪成功", function(){
  const r = proposeComplete(story, st, "C1", "C2", "pilot-ch3-contrib");
  assert.strictEqual(r.chapter.complete, true, json(r.chapter));
  assert.deepStrictEqual(r.chapter.missing, []);
  const done = r.state;
  const before = json(done);
  const adv = ENGINE.advanceChapter(story, done, {
    turnId: "pilot-adv-end", baseVersion: done.state_version
  });
  assert.strictEqual(adv.ok, false);
  assert.strictEqual(adv.code, "no_next_chapter");
  assert.strictEqual(json(adv.state), before);
  assert.strictEqual(json(done), before);
  assert.strictEqual(done.chapter_id, "ch-3");
  st = done;
});

/* ---------- 未知事件 / 跳章仍被拒绝 ---------- */
t("新会话中未知事件、跳章与未知贡献仍被 RP_STORYENGINE 拒绝", function(){
  const fresh = ENGINE.init(story, { sessionId: "pilot-reject" });
  assert.strictEqual(fresh.ok, true, json(fresh));
  const s0 = fresh.state;
  const before = json(s0);

  const unknown = ENGINE.proposeTurn(story, s0, {
    turnId: "pilot-rej-unknown", baseVersion: 0,
    proposedDelta: { completedEvents: ["GHOST"] }
  });
  assert.strictEqual(unknown.ok, false);
  assert.strictEqual(unknown.code, "unknown_event");
  assert.strictEqual(json(unknown.state), before);

  const skip2 = ENGINE.proposeTurn(story, s0, {
    turnId: "pilot-rej-skip2", baseVersion: 0,
    proposedDelta: { chapterId: "ch-2", sceneId: "sc-2" }
  });
  assert.strictEqual(skip2.ok, false);
  assert.strictEqual(skip2.code, "invalid_target");
  assert.strictEqual(json(skip2.state), before);

  const skip3 = ENGINE.proposeTurn(story, s0, {
    turnId: "pilot-rej-skip3", baseVersion: 0,
    proposedDelta: { chapterId: "ch-3", sceneId: "sc-3" }
  });
  assert.strictEqual(skip3.ok, false);
  assert.strictEqual(skip3.code, "invalid_target");

  const badContrib = ENGINE.proposeTurn(story, s0, {
    turnId: "pilot-rej-contrib", baseVersion: 0,
    proposedDelta: { playerContributions: [{ event_id: "GHOST", role: "江柏" }] }
  });
  assert.strictEqual(badContrib.ok, false);
  assert.strictEqual(badContrib.code, "invalid_contribution");
  assert.strictEqual(json(s0), before);
});

console.log("storypilot: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
