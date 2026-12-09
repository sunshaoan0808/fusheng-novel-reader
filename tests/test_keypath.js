/* UI-③ 新用户配 Key 路径缩短（2026-12-08）
 * 断言：
 *   1) 无可用 Key 时 API 配置段置顶 + 带「先配这里才能聊天」标记
 *   2) 有 Key（旧表单 / chat 用途指派）时顺序不变、无标记
 *   3) 带参直达 setNav('settings','api') 触发滚动定位 + .keyfocus 高亮，并自动摘除
 *   4) 两个入口（引导卡 / 未配 Key 横幅）都带上了直达参数
 * 假 DOM 沿用 test_onboard.js 的写法；classList / scrollIntoView / setTimeout
 * 换成可观测实现，否则「高亮加没加、滚没滚」无从断言。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js");

const scrollCalls = [];
const timers = [];
function mkEl(id){
const cls = new Set();
const el = {
id: id || "", innerHTML: "", textContent: "", value: "", checked: false, tagName: "",
style: {}, dataset: {}, children: [],
classList: {
add: c => cls.add(c), remove: c => cls.delete(c), contains: c => cls.has(c),
toggle: (c, on) => { if(on === undefined){ cls.has(c) ? cls.delete(c) : cls.add(c); } else { on ? cls.add(c) : cls.delete(c); } },
},
_cls: cls,
querySelector(){ return null; }, querySelectorAll(){ return []; },
addEventListener(){}, removeEventListener(){}, appendChild(){}, remove(){},
setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
insertAdjacentHTML(){},
scrollIntoView(opts){ scrollCalls.push({id: el.id, opts: opts || null}); },
getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0}; },
};
return el;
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
body: mkEl("body"),
documentElement: mkEl("html"),
getElementById: id => els[id] || (els[id] = mkEl(id)),
querySelector: sel => {
const mm = String(sel).match(/^#([\w-]+)$/);
if(!mm) return null;
return els[mm[1]] || (els[mm[1]] = mkEl(mm[1]));
},
querySelectorAll: () => [],
createElement: tag => { const e = mkEl(""); e.tagName = tag; return e; },
addEventListener(){}, removeEventListener(){},
};
const DATA = { index: [], runs: {}, rp_cards: {} };
const ctx = {
localStorage, document, console,
alert(){}, confirm(){ return true; }, prompt(){ return null; },
setTimeout: fn => { timers.push(fn); return timers.length; }, clearTimeout(){},
fetch: () => Promise.reject(new Error("no net")),
scrollTo(){}, devicePixelRatio: 2,
};
ctx.window = ctx; ctx.globalThis = ctx; ctx.__DATA__ = DATA;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/prompt.js", "rp/persona.js",
"rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
"rp/group.js", "rp/traverse.js", "rp/escutil.js", "rp/llm_roles.js", ...__APP_FILES(WWW)]){
vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
vm.runInContext("window.__DATA__=" + JSON.stringify(DATA), ctx);
vm.runInContext("INDEX = window.__DATA__.index", ctx);

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const html = () => els["view"].innerHTML;
const at = sub => html().indexOf(sub);
/* 只跑本次动作新登记的定时器（boot 等加载期定时器不碰） */
function flushTimers(from){
const list = timers.splice(from);
for(const fn of list){ try{ fn(); }catch(e){ console.log("timer threw:", e && e.message); } }
}
function resetCfg(){
delete store["nd_api_cfg_v1"];
store["nd_llm_providers_v1"] = "[]";
store["nd_llm_roles_v1"] = JSON.stringify({chat:null, distill:null, image:null, tts:null});
}

/* ---- 1. 无 Key：API 段置顶 + 标记 ---- */
resetCfg();
vm.runInContext("showSettings()", ctx);
let H = html();
t("无 Key 有「先配这里才能聊天」标记", H.indexOf("先配这里才能聊天") >= 0);
t("无 Key 有 api_cfg_card 段", H.indexOf('id="api_cfg_card"') >= 0);
t("无 Key 有 api_cfg_sec 标题", H.indexOf('id="api_cfg_sec"') >= 0);
t("无 Key 时 API 段在本机之前", at('id="api_cfg_card"') < at(">本机</h2>"));
t("无 Key 时 API 段在「外观」之前", at('id="api_cfg_card"') < at(">外观</h2>"));
t("API 段只有一个（无重复表单）", (H.match(/id="c_key"/g) || []).length === 1);
t("API 段只有一个卡片容器", (H.match(/id="api_cfg_card"/g) || []).length === 1);

/* ---- 2. 有 Key（旧表单）：顺序不变、无标记 ---- */
store["nd_api_cfg_v1"] = JSON.stringify({base:"", key:"sk-legacy", model:"m1"});
vm.runInContext("showSettings()", ctx);
H = html();
t("有 Key 时无标记", H.indexOf("先配这里才能聊天") < 0);
t("有 Key 时本机在前", at(">本机</h2>") < at('id="api_cfg_card"'));
t("有 Key 时 API 段仍在 RP 引擎之前", at('id="api_cfg_card"') < at(">RP 引擎</h2>"));
t("有 Key 时表单不重复", (H.match(/id="c_key"/g) || []).length === 1);

/* ---- 3. 无旧 Key 但 chat 用途已指派：视为有 Key ---- */
delete store["nd_api_cfg_v1"];
store["nd_llm_providers_v1"] = JSON.stringify([
{id:"p1", name:"厂家A", base:"https://api.example.com/v1", key:"sk-role", models:["m1"]}]);
store["nd_llm_roles_v1"] = JSON.stringify({chat:{pid:"p1", model:"m1"}, distill:null, image:null, tts:null});
vm.runInContext("showSettings()", ctx);
H = html();
t("chat 指派有 Key 时无标记", H.indexOf("先配这里才能聊天") < 0);
t("chat 指派有 Key 时顺序不变", at(">本机</h2>") < at('id="api_cfg_card"'));

/* ---- 4. 带参直达：滚动 + 高亮 + 自动摘除 ---- */
resetCfg();
const card = els["api_cfg_card"] || (els["api_cfg_card"] = mkEl("api_cfg_card"));
card._cls.clear(); scrollCalls.length = 0;
let mark = timers.length;
vm.runInContext("setNav('settings','api')", ctx);
t("直达后标记仍在（无 Key 置顶）", html().indexOf("先配这里才能聊天") >= 0);
flushTimers(mark);
t("直达触发 scrollIntoView", scrollCalls.some(c => c.id === "api_cfg_card"));
t("直达滚动对齐段首", scrollCalls.some(c => c.id === "api_cfg_card" && c.opts && c.opts.block === "start"));
t("直达给 API 段加 .keyfocus", card._cls.has("keyfocus"));
flushTimers(timers.length - 1); /* 只跑高亮回调刚登记的「摘除」定时器 */
t("高亮几秒后自动摘除", !card._cls.has("keyfocus"));

/* ---- 5. 不带参进入不加高亮（不打扰老路径） ---- */
card._cls.clear(); scrollCalls.length = 0;
mark = timers.length;
vm.runInContext("showSettings()", ctx);
flushTimers(mark);
t("不带参不滚动", scrollCalls.length === 0);
t("不带参不加 .keyfocus", !card._cls.has("keyfocus"));

/* ---- 6. 两个入口都带直达参数（静态接线） ---- */
const src = __appSource(WWW);
t("引导卡直达带参且不提前完成", /onboardConfig\(\);setNav\('settings','api'\)/.test(src));
t("未配 Key 横幅直达带参", (src.match(/setNav\('settings','api'\)/g) || []).length >= 2);
t("setNav 透传参数给 showMe", /showMe\(opt\)/.test(src));
t("showMe 透传给 showSettings", /showSettings\(opt\)/.test(src));

console.log(`keypath: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
