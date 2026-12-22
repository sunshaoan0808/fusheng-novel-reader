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
const M = vm.runInContext("RP_MEM", ctx);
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

(async () => {
  vm.runInContext(fs.readFileSync(WWW + "/rp/scope.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/agent_relations.js", "utf8"), ctx);
  const R = vm.runInContext("AGENT_RELATIONS", ctx);
  const chat = async () => JSON.stringify([{a: "甲", b: "乙", summary: "结盟", sourceMsgId: "m2"}]);
  for (let i = 0; i < 6; i++) await R.detectChanges("stamp", "甲", source, chat, {});
  t("dynamic relation writes selected source stamp", () => R.getDyn("stamp", "甲")[0].src.stamp === M.sourceStamp(source[1]));
  console.log(`memstamp: ${pass} pass, ${fail} fail`);
  if (fail) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
