const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 群聊导演台补件回归 (2026-12-02 #12): 硬禁言选人过滤 + 自动连演接线。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), setTimeout, Promise };
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/group.js", "utf8"), ctx);
const G = vm.runInContext("RP_GROUP", ctx);
let n = 0; const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };
const MS = ["林黛玉", "贾宝玉", "薛宝钗"];
const TALK100 = { "林黛玉": 100, "贾宝玉": 100, "薛宝钗": 100 };

t("禁言存储与 mutedMapFor", ()=>{
  G.setMuted("r1", "贾宝玉", true);
  assert.strictEqual(G.isMuted("r1", "贾宝玉"), true);
  assert.strictEqual(JSON.stringify(G.mutedMapFor("r1", MS)), JSON.stringify({ "贾宝玉": true }));
  G.setMuted("r1", "贾宝玉", false);
  assert.strictEqual(G.isMuted("r1", "贾宝玉"), false);
});

t("planSpeakers: 禁言者不被 @ 触发、不被随机激活", ()=>{
  const muted = { "贾宝玉": true };
  const sp = G.planSpeakers("贾宝玉，你怎么看？", MS, TALK100, null, { maxSpeakers: 3, muted });
  assert(!sp.includes("贾宝玉"), JSON.stringify(sp));
  assert(sp.includes("林黛玉") && sp.includes("薛宝钗"));
});

t("planSpeakers: 全员禁言返回空（调用方据此提示）", ()=>{
  const muted = { "林黛玉": true, "贾宝玉": true, "薛宝钗": true };
  assert.strictEqual(G.planSpeakers("大家好", MS, TALK100, null, { muted }).length, 0);
});

t("nextInList: 轮流跳过禁言者，全禁言返回 null", ()=>{
  const muted = { "贾宝玉": true };
  assert.strictEqual(G.nextInList(MS, "林黛玉", muted), "薛宝钗");
  assert.strictEqual(G.nextInList(MS, "薛宝钗", muted), "林黛玉");
  assert.strictEqual(G.nextInList(MS, "林黛玉", { "林黛玉": true, "贾宝玉": true, "薛宝钗": true }), null);
  assert.strictEqual(G.nextInList(MS, "薛宝钗"), "林黛玉"); // 无 muted 参数时行为不变
});

t("静态守卫: 抽屉与连演接线都在", ()=>{
  const g = fs.readFileSync(WWW + "/js/app_group.js", "utf8");
  assert(g.includes("toggleMute") && g.includes("toggleAutoGroup"), "抽屉按钮与开关");
  const pl = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(pl.includes("mutedMapFor") && pl.includes("AUTO_GROUP_TEXT") && pl.includes("__autoGroup"), "选人过滤+连演驱动");
});

console.log("PASS:", n, "项");
