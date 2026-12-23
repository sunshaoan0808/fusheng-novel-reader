/* P1-6 消息入场边界回归（2026-12-17）
 * 覆盖：唯一 CSS 权威 / 180ms 4px ease-enter / 历史 120ms opacity /
 * 仅实时新增挂 .msg-new 且同批最多 3 条 / 历史+恢复+搜索定位一律 .msg-noanim /
 * 流式中间态与失败提示归实时。
 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");
const style = fs.readFileSync(WWW + "/style.css", "utf8");
const ui = fs.readFileSync(WWW + "/ui42.css", "utf8");
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : extra)); };

/* ---------------- 静态契约 ---------------- */
t("style.css 是 .msg.msg-new 唯一权威（180ms/4px/ease-enter）",
  /\.msg\.msg-new, \.ghostnote\.msg-new\{animation:msgin calc\(var\(--motion-message\) \* var\(--anim-mult,1\)\) var\(--ease-enter\)/.test(style) &&
  /@keyframes msgin\{from\{opacity:0; transform:translateY\(4px\);\}/.test(style) &&
  style.includes("--motion-message:180ms"));
t("ui42.css 不再重复定义 .msg.msg-new / msgin",
  !/\.msg\.msg-new/.test(ui.replace(/\/\*[\s\S]*?\*\//g, "")) && !/animation:msgin/.test(ui));
t("进入聊天历史只做一次 120ms opacity（#chatlog.entering）",
  /#chatlog\.entering\{animation:chatlogEnter calc\(120ms \* var\(--anim-mult,1\)\) var\(--ease-enter\);\}/.test(style) &&
  /@keyframes chatlogEnter\{from\{opacity:0;\} to\{opacity:1;\}\}/.test(style));
t("无 stagger：.msg-new 规则无 animation-delay", !/\.msg\.msg-new[^{]*\{[^}]*animation-delay\s*:/.test(style.replace(/\/\*[\s\S]*?\*\//g, "")));
t("历史/非实时消息输出 .msg-noanim（渲染模板）",
  prefs.includes('" msg-new" : " msg-noanim"') && prefs.includes("msg-noanim"));
t("实时入场条件排除 noAnim 并同批封顶 3 条",
  prefs.includes("const _noAnimRender = !!opts.noAnim || !opts.realtime") &&
  prefs.includes("if(!_noAnimRender && _chatWasOpen && !_domFresh)") &&
  prefs.includes("__animCount < 3"));
t("搜索定位/恢复/回滚显式 noAnim",
  /chatSearchInput[\s\S]{0,400}renderChat\(false, \{noAnim:true\}\)/.test(prefs) &&
  /chatSearchGo[\s\S]{0,400}renderChat\(false, \{noAnim:true\}\)/.test(prefs) &&
  fs.readFileSync(WWW + "/js/app_saves.js", "utf8").includes("renderChat(false, {noAnim:true})") &&
  plot.includes('rpToast("重生失败，已恢复重生前的聊天记录")') &&
  /const rollback = \(\)=>\{\s*saveHist\(k, snapshot\);\s*(?:try\{[^\n]*syncVarReplayForChat\(k\)[^\n]*\}catch\(e\)\{[^\n]*\}\s*)?renderChat\(false, \{noAnim:true\}\);/.test(plot));
t("流式中间态 #live 归实时 .msg-new",
  plot.includes('<div class="msg msg-new"><div class="msgcol">${chatWhoHTML(streamWho())}<div class="bubble segd" id="live"></div></div></div>'));
t("失败提示 ghostnote 明确归实时/历史两态",
  prefs.includes('newMids.has(__midKey) ? " msg-new" : " msg-noanim"') &&
  /\.ghostnote\.msg-new\{animation:msgin/.test(style));

/* ---------------- 行为：真实 renderChat 分流 ---------------- */
function mkEl(){
  const _listeners = {};
  const el = {innerHTML: "", textContent: "", value: "", checked: false,
    classList: {add(){}, remove(){}, toggle(){}, contains(){ return false; }},
    style: {}, dataset: {},
    querySelector(){ return null; }, querySelectorAll(){ return []; },
    addEventListener(type, fn){ (_listeners[type] = _listeners[type] || []).push(fn); },
    removeEventListener(){},
    appendChild(){}, remove(){},
    insertAdjacentHTML(pos, html){ el.innerHTML += html; },
    setAttribute(){}, getAttribute(){ return null; }, removeAttribute(){},
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0}; }};
  return el;
}
const els = {};
const ls = (function(){ const m = {}; return {
  getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
  removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null,
  get length(){ return Object.keys(m).length; }}; })();
const document = {
  body: mkEl(), activeElement: null, hidden: false,
  documentElement: {style: {setProperty(){}, removeProperty(){}}},
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => {
    if(sel === ".chatbar") return els["__chatbar"] || (els["__chatbar"] = mkEl());
    const mm = String(sel).match(/^#([\w-]+)$/);
    if(!mm) return null;
    return els[mm[1]] || (els[mm[1]] = mkEl());
  },
  querySelectorAll: () => [], createElement: () => mkEl(), addEventListener(){},
};
const ctx = {localStorage: ls, document, console,
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 1, clearInterval(){},
  requestAnimationFrame: () => 1, cancelAnimationFrame(){},
  fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
  "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
  "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", ...__APP_FILES(WWW)]){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
}
const run = code => vm.runInContext(code, ctx);
const log = els["chatlog"] = mkEl();
Object.assign(log, {scrollHeight: 3000, scrollTop: 2400, clientHeight: 600});
els["chatlog"] = log;
run('CHAT = {mode:"single", runId:"r1", name:"林黛玉"};');
const KEY = run("chatHistKey()");
const seed = [
  {mid:"h1", role:"user", content:"历史一", ts:1700000000000},
  {mid:"h2", role:"assistant", content:"历史二", ts:1700000001000},
];
run(`(${JSON.stringify(seed)}).forEach(m=>localStorage.setItem(${JSON.stringify("nd_x")}, "1"))`);
ctx.__seed = seed;
run(`saveHist(${JSON.stringify(KEY)}, __seed);`);
ctx.__seed = null;
run("renderChat(true)");
const firstHtml = log.innerHTML;
t("首屏历史渲染：全部 msg-noanim、无 msg-new",
  firstHtml.includes("msg-noanim") && !/\bmsg-new\b/.test(firstHtml), firstHtml.slice(0, 220));
log.firstChild = {}; /* 模拟真实 DOM 非空（假 DOM 没有 firstChild） */

/* 实时新增一条：只有新消息 msg-new */
ctx.__add = [{mid:"n1", role:"user", content:"我刚发的", ts:1700000002000}];
const h1 = seed.concat(ctx.__add);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(h1)}); renderChat(true, {realtime:true});`);
const liveHtml = log.innerHTML;
const liveNewCount = (liveHtml.match(/class="msg msg-new/g) || []).length;
t("实时新增 1 条：恰好 1 个 msg-new", liveNewCount === 1, liveNewCount);
t("实时新增：历史消息仍 msg-noanim",
  /id="smsg-0"[^>]*class="msg msg-noanim/.test(liveHtml) || /class="msg msg-noanim[^"]*" id="smsg-0"/.test(liveHtml));

/* 同批新增 5 条：最多 3 条 msg-new，剩余 msg-noanim */
const batch = h1.concat([
  {mid:"b1", role:"user", content:"批1", ts:1700000003000},
  {mid:"b2", role:"assistant", content:"批2", ts:1700000003100},
  {mid:"b3", role:"user", content:"批3", ts:1700000003200},
  {mid:"b4", role:"assistant", content:"批4", ts:1700000003300},
  {mid:"b5", role:"assistant", content:"批5", ts:1700000003400},
]);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(batch)}); renderChat(true, {realtime:true});`);
const batchHtml = log.innerHTML;
const batchNew = (batchHtml.match(/class="msg msg-new/g) || []).length;
const batchNo = (batchHtml.match(/class="msg msg-noanim/g) || []).length;
t("同批 5 条：msg-new 封顶 3 条", batchNew === 3, batchNew);
t("同批 5 条：其余 5 条带 msg-noanim（2 旧 + 2 新）", batchNo === 5, batchNo);

/* noAnim：恢复/搜索定位场景，新消息也不播 */
const extra = batch.concat([{mid:"r1", role:"assistant", content:"恢复出来的", ts:1700000004000}]);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(extra)}); renderChat(false, {noAnim:true});`);
const restoreHtml = log.innerHTML;
t("noAnim 渲染（恢复/搜索定位）：无 msg-new，新消息为 msg-noanim",
  !/\bmsg-new\b/.test(restoreHtml) && /msg-noanim/.test(restoreHtml));

/* 默认刷新不得把后来加载的历史误当实时。 */
const recovered = extra.concat([{mid:"restore2", role:"user", content:"历史窗口展开", ts:1700000005000}]);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(recovered)}); renderChat();`);
t("默认历史/恢复刷新不入场", !/\bmsg-new\b/.test(log.innerHTML));
const streamed = recovered.concat([{mid:"stream1", role:"assistant", content:"流式完成", ts:1700000006000}]);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(streamed)}); renderChat(false, {realtime:true, streamedMid:"stream1"});`);
t("流式完成态不重复位移", !/\bmsg-new\b/.test(log.innerHTML));
const ghost = streamed.concat([{mid:"ghost1", role:"assistant", ghost:true, content:"失败", ts:1700000007000}]);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(ghost)}); renderChat(false, {realtime:true});`);
t("实时失败提示入场", /class="ghostnote msg-new/.test(log.innerHTML));
log.firstChild = null;
const reopened = ghost.concat([{mid:"off1", role:"user", content:"切页期间", ts:1700000008000}]);
run(`saveHist(${JSON.stringify(KEY)}, ${JSON.stringify(reopened)}); renderChat(true, {realtime:true});`);
t("切页新 DOM 禁止消息位移", !/\bmsg-new\b/.test(log.innerHTML));

console.log(`test_p1_6_msg_enter: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
