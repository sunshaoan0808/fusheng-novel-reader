const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 统计型反 slop 回归 (2026-12-02): 口头禅跨回复计数 / 整句复读 / 一次性提醒。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), setTimeout, Promise };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/slopstat.js", "utf8"), ctx);
const S = ctx.RP_SLOPSTAT;
let n = 0;
const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };
const K = "nd_chat_test_甲";

t("口头禅计数: 3 次触发提醒, 消费后不再重复, 6 次再提醒", ()=>{
  // 三条回复句子各不相同（否则整句复读会先触发），只共享口头禅短语
  S.observe(K, "他嘴角微微上扬，望着窗外，没有说话。");
  S.observe(K, "她嘴角微微上扬，转身看向门口的风铃。");
  assert.strictEqual(S.noteFor(K), ""); // 2 次未到阈值
  S.observe(K, "他嘴角微微上扬，把茶杯轻轻放回桌上。");
  const note = S.noteFor(K);
  assert(note.includes("嘴角微微上扬") && note.includes("3 次"), note);
  assert.strictEqual(S.noteFor(K), ""); // 一次性, 已消费
  S.observe(K, "她嘴角微微上扬，抬手拢了拢耳边的碎发。");
  S.observe(K, "他嘴角微微上扬，目光落在信纸的落款处。");
  S.observe(K, "她嘴角微微上扬，推开半掩着的木门走了出去。");
  assert(S.noteFor(K).includes("6 次"));
});

t("整句复读: 同一长句在不同回复重复出现被抓", ()=>{
  const K2 = "nd_chat_test_乙";
  S.observe(K2, "夜色像一张缓缓收紧的网，罩住了整条长街。他站在原地。");
  assert.strictEqual(S.noteFor(K2), "");
  S.observe(K2, "夜色像一张缓缓收紧的网，罩住了整条长街。她转身离去。");
  const note = S.noteFor(K2);
  assert(note.includes("复读") && note.includes("夜色像一张缓缓收紧的网"), note);
});

t("会话隔离: 别的会话不串计数", ()=>{
  assert.strictEqual(S.noteFor("nd_chat_test_丙"), "");
  assert.strictEqual(S.stats("nd_chat_test_丙").turns, 0);
});

t("stats 与 reset", ()=>{
  const st = S.stats(K);
  assert(st.turns >= 6 && st.phrases["嘴角微微上扬"] >= 6, JSON.stringify(st));
  S.reset(K);
  assert.strictEqual(S.stats(K).turns, 0);
});

t("静态守卫: 注册与接线都在", ()=>{
  assert(fs.readFileSync(WWW + "/index.html", "utf8").includes("rp/slopstat.js"), "index 注册");
  const pl = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(pl.includes("RP_SLOPSTAT.noteFor(k)"), "发送前取提醒");
  assert(pl.includes("RP_SLOPSTAT.observe(k,"), "发送后计数");
  assert(pl.includes("__slopNote"), "穿越路也注入");
});

console.log("PASS:", n, "项");
