"use strict";
const assert = require("assert"), fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const G = require("../www/rp/stage_gate.js");
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log("ok - " + name); } catch (e) { fail++; console.error("FAIL - " + name + ": " + e.message); } }
const actions = ["greeting", "small_talk", "gift", "share_feeling", "personal_story", "ask_help", "trusted_task", "secret", "affectionate_touch", "intimate_touch"];
const mappedStages = [0, 1, 3, 4]; // 既有五级中的四组验收映射，友善(2)另测单调性

function decide(stage, action, extra) {
  return G.decide(Object.assign({stage, action, boundaries: [], mood: 0, guard: 0, now: 10}, extra || {}));
}

t("复用现有五级阶段名和阈值", () => {
  assert.deepStrictEqual(G.stages.map(x => x.name), ["疏远", "平淡", "友善", "亲近", "倾心"]);
  assert.deepStrictEqual(G.stages.map(x => x.threshold), [0, 20, 40, 60, 80]);
});

t("四组×10 表驱动：阶段门拦截/放行且理由可追溯", () => {
  for (const stage of mappedStages) for (const action of actions) {
    const r = decide(stage, action);
    const set = G.affordancesFor(stage);
    assert(set.allowed.includes(action) || set.gated.includes(action) || set.blocked.includes(action), stage + ":" + action + " 未在三集合");
    assert.equal(r.trace.stage.name, G.stages[stage].name);
    assert.equal(r.trace.affordance.action, action);
    assert(r.reason && r.reason.includes(G.stages[stage].name));
    if (set.allowed.includes(action)) assert.equal(r.allowed, true, stage + ":" + action + " 被误拦");
    else assert.equal(r.allowed, false, stage + ":" + action + " 越阶放行");
  }
});

t("友善阶段也遵守集合单调放宽", () => {
  let previous = G.affordancesFor(0);
  for (let i = 1; i < G.stages.length; i++) {
    const current = G.affordancesFor(i);
    previous.allowed.forEach(a => assert(current.allowed.includes(a), "allowed 未单调: " + i + ":" + a));
    previous = current;
  }
});

t("高好感不绕底线，命中边界仍拒绝并可生成 K8 拒绝输入", () => {
  const r = decide(4, "secret", { relation_base: 100, boundaries: [{id: "private-secret", trigger_action: "secret", protected_goal: "保密", severity: 2}] });
  assert.equal(r.allowed, false);
  assert.equal(r.trace.boundary.hit, true);
  assert.equal(r.trace.boundary.id, "private-secret");
  assert(r.reason.includes("底线"));
  const e = G.toAttributionInput(r, {id: "ref-1", sourceEventId: "n-1", targetId: "甲", storyClock: 3, chapterId: "第一章"});
  assert.equal(e.category, "refusal");
  assert.equal(e.refusal.boundary_id, "private-secret");
  assert.equal(e.refusal.refusal_type, "boundary");
});

t("缺少或损坏 boundaries 显式降级且不伪造命中", () => {
  for (const boundaries of [undefined, [{}], [{id: "broken"}]]) {
    const r = decide(4, "secret", {boundaries});
    assert.equal(r.trace.boundary.fallback, true);
    assert.equal(r.trace.boundary.hit, false);
    assert(!r.reason.includes("底线命中"));
  }
});

t("心情/戒备是第三重门，重复判定 100 次完全一致", () => {
  const input = {stage: 4, action: "secret", boundaries: [], mood: -60, guard: 80, now: 10};
  const first = G.decide(input);
  for (let i = 0; i < 100; i++) assert.deepStrictEqual(G.decide(input), first);
  assert.equal(first.allowed, false);
  assert(first.trace.moodGuard.hit);
});

t("stage_exception 临时越阶有理由和时限，不永久改阶段", () => {
  const r = decide(0, "secret", {stageException: {id: "save-life-1", reason: "救命之恩", expiresAt: 20, oneTime: true}});
  assert.equal(r.allowed, true);
  assert.equal(r.trace.stageException.active, true);
  assert.equal(r.permanentStageChange, false);
  const expired = decide(0, "secret", {stageException: {id: "save-life-1", reason: "救命之恩", expiresAt: 10, oneTime: true}});
  assert.equal(expired.allowed, false);
});

t("无升级证据不升阶；里程碑/多次一致行为可追溯升级一阶", () => {
  assert.equal(G.proposeUpgrade({currentStage: 1, targetStage: 2, evidence: []}).ok, false);
  const milestone = G.proposeUpgrade({currentStage: 1, targetStage: 2, evidence: [{type: "milestone", id: "m1", source: "event-1", quote: "她替我挡下追兵"}]});
  assert.equal(milestone.ok, true);
  const repeated = G.proposeUpgrade({currentStage: 1, targetStage: 2, evidence: [
    {type: "consistent_behavior", id: "e1", source: "event-1", quote: "守诺"},
    {type: "consistent_behavior", id: "e2", source: "event-2", quote: "再次守诺"}
  ]});
  assert.equal(repeated.ok, true);
  assert.equal(G.proposeUpgrade({currentStage: 1, targetStage: 3, evidence: [{type: "milestone", id: "m2", source: "event-2", quote: "救命"}]}).ok, false);
});

t("startup 接线与脚本数门禁同步到 226", () => {
  const html = fs.readFileSync(WWW + "/index.html", "utf8");
  const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  assert.equal(scripts.length, 226);
  assert(scripts.includes("rp/stage_gate.js"));
  assert(scripts.indexOf("rp/stage_gate.js") < scripts.indexOf("rp/agent_relations.js"));
});

t("阶段摘要只注入当前有向关系，并保留未了事项", () => {
  const ctx = {console, localStorage: {getItem:()=>null,setItem:()=>{},removeItem:()=>{}}, JSON, Math, Date, Array, Object, String, Number, Boolean, RegExp, Error, isFinite, parseInt, parseFloat};
  ctx.window = ctx; ctx.globalThis = ctx; vm.createContext(ctx);
  for (const f of ["rp/escutil.js", "rp/scope.js", "rp/stage_gate.js", "rp/agent_relations.js", "rp/lorebook.js", "rp/prompt.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  const b = ctx.RP_PROMPT.buildMessages({name: "甲", fields: {}}, {runId: "gate", novel: "书", relations: [
    {source_character: "甲", target_character: "乙", relationship_summary: "仍在观察", relation_base: 20, unresolved: "旧信未还"},
    {source_character: "乙", target_character: "甲", relationship_summary: "乙的私密底牌", relation_base: 80}
  ], history: []}, {maxContext: 4096});
  const text = b.messages.filter(x => x.role === "system").map(x => x.content || "").join("\n");
  assert(text.includes("阶段门") && text.includes("平淡") && text.includes("旧信未还"));
  assert(!text.includes("乙的私密底牌"));
});

console.log(`stage_gate: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
