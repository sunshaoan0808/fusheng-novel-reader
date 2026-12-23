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
let n = 0; const t = (name, fn)=>{ try{ fn(); n++; console.log("ok -", name); }
  catch(e){ console.log("FAIL -", name, "::", e && e.message || e); process.exitCode = 1; } };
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

/* ================= UI 层 (js/app_bagquest.js) ================= */
/* 假 DOM 夹具：view/titleEl/subEl/document/CHAT 等全局按 app_core 口径桩出，
 * RP_TRAVERSE 用内存 stub（getState 深拷贝，模拟真实读盘-写盘分离）。 */
function mkUi(){
  const store = {}, toasts = [];
  const ctx = {
    console: {warn(){}, log(){}, error(){}}, JSON, Math, Date, Number, String, Object, Array,
    parseInt, parseFloat, isNaN, Boolean, RegExp, Error,
    localStorage: {getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; }},
    setTimeout, Promise,
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/bagquest.js", "rp/onturn.js", "rp/status.js", "rp/wiring.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  const trav = {
    _defs: {}, _states: {},
    get: id => trav._defs[id] || null,
    getState: id => JSON.parse(JSON.stringify(trav._states[id] ||
      {date: "", loc: "", favor: {}, items: [], progress: "", flags: {}})),
    saveState: (id, st) => { trav._states[id] = JSON.parse(JSON.stringify(st)); },
  };
  ctx.RP_TRAVERSE = trav;
  vm.runInContext(`
    var view = {innerHTML: ""}, titleEl = {textContent: ""}, subEl = {textContent: ""};
    var CHAT = {mode: "single", runId: "r1", name: "", members: [], travId: ""};
    var __backAction = null;
    var document = {getElementById: id => (__els[id] || null), body: {classList: {remove(){}, add(){}}}};
    var __els = {};
    const esc = s => String(s == null ? "" : s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");
    function icon(){ return ""; }
    function rpToast(m){ __toasts.push(m); }
    function chatHistKey(){ return "nd_chat_" + CHAT.runId + "_" + (CHAT.name || CHAT.mode); }
    window.scrollTo = function(){};
  `, ctx);
  ctx.__els = {}; ctx.__toasts = toasts;
  vm.runInContext(fs.readFileSync(WWW + "/js/app_bagquest.js", "utf8"), ctx, {filename: "app_bagquest.js"});
  return {ctx, toasts, trav, BQ: vm.runInContext("RP_BAGQ", ctx),
    render: src => vm.runInContext(src, ctx), html: () => ctx.view.innerHTML};
}
/* 从渲染产物里取指定函数的 onclick 语句并执行（模拟真机点击） */
function clickOnclick(u, fnName){
  const m = u.html().match(new RegExp('onclick="([^"]*' + fnName + '\\([^"]*\\)[^"]*)"'));
  assert(m, "存在 " + fnName + " 按钮");
  vm.runInContext(m[1], u.ctx);
}

const KU = "nd_chat_r1_甲";

 t("UI: 渲染转义任务名/物品备注", ()=>{
  const u = mkUi();
  u.BQ.addQuest(KU, "<img src=x>");
  u.BQ.addItem(KU, "扳指", 2, 'a"b');
  u.render('CHAT.name="甲"; showBagQuest();');
  assert(u.html().includes("&lt;img src=x&gt;"), "任务名转义");
  assert(u.html().includes("扳指 ×2"), "数量展示");
  assert(u.html().includes("a&quot;b") || u.html().includes("a\"b") === false, "备注转义");
});

t("UI: 删任务按钮真实可点(不 ReferenceError 且真删)", ()=>{
  const u = mkUi();
  u.BQ.addQuest(KU, "查清戒指的来历");
  u.render('CHAT.name="甲"; showBagQuest();');
  clickOnclick(u, "bagqDelQuest");
  assert.strictEqual(u.BQ.quests(KU).length, 0, "点击后任务应被删除");
});

t("UI: 完成任务按钮真实可点", ()=>{
  const u = mkUi();
  const q = u.BQ.addQuest(KU, "找到老杨头");
  u.render('CHAT.name="甲"; showBagQuest();');
  clickOnclick(u, "bagqToggleQuest");
  assert.strictEqual(u.BQ.quests(KU).filter(x => x.id === q.id)[0].done, true, "点击后应置 done");
});

t("UI: 删物品按钮真实可点", ()=>{
  const u = mkUi();
  u.BQ.addItem(KU, "铁戒指", 1, "幽光");
  u.render('CHAT.name="甲"; showBagQuest();');
  clickOnclick(u, "bagqDelItem");
  assert.strictEqual(u.BQ.bag(KU).length, 0, "点击后背包应清空");
});

t("UI: 单聊好感保存走 setFavor 通道", ()=>{
  const u = mkUi();
  u.render('CHAT.name="林黛玉"; showBagQuest();');
  u.ctx.__els["bqFav0"] = {value: "55"};
  clickOnclick(u, "bagqSaveFavor");
  assert.strictEqual(vm.runInContext("RP_WIRING.favorOf('r1','林黛玉')", u.ctx), 55);
});

t("UI: 穿越好感保存遇 favor 被并发写坏不崩且不吞其余成员", ()=>{
  const u = mkUi();
  u.trav._defs["t1"] = {id: "t1"};
  u.trav._states["t1"] = {favor: {"甲": 1, "乙": 2}, items: []};
  u.render('CHAT.mode="traverse"; CHAT.travId="t1"; showBagQuest();');
  // 模拟渲染后、保存前 AI ws 并发写把 favor 整段写坏
  u.trav._states["t1"].favor = "broken";
  u.ctx.__els["bqFav0"] = {value: "42"};
  u.ctx.__els["bqFav1"] = {value: "7"};
  clickOnclick(u, "bagqSaveFavor");
  const st = u.trav._states["t1"];
  assert(st.favor && typeof st.favor === "object", "favor 应重建为对象");
  assert.strictEqual(st.favor["甲"], 42);
  assert.strictEqual(st.favor["乙"], 7);
});

t("UI: 穿越物品保存剥空行并回显", ()=>{
  const u = mkUi();
  u.trav._defs["t1"] = {id: "t1"};
  u.trav._states["t1"] = {favor: {}, items: ["旧物"]};
  u.render('CHAT.mode="traverse"; CHAT.travId="t1"; showBagQuest();');
  u.ctx.__els["bqTravItems"] = {value: "刀\n\n  \n伞"};
  clickOnclick(u, "bagqSaveTravItems");
  assert.deepStrictEqual(u.trav._states["t1"].items, ["刀", "伞"]);
  assert(u.toasts.includes("物品已保存"), "保存后应 toast");
});

t("静态守卫: onclick 动态 id 实参必须带引号(escutil 口径)", ()=>{
  const page = fs.readFileSync(WWW + "/js/app_bagquest.js", "utf8");
  assert(!/onclick="bagq\w+\(\$\{jq\(/.test(page), "禁裸 ${jq()} 不带引号");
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
