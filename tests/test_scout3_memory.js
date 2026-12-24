/* scout3: 记忆适用性闸 + 情景/摘要双轨。 */
"use strict";
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const ctx = {console, localStorage, getRpCfg: () => ({leanmem: true}), JSON, Math, Date, String, Number, Object, Array, parseInt, parseFloat, isFinite};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["/rp/memory.js", "/rp/prompt.js"]) {
  vm.runInContext(fs.readFileSync(WWW + f, "utf8"), ctx, {filename: f});
}
const M = vm.runInContext("RP_MEM", ctx);
const P = vm.runInContext("RP_PROMPT", ctx);
let pass = 0, fail = 0;
function t(name, fn) {
  try { if (fn()) { pass++; console.log("ok -", name); }
    else { fail++; console.log("FAIL -", name); }
  } catch (e) { fail++; console.log("FAIL -", name, e.stack || e.message); }
}
function state() {
  return {migrated3: true, mood: null, short: [], long: "", profile3: [
    {id: "sup", text: "旧约定在南桥", status: "superseded", supersededBy: "ev-new"},
    {id: "done", text: "已解决的旧争执", status: "resolved"},
    {id: "far", text: "三年前在北方看花灯", subject: "花灯"},
    {id: "open", text: "桥边约定尚未兑现", unfinished: true, conflictKey: "meeting"},
    {id: "summary", text: "会面计划仍在南桥", conflictKey: "meeting"}
  ], event3: [{
    id: "ev-new", topic: "桥边会面", state: "已经改到北桥，等待兑现",
    t_anchor: "今晚", occurredAt: "2026-12-24T20:00:00Z", conflictKey: "meeting",
    quote: {sourceId: "m1", text: "改到北桥"}, quoteStatus: "verified",
    src: {msgId: "m1", stamp: M.sourceStamp({mid: "m1", role: "user", content: "改到北桥"})}
  }], record3: []};
}
const opts = {
  query: "今晚桥边北桥会面",
  scene: "桥边会面",
  presentCharacters: ["甲", "乙"],
  history: [{mid: "m1", role: "user", content: "改到北桥"}],
  perspective: {world: "book", worldId: "book", characterIds: ["甲"]}
};
M.save("scout3", "甲", state());

/* 适用性闸必须逐条给出可查的原因码，并保留未了事项。 */
t("适用性闸拦截替代/已解决/无关旧事，保留未了事项", () => {
  assert.strictEqual(typeof M.assessApplicability, "function");
  const st = M.get("scout3", "甲");
  const by = id => M.assessApplicability(st.profile3.find(x => x.id === id), opts);
  return by("sup").reason === "superseded" &&
    by("done").reason === "resolved-stale" &&
    by("far").reason === "irrelevant" &&
    by("open").ok === true && by("open").continuity === true;
});

t("renderBudgeted 保留拦截记录且不把旧事静默注入", () => {
  const r = M.renderBudgeted("scout3", "甲", 3000, opts);
  const row = id => r.memoryRows.find(x => String(x.id) === id);
  return !r.text.includes("旧约定在南桥") && !r.text.includes("已解决的旧争执") &&
    !r.text.includes("三年前在北方看花灯") && r.text.includes("桥边约定尚未兑现") &&
    row("sup").reason === "superseded" && row("done").reason === "resolved-stale" &&
    row("far").reason === "irrelevant" && row("open").selected === true;
});

t("当前视角仍隔离他人私密记忆，三条线共用同一闸且不回退", () => {
  const st = state();
  ["剧情线", "同修线", "日常线"].forEach((line, i) => {
    st.profile3.push({id: "private-" + i, text: line + "乙的密事桥边", line,
      knowledge: {world: "private", characterIds: ["乙"]}});
  });
  M.save("scout3-lines", "甲", st);
  const base = Object.assign({}, opts, {line: "剧情线"});
  const a = M.renderBudgeted("scout3-lines", "甲", 3000, base);
  const b = M.renderBudgeted("scout3-lines", "甲", 3000, Object.assign({}, opts, {line: "同修线"}));
  const c = M.renderBudgeted("scout3-lines", "甲", 3000, Object.assign({}, opts, {line: "日常线"}));
  return [a, b, c].every(r => !r.text.includes("乙的密事") &&
    r.memoryRows.some(x => x.reason === "perspective-filtered"));
});

t("摘要被新证据修订时保留修订痕", () => {
  const prev = {migrated3: true, mood: null, short: [], long: "", profile3: [
    {id: "p1", text: "关系摘要：旧状态", updatedAt: 1}
  ], event3: [], record3: []};
  const source = [{mid: "m2", role: "user", content: "关系已改为互信"}];
  const next = M.parseState3(JSON.stringify({profile: [{text: "关系摘要：新状态", revisionOf: "p1", sourceMsgId: "m2"}]}), prev,
    {from: "m2", to: "m2"}, {sources: source});
  const p = next.profile3[0];
  return p.text === "关系摘要：新状态" && p.revisionOf === "p1" &&
    Array.isArray(p.revisionHistory) && p.revisionHistory.length === 1 &&
    p.revisionHistory[0].from === "关系摘要：旧状态" && p.revisionHistory[0].to === "关系摘要：新状态";
});

t("情景轨带时间戳、来源和原话锚点，且与摘要冲突时情景胜出", () => {
  const r = M.renderBudgeted("scout3", "甲", 3000, opts);
  const ev = r.memoryRows.find(x => String(x.id) === "ev-new");
  const summary = r.memoryRows.find(x => String(x.id) === "summary");
  return r.tracks && r.tracks.summary > 0 && r.tracks.episodic > 0 &&
    ev && ev.track === "episodic" && ev.occurredAt === "2026-12-24T20:00:00Z" &&
    ev.quoteAnchor && ev.quoteAnchor.text === "改到北桥" &&
    summary && summary.reason === "episodic-conflict" && summary.selected === false &&
    r.text.includes("2026-12-24T20:00:00Z") && r.text.includes("原话锚点：改到北桥");
});

t("装配透视保留闸判定、表达方式、冲突和双轨统计", () => {
  const built = P.buildMessages({name: "甲", fields: {}}, {
    runId: "scout3", name: "甲", history: [{role: "user", content: "今晚去桥边"}],
    scene: "桥边会面", presentCharacters: ["甲", "乙"], query: opts.query,
    memBudgeted: Object.assign({runId: "scout3", name: "甲", query: opts.query}, opts)
  }, {maxContext: 8192, memBudget: 3000});
  const rows = built.lastAssembly.memoryRows;
  return rows.some(x => x.reason === "superseded" && x.gate && x.gate.expression === "暂不提") &&
    rows.some(x => x.reason === "episodic-conflict") &&
    built.lastAssembly.memoryApplicability && built.lastAssembly.memoryApplicability.tracks.episodic > 0;
});

t("裸 query 只作排序信号，不硬淘汰连续性记忆（清安录 Q1/Q8）", () => {
  const st = M.get("scout3", "甲");
  const far = st.profile3.find(x => x.id === "far");
  const bare = M.assessApplicability(far, {query: "今晚去桥边赴约", history: opts.history, perspective: opts.perspective});
  const scoped = M.assessApplicability(far, opts);
  return bare.ok === true && scoped.reason === "irrelevant";
});

console.log("scout3_memory:", pass + " pass,", fail + " fail");
process.exit(fail ? 1 : 0);
