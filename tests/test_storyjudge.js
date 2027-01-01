/* P1-7 · Action Adjudicator 确定性规则层回归
 * 直接运行：node tests/test_storyjudge.js
 * 覆盖：规则编译、上下文/章节/事件/动作/禁用词/必需词判定、
 * 软硬结果与 decisionLevel、skipLlm、checkProposal、explain、
 * 非法输入不抛不改入参、源模块边界。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storyjudge.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const ENGINE = require(path.join(ROOT, "www", "rp", "storyengine.js"));
const JUDGE = require(MODULE_PATH);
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
const LEVELS = ["L0", "L1", "L2", "L3", "L4"];
function validLevel(r){
  assert.ok(LEVELS.indexOf(r.decisionLevel) >= 0,
    "非法 decisionLevel: " + r.decisionLevel);
}

function fixture(){
  const chapters = [], scenes = [], anchors = [];
  for(let i = 1; i <= 3; i++){
    const ch = `jd-ch-${i}`, sc = `jd-sc-${i}`;
    const ev = `jd-ev-${i}`, mand = `jd-mand-${i}`, role = `jd-role-${i}`;
    chapters.push({
      chapter_id: ch, order: i, arc_id: "jd-arc-1",
      title: `合成章${i}`, objective: `合成目标${i}`,
      scene_ids: [sc], required_anchor_ids: [ev, mand],
      optional_anchor_ids: [], unlock_if: [],
      checkpoint: `jd-checkpoint-${i}`
    });
    scenes.push({
      scene_id: sc, chapter_id: ch, location: `合成地点${i}`,
      time_window: "白天", allowed_actions: ["观察", "交谈"],
      skippable: false, anchor_ids: [ev, mand]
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
    story_id: "jd-story", title: "合成测试故事", source_ref: "synthetic",
    version: 2, mode: "restore",
    arcs: [{ arc_id: "jd-arc-1", title: "卷", chapter_ids: ["jd-ch-1", "jd-ch-2", "jd-ch-3"] }],
    chapters, scenes, anchors
  };
}
function completeChapter(story, baseState, i, turnId){
  const r = ENGINE.proposeTurn(story, baseState, {
    turnId: turnId, baseVersion: baseState.state_version,
    text: "玩家完成了合成章行动。",
    proposedDelta: {
      completedEvents: [`jd-ev-${i}`, `jd-mand-${i}`],
      anchorsCompleted: [`jd-ev-${i}`, `jd-mand-${i}`],
      playerContributions: [{
        event_id: `jd-mand-${i}`, role: `jd-role-${i}`, contributed: true
      }]
    }
  });
  assert.strictEqual(r.ok, true, "completeChapter propose 失败: " + json(r));
  return r.state;
}

const story = fixture();
let st0;

/* ---------- 模块形态 / 边界 ---------- */
t("导出 API、VERSION/version 与全局注册", function(){
  assert.strictEqual(typeof JUDGE.VERSION, "number");
  assert.strictEqual(typeof JUDGE.version, "number");
  ["compileRules", "checkIntent", "checkProposal", "explain"]
    .forEach(k => assert.strictEqual(typeof JUDGE[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_STORYJUDGE, JUDGE);
  assert.strictEqual(globalThis.RP_STORY, STORY);
  assert.strictEqual(globalThis.RP_STORYENGINE, ENGINE);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 名称", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/(jd-story|jd-ch-1|jd-sc-1|jd-ev-1|jd-mand-1|jd-role-1|合成测试故事)/.test(src));
});

/* ---------- fixture 与上下文校验 ---------- */
t("fixture 通过 RP_STORY 校验，init 得到合法 state", function(){
  assert.strictEqual(STORY.validateStory(story).ok, true);
  const r = ENGINE.init(story, { sessionId: "jd-session" });
  assert.strictEqual(r.ok, true, json(r));
  assert.strictEqual(STATE.validateState(r.state).ok, true);
  st0 = r.state;
});

t("非法 story/state/空输入返回 invalid_context，不抛且不改入参", function(){
  const before = json({ story, state: st0 });
  const cases = [
    [null, st0],
    [{ title: "缺字段" }, st0],
    [story, null],
    [story, {}],
    [story, { v: 1, story_id: "x" }]
  ];
  for(const [s, st] of cases){
    let threw = false, r;
    try { r = JUDGE.checkIntent(s, st, { text: "观察四周" }); }
    catch(e){ threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "invalid_context");
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
    assert.strictEqual(r.feasible, false);
    assert.strictEqual(r.needLlm, false);
    validLevel(r);
  }
  assert.strictEqual(json({ story, state: st0 }), before);
});

t("state 属于其他 story 或当前章场景不存在时返回 invalid_context", function(){
  const wrong = clone(st0);
  wrong.story_id = "other-story";
  const r1 = JUDGE.checkIntent(story, wrong, { text: "观察四周" });
  assert.strictEqual(r1.ok, false);
  assert.strictEqual(r1.code, "invalid_context");
  const gone = clone(st0);
  gone.chapter_id = "jd-ch-404";
  const r2 = JUDGE.checkIntent(story, gone, { text: "观察四周" });
  assert.strictEqual(r2.ok, false);
  assert.strictEqual(r2.code, "invalid_context");
});

t("非法 intent 返回 ok:false 且不抛", function(){
  const cases = [null, {}, { text: 123 }, { text: "x", completedEvents: "not-array" }];
  for(const it of cases){
    let threw = false, r;
    try { r = JUDGE.checkIntent(story, st0, it); }
    catch(e){ threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(r.ok, false);
    assert.strictEqual(r.code, "invalid_intent");
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0);
  }
});

/* ---------- 正常 / 章节边界 / 事件 ---------- */
t("当前章当前场景合法文本：feasible、needLlm，且不改入参", function(){
  const intent = { text: "我先观察四周，再和同伴交谈。" };
  const before = json({ story, state: st0, intent });
  const r = JUDGE.checkIntent(story, st0, intent);
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.feasible, true);
  assert.strictEqual(r.hardBlock, false);
  assert.strictEqual(r.needLlm, true);
  assert.strictEqual(r.code, "ok");
  assert.ok(Array.isArray(r.reasons));
  validLevel(r);
  assert.strictEqual(json({ story, state: st0, intent }), before);
});

t("当前章目标放行；未解锁/未知目标章硬拒绝 locked_chapter", function(){
  const ok = JUDGE.checkIntent(story, st0, { text: "继续", target_chapter: "jd-ch-1" });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.hardBlock, false);
  const locked = JUDGE.checkIntent(story, st0, { text: "去下一章", target_chapter: "jd-ch-2" });
  assert.strictEqual(locked.ok, true);
  assert.strictEqual(locked.code, "locked_chapter");
  assert.strictEqual(locked.feasible, false);
  assert.strictEqual(locked.hardBlock, true);
  assert.strictEqual(locked.needLlm, false);
  assert.ok(locked.reasons.length > 0);
  assert.ok(["L3", "L4"].includes(locked.decisionLevel));
  const unknown = JUDGE.checkIntent(story, st0, { text: "去未知章", target_chapter: "jd-ch-404" });
  assert.strictEqual(unknown.code, "locked_chapter");
  assert.strictEqual(unknown.hardBlock, true);
  assert.ok(["L3", "L4"].includes(unknown.decisionLevel));
});

t("完成前一章后下一章解锁，未解锁的再下一章仍硬拒绝", function(){
  const st1 = completeChapter(story, st0, 1, "jd-complete-1");
  const r2 = JUDGE.checkIntent(story, st1, { text: "进入第二章", target_chapter: "jd-ch-2" });
  assert.strictEqual(r2.ok, true);
  assert.strictEqual(r2.hardBlock, false);
  assert.strictEqual(r2.feasible, true);
  const r3 = JUDGE.checkIntent(story, st1, { text: "跳过第二章", target_chapter: "jd-ch-3" });
  assert.strictEqual(r3.code, "locked_chapter");
  assert.strictEqual(r3.hardBlock, true);
});

t("未知 completedEvents/anchorsCompleted 硬拒绝 unknown_event；已知事件与纯文本不误伤", function(){
  const r1 = JUDGE.checkIntent(story, st0, {
    text: "我宣布已经完成。", completedEvents: ["jd-ev-1", "GHOST-1"]
  });
  assert.strictEqual(r1.ok, true);
  assert.strictEqual(r1.code, "unknown_event");
  assert.strictEqual(r1.feasible, false);
  assert.strictEqual(r1.hardBlock, true);
  assert.strictEqual(r1.needLlm, false);
  assert.ok(r1.reasons.some(x => x.includes("GHOST-1")));
  const r2 = JUDGE.checkIntent(story, st0, {
    text: "我宣布已经完成。", anchorsCompleted: ["GHOST-2"]
  });
  assert.strictEqual(r2.code, "unknown_event");
  assert.strictEqual(r2.hardBlock, true);
  assert.ok(r2.reasons.some(x => x.includes("GHOST-2")));
  const before = json(st0);
  const r3 = JUDGE.checkIntent(story, st0, {
    text: "我只是提到 jd-ev-1 这个编号，并未提交事件。"
  });
  assert.strictEqual(r3.ok, true);
  assert.strictEqual(r3.hardBlock, false);
  assert.strictEqual(json(st0), before, "checkIntent 修改了 state");
  const r4 = JUDGE.checkIntent(story, st0, {
    text: "确认已知事件", completedEvents: ["jd-ev-1"], anchorsCompleted: ["jd-ev-1"]
  });
  assert.strictEqual(r4.hardBlock, false);
  assert.strictEqual(json(st0), before, "intent 中的事件不应自动写入 state");
});

/* ---------- 场景动作 / 编译规则 ---------- */
t("场景 allowed_actions 不允许的 action_type 给软结果 action_not_allowed", function(){
  const soft = JUDGE.checkIntent(story, st0, {
    text: "我直接攻击对方。", action_type: "攻击"
  });
  assert.strictEqual(soft.ok, true);
  assert.strictEqual(soft.feasible, true);
  assert.strictEqual(soft.hardBlock, false);
  assert.strictEqual(soft.code, "action_not_allowed");
  assert.strictEqual(soft.needLlm, true);
  assert.strictEqual(soft.decisionLevel, "L2");
  assert.ok(soft.reasons.length > 0);
  const normal = JUDGE.checkIntent(story, st0, {
    text: "我观察四周。", action_type: "观察"
  });
  assert.strictEqual(normal.code, "ok");
  assert.strictEqual(normal.hardBlock, false);
});

t("compileRules 支持三类规则并保持配置不变", function(){
  const spec = {
    forbidden_terms: [{ id: "f1", terms: ["挥拳", "投掷"], code: "NO_VIOLENCE", reason: "禁止暴力动作" }],
    required_terms: [
      { id: "r1", terms: ["询问", "打听"], code: "NEED_ASK", reason: "需要先询问", mode: "hard" },
      { id: "r2", terms: ["道谢"], code: "SUGGEST_THANKS", reason: "建议道谢" }
    ],
    allowed_actions: ["观察", "交谈"]
  };
  const before = json(spec);
  const cr = JUDGE.compileRules(spec);
  assert.strictEqual(cr.ok, true, json(cr));
  assert.deepStrictEqual(cr.errors, []);
  assert.strictEqual(cr.rules.length, 4);
  const kinds = cr.rules.map(r => r.kind);
  assert.deepStrictEqual(kinds,
    ["forbidden_terms", "required_terms", "required_terms", "allowed_actions"]);
  assert.strictEqual(cr.rules[0].code, "NO_VIOLENCE");
  assert.strictEqual(cr.rules[1].mode, "hard");
  assert.strictEqual(cr.rules[2].mode, "soft");
  assert.strictEqual(cr.rules[3].actions.length, 2);
  assert.strictEqual(json(spec), before, "compileRules 修改了配置");
});

t("compileRules(null/空/空数组) 返回合法空规则，不抛", function(){
  for(const spec of [null, undefined, {}, []]){
    let threw = false, r;
    try { r = JUDGE.compileRules(spec); }
    catch(e){ threw = true; }
    assert.strictEqual(threw, false);
    assert.strictEqual(r.ok, true);
    assert.ok(Array.isArray(r.rules) && r.rules.length === 0);
    assert.ok(Array.isArray(r.errors) && r.errors.length === 0);
  }
});

t("compileRules 对未知/非法规则返回 errors，不抛异常", function(){
  const badSpecs = [
    "not-an-object",
    123,
    { unknown_rule_type: [] },
    { forbidden_terms: "not-array" },
    { forbidden_terms: [{ id: "bad", terms: "not-array" }] },
    { forbidden_terms: [{ id: "bad", terms: [] }] },
    { forbidden_terms: [{ id: "bad", terms: ["x"], reason: 3 }] },
    { required_terms: [{ id: "bad", terms: ["x"], mode: "maybe" }] },
    { allowed_actions: [123] },
    { allowed_actions: [{ id: "bad", actions: [] }] }
  ];
  for(const spec of badSpecs){
    const before = json(spec);
    let threw = false, r;
    try { r = JUDGE.compileRules(spec); }
    catch(e){ threw = true; }
    assert.strictEqual(threw, false, "抛出: " + before);
    assert.strictEqual(r.ok, false, "应失败: " + before);
    assert.ok(Array.isArray(r.errors) && r.errors.length > 0, "缺少 errors: " + before);
    assert.strictEqual(json(spec), before, "非法规则输入被修改: " + before);
  }
});

t("checkIntent 接受已编译结果或 rules 数组；非法规则返回 invalid_rules 不抛", function(){
  const cr = JUDGE.compileRules({
    forbidden_terms: [{ id: "f1", terms: ["挥拳"], code: "NO_VIOLENCE", reason: "禁止暴力动作" }]
  });
  const hit1 = JUDGE.checkIntent(story, st0, { text: "我挥拳。" }, { rules: cr });
  assert.strictEqual(hit1.code, "NO_VIOLENCE");
  assert.strictEqual(hit1.hardBlock, true);
  const hit2 = JUDGE.checkIntent(story, st0, { text: "我挥拳。" }, { rules: cr.rules });
  assert.strictEqual(hit2.code, "NO_VIOLENCE");
  let threw = false, bad;
  try {
    bad = JUDGE.checkIntent(story, st0, { text: "正常文本" }, { rules: { unknown_rule_type: [] } });
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, "invalid_rules");
  assert.ok(Array.isArray(bad.errors) && bad.errors.length > 0);
  const none = JUDGE.checkIntent(story, st0, { text: "正常文本" }, { rules: null });
  assert.strictEqual(none.ok, true);
  assert.strictEqual(none.hardBlock, false);
});

/* ---------- 禁用词 / 必需词 ---------- */
t("forbidden_terms 命中硬拒绝并带规则 code/reason；未命中正常放行", function(){
  const spec = {
    forbidden_terms: [{
      id: "no-violence", terms: ["挥拳", "投掷"], code: "NO_VIOLENCE", reason: "禁止暴力动作"
    }]
  };
  const cr = JUDGE.compileRules(spec);
  const intent = { text: "我忍不住挥拳打向对方。" };
  const before = json({ story, state: st0, intent, spec });
  const hit = JUDGE.checkIntent(story, st0, intent, { rules: cr });
  assert.strictEqual(hit.ok, true);
  assert.strictEqual(hit.feasible, false);
  assert.strictEqual(hit.hardBlock, true);
  assert.strictEqual(hit.needLlm, false);
  assert.strictEqual(hit.code, "NO_VIOLENCE");
  assert.ok(hit.reasons.includes("禁止暴力动作"), "理由缺少规则 reason: " + json(hit.reasons));
  assert.ok(["L3", "L4"].includes(hit.decisionLevel));
  validLevel(hit);
  assert.strictEqual(json({ story, state: st0, intent, spec }), before);
  const miss = JUDGE.checkIntent(story, st0, { text: "我礼貌地询问情况。" }, { rules: cr });
  assert.strictEqual(miss.ok, true);
  assert.strictEqual(miss.feasible, true);
  assert.strictEqual(miss.hardBlock, false);
  assert.strictEqual(miss.needLlm, true);
  assert.strictEqual(miss.code, "ok");
});

t("required_terms hard：未含任一必需词硬拒绝，命中后放行", function(){
  const cr = JUDGE.compileRules({
    required_terms: [{
      id: "need-ask", terms: ["询问", "打听"], code: "NEED_ASK",
      reason: "需要先询问", mode: "hard"
    }]
  });
  const miss = JUDGE.checkIntent(story, st0, { text: "我直接推门进去。" }, { rules: cr });
  assert.strictEqual(miss.ok, true);
  assert.strictEqual(miss.feasible, false);
  assert.strictEqual(miss.hardBlock, true);
  assert.strictEqual(miss.needLlm, false);
  assert.strictEqual(miss.code, "NEED_ASK");
  assert.ok(miss.reasons.includes("需要先询问"));
  assert.ok(["L3", "L4"].includes(miss.decisionLevel));
  const hit = JUDGE.checkIntent(story, st0, { text: "我先向路人打听消息。" }, { rules: cr });
  assert.strictEqual(hit.ok, true);
  assert.strictEqual(hit.hardBlock, false);
  assert.strictEqual(hit.feasible, true);
  assert.strictEqual(hit.needLlm, true);
});

t("required_terms soft 默认模式：缺失给软提示，skipLlm 也不能跳过", function(){
  const cr = JUDGE.compileRules({
    required_terms: [{
      id: "suggest-thanks", terms: ["道谢"], code: "SUGGEST_THANKS", reason: "建议记得道谢"
    }]
  });
  const miss = JUDGE.checkIntent(story, st0, { text: "我拿走了东西。" }, { rules: cr });
  assert.strictEqual(miss.ok, true);
  assert.strictEqual(miss.feasible, true);
  assert.strictEqual(miss.hardBlock, false);
  assert.strictEqual(miss.code, "SUGGEST_THANKS");
  assert.strictEqual(miss.needLlm, true);
  assert.strictEqual(miss.decisionLevel, "L2");
  assert.ok(miss.reasons.includes("建议记得道谢"));
  const skipSoft = JUDGE.checkIntent(story, st0, { text: "我拿走了东西。" },
    { rules: cr, skipLlm: true });
  assert.strictEqual(skipSoft.needLlm, true);
  assert.strictEqual(skipSoft.decisionLevel, "L2");
  const hit = JUDGE.checkIntent(story, st0, { text: "我认真道谢后离开。" }, { rules: cr });
  assert.strictEqual(hit.ok, true);
  assert.strictEqual(hit.hardBlock, false);
  assert.strictEqual(hit.code, "ok");
});

t("规则 allowed_actions 给软标记 action_not_allowed，可自定义 code/reason", function(){
  const cr = JUDGE.compileRules({
    allowed_actions: [{
      id: "only-watch", actions: ["观察"], code: "ONLY_WATCH",
      reason: "当前只允许观察"
    }]
  });
  const soft = JUDGE.checkIntent(story, st0, {
    text: "我尝试交谈。", action_type: "交谈"
  }, { rules: cr });
  assert.strictEqual(soft.ok, true);
  assert.strictEqual(soft.feasible, true);
  assert.strictEqual(soft.hardBlock, false);
  assert.strictEqual(soft.code, "ONLY_WATCH");
  assert.strictEqual(soft.needLlm, true);
  assert.strictEqual(soft.decisionLevel, "L2");
  assert.ok(soft.reasons.includes("当前只允许观察"));
  const ok = JUDGE.checkIntent(story, st0, {
    text: "我继续观察。", action_type: "观察"
  }, { rules: cr });
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.code, "ok");
  assert.strictEqual(ok.hardBlock, false);
});

t("skipLlm 只在纯规则无软硬问题时降为 L0、needLlm:false", function(){
  const r = JUDGE.checkIntent(story, st0, { text: "我观察四周。" }, { skipLlm: true });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(r.feasible, true);
  assert.strictEqual(r.hardBlock, false);
  assert.strictEqual(r.needLlm, false);
  assert.strictEqual(r.decisionLevel, "L0");
  assert.strictEqual(r.code, "ok");
  const cr = JUDGE.compileRules({
    forbidden_terms: [{ id: "f", terms: ["挥拳"], code: "NO_VIOLENCE", reason: "禁止暴力动作" }]
  });
  const hit = JUDGE.checkIntent(story, st0, { text: "我挥拳。" },
    { rules: cr, skipLlm: true });
  assert.strictEqual(hit.hardBlock, true);
  assert.strictEqual(hit.needLlm, false);
  assert.ok(["L3", "L4"].includes(hit.decisionLevel));
});

/* ---------- checkProposal / explain / 全局泄漏 ---------- */
t("checkProposal 校验事件与目标章场景，规则与合法案一致", function(){
  const ok = JUDGE.checkProposal(story, st0, {});
  assert.strictEqual(ok.ok, true);
  assert.strictEqual(ok.feasible, true);
  assert.strictEqual(ok.hardBlock, false);
  assert.strictEqual(ok.needLlm, true);
  const unknownDelta = {
    turnId: "jd-t-1", baseVersion: 0,
    proposedDelta: { completedEvents: ["GHOST-DELTA"] }
  };
  const before = json(unknownDelta);
  const r1 = JUDGE.checkProposal(story, st0, unknownDelta);
  assert.strictEqual(r1.code, "unknown_event");
  assert.strictEqual(r1.hardBlock, true);
  assert.strictEqual(json(unknownDelta), before);
  const r2 = JUDGE.checkProposal(story, st0, {
    proposedDelta: { anchorsCompleted: ["GHOST-ANCHOR"] }
  });
  assert.strictEqual(r2.code, "unknown_event");
  assert.strictEqual(r2.hardBlock, true);
  const r3 = JUDGE.checkProposal(story, st0, {
    completedEvents: ["GHOST-TOP"]
  });
  assert.strictEqual(r3.code, "unknown_event");
  assert.strictEqual(r3.hardBlock, true);
  const r4 = JUDGE.checkProposal(story, st0, {
    proposedDelta: { chapterId: "jd-ch-2", sceneId: "jd-sc-2" }
  });
  assert.strictEqual(r4.code, "locked_chapter");
  assert.strictEqual(r4.hardBlock, true);
  const r5 = JUDGE.checkProposal(story, st0, {
    proposedDelta: { sceneId: "jd-sc-2" }
  });
  assert.strictEqual(r5.code, "locked_chapter");
  assert.strictEqual(r5.hardBlock, true);
  const r6 = JUDGE.checkProposal(story, st0, {
    proposedDelta: { chapterId: "jd-ch-1", sceneId: "jd-sc-1" }
  });
  assert.strictEqual(r6.ok, true);
  assert.strictEqual(r6.hardBlock, false);
  const cr = JUDGE.compileRules({
    forbidden_terms: [{ id: "f", terms: ["挥拳"], code: "NO_VIOLENCE", reason: "禁止暴力动作" }]
  });
  const r7 = JUDGE.checkProposal(story, st0, {
    text: "我挥拳。", proposedDelta: {}
  }, { rules: cr });
  assert.strictEqual(r7.code, "NO_VIOLENCE");
  assert.strictEqual(r7.hardBlock, true);
  let threw = false, bad;
  try { bad = JUDGE.checkProposal(story, st0, null); }
  catch(e){ threw = true; }
  assert.strictEqual(threw, false);
  assert.strictEqual(bad.ok, false);
  assert.strictEqual(bad.code, "invalid_proposal");
});

t("explain 返回短摘要且对空结果不抛", function(){
  const cr = JUDGE.compileRules({
    forbidden_terms: [{ id: "f", terms: ["挥拳"], code: "NO_VIOLENCE", reason: "禁止暴力动作" }]
  });
  const hit = JUDGE.checkIntent(story, st0, { text: "我挥拳。" }, { rules: cr });
  const s = JUDGE.explain(hit);
  assert.strictEqual(typeof s, "string");
  assert.ok(s.includes("NO_VIOLENCE"));
  assert.ok(s.includes("禁止暴力动作"));
  let threw = false;
  try {
    assert.strictEqual(typeof JUDGE.explain(null), "string");
    assert.strictEqual(typeof JUDGE.explain({}), "string");
  } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});

t("不把 intent.text 写入全局，裁决不修改 state/story", function(){
  const marker = "UNIQUE-JUDGE-TEXT-7f3a";
  const beforeState = json(st0);
  const beforeStory = json(story);
  const r = JUDGE.checkIntent(story, st0, { text: "我观察四周，" + marker });
  assert.strictEqual(r.ok, true);
  assert.strictEqual(json(st0), beforeState);
  assert.strictEqual(json(story), beforeStory);
  const leaked = Object.getOwnPropertyNames(globalThis).filter(function(k){
    try {
      const v = globalThis[k];
      return typeof v === "string" && v.indexOf(marker) >= 0;
    } catch(e){ return false; }
  });
  assert.deepStrictEqual(leaked, [], "玩家文本泄漏到全局: " + leaked.join(","));
});

console.log(`storyjudge: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
