const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES, appSource: __appSource } = require("./lib_appsrc.js"); /* v41: app.js 拆分后按加载顺序取全部分段 */
// 回归: 滚动体验三件套
// 1) 上滑看历史时, 流式/打字机/重渲染不得强制拽回底部(持续抖动根因)
// 2) 下滑时底栏(输入条)跟随顶栏一起隐藏, 上滑/回顶恢复
// 3) 显隐切换加迟滞, 阈值附近不反复横跳
function mkEl(){
/* P1-12: 记录 addEventListener 绑定，测试用 __fire(type) 触发（app 已改 addEventListener，不再用 onscroll 属性） */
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
closest(){ return null;}, scrollTo(o){ if(o && typeof o.top === "number") el.scrollTop = o.top; }, focus(){}, click(){},
getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0};}};
return el;
}
const els = {};
const ls = (function(){ const m = {}; return {
getItem: k => (k in m? m[k]: null),
setItem: (k, v) => { m[k] = String(v);},
removeItem: k => { delete m[k];},
key: i => Object.keys(m)[i] || null,
get length(){ return Object.keys(m).length;}};})();
let capturedInterval = null, capturedFrame = null;
const document = {
body: mkEl(),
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
  addEventListener(){},   /* P0-1: attachHeadHide 挂了 document 级键盘恢复钩子；本测试不覆盖，走浏览器 E2E */
};
const ctx = {localStorage: ls, document, console,
alert(){}, confirm(){ return true;}, prompt(){ return null;},
setTimeout: () => 0, clearTimeout(){},
setInterval: (fn)=>{ capturedInterval = fn; return 1; }, clearInterval(){},
requestAnimationFrame: fn=>{capturedFrame=fn;return 1;}, cancelAnimationFrame(){},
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

// ---------- chatNearBottom ----------
els["chatlog"] = mkEl();
Object.assign(els["chatlog"], {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
t("nearBottom: 底部附近为true", run("chatNearBottom()") === true);
els["chatlog"].scrollTop = 100;
t("nearBottom: 上滑看历史为false", run("chatNearBottom()") === false);
delete els["chatlog"];
const _origGet = document.getElementById;
document.getElementById = ()=>null;
t("nearBottom: 无chatlog默认true", run("chatNearBottom()") === true);
document.getElementById = _origGet;

// ---------- attachHeadHide: v52 点按式沉浸 ----------
// 【契约变更 2026-12-03】进页默认显示顶底栏（不再进场即沉浸——真机实报
// 「点进剧本后没法返回」）；点按呼出；滑动|Δ|>8 藏；
// 隐藏时滚动不再反复触发；输入聚焦时不藏。
// 【契约变更 2026-12-03 二报】进场宽限：第一次真实滚动手势（touchmove
// 位移>10px / wheel）解除前，scroll 一律不藏栏（治吸底迟发/落图锚定误藏）；
// 停滑防线：内容在动时的原地 touchend 不算呼出点按（治停滑栏自己冒出来）。
(function(){
const head = mkEl();
const bar = mkEl();
const log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600}); /* 初始钉在底部 */
els["chathead"] = head; els["chatlog"] = log; els["__chatbar"] = bar;
const sim = mkEl(); els["simbar"] = sim; /* 世界模拟条 */
const bodyToggles = [];
document.body = {classList: {add(){}, remove(){}, toggle(c, on){ bodyToggles.push([c, !!on]); }, contains(){ return false; }}};
document.activeElement = null;
run("attachHeadHide()");
const scrollTo = (st)=>{ log.scrollTop = st; log.__fire("scroll"); };
const lastImmersive = ()=> bodyToggles.filter(x=>x[0]==="immersive").pop();

t("init: 进页默认显示顶栏", head.style.display === "");
t("init: 进页默认显示底栏", bar.style.transform === "");
t("init: 进页默认显示世界条", sim.style.display === "");
t("init: body不挂immersive", lastImmersive()[1] === false);

run("window.__setHeadHidden(true)"); /* 先滑入沉浸 */
t("hide0: 沉浸隐藏顶栏", head.style.display === "none");
run("window.__setHeadHidden(false)"); /* 点按呼出 */
t("show: 点按呼出顶栏", head.style.display === "");
t("show: 点按呼出底栏", bar.style.transform === "");
t("show: 摘immersive", lastImmersive()[1] === false);

log.__fire("wheel"); /* 二报契约：先有真实滚动手势解除进场宽限 */
scrollTo(2000); /* 上滑 |Δ|=400>8 -> 隐藏 */
t("hide: 滑动隐藏顶栏", head.style.display === "none");
t("hide: fixed底栏移出且不丢高度", bar.style.transform === "translateY(110%)" && bar.style.display !== "none");
t("hide: 世界条跟随隐藏", sim.style.display === "none");
t("hide: body挂immersive", lastImmersive()[1] === true);

scrollTo(1900); /* 已隐藏时再滑：保持隐藏，不反复触发 */
t("hidden: 隐藏中滚动保持隐藏", head.style.display === "none");

run("window.__setHeadHidden(false)"); /* 再次呼出 */
scrollTo(1905); /* 相对上次位置 |Δ|=5<=8 -> 不隐藏 */
t("thresh: 8px内抖动不隐藏", head.style.display === "");

/* 输入聚焦时不藏（键盘弹起时） */
run("window.__setHeadHidden(false)"); /* 确保先呼出 */
document.activeElement = {tagName: "INPUT"};
scrollTo(1500); /* |Δ|=405>8，但输入中 -> 不藏 */
t("typing: 输入时不藏顶栏", head.style.display === "");
t("typing: 输入时不藏底栏", bar.style.transform === "");
document.activeElement = null;
})();

// ---------- v52 点按沉浸: 布局沉降抖动(±84px)的回归 ----------
// 【契约变更 2026-12-03】进页默认显示；8px 内的抖动不隐藏、超 8px 的滑动隐藏。
(function(){
const head3 = mkEl();
const bar3 = mkEl();
const log3 = mkEl();
Object.assign(log3, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chathead"] = head3; els["chatlog"] = log3; els["__chatbar"] = bar3;
document.body = {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}};
document.activeElement = null;
run("attachHeadHide()");
const scrollTo3 = (st)=>{ log3.scrollTop = st; log3.__fire("scroll"); };

t("settle: 进页默认显示栏位", head3.style.display === "");
run("window.__setHeadHidden(false)"); /* 已显示，呼出无副作用 */
scrollTo3(2395); /* |Δ|=5<=8: 抖动不隐藏 */
t("settle: 8px内抖动不隐藏", head3.style.display === "");
scrollTo3(2300); /* |Δ|=95>8: 但进场宽限未解除 -> 仍不隐藏（二报新增断言） */
t("settle: 宽限内大滚动不隐藏", head3.style.display === "");
log3.__fire("wheel"); /* 真实滚动手势解除宽限 */
scrollTo3(2200); /* |Δ|=100>8: 真滑动 -> 隐藏 */
t("settle: 超8px滑动隐藏", head3.style.display === "none");
})();

// ---------- 进场宽限 + 停滑防线（2026-12-03 真机二报） ----------
(function(){
const head = mkEl(); const bar = mkEl(); const log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chathead"] = head; els["chatlog"] = log; els["__chatbar"] = bar;
document.body = {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}};
document.activeElement = null;
run("innerHeight = 800"); /* isTap 用视口高判点按区域 */
run("attachHeadHide()");
const scrollTo = (st)=>{ log.scrollTop = st; log.__fire("scroll"); };

scrollTo(1500); /* 进场程序化大滚动（吸底迟发/锚定调整） */
t("grace: 宽限内大幅滚动不藏栏", head.style.display === "");
t("grace: 初始未解除宽限", run("window.__barsArmed()") === false);
log.__fire("touchstart"); /* 假 DOM 的 touches 恒为同一点位 */
log.__fire("touchmove");  /* 位移 0: 不解除宽限 */
t("grace: 原地触摸不解除宽限", run("window.__barsArmed()") === false);
scrollTo(1200);
t("grace: 原地触摸后滚动仍不藏", head.style.display === "");
log.__fire("wheel");
t("grace: wheel 解除宽限", run("window.__barsArmed()") === true);
scrollTo(800);
t("grace: 解除后滑动藏栏", head.style.display === "none");

/* 停滑防线信号(1)：scroll 刚发生过（内容在惯性运动）时的原地 touchend */
log.__fire("touchstart");
log.__fire("touchend");
t("stop: 停滑触摸不呼出", head.style.display === "none");
/* 停滑防线信号(2)：信号(1)过期后，触摸期间 scrollTop 仍在动 */
const until1 = Date.now() + 300; while(Date.now() < until1){}
log.__fire("touchstart");
scrollTo(760); /* 触摸期间残余惯性滚了 40px */
log.__fire("touchend");
t("stop: 触摸期间仍在滚动不呼出", head.style.display === "none");
/* 内容静止后真点按：照常呼出（静止口径随呼出闸走：四报起改为位置采样——
 * 落指前采样证明静止须 ≥800ms；本假 DOM 里 setInterval 是桩、采样器不 tick,
 * 静止时钟由 scroll 监听顺手记账（与采样同值）。上一段信号(2)的触内滚动
 * 发生在 until1 之后, 故 until2 须 ≥800ms: 原 700ms 是三报 600ms 事件窗下
 * 取的, 已不够「静止」, 改等 900ms；断言本身不变） */
const until2 = Date.now() + 900; while(Date.now() < until2){}
log.__fire("touchstart");
log.__fire("touchend");
t("stop: 静止后点按仍呼出", head.style.display === "");
})();

// ---------- streamToken: 上滑时不拽回底部 ----------
(function(){
const log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 100, clientHeight: 600,
insertAdjacentHTML(pos, html){ els["live"] = mkEl(); }});
els["chatlog"] = log;
/* P0-4: streamToken 只写"当前在飞轮次+当前会话"的 token；测试先登记一次合法轮次 */
run("__liveGen = __curGen; __liveKey = chatHistKey();");
/* P0-1: 生成开始时在底部锁定跟随意图, 之后上滑本轮不再接管 */
log.scrollTop = 2400; run("streamFollowBegin(document.getElementById('chatlog'))"); log.scrollTop = 100; run("streamFollowObserveScroll(document.getElementById('chatlog'))");
run("streamToken('你')"); capturedFrame(0);
t("streamToken: 上滑看历史不拽回", log.scrollTop === 100);
t("streamToken: token 即时格式化呈现", /seg-nar/.test(els["live"].innerHTML) && els["live"].innerHTML.includes("你"));
log.scrollTop = 2900; // 回到底部附近
run("streamFollowResume(document.getElementById('chatlog'))"); // 显式回到底部恢复跟随(P0-1)
run("streamToken('「好」**粗**')"); capturedFrame(16);
t("streamToken: 对白/旁白分排与 markdown 随流式成型", /seg-dlg/.test(els["live"].innerHTML) && /<b>粗<\/b>/.test(els["live"].innerHTML) && !/\*\*/.test(els["live"].textContent));
t("streamToken: 在底部继续跟随", log.scrollTop === 3000);
})();

// ---------- twStart: 45ms间隔上滑时不拽回底部 ----------
(function(){
const log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 100, clientHeight: 600});
els["chatlog"] = log;
const smsg = mkEl(); smsg.querySelector = ()=>null;
els["smsg-7"] = smsg;
capturedFrame = null;
run("twStart(7, 'hello', '')");
t("twStart: rAF装上", typeof capturedFrame === "function");
capturedFrame(0); capturedFrame(45); // 时间累积推进
t("twStart: 上滑看历史不拽回", log.scrollTop === 100);
log.scrollTop = 2950;
capturedFrame(90);
t("twStart: 在底部继续跟随", log.scrollTop === 3000);
run("twStop()");
})();

// ---------- renderChat: forceBottom ----------
(function(){
const log = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 100, clientHeight: 600});
els["chatlog"] = log;
run("renderChat()");
t("renderChat: 上滑看历史不强制回底", log.scrollTop === 100);
run("renderChat(true)");
t("renderChat(true): 发消息强制回底", log.scrollTop === log.scrollHeight);
})();

// ---------- 模拟条创建顺序: attach 时还不存在, renderSimBar 后创建 ----------
// 真实顺序(showChat): attachHeadHide() 先跑, 那时 #simbar 不存在;
// renderChat 里的 renderSimBar 才创建它。旧 harness 的 getElementById 会
// 自动生成元素, 把这个顺序问题掩盖了 —— 本块临时恢复真实语义(null)再测。
// 旧代码下: 创建即摆 flex 占位(断言1红); 只修创建不修 setBars 时断言2红。
(function(){
const head = mkEl(); head.parentNode = {insertBefore(){}};
const log = mkEl(); Object.assign(log, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chathead"] = head; els["chatlog"] = log; els["__chatbar"] = mkEl();
delete els["simbar"];
let simEl = null;
const origGet = document.getElementById;
const origCreate = document.createElement;
document.getElementById = (id)=> id === "simbar" ? simEl : origGet(id);
document.createElement = ()=>{ simEl = mkEl(); return simEl; };
document.body = {classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }}};
run("attachHeadHide()"); /* 此刻 simbar 不存在: 显隐名单里没有它 */
run("window.__setHeadHidden(true)"); /* 【契约变更 2026-12-03】进场默认显示，先滑入沉浸再验迟出生盖章 */
run("window.RP_WORLDSIM = {enabled: () => true, briefHTML: () => ''};");
try{ run("if(typeof CHAT !== 'undefined' && CHAT) CHAT.mode = 'single';"); }catch(e){}
run("renderSimBar()");   /* 真实创建点 */
document.getElementById = origGet;
document.createElement = origCreate;
t("late-sim: 沉浸中创建, 不摆 flex 占位", !!simEl && simEl.style.display === "none");
els["simbar"] = simEl; /* 创建后回归常规查询路径, setBars 现查应找到同一个 */
run("window.__setHeadHidden(false)");
t("late-sim: 呼出栏位时被现查收编, 跟随显示", !!simEl && simEl.style.display === "");
run("window.__setHeadHidden(true)");
t("late-sim: 再藏时跟随隐藏, 不留占位", !!simEl && simEl.style.display === "none");
})();

/* 2026-11-23 真机实报: 沉浸态日志顶边顶到屏幕顶, 上滑首行被状态栏黑条切掉
 * (viewport-fit=cover; 顶栏可见时靠自身 safe-area 内边距护住, 藏起来就没人护)。
 * 沉浸时 #chatlog 顶边必须让开安全区。 */
{
const css = fs.readFileSync(WWW + "/style.css", "utf8");
t("immersive: #chatlog 顶边让开状态栏安全区",
  /body\.chatmode\.immersive #chatlog\{[^}]*margin-top:env\(safe-area-inset-top\)/.test(css));
t("chathead 自身仍有 safe-area 内边距(栏可见时护顶)",
  /\.chathead\{[^}]*padding:calc\(10px \+ env\(safe-area-inset-top\)\)/.test(css));
}

// ---------- P1-8: RO 单写口 / 安全区 / fixed 沉浸同步 ----------
(function(){
const head = mkEl(), bar = mkEl(), log = mkEl(), wrap = mkEl();
const vars = {}; let writes = 0, enters = 0;
wrap.style.setProperty = (k,v)=>{ vars[k]=v; writes++; };
log.parentElement = wrap;
log.style.setProperty = (k,v)=>{ log.style[k]=v; };
log.style.removeProperty = k=>{ delete log.style[k]; };
log.classList.add = k=>{ if(k === 'entering') enters++; };
Object.assign(log, {scrollHeight:3000, scrollTop:1800, clientHeight:600});
bar.isConnected = true;
els.chathead = head; els.chatlog = log; els.__chatbar = bar;
const observers = [];
ctx.ResizeObserver = class {
  constructor(cb){ this.cb=cb; this.disconnected=false; observers.push(this); }
  observe(el){ this.target=el; }
  disconnect(){ this.disconnected=true; }
};
ctx.getComputedStyle = ()=>({paddingBottom:'34px', marginTop:'0', marginBottom:'0'});
run('attachHeadHide()');
const ro = observers[0];
const deliver = h=>ro.cb([{target:bar, borderBoxSize:[{blockSize:h}]}]);
deliver(140);
t('RO: 扣安全区24px并在chatwrap单写变量', vars['--chatbar-fixed-h'] === '116px' && writes === 1);
deliver(140);
t('RO: 相同高度不重复写', writes === 1);
run('window.__setHeadHidden(true)');
t('fixed: 隐藏transform且禁点，不display:none', bar.style.transform === 'translateY(110%)' && bar.style.pointerEvents === 'none' && bar.style.display !== 'none');
t('fixed: 隐藏时日志同步保留底栏高度', parseFloat(log.style['--imm-pad-bottom']) >= 116);
deliver(164);
t('RO: 沉浸中高度更新同时同步padding', vars['--chatbar-fixed-h'] === '140px' && parseFloat(log.style['--imm-pad-bottom']) >= 140);
run('window.__setHeadHidden(false)');
t('fixed: 显示恢复交互并清补偿', bar.style.transform === '' && bar.style.pointerEvents === '' && !log.style['--imm-pad-bottom']);
run('attachHeadHide()');
t('RO: 重attach断开旧实例', ro.disconnected && observers.length === 2);
t('P1-6: 同一历史容器不重复淡入', enters === 1);
bar.isConnected = false;
observers[1].cb([{target:bar, borderBoxSize:[{blockSize:180}]}]);
t('RO: 脱离DOM后断开且不写旧容器', observers[1].disconnected && writes === 2);
delete ctx.ResizeObserver; delete ctx.getComputedStyle;
})();
{
const css = fs.readFileSync(WWW + '/style.css', 'utf8');
const ui = fs.readFileSync(WWW + '/ui42.css', 'utf8');
t('P1-8: fixed四边契约与640px宽度', /\.chatbar\{\s*position:fixed; left:0; right:0; bottom:0; width:100%; max-width:640px/.test(css) && /body.chatmode #view\{[^}]*max-width:640px/.test(css));
t('P1-8: 日志变量加一次底部安全区', /body.chatmode #chatlog\{[^}]*padding-bottom:calc\(var\(--chatbar-fixed-h,116px\) \+ env\(safe-area-inset-bottom\)\)/.test(css));
t('P1-8: 抽屉滚动链contain', /\.drawer\{[^}]*overscroll-behavior:contain/.test(css));
t('P1-8: 输入44px/发送48px', /cb-inputrow input\{ min-height:44px/.test(ui) && /\.chatbar \.sendbtn\{width:48px; height:48px/.test(css));
}

console.log(`test_scrollhide: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
