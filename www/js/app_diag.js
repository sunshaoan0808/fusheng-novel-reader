/* 浮生 · app 分段 29：全局异常兜底 + 导航 / 触摸诊断日志（2026-12-14 新增，2026-12-20 补全局异常）
 * 全局异常（默认开启，不受触摸诊断开关控制）：window error / unhandledrejection
 * 持久化最近 50 条到 localStorage（nd_err_log_v1），含时间、路由、构建、消息、来源与堆栈；
 * 刷新/崩溃后仍可查看/导出，设置页顶层「最近错误」卡直达。存储满时记录失败只降级内存，不拖垮页面。
 * 触摸诊断（原功能，开关默认关）：开启后只在内存环形缓冲记录最近 500 条 touch/click/nav/guard/navhold；
 * 不落盘，只有开关状态持久化。查看 / 复制 / 导出走既有 copyText / downloadTxt 通道。 */
(function(){
"use strict";
var MAX = 500;
var PREF = "nd_diag_log_v1";
var LONG_PRESS_MS = 450;
var MOVE_PX = 8;
var enabled = false;
try{ enabled = localStorage.getItem(PREF) === "1"; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
var buf = [], seq = 0, dropped = 0;

/* ---------- 全局异常日志（默认记录 + localStorage 持久化） ---------- */
var ERR_MAX = 50;
var ERR_KEY = "nd_err_log_v1";
var errBuf = [], errDropped = 0, errPersistFailed = false;
var buildStr = "";
try{
  var __bi = (typeof window !== "undefined") ? window.__BUILD_INFO__ : null;
  if(__bi) buildStr = String(__bi.vname || "") + "/" + String(__bi.commit || "");
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 打包产物 www/build-info.json：同 ailog，懒抓一次；抓不到（开发/测试）就留空。 */
try{
  if(typeof fetch === "function")
    fetch("build-info.json").then(function(r){ return r.json(); })
      .then(function(j){ if(j) buildStr = String(j.vname || "") + "/" + String(j.commit || ""); })
      .catch(function(e){ console.warn('[fusheng]', e && e.message || e); });
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

function errBuild(){
  try{
    var bi = (typeof window !== "undefined") ? window.__BUILD_INFO__ : null;
    if(bi) return String(bi.vname || "") + "/" + String(bi.commit || "");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return buildStr;
}
function errClip(s, n){
  s = String(s == null ? "" : s);
  return s.length > n ? s.slice(0, n) + "\u2026" : s;
}
function loadErrors(){
  try{
    var raw = localStorage.getItem(ERR_KEY);
    if(!raw) return [];
    var d = JSON.parse(raw);
    if(!Array.isArray(d)) return [];
    var out = [];
    for(var i = 0; i < d.length; i++){
      var x = d[i];
      if(!x || typeof x !== "object") continue;
      out.push({
        t: Number(x.t) || 0,
        kind: errClip(x.kind || "error", 20),
        message: errClip(x.message || "", 500),
        stack: errClip(x.stack || "", 4000),
        source: errClip(x.source || "", 300),
        line: Number(x.line) || 0,
        col: Number(x.col) || 0,
        route: errClip(x.route || "", 60),
        build: errClip(x.build || "", 100)
      });
    }
    return out.slice(-ERR_MAX);
  }catch(e){ return []; }
}
function persistErrors(){
  try{
    localStorage.setItem(ERR_KEY, JSON.stringify(errBuf));
    errPersistFailed = false;
    return true;
  }catch(e){
    /* 配额满：先尝试只保留最近 10 条再写一次；仍失败则仅留内存，绝不向页面抛错。 */
    try{
      var keep = errBuf.slice(-Math.min(10, errBuf.length));
      localStorage.setItem(ERR_KEY, JSON.stringify(keep));
      errPersistFailed = false;
      return false;
    }catch(e2){
      errPersistFailed = true;
      console.warn('[fusheng] error log persist failed:', e2 && e2.message || e2);
      return false;
    }
  }
}
function addError(data){
  try{
    var route = navNow();
    var ev = {
      t: Date.now(),
      kind: errClip((data && data.kind) || "error", 20),
      message: errClip((data && data.message) || "Unknown error", 500),
      stack: errClip((data && data.stack) || "", 4000),
      source: errClip((data && data.source) || "", 300),
      line: Number(data && data.line) || 0,
      col: Number(data && data.col) || 0,
      route: errClip(route == null ? "" : route, 60),
      build: errClip(errBuild(), 100)
    };
    errBuf.push(ev);
    if(errBuf.length > ERR_MAX){
      errDropped += errBuf.length - ERR_MAX;
      errBuf.splice(0, errBuf.length - ERR_MAX);
    }
    persistErrors();
    return ev;
  }catch(e){
    console.warn('[fusheng] error record failed:', e && e.message || e);
    return null;
  }
}
function clearErrors(){
  errBuf = []; errDropped = 0; errPersistFailed = false;
  try{ if(typeof localStorage.removeItem === "function") localStorage.removeItem(ERR_KEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function reasonInfo(r){
  if(r && typeof r === "object"){
    var msg = r.message ? String(r.message) : "";
    var stack = r.stack ? String(r.stack) : "";
    if(!msg){
      try{ msg = JSON.stringify(r); }catch(e){ msg = String(r); }
    }
    if(!msg) msg = String(r);
    return { message: msg, stack: stack };
  }
  if(typeof r === "string") return { message: r, stack: "" };
  try{ return { message: r == null ? String(r) : JSON.stringify(r), stack: "" }; }
  catch(e){ return { message: String(r), stack: "" }; }
}
function onGlobalError(ev){
  try{
    ev = ev || {};
    var err = ev.error;
    var msg = "", stack = "", source = ev.filename || "";
    var line = ev.lineno || 0, col = ev.colno || 0;
    if(err){
      msg = err.message || String(err);
      stack = err.stack || "";
      if(!source && err.fileName) source = err.fileName;
      if(!line && err.lineNumber) line = err.lineNumber;
      if(!col && err.columnNumber) col = err.columnNumber;
    }else{
      msg = ev.message || "";
    }
    var tgt = ev.target;
    if(!msg && tgt && tgt !== window && tgt.tagName){
      var u = tgt.src || tgt.href || "";
      msg = "资源加载失败: " + String(tgt.tagName).toLowerCase() + (u ? " " + u : "");
      source = source || u;
    }
    if(!msg) msg = "Script error";
    if(!stack && err && typeof err === "object"){
      try{ stack = String(err); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    addError({ kind: "error", message: msg, stack: stack, source: source, line: line, col: col });
  }catch(e){
    try{ console.warn('[fusheng] global error capture failed:', e && e.message || e); }catch(_e){}
  }
}
function onGlobalRejection(ev){
  try{
    var r = (ev && Object.prototype.hasOwnProperty.call(ev, "reason")) ? ev.reason : ev;
    var info = reasonInfo(r);
    addError({ kind: "rejection", message: info.message || "Unhandled rejection", stack: info.stack, source: "unhandledrejection", line: 0, col: 0 });
  }catch(e){
    try{ console.warn('[fusheng] rejection capture failed:', e && e.message || e); }catch(_e){}
  }
}
errBuf = loadErrors();

function navNow(){
  try{ return (typeof NAV !== "undefined") ? NAV : null; }catch(e){ return null; }
}
function r1(n){ return Math.round((Number(n) || 0) * 10) / 10; }
function escText(s){ return (typeof esc === "function") ? esc(s) : String(s == null ? "" : s); }
function ico(name, size){ try{ return icon(name, size); }catch(e){ return ""; } }

/* 元素指纹：tag#id.class[data-*]^[data-nav=…]。只取短字段，避免日志被 HTML 撑爆。 */
function desc(el){
  try{
    if(!el) return "";
    if(el.nodeType !== 1) return String(el.nodeName || el);
    var s = String(el.tagName || "").toLowerCase();
    if(el.id) s += "#" + el.id;
    var cls = "";
    try{ cls = (el.getAttribute("class") || "").trim(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(cls) s += "." + cls.split(/\s+/).slice(0, 3).join(".");
    var attrs = ["data-nav", "data-tab", "data-mid", "data-lid"];
    for(var i = 0; i < attrs.length; i++){
      var v = null;
      try{ v = el.getAttribute(attrs[i]); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      if(v) s += "[" + attrs[i] + "=" + v + "]";
    }
    var owner = null;
    try{ owner = el.closest && el.closest("[data-nav],[data-tab]"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(owner && owner !== el){
      var isNav = owner.hasAttribute("data-nav");
      var ov = owner.getAttribute(isNav ? "data-nav" : "data-tab") || "";
      if(ov) s += "^[" + (isNav ? "data-nav" : "data-tab") + "=" + ov + "]";
    }
    /* 单条尺寸封顶：意外超长（长 class / 长 data 值）截断并留省略号标记。 */
    if(s.length > 96) s = s.slice(0, 96) + "\u2026";
    return s;
  }catch(e){ return "?"; }
}
function hitAt(x, y){
  try{ return (typeof document.elementFromPoint === "function") ? desc(document.elementFromPoint(x, y)) : ""; }catch(e){ return "?"; }
}

/* 环形缓冲：超出上限从头丢弃；dropped 只用于状态展示。
 * 整体 try 包裹：调用方（app_core setNav / 守卫）裸调无 try，诊断自己抛错不得拖垮导航。 */
function record(type, data){
  if(!enabled) return null;
  try{
    var ev = {}, k;
    if(data) for(k in data) if(Object.prototype.hasOwnProperty.call(data, k)) ev[k] = data[k];
    ev.i = ++seq;
    ev.t = Date.now();
    ev.type = type;
    if(ev.nav === undefined) ev.nav = navNow();
    buf.push(ev);
    if(buf.length > MAX){
      dropped += buf.length - MAX;
      buf.splice(0, buf.length - MAX);
    }
    return ev;
  }catch(e){
    console.warn('[fusheng] diag record failed:', e && e.message || e);
    return null;
  }
}

function touchPoint(e){
  try{
    /* 主角是本次事件的 changedTouches：多指场景下 touches[0] 可能是另一根旧手指，
     * 会把别人的坐标记进这条取证里（双指串页现场曾因此失真）。changedTouches 缺失才退回 touches。 */
    var list = (e.changedTouches && e.changedTouches.length) ? e.changedTouches
      : (e.touches && e.touches.length) ? e.touches : null;
    var t = list && list[0];
    if(!t) return null;
    return { x: t.clientX, y: t.clientY, pageX: t.pageX, pageY: t.pageY, id: t.identifier };
  }catch(err){ return null; }
}
function onTouchStart(e){
  if(!enabled) return;
  var p = touchPoint(e);
  if(!p) return;
  record("touchstart", { x: r1(p.x), y: r1(p.y), pageX: r1(p.pageX), pageY: r1(p.pageY), id: p.id,
    target: desc(e.target), hit: hitAt(p.x, p.y) });
}
function onTouchEnd(e){
  if(!enabled) return;
  var p = touchPoint(e);
  if(!p) return;
  record("touchend", { x: r1(p.x), y: r1(p.y), pageX: r1(p.pageX), pageY: r1(p.pageY), id: p.id,
    target: desc(e.target), hit: hitAt(p.x, p.y) });
}
function onClick(e){
  if(!enabled) return;
  var x = (typeof e.clientX === "number") ? e.clientX : 0;
  var y = (typeof e.clientY === "number") ? e.clientY : 0;
  var d = { x: r1(x), y: r1(y), target: desc(e.target), hit: hitAt(x, y), detail: e.detail };
  /* page 坐标事件自带才记；缺失时不写 undefined，免得导出里出现 page=(undefined,undefined)。 */
  if(typeof e.pageX === "number") d.pageX = r1(e.pageX);
  if(typeof e.pageY === "number") d.pageY = r1(e.pageY);
  record("click", d);
}

/* ---------- 底栏长按 / 位移 ---------- */
var hold = null, navBound = null;
function navEl(){ try{ return (typeof mainnav !== "undefined" && mainnav) ? mainnav : document.getElementById("mainnav"); }catch(e){ return null; } }
function rectOf(el){
  try{ var r = el.getBoundingClientRect(); return { x: r1(r.left), y: r1(r.top), w: r1(r.width), h: r1(r.height) }; }catch(e){ return null; }
}
function navBtnOf(el){
  try{ var b = el && el.closest && el.closest("button[data-nav]"); return b ? String(b.getAttribute("data-nav") || "") : ""; }catch(e){ return ""; }
}
function bindNavHold(){
  var n = navEl();
  /* navBound 去重：重复开关不重复绑定；#mainnav 晚到/重建时由 setEnabled 重扫补绑。 */
  if(!n || !n.addEventListener || n === navBound) return;
  navBound = n;
  n.addEventListener("touchstart", function(e){
    if(!enabled) return;
    var p = touchPoint(e);
    if(!p) return;
    hold = { t0: Date.now(), x0: p.x, y0: p.y, x1: p.x, y1: p.y, maxD: 0,
      nav0: navNow(), btn: navBtnOf(e.target), target: desc(e.target), rect: rectOf(n),
      scroll0: r1(window.scrollY || 0) };
  }, { capture: true, passive: true });
  n.addEventListener("touchmove", function(e){
    if(!enabled || !hold) return;
    var p = touchPoint(e);
    if(!p) return;
    hold.x1 = p.x; hold.y1 = p.y;
    var dx = p.x - hold.x0, dy = p.y - hold.y0;
    var d = Math.sqrt(dx * dx + dy * dy);
    if(d > hold.maxD) hold.maxD = d;
  }, { capture: true, passive: true });
  n.addEventListener("touchend", function(e){
    if(!enabled || !hold) return;
    var h = hold; hold = null;
    var p = touchPoint(e) || { x: h.x1, y: h.y1 };
    var ms = Date.now() - h.t0;
    var dx = p.x - h.x0, dy = p.y - h.y0;
    var maxD = Math.max(h.maxD, Math.sqrt(dx * dx + dy * dy));
    /* 普通短点按不记，日志只留长按与位移这两类可疑事件。 */
    if(ms < LONG_PRESS_MS && maxD < MOVE_PX) return;
    var rect1 = rectOf(n);
    var scroll1 = r1(window.scrollY || 0);
    record("navhold", {
      btn: h.btn || h.target, target: h.target, ms: ms,
      x0: r1(h.x0), y0: r1(h.y0), x1: r1(p.x), y1: r1(p.y),
      dx: r1(dx), dy: r1(dy), maxD: r1(maxD),
      long: ms >= LONG_PRESS_MS, moved: maxD >= MOVE_PX,
      nav0: h.nav0, nav: navNow(), bar: h.rect, bar1: rect1,
      barDx: (h.rect && rect1) ? r1(rect1.x - h.rect.x) : null,
      barDy: (h.rect && rect1) ? r1(rect1.y - h.rect.y) : null,
      scroll0: h.scroll0, scroll1: scroll1, scrollDy: r1(scroll1 - h.scroll0)
    });
  }, { capture: true, passive: true });
  n.addEventListener("touchcancel", function(){
    if(!enabled || !hold) return;
    var h = hold; hold = null;
    var rect1 = rectOf(n);
    record("navhold", { btn: h.btn || h.target, target: h.target, ms: Date.now() - h.t0, cancelled: true,
      maxD: r1(h.maxD), nav0: h.nav0, nav: navNow(), bar: h.rect, bar1: rect1,
      barDx: (h.rect && rect1) ? r1(rect1.x - h.rect.x) : null,
      barDy: (h.rect && rect1) ? r1(rect1.y - h.rect.y) : null });
  }, { capture: true, passive: true });
}

function bindGlobalErrors(){
  try{
    if(typeof window !== "undefined" && typeof window.addEventListener === "function"){
      window.addEventListener("error", onGlobalError);
      window.addEventListener("unhandledrejection", onGlobalRejection);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

function bind(){
  var opts = { capture: true, passive: true };
  var list = [["touchstart", onTouchStart], ["touchend", onTouchEnd], ["click", onClick]];
  /* 逐事件绑定+逐事件回退：options 对象只在不支持的老环境会抛错。
   * 旧写法把三个放同一个 try 里，第二个抛错会把第一个重绑一遍（重复监听）。
   * 注意 click 本来就传 boolean true，不走 options 对象。 */
  for(var i = 0; i < list.length; i++){
    var type = list[i][0], fn = list[i][1], bound = false;
    try{ document.addEventListener(type, fn, type === "click" ? true : opts); bound = true; }
    catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(!bound){
      try{ document.addEventListener(type, fn, true); }
      catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
    }
  }
  try{ bindNavHold(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* ---------- 文本化 / 设置页 UI ---------- */
function p2(n){ n = String(n); return n.length < 2 ? "0" + n : n; }
function p3(n){ n = String(n); while(n.length < 3) n = "0" + n; return n; }
function hhmmss(ts){
  var d = new Date(ts);
  return p2(d.getHours()) + ":" + p2(d.getMinutes()) + ":" + p2(d.getSeconds()) + "." + p3(d.getMilliseconds());
}
function ymdhms(ts){
  var d = new Date(ts);
  return d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate()) + " " + hhmmss(ts);
}
function fnameStamp(ts){
  var d = new Date(ts);
  return "" + d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate()) + "-" + p2(d.getHours()) + p2(d.getMinutes()) + p2(d.getSeconds());
}
function line(e){
  var s = "#" + e.i + " " + hhmmss(e.t) + " " + (e.type + "          ").slice(0, 10) + " ";
  try{
    if(e.type === "nav"){
      var optTxt = "";
      if(e.opt != null){
        try{ optTxt = "  opt=" + JSON.stringify(e.opt); }
        catch(err){ optTxt = "  opt=[不可序列化:" + String(err && err.name || "Error") + "]"; }
      }
      return s + (e.from || "-") + " → " + (e.to || "-") + "  token=" + e.token + optTxt;
    }
    if(e.type === "owner"){
      return s + "token=" + e.token + "  " + (e.label || "") + ((e.from != null || e.to != null) ? "  " + (e.from || "-") + " → " + (e.to || "-") : "");
    }
    if(e.type === "guard") return s + "丢弃迟到回调 tok=" + e.tok + " 现=" + e.now + "  fn=" + (e.fn || "anonymous");
    if(e.type === "stale") return s + "过期守卫 tok=" + e.tok + " 现=" + e.now;
    if(e.type === "touchstart" || e.type === "touchend" || e.type === "click"){
      var pg = (typeof e.pageX === "number" && typeof e.pageY === "number")
        ? "  page=(" + e.pageX + "," + e.pageY + ")" : "";
      return s + "(" + e.x + "," + e.y + ")" + pg + "  target=" + (e.target || "") + "  hit=" + (e.hit || "") +
        (e.type === "click" ? (e.detail != null ? "  detail=" + e.detail : "") : "  id=" + e.id) + "  nav=" + (e.nav == null ? "?" : e.nav);
    }
    if(e.type === "navhold"){
      var holdTxt = s + "底栏=" + (e.btn || "") + "  " + e.ms + "ms";
      if(typeof e.dx === "number" && typeof e.dy === "number") holdTxt += "  Δ=(" + e.dx + "," + e.dy + ")";
      if(typeof e.maxD === "number") holdTxt += " maxD=" + e.maxD;
      /* touchcancel 只有半截字段（没有 dx/dy/long/moved/scrollDy），缺失的字段不打印成 undefined。 */
      if(e.cancelled) holdTxt += " cancelled";
      else holdTxt += "  long=" + e.long + " moved=" + e.moved;
      holdTxt += "  底栏位移=(" + e.barDx + "," + e.barDy + ")";
      if(typeof e.scrollDy === "number") holdTxt += "  滚动Δ=" + e.scrollDy;
      holdTxt += ((e.nav0 != null || e.nav != null) ? "  nav=" + (e.nav0 || "?") + "→" + (e.nav || "?") : "");
      return holdTxt;
    }
    if(e.type === "meta") return s + (e.msg || "");
  }catch(err){ return s + "[格式化失败] " + String(err && err.message || err); }
  var extra = {}, k;
  for(k in e) if(Object.prototype.hasOwnProperty.call(e, k) && k !== "i" && k !== "t" && k !== "type") extra[k] = e[k];
  try{ return s + JSON.stringify(extra); }catch(err){ return s + "?"; }
}
function text(){
  var head = [
    "# 浮生 · 导航 / 触摸 / 聊天滚动诊断日志",
    "导出时间: " + ymdhms(Date.now()),
    "状态: " + (enabled ? "开启" : "关闭") + " · 缓冲 " + buf.length + "/" + MAX + " 条 · 累计丢弃 " + dropped,
    "说明: 记录最近 " + MAX + " 条 touchstart/touchend/click、setNav、页面所有权、异步守卫拦截、底栏长按位移与聊天滚动几何/stick/锚点判定；不含聊天正文；仅本机内存，刷新清空。",
    ""
  ];
  var body = "";
  for(var i = 0; i < buf.length; i++) body += line(buf[i]) + "\n";
  var out = head.join("\n") + (body || "(暂无记录)\n");
  if(errBuf.length){
    out += "\n# 全局异常日志 (" + errBuf.length + "/" + ERR_MAX + ")\n";
    for(var j = 0; j < errBuf.length; j++) out += errLine(errBuf[j]) + "\n";
  }
  return out;
}
function errLine(e){
  var s = "# " + ymdhms(e.t) + " [" + (e.kind || "error") + "] " + (e.message || "");
  if(e.route) s += "  route=" + e.route;
  if(e.build) s += "  build=" + e.build;
  if(e.source) s += "\n  source=" + e.source + (e.line ? ":" + e.line + (e.col ? ":" + e.col : "") : "");
  if(e.stack) s += "\n  " + String(e.stack).split("\n").join("\n  ");
  return s;
}
function errorText(){
  var head = [
    "# 浮生 · 全局异常日志",
    "导出时间: " + ymdhms(Date.now()),
    "记录数: " + errBuf.length + "/" + ERR_MAX + " · 累计淘汰 " + errDropped + (errPersistFailed ? " · 落盘失败(仅内存)" : ""),
    "说明: 默认记录未捕获 JS 异常与 Promise 拒绝，持久化最近 " + ERR_MAX + " 条；含时间、路由、构建、消息与堆栈。",
    ""
  ];
  var body = "";
  for(var i = 0; i < errBuf.length; i++) body += errLine(errBuf[i]) + "\n";
  return head.join("\n") + (body || "(暂无记录)\n");
}
function clear(){ buf = []; seq = 0; dropped = 0; }
function stats(){ return { n: buf.length, max: MAX, enabled: enabled, seq: seq, dropped: dropped }; }

function persist(){ try{ localStorage.setItem(PREF, enabled ? "1" : "0"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function setEnabled(on){
  on = !!on;
  if(on === enabled) return enabled;
  if(on){
    enabled = true; persist();
    /* 底栏可能在模块加载后才出现（或重建后丢了监听）：开启时重扫补绑，navBound 保证幂等。 */
    try{ bindNavHold(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    record("meta", { msg: "诊断日志开启（上限 " + MAX + " 条）" });
  }else{
    record("meta", { msg: "诊断日志关闭" });
    enabled = false;
    /* 丢弃未完成的长按会话：关闭期间的 touchend 会提前 return，不清则残留脏 hold，
     * 重开后被另一根手指的 move/end 接上，记出混指假 navhold。 */
    hold = null;
    persist();
  }
  return enabled;
}

function diagCard(){
  var on = enabled;
  return `<h2 class="sec setsec">调试</h2><div class="setcard"><h3>${ico("chat", 16)} 导航 / 触摸 / 聊天滚动诊断日志</h3>`
    + `<div class="kv">记录最近 ${MAX} 条触摸、点击、setNav、页面所有权、异步渲染拦截与底栏长按位移，用于排查底栏串页 / 触摸错位。默认关闭，只存本机内存，刷新页面即清空。当前 ${buf.length} 条，状态：${on ? "记录中" : "已关闭"}。</div>`
    + `<div class="field"><label><input id="diag_log_toggle" type="checkbox" style="width:auto"${on ? " checked" : ""} onchange="toggleDiagLog(this.checked)"> 开启诊断日志（默认关）</label></div>`
    + `<div class="btnrow"><button class="btn ghost" onclick="showDiagLog()">查看 / 复制 / 导出</button></div></div>`;
}

function errCard(){
  var n = errBuf.length;
  return `<div class="setcard" id="err_summary_card"><h3>${ico("chat", 16)} 最近错误</h3>`
    + `<div class="kv">默认记录未捕获 JS 异常与 Promise 拒绝，最近 ${ERR_MAX} 条落盘保存（刷新后仍在）。当前 ${n} 条${errPersistFailed ? " · 落盘失败，仅内存" : ""}。</div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="showErrLog()">查看 / 导出</button><button class="btn ghost" onclick="errLogExport()">导出 TXT</button></div></div>`;
}

window.errSettingsCardHTML = errCard;
window.showErrLog = function(){
  try{ __backAction = function(){ showSettings(); }; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  titleEl.textContent = "最近错误";
  subEl.textContent = "最近 " + ERR_MAX + " 条 · 本地落盘";
  view.innerHTML = `<button class="back" onclick="showSettings()">${ico("back", 16)} 返回设置</button>`
    + `<div class="setcard"><h3>全局异常日志</h3>`
    + `<div class="kv">状态：<b>默认记录</b> · 已存 ${errBuf.length}/${ERR_MAX} 条 · 累计淘汰 ${errDropped} 条${errPersistFailed ? " · 落盘失败（仅内存）" : ""}。记录未捕获 JS 异常与 Promise 拒绝，含时间、路由、构建、来源与堆栈；刷新/崩溃后仍保留。</div>`
    + `<div class="btnrow" style="margin-top:8px"><button class="btn ghost" onclick="errLogRefresh()">刷新</button><button class="btn ghost" onclick="errLogCopy()">复制</button><button class="btn ghost" onclick="errLogExport()">导出 TXT</button><button class="btn ghost" onclick="errLogClear()">清空</button></div></div>`
    + `<pre class="ailog-pre" id="err_log_text" style="max-height:60vh;overflow:auto;border-radius:10px;padding:10px;background:rgba(127,127,127,.08)">${escText(errorText())}</pre>`;
  window.scrollTo(0, 0);
};
window.errLogRefresh = function(){ showErrLog(); };
window.errLogCopy = function(){
  var t = errorText();
  try{
    if(typeof copyText === "function"){ copyText(t, "错误日志已复制"); return; }
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(t).then(function(){ try{ rpToast("错误日志已复制"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } });
      return;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ rpToast("复制失败，请长按日志选择复制"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.errLogExport = function(){
  var t = errorText(), name = "fusheng-errors-" + fnameStamp(Date.now()) + ".txt";
  try{
    if(typeof downloadTxt === "function"){ downloadTxt(name, t); try{ rpToast("错误日志已导出"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof copyText === "function"){ copyText(t, "下载不可用，已复制错误日志"); return; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ rpToast("导出失败"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.errLogClear = function(){ clearErrors(); try{ rpToast("错误日志已清空"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } showErrLog(); };
window.diagSettingsCardHTML = diagCard;
window.showDiagLog = function(){
  try{ __backAction = function(){ showSettings(); }; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  titleEl.textContent = "诊断日志";
  subEl.textContent = "最近 " + MAX + " 条 · 只存本机内存";
  view.innerHTML = `<button class="back" onclick="showSettings()">${ico("back", 16)} 返回设置</button>`
    + `<div class="setcard"><h3>导航 / 触摸诊断日志</h3>`
    + `<div class="kv">状态：<b>${enabled ? "记录中" : "已关闭"}</b> · 缓冲 ${buf.length}/${MAX} 条${dropped ? " · 已丢弃 " + dropped + " 条" : ""}。开启后记录 touchstart / touchend / click（坐标与 elementFromPoint 命中元素）、setNav（from/to/时间戳）、页面所有权变更、异步渲染守卫拦截、底栏长按位移。刷新页面清空。</div>`
    + `<div class="btnrow" style="margin-top:8px"><label style="display:flex;align-items:center;gap:6px;font-size:calc(13px * var(--fs))"><input id="diag_log_toggle" type="checkbox" style="width:auto"${enabled ? " checked" : ""} onchange="toggleDiagLog(this.checked)"> 开启记录（默认关）</label>`
    + `<button class="btn ghost" onclick="diagLogRefresh()">刷新</button><button class="btn ghost" onclick="diagLogCopy()">复制</button><button class="btn ghost" onclick="diagLogExport()">导出 TXT</button><button class="btn ghost" onclick="diagLogClear()">清空</button></div></div>`
    + `<pre class="ailog-pre" id="diag_log_text" style="max-height:60vh;overflow:auto;border-radius:10px;padding:10px;background:rgba(127,127,127,.08)">${escText(text())}</pre>`;
  window.scrollTo(0, 0);
};
window.diagLogRefresh = function(){ showDiagLog(); };
window.diagLogCopy = function(){
  var t = text();
  try{
    if(typeof copyText === "function"){ copyText(t, "诊断日志已复制"); return; }
    if(navigator.clipboard && navigator.clipboard.writeText){
      navigator.clipboard.writeText(t).then(function(){ try{ rpToast("诊断日志已复制"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } });
      return;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ rpToast("复制失败，请长按日志选择复制"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.diagLogExport = function(){
  var t = text(), name = "fusheng-diag-" + fnameStamp(Date.now()) + ".txt";
  try{
    if(typeof downloadTxt === "function"){ downloadTxt(name, t); try{ rpToast("诊断日志已导出"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } return; }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ if(typeof copyText === "function"){ copyText(t, "下载不可用，已复制日志"); return; } }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ rpToast("导出失败"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.diagLogClear = function(){ clear(); try{ rpToast("诊断日志已清空"); }catch(e){ console.warn('[fusheng]', e && e.message || e); } showDiagLog(); };
window.toggleDiagLog = function(on){
  var next = (on === undefined) ? !enabled : !!on;
  var now = setEnabled(next);
  try{ rpToast(now ? "诊断日志已开启（最近 " + MAX + " 条）" : "诊断日志已关闭"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(titleEl && titleEl.textContent === "诊断日志") showDiagLog(); else showSettings();
};

window.RP_DIAG = {
  MAX: MAX,
  PREF: PREF,
  ERR_MAX: ERR_MAX,
  ERR_KEY: ERR_KEY,
  enabled: function(){ return enabled; },
  stats: stats,
  events: function(){ return buf.slice(); },
  text: text,
  clear: clear,
  setEnabled: setEnabled,
  record: record,
  nav: function(from, to, token, opt){ record("nav", { from: from, to: to, token: token, opt: opt === undefined ? null : opt }); },
  owner: function(label, token, extra){
    var d = {}, k;
    /* extra 可能携带抛错 getter：拷贝失败降级为空对象，不向外抛。 */
    if(extra) try{ for(k in extra) if(Object.prototype.hasOwnProperty.call(extra, k)) d[k] = extra[k]; }catch(e){ d = {}; console.warn('[fusheng] diag owner extra failed:', e && e.message || e); }
    d.label = label; d.token = token;
    record("owner", d);
  },
  guardDrop: function(tok, now, fn){ record("guard", { tok: tok, now: now, fn: fn || "anonymous" }); },
  stale: function(tok, now){ record("stale", { tok: tok, now: now }); },
  errors: function(){ return errBuf.slice(); },
  errorText: errorText,
  errorStats: function(){ return { n: errBuf.length, max: ERR_MAX, dropped: errDropped, persistFailed: errPersistFailed }; },
  clearErrors: clearErrors,
  recordError: addError
};

bindGlobalErrors();
bind();
if(enabled) record("meta", { msg: "会话开始（缓冲上限 " + MAX + " 条）" });
})();
