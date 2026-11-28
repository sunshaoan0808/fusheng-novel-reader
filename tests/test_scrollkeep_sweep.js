const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js");
// 回归（2026-11-28 全仓扫）：与事件簿同型的「页内动作 → 整页重渲 → 弹回页首」
// 隐患共 7 页（伏笔/世界书/正则/存档/诊断/角色详情/小说工坊）。统一走
// app_core 的 __scrollKeepBegin/End：同页重渲保留滚动，首次进入/切页归零。
function mkEl(){
return {innerHTML: "", textContent: "", value: "", checked: false, tagName: "", scrollTop: 0,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
style: {}, dataset: {},
querySelector(){ return null; }, querySelectorAll(){ return []; },
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0, top:0, right:0, bottom:0, width:0, height:0}; }};
}
const els = {};
const store = {};
const localStorage = {
getItem: k => (k in store ? store[k] : null),
setItem: (k, v) => { store[k] = String(v); },
removeItem: k => { delete store[k]; },
key: i => Object.keys(store)[i] || null,
get length(){ return Object.keys(store).length; },
};
const document = {
body: mkEl(),
getElementById: id => els[id] || (els[id] = mkEl()),
querySelector: sel => {
const mm = String(sel).match(/^#([\w-]+)$/);
if(!mm) return null;
return els[mm[1]] || (els[mm[1]] = mkEl());
},
querySelectorAll: () => [],
createElement: () => mkEl(),
addEventListener(){},
};
const scrollCalls = [];
const ctx = {localStorage, document, console,
alert(){}, confirm(){ return true; }, prompt(){ return null; },
setTimeout: () => 0, clearTimeout(){}, setInterval: () => 1, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(x, y){ scrollCalls.push([x, y]); ctx.scrollY = y; }, scrollY: 0,
devicePixelRatio: 2, innerHeight: 800, location: {reload(){}}};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", "rp/ailog.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const run = (code) => vm.runInContext(code, ctx);
const lastScroll = () => scrollCalls[scrollCalls.length - 1];
const setScroll = (v) => { ctx.scrollY = v; els["view"].scrollTop = v; };

/* ---- 机制层：helper 语义 ---- */
run(`window.__scrollKeepReset()`);
let kp = run(`__scrollKeepBegin("k1")`);
t("机制: 首次进入 top=0", kp.top === 0);
kp = run(`(function(){ const c = __scrollKeepBegin("k1"); __scrollKeepEnd(c); return c; })()`);
setScroll(500);
kp = run(`(function(){ const c = __scrollKeepBegin("k1"); const top = c.top; __scrollKeepEnd(c); return top; })()`);
t("机制: 同页重渲保留 500", kp === 500 && JSON.stringify(lastScroll()) === "[0,500]");
kp = run(`(function(){ const c = __scrollKeepBegin("k2"); const top = c.top; __scrollKeepEnd(c); return top; })()`);
t("机制: 换页键归零", kp === 0 && JSON.stringify(lastScroll()) === "[0,0]");
run(`window.__scrollKeepReset()`);
setScroll(500);
kp = run(`(function(){ const c = __scrollKeepBegin("k2"); const top = c.top; __scrollKeepEnd(c); return top; })()`);
t("机制: 复位后归零", kp === 0);

/* ---- 真实页层：渲染两次, 第二次须保留位置 ---- */
function pageCase(label, renderCode){
  run(`window.__scrollKeepReset()`);
  setScroll(0);
  run(renderCode);
  const first = JSON.stringify(lastScroll());
  setScroll(500);
  run(renderCode);
  t(label + ": 首次归零", first === "[0,0]");
  t(label + ": 页内重渲保留 500", JSON.stringify(lastScroll()) === "[0,500]" && els["view"].scrollTop === 500);
}
pageCase("世界书列表", `renderLoreList("honglou_full")`);
pageCase("正则列表", `renderRegexList("honglou_full", "林黛玉")`);
pageCase("存档页", `renderSaves()`);
pageCase("诊断日志", `showAiLog()`);

/* ---- 静态接线层：7 页 Begin/End 齐全且无残留写死归零 ---- */
const src = __appSource(WWW);
function fnBody(name){
  const pats = ["function\\s+" + name + "\\s*\\(", "window\\." + name + "\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>", name + "\\s*=\\s*(?:async\\s*)?\\([^)]*\\)\\s*=>"];
  for(const p of pats){
    const m = src.match(new RegExp(p));
    if(!m) continue;
    let j = src.indexOf("{", m.index), depth = 0;
    for(let k = j; k < src.length; k++){
      if(src[k] === "{") depth++;
      else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
    }
  }
  return "";
}
[["renderForeshadow", "foreshadow"], ["renderLoreList", "lore|"], ["renderRegexList", "regex|"],
 ["renderSaves", "saves"], ["showAiLog", "ailog"], ["renderDetail", "detail|"], ["renderNovel3", "novel3|"]
].forEach(([fn, key]) => {
  const body = fnBody(fn);
  t(fn + ": 有 Begin(" + key + ")", body.indexOf("__scrollKeepBegin") >= 0 && body.indexOf(key) >= 0);
  t(fn + ": 有 End 且无残留写死归零", body.indexOf("__scrollKeepEnd(__kp)") >= 0 && !/window\.scrollTo\(0,\s*0\)/.test(body));
});

console.log("test_scrollkeep_sweep: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
