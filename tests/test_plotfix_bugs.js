/* 真 bug 回归：
 *  1) worldsim.applyReply 必须落盘 ⟦在场=…⟧（旧代码解析了但从不消费）；
 *  2) 穿越 HUD renderWsBar 必须按 worldsim 真实字段读取时间/天气/地点
 *     （旧代码读 ws.weather/ws.date/ws.loc，字段不存在 → 兜底恒空）。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES } = require("./lib_appsrc.js");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* ---------- 1) worldsim present 落盘（纯逻辑） ---------- */
(function(){
  const store = {};
  const ctx = {localStorage: {
      getItem: k => (k in store ? store[k] : null),
      setItem: (k, v) => { store[k] = String(v); },
      removeItem: k => { delete store[k]; },
    }, console, Math, Date, JSON};
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/worldsim.js", "utf8"), ctx, {filename: "worldsim.js"});
  const W = ctx.RP_WORLDSIM;
  W.ensure("c1", {novel: "红楼梦"});
  const r = W.applyReply("c1", "众人围坐。⟦在场=宝玉,黛玉⟧", {novel: "红楼梦"});
  t("applyReply 剥离在场标记", r.changed === true && r.clean.indexOf("⟦") < 0);
  const st = W.get("c1");
  t("在场人物已落盘", Array.isArray(st.present) && st.present.join(",") === "宝玉,黛玉");
  t("renderPrompt 注入在场人物", W.renderPrompt("c1", {novel: "红楼梦"}).indexOf("在场人物：宝玉、黛玉") >= 0);
  t("briefHTML 显示在场人物", W.briefHTML("c1", {novel: "红楼梦"}).indexOf("宝玉、黛玉") >= 0);
  W.applyReply("c1", "只剩宝玉。⟦在场=宝玉⟧", {novel: "红楼梦"});
  t("在场人物可覆盖更新", W.get("c1").present.join(",") === "宝玉");
})();

/* ---------- 2) 穿越 HUD 字段（真 app 函数 + mock DOM） ---------- */
(function(){
  function mkEl(){
    const _listeners = {};
    return {innerHTML: "", textContent: "", value: "", checked: false,
      classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
      style: {}, dataset: {},
      querySelector(){ return null; }, querySelectorAll(){ return []; },
      addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
      removeEventListener(){}, appendChild(){}, remove(){}, setAttribute(){}, getAttribute(){ return null; },
      removeAttribute(){}, closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
      getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0}; }};
  }
  const els = {};
  const ls = (function(){ const m = {}; return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; },
  };})();
  const document = {
    body: mkEl(), head: mkEl(),
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: sel => { const mm = String(sel).match(/^#([\w-]+)$/); return mm ? (els[mm[1]] || (els[mm[1]] = mkEl())) : null; },
    querySelectorAll: () => [], createElement: () => mkEl(),
  };
  const DATA = {index: [{run_id: "r1", novel: "红楼梦"}],
    runs: {r1: {run_id: "r1", novel: "红楼梦", worldbook: [], relations: [], profiles: []}},
    rp_cards: {r1: []}};
  const ctx = {localStorage: ls, document, console,
    alert(){}, confirm(){ return true; }, prompt(){ return null; },
    setTimeout: () => 0, clearTimeout(){}, fetch: () => Promise.reject(new Error("no net")),
    scrollTo(){}, devicePixelRatio: 2, Image: function(){ return mkEl(); }};
  ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA;
  vm.createContext(ctx);
  for(const f of ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
    "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js", "rp/aifill.js",
    "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/worldsim.js", "rp/traverse.js", "rp/traverse2.js",
    ...APP_FILES(WWW)]){
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  }
  vm.runInContext("window.__DATA__=" + JSON.stringify(DATA), ctx);
  vm.runInContext("INDEX = window.__DATA__.index;", ctx);
  const trav = vm.runInContext(`RP_TRAVERSE.newSession({mode:"body", worldKind:"book",
    worldId:"r1", worldName:"《红楼梦》", charName:"", anchorTitle:"初入荣府"})`, ctx);
  /* traverse state 留空，强制走 worldsim 兜底 */
  vm.runInContext(`RP_TRAVERSE.saveState("${trav.id}", RP_TRAVERSE.defaultState())`, ctx);
  vm.runInContext(`CHAT.mode="traverse"; CHAT.travId="${trav.id}";`, ctx);
  const ws = vm.runInContext(`RP_WORLDSIM.ensure("nd_travchat_${trav.id}", {novel:"红楼梦"})`, ctx);
  ws.wx = 3; /* 雨 */
  vm.runInContext(`RP_WORLDSIM.save("nd_travchat_${trav.id}", ${JSON.stringify(ws)})`, ctx);
  vm.runInContext("renderWsBar()", ctx);
  const html = els["wsbar"].innerHTML;
  t("HUD 显示 worldsim 天气", html.indexOf("雨") >= 0);
  t("HUD 显示 worldsim 时间", html.indexOf("乾隆十五年") >= 0);
  t("HUD 显示 worldsim 地点", html.indexOf("大观园") >= 0);
})();

console.log(`plotfix_bugs: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
