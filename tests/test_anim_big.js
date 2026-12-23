/* 动效审计 §4.3 大改 1/2/3 回归（2026-12-12）
 *   大改1: 沉浸栏视觉滑出 + 同任务占位补偿（UI审计P1-1替代离散display过渡）；
 *          位置采样器可停可续；回到底部按钮的几何读取并入 rAF。
 *   大改2: 滚动期间毛玻璃降级（bars-scrolling）+ 精准 will-change；减动效全量降级。
 *   大改3: 路由退场只读影像（clone + 摘 id + inert + aria-hidden），同页不重播、
 *          快速连点可取消、聊天页不做影像、影像与旧页像素对齐（含滚动与 view 内边距）。
 * 说明：UI审计P1-1保留display同步切换契约，删除离散过渡和事件/定时补偿。
 * 下面行为测试继续守住真实顶部/底部padding数值，而不是只检查关键词。
 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { APP_FILES } = require("./lib_appsrc.js");
const picker = fs.readFileSync(path.join(WWW, "js/app_picker.js"), "utf8");
const core = fs.readFileSync(path.join(WWW, "js/app_core.js"), "utf8");
const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
const motion = fs.readFileSync(path.join(WWW, "rp/motion.js"), "utf8");

let pass = 0, fail = 0;
const t = (n, c, extra) => { if (c) pass++; else { fail++; console.log("FAIL:", n, extra === undefined ? "" : extra); } };

/* ---------------- 大改1: 源码契约 ---------------- */
t("大改1: 采样器可停（clearInterval + 复位单例标志）",
  /function stopBarSampler\(\)\{[\s\S]*?clearInterval\(window\.__barSamplerId\)[\s\S]*?__barSamplerOn = false/.test(picker));
t("大改1: 采样 tick 在离开聊天时自停（不再只清 __barSampledST）",
  /__barSampledST = null; stopBarSampler\(\); return;/.test(picker));
t("大改1: exitChat / exitChatTo 都停采样器",
  /window\.exitChat = \(\)=>\{[\s\S]*?stopBarSampler\(\)/.test(picker) &&
  /window\.exitChatTo = \(n\)=>\{[^}]*stopBarSampler\(\)/.test(picker));
t("大改1: setNav 离开聊天页兜底停采样器",
  /previousNav === "chat" && n !== "chat"[\s\S]{0,120}__barSamplerStop/.test(core));
t("大改1: 回到底部按钮几何读取并入 rAF（同一帧最多一次）",
  /__tbRaf/.test(picker) && /if\(__tbRaf\) return;/.test(picker) && /requestAnimationFrame\(tick\)/.test(picker));
t("大改1: 补偿同任务完成不依赖transitionend",
  /function __immPadSync\(log, update\)/.test(picker) && !/addEventListener\("transitionend", fn\)/.test(picker));
t("大改1: 同步占位暂停锚定并强制布局",
  /cls\.add\("noanchor"\)/.test(picker) && /void log\.offsetHeight/.test(picker));
t("大改1: 先量高度再改 display（顺序不可反）",
  picker.indexOf("__immPadMeasure(allBars)") < picker.indexOf("bars.forEach(el=>{ el.style.display"));
t("大改1: 不使用离散支持判断来延后补偿",
  !/__discreteBars\(\) && fadeMs > 0/.test(picker) && /__immPadSync\(logEl, function\(\)/.test(picker));

/* CSS覆盖：每个栏位仍接线，但过渡只动视觉，不动display。 */
const unified = (() => {
  const i = css.indexOf("body.chatmode .chathead,");
  if (i < 0) return "";
  const j = css.indexOf("}", i);
  return css.slice(i, j + 1);
})();
["body.chatmode .chathead", "body.chatmode #simbar", "body.chatmode #scenbar",
 "body.chatmode #wsbar", "body.chatmode .chatbar", "body.chatmode #ctxbar",
 "body.chatmode #chatsearch", "body.chatmode #sw_chead", "body.chatmode #sw_quick"].forEach(sel => {
  t("大改1 CSS 覆盖 " + sel, unified.indexOf(sel) >= 0);
});
t("大改1 CSS: 统一视觉过渡乘倍率且不动display",
  /transition:transform calc\(var\(--dur-micro\) \* var\(--anim-mult,1\)\)/.test(unified) && !/allow-discrete/.test(unified));
t("大改1 CSS: 沉浸态栏位 transform/opacity 视觉滑出（不靠 JS 布局数学）",
  /body\.chatmode\.immersive \.chathead\{ opacity:0; transform:translateY\(-105%\)/.test(css) &&
  /body\.chatmode\.immersive \.chatbar\{ opacity:0; transform:translateY\(110%\)/.test(css));
t("大改1 CSS: immstrip 保持挂载，只切 opacity + translateY(8px)",
  /\.immstrip\{ display:none; opacity:0; transform:translateY\(8px\)/.test(css) &&
  /body\.chatmode\.immersive \.immstrip\.away\{ opacity:0; pointer-events:none; transform:translateY\(8px\)/.test(css));
t("大改1 CSS: 沉浸 #chatlog 用 --imm-pad-* 补偿，未落地时保持基态",
  /body\.chatmode\.immersive #chatlog\{[\s\S]*?--imm-pad-top/.test(css) &&
  /body\.chatmode\.immersive #chatlog:not\(\.imm-padded\)\{[\s\S]*?--imm-pad-top/.test(css) &&
  /padding-bottom:calc\(env\(safe-area-inset-bottom\) \+ var\(--imm-pad-bottom,var\(--chatbar-fixed-h,116px\)\)\)/.test(css));
t("大改1: motion.js 暴露 motionDuration 供按真实时长兜底", /global\.motionDuration = duration/.test(motion));

/* ---------------- 大改1: 行为（stub DOM） ---------------- */
function mkClassList() {
  const s = new Set();
  return {
    add(...a) { a.forEach(x => s.add(x)); },
    remove(...a) { a.forEach(x => s.delete(x)); },
    toggle(c, on) { if (on === undefined) { s.has(c) ? s.delete(c) : s.add(c); } else { on ? s.add(c) : s.delete(c); } return s.has(c); },
    contains(c) { return s.has(c); },
  };
}
function mkEl() {
  const listeners = {};
  return {
    innerHTML: "", textContent: "", value: "", checked: false,
    classList: mkClassList(), dataset: {}, style: {},
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
    removeEventListener() {},
    __fire(type) { (listeners[type] || []).slice().forEach(fn => { try { fn({ target: this, touches: [], changedTouches: [], stopPropagation() {}, preventDefault() {} }); } catch (e) {} }); },
    querySelector() { return null; }, querySelectorAll() { return []; },
    appendChild() {}, remove() {}, setAttribute() {}, getAttribute() { return null; }, removeAttribute() {},
    closest() { return null; }, scrollTo() {}, focus() {}, click() {},
    getBoundingClientRect() { return { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 }; },
  };
}
const els = {};
const ls = (function () { const m = {}; return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; }, key: i => Object.keys(m)[i] || null, get length() { return Object.keys(m).length; } }; })();
let intervalFn = null, cleared = 0, barObserver = null;
const document = {
  hidden: false, body: mkEl(), activeElement: null,
  getElementById: id => els[id] || (els[id] = mkEl()),
  querySelector: sel => {
    if (sel === ".chatbar") return els["__chatbar"] || (els["__chatbar"] = mkEl());
    const mm = String(sel).match(/^#([\w-]+)$/);
    return mm ? (els[mm[1]] || (els[mm[1]] = mkEl())) : null;
  },
  querySelectorAll: () => [], createElement: () => mkEl(), addEventListener() {},
};
const ctx = {
  getComputedStyle: () => ({paddingBottom:"10px"}),
  ResizeObserver: class { constructor(cb) { this.cb = cb; barObserver = this; } observe() {} disconnect() {} },
  localStorage: ls, document, console: { log() {}, warn() {}, error() {}, info() {} },
  alert() {}, confirm() { return true; }, prompt() { return null; },
  setTimeout: () => 0, clearTimeout() {},
  setInterval: fn => { intervalFn = fn; return 7; }, clearInterval: () => { cleared++; },
  requestAnimationFrame: fn => { fn(); return 1; }, cancelAnimationFrame() {},
  fetch: () => Promise.reject(new Error("no net")), scrollTo() {}, devicePixelRatio: 2,
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
  "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
  "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js", ...APP_FILES(WWW)]) {
  vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
}
const run = code => vm.runInContext(code, ctx);

/* 给各栏位一个真实流高度；log 用可读写 setProperty 的 style */
const head = mkEl(), sim = mkEl(), ctxbar = mkEl(), scen = mkEl(), ws = mkEl(), bar = mkEl(), log = mkEl();
head.getBoundingClientRect = () => ({ height: 48 });
sim.getBoundingClientRect = () => ({ height: 42 });
bar.getBoundingClientRect = () => ({ height: 96 });
scen.getBoundingClientRect = () => ({ height: 30 });
const vars = {};
log.style = { setProperty(k, v) { vars[k] = v; }, removeProperty(k) { delete vars[k]; } };
els["chathead"] = head; els["simbar"] = sim; els["ctxbar"] = ctxbar; els["scenbar"] = scen;
els["wsbar"] = ws; els["__chatbar"] = bar; els["chatlog"] = log;
scen.id = "scenbar"; sim.id = "simbar"; bar.classList.add("chatbar");
bar.isConnected = true;
run("attachHeadHide()");
/* fixed 底栏不在文档流名单里；RO 实测96px而非无RO时116px兜底。 */
barObserver.cb([{target:bar, borderBoxSize:[{blockSize:96}]}]);
t("大改1 行为: attach 后采样器启动", run("window.__barSamplerOn") === true && typeof intervalFn === "function");
run("window.__setHeadHidden(true)");
/* 顶部 = chathead 48 + simbar 42 = 90；底部 = chatbar 96 + scenbar 30 = 126 */
t("大改1 行为: 藏栏同帧写入顶部补偿（48+42=90px）", vars["--imm-pad-top"] === "90px", vars["--imm-pad-top"]);
t("大改1 行为: 藏栏同帧写入底部补偿（96+30=126px）", vars["--imm-pad-bottom"] === "126px", vars["--imm-pad-bottom"]);
t("大改1 行为: 补偿落地加 imm-padded 类", log.classList.contains("imm-padded"));
run("window.__setHeadHidden(false)");
t("大改1 行为: 呼出清除补偿变量", !("--imm-pad-top" in vars) && !("--imm-pad-bottom" in vars));
t("大改1 行为: 呼出摘 imm-padded", !log.classList.contains("imm-padded"));
/* 采样器自停：body 不再有 chatmode 时 tick 自己停 */
document.body.classList.remove("chatmode");
run("__barSamplerTick()");
t("大改1 行为: 离开聊天后采样 tick 自停并 clearInterval", run("window.__barSamplerOn") === false && cleared >= 1);

/* ---------------- 大改2 ---------------- */
t("大改2: 滚动挂 bars-scrolling、停稳 650ms 摘除",
  /bodyCls\.add\("bars-scrolling"\)/.test(picker) && /__awayT = setTimeout\(\(\)=>\{[\s\S]*?bodyCls\.remove\("bars-scrolling"\)/.test(picker));
t("大改2: 呼出栏位时清 bars-scrolling（不留降级残态）",
  /barsVisible && document\.body && document\.body\.classList\) document\.body\.classList\.remove\("bars-scrolling"\)/.test(picker));
t("大改2: 切页清 bars-scrolling", /document\.body\.classList\.remove\("bars-scrolling"\)/.test(core));
t("大改2 CSS: 滚动期间顶/底栏/细条 backdrop-filter 降级",
  /body\.chatmode\.bars-scrolling \.chathead,[\s\S]*?backdrop-filter:none/.test(css));
t("大改2 CSS: 降级底为半透明纸面（不是纯透明）",
  /body\.chatmode\.bars-scrolling #simbar\.simbar,[\s\S]{0,80}?background:color-mix/.test(css) &&
  /body\.chatmode\.bars-scrolling \.chatbar\{ background:var\(--barbg-bar/.test(css));
t("大改2 CSS: simbar/scenbar 降级选择器带 .simbar/.scenbar（压过 ui42 的 #id.class 规则）",
  /body\.chatmode\.bars-scrolling #simbar\.simbar/.test(css) &&
  /body\.chatmode\.bars-scrolling #scenbar\.scenbar/.test(css));
t("大改2 CSS: will-change 只给滚动中的栏位（不常驻）",
  /body\.chatmode\.bars-scrolling \.chathead,[\s\S]*?will-change:transform/.test(css) &&
  !/\.bglayer\{[^}]*will-change/.test(css));
t("大改2 CSS: 系统 reduce 下聊天栏毛玻璃直接降级",
  /@media \(prefers-reduced-motion:reduce\)\{[\s\S]*?body\.chatmode \.chathead, body\.chatmode #simbar\.simbar,[\s\S]*?backdrop-filter:none/.test(css));

/* ---------------- 大改3 ---------------- */
t("大改3: 退场影像是只读快照（aria-hidden + inert + 摘 id）",
  /g\.setAttribute\("aria-hidden", "true"\)/.test(core) && /g\.inert = true/.test(core) &&
  /querySelectorAll\("\[id\]"\)\.forEach\(n=>n\.removeAttribute\("id"\)\)/.test(core));
t("大改3: 影像 pointer-events:none，且层级低于常驻底栏（不盖住导航）",
  /pointer-events:none;z-index:calc\(var\(--z-nav\) - 1\)/.test(core));
t("大改3: 只认影像自身 transitionend，克隆子树冒泡不提前移除", /if\(e\.target === g\) done\(\)/.test(core));
t("大改3: 用 cloneNode 复制，不用 innerHTML（不新增 XSS 面）",
  /cloneNode\(true\)/.test(core) && core.slice(core.indexOf("function __pageGhost"), core.indexOf("window.__pageGhost = __pageGhost")).indexOf("innerHTML") < 0);
t("大改3: 聊天页两个方向都不做影像（chatbg/内部滚动交回 inkin）",
  /if\(from === "chat" \|\| to === "chat"\) return;/.test(core));
t("大改3: 减动效 / still 不生成影像",
  /prefers-reduced-motion: reduce\)"\)\.matches\) return;/.test(core) && /data-motion"\) === "still"\) return;/.test(core));
t("大改3: 同页刷新不重播（previousNav !== n 才生成）",
  /if\(previousNav !== n && !__swipeSwap\) __pageGhost\(previousNav, n\);/.test(core));
t("大改3: 左右滑换页跳过影像（位移由手势层负责，避免两套动画抢 #view）",
  /const __swipeSwap = !!\(opt && opt\.navSwipe\);/.test(core) &&
  /if\(previousNav !== n && !__swipeSwap\)\{ Array\.from\(view\.children/.test(core));
t("大改3: 影像复制 view 的计算内边距（否则整页上移一个 padding）",
  /getComputedStyle\(view\)/.test(core) && /padding:" \+ padCss/.test(core));
t("大改3: 不再叠加 scrollY 位移（rect.top 已含滚动，重复补偿会错位）",
  core.indexOf("translateY(\" + (-sy)") < 0 && core.indexOf("translateY(\" + (-sy) +") < 0);
t("大改3: 快速连点先取消上一张影像", /function __pageGhostCancel\(\)\{[\s\S]*?__pageGhostSeq\+\+/.test(core) &&
  /__pageGhostCancel\(\);\s*\n\s*const rect = view\.getBoundingClientRect/.test(core));
t("大改3 CSS: 影像 contain:strict + 子节点不吃指针",
  /\.page-ghost\{ contain:strict; \}/.test(css) && /\.page-ghost \*\{ pointer-events:none !important; \}/.test(css));

/* 大改3 行为：抽出影像函数，用最小 DOM 跑一遍 */
{
  function cEl(tag) {
    const el = {
      tagName: (tag || "div").toUpperCase(), children: [], attrs: {}, className: "", id: "", removed: false,
      style: { cssText: "", setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
      classList: mkClassList(),
      setAttribute(k, v) { this.attrs[k] = String(v); }, getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; }, removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); c.parentNode = this; return c; },
      remove() { this.removed = true; if (this.parentNode) { const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); } },
      addEventListener(type, fn) { this._end = fn; }, removeEventListener() {},
      querySelectorAll(sel) {
        if (sel === "*") { const out = []; const walk = n => { (n.children || []).forEach(c => { out.push(c); walk(c); }); }; walk(this); return out; }
        if (sel !== "[id]") return [];
        const out = []; const walk = n => { if (n._idNodes) out.push.apply(out, n._idNodes); (n.children || []).forEach(walk); }; walk(this); return out;
      },
      cloneNode() { const c = cEl(this.tagName); c._idNodes = this._idNodes; return c; },
      getBoundingClientRect() { return { left: 0, top: 80.5, width: 360, height: 720 }; },
      isConnected: true,
    };
    return el;
  }
  const body = cEl("body");
  const view = cEl("main");
  const idNode = { removed: false, removeAttribute() { this.removed = true; } };
  const childA = cEl("div"); childA._idNodes = [idNode];
  const childB = cEl("div");
  view.children = [childA, childB];
  const doc = {
    body, documentElement: { getAttribute: () => null },
    createElement: t => cEl(t),
    getElementById: () => null,
  };
  let rafFn = null, timerFn = null;
  const win = {
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame: fn => { rafFn = fn; return 1; },
  };
  const start = core.indexOf("const __PAGE_ORDER");
  const end = core.indexOf("window.__pageGhostCancel = __pageGhostCancel;") + "window.__pageGhostCancel = __pageGhostCancel;".length;
  const src = core.slice(start, end);
  const g = { document: doc, window: win, getComputedStyle: () => ({ paddingTop: "14px", paddingRight: "14px", paddingBottom: "90px", paddingLeft: "14px" }), setTimeout: (fn) => { timerFn = fn; return 1; }, clearTimeout() {}, console: { warn() {} } };
  vm.createContext(g);
  g.__view = view;
  vm.runInContext("var view = __view;\n" + src + "\n__pageGhost('product','me');", g, { filename: "app_core_ghost.js" });
  const ghost = body.children.find(x => x.className === "page-ghost");
  t("大改3 行为: 生成 fixed 只读影像并挂到 body", !!ghost && ghost.attrs["aria-hidden"] === "true" && ghost.inert === true);
  t("大改3 行为: 影像定位用 view 视口矩形（top=80.5）", !!ghost && ghost.style.cssText.indexOf("top:80.5px") >= 0);
  const inner = ghost && ghost.children[0];
  t("大改3 行为: 内层复制 view 内边距（14/14/90/14）", !!inner && inner.style.cssText.indexOf("padding:14px 14px 90px 14px") >= 0);
  t("大改3 行为: 内层不叠加 scrollY 位移", !!inner && inner.style.cssText.indexOf("translateY") < 0);
  t("大改3 行为: 克隆子节点且摘掉 id", !!inner && inner.children.length === 2 && idNode.removed === true);
  /* 快速连点：第二次生成会先移除第一张 */
  vm.runInContext("__pageGhost('product','me');", g);
  t("大改3 行为: 连续切页只保留一张影像", body.children.filter(x => x.className === "page-ghost").length === 1);
  /* 兜底定时器结束后移除 */
  if (timerFn) timerFn();
  t("大改3 行为: 过渡结束/兜底后影像移除", body.children.filter(x => x.className === "page-ghost").length === 0);
  /* 聊天页不生成 */
  vm.runInContext("__pageGhost('chat','me');", g);
  t("大改3 行为: 聊天页不生成影像", body.children.filter(x => x.className === "page-ghost").length === 0);
  /* 重源页（>160 节点）不生成影像；轻页仍生成 */
  const heavy = cEl("main");
  heavy.children = Array.from({ length: 161 }, () => cEl("div"));
  g.__heavy = heavy;
  vm.runInContext("view = __heavy; __pageGhost('product','me');", g);
  t("大改3 行为: >160 节点重源页不生成影像", body.children.filter(x => x.className === "page-ghost").length === 0);
  vm.runInContext("view = __view; __pageGhost('product','me');", g);
  t("大改3 行为: ≤160 节点轻页仍生成影像", body.children.filter(x => x.className === "page-ghost").length === 1);
  if (timerFn) timerFn();
}

console.log(`anim_big: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
