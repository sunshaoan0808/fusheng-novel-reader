const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
// 行囊与任务回归 (2026-12-02 #4): 任务日志/通用背包存储与注入行 + 好感手改通道。
function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
const ctx = { console, JSON, Math, Date, localStorage: mkStore(), setTimeout, Promise,
  setInterval: () => 0, clearInterval: () => {} };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["rp/bagquest.js", "rp/onturn.js", "rp/status.js", "rp/wiring.js"])
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
const BQ = vm.runInContext("RP_BAGQ", ctx), W = vm.runInContext("RP_WIRING", ctx);
let n = 0; const t = (name, fn)=>{ fn(); n++; console.log("ok -", name); };
const K = "nd_chat_r1_甲";

t("任务: 增/完成/删 + 注入行只含未完成", ()=>{
  const q1 = BQ.addQuest(K, "查清戒指的来历");
  const q2 = BQ.addQuest(K, "找到老杨头");
  assert(q1 && q2 && BQ.quests(K).length === 2);
  assert.strictEqual(BQ.questLine(K), "【当前任务】1、查清戒指的来历；2、找到老杨头");
  BQ.setQuestDone(K, q1.id, true);
  assert.strictEqual(BQ.questLine(K), "【当前任务】1、找到老杨头");
  BQ.delQuest(K, q2.id);
  assert.strictEqual(BQ.questLine(K), "");
  assert.strictEqual(BQ.addQuest(K, "  "), null);
});

t("背包: 增/删 + 注入行带数量与备注", ()=>{
  const it = BQ.addItem(K, "铁戒指", 1, "幽光");
  BQ.addItem(K, "手电", 2, "");
  assert.strictEqual(BQ.bagLine(K), "【随身物品】铁戒指（幽光）、手电×2");
  BQ.delItem(K, it.id);
  assert.strictEqual(BQ.bagLine(K), "【随身物品】手电×2");
  assert(BQ.promptBlock(K).includes("【随身物品】"));
});

t("会话隔离", ()=>{
  assert.strictEqual(BQ.questLine("nd_chat_r1_乙"), "");
  assert.strictEqual(BQ.bagLine("nd_chat_r1_乙"), "");
});

t("好感手改: setFavor 设绝对值、钳制 0-100、与结算共用落盘", ()=>{
  assert.strictEqual(W.setFavor("r1", "林黛玉", 55), 55);
  assert.strictEqual(W.favorOf("r1", "林黛玉"), 55);
  assert.strictEqual(W.setFavor("r1", "林黛玉", 999), 100);
  assert.strictEqual(W.setFavor("r1", "林黛玉", -5), 0);
  const d = W.applyFavorDelta("r1", "林黛玉", 10);
  assert.strictEqual(d.total, 10);
  assert.strictEqual(W.setFavor("r1", "林黛玉", "abc"), null);
});

t("静态守卫: 页面/抽屉/注入接线都在", ()=>{
  const idx = fs.readFileSync(WWW + "/index.html", "utf8");
  assert(idx.includes("rp/bagquest.js") && idx.includes("js/app_bagquest.js"), "index 注册");
  for(const f of ["js/app_chat_core.js", "js/app_group.js", "app.js"])
    assert(fs.readFileSync(WWW + "/" + f, "utf8").includes("showBagQuest()"), f + " 抽屉入口");
  const pl = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(pl.includes("RP_BAGQ.questLine(k)") && pl.includes("__bqQuest"), "发送注入");
  const page = fs.readFileSync(WWW + "/js/app_bagquest.js", "utf8");
  assert(page.includes("bagqSaveFavor") && page.includes("RP_WIRING.setFavor"), "行囊页好感手改");
});

console.log("PASS:", n, "项");
