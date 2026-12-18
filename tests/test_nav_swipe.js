/* 左右滑切换底栏（js/app_navswipe.js）纯逻辑守卫：
 *   - 相邻底栏页顺序与边界；
 *   - 松手判定：距离阈值 / 轻扫速度 / 抖动方向；
 *   - 只在四栏根页接管（聊天会话、书籍页、子页、阅读器等放行）；
 *   - 页内横滑容器 / touch-action 横向 / data-navswipe=off 不接管；
 *   - 设置项即时开关。
 * 手势链路与真实浏览器行为由 e2e/nav-swipe.mjs 覆盖。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync(path.join("assets", "www")) ? path.join("assets", "www") : "www";

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

function classList(initial) {
  const set = new Set(initial || []);
  return {
    add: (c) => set.add(c),
    remove: (c) => set.delete(c),
    contains: (c) => set.has(c),
    toggle: (c, on) => (on === undefined ? (set.has(c) ? set.delete(c) : set.add(c)) : (on ? set.add(c) : set.delete(c))),
    _set: set,
  };
}

const ls = new Map();
const ctx = {
  localStorage: {
    getItem: (k) => (ls.has(k) ? ls.get(k) : null),
    setItem: (k, v) => ls.set(k, String(v)),
    removeItem: (k) => ls.delete(k),
  },
  console: { log() {}, warn() {}, error() {} },
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout: (id) => clearTimeout(id),
  requestAnimationFrame: (fn) => setTimeout(fn, 0),
  innerWidth: 360,
  performance: { now: () => Date.now() },
};
ctx.window = ctx;
ctx.globalThis = ctx;

const viewEl = { nodeType: 1, tagName: "MAIN", parentElement: null, scrollWidth: 360, clientWidth: 360, style: {}, contains: () => true };
const body = { classList: classList() };
const tabs = { classList: classList(["hidden"]) };
const listeners = [];
const els = { view: viewEl, tabs };
const document = {
  body,
  documentElement: { getAttribute: () => null },
  addEventListener: (type, fn, opt) => listeners.push({ type, fn, opt }),
  getElementById: (id) => els[id] || (els[id] = { nodeType: 1, classList: classList(), scrollWidth: 0, clientWidth: 0 }),
  querySelector: () => null,
  querySelectorAll: () => [],
  createElement: () => ({ nodeType: 1, style: {}, classList: classList(), appendChild() {}, setAttribute() {}, getAttribute: () => null }),
};
ctx.document = document;
ctx.view = viewEl;
ctx.NAV = "product";

const styleMap = new Map();
ctx.getComputedStyle = (el) => styleMap.get(el) || { overflowX: "visible", touchAction: "auto" };
function styled(el, style) {
  styleMap.set(el, Object.assign({ overflowX: "visible", touchAction: "auto" }, style));
  return el;
}
function node(opts = {}) {
  return Object.assign({
    nodeType: 1, tagName: "DIV", parentElement: viewEl, scrollWidth: 0, clientWidth: 0,
    getAttribute: () => null, matches: () => false,
  }, opts);
}

vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(WWW, "js", "app_navswipe.js"), "utf8"), ctx, { filename: "js/app_navswipe.js" });
const N = ctx.NAVSWIPE;
t("注册 window.NAVSWIPE 测试钩子", !!N);
t("默认开启（未写 localStorage）", N.enabled() === true);
t("注册 4 个触摸监听（start/move/end/cancel）", listeners.length === 4
  && ["touchstart", "touchmove", "touchend", "touchcancel"].every((x) => listeners.some((l) => l.type === x)),
  listeners.map((l) => l.type));
t("touchmove 可 preventDefault（非 passive）", listeners.find((l) => l.type === "touchmove").opt.passive === false);

/* ---------- 底栏顺序 ---------- */
t("底栏顺序 = 书架 · 聊天 · 同修 · 创作 · 我的", N.TABS.join(",") === "product,chat,study,create,me", N.TABS);
t("右邻：书架→聊天", N.adjacent("product", 1) === "chat");
t("右邻：聊天→同修", N.adjacent("chat", 1) === "study");
t("右邻：同修→创作", N.adjacent("study", 1) === "create");
t("右邻：创作→我的", N.adjacent("create", 1) === "me");
t("右邻边界：我的没有下一栏", N.adjacent("me", 1) === null);
t("左邻：我的→创作", N.adjacent("me", -1) === "create");
t("左邻：同修→聊天", N.adjacent("study", -1) === "chat");
t("左邻：聊天→书架", N.adjacent("chat", -1) === "product");
t("左邻边界：书架没有上一栏", N.adjacent("product", -1) === null);
t("子路由不参与：settings", N.adjacent("settings", 1) === null);

/* ---------- 松手判定 ---------- */
const W = 360;
t("位移 0 → 不切", N.decide(0, 0, W) === 0);
t("慢滑 30px → 不切（阈值内）", N.decide(-30, -0.1, W) === 0);
t("慢滑 80px → 切下一栏", N.decide(-80, -0.1, W) === 1);
t("右滑 80px → 切上一栏", N.decide(80, 0.1, W) === -1);
t("快速轻扫 30px（1.5px/ms）→ 切", N.decide(-30, -1.5, W) === 1);
t("快速轻扫但位移 < 24px → 不切（防点按误判）", N.decide(-20, -2.0, W) === 0);
t("松手速度反向 → 只按距离判（30px 不切）", N.decide(-30, 1.2, W) === 0);
t("松手速度反向但距离够 → 仍切", N.decide(-90, 1.2, W) === 1);
t("宽度 412：70px 未达 18% 阈值 → 不切", N.decide(-70, -0.1, 412) === 0);
t("宽度 412：80px 达阈值 → 切", N.decide(-80, -0.1, 412) === 1);
t("宽度 320：60px 达阈值（下限 57.6）→ 切", N.decide(-60, -0.1, 320) === 1);

/* ---------- 是否根页 ---------- */
function rootState({ nav = "product", cls = [], back = null, tabsHidden = true } = {}) {
  ctx.NAV = nav;
  body.classList = classList(cls);
  tabs.classList = classList(tabsHidden ? ["hidden"] : []);
  if (back) ctx.__backAction = back;
  else delete ctx.__backAction;
}
rootState();
t("书架根页可接管", N.isRootPage() === true);
rootState({ nav: "chat" });
t("聊天选人页可接管", N.isRootPage() === true);
rootState({ nav: "create" });
t("创作根页可接管", N.isRootPage() === true);
rootState({ nav: "me" });
t("我的根页可接管", N.isRootPage() === true);
rootState({ nav: "settings" });
t("设置子路由不接管", N.isRootPage() === false);
rootState({ nav: "distill", cls: ["nav-sub"] });
t("蒸馏子路由不接管", N.isRootPage() === false);
rootState({ nav: "chat", cls: ["chatmode"] });
t("聊天会话（chatmode）不接管", N.isRootPage() === false);
rootState({ nav: "product", cls: ["readermode"] });
t("阅读器不接管", N.isRootPage() === false);
rootState({ nav: "product", back: () => {} });
t("有子页返回动作不接管", N.isRootPage() === false);
rootState({ nav: "product", tabsHidden: false });
t("书籍页（#tabs 可见）不接管", N.isRootPage() === false);
rootState();

/* ---------- 横滑容器 / 交互元素放行 ---------- */
t("普通元素可接管", N.blockedTarget(node()) === false);
t("data-navswipe=off 放行", N.blockedTarget(node({ getAttribute: (k) => (k === "data-navswipe" ? "off" : null) })) === true);
t("input 放行", N.blockedTarget(node({ tagName: "INPUT", matches: () => true })) === true);
const rail = node({ parentElement: viewEl, scrollWidth: 600, clientWidth: 300 });
styled(rail, { overflowX: "auto" });
const chip = node({ parentElement: rail });
t("祖先横滑容器放行（轨道内起手）", N.blockedTarget(chip) === true);
const noOverflow = node({ parentElement: viewEl });
styled(noOverflow, { overflowX: "auto", scrollWidth: 300, clientWidth: 300 });
t("overflow-x:auto 但内容不宽 → 可接管", N.blockedTarget(noOverflow) === false);
const panX = node({ parentElement: viewEl });
styled(panX, { touchAction: "pan-x" });
t("touch-action:pan-x 放行", N.blockedTarget(panX) === true);
const noTouch = node({ parentElement: viewEl });
styled(noTouch, { touchAction: "none" });
t("touch-action:none 放行", N.blockedTarget(noTouch) === true);
const panY = node({ parentElement: viewEl });
styled(panY, { touchAction: "pan-y" });
t("touch-action:pan-y 仍可横向接管", N.blockedTarget(panY) === false);

/* ---------- 配置 ---------- */
N.setEnabled(false);
t("关闭后 enabled()=false 且落盘", N.enabled() === false && ls.get("nd_nav_swipe_v1") === "0");
N.setEnabled(true);
t("重新开启", N.enabled() === true && ls.get("nd_nav_swipe_v1") === "1");
ls.set("nd_nav_swipe_v1", "0");
t("只认字符串 0 为关闭，其它值（如 1/空）均开启", N.enabled() === false);
ls.set("nd_nav_swipe_v1", "true");
t("历史/异常值不误关", N.enabled() === true);

/* ---------- 手势链路：直接驱动 document 级 touch 监听（监听表已在顶部收集） ---------- */
const navCalls = [];
ctx.setNav = function(n){ navCalls.push(n); ctx.NAV = n; viewEl.childNodes = { length: (viewEl.childNodes.length || 0) + 1 }; };
const vEvents = [];
viewEl.addEventListener = (type, fn) => vEvents.push({ type, fn });
viewEl.removeEventListener = (type, fn) => { const i = vEvents.findIndex((v) => v.type === type && v.fn === fn); if (i >= 0) vEvents.splice(i, 1); };
viewEl.isConnected = true;
viewEl.childNodes = { length: 0 };
function fireDoc(type, ev){ listeners.filter((l) => l.type === type).forEach((l) => l.fn(ev)); }
function touchEvt(x, y, opts){
  return Object.assign({
    touches: [{ clientX: x, clientY: y }], target: node(), cancelable: true, prevented: false,
    preventDefault(){ this.prevented = true; },
  }, opts || {});
}
function endEvt(remaining){ return { touches: remaining || [], changedTouches: [] }; }
const tick = () => new Promise((r) => setTimeout(r, 0));
async function settle(n){ for (let i = 0; i < (n || 8); i++) await tick(); }
function resetGesture(){
  N.reset();
  navCalls.length = 0; vEvents.length = 0;
  viewEl.style = {}; viewEl.childNodes = { length: 0 };
  body.classList = classList();
  rootState();
}

(async function gestureChain(){
  /* 验证锁 1：跟手-切页全链路 + 监听/样式归零（旧代码应过，防后续改动破坏） */
  resetGesture();
  fireDoc("touchstart", touchEvt(320, 400));
  const mvA = touchEvt(180, 402);
  fireDoc("touchmove", mvA);
  t("链路:横滑主导后锁定", !!(N.state() && N.state().locked === true), N.state());
  t("链路:锁定时 preventDefault 拦原生滚动", mvA.prevented === true);
  t("链路:锁定时 body 挂 nav-swiping", body.classList.contains("nav-swiping") === true);
  fireDoc("touchend", endEvt([]));
  t("链路:动画中不收新手势(animating 闸)", N.state() === null);
  fireDoc("touchstart", touchEvt(300, 400));
  t("链路:动画中 touchstart 不接管", N.state() === null);
  await settle(8);
  t("链路:setNav(chat) 被调且只调一次", navCalls.join(",") === "chat", navCalls);
  t("链路:transform/transition 复位", viewEl.style.transform === "" && viewEl.style.transition === "", viewEl.style);
  t("链路:无 transitionend 监听残留", vEvents.length === 0, vEvents.map((e) => e.type));
  t("链路:nav-swiping 类摘除", body.classList.contains("nav-swiping") === false);

  /* 验证锁 2：斜向/纵向主导放行 */
  resetGesture();
  fireDoc("touchstart", touchEvt(300, 400));
  fireDoc("touchmove", touchEvt(290, 430));
  t("链路:斜纵向手势放行不锁定", N.state() === null, N.state());
  await settle(3);

  /* F1 修复：多指场景——指A已锁定横滑，指B按下后指A抬起（touchend 时尚有手指按住），
   * 这不是手势结束，不得切页；旧代码 onTouchEnd 不接 event，直接 commit → 本断言红。 */
  resetGesture();
  fireDoc("touchstart", touchEvt(320, 400));
  fireDoc("touchmove", touchEvt(180, 402));
  t("F1前提:已锁定", !!(N.state() && N.state().locked === true), N.state());
  fireDoc("touchstart", { touches: [{ clientX: 260, clientY: 300 }, { clientX: 180, clientY: 402 }], target: node(), cancelable: true, preventDefault(){} });
  fireDoc("touchend", endEvt([{ clientX: 260, clientY: 300 }]));
  await settle(8);
  t("F1:仍有手指按住时 touchend 不切页", navCalls.length === 0, navCalls);
  t("F1:中断后手势作废且位移归零", N.state() === null && (viewEl.style.transform === "" || viewEl.style.transform === "translate3d(0,0,0)"), { s: N.state(), tr: viewEl.style.transform });
  t("F1:中断后可重新起手(animating 已释放)", (() => { fireDoc("touchstart", touchEvt(320, 400)); const ok = !!N.state(); fireDoc("touchcancel", {}); return ok === true && N.state() === null; })());

  /* F2 修复：已锁定手势进行中再来一次 touchstart（WebView 丢 touchend 后重新起手），
   * 旧代码直接覆盖 G，旧手势已 applyMove 的 transform 无人复位 → 永久残留。断言旧码红。 */
  resetGesture();
  fireDoc("touchstart", touchEvt(300, 400));
  fireDoc("touchmove", touchEvt(200, 401));
  t("F2前提:已锁定且位移已施加", viewEl.style.transform === "translate3d(-100px,0,0)", viewEl.style.transform);
  fireDoc("touchstart", touchEvt(320, 500));
  t("F2:新手势接管后旧位移被复位", viewEl.style.transform === "translate3d(0,0,0)" || viewEl.style.transform === "", viewEl.style.transform);
  t("F2:回弹期间不收新手势(防竞态,含本指)", N.state() === null, N.state());
  await settle(8);
  t("F2:收尾后无残留且不切页", viewEl.style.transform === "" && navCalls.length === 0, viewEl.style);
  fireDoc("touchstart", touchEvt(320, 500));
  t("F2:回弹结束后重新可滑", !!(N.state() && N.state().locked === false), N.state());
  fireDoc("touchcancel", {});

  /* F3 修复：锁定后、松手前的一瞬异步切页/开子页（点了行内链接、弹层路由）。
   * onTouchMove 有 isRootPage 复查而 onTouchEnd 没有 → 旧码 commit 会把用户
   * 刚进入的子页顶掉。断言旧码红。 */
  resetGesture();
  fireDoc("touchstart", touchEvt(320, 400));
  fireDoc("touchmove", touchEvt(180, 402));
  t("F3前提:已锁定且位移已施加", !!(N.state() && N.state().locked === true) && viewEl.style.transform === "translate3d(-140px,0,0)", { s: N.state(), tr: viewEl.style.transform });
  rootState({ nav: "product", back: () => {} }); /* 松手前子页返回动作出现=已进子页 */
  fireDoc("touchend", endEvt([]));
  await settle(8);
  t("F3:松手瞬间已非根页则不切页", navCalls.length === 0, navCalls);
  t("F3:松手后位移复位无残留", viewEl.style.transform === "" && vEvents.length === 0, { tr: viewEl.style.transform, ev: vEvents.map((e) => e.type) });
  rootState();
  fireDoc("touchstart", touchEvt(320, 400));
  t("F3:复位后可重新起手", !!(N.state() && N.state().locked === false), N.state());
  fireDoc("touchcancel", {});

  /* F4 修复：samples 只在 touchmove 推进（模块 :298），快速位移后按住 1s 再松手，
   * 旧码 velocity 仍报旧高速 → decide 判 fast 误切页（用户已犹豫反悔）。用假时钟取证。 */
  resetGesture();
  const realPerf = ctx.performance;
  let ft = 1000;
  ctx.performance = { now: () => ft };
  fireDoc("touchstart", touchEvt(300, 400));
  ft = 1050;
  fireDoc("touchmove", touchEvt(270, 400)); /* dx=-30 / 50ms → vx=-0.6，够 fast 的料 */
  t("F4前提:已锁定且位移30px(未达距离阈值)", !!(N.state() && N.state().locked === true && N.state().dx === -30), N.state());
  ft = 2000; /* 按住 950ms */
  fireDoc("touchend", endEvt([]));
  await settle(8);
  t("F4:快速位移后按住再松手 → 不切页", navCalls.length === 0, navCalls);
  t("F4:按住松手后位移复位", viewEl.style.transform === "", viewEl.style.transform);
  /* 反例防过修：快速轻扫立刻松手仍须切页 */
  resetGesture();
  ft = 3000;
  fireDoc("touchstart", touchEvt(320, 400));
  ft = 3040;
  fireDoc("touchmove", touchEvt(260, 400)); /* dx=-60 / 40ms → vx=-1.5 */
  ft = 3050;
  fireDoc("touchend", endEvt([]));
  await settle(8);
  t("F4:快速轻扫立即松手仍切页", navCalls.join(",") === "chat", navCalls);
  ctx.performance = realPerf;

  /* V1 验证锁（非修复）：动画在飞时外部切页 —— app_core.js:211 契约规定
   * 非 navSwipe 的 setNav 会调 NAVSWIPE.cancel()，epoch 必须让在飞滑动作废。 */
  resetGesture();
  fireDoc("touchstart", touchEvt(320, 400));
  fireDoc("touchmove", touchEvt(180, 402));
  fireDoc("touchend", endEvt([]));
  t("V1前提:进入滑出动画(未换页)", navCalls.length === 0 && viewEl.style.transform.indexOf("translate3d(-") === 0, { nav: navCalls, tr: viewEl.style.transform });
  N.cancel(); /* 模拟外部 setNav 顶过来的 cancel */
  await settle(8);
  t("V1:cancel 后旧滑动不再补刀换页", navCalls.length === 0, navCalls);
  t("V1:cancel 后样式与监听干净", viewEl.style.transform === "" && viewEl.style.transition === "" && vEvents.length === 0, viewEl.style);
  fireDoc("touchstart", touchEvt(320, 400));
  t("V1:cancel 后新手势可接管(animating 已释放)", !!(N.state() && N.state().locked === false), N.state());
  fireDoc("touchcancel", {});

  console.log(`nav_swipe: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();

