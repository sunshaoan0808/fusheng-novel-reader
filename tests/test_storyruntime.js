/* P1-6b · StoryRuntime（Story + State + 试点 authoring 纯运行时适配）回归
 * 直接运行：node tests/test_storyruntime.js
 * 覆盖：compile/open 复用与版本不匹配拒绝、chapterPrompt 只含当前章、
 * commitEvidence 证据/幂等/冲突/拒跳章、advance 完成门/切章/幂等/无下一章、
 * 原 state 不变、localStorage stub 存取与 Node 无 localStorage 可导入。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storyruntime.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const STATE = require(path.join(ROOT, "www", "rp", "storystate.js"));
const ENGINE = require(path.join(ROOT, "www", "rp", "storyengine.js"));
const COMPILER = require(path.join(ROOT, "www", "rp", "storycompiler.js"));
const PILOT = require(path.join(ROOT, "www", "data", "story_pilot_olddebt.js"));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const hadLS = hasOwn(global, "localStorage");
const prevLS = global.localStorage;
delete global.localStorage;
const RUNTIME = require(MODULE_PATH);
const src = fs.readFileSync(MODULE_PATH, "utf8");
let pass = 0, fail = 0;
function t(name, fn){
  try { fn(); pass++; }
  catch(e){ fail++; console.log("FAIL: " + name + " :: " + (e && e.stack || e)); }
}
const json = v => JSON.stringify(v);
const clone = v => JSON.parse(JSON.stringify(v));
function makeStub(){
  const map = Object.create(null);
  return {
    getItem(k){ return hasOwn(map, k) ? map[k] : null; },
    setItem(k, v){ map[k] = String(v); },
    removeItem(k){ delete map[k]; },
    clear(){ Object.keys(map).forEach(k => { delete map[k]; }); }
  };
}
/* ---------- 模块形态 / 边界 / 无 localStorage ---------- */
t("导出 API 与 VERSION，并挂到 globalThis.RP_STORYRUNTIME", function(){
  assert.strictEqual(typeof RUNTIME.VERSION, "number");
  ["compile", "open", "status", "chapterPrompt", "commitEvidence", "advance", "getState", "hudHTML", "clearCache"]
    .forEach(k => assert.strictEqual(typeof RUNTIME[k], "function", "缺少 API: " + k));
  assert.strictEqual(globalThis.RP_STORYRUNTIME, RUNTIME);
});
t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死试点内容", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src)); assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src) && !/\bFunction\b/.test(src)); assert.ok(!/distill_pkg_my43x5m2_bqf0|\bch-1\b|\bsc-1\b|\bA1\b|江柏|爱与家庭|olddebt/.test(src));
});
t("Node 无 localStorage 可导入并内存运行，clearCache 后内存态清空", function(){
  RUNTIME.clearCache();
  const r = RUNTIME.open("rt-nols", PILOT);
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.state.chapter_id, "ch-1");
  assert.strictEqual(r.state.scene_id, "sc-1"); assert.strictEqual(RUNTIME.getState("rt-nols").state_version, 0);
  RUNTIME.clearCache();
  assert.strictEqual(RUNTIME.getState("rt-nols"), null);
});
/* 安装 localStorage stub 进行后续持久化测试 */
global.localStorage = makeStub();
RUNTIME.clearCache();
/* ---------- compile ---------- */
t("compile(pilot) 成功，返回 story/storyId/version 且不修改 authoring", function(){
  const before = json(PILOT);
  const r = RUNTIME.compile(PILOT);
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.storyId, "distill_pkg_my43x5m2_bqf0");
  assert.strictEqual(r.version, 1); assert.strictEqual(r.story.story_id, r.storyId);
  assert.ok(Array.isArray(r.errors) && r.errors.length === 0); assert.strictEqual(STORY.validateStory(r.story).ok, true);
  assert.strictEqual(json(PILOT), before, "compile 修改了 authoring");
  r.story.chapters[0].title = "被篡改";
  assert.strictEqual(RUNTIME.compile(PILOT).story.chapters[0].title, "验纸");
});
t("compile 非法 authoring 返回原 errors 不抛且不修改入参", function(){
  const bad = clone(PILOT);
  bad.review.approved = false;
  const before = json(bad);
  const r = RUNTIME.compile(bad);
  assert.strictEqual(r.ok, false); assert.ok(Array.isArray(r.errors) && r.errors.some(e => e.code === "unapproved"));
  assert.strictEqual(json(bad), before);
  const missing = clone(PILOT);
  delete missing.story_id;
  const r2 = RUNTIME.compile(missing);
  assert.strictEqual(r2.ok, false); assert.ok(Array.isArray(r2.errors) && r2.errors.some(e => e.code === "missing_id"));
  let threw = false;
  try { RUNTIME.compile(null); } catch(e){ threw = true; }
  assert.strictEqual(threw, false);
});
/* ---------- open ---------- */
t("open 新 session 得 ch-1/sc-1，保存规范 state 且返回只读副本", function(){
  const r = RUNTIME.open("rt-sess-1", PILOT);
  assert.strictEqual(r.ok, true, json(r)); assert.ok(r.story && r.chapter && r.state);
  assert.strictEqual(r.chapter.chapter_id, "ch-1"); assert.strictEqual(r.chapter.title, "验纸");
  assert.strictEqual(r.state.story_id, PILOT.story_id); assert.strictEqual(r.state.story_version, 1);
  assert.strictEqual(r.state.session_id, "rt-sess-1"); assert.strictEqual(r.state.state_version, 0);
  assert.strictEqual(r.state.chapter_id, "ch-1"); assert.strictEqual(r.state.scene_id, "sc-1");
  assert.strictEqual(r.state.checkpoint_id, "ch-1-start"); assert.deepStrictEqual(r.state.completed_events, []);
  assert.deepStrictEqual(r.state.anchors_completed, []); assert.strictEqual(STATE.validateState(r.state).ok, true);
  const stored = STATE.load("rt-sess-1");
  assert.ok(stored); assert.strictEqual(json(stored), json(r.state));
  r.state.flags.injected = true;
  assert.strictEqual(RUNTIME.getState("rt-sess-1").flags.injected, undefined);
});
t("再次 open 复用现存 state，不重新初始化也不丢已保存进度", function(){
  const c = RUNTIME.commitEvidence("rt-sess-1", PILOT, {
    turnId: "open-reuse-1", completedEvents: ["A2"], anchorsCompleted: ["A2"]
  });
  assert.strictEqual(c.ok, true, json(c)); assert.strictEqual(c.version, 1);
  const r = RUNTIME.open("rt-sess-1", PILOT);
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.state.state_version, 1);
  assert.deepStrictEqual(r.state.completed_events, ["A2"]); assert.strictEqual(r.state.chapter_id, "ch-1");
  assert.strictEqual(r.chapter.chapter_id, "ch-1");
});
t("不同 session 状态隔离，localStorage 键独立", function(){
  const r = RUNTIME.open("rt-sess-2", PILOT);
  assert.strictEqual(r.ok, true); assert.strictEqual(r.state.state_version, 0);
  assert.deepStrictEqual(r.state.completed_events, []);
  const s1 = RUNTIME.getState("rt-sess-1");
  const s2 = RUNTIME.getState("rt-sess-2");
  assert.strictEqual(s1.state_version, 1); assert.strictEqual(s2.state_version, 0);
  assert.notStrictEqual(STATE.keyOf("rt-sess-1"), STATE.keyOf("rt-sess-2"));
  assert.ok(STATE.keyOf("rt-sess-1").startsWith(STATE.STORAGE_PREFIX)); assert.strictEqual(json(STATE.load("rt-sess-1")), json(s1));
  assert.strictEqual(json(STATE.load("rt-sess-2")), json(s2));
});
t("open 现存 state 的 story_id/story_version 不匹配拒绝且不静默改", function(){
  const s1 = STATE.create({ storyId: "other_story", storyVersion: 1,
    sessionId: "rt-mismatch-id", chapterId: "ch-1", sceneId: "sc-1" });
  STATE.save(s1);
  const before1 = json(STATE.load("rt-mismatch-id"));
  const r1 = RUNTIME.open("rt-mismatch-id", PILOT);
  assert.strictEqual(r1.ok, false); assert.strictEqual(r1.code, "state_story_mismatch");
  assert.strictEqual(r1.state.story_id, "other_story"); assert.strictEqual(json(STATE.load("rt-mismatch-id")), before1);
  const s2 = STATE.create({ storyId: PILOT.story_id, storyVersion: 2,
    sessionId: "rt-mismatch-ver", chapterId: "ch-1", sceneId: "sc-1" });
  STATE.save(s2);
  const before2 = json(STATE.load("rt-mismatch-ver"));
  const r2 = RUNTIME.open("rt-mismatch-ver", PILOT);
  assert.strictEqual(r2.ok, false); assert.strictEqual(r2.code, "state_story_mismatch");
  assert.strictEqual(r2.state.story_version, 2); assert.strictEqual(json(STATE.load("rt-mismatch-ver")), before2);
});
t("open 透传 opts（time/location 与 chapterId/sceneId），默认仍首章首场景", function(){
  const r1 = RUNTIME.open("rt-opts-1", PILOT, { time: "夜里", location: "老季的铺子" });
  assert.strictEqual(r1.ok, true, json(r1)); assert.strictEqual(r1.state.chapter_id, "ch-1");
  assert.strictEqual(r1.state.scene_id, "sc-1"); assert.strictEqual(r1.state.time, "夜里");
  assert.strictEqual(r1.state.location, "老季的铺子");
  const r2 = RUNTIME.open("rt-opts-2", PILOT, { chapterId: "ch-2", sceneId: "sc-2" });
  assert.strictEqual(r2.ok, true, json(r2)); assert.strictEqual(r2.state.chapter_id, "ch-2");
  assert.strictEqual(r2.state.scene_id, "sc-2"); assert.strictEqual(r2.state.checkpoint_id, "ch-2-start");
  assert.strictEqual(r2.chapter.chapter_id, "ch-2");
});
/* ---------- status / chapterPrompt ---------- */
t("status 返回当前章/场景/chapterCompletion/state_version 只读副本", function(){
  const r = RUNTIME.status("rt-sess-1", PILOT);
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.chapterId, "ch-1");
  assert.strictEqual(r.sceneId, "sc-1"); assert.strictEqual(r.chapter.chapter_id, "ch-1");
  assert.strictEqual(r.scene.scene_id, "sc-1"); assert.strictEqual(r.chapterCompletion.complete, false);
  assert.ok(r.chapterCompletion.missing.indexOf("A1") >= 0); assert.strictEqual(r.state_version, 1);
  assert.strictEqual(r.state.state_version, 1);
  const story = RUNTIME.compile(PILOT).story;
  assert.strictEqual(json(r.chapterCompletion), json(STORY.chapterCompletion(story, "ch-1", r.state)));
  r.state.completed_events.push("A1");
  r.chapterCompletion.missing.push("X");
  r.chapter.title = "改";
  const r2 = RUNTIME.status("rt-sess-1", PILOT);
  assert.ok(!r2.state.completed_events.includes("A1")); assert.ok(!r2.chapterCompletion.missing.includes("X"));
  assert.strictEqual(r2.chapter.title, "验纸");
  const none = RUNTIME.status("rt-none", PILOT);
  assert.strictEqual(none.ok, false); assert.strictEqual(none.code, "no_state");
});
t("chapterPrompt 只含当前章 ch-1/当前场景与 A1/A2/O1，不含未来章锚点", function(){
  const p = RUNTIME.chapterPrompt("rt-sess-1", PILOT);
  assert.strictEqual(typeof p, "string"); assert.ok(p.length > 0);
  ["ch-1", "验纸", "拿到老季的底册", "童叶不能同行", "老方 / 老季的沉默 / 童叶",
   "天亮前", "12", "底册缺页，地址指向城南", "谁去城南，谁留下", "sc-1", "老季的铺子",
   "夜里", "验纸", "追问", "安排同行", "A1", "A2", "O1", "mandatory_participation",
   "fixed", "江柏", "player_contributed", "ledger_found OR address_verified",
   "tongye_joins", "optional", "required_player_roles", "completion_predicate", "fixed_facts"]
    .forEach(s => assert.ok(p.includes(s), "提示缺少: " + s));
  ["ch-2", "ch-3", "B1", "B2", "C1", "C2", "对账", "收束", "87 万的来路", "旧账定性",
   "石望舒", "state_version", "completed_events", "proposedDelta", "turnId"]
    .forEach(s => assert.ok(!p.includes(s), "提示泄露: " + s));
});
t("chapterPrompt 没有当前章返回空串", function(){
  assert.strictEqual(RUNTIME.chapterPrompt("rt-none", PILOT), ""); assert.strictEqual(RUNTIME.chapterPrompt("", PILOT), "");
  const bad = STATE.create({ storyId: PILOT.story_id, storyVersion: 1,
    sessionId: "rt-bad-ch", chapterId: "ch-404", sceneId: "sc-404" });
  STATE.save(bad);
  assert.strictEqual(RUNTIME.chapterPrompt("rt-bad-ch", PILOT), "");
});
/* ---------- commitEvidence ---------- */
t("commitEvidence：只有 fixed A2、无 A1/贡献 → 章节不完成且保存状态", function(){
  const opened = RUNTIME.open("rt-commit-1", PILOT);
  assert.strictEqual(opened.ok, true);
  const before = json(opened.state);
  const r = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-1", text: "只确认了底册缺页", eventEvidence: ["note"],
    completedEvents: ["A2"], anchorsCompleted: ["A2"]
  });
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.version, 1); assert.strictEqual(r.chapter.chapter_id, "ch-1");
  assert.strictEqual(r.chapterStatus.complete, false); assert.ok(r.chapterStatus.missing.indexOf("A1") >= 0);
  assert.deepStrictEqual(r.state.completed_events, ["A2"]); assert.deepStrictEqual(r.state.anchors_completed, ["A2"]);
  assert.strictEqual(r.state.chapter_id, "ch-1"); assert.strictEqual(r.state.scene_id, "sc-1");
  assert.strictEqual(json(STATE.load("rt-commit-1")), json(r.state)); assert.strictEqual(json(opened.state), before, "commitEvidence 修改了原 state");
});
t("commitEvidence：补 A1 + 玩家贡献后按 chapterCompletion 完成章节", function(){
  const beforeState = RUNTIME.getState("rt-commit-1");
  const before = json(beforeState);
  const r = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-2", text: "补上验纸与玩家参与", completedEvents: ["A1"],
    anchorsCompleted: ["A1"], playerContributions: [{ event_id: "A1", role: "江柏" }]
  });
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.version, 2); assert.strictEqual(r.chapter.chapter_id, "ch-1");
  assert.strictEqual(r.chapterStatus.complete, true, json(r.chapterStatus)); assert.deepStrictEqual(r.chapterStatus.missing, []);
  assert.strictEqual(r.state.chapter_id, "ch-1"); assert.ok(r.state.completed_events.includes("A1"));
  assert.ok(r.state.completed_events.includes("A2")); assert.strictEqual(r.state.player_contributions.length, 1);
  assert.strictEqual(r.state.player_contributions[0].event_id, "A1"); assert.strictEqual(r.state.player_contributions[0].role, "江柏");
  const story = RUNTIME.compile(PILOT).story;
  assert.strictEqual(json(r.chapterStatus), json(STORY.chapterCompletion(story, "ch-1", r.state))); assert.strictEqual(json(STATE.load("rt-commit-1")), json(r.state));
  assert.strictEqual(json(beforeState), before, "commitEvidence 修改了原 state");
});
t("commitEvidence：重复 turnId 返回 duplicate=true，版本不涨、不重复入账", function(){
  const before = RUNTIME.getState("rt-commit-1");
  const beforeJson = json(before);
  const r = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-2", baseVersion: 1, completedEvents: ["A1"],
    anchorsCompleted: ["A1"], playerContributions: [{ event_id: "A1", role: "江柏" }]
  });
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.duplicate, true);
  assert.strictEqual(r.version, 2); assert.strictEqual(json(r.state), beforeJson);
  assert.strictEqual(r.state.completed_events.length, 2); assert.strictEqual(r.state.turn_log.length, 2);
  assert.strictEqual(json(STATE.load("rt-commit-1")), beforeJson); assert.strictEqual(json(before), beforeJson);
});
t("commitEvidence：旧 baseVersion 返回 version_conflict，store 不变", function(){
  const before = json(STATE.load("rt-commit-1"));
  const r = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-conflict", baseVersion: 1, completedEvents: ["A1"]
  });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.code, "version_conflict"); assert.strictEqual(r.version, 2);
  assert.strictEqual(r.currentVersion, 2); assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(STATE.load("rt-commit-1")), before); assert.strictEqual(json(RUNTIME.getState("rt-commit-1")), before);
});
t("commitEvidence：未知事件/未知贡献/跳章字段/缺 turnId 均拒绝且不写 store", function(){
  const before = json(STATE.load("rt-commit-1"));
  const r1 = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-unknown", completedEvents: ["A1", "GHOST"]
  });
  assert.strictEqual(r1.ok, false); assert.strictEqual(r1.code, "unknown_event");
  const r2 = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-bad-contrib", playerContributions: [{ event_id: "GHOST", role: "江柏" }]
  });
  assert.strictEqual(r2.ok, false); assert.strictEqual(r2.code, "invalid_contribution");
  const r3 = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-jump", chapterId: "ch-2", sceneId: "sc-2", completedEvents: ["A1"]
  });
  assert.strictEqual(r3.ok, false); assert.strictEqual(r3.code, "invalid_target");
  const r4 = RUNTIME.commitEvidence("rt-commit-1", PILOT, {
    turnId: "ev-jump-2", proposedDelta: { chapterId: "ch-2", sceneId: "sc-2" }
  });
  assert.strictEqual(r4.ok, false); assert.strictEqual(r4.code, "invalid_target");
  const r5 = RUNTIME.commitEvidence("rt-commit-1", PILOT, { text: "缺 turnId" });
  assert.strictEqual(r5.ok, false); assert.strictEqual(r5.code, "invalid_proposal");
  [r1, r2, r3, r4, r5].forEach(r => {
    assert.strictEqual(json(r.state), before); assert.strictEqual(r.version, 2);
  });
  assert.strictEqual(json(STATE.load("rt-commit-1")), before); assert.strictEqual(json(RUNTIME.getState("rt-commit-1")), before);
});
t("commitEvidence：text/eventEvidence 只作日志，不作完成证据、不自动切章", function(){
  assert.strictEqual(RUNTIME.open("rt-text-1", PILOT).ok, true);
  const r = RUNTIME.commitEvidence("rt-text-1", PILOT, {
    turnId: "ev-text", text: "正文声称已经完成 A1 A2 并贡献",
    eventEvidence: [{ kind: "claim", event_id: "A1" }]
  });
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.version, 1);
  assert.strictEqual(r.chapterStatus.complete, false); assert.deepStrictEqual(r.state.completed_events, []);
  assert.deepStrictEqual(r.state.anchors_completed, []); assert.deepStrictEqual(r.state.player_contributions, []);
  assert.strictEqual(r.state.chapter_id, "ch-1");
  const entry = r.state.turn_log[r.state.turn_log.length - 1];
  assert.strictEqual(entry.turn_id, "ev-text"); assert.ok(entry.text.includes("正文声称"));
  assert.strictEqual(entry.event_evidence.length, 1); assert.deepStrictEqual(entry.delta_keys, []);
  assert.strictEqual(json(STATE.load("rt-text-1")), json(r.state));
});
/* ---------- advance ---------- */
t("advance：章节未完成返回 chapter_incomplete，不写状态", function(){
  assert.strictEqual(RUNTIME.open("rt-adv-1", PILOT).ok, true);
  const before = json(STATE.load("rt-adv-1"));
  const r = RUNTIME.advance("rt-adv-1", PILOT, { turnId: "adv-bad" });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.code, "chapter_incomplete");
  assert.strictEqual(r.version, 0); assert.strictEqual(r.state.chapter_id, "ch-1");
  assert.strictEqual(r.chapter.chapter_id, "ch-1"); assert.strictEqual(r.chapterStatus.complete, false);
  assert.strictEqual(json(r.state), before); assert.strictEqual(json(STATE.load("rt-adv-1")), before);
});
let advCompletedState = null;
t("advance：完成 ch-1 后切到 ch-2/sc-2，不自动完成下一章锚点", function(){
  const c1 = RUNTIME.commitEvidence("rt-adv-1", PILOT, {
    turnId: "adv-ev-1", completedEvents: ["A2"], anchorsCompleted: ["A2"]
  });
  assert.strictEqual(c1.ok, true);
  const c2 = RUNTIME.commitEvidence("rt-adv-1", PILOT, {
    turnId: "adv-ev-2", completedEvents: ["A1"], anchorsCompleted: ["A1"],
    playerContributions: [{ event_id: "A1", role: "江柏" }]
  });
  assert.strictEqual(c2.ok, true, json(c2)); assert.strictEqual(c2.chapterStatus.complete, true);
  advCompletedState = c2.state;
  const beforeStateJson = json(advCompletedState);
  const beforeStore = json(STATE.load("rt-adv-1"));
  const r = RUNTIME.advance("rt-adv-1", PILOT, { turnId: "adv-1" });
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.version, 3); assert.strictEqual(r.state.chapter_id, "ch-2");
  assert.strictEqual(r.state.scene_id, "sc-2"); assert.strictEqual(r.chapter.chapter_id, "ch-2");
  assert.strictEqual(r.chapterStatus.complete, false); assert.ok(r.chapterStatus.missing.includes("B1") && r.chapterStatus.missing.includes("B2"));
  ["B1", "B2", "C1", "C2"].forEach(id => {
    assert.ok(!r.state.completed_events.includes(id)); assert.ok(!r.state.anchors_completed.includes(id));
  });
  assert.strictEqual(r.state.player_contributions.length, 1); assert.strictEqual(json(STATE.load("rt-adv-1")), json(r.state));
  assert.strictEqual(json(advCompletedState), beforeStateJson, "advance 修改了原 state");
  assert.notStrictEqual(beforeStore, json(r.state));
});
t("chapterPrompt 切到 ch-2 后只含 ch-2 锚点，不含 ch-1/ch-3", function(){
  const p = RUNTIME.chapterPrompt("rt-adv-1", PILOT);
  ["ch-2", "对账", "87 万的来路", "sc-2", "城南旧账房", "B1", "B2"]
    .forEach(s => assert.ok(p.includes(s), "提示缺少: " + s));
  ["ch-1", "ch-3", "验纸", "收束", "A1", "A2", "O1", "C1", "C2"]
    .forEach(s => assert.ok(!p.includes(s), "提示泄露: " + s));
});
t("advance：同一 turnId 重复幂等，不再次切章", function(){
  const before = json(RUNTIME.getState("rt-adv-1"));
  const r = RUNTIME.advance("rt-adv-1", PILOT, { turnId: "adv-1", baseVersion: 2 });
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.duplicate, true);
  assert.strictEqual(r.version, 3); assert.strictEqual(r.state.chapter_id, "ch-2");
  assert.strictEqual(r.state.scene_id, "sc-2"); assert.strictEqual(r.chapter.chapter_id, "ch-2");
  assert.strictEqual(json(r.state), before); assert.strictEqual(json(RUNTIME.getState("rt-adv-1")), before);
  assert.strictEqual(json(STATE.load("rt-adv-1")), before);
});
t("advance：完成后旧 baseVersion 冲突透传，不写状态", function(){
  const c = RUNTIME.commitEvidence("rt-adv-1", PILOT, {
    turnId: "adv-ev-b", completedEvents: ["B1", "B2"], anchorsCompleted: ["B1", "B2"],
    playerContributions: [{ event_id: "B1", role: "江柏" }]
  });
  assert.strictEqual(c.ok, true, json(c)); assert.strictEqual(c.chapterStatus.complete, true);
  assert.strictEqual(c.version, 4);
  const before = json(STATE.load("rt-adv-1"));
  const r = RUNTIME.advance("rt-adv-1", PILOT, { turnId: "adv-conflict", baseVersion: 2 });
  assert.strictEqual(r.ok, false); assert.strictEqual(r.code, "version_conflict");
  assert.strictEqual(r.version, 4); assert.strictEqual(r.currentVersion, 4);
  assert.strictEqual(r.state.chapter_id, "ch-2"); assert.strictEqual(json(r.state), before);
  assert.strictEqual(json(STATE.load("rt-adv-1")), before); assert.strictEqual(json(RUNTIME.getState("rt-adv-1")), before);
});
t("advance：自动 turnId 切到 ch-3/sc-3，完成后返回 no_next_chapter", function(){
  const beforeAdv = json(RUNTIME.getState("rt-adv-1"));
  const r = RUNTIME.advance("rt-adv-1", PILOT, {});
  assert.strictEqual(r.ok, true, json(r)); assert.strictEqual(r.duplicate, false);
  assert.strictEqual(r.version, 5); assert.strictEqual(r.state.chapter_id, "ch-3");
  assert.strictEqual(r.state.scene_id, "sc-3"); assert.strictEqual(r.chapter.chapter_id, "ch-3");
  assert.ok(r.state.applied_turn_ids.includes("chapter:ch-2:ch-3")); assert.strictEqual(r.chapterStatus.complete, false);
  assert.ok(r.chapterStatus.missing.includes("C1") && r.chapterStatus.missing.includes("C2")); assert.ok(!r.state.completed_events.includes("C1"));
  assert.notStrictEqual(beforeAdv, json(r.state));
  const c = RUNTIME.commitEvidence("rt-adv-1", PILOT, {
    turnId: "adv-ev-c", completedEvents: ["C1", "C2"], anchorsCompleted: ["C1", "C2"],
    playerContributions: [{ event_id: "C1", role: "江柏" }]
  });
  assert.strictEqual(c.ok, true, json(c)); assert.strictEqual(c.chapterStatus.complete, true);
  assert.strictEqual(c.version, 6);
  const beforeEnd = json(STATE.load("rt-adv-1"));
  const end = RUNTIME.advance("rt-adv-1", PILOT, { turnId: "adv-end" });
  assert.strictEqual(end.ok, false); assert.strictEqual(end.code, "no_next_chapter");
  assert.strictEqual(end.version, 6); assert.strictEqual(end.state.chapter_id, "ch-3");
  assert.strictEqual(end.chapter.chapter_id, "ch-3"); assert.strictEqual(json(end.state), beforeEnd);
  assert.strictEqual(json(STATE.load("rt-adv-1")), beforeEnd); assert.strictEqual(json(RUNTIME.getState("rt-adv-1")), beforeEnd);
});
/* ---------- getState / clearCache / 持久化 ---------- */
t("localStorage stub 下 save/load 正常，clearCache 后从存储恢复只读副本", function(){
  const before = RUNTIME.getState("rt-commit-1");
  assert.strictEqual(before.state_version, 2);
  RUNTIME.clearCache();
  assert.strictEqual(RUNTIME.getState("rt-none"), null);
  const loaded = RUNTIME.getState("rt-commit-1");
  assert.ok(loaded); assert.strictEqual(json(loaded), json(before));
  const st = RUNTIME.status("rt-commit-1", PILOT);
  assert.strictEqual(st.ok, true, json(st)); assert.strictEqual(st.state.state_version, 2);
  assert.strictEqual(st.chapterCompletion.complete, true);
  loaded.chapter_id = "ch-3";
  loaded.completed_events.push("B1");
  const again = RUNTIME.getState("rt-commit-1");
  assert.strictEqual(again.chapter_id, "ch-1"); assert.ok(!again.completed_events.includes("B1"));
});
/* ---------- hudHTML ---------- */
t("hudHTML：runId 不匹配/无 state/非法 authoring 返回空串", function(){
  assert.strictEqual(RUNTIME.hudHTML("rt-commit-1", PILOT, "other_run"), "");
  assert.strictEqual(RUNTIME.hudHTML("rt-commit-1", PILOT, ""), "");
  assert.strictEqual(RUNTIME.hudHTML("", PILOT, PILOT.story_id), "");
  assert.strictEqual(RUNTIME.hudHTML("rt-none", PILOT, PILOT.story_id), "");
  const bad = clone(PILOT); bad.review.approved = false;
  assert.strictEqual(RUNTIME.hudHTML("rt-commit-1", bad, PILOT.story_id), "");
  assert.strictEqual(RUNTIME.hudHTML("rt-commit-1", null, PILOT.story_id), "");
});
t("hudHTML：只显示当前章/场景、当前章必选锚点完计数与状态，不泄露未来章/隐藏事实", function(){
  RUNTIME.open("rt-hud-1", PILOT);
  const h0 = RUNTIME.hudHTML("rt-hud-1", PILOT, PILOT.story_id);
  assert.ok(h0.includes("ch-1") && h0.includes("验纸"));
  assert.ok(h0.includes("sc-1") && h0.includes("老季的铺子"));
  assert.ok(h0.includes("完 0/2"), h0); assert.ok(h0.includes("进行中"));
  const c1 = RUNTIME.commitEvidence("rt-hud-1", PILOT, {
    turnId: "hud-ev-1", completedEvents: ["A2"], anchorsCompleted: ["A2"]
  });
  assert.strictEqual(c1.ok, true, json(c1));
  const h1 = RUNTIME.hudHTML("rt-hud-1", PILOT, PILOT.story_id);
  assert.ok(h1.includes("完 1/2"), h1); assert.ok(h1.includes("进行中"));
  ["ch-2", "ch-3", "对账", "收束", "B1", "B2", "C1", "C2", "底册缺页，地址指向城南",
   "江柏", "player_contributed", "A1", "A2", "O1"].forEach(s => {
    assert.ok(!h1.includes(s), "HUD 泄露: " + s);
  });
  const c2 = RUNTIME.commitEvidence("rt-hud-1", PILOT, {
    turnId: "hud-ev-2", completedEvents: ["A1"], anchorsCompleted: ["A1"],
    playerContributions: [{ event_id: "A1", role: "江柏" }]
  });
  assert.strictEqual(c2.ok, true, json(c2)); assert.strictEqual(c2.chapterStatus.complete, true);
  const h2 = RUNTIME.hudHTML("rt-hud-1", PILOT, PILOT.story_id);
  assert.ok(h2.includes("完 2/2"), h2); assert.ok(h2.includes("已完成"));
});
t("hudHTML：标题/场景中的 HTML 特殊字符全部转义，不产生注入", function(){
  const evil = clone(PILOT);
  evil.story_id = "pilot_hud_escape";
  evil.title = "T <img src=x onerror=\"x\"> & 'q'";
  evil.chapters[0].title = "章 <script>alert(\"x\")</script> & 'q'";
  evil.chapters[0].scenes[0].location = "地 <b onmouseover=\"x\"> & 'q'";
  const opened = RUNTIME.open("rt-hud-xss", evil);
  assert.strictEqual(opened.ok, true, json(opened));
  const h = RUNTIME.hudHTML("rt-hud-xss", evil, evil.story_id);
  assert.ok(h && !h.includes("<script>alert"), h);
  assert.ok(!h.includes("<img src=x"), h);
  assert.ok(!h.includes("<b onmouseover"), h);
  assert.ok(h.includes("&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt;"), h);
  assert.ok(h.includes("&lt;img src=x onerror=&quot;x&quot;&gt;"), h);
  assert.ok(h.includes("&lt;b onmouseover=&quot;x&quot;&gt;"), h);
  assert.ok(h.includes("&amp; &#39;q&#39;"), h);
});
if(hadLS) global.localStorage = prevLS;
else delete global.localStorage;
console.log(`storyruntime: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
