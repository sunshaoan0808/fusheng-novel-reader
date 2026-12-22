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

console.log(`memstamp: ${pass} pass, ${fail} fail`);
if (fail) process.exit(1);
