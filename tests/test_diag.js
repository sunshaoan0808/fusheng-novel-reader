/* app_diag.js（导航/触摸诊断日志）单测：
 *   - 环形缓冲边界：写满覆盖、导出顺序、dropped 计数；
 *   - 开关持久化与默认关：关时零记录零开销；
 *   - 异常自保：诊断代码不得把异常抛回导航路径（app_core setNav 直接调 RP_DIAG.nav 无 try）；
 *   - 导出可用性：时间戳、click detail、截断标记；
 *   - 触摸取证准确性：多指时 changedTouches；关闭残留 hold。
 * 手势真实链路 e2e 覆盖不了（本模块是纯观测），此处用 vm 假 DOM。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync(path.join("assets", "www")) ? path.join("assets", "www") : "www";

let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : fail++;
  console.log(`${cond ? "ok" : "FAIL"}: ${name}${cond ? "" : " " + JSON.stringify(extra ?? "")}`);
};

/* ---------- 假 DOM ---------- */
function makeEl(tag, attrs) {
  const el = {
    nodeType: 1, tagName: String(tag || "DIV").toUpperCase(), id: "",
    _attrs: attrs || {}, parentNode: null,
    textContent: "", innerHTML: "", style: {},
    classList: { add() {}, remove() {}, contains: () => false },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k) ? this._attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this._attrs, k); },
    closest(sel) {
      // 只支持本模块用到的 "[data-nav],[data-tab]" 与 "button[data-nav]"
      let n = this;
      while(n){
        if(sel.includes("data-nav") && n.hasAttribute("data-nav")) return n;
        if(sel.includes("data-tab") && n.hasAttribute("data-tab")) return n;
        if(sel.startsWith("button") && n.tagName === "BUTTON" && n.hasAttribute("data-nav")) return n;
        n = n.parentNode;
      }
      return null;
    },
    getBoundingClientRect: () => ({ left: 0, top: 700, width: 360, height: 64 }),
    _listeners: {},
    addEventListener(type, fn) { (this._listeners[type] = this._listeners[type] || []).push(fn); },
  };
  return el;
}
function touch(x, y, id) { return { clientX: x, clientY: y, pageX: x, pageY: y + 20, identifier: id }; }
function fire(el, type, ev) {
  (el._listeners[type] || []).forEach((fn) => fn(ev));
}

function boot(initialLS, noMainnav, failAdd) {
  const ls = new Map(Object.entries(initialLS || {}));
  const docEl = makeEl("html");
  const mainnav = noMainnav ? null : makeEl("nav", {});
  const els = mainnav ? { mainnav } : {};
  const docListeners = {}, boundCalls = [];
  const document = {
    readyState: "complete",
    documentElement: docEl,
    body: makeEl("body"),
    addEventListener: (type, fn, opt) => {
      if(failAdd && failAdd(type, opt)) throw new Error("addEvent failed");
      boundCalls.push(type);
      (docListeners[type] = docListeners[type] || []).push(fn);
    },
    getElementById: (id) => els[id] || null,
    elementFromPoint: (x, y) => docEl._hit || docEl,
    createElement: () => makeEl("div"),
    querySelectorAll: () => [],
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    Date, JSON, Math, String, Number, Object, Array, isNaN, parseInt, parseFloat, RegExp, Error,
    localStorage: {
      getItem: (k) => (ls.has(k) ? ls.get(k) : null),
      setItem: (k, v) => ls.set(k, String(v)),
      removeItem: (k) => ls.delete(k),
    },
    document,
    navigator: {},
    setTimeout: (fn, ms) => setTimeout(fn, 0),
    clearTimeout: (id) => clearTimeout(id),
    scrollTo() {},
    NAV: "chat",
    esc: (s) => String(s == null ? "" : s),
    icon: () => "",
    titleEl: makeEl("h1"),
    subEl: makeEl("div"),
    view: makeEl("div"),
    copyCalls: [],
    downloadCalls: [],
    toasts: [],
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.copyText = (txt) => ctx.copyCalls.push(txt);
  ctx.downloadTxt = (name, txt) => ctx.downloadCalls.push({ name, txt });
  ctx.rpToast = (m) => ctx.toasts.push(m);
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "js", "app_diag.js"), "utf8"), ctx, { filename: "js/app_diag.js" });
  return { ctx, D: ctx.RP_DIAG, mainnav, els, ls, docListeners, docEl, boundCalls,
    fireDoc: (type, ev) => (docListeners[type] || []).forEach((fn) => fn(ev)) };
}

/* ---------- 基线验证：缓冲 / 开关 / 持久化 ---------- */
{
  const { ctx, D, ls } = boot();
  t("D1 默认关（无 localStorage 时 enabled=false）", D.enabled() === false);
  t("D2 关时 record 返回 null 且不落缓冲", D.record("meta", { msg: "x" }) === null && D.stats().n === 0);
  t("D3 关时 record 不自作主张持久化", ls.size === 0);
  D.setEnabled(true);
  t("D4 setEnabled(true) 持久化 v1 key", ls.get("nd_diag_log_v1") === "1");
  const meta = D.events().filter((e) => e.type === "meta");
  t("D5 开启即写 meta 标记", meta.length === 1 && /开启/.test(meta[0].msg));
  D.setEnabled(true);
  t("D6 重复开启不重复写 meta", D.events().filter((e) => e.type === "meta").length === 1);
  for(let i = 0; i < 620; i++) D.record("click", { x: i, y: i });
  const st = D.stats();
  t("D7 写满覆盖：缓冲封顶 MAX", st.n === D.MAX && st.dropped === 620 + 1 - D.MAX, st);
  const ev = D.events();
  t("D8 导出顺序：旧→新且序号连续递增", ev[0].i === st.seq - st.n + 1 && ev[st.n - 1].i === st.seq
    && ev[st.n - 1].x === 619 && ev[0].x === 620 - st.n, [ev[0].i, ev[0].x]);
  const txt = D.text();
  t("D9 导出头部含时间戳/丢弃计数", /导出时间: \d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}/.test(txt)
    && new RegExp("累计丢弃 " + st.dropped).test(txt));
  t("D10 行内时间戳格式 HH:MM:SS.mmm", /^\#\d+ \d{2}:\d{2}:\d{2}\.\d{3} /m.test(txt));
  D.setEnabled(false);
  t("D11 关闭持久化为 0 且关后 record 静默", ls.get("nd_diag_log_v1") === "0" && D.record("click", {}) === null);
  D.clear();
  t("D12 clear 清空缓冲与计数", D.stats().n === 0 && D.stats().dropped === 0);
}

/* ---------- 重开恢复 ---------- */
{
  const { D } = boot({ "nd_diag_log_v1": "1" });
  t("D13 刷新后开关状态从 localStorage 恢复为开", D.enabled() === true);
  const m = D.events().filter((e) => e.type === "meta");
  t("D14 恢复开启时写会话开始 meta", m.length === 1 && /会话开始/.test(m[0].msg));
}

/* ---------- 异常自保（setNav 路径无 try，诊断必须自己吞） ---------- */
{
  const { D } = boot();
  D.setEnabled(true);
  let threw = null;
  try {
    D.record("x", { get boom() { throw new Error("getter explodes"); } });
  } catch (e) { threw = e; }
  t("D15 record 对可抛数据自保，不把异常抛回业务路径", threw === null, threw && threw.message);
  let threw2 = null;
  try {
    D.owner("l", 1, { get bad() { throw new Error("extra getter"); } });
  } catch (e) { threw2 = e; }
  t("D16 owner 对 extra 可抛属性自保", threw2 === null, threw2 && threw2.message);
}

/* ---------- 触摸取证准确性 ---------- */
{
  const { D, fireDoc } = boot();
  D.setEnabled(true);
  const t1 = touch(100, 500, 1), t2 = touch(300, 60, 2);
  const target = makeEl("button", { "data-nav": "book" });
  fireDoc("touchstart", { touches: [t1, t2], changedTouches: [t2], target });
  const last = D.events()[D.events().length - 1];
  t("R17 多指 touchstart 记录新手指(changedTouches)而非 touches[0]", last.type === "touchstart" && last.x === 300 && last.y === 60, last && [last.x, last.y]);
}
{
  const { D, mainnav } = boot();
  D.setEnabled(true);
  const f1 = touch(50, 720, 1);
  fire(mainnav, "touchstart", { touches: [f1], changedTouches: [f1], target: mainnav });
  D.setEnabled(false);
  fire(mainnav, "touchend", { touches: [], changedTouches: [f1] }); // 抬起发生在关闭期间, hold 残留
  D.setEnabled(true);
  const f2 = touch(300, 730, 2);
  fire(mainnav, "touchmove", { touches: [f2], changedTouches: [f2] });
  fire(mainnav, "touchend", { touches: [], changedTouches: [f2] });
  const holds = D.events().filter((e) => e.type === "navhold");
  t("R18 关闭期间未完成的旧 hold 不串入重开后的记录(无混指假 navhold)", holds.length === 0, holds[0] && { x0: holds[0].x0, x1: holds[0].x1 });
}

/* ---------- 导出可用性 ---------- */
{
  const { D } = boot();
  D.setEnabled(true);
  D.record("click", { x: 1, y: 2, target: "a", hit: "b", detail: 2, nav: "chat" });
  const ln = D.text().split("\n").find((l) => / click\s/.test(l));
  t("R19 导出 click 行含 detail(记了就不得在导出里消失)", !!ln && /detail=2/.test(ln), ln);
}
{
  const { D, fireDoc } = boot();
  D.setEnabled(true);
  const el = makeEl("button", { "data-nav": "x".repeat(200) });
  fireDoc("touchstart", { touches: [touch(5, 5, 9)], changedTouches: [touch(5, 5, 9)], target: el });
  const last = D.events()[D.events().length - 1];
  t("R20 单条尺寸有界：desc 长属性值截断并带省略号", typeof last.target === "string" && last.target.length <= 130 && /\u2026$/.test(last.target), last.target && last.target.length);
}

/* ---------- mainnav 晚到补绑 ---------- */
{
  const { D, els } = boot(null, true);
  D.setEnabled(true);
  const nav = makeEl("nav", {});
  els.mainnav = nav;      // 底栏在模块加载后才出现/重建
  D.setEnabled(false);
  D.setEnabled(true);     // 重开应补扫并绑定底栏
  const f = touch(40, 720, 1);
  const btn = makeEl("button", { "data-nav": "world" }); btn.parentNode = nav;
  fire(nav, "touchstart", { touches: [f], changedTouches: [f], target: btn });
  const f2 = touch(80, 730, 1);
  fire(nav, "touchmove", { touches: [f2], changedTouches: [f2] });
  fire(nav, "touchend", { touches: [], changedTouches: [f2] });
  const holds = D.events().filter((e) => e.type === "navhold");
  t("R21 加载时 #mainnav 不存在, 重开后补绑(长按取证不静默失明)", holds.length === 1, holds.length);
}

/* ---------- 导出字段完整性 / 监听泄漏锁定 ---------- */
{
  const { D, fireDoc } = boot();
  D.setEnabled(true);
  fireDoc("touchstart", { touches: [touch(100, 500, 1)], changedTouches: [touch(100, 500, 1)], target: makeEl("div", {}) });
  const ln = D.text().split("\n").find((l) => /^#\d+ \d{2}:\d{2}:\d{2}\.\d{3} touchstart/.test(l));
  t("R22 导出 touch 行含 page 坐标(记了就不得在导出里消失)", !!ln && /page=\(100,520\)/.test(ln), ln);
}
{
  /* 锁定断言：反复开关不得在同一个 #mainnav 上叠加长按监听（基线代码也绿，防未来回归）。 */
  const { D, mainnav } = boot();
  for(let i = 0; i < 3; i++){ D.setEnabled(true); D.setEnabled(false); }
  D.setEnabled(true);
  const nTs = (mainnav._listeners.touchstart || []).length;
  const nTe = (mainnav._listeners.touchend || []).length;
  t("R23 重复开关不在同一底栏上叠加监听(无长按重复记录源)", nTs === 1 && nTe === 1, { nTs, nTe });
}

/* ---------- 导出字段缺失/touchcancel/循环 opt/绑定回退 打磨 ---------- */
{
  const { D, fireDoc } = boot();
  D.setEnabled(true);
  fireDoc("click", { clientX: 100, clientY: 200, pageX: 100, pageY: 260, detail: 1, target: makeEl("button", {}) });
  const ln = D.text().split("\n").find((l) => / click\s/.test(l));
  t("R24 click 导出含真实 page 坐标(pageX,pageY)", !!ln && /page=\(100,260\)/.test(ln), ln);
  D.record("click", { x: 1, y: 2, target: "a", hit: "b", detail: 2, nav: "chat" });
  const ln2 = D.text().split("\n").filter((l) => / click\s/.test(l)).pop();
  t("R25 click 缺 page 字段时导出不出现 page=(undefined,undefined)", !!ln2 && !/undefined/.test(ln2), ln2);
}
{
  const { D, mainnav } = boot();
  D.setEnabled(true);
  const f1 = touch(10, 720, 1);
  fire(mainnav, "touchstart", { touches: [f1], changedTouches: [f1], target: mainnav });
  fire(mainnav, "touchcancel", { touches: [], changedTouches: [f1] });
  const ln = D.text().split("\n").find((l) => / navhold\s/.test(l));
  t("R26 touchcancel 的 navhold 导出含 cancelled 且不泄漏 undefined 字段", !!ln && /cancelled/.test(ln) && !/undefined/.test(ln), ln);
}
{
  const { D } = boot();
  D.setEnabled(true);
  const cyclic = {}; cyclic.self = cyclic;
  D.nav("chat", "world", 7, cyclic);
  let threw = null;
  try { D.text(); } catch(e) { threw = e; }
  const ln = D.text().split("\n").find((l) => / nav\s/.test(l));
  t("R27 nav 的 opt 循环引用不拖垮整行导出(from/to 仍在)", threw === null && !!ln && /chat → world/.test(ln) && !/格式化失败/.test(ln), [threw && threw.message, ln]);
}
{
  let failed = false;
  const { D, boundCalls } = boot(null, true, (type, opt) => {
    if(type === "touchend" && opt !== true && !failed){ failed = true; return true; }
    return false;
  });
  D.setEnabled(true);
  const cnt = (ty) => boundCalls.filter((x) => x === ty).length;
  t("R28 监听 options 抛错回退时每个文档事件仍恰好绑定 1 次(不重复叠加)", cnt("touchstart") === 1 && cnt("touchend") === 1 && cnt("click") === 1, boundCalls);
}

console.log(`\n[test_diag] pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
