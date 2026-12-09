const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
// 回归: 首次沉浸提示（nd_immhint，最多 2 次）
// 1) 用户第一次进入沉浸式（栏被藏）时浮现小胶囊提示
// 2) 计数达 2 后永不再触发（localStorage nd_immhint）
// 3) 退出沉浸（栏呼出）时提示立即消失
// 4) 提示是 fixed 悬浮（CSS 断言）且不在 bars 显隐名单里（display 从不被 setBars 改写）
function mkEl(){
const _listeners = {};
const el = {innerHTML: "", textContent: "", value: "", checked: false,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false;}},
style: {}, dataset: {},
querySelector(){ return null;}, querySelectorAll(){ return [];},
addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
removeEventListener(type, fn){ const a = _listeners[type]; if(a){ const i = a.indexOf(fn); if(i >= 0) a.splice(i, 1); } },
__fire(type){ const a = _listeners[type] || []; const ev = {target: el, touches: [{clientX: 180, clientY: 400}], changedTouches: [{clientX: 180, clientY: 400}], clientX: 180, clientY: 400, stopPropagation(){}, preventDefault(){} }; a.slice().forEach(fn=>{ try{ fn(ev); }catch(e){} }); },
appendChild(){}, remove(){},
insertAdjacentHTML(pos, html){ /* 测试里按需覆写 */ },
setAttribute(){}, getAttribute(){ return null;}, removeAttribute(){},
closest(){ return null;}, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0};}};
return el;
}
/* body 需要真实记录 appendChild/removeChild，才能断言提示的在场/消失 */
function mkBody(){
const children = [];
return {
children,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
appendChild(el){ el.parentNode = this; children.push(el); return el; },
removeChild(el){ const i = children.indexOf(el); if(i >= 0){ children.splice(i, 1); el.parentNode = null; } return el; },
};
}
const els = {};
const ls = (function(){ const m = {}; return {
getItem: k => (k in m? m[k]: null),
setItem: (k, v) => { m[k] = String(v);},
removeItem: k => { delete m[k];},
key: i => Object.keys(m)[i] || null,
get length(){ return Object.keys(m).length;}};})();
const document = {
body: mkBody(),
activeElement: null,
getElementById: id => els[id] || (els[id] = mkEl()),
querySelector: sel => {
if(sel === ".chatbar") return els["__chatbar"] || (els["__chatbar"] = mkEl());
const mm = String(sel).match(/^#([\w-]+)$/);
if(!mm) return null;
return els[mm[1]] || (els[mm[1]] = mkEl());
},
querySelectorAll: () => [],
createElement: () => mkEl(),
addEventListener(){},
};
const timeouts = [];
const ctx = {localStorage: ls, document, console,
alert(){}, confirm(){ return true;}, prompt(){ return null;},
setTimeout: (fn, ms)=>{ timeouts.push({fn, ms}); return timeouts.length; }, clearTimeout(){},
setInterval: ()=>1, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, devicePixelRatio: 2};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW+"/" + f, "utf8"), ctx, {filename: f});
}
let pass = 0, fail = 0;
const t = (n, c) => { c? pass++: (fail++, console.log("FAIL:", n)); };
const run = (code)=> vm.runInContext(code, ctx);

// ---------- 首次沉浸提示 ----------
(function(){
const head = mkEl();
const log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chathead"] = head; els["chatlog"] = log; els["__chatbar"] = mkEl();
document.body = mkBody();
document.activeElement = null;
run("attachHeadHide()");

/* 1) 首次进沉浸触发提示 */
run("window.__setHeadHidden(true)");
let hint = document.body.children.find(c=>c.id==="immhint");
t("hint1: 首次进沉浸触发提示", !!hint);
t("hint1: 文案为指定内容", !!hint && hint.textContent === "顶栏和输入框已隐藏，点底部细条或轻点正文空白处就能唤回");
t("hint1: 计数写入 nd_immhint=1", run("localStorage.getItem('nd_immhint')") === "1");
t("hint1: 挂 2600ms 自消定时", timeouts.some(x=>x.ms===2600));
t("hint1: 测试钩子确认在场", run("window.__immHintActive()") === true);

/* 3) 退出沉浸提示立即消失 */
run("window.__setHeadHidden(false)");
t("hint3: 退出沉浸提示立即消失", !document.body.children.some(c=>c.id==="immhint"));
t("hint3: 测试钩子确认已摘", run("window.__immHintActive()") === false);

/* 4) 不在 bars 显隐名单：经历 hide+show 后 style.display 从未被 setBars 改写 */
t("hint4: 不在 bars 名单（display 未被改写）", !!hint && hint.style.display === undefined);

/* 2) 计数达 2 后不再触发 */
run("window.__setHeadHidden(true)");
const hint2 = document.body.children.find(c=>c.id==="immhint");
t("hint2: 第二次进沉浸仍提示", !!hint2);
t("hint2: 计数写入 nd_immhint=2", run("localStorage.getItem('nd_immhint')") === "2");
run("window.__setHeadHidden(false)");
run("window.__setHeadHidden(true)");
t("hint2: 满2次后永不再扰", !document.body.children.some(c=>c.id==="immhint"));
t("hint2: 计数不再增长", run("localStorage.getItem('nd_immhint')") === "2");
})();

// ---------- CSS 侧：fixed 悬浮 + pointer-events:none，零布局影响 ----------
{
const css = fs.readFileSync(WWW + "/style.css", "utf8");
t("hintCSS: position:fixed 不参与布局", /\.immhint\{[^}]*position:fixed/.test(css));
t("hintCSS: pointer-events:none 不挡操作", /\.immhint\{[^}]*pointer-events:none/.test(css));
t("hintCSS: 旧 immguide 样式已清退", !/\.immguide\{/.test(css));
}

console.log(`test_immersive_hint: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
