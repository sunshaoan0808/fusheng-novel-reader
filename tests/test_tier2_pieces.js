const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 二梯队补件回归 (2026-12-02): #5 记忆全局暂停收集 / #1 删除单个候选版本。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), setTimeout, Promise,
  setInterval: () => 0, clearInterval: () => {} };
ctx.window = ctx;
ctx.__DATA__ = { runs: {}, index: [], rp_cards: {} };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/chat.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/memory.js", "utf8"), ctx);
const RP = vm.runInContext("RP", ctx), MEM = vm.runInContext("RP_MEM", ctx);
let n = 0;
const t = async (name, fn)=>{ await fn(); n++; console.log("ok -", name); };

(async ()=>{
await t("#5 暂停收集: maybeAnalyze 直接跳过且不调模型, force 可越过", async ()=>{
  MEM.setCollectPaused(true);
  assert.strictEqual(MEM.collectPaused(), true);
  let called = false;
  const hist = Array.from({length: 30}, (_, i)=>({ role: i % 2 ? "assistant" : "user", content: "消息" + i, mid: "m" + i }));
  const r = await MEM.maybeAnalyze("runX", "角色甲", hist, { base: "b", key: "k", model: "m" },
    ()=>{ called = true; return Promise.resolve("{}"); }, "");
  assert.strictEqual(r.paused, true);
  assert.strictEqual(called, false);
  const r2 = await MEM.maybeAnalyze("runX", "角色甲", hist, { base: "b", key: "k", model: "m" },
    ()=>{ called = true; return Promise.resolve("{}"); }, "", true);
  assert.notStrictEqual(r2.paused, true); // force 越过暂停（手动重试路径）
  MEM.setCollectPaused(false);
  assert.strictEqual(MEM.collectPaused(), false);
});

await t("#1 delCandidate: 删当前版本、ci 钳制、剩一个后拒绝", ()=>{
  const m = { role: "assistant", content: "乙版", candidates: ["甲版", "乙版", "丙版"], ci: 1 };
  assert.strictEqual(RP.delCandidate(m), true);
  assert.deepStrictEqual(Array.from(m.candidates), ["甲版", "丙版"]);
  assert.strictEqual(m.ci, 1); assert.strictEqual(m.content, "丙版");
  assert.strictEqual(RP.delCandidate(m), true);
  assert.deepStrictEqual(Array.from(m.candidates), ["甲版"]);
  assert.strictEqual(m.ci, 0); assert.strictEqual(m.content, "甲版");
  assert.strictEqual(RP.delCandidate(m), false); // 只剩一个, 不许删
  assert.strictEqual(RP.delCandidate({ role: "assistant", content: "x" }), false); // 无候选
});

await t("静态守卫: UI 接线都在", ()=>{
  const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
  assert(prefs.includes("delCandidateMsg("), "swipe 条有删版本按钮");
  const pl = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(pl.includes("window.delCandidateMsg"), "delCandidateMsg 定义");
  const am = fs.readFileSync(WWW + "/js/app_memory.js", "utf8");
  assert(am.includes("toggleMemPause") && am.includes("hint, true"), "记忆页暂停开关+手动重试越过暂停");
});

console.log("PASS:", n, "项");
})().catch(e => { console.error(e); process.exit(1); });
