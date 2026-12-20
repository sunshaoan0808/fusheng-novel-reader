/* AIRP D1: 记忆候选按知识范围过滤，并保留可解释诊断。旧条目默认 world 兼容。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
};
const ctx = {console, localStorage, getRpCfg: () => ({leanmem: true}), JSON, Math, Date, RegExp, String, Number, Object, Array, parseInt, parseFloat};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx, {filename: "rp/memory.js"});
const M = vm.runInContext("RP_MEM", ctx);
let pass = 0, fail = 0;
const t = (name, fn) => {
  try {
    const ok = typeof fn === "function" ? (fn(), true) : fn;
    if(ok) { pass++; console.log("ok -", name); }
    else { fail++; console.log("FAIL -", name); }
  } catch (e) { fail++; console.log("FAIL -", name, "\n    ", e.stack || e.message); }
};

const base = {migrated3: true, mood: null, short: [], long: "", profile3: [
  {id: 1, text: "公开事实", knowledge: {world: "shared"}},
  {id: 2, text: "甲的秘密", knowledge: {world: "private", characterIds: ["甲"]}},
  {id: 3, text: "乙的秘密", knowledge: {world: "private", characterIds: ["乙"]}},
  {id: 4, text: "旧数据事实"}
], event3: [], record3: []};
M.save("book-1", "甲", base);

const own = M.renderBudgeted("book-1", "甲", 1000, {
  perspective: {world: "book-1", characterIds: ["甲"]}
});
const ownRows = own.memoryRows || [];
const byId = id => ownRows.find(r => String(r.id) === String(id));
t("renderBudgeted 返回 memoryRows", Array.isArray(ownRows) && ownRows.length === 4);
t("当前视角保留共享/本人/旧数据", own.text.includes("公开事实") && own.text.includes("甲的秘密") && own.text.includes("旧数据事实"));
t("当前视角隔离他人私密记忆", !own.text.includes("乙的秘密") && byId(3) && byId(3).reason === "perspective-filtered" && byId(3).selected === false);
t("memoryRows 保留 token 与来源", byId(2) && byId(2).tokens > 0 && byId(2).sourcePath === "memory#profile3:2");

const other = M.renderBudgeted("book-1", "甲", 1000, {
  perspective: {world: "book-1", characterIds: ["乙"]}
});
t("切换发言人后只见乙的秘密", other.text.includes("乙的秘密") && !other.text.includes("甲的秘密"));

t("无 perspective 兼容旧调用", M.renderBudgeted("book-1", "甲", 1000, {}).text.includes("甲的秘密"));
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
t("聊天上下文传入世界与发言人视角", /function memCtxFor[\s\S]*perspective = perspective \|\|/.test(chatSrc)
  && /characterIds: \[speaker\]/.test(chatSrc));

t("parseState3 保留 knowledge/quote", () => {
  const prev = {migrated3: true, profile3: [], event3: [], record3: [], short: [], long: ""};
  const next = M.parseState3(JSON.stringify({
    profile: [{text: "带范围事实", knowledge: {world: "private", characterIds: ["甲"]}, quote: "原话一"}],
    facts: [{text: "带引文事实", knowledge: {world: "shared"}, quote: {sourceId: "m1", revisionId: "r1", text: "原话二"}}],
    event: [{topic: "带范围事件", state: "结果", knowledge: {world: "private", characterIds: ["甲"]}, quote: "原话三"}],
    record: []
  }), prev, {from: "m1", to: "m2"});
  assert.strictEqual(JSON.stringify(next.profile3[0].knowledge), JSON.stringify({world: "private", characterIds: ["甲"]}));
  assert.strictEqual(next.profile3[0].quote, "原话一");
  assert.strictEqual(JSON.stringify(next.event3[0].knowledge), JSON.stringify({world: "private", characterIds: ["甲"]}));
  assert.strictEqual(next.event3[0].quote, "原话三");
  assert.strictEqual(next.profile3.some(x => x.text === "带引文事实"), true);
});

console.log(`memory_perspective: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
