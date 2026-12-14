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

console.log(`nav_swipe: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
