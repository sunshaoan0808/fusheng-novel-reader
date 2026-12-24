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
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx, {filename: "rp/memory.js"});
vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx, {filename: "rp/prompt.js"});
vm.runInContext(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), ctx, {filename: "rp/chat.js"});
const M = vm.runInContext("RP_MEM", ctx);
const P = vm.runInContext("RP_PROMPT", ctx);
const Chat = vm.runInContext("RP", ctx);
let pass = 0, fail = 0;
function t(name, fn) {
  try { if (fn()) { pass++; console.log("ok -", name); }
    else { fail++; console.log("FAIL -", name); } }
  catch (e) { fail++; console.log("FAIL -", name, e.stack || e.message); }
}

const m1 = {mid: "m1", role: "user", content: "今晚去桥边。"};
const m1same = {mid: "m1", role: "user", content: "今晚去桥边。"};
const m1changed = {mid: "m1", role: "user", content: "今晚去城门。"};

t("sourceStamp exported", () => typeof M.sourceStamp === "function");
t("sourceStamp stable for same source", () => M.sourceStamp(m1) === M.sourceStamp(m1same) && /^[0-9a-f]{8}$/.test(M.sourceStamp(m1)));
t("sourceStamp changes with message content", () => M.sourceStamp(m1) !== M.sourceStamp(m1changed));
t("makeSourceRef carries source identity and range", () => {
  const ref = M.makeSourceRef(m1, {from: "m1", to: "m2"});
  return ref && ref.msgId === "m1" && ref.msgFrom === "m1" && ref.msgTo === "m2" && ref.stamp === M.sourceStamp(m1);
});

t("sourceStamp includes role and id", () =>
  M.sourceStamp(m1) !== M.sourceStamp({mid: "m2", role: "user", content: "今晚去桥边。"}) &&
  M.sourceStamp(m1) !== M.sourceStamp({mid: "m1", role: "assistant", content: "今晚去桥边。"}));

const prev = {migrated3: true, profile3: [], event3: [], record3: [], short: [], long: ""};
const source = [{id: "m1", role: "user", content: "今晚去桥边。"}, {id: "m2", role: "assistant", content: "我会记得。"}];
const next = M.parseState3(JSON.stringify({
  profile: [{text: "去桥边", sourceMsgId: "m1"}],
  facts: [{text: "他说会记得", cat: "其他", sourceMsgId: "m2"}],
  event: [{topic: "桥边约定", state: "已约好", sourceMsgId: "m1"}],
  record: [{gist: "今晚去桥边", sourceMsgId: "m1"}]
}), prev, {from: "m1", to: "m2"}, {sources: source});
t("new profile/fact/event/record entries carry src", () =>
  [next.profile3[0], next.profile3[1], next.event3[0], next.record3[0]].every(x =>
    x.src && x.src.msgId && x.src.msgFrom === "m1" && x.src.msgTo === "m2" && /^[0-9a-f]{8}$/.test(x.src.stamp)));
t("sourceMsgId selects the stamped source", () => next.profile3[0].src.stamp === M.sourceStamp(source[0]) && next.profile3[1].src.stamp === M.sourceStamp(source[1]));
t("record accepts object form without losing gist", () => next.record3[0].gist === "今晚去桥边");

const edited = [source[0], {...source[1], content: "改口了"}];
t("sourceStatus distinguishes valid, invalid and legacy", () =>
  M.sourceStatus(next.profile3[1], source) === "verified" &&
  M.sourceStatus(next.profile3[1], edited) === "invalid" && M.sourceStatus({}, []) === "unverified");
t("missing source invalidates without deleting", () => M.sourceStatus(next.event3[0], []) === "invalid" && next.event3.length === 1);
t("factsOf validates with supplied history", () => M.factsOf(next, edited).length === 0 && M.factsOf(next, source).length === 1);
M.save("stamp", "甲", next);
const beforeRead = store.nd_mem2_stamp_甲;
t("prompt excludes invalid profile/event/record and preserves storage", () => {
  const r = M.renderBudgeted("stamp", "甲", 5000, {history: []});
  return !r.text.includes("去桥边") && !r.text.includes("会记得") && store.nd_mem2_stamp_甲 === beforeRead &&
    r.memoryRows.some(x => x.reason === "source-invalid");
});
t("端到端: mapHistory 后仍保留合法来源并隔离改删与私密记忆", () => {
  const valid = {mid: "e2e-1", role: "user", content: "今晚在北桥见面。"};
  const changedAtWrite = {mid: "e2e-2", role: "user", content: "原本约在南桥。"};
  const deletedAtWrite = {mid: "e2e-3", role: "assistant", content: "我会带信物。"};
  const rawHistory = [valid, {mid: "e2e-2", role: "user", content: "后来改到城门。"}];
  M.save("e2e", "甲", {
    migrated3: true, mood: null, short: [], long: "",
    profile3: [
      {id: "valid", text: "合法记忆：北桥之约", src: {msgId: valid.mid, stamp: M.sourceStamp(valid)}},
      {id: "changed", text: "失效记忆：南桥之约", src: {msgId: changedAtWrite.mid, stamp: M.sourceStamp(changedAtWrite)}},
      {id: "deleted", text: "失效记忆：会带信物", src: {msgId: deletedAtWrite.mid, stamp: M.sourceStamp(deletedAtWrite)}},
      {id: "private", text: "乙的私密画像", knowledge: {world: "private", characterIds: ["乙"]}}
    ],
    event3: [{id: "private-perm", topic: "乙的永久秘密", state: "不可泄漏", perm: true,
      knowledge: {world: "private", characterIds: ["乙"]}}],
    record3: []
  });
  const mapped = Chat.mapHistory(rawHistory);
  const built = P.buildMessages({name: "甲", fields: {}}, {
    novel: "book-1", history: mapped,
    memBudgeted: {runId: "e2e", name: "甲", novel: "book-1", query: "",
      rawHistory: rawHistory,
      perspective: {world: "book-1", worldId: "book-1", characterIds: ["甲"]}}
  }, {maxContext: 8192});
  const system = built.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
  return system.includes("合法记忆：北桥之约") &&
    !system.includes("失效记忆：南桥之约") &&
    !system.includes("失效记忆：会带信物") &&
    !system.includes("乙的私密画像") &&
    !system.includes("乙的永久秘密");
});
t("valid source and unstamped legacy remain in prompt", () => {
  const st = {...next, profile3: [...next.profile3, {id: 99, text: "旧画像"}]};
  M.save("stamp", "甲", st);
  const r = M.renderBudgeted("stamp", "甲", 5000, {history: source});
  return r.text.includes("去桥边") && r.text.includes("旧画像");
});
t("analysis prompt excludes stale previous entries", () => !M.buildAnalysisPrompt3("甲", "", next, "", []).includes("桥边约定"));
t("album source badge displays invalid and unverified", () => M.sourceBadge(next.event3[0], []) .includes("出处已失效") && M.sourceBadge({}, []).includes("出处未验证"));

t("opaque APEX block cannot reintroduce invalid record", () => {
  vm.runInContext(fs.readFileSync(WWW + "/rp/apex.js", "utf8"), ctx);
  const r = M.renderBudgeted("stamp", "甲", 5000, {history: [], apex: {text: "过期记录块", items: 1}});
  return !r.text.includes("过期记录块");
});
t("sourceHistory reads actual scoped chat storage", () => {
  store.nd_chat_stamp_甲 = JSON.stringify(source);
  store.nd_travchat_旅人 = JSON.stringify(source);
  return M.sourceStatus(next.event3[0], M.sourceHistory("stamp", "甲")) === "verified" && M.sourceHistory("trav", "旅人").length === 2;
});
t("sourceHistory prefers live history reader over storage", () => {
  ctx.getHist = () => edited;
  const status = M.sourceStatus(next.profile3[1], M.sourceHistory("stamp", "甲"));
  delete ctx.getHist;
  return status === "invalid";
});
t("APEX retrieval excludes changed and deleted sources", () => {
  store.nd_chat_stamp_甲 = "[]";
  const A = vm.runInContext("RP_APEX", ctx);
  return A.retrieveApex("stamp", "甲", "桥边", [], 5).cands.length === 0;
});
t("album renders source badges for all four store entry types", () => {
  const ui = fs.readFileSync(WWW + "/js/app_memory.js", "utf8");
  return ["sourceBadge(f)", "sourceBadge(p)", "sourceBadge(e)", "sourceBadge(r)"].every(x => ui.includes(x));
});

(async () => {
  vm.runInContext(fs.readFileSync(WWW + "/rp/scope.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/agent_relations.js", "utf8"), ctx);
  const R = vm.runInContext("AGENT_RELATIONS", ctx);
  const chat = async () => JSON.stringify([{a: "甲", b: "乙", summary: "结盟", sourceMsgId: "m2"}]);
  for (let i = 0; i < 6; i++) await R.detectChanges("stamp", "甲", source, chat, {});
  t("dynamic relation writes selected source stamp", () => R.getDyn("stamp", "甲")[0].src.stamp === M.sourceStamp(source[1]));
  t("invalid dynamic relation cannot override static prompt relation", () => R.merged("stamp", [], "甲", edited).length === 0 && R.getDyn("stamp", "甲").length === 1);
  vm.runInContext(fs.readFileSync(WWW + "/rp/relation_archive.js", "utf8"), ctx);
  const A = vm.runInContext("RP_RELARCHIVE", ctx);
  t("collect and collectRaw exclude invalid memory sources", () =>
    A.collect("stamp", "甲", {history: []}).experiences.length === 0 && A.collectRaw("stamp", "甲", {history: []}).experiences.length === 0);
  const history = Array.from({length: 10}, (_, i) => ({mid: "real" + i, role: i % 2 ? "assistant" : "user", content: "原文" + i, seq: i, thinking: "思考"}));
  M.save("real", "甲", prev);
  let analysisInput = "";
  const result = await M.maybeAnalyze("real", "甲", history, {}, async (cfg, messages) => {
    analysisInput = messages[0].content;
    return JSON.stringify({facts: [{text: "真实抽取", sourceMsgId: "real3"}]});
  }, "", true);
  const actual = M.get("real", "甲");
  t("real analyzer stamps complete source fields, not stripped citation proxy", () => result.analyzed && actual.profile3[0].src.stamp === M.sourceStamp(history[3]));
  t("real analyzer exposes message ids for source selection", () => analysisInput.includes("[msgId=real3]"));
  t("real analyzed entry stays valid until content changes", () =>
    M.sourceStatus(actual.profile3[0], history) === "verified" &&
    M.sourceStatus(actual.profile3[0], history.map(m => m.mid === "real3" ? {...m, content: "编辑后"} : m)) === "invalid");
  console.log(`memstamp: ${pass} pass, ${fail} fail`);
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
