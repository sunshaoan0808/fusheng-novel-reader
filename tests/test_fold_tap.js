const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js");
// 回归（2026-11-28 真机实报）：沉浸态下点消息里的「展开全文」要点三次才展开。
// 根因：attachHeadHide 的点按呼出拦截不分目标——点在按钮上，第一下被 touchend
// 呼出栏吃掉（布局位移让随后的 click 落空），后续又撞呼出/回落，第三下才生效。
// 修法：immTapInteractive 豁免——点在 BUTTON/A/INPUT/带 onclick 元素（走到 .msg 为止）
// 时，touchend 与 capture click 两处呼出拦截全程不介入。
function mkEl(){
const _listeners = {};
const el = {innerHTML: "", textContent: "", value: "", checked: false,
classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
style: {}, dataset: {},
querySelector(){ return null; }, querySelectorAll(){ return []; },
addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
removeEventListener(){},
__fireEv(type, ev){ const a = _listeners[type] || []; a.slice().forEach(fn=>{ try{ fn(ev); }catch(e){} }); },
appendChild(){}, remove(){}, insertAdjacentHTML(){},
setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
getBoundingClientRect(){ return {left:0, top:0, right:0, bottom:0, width:0, height:0}; }};
return el;
}
const els = {};
const ls = (function(){ const m = {}; return {
getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
get length(){ return Object.keys(m).length; } }; })();
const bodyToggles = [];
const document = {
body: {classList: {add(){}, remove(){}, toggle(c, on){ bodyToggles.push([c, !!on]); }, contains(){ return false; }}},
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
const ctx = {localStorage: ls, document, console,
alert(){}, confirm(){ return true; }, prompt(){ return null; },
setTimeout: () => 0, clearTimeout(){}, setInterval: () => 1, clearInterval(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, devicePixelRatio: 2, innerHeight: 800};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };
const run = (code) => vm.runInContext(code, ctx);

/* 假节点链：msg(.msg, 带 onclick) > msgcol > bubble > [BUTTON / SPAN / IMG(onclick)] */
function node(tag, opts){
  opts = opts || {};
  return { tagName: tag, parentNode: opts.parent || null,
    classList: { contains: (c) => (opts.cls || "") === c, add(){}, remove(){}, toggle(){} },
    getAttribute: (n) => (n === "onclick" && opts.onclick) ? "handler" : null,
    style: {}, dataset: {} };
}
const msg = node("DIV", {cls: "msg", onclick: true});
const msgcol = node("DIV", {parent: msg});
const bubble = node("DIV", {parent: msgcol});
const btnT = node("BUTTON", {parent: bubble});
const spanT = node("SPAN", {parent: bubble});
const imgT = node("IMG", {parent: bubble, onclick: true});

/* ---- 场景一：touch 路径 ---- */
const head = mkEl(), bar = mkEl(), log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chathead"] = head; els["chatlog"] = log; els["__chatbar"] = bar; els["simbar"] = mkEl();
run("attachHeadHide()");
/* 【契约变更 2026-12-03】进页默认显示栏位；本回归验的是沉浸态下的点按豁免，先滑入沉浸再演 */
t("init: 进页默认显示栏", head.style.display === "" && run("window.__barsVisible") === true);
run("window.__setHeadHidden(true)");
t("init: 滑入沉浸后隐藏", head.style.display === "none" && run("window.__barsVisible") === false);
t("判定: 按钮是交互元素", run("window.__immTapInteractive") !== undefined && ctx.__immTapInteractive(btnT) === true);
t("判定: 正文文本不是交互元素", ctx.__immTapInteractive(spanT) === false);
t("判定: 带 onclick 的图片是交互元素", ctx.__immTapInteractive(imgT) === true);
t("判定: .msg 根不是交互元素（immTapInteractive 在 .msg 停）", ctx.__immTapInteractive(msg) === false);
t("判定: 正文 span 在 .msg 内（四报 A 案分流）", run("window.__immTapInMsg") !== undefined && ctx.__immTapInMsg(spanT) === true);
t("判定: 日志本体不在 .msg 内（空白区）", ctx.__immTapInMsg(log) === false);

log.__fireEv("touchstart", {target: spanT, touches: [{clientX: 180, clientY: 400}]});
log.__fireEv("touchend", {target: btnT, changedTouches: [{clientX: 180, clientY: 400}]});
t("touch: 点按钮不呼出栏", head.style.display === "none" && run("window.__barsVisible") === false);
t("touch: 点按钮不立吞噬 flag", !run("window.__barsRevealTs"));
log.__fireEv("touchend", {target: spanT, changedTouches: [{clientX: 180, clientY: 400}]});
/* 【契约变更 2026-12-04 四报 A 案】点正文不再呼出栏（旧断言「点正文仍呼出栏」
 * 就此翻转）: 正文点按只走 toggleTools 弹工具条, 呼出逻辑全程不介入、
 * 也不立 __barsRevealTs 吞噬 flag（工具条的 click 不许被误吞）。 */
t("touch: 点正文不呼出栏（四报 A 案）", head.style.display === "none" && run("window.__barsVisible") === false);
t("touch: 点正文不立吞噬 flag", !run("window.__barsRevealTs"));

/* ---- 场景二：click 路径（新 attach，tsT=0） ---- */
const head2 = mkEl(), bar2 = mkEl(), log2 = mkEl();
Object.assign(log2, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chathead"] = head2; els["chatlog"] = log2; els["__chatbar"] = bar2; els["simbar"] = mkEl();
run("attachHeadHide()");
/* 【契约变更 2026-12-03】同场景一：进页默认显示，先滑入沉浸再验 click 豁免 */
t("init2: 进页默认显示栏", head2.style.display === "");
run("window.__setHeadHidden(true)");
t("init2: 滑入沉浸后隐藏", head2.style.display === "none");
const evBtn = {target: btnT, clientX: 180, clientY: 400, __stopped: false, stopPropagation(){ this.__stopped = true; }, preventDefault(){}};
log2.__fireEv("click", evBtn);
t("click: 点按钮不被吞", evBtn.__stopped === false);
t("click: 点按钮不呼出栏", head2.style.display === "none");
const evTxt = {target: spanT, clientX: 180, clientY: 400, __stopped: false, stopPropagation(){ this.__stopped = true; }, preventDefault(){}};
log2.__fireEv("click", evTxt);
/* 【契约变更 2026-12-04 四报 A 案】同 touch 路径翻转: 正文 click 不吞不呼出,
 * 放行给 .msg 的 toggleTools（旧断言「点正文被吞并呼出栏」就此作废）。 */
t("click: 点正文不吞不呼出（四报 A 案）", evTxt.__stopped === false && head2.style.display === "none");

console.log("test_fold_tap: " + pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
