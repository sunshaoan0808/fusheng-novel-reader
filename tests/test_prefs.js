/* app_prefs.js 打磨回归（分支 polish/prefs-qwen）
 * 每个用例对应一个真实问题：坏数据边界 / 渲染签名 / 搜索懒渲染 / 初始化防御 /
 * 设置值归一 / 观察器泄漏。全部走真实模块代码，不做纯字符串断言。 */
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
const FILES = ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
  "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
  "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js",
  "rp/pinlock.js", ...__APP_FILES(WWW)];
for(const f of FILES){
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);

/* ---------- 1. CG 图鉴留底：坏 JSON / 非对象存量不丢新图 ---------- */
{
  const KEY = "nd_chat_r1_林黛玉";
  run(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null};`);
  store[KEY] = JSON.stringify([{ mid: "m1", role: "assistant", content: "x" }]);
  const fire = (cgId) => {
    const handler = (winListeners["rp-cgimg"] || [])[0];
    handler({ detail: { runId: "r1", name: "林黛玉", mid: "m1", img: "https://x/" + cgId + ".png", cgId } });
  };
  // 非对象存量 "[]"
  store["nd_cg_art_v1"] = "[]";
  fire("初见黛玉");
  let map = null;
  try{ map = JSON.parse(store["nd_cg_art_v1"]); }catch(e){}
  t("CG 图鉴：存量 [] 时新条目仍落盘", !!(map && !Array.isArray(map) && map["初见黛玉"] === "https://x/初见黛玉.png"), store["nd_cg_art_v1"]);
  // 存量 "null" 不抛错且能落盘
  store["nd_cg_art_v1"] = "null";
  fire("二见黛玉");
  map = null;
  try{ map = JSON.parse(store["nd_cg_art_v1"]); }catch(e){}
  t("CG 图鉴：存量 null 时新条目仍落盘", !!(map && !Array.isArray(map) && map["二见黛玉"] === "https://x/二见黛玉.png"), store["nd_cg_art_v1"]);
  // 坏 JSON 也不丢
  store["nd_cg_art_v1"] = "{bad";
  fire("三见黛玉");
  map = null;
  try{ map = JSON.parse(store["nd_cg_art_v1"]); }catch(e){}
  t("CG 图鉴：坏 JSON 时新条目仍落盘", !!(map && map["三见黛玉"]), store["nd_cg_art_v1"]);
}

/* ---------- 2. 渲染签名：等长内容变化必须重渲染 ---------- */
{
  const KEY = "nd_chat_r1_林黛玉";
  run(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null};`);
  store[KEY] = JSON.stringify([{ mid: "m1", role: "assistant", content: "你好呀", ts: 1700000000000 }]);
  run("__chatRenderSig = null; renderChat(true);");
  const log = els["chatlog"];
  log.firstChild = {};
  t("首屏渲染含原文", log.innerHTML.includes("你好呀"));
  // 等长编辑：你好呀 -> 您好呀（长度相同，旧签名只看 length 会错误早退）
  store[KEY] = JSON.stringify([{ mid: "m1", role: "assistant", content: "您好呀", ts: 1700000000000 }]);
  run("renderChat(true);");
  t("等长内容编辑后重渲染新文本", log.innerHTML.includes("您好呀"), log.innerHTML.slice(0, 120));
}

/* ---------- 3. 搜索：命中早于首屏 12 条的历史也要可定位 ---------- */
{
  const KEY = "nd_chat_r1_林黛玉";
  run(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null};`);
  const hist = [];
  for(let i=0;i<15;i++) hist.push({ mid: "m" + i, role: i % 2 ? "assistant" : "user",
    content: i === 0 ? "古老姑娘的约定" : ("第" + i + "条消息"), ts: 1700000000000 + i * 1000 });
  store[KEY] = JSON.stringify(hist);
  run("__chatRenderSig = null; toggleChatSearch(false); renderChat(true);");
  run("toggleChatSearch(true); chatSearchInput('古老');");
  t("搜索命中历史最早一条", run("SEARCH.hits.join(',')") === "0");
  const log = els["chatlog"];
  t("搜索时旧消息已渲染（smsg-0 存在）", log.innerHTML.includes('id="smsg-0"'), log.innerHTML.slice(0, 180));
  t("搜索时旧消息高亮", log.innerHTML.includes("<mark>古老</mark>"));
  run("toggleChatSearch(false);");
}

/* ---------- 4. 坏时间戳不生成 NaN 日期分隔 ---------- */
{
  const KEY = "nd_chat_r1_林黛玉";
  run(`CHAT = {mode:"single", runId:"r1", name:"林黛玉", members:[], narrMode:false, asSpeaker:null};`);
  store[KEY] = JSON.stringify([
    { mid: "t1", role: "user", content: "坏时间一", ts: "not-a-date" },
    { mid: "t2", role: "assistant", content: "好时间", ts: 1700000000000 },
  ]);
  run("__chatRenderSig = null; renderChat(true);");
  const html = els["chatlog"].innerHTML;
  t("坏时间戳不产出 NaN/undefined 日期", !html.includes("NaN月") && !html.includes("undefined时"), html.slice(0, 140));
  t("坏时间戳消息仍正常渲染", html.includes("坏时间一") && html.includes("好时间"));
}

/* ---------- 5. 日常设置初始化：坏通知配置 / 节点缺失不崩 ---------- */
{
  store["nd_notify_cfg"] = "{bad";
  let threw = false;
  try{ run("settingsInitDaily();"); }catch(e){ threw = true; }
  t("坏 nd_notify_cfg 不抛错并回落默认", !threw && els["r_notify_on"].checked === false && String(els["r_notify_hours"].value) === "6", "threw=" + threw);
  // 节点缺失（懒渲染/结构变更）时不抛错
  delete store["nd_notify_cfg"];
  const origGet = document.getElementById;
  const missing = { r_notify_on: 1, r_notify_hours: 1, r_notify_tpl: 1, r_hb_on: 1, r_hb_freq: 1, r_hb_model: 1, r_hb_items: 1, hb_log: 1 };
  document.getElementById = id => missing[id] ? null : origGet(id);
  threw = false;
  try{ run("settingsInitDaily();"); }catch(e){ threw = true; }
  document.getElementById = origGet;
  t("通知/心跳字段节点缺失时不抛错", !threw);
}

/* ---------- 6. 字号写入归一：脏值不落盘 ---------- */
{
  store["nd_font_scale"] = "";
  run("setFontScale(1.15);");
  t("合法字号 1.15 落盘并应用", store["nd_font_scale"] === "1.15" && document.documentElement.style._p["--fs"] === "1.15");
  run("setFontScale('oops');");
  t("非法字号归一为 1 后落盘", store["nd_font_scale"] === "1" && document.documentElement.style._p["--fs"] === "1", store["nd_font_scale"]);
  run("setFontScale(99);");
  t("越档字号归一为 1 后落盘", store["nd_font_scale"] === "1" && document.documentElement.style._p["--fs"] === "1", store["nd_font_scale"]);
}

/* ---------- 7. 字体预览观察器：重复绑定先断开旧观察器 ---------- */
{
  const ios = [];
  ctx.IntersectionObserver = class {
    constructor(cb){ this.cb = cb; this.disconnected = 0; ios.push(this); }
    observe(){} unobserve(){} disconnect(){ this.disconnected++; }
  };
  const host = mkEl();
  const nodes = [{ getAttribute: () => "serif", removeAttribute(){}, style: {} }];
  host.querySelectorAll = () => nodes;
  ctx.__fontHost = host;
  run("observeFontPreviews(__fontHost); observeFontPreviews(__fontHost);");
  t("字体预览重建时断开旧 IntersectionObserver", ios.length === 2 && ios[0].disconnected >= 1, ios.map(x => x.disconnected).join(","));
  delete ctx.IntersectionObserver;
}

/* ---------- 8. 写卡发送：等待期间会话消失 / DOM 异常不卡死 busy ---------- */
(async () => {
  store["nd_api_cfg_v1"] = JSON.stringify({key: "k", base: "https://x", model: "m"});
  // 8a: 等待 Ruby 回复期间会话被删（或切步清空）——不能把成功回复误报成请求失败
  let sid = run("RP_WRITER.newSession('').id");
  ctx.__sid = sid;
  run(`RP_NET.complete = async () => { RP_WRITER.delSession(__sid); return "Ruby 回复"; };`);
  ctx.__toasts = [];
  run("rpToast = (m) => __toasts.push(String(m));");
  els["w_in"] = mkEl(); els["w_in"].value = "继续";
  els["wlog"] = mkEl();
  await run(`sendWriterMsg(${JSON.stringify(sid)});`);
  t("写卡等待期间会话被删：不误报请求失败",
    !ctx.__toasts.some(m => m.indexOf("请求失败") >= 0) && ctx.__toasts.some(m => m.indexOf("会话已不存在") >= 0),
    JSON.stringify(ctx.__toasts));
  t("写卡结束释放 busy（会话丢失路径）", run("!window.__writerBusy"));

  // 8b: 日志区插入异常不能把 __writerBusy 永久锁死
  sid = run("RP_WRITER.newSession('').id");
  ctx.__sid2 = sid;
  ctx.__netCalls = 0;
  run(`RP_NET.complete = async () => { __netCalls++; return "好的"; };`);
  els["w_in"] = mkEl(); els["w_in"].value = "你好";
  const log = mkEl();
  log.insertAdjacentHTML = () => { throw new Error("dom fail"); };
  els["wlog"] = log;
  let rejected = false;
  try{ await run(`sendWriterMsg(${JSON.stringify(sid)});`); }catch(e){ rejected = true; }
  t("写卡日志DOM异常不抛翻且释放 busy", !rejected && run("!window.__writerBusy") && ctx.__netCalls === 1,
    "rejected=" + rejected + " busy=" + run("!!window.__writerBusy") + " net=" + ctx.__netCalls);

  console.log(`\nprefs: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
