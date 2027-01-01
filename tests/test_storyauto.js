/* P1-12 · Story 自动推进 / 速度控制纯状态机回归
 * 直接运行：node tests/test_storyauto.js
 * 覆盖：四模式与未知模式归一、Story/State 校验与缺依赖安全失败、
 * 章节完成计算（不信任调用方伪造）、L3/L4 与关系/强制门/检查点/不可跳过/用户停止、
 * 完整停止优先级、跨章 allowChapterAdvance 约定、输入不改、
 * planNext 只读计划与 explain 摘要、纯模块边界。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storyauto.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const ENGINE = require(path.join(ROOT, "www", "rp", "storyengine.js"));
const AUTO = require(MODULE_PATH);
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

function fixture(opts){
  const o = opts || {};
  const skippable = o.skippable !== false;
  const chapters = [], scenes = [], anchors = [];
  for(let i = 1; i <= 3; i++){
    const ch = `sa-ch-${i}`, sc = `sa-sc-${i}`;
    const ev = `sa-ev-${i}`, mand = `sa-mand-${i}`, role = `sa-role-${i}`;
    chapters.push({
      chapter_id: ch, order: i, arc_id: "sa-arc-1",
      title: `合成章${i}`, objective: `合成目标${i}`,
      scene_ids: [sc], required_anchor_ids: [ev, mand],
      optional_anchor_ids: [], unlock_if: [],
      checkpoint: `sa-checkpoint-${i}`
    });
    scenes.push({
      scene_id: sc, chapter_id: ch, location: `合成地点${i}`,
      time_window: "白天", allowed_actions: ["观察", "交谈"],
      skippable: skippable, anchor_ids: [ev, mand]
    });
    anchors.push({
      event_id: ev, type: "fixed", required: true, chapter_id: ch,
      predecessors: [], fixed_facts: [`合成事实${i}`],
      required_player_roles: [], completion_predicate: "event-observed",
      recovery_policy: []
    });
    anchors.push({
      event_id: mand, type: "mandatory_participation", required: true,
      chapter_id: ch, predecessors: [ev], fixed_facts: [],
      required_player_roles: [role], completion_predicate: "player-contributed",
      recovery_policy: []
    });
  }
  return {
    story_id: "sa-story", title: "合成自动推进测试故事", source_ref: "synthetic",
    version: 2, mode: "restore",
    arcs: [{ arc_id: "sa-arc-1", title: "卷", chapter_ids: ["sa-ch-1", "sa-ch-2", "sa-ch-3"] }],
    chapters, scenes, anchors
  };
}
function deltaFor(i){
  return {
    completedEvents: [`sa-ev-${i}`, `sa-mand-${i}`],
    anchorsCompleted: [`sa-ev-${i}`, `sa-mand-${i}`],
    playerContributions: [{ event_id: `sa-mand-${i}`, role: `sa-role-${i}`, contributed: true }]
  };
}

const story = fixture();
let st0 = null;
let stComplete1 = null;

/* ---------- 模块形态 / 边界 ---------- */
t("导出 API、VERSION/version 与全局注册，不覆盖既有 RP_STORY*", function(){
  assert.strictEqual(typeof AUTO.VERSION, "number");
  assert.strictEqual(AUTO.version, AUTO.VERSION);
  ["normalizeMode", "modeLabel", "evaluate", "planNext", "explain"]
    .forEach(k => assert.strictEqual(typeof AUTO[k], "function", "缺少 API: " + k));
  assert.ok(Array.isArray(AUTO.MODES));
  assert.strictEqual(globalThis.RP_STORYAUTO, AUTO);
  assert.strictEqual(globalThis.RP_STORY, STORY);
  assert.strictEqual(globalThis.RP_STORYSTATE, STATE);
  assert.strictEqual(globalThis.RP_STORYENGINE, ENGINE);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/Date\.now/.test(src));
  assert.ok(!/(sa-story|sa-ch-1|sa-sc-1|sa-ev-1|sa-mand-1|sa-role-1|合成自动推进测试故事)/.test(src));
});

/* ---------- 模式 ---------- */
t("MODES 固定为 immersive/standard/main/auto，normalizeMode 未知归 immersive", function(){
  assert.deepStrictEqual(AUTO.MODES, ["immersive", "standard", "main", "auto"]);
  assert.strictEqual(AUTO.normalizeMode("immersive"), "immersive");
  assert.strictEqual(AUTO.normalizeMode("standard"), "standard");
  assert.strictEqual(AUTO.normalizeMode("main"), "main");
  assert.strictEqual(AUTO.normalizeMode("auto"), "auto");
  assert.strictEqual(AUTO.normalizeMode(" standard "), "standard");
  assert.strictEqual(AUTO.normalizeMode("turbo"), "immersive");
  assert.strictEqual(AUTO.normalizeMode(""), "immersive");
  assert.strictEqual(AUTO.normalizeMode(null), "immersive");
  assert.strictEqual(AUTO.normalizeMode(undefined), "immersive");
  assert.strictEqual(AUTO.normalizeMode({}), "immersive");
});

t("modeLabel 四模式中文标签，未知按沉浸兜底", function(){
  assert.strictEqual(AUTO.modeLabel("immersive"), "沉浸");
  assert.strictEqual(AUTO.modeLabel("standard"), "标准");
  assert.strictEqual(AUTO.modeLabel("main"), "主线");
  assert.strictEqual(AUTO.modeLabel("auto"), "自动推进");
  assert.strictEqual(AUTO.modeLabel("weird"), "沉浸");
  assert.strictEqual(AUTO.modeLabel(null), "沉浸");
});

t("fixture 通过 RP_STORY/RP_STORYSTATE 校验，init 得到合法 state", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true, json(STORY.validateStory(story)));
  const r = ENGINE.init(story, { sessionId: "sa-session" });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(STATE.validateState(r.state).ok, true);
  assert.deepStrictEqual(r.state.completed_events, []);
  st0 = r.state;
});

/* ---------- 依赖与校验 ---------- */
t("VM 经典脚本缺依赖返回 ok:false/missing_dependency，不抛", function(){
  const ctx = { console: console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  const A = ctx.RP_STORYAUTO;
  assert.ok(A && typeof A.evaluate === "function");
  const r = A.evaluate(fixture(), ENGINE.init(fixture(), { sessionId: "sa-vm" }).state, {}, {});
  assert.strictEqual(r.ok, false);
  assert.strictEqual(r.code, "missing_dependency");
  assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  const p = A.planNext(fixture(), st0, {}, {});
  assert.strictEqual(p.ok, false);
  assert.strictEqual(p.action, "stop");
  assert.strictEqual(p.code, "missing_dependency");
});

t("VM 只有 RP_STORY 没有 STATE 或缺少 chapterCompletion 均按缺依赖处理", function(){
  const ctx1 = { console: console, RP_STORY: STORY };
  ctx1.globalThis = ctx1;
  vm.createContext(ctx1);
  vm.runInContext(src, ctx1);
  const r1 = ctx1.RP_STORYAUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "standard" });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "missing_dependency");

  const justValidate = { validateStory: STORY.validateStory };
  const ctx2 = { console: console, RP_STORY: justValidate, RP_STORYSTATE: STATE };
  ctx2.globalThis = ctx2;
  vm.createContext(ctx2);
  vm.runInContext(src, ctx2);
  const r2 = ctx2.RP_STORYAUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "standard" });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "missing_dependency");
});

t("chapterCompletion 抛错时按未完成处理，不编造章节完成", function(){
  const stub = Object.assign({}, STORY, {
    chapterCompletion: function(){ throw new Error("boom"); }
  });
  const ctx = { console: console, RP_STORY: stub, RP_STORYSTATE: STATE };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  let threw = false, r = null;
  try {
    r = ctx.RP_STORYAUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "standard" });
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.chapterComplete, false);
  assert.strictEqual(r.shouldAdvance, true);
});

t("非法/缺失 story/state 不抛改入参，返回 invalid_story/invalid_state", function(){
  const before = json({ story, state: st0 });
  const cases = [
    [null, st0, "invalid_story"],
    [{ title: "缺 ID" }, st0, "invalid_story"],
    [story, null, "invalid_state"],
    [story, { v: 1 }, "invalid_state"]
  ];
  cases.forEach(c => {
    let threw = false, r = null;
    try { r = AUTO.evaluate(c[0], c[1], {}, {}); } catch(e){ threw = true; }
    assert.strictEqual(threw, false, "evaluate 抛出异常");
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, c[2]);
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
    assert.strictEqual(r.shouldAdvance, undefined);
  });
  assert.strictEqual(json({ story, state: st0 }), before);
});

t("未知章节/场景不抛：章节按未完成，场景缺省按不可跳过", function(){
  const weird = clone(st0);
  weird.chapter_id = "sa-ch-404";
  weird.scene_id = "sa-sc-404";
  const r1 = AUTO.evaluate(story, weird, {}, { mode: "standard" });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.chapterComplete, false);
  assert.strictEqual(r1.stopReason, "scene_not_skippable");
  const r2 = AUTO.evaluate(story, weird, { sceneSkippable: true }, { mode: "standard" });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.chapterComplete, false);
  assert.strictEqual(r2.shouldAdvance, true);
});

/* ---------- 基础结果与四模式 ---------- */
t("standard 章节未完成且可跳过：允许推进，stopReason=none、reasons=[]", function(){
  const before = json(st0);
  const r = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "standard" });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(r.mode, "standard");
  assert.strictEqual(r.shouldAdvance, true);
  assert.strictEqual(r.stopReason, "none");
  assert.deepStrictEqual(r.reasons, []);
  assert.strictEqual(r.decisionLevel, "L0");
  assert.strictEqual(r.chapterId, "sa-ch-1");
  assert.strictEqual(r.sceneId, "sa-sc-1");
  assert.strictEqual(r.chapterComplete, false);
  assert.strictEqual(json(st0), before);
});

t("四模式未完成基线：immersive 停，standard/main/auto 前进", function(){
  const sig = { sceneSkippable: true };
  const ri = AUTO.evaluate(story, st0, sig, { mode: "immersive" });
  assert.strictEqual(ri.ok, true);
  assert.strictEqual(ri.mode, "immersive");
  assert.strictEqual(ri.shouldAdvance, false);
  assert.strictEqual(ri.stopReason, "mode_immersive");
  ["standard", "main", "auto"].forEach(mode => {
    const r = AUTO.evaluate(story, st0, sig, { mode: mode });
    assert.strictEqual(r.ok, true, mode + " " + json(r));
    assert.strictEqual(r.mode, mode);
    assert.strictEqual(r.shouldAdvance, true, mode + " 应可推进");
    assert.strictEqual(r.stopReason, "none");
  });
});

t("未知 mode 归 immersive 并停止；opts.mode 优先于 signals.mode", function(){
  const r = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "turbo" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.mode, "immersive");
  assert.strictEqual(r.shouldAdvance, false);
  assert.strictEqual(r.stopReason, "mode_immersive");

  const r2 = AUTO.evaluate(story, st0, { sceneSkippable: true, mode: "auto" }, { mode: "standard" });
  assert.strictEqual(r2.mode, "standard");
  assert.strictEqual(r2.shouldAdvance, true);

  const r3 = AUTO.evaluate(story, st0, { sceneSkippable: true, mode: "auto" }, {});
  assert.strictEqual(r3.mode, "auto");
  assert.strictEqual(r3.shouldAdvance, true);
});

t("章节完成：所有模式默认停在 chapter_complete（含 auto）", function(){
  const comp = ENGINE.proposeTurn(story, st0, {
    turnId: "sa-complete-1", baseVersion: st0.state_version,
    text: "完成当前章。", proposedDelta: deltaFor(1)
  });
  assert.strictEqual(comp.ok, true, json(comp));
  assert.strictEqual(comp.chapter.complete, true);
  stComplete1 = comp.state;
  const before = json(stComplete1);
  ["immersive", "standard", "main", "auto"].forEach(mode => {
    const r = AUTO.evaluate(story, stComplete1, { sceneSkippable: true }, { mode: mode });
    assert.strictEqual(r.ok, true, mode + " " + json(r));
    assert.strictEqual(r.chapterComplete, true);
    assert.strictEqual(r.shouldAdvance, false, mode + " 完成章必须停");
    assert.strictEqual(r.stopReason, "chapter_complete", mode + " 期望 chapter_complete");
  });
  assert.strictEqual(json(stComplete1), before);
});

t("chapterComplete 由模块计算，不信任 signals.chapterComplete 伪造", function(){
  const lieIncomplete = AUTO.evaluate(story, st0, {
    sceneSkippable: true, chapterComplete: true
  }, { mode: "auto" });
  assert.strictEqual(lieIncomplete.ok, true);
  assert.strictEqual(lieIncomplete.chapterComplete, false);
  assert.strictEqual(lieIncomplete.shouldAdvance, true);

  const lieComplete = AUTO.evaluate(story, stComplete1, {
    sceneSkippable: true, chapterComplete: false
  }, { mode: "auto" });
  assert.strictEqual(lieComplete.ok, true);
  assert.strictEqual(lieComplete.chapterComplete, true);
  assert.strictEqual(lieComplete.shouldAdvance, false);
  assert.strictEqual(lieComplete.stopReason, "chapter_complete");
});

t("跨章约定：只有 auto + allowChapterAdvance=true 越过 chapter_complete", function(){
  const sig = { sceneSkippable: true };
  const autoCross = AUTO.evaluate(story, stComplete1, sig, {
    mode: "auto", allowChapterAdvance: true
  });
  assert.strictEqual(autoCross.ok, true);
  assert.strictEqual(autoCross.chapterComplete, true);
  assert.strictEqual(autoCross.shouldAdvance, true);
  assert.strictEqual(autoCross.stopReason, "none");
  assert.deepStrictEqual(autoCross.reasons, []);

  const autoDefault = AUTO.evaluate(story, stComplete1, sig, {
    mode: "auto", allowChapterAdvance: false
  });
  assert.strictEqual(autoDefault.shouldAdvance, false);
  assert.strictEqual(autoDefault.stopReason, "chapter_complete");

  ["standard", "main", "immersive"].forEach(mode => {
    const r = AUTO.evaluate(story, stComplete1, sig, {
      mode: mode, allowChapterAdvance: true
    });
    assert.strictEqual(r.shouldAdvance, false, mode + " 不应跨章");
    assert.strictEqual(r.stopReason, "chapter_complete", mode + " 应停在章末");
  });

  /* 跨章许可不能越过其他硬停条件 */
  const blocked = AUTO.evaluate(story, stComplete1, {
    sceneSkippable: true, mandatoryGate: true
  }, { mode: "auto", allowChapterAdvance: true });
  assert.strictEqual(blocked.shouldAdvance, false);
  assert.strictEqual(blocked.stopReason, "mandatory_gate");
});

/* ---------- signals 单项 ---------- */
t("decisionLevel：L0/L1/L2 不停，L3/L4 停并返回对应 stopReason", function(){
  const baseSig = { sceneSkippable: true };
  ["L0", "L1", "L2"].forEach(level => {
    const r = AUTO.evaluate(story, st0, Object.assign({}, baseSig, { decisionLevel: level }), { mode: "auto" });
    assert.strictEqual(r.decisionLevel, level);
    assert.strictEqual(r.shouldAdvance, true, level + " 不应停");
  });
  const r3 = AUTO.evaluate(story, st0, Object.assign({}, baseSig, { decisionLevel: "L3" }), { mode: "auto" });
  assert.strictEqual(r3.shouldAdvance, false);
  assert.strictEqual(r3.stopReason, "decision_L3");
  assert.strictEqual(r3.decisionLevel, "L3");
  const r4 = AUTO.evaluate(story, st0, Object.assign({}, baseSig, { decisionLevel: "L4" }), { mode: "auto" });
  assert.strictEqual(r4.shouldAdvance, false);
  assert.strictEqual(r4.stopReason, "decision_L4");

  const bad = AUTO.evaluate(story, st0, Object.assign({}, baseSig, { decisionLevel: "L9" }), { mode: "auto" });
  assert.strictEqual(bad.decisionLevel, "L0");
  assert.strictEqual(bad.shouldAdvance, true);
});

t("relationStageChanged 停关系变化", function(){
  const r = AUTO.evaluate(story, st0, {
    sceneSkippable: true, relationStageChanged: true
  }, { mode: "auto" });
  assert.strictEqual(r.shouldAdvance, false);
  assert.strictEqual(r.stopReason, "relation_change");
});

t("mandatoryGate 停强制参与门", function(){
  const r = AUTO.evaluate(story, st0, {
    sceneSkippable: true, mandatoryGate: true
  }, { mode: "auto" });
  assert.strictEqual(r.shouldAdvance, false);
  assert.strictEqual(r.stopReason, "mandatory_gate");
});

t("checkpointPending 停检查点挂起", function(){
  const r = AUTO.evaluate(story, st0, {
    sceneSkippable: true, checkpointPending: true
  }, { mode: "auto" });
  assert.strictEqual(r.shouldAdvance, false);
  assert.strictEqual(r.stopReason, "checkpoint_pending");
});

t("sceneSkippable：story 默认读取、信号覆盖、false 必停", function(){
  const nonSkipStory = fixture({ skippable: false });
  const nsInit = ENGINE.init(nonSkipStory, { sessionId: "sa-ns" });
  assert.strictEqual(nsInit.ok, true);
  const rStory = AUTO.evaluate(nonSkipStory, nsInit.state, {}, { mode: "standard" });
  assert.strictEqual(rStory.shouldAdvance, false);
  assert.strictEqual(rStory.stopReason, "scene_not_skippable");

  const rOverride = AUTO.evaluate(nonSkipStory, nsInit.state, { sceneSkippable: true }, { mode: "standard" });
  assert.strictEqual(rOverride.shouldAdvance, true);

  const rFalse = AUTO.evaluate(story, st0, { sceneSkippable: false }, { mode: "standard" });
  assert.strictEqual(rFalse.shouldAdvance, false);
  assert.strictEqual(rFalse.stopReason, "scene_not_skippable");

  const nonBool = AUTO.evaluate(story, st0, { sceneSkippable: "no" }, { mode: "standard" });
  assert.strictEqual(nonBool.shouldAdvance, true, "非布尔 sceneSkippable 应回退读 story");
});

t("userStopped 最高优先停止", function(){
  const r = AUTO.evaluate(story, st0, {
    sceneSkippable: true, userStopped: true
  }, { mode: "auto" });
  assert.strictEqual(r.shouldAdvance, false);
  assert.strictEqual(r.stopReason, "user_stopped");
});

t("opts.allowAuto=false 对非 immersive 模式停止；immersive 仍报 mode_immersive", function(){
  ["standard", "main", "auto"].forEach(mode => {
    const r = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: mode, allowAuto: false });
    assert.strictEqual(r.shouldAdvance, false, mode);
    assert.strictEqual(r.stopReason, "auto_disabled", mode);
  });
  const rImm = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "immersive", allowAuto: false });
  assert.strictEqual(rImm.stopReason, "mode_immersive");
});

/* ---------- 停止优先级 ---------- */
t("优先级：全触发时 user_stopped 最高，reasons 按优先级列全", function(){
  const r = AUTO.evaluate(story, stComplete1, {
    userStopped: true,
    mandatoryGate: true,
    decisionLevel: "L4",
    relationStageChanged: true,
    checkpointPending: true,
    sceneSkippable: false,
    chapterComplete: false
  }, { mode: "immersive" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.shouldAdvance, false);
  assert.strictEqual(r.stopReason, "user_stopped");
  assert.deepStrictEqual(r.reasons, [
    "user_stopped",
    "chapter_complete",
    "mandatory_gate",
    "decision_L4",
    "relation_change",
    "checkpoint_pending",
    "scene_not_skippable",
    "mode_immersive"
  ]);
});

t("优先级：user_stopped 之后依次为 chapter_complete > mandatory_gate > L4 > relation > checkpoint > scene > mode", function(){
  const base = {
    mandatoryGate: true,
    decisionLevel: "L4",
    relationStageChanged: true,
    checkpointPending: true,
    sceneSkippable: false
  };
  const p1 = AUTO.evaluate(story, stComplete1, Object.assign({}, base), { mode: "immersive" });
  assert.strictEqual(p1.stopReason, "chapter_complete");

  const p2 = AUTO.evaluate(story, st0, Object.assign({}, base), { mode: "immersive" });
  assert.strictEqual(p2.stopReason, "mandatory_gate");

  const p3 = AUTO.evaluate(story, st0, {
    decisionLevel: "L4",
    relationStageChanged: true,
    checkpointPending: true,
    sceneSkippable: false
  }, { mode: "immersive" });
  assert.strictEqual(p3.stopReason, "decision_L4");

  const p4 = AUTO.evaluate(story, st0, {
    relationStageChanged: true,
    checkpointPending: true,
    sceneSkippable: false
  }, { mode: "immersive" });
  assert.strictEqual(p4.stopReason, "relation_change");

  const p5 = AUTO.evaluate(story, st0, {
    checkpointPending: true,
    sceneSkippable: false
  }, { mode: "immersive" });
  assert.strictEqual(p5.stopReason, "checkpoint_pending");

  const p6 = AUTO.evaluate(story, st0, { sceneSkippable: false }, { mode: "immersive" });
  assert.strictEqual(p6.stopReason, "scene_not_skippable");

  const p7 = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "immersive" });
  assert.strictEqual(p7.stopReason, "mode_immersive");

  const p8 = AUTO.evaluate(story, st0, {
    sceneSkippable: true, checkpointPending: true
  }, { mode: "standard", allowAuto: false });
  assert.strictEqual(p8.stopReason, "checkpoint_pending");

  const p9 = AUTO.evaluate(story, st0, { sceneSkippable: true }, {
    mode: "standard", allowAuto: false
  });
  assert.strictEqual(p9.stopReason, "auto_disabled");
});

/* ---------- 不改入参 / 确定性 ---------- */
t("evaluate 与 planNext 不修改 story/state/signals/opts，结果副本可安全改动", function(){
  const sig = { sceneSkippable: true, decisionLevel: "L2", lastAdvanceAt: 123 };
  const opts = { mode: "standard", allowChapterAdvance: false };
  const before = json({ story, state: st0, sig, opts });
  const r = AUTO.evaluate(story, st0, sig, opts);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.shouldAdvance, true);
  const p = AUTO.planNext(story, st0, sig, opts);
  assert.strictEqual(p.ok, true);
  assert.strictEqual(p.action, "continue");
  assert.strictEqual(json({ story, state: st0, sig, opts }), before);
  r.reasons.push("tampered");
  p.reasons.push("tampered");
  assert.strictEqual(json({ story, state: st0, sig, opts }), before);

  const rAgain = AUTO.evaluate(story, st0, sig, opts);
  assert.deepStrictEqual(rAgain.reasons, []);
  assert.strictEqual(rAgain.stopReason, "none");
});

t("lastAdvanceAt 可缺省/可传入但不参与判定，不引入定时行为", function(){
  const r1 = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "auto" });
  const r2 = AUTO.evaluate(story, st0, {
    sceneSkippable: true, lastAdvanceAt: 1700000000000
  }, { mode: "auto" });
  assert.strictEqual(r1.shouldAdvance, r2.shouldAdvance);
  assert.strictEqual(r1.stopReason, r2.stopReason);
  assert.strictEqual(r1.decisionLevel, r2.decisionLevel);
});

/* ---------- planNext / explain ---------- */
t("planNext 只返回 stop/continue 计划，不提交状态、不切章", function(){
  const before = json({ story, state: st0 });
  const cont = AUTO.planNext(story, st0, { sceneSkippable: true }, { mode: "main" });
  assert.strictEqual(cont.ok, true);
  assert.strictEqual(cont.action, "continue");
  assert.strictEqual(cont.mode, "main");
  assert.strictEqual(cont.stopReason, "none");
  assert.strictEqual(cont.chapterId, "sa-ch-1");
  assert.strictEqual(cont.sceneId, "sa-sc-1");
  assert.strictEqual(cont.shouldAdvance, true);
  assert.strictEqual(json({ story, state: st0 }), before);
  assert.strictEqual(st0.state_version, 0);
  assert.strictEqual(st0.chapter_id, "sa-ch-1");

  const stop = AUTO.planNext(story, stComplete1, { sceneSkippable: true }, { mode: "auto" });
  assert.strictEqual(stop.ok, true);
  assert.strictEqual(stop.action, "stop");
  assert.strictEqual(stop.stopReason, "chapter_complete");
  assert.strictEqual(stop.shouldAdvance, false);
  assert.deepStrictEqual(stop.reasons, ["chapter_complete"]);

  const bad = AUTO.planNext({ title: "坏" }, st0, {}, {});
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.action, "stop");
  assert.strictEqual(bad.code, "invalid_story");
  assert.strictEqual(bad.stopReason, "invalid_story");
  assert.strictEqual(bad.shouldAdvance, false);
});

t("explain 对推进/停止/错误/空输入都返回短摘要且不抛", function(){
  const adv = AUTO.evaluate(story, st0, { sceneSkippable: true }, { mode: "standard" });
  const stop = AUTO.evaluate(story, st0, { sceneSkippable: true, mandatoryGate: true }, { mode: "auto" });
  const bad = AUTO.evaluate(null, st0, {}, {});
  const s1 = AUTO.explain(adv);
  const s2 = AUTO.explain(stop);
  const s3 = AUTO.explain(bad);
  const s4 = AUTO.explain(null);
  assert.strictEqual(typeof s1, "string");
  assert.ok(s1.indexOf("standard") >= 0 && s1.indexOf("advance") >= 0);
  assert.ok(s2.indexOf("auto") >= 0 && s2.indexOf("mandatory_gate") >= 0);
  assert.ok(s3.indexOf("invalid_story") >= 0);
  assert.ok(s4.length > 0);
});

t("未完成第二/三章状态同样可正常评估（不越过未完成章）", function(){
  const comp2 = ENGINE.proposeTurn(story, stComplete1, {
    turnId: "sa-advance-1", baseVersion: stComplete1.state_version,
    text: "进入下一章。", proposedDelta: { chapterId: "sa-ch-2", sceneId: "sa-sc-2" }
  });
  assert.strictEqual(comp2.ok, true, json(comp2));
  const st2 = comp2.state;
  assert.strictEqual(st2.chapter_id, "sa-ch-2");
  const r = AUTO.evaluate(story, st2, { sceneSkippable: true }, { mode: "auto" });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.chapterComplete, false);
  assert.strictEqual(r.shouldAdvance, true);
  assert.strictEqual(r.chapterId, "sa-ch-2");
});

console.log(`storyauto: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
