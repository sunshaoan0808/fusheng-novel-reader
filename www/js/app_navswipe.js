/* 浮生 · app 分段 30：底栏左右滑切换（2026-12-14）
 *
 * 在主页面内容区左右滑，切到相邻底栏页（顺序同底栏：书架 · 聊天 · 同修 · 创作 · 我的）。
 * 只接管「从 #view 内起手、主轴明确为横向」的手势：跟手位移、松手按距离/速度判定；
 * 纵向滚动、页内横滑轨道（卡片行 / 底栏自身）、聊天页与子页一律放行，不抢手势。
 *
 * 边界（为什么不是全局监听）：
 *  - 起手点必须在 #view 内：底栏/顶栏/抽屉/模态都挂在 #view 外，天然不参与；
 *  - 起手点祖先里有真正可横滑的容器（overflow-x:auto/scroll 且内容更宽）或
 *    touch-action 已声明横向/禁用，直接放行，交给原生横滑；
 *  - 只认四个底栏根页：NAV 必须是四栏之一，且没有子页返回动作、不在 chatmode/
 *    readermode/studymode、#tabs 不可见（书籍页）、不是蒸馏/穿越/写卡子路由；
 *  - 聊天会话（chatmode）、阅读器、设置里的子页等因此不会触发。
 *
 * 配置：localStorage nd_nav_swipe_v1，"0" 关闭，其余（含未设置）开启。
 * 「我的 · 设置 · 外观」有同名开关，改完即时生效。
 * 调试：window.NAVSWIPE（纯判定函数的测试钩子，见 tests/test_nav_swipe.js）。 */
(function(root){
"use strict";
var doc = root.document;
if(!doc) return;

var TABS = ["product", "chat", "study", "create", "me"];
var KEY = "nd_nav_swipe_v1";
var SLOP = 10;             /* 主轴锁定阈值 px：小于它不判方向 */
var DIST_RATIO = 0.18;     /* 距离阈值：屏宽占比 */
var DIST_MIN = 44;         /* 距离阈值下限 px（小屏也够用） */
var FLICK_MIN = 24;        /* 轻扫最小位移 px：再短按点按处理 */
var FLICK_VELOCITY = 0.55; /* 轻扫速度阈值 px/ms */
var OUT_MS = 170;          /* 松手后旧页滑出时长 */
var IN_MS = 210;           /* 新页滑入时长 */
var SNAP_MS = 160;         /* 未过阈值回弹时长 */

function now(){ return (root.performance && root.performance.now) ? root.performance.now() : Date.now(); }
function noop(){}
function raf(fn){
  if(typeof root.requestAnimationFrame === "function") return root.requestAnimationFrame(fn);
  return root.setTimeout(fn, 16);
}
function lsGet(k){
  try{ return root.localStorage ? root.localStorage.getItem(k) : null; }catch(e){ return null; }
}
function lsSet(k, v){
  try{ if(root.localStorage) root.localStorage.setItem(k, v); }catch(e){ /* 隐私模式等，忽略 */ }
}
function enabled(){ return lsGet(KEY) !== "0"; }
function getView(){
  try{ if(typeof view !== "undefined" && view) return view; }catch(e){ /* 测试环境无全局 view */ }
  return doc.getElementById("view");
}
function getNav(){
  try{ if(typeof NAV !== "undefined") return NAV; }catch(e){ /* 测试环境无全局 NAV */ }
  return "";
}
function adjacent(nav, dir){
  var i = TABS.indexOf(nav);
  if(i < 0) return null;
  var j = i + (dir > 0 ? 1 : -1);
  return (j >= 0 && j < TABS.length) ? TABS[j] : null;
}

/* 松手判定：返回 -1（切到左邻）/ 0（不切）/ 1（切到右邻）。
 * dx 为手指水平位移（左滑为负），vx 为 px/ms。距离够、或短距离但速度够，
 * 都算切换；速度方向与位移方向相反时只按距离判，避免松手抖一下误切。 */
function decide(dx, vx, width){
  var absDx = Math.abs(dx), absV = Math.abs(vx);
  if(absDx < SLOP) return 0;
  var dir = dx < 0 ? 1 : -1;
  var dist = Math.max(DIST_MIN, (Number(width) || 360) * DIST_RATIO);
  var fast = absDx >= FLICK_MIN && absV >= FLICK_VELOCITY && (vx < 0) === (dx < 0);
  return (absDx >= dist || fast) ? dir : 0;
}

function bodyHas(cls){
  var b = doc.body;
  return !!(b && b.classList && b.classList.contains(cls));
}
function isRootPage(){
  if(TABS.indexOf(getNav()) < 0) return false;
  if(bodyHas("chatmode") || bodyHas("readermode") || bodyHas("studymode") || bodyHas("nav-sub")) return false;
  /* 子页都有返回动作；主根页（书架/选人/创作/我的）会把它置 null。 */
  try{ if(typeof __backAction === "function") return false; }catch(e){ /* 未声明 */ }
  var tb = doc.getElementById("tabs");
  if(tb && tb.classList && !tb.classList.contains("hidden")) return false; /* 书籍页 */
  return true;
}

/* 起手点是否属于「页内横滑容器 / 明确不想让导航抢的手势」。 */
function blockedTarget(el){
  if(!el || el.nodeType !== 1) return true;
  var stop = getView();
  var n = el;
  while(n && n.nodeType === 1){
    try{
      if(n.getAttribute && n.getAttribute("data-navswipe") === "off") return true;
      if(n.matches && n.matches("input,textarea,select,option,summary,video,audio,[contenteditable]:not([contenteditable='false'])")) return true;
    }catch(e){ /* matches 不可用 */ }
    var cs = null;
    try{ cs = root.getComputedStyle ? root.getComputedStyle(n) : null; }catch(e){ /* 测试环境 */ }
    if(cs){
      var ta = cs.touchAction || cs.webkitTouchAction || "";
      if(ta === "none" || /(^|\s)pan-x(\s|$)/.test(ta)) return true;
      var ox = cs.overflowX || "";
      if((ox === "auto" || ox === "scroll" || ox === "overlay") && n.scrollWidth > n.clientWidth + 1) return true;
    }
    if(n === stop) break;
    n = n.parentElement;
  }
  return false;
}

function reducedMotion(){
  try{
    if(root.matchMedia && root.matchMedia("(prefers-reduced-motion: reduce)").matches) return true;
  }catch(e){ /* 无 matchMedia */ }
  try{ return doc.documentElement && doc.documentElement.getAttribute("data-motion") === "still"; }catch(e){ return false; }
}

var G = null;             /* 当前手势 */
var animating = false;    /* 松手动画/切换期间不再接管新手势 */
var epoch = 0;            /* 动画代次：外部 setNav / 重置会让在飞的滑动回调自行作废 */

function cancel(){
  epoch++;
  clearGesture();
  animating = false;
  var v = getView();
  if(v) clearView(v);
}
function stale(my){ return my !== epoch; }

function clearView(v){
  v.style.transition = "";
  v.style.transform = "";
  v.style.willChange = "";
}

function applyMove(dx){
  var v = getView();
  if(!v) return;
  v.style.willChange = "transform";
  v.style.transition = "none";
  v.style.transform = "translate3d(" + dx + "px,0,0)";
}

function snapBack(){
  var v = getView();
  if(!v){ G = null; return; }
  if(reducedMotion()){
    G = null; animating = false; clearView(v); return;
  }
  var my = epoch;
  animating = true;
  v.style.transition = "transform " + SNAP_MS + "ms cubic-bezier(.22,.61,.36,1)";
  v.style.transform = "translate3d(0,0,0)";
  var done = false;
  var fin = function(){
    if(done) return; done = true;
    v.removeEventListener("transitionend", onEnd);
    clearTimeout(timer);
    if(stale(my)) return;
    clearView(v);
    animating = false;
  };
  var onEnd = function(e){ if(e && e.target !== v) return; fin(); };
  v.addEventListener("transitionend", onEnd);
  var timer = setTimeout(fin, SNAP_MS + 90);
}

function swapIn(target, dir, width, my){
  var v = getView();
  if(!v){ animating = false; return; }
  var beforeFirst = v.firstElementChild;
  var beforeCount = v.childNodes.length;
  var revealed = false;
  var mo = null, fb = null;

  function reveal(){
    if(revealed) return; revealed = true;
    if(mo){ try{ mo.disconnect(); }catch(e){ /* already gone */ } mo = null; }
    clearTimeout(fb);
    if(stale(my)) return;
    if(v.isConnected === false){ animating = false; return; }
    if(reducedMotion()){
      clearView(v);
      animating = false;
      return;
    }
    /* 新页先从手势来向的一侧出现，再滑回原位。 */
    v.style.transition = "none";
    v.style.transform = "translate3d(" + (dir * width) + "px,0,0)";
    raf(function(){
      if(stale(my)) return;
      v.style.transition = "transform " + IN_MS + "ms cubic-bezier(.22,.61,.36,1)";
      v.style.transform = "translate3d(0,0,0)";
      var done = false;
      var fin = function(){
        if(done) return; done = true;
        v.removeEventListener("transitionend", onEnd);
        clearTimeout(timer);
        if(stale(my)) return;
        clearView(v);
        animating = false;
      };
      var onEnd = function(e){ if(e && e.target !== v) return; fin(); };
      v.addEventListener("transitionend", onEnd);
      var timer = setTimeout(fin, IN_MS + 90);
    });
  }

  if(typeof root.MutationObserver === "function"){
    mo = new root.MutationObserver(reveal);
    mo.observe(v, { childList: true });
  }
  /* 旧页已滑出屏幕；换页时跳过路由退场影像（本段自己负责位移）。 */
  try{
    setNav(target, { navSwipe: true });
  }catch(e){
    if(mo){ try{ mo.disconnect(); }catch(_e){ noop(); } }
    clearView(v);
    animating = false;
    return;
  }
  if(v.firstElementChild !== beforeFirst || v.childNodes.length !== beforeCount) raf(reveal);
  else fb = setTimeout(reveal, 1500); /* 聊天等异步页兜底：最迟 1.5s 归位 */
}

function commit(g, dir, target, width){
  var v = getView();
  if(!v){ G = null; animating = false; return; }
  if(reducedMotion()){
    clearView(v);
    try{ setNav(target, { navSwipe: true }); }catch(e){ /* 保持在原页 */ }
    animating = false;
    return;
  }
  var my = epoch;
  animating = true;
  v.style.transition = "transform " + OUT_MS + "ms cubic-bezier(.4,0,.2,1)";
  v.style.transform = "translate3d(" + (-dir * width) + "px,0,0)";
  var fired = false;
  var go = function(){
    if(fired) return; fired = true;
    v.removeEventListener("transitionend", onEnd);
    clearTimeout(timer);
    if(stale(my)) return;
    swapIn(target, dir, width, my);
  };
  var onEnd = function(e){ if(e && e.target !== v) return; go(); };
  v.addEventListener("transitionend", onEnd);
  var timer = setTimeout(go, OUT_MS + 90);
}

function clearGesture(){
  try{ if(doc.body && doc.body.classList) doc.body.classList.remove("nav-swiping"); }catch(e){ /* 无 body */ }
  G = null;
}

function onTouchStart(e){
  if(animating || !enabled()) return;
  /* 上一个手势还没等到 touchend/cancel（WebView 丢事件、系统弹层抽走手指等）：
   * 直接覆盖 G 会把已施加的 transform 留成孤儿，#view 永久带位移。
   * 保守做法：作废旧手势并回弹，回弹期间不接管新指，抬起重滑即恢复正常。 */
  if(G){
    var wasLocked = G.locked;
    clearGesture();
    if(wasLocked) snapBack();
    return;
  }
  if(!e.touches || e.touches.length !== 1) return;
  var v = getView();
  var t = e.target;
  if(!v || !t) return;
  if(t !== v && !(v.contains && v.contains(t))) return; /* 只接管内容区起手 */
  if(!isRootPage()) return;
  if(blockedTarget(t)) return;
  var p = e.touches[0];
  G = {
    x0: p.clientX, y0: p.clientY, x: p.clientX, y: p.clientY,
    t0: now(), t: now(), locked: false, samples: [{ t: now(), x: p.clientX }]
  };
}

function onTouchMove(e){
  if(!G) return;
  if(!e.touches || e.touches.length !== 1){
    if(e.touches && e.touches.length > 1){
      var wasLocked = G.locked;
      clearGesture();
      if(wasLocked) snapBack();
    }
    return;
  }
  var p = e.touches[0];
  var dx = p.clientX - G.x0, dy = p.clientY - G.y0;
  var t = now();
  G.x = p.clientX; G.y = p.clientY; G.t = t;
  G.samples.push({ t: t, x: p.clientX });
  while(G.samples.length > 2 && t - G.samples[0].t > 120) G.samples.shift();

  if(!G.locked){
    if(Math.abs(dx) < SLOP && Math.abs(dy) < SLOP) return;
    /* 纵向分量接近横向时按滚动处理：竖列表常带一点斜向，不能被横滑接管。 */
    if(Math.abs(dy) * 1.2 >= Math.abs(dx)){ clearGesture(); return; }
    if(!isRootPage()){ clearGesture(); return; }               /* 期间已切页/进子页 */
    G.locked = true;
    try{ if(doc.body && doc.body.classList) doc.body.classList.add("nav-swiping"); }catch(_e){ noop(); }
  }
  if(e.cancelable) e.preventDefault();

  var dir = dx < 0 ? 1 : -1;
  var target = adjacent(getNav(), dir);
  var width = (getView() && getView().clientWidth) || root.innerWidth || 360;
  var move = dx;
  if(!target){
    /* 到头了：橡皮筋阻尼，给出「没有下一页」的反馈。 */
    var max = width * 0.28;
    move = (dx < 0 ? -1 : 1) * Math.min(max, Math.abs(dx) * 0.28);
  } else if(Math.abs(move) > width){
    move = (move < 0 ? -1 : 1) * width;
  }
  applyMove(move);
  G.move = move;
}

function velocity(g, endT){
  if(!g.samples || g.samples.length < 2) return 0;
  var first = g.samples[0], last = g.samples[g.samples.length - 1];
  /* 采样只在 touchmove 追加：末次移动后按住停顿再松手，旧高速不算轻扫。 */
  var tEnd = typeof endT === "number" ? endT : g.t;
  if(tEnd - last.t > 120) return 0;
  var dt = last.t - first.t;
  if(dt <= 0) return 0;
  return (last.x - first.x) / dt;
}

function onTouchEnd(e){
  if(!G) return;
  /* 多指场景：本次 touchend 发生时若还有手指按住（changed 只是其中一指），
   * 这不是横滑手势的结束，作废当前手势并回位，避免误触发切页。
   * 剩余手指若继续滑，需抬起重新起手（保守让位，不跟第二指）。 */
  if(e && e.touches && e.touches.length > 0){
    var wasLocked = G.locked;
    clearGesture();
    if(wasLocked) snapBack();
    return;
  }
  var g = G;
  G = null;
  try{ if(doc.body && doc.body.classList) doc.body.classList.remove("nav-swiping"); }catch(e){ /* 无 body */ }
  if(!g.locked) return;
  var v = getView();
  if(!v){ animating = false; return; }
  /* 锁定后、松手前可能已异步切页/进子页（行内链接、弹层路由）：不能再补刀切页。 */
  if(!isRootPage()){ snapBack(); return; }
  var dx = g.x - g.x0;
  var width = v.clientWidth || root.innerWidth || 360;
  var dir = decide(dx, velocity(g, now()), width);
  var target = dir ? adjacent(getNav(), dir) : null;
  if(target) commit(g, dir, target, width);
  else snapBack();
}

function onTouchCancel(){
  if(!G) return;
  var locked = G.locked;
  clearGesture();
  if(locked) snapBack();
}

function setEnabled(on){
  lsSet(KEY, on ? "1" : "0");
  if(!on) cancel();
}
/* 设置页「外观 · 手势」复选框：渲染完由 app.js 调一次（不在本段载入期碰 DOM）。 */
function bindSettingsCheckbox(){
  var cb = doc.getElementById("r_navswipe");
  if(!cb) return;
  cb.checked = enabled();
  if(cb.addEventListener) cb.addEventListener("change", function(){ setEnabled(!!cb.checked); });
}

function resetAll(){
  cancel();
}

if(doc.addEventListener){
  /* touchstart/touchend 只读，保持 passive；touchmove 必须能 preventDefault 才不滚页。 */
  doc.addEventListener("touchstart", onTouchStart, { passive: true });
  doc.addEventListener("touchmove", onTouchMove, { passive: false });
  doc.addEventListener("touchend", onTouchEnd, { passive: true });
  doc.addEventListener("touchcancel", onTouchCancel, { passive: true });
}

root.NAVSWIPE = {
  TABS: TABS.slice(),
  THRESHOLDS: { SLOP: SLOP, DIST_RATIO: DIST_RATIO, DIST_MIN: DIST_MIN, FLICK_MIN: FLICK_MIN, FLICK_VELOCITY: FLICK_VELOCITY },
  enabled: enabled,
  setEnabled: setEnabled,
  bindSettingsCheckbox: bindSettingsCheckbox,
  adjacent: adjacent,
  decide: decide,
  isRootPage: isRootPage,
  blockedTarget: blockedTarget,
  reset: resetAll,
  cancel: cancel,
  state: function(){ return G ? { locked: !!G.locked, dx: G.x - G.x0, move: G.move || 0 } : null; }
};
})(typeof window !== "undefined" ? window : globalThis);
