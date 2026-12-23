/* perfcache 回归：消息格式化缓存（签名/失效）+ DocumentFragment 批量提交。
 * 走真实 app 分段 + rp/theme 代码，验证：未变更消息不重跑 md；编辑/删除/
 * 字号/主题/毛玻璃变更不串旧缓存；批量插入真实走 DocumentFragment 一次提交。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES: __APP_FILES } = require("./lib_appsrc.js");

let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : extra)); };

function mkEl(){
  const listeners = {};
  const el = {
    innerHTML: "", textContent: "", value: "", checked: false, tagName: "", hidden: false,
    children: [], firstChild: null,
    _replaceChildrenCalls: 0, _insertBeforeCalls: 0, _frag: null,
    classList: {
      _s: new Set(),
      add(c){ this._s.add(c); }, remove(c){ this._s.delete(c); },
      toggle(c){ if(this._s.has(c)){ this._s.delete(c); return false; } this._s.add(c); return true; },
      contains(c){ return this._s.has(c); },
    },
    style: { _p:{}, setProperty(k,v){ this._p[k]=v; }, removeProperty(k){ delete this._p[k]; }, getPropertyValue(k){ return this._p[k]||""; } },
    dataset: {},
    querySelector(){ return null; },
    querySelectorAll(){ return []; },
    addEventListener(type, fn){ (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener(type, fn){ const a = listeners[type]; if(a){ const i = a.indexOf(fn); if(i >= 0) a.splice(i, 1); } },
    __fire(type, ev){ (listeners[type] || []).slice().forEach(fn => fn(ev || {})); },
    appendChild(){}, remove(){},
    replaceChildren(frag){
      el._replaceChildrenCalls++;
      if(frag){ el._frag = frag; el.innerHTML = frag.innerHTML || ""; }
      else el.innerHTML = "";
      el.firstChild = {};
    },
    insertBefore(frag){ el._insertBeforeCalls++; el.innerHTML = (frag && frag.innerHTML || "") + el.innerHTML; return frag; },
    insertAdjacentHTML(pos, html){ el.innerHTML = pos === "afterbegin" ? html + el.innerHTML : el.innerHTML + html; },
    setAttribute(k, v){ el["attr_" + k] = v; }, getAttribute(k){ return el["attr_" + k] === undefined ? null : el["attr_" + k]; },
    removeAttribute(k){ delete el["attr_" + k]; },
    closest(){ return null; }, scrollTo(){}, focus(){}, click(){},
    getBoundingClientRect(){ return {left:0,top:0,right:0,bottom:0,width:0,height:0}; },
  };
  return el;
}

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length(){ return Object.keys(store).length; },
};
const els = {};
const document = {
  body: mkEl(), hidden: false, activeElement: null,
  documentElement: mkEl(),
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => {
    if(sel === ".chatbar") return els["__chatbar"] || (els["__chatbar"] = mkEl());
    const mm = String(sel).match(/^#([\w-]+)$/);
    if(!mm) return null;
    return els[mm[1]] || (els[mm[1]] = mkEl());
  },
  querySelectorAll: () => [],
  createElement: () => mkEl(),
  createDocumentFragment: () => { const f = mkEl(); f._isFrag = true; return f; },
  addEventListener(){},
};
const winListeners = {};
const ctx = { localStorage, document, console,
  alert(){}, confirm(){ return true; }, prompt(){ return null; },
  setTimeout: () => 0, clearTimeout(){}, setInterval: () => 1, clearInterval(){},
  requestAnimationFrame: () => 1, cancelAnimationFrame(){},
  fetch: () => Promise.reject(new Error("no net")), scrollTo(){}, devicePixelRatio: 2,
  crypto: require("crypto").webcrypto, TextEncoder,
  addEventListener(type, fn){ (winListeners[type] = winListeners[type] || []).push(fn); },
  location: { reload(){} },
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
const FILES = ["data.js", "icons.js", "rp/escutil.js", "rp/theme.js", "rp/prompt.js", "rp/persona.js",
  "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
  "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js",
  "rp/pinlock.js", ...__APP_FILES(WWW)];
for(const f of FILES){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);

/* md 调用计数：未变更消息命中缓存时不应再调用 */
run("var __origMdPerf = md; var __mdCallsPerf = 0; md = function(s){ __mdCallsPerf++; return __origMdPerf(s); };");
const mdCalls = () => run("__mdCallsPerf");
const log = els["chatlog"] || (els["chatlog"] = mkEl());
const KEY = "nd_chat_r1_林黛玉";
const baseTs = 1700000000000;
const baseHist = [
  { mid: "pc-0", role: "user", content: "第一条消息", ts: baseTs },
  { mid: "pc-1", role: "user", content: "第二条消息", ts: baseTs + 60000 },
  { mid: "pc-2", role: "user", content: "第三条消息", ts: baseTs + 120000 },
];

/* ---------- 1. DocumentFragment 批量提交（初绘 + prepend） ---------- */
{
  run(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null};`);
  store[KEY] = JSON.stringify(baseHist);
  log.innerHTML = ""; log.firstChild = null; log._frag = null; log._replaceChildrenCalls = 0;
  run("__chatRenderSig = null; renderChat(true, {noAnim:true});");
  t("初绘走 DocumentFragment 一次提交", log._replaceChildrenCalls === 1 && !!(log._frag && log._frag._isFrag));
  t("初绘内容完整", log.innerHTML.includes("第一条消息") && log.innerHTML.includes("第三条消息"));
  const l2 = mkEl(); l2.innerHTML = "<div>old</div>"; l2.firstChild = {};
  ctx.__log2 = l2;
  const ok2 = run("__chatDomCommit(__log2, '<div>a</div><div>b</div>', true)");
  t("回填 prepend 走 fragment 插入一次(真实注入)", ok2 === true && l2._insertBeforeCalls === 1 && l2.innerHTML.indexOf("<div>a</div>") === 0 && l2.innerHTML.includes("<div>old</div>"));
  const l3 = mkEl(); l3.innerHTML = "<div>old</div>"; l3.firstChild = {};
  ctx.__log3 = l3;
  const ok3 = run("__chatDomCommit(__log3, '<div>new</div>', false)");
  t("整批替换走 fragment replaceChildren 一次", ok3 === true && l3._replaceChildrenCalls === 1 && l3.innerHTML === "<div>new</div>");
}

/* ---------- 2. 未变更消息命中缓存（追加只格式化新消息） ---------- */
{
  run(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null};`);
  store[KEY] = JSON.stringify(baseHist);
  run("__chatCacheClear(); __chatRenderSig = null;");
  log.innerHTML = ""; log.firstChild = null;
  run("renderChat(true, {noAnim:true});");
  const c0 = mdCalls();
  log.firstChild = {};
  run("renderChat(true, {noAnim:true});");
  t("同历史重复渲染被全局签名早退（不再格式化）", mdCalls() === c0, `${c0} -> ${mdCalls()}`);
  const h4 = baseHist.concat([{ mid: "pc-3", role: "user", content: "第四条消息", ts: baseTs + 180000 }]);
  store[KEY] = JSON.stringify(h4);
  run("renderChat(true, {noAnim:true});");
  t("追加一条只格式化新消息（旧消息命中缓存）", mdCalls() === c0 + 1, `${c0} -> ${mdCalls()}`);
  t("追加后新消息出现在 DOM", log.innerHTML.includes("第四条消息") && log.innerHTML.includes("第一条消息"));
}

/* ---------- 3. 编辑/删除不串旧内容 ---------- */
{
  const edited = JSON.parse(JSON.stringify(baseHist));
  edited[1].content = "改过的第二条"; /* 等长编辑 */
  store[KEY] = JSON.stringify(edited);
  log.firstChild = {};
  run("renderChat(true, {noAnim:true});");
  t("编辑后显示新文本而非旧缓存", log.innerHTML.includes("改过的第二条") && !log.innerHTML.includes("第二条消息"));
  const deleted = baseHist.slice(0, 1).concat(baseHist.slice(2));
  store[KEY] = JSON.stringify(deleted);
  log.firstChild = {};
  run("renderChat(true, {noAnim:true});");
  t("删除后 DOM 不含被删消息且保留剩余消息",
    !log.innerHTML.includes("第二条消息") && log.innerHTML.includes("第一条消息") && log.innerHTML.includes("第三条消息"));
}

/* ---------- 4. 字号/主题/毛玻璃变化：环境签名失效，不串旧缓存 ---------- */
{
  store[KEY] = JSON.stringify(baseHist);
  run("__chatCacheClear(); __chatRenderSig = null;");
  log.innerHTML = ""; log.firstChild = null;
  run("renderChat(true, {noAnim:true});");
  const cases = [
    ["字号", () => { store["nd_font_scale"] = "1.3"; run("applyFontScale()"); }],
    ["主题", () => { store["nd_theme_v1"] = "songyan"; }],
    ["毛玻璃", () => { store["nd_msgstyle_v1"] = "glass"; }],
    ["段评设置", () => { store["nd_rp_pcomments_cfg_v1"] = JSON.stringify({enabled:true, density:"dense", theme:"jj", markSize:"lg"}); }],
  ];
  for(const [name, mutate] of cases){
    const envBefore = run("__chatRenderEnvSig(chatHistKey())");
    mutate();
    const envAfter = run("__chatRenderEnvSig(chatHistKey())");
    t(name + "变更改变渲染环境签名", envAfter !== envBefore);
    const before = mdCalls();
    log.innerHTML = ""; log.firstChild = {}; /* 非 DOM fresh；若签名仍相同会早退留空 */
    run("renderChat(true, {noAnim:true});");
    t(name + "变更后下次 renderChat 重建而非早退", mdCalls() > before && log.innerHTML.includes("第一条消息"));
  }
  /* 段评数据等长变化也必须生成不同的消息签名，避免装饰层复用旧消息。 */
  const pcA = {mid:"pc-same", role:"assistant", content:"同一正文", pcomments:{items:[{quote:"甲乙丙丁", comments:[{text:"旧评论"}]}]}};
  const pcB = JSON.parse(JSON.stringify(pcA));
  pcB.pcomments.items[0].comments[0].text = "新评论";
  ctx.__pcA = pcA; ctx.__pcB = pcB;
  t("段评等长编辑改变消息签名", run("__chatMsgBaseSig(__pcA, 0) !== __chatMsgBaseSig(__pcB, 0)"));

  /* setter 也要主动清缓存/签名，使设置页点击后下次渲染必重建 */
  run("__chatCacheClear(); __chatRenderSig = 'stale';");
  run("setFontScale(1.15);");
  t("setFontScale 主动清签名与消息缓存", run("__chatRenderSig === null && __chatMsgCache.size === 0"));
  run("__chatRenderSig = 'stale'; setChatStyleUI('bubble');");
  t("setChatStyleUI 主动清签名", run("__chatRenderSig === null"));
  run("__chatRenderSig = 'stale'; setFontUI('wenkai');");
  t("setFontUI 主动清签名", run("__chatRenderSig === null"));
}

/* ---------- 5. 缓存有界（长历史不无限涨） ---------- */
{
  const limit = run("__CHAT_MSG_CACHE_LIMIT");
  run("for(let i=0;i<__CHAT_MSG_CACHE_LIMIT + 50;i++) __chatCacheSet('k'+i, 'v');");
  t("消息缓存超过上限自动淘汰最旧", run("__chatMsgCache.size") <= limit && run("__chatMsgCache.size") > 0);
}

console.log(`\nperfcache: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
