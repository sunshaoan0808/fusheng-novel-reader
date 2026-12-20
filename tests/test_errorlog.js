/* 全局异常兜底与诊断落盘（WB-ERR-01 / 第四波第21条）：
 *   - 默认开启，不依赖触摸诊断开关；window error + unhandledrejection 都记录；
 *   - 持久化到 localStorage（最近 50 条），刷新后仍可读取/导出，含时间/路由/build/stack；
 *   - 存储满时记录失败不拖垮页面，内存记录与导出仍可用；
 *   - 导出文本含同步 throw 与 Promise.reject 两条及堆栈。
 * 假 window/document 在 vm 里跑 app_diag.js。 */
"use strict";
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync(path.join("assets", "www")) ? path.join("assets", "www") : "www";
let pass = 0, fail = 0;
const t = (name, cond, extra) => {
  cond ? pass++ : (fail++, console.log(`FAIL: ${name}${extra === undefined ? "" : " " + JSON.stringify(extra)}`));
};

function makeEl(tag) {
  const attrs = {};
  return {
    nodeType: 1, tagName: String(tag || "DIV").toUpperCase(), id: "",
    textContent: "", innerHTML: "", style: {}, _attrs: attrs,
    classList: { add() {}, remove() {}, contains: () => false },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k); },
    closest() { return null; },
    addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; },
    appendChild() {},
  };
}

function boot(sharedStore, opts) {
  opts = opts || {};
  const store = sharedStore || new Map();
  const winListeners = {}, docListeners = {};
  const els = {};
  const document = {
    readyState: "complete",
    documentElement: makeEl("html"), body: makeEl("body"),
    addEventListener: (type, fn) => { (docListeners[type] = docListeners[type] || []).push(fn); },
    getElementById: (id) => els[id] || null,
    elementFromPoint: () => null,
    querySelector: () => null, querySelectorAll: () => [],
    createElement: (tag) => makeEl(tag),
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    Date, JSON, Math, String, Number, Object, Array, isNaN, parseInt, parseFloat, RegExp, Error, Promise,
    localStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => {
        if (opts.throwOn === k) throw new Error("QuotaExceededError");
        store.set(k, String(v));
      },
      removeItem: (k) => store.delete(k),
    },
    document,
    navigator: {},
    scrollTo() {},
    NAV: "chat",
    esc: (s) => String(s == null ? "" : s),
    icon: () => "",
    __BUILD_INFO__: { vname: "1.41", commit: "abc1234" },
    titleEl: makeEl("h1"), subEl: makeEl("div"), view: makeEl("div"),
    toasts: [], downloads: [], copies: [],
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  ctx.addEventListener = (type, fn) => { (winListeners[type] = winListeners[type] || []).push(fn); };
  ctx.copyText = (txt, msg) => { ctx.copies.push(txt); if (msg) ctx.toasts.push(msg); };
  ctx.downloadTxt = (name, txt) => { ctx.downloads.push({ name, txt }); };
  ctx.rpToast = (m) => ctx.toasts.push(m);
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(WWW, "js", "app_diag.js"), "utf8"), ctx, { filename: "js/app_diag.js" });
  return {
    ctx, D: ctx.RP_DIAG, store, els, winListeners, docListeners,
    fireWin: (type, ev) => (winListeners[type] || []).forEach((fn) => fn(ev)),
  };
}

/* ---------- 1. 默认记录（不依赖触摸诊断开关）+ 两类异常 + 持久化 ---------- */
{
  const shared = new Map();
  const b = boot(shared);
  t("E1 触摸诊断仍默认关", b.D.enabled() === false);
  t("E2 暴露错误日志 API", typeof b.D.errors === "function" && typeof b.D.errorText === "function" && typeof b.D.clearErrors === "function");
  t("E3 默认注册 window error/unhandledrejection 监听", (b.winListeners.error || []).length === 1 && (b.winListeners.unhandledrejection || []).length === 1,
    Object.keys(b.winListeners));

  let syncErr = null;
  try { throw new Error("sync boom"); } catch (e) { syncErr = e; }
  b.fireWin("error", { message: syncErr.message, error: syncErr, filename: "js/app_core.js", lineno: 42, colno: 7 });
  const rejErr = new Error("promise boom");
  b.fireWin("unhandledrejection", { reason: rejErr });

  const errs = b.D.errors();
  t("E4 记录同步异常和 Promise 拒绝两条", errs.length === 2, errs);
  t("E5 两条类型/消息区分正确", errs[0].kind === "error" && errs[0].message === "sync boom"
    && errs[1].kind === "rejection" && errs[1].message === "promise boom");
  t("E6 含堆栈/来源/路由/build/时间", /sync boom/.test(errs[0].stack) && errs[0].source === "js/app_core.js"
    && errs[0].line === 42 && errs[0].col === 7 && errs[0].route === "chat"
    && errs[0].build === "1.41/abc1234" && typeof errs[0].t === "number" && errs[0].t > 0, errs[0]);
  t("E7 持久化写入 localStorage", shared.has("nd_err_log_v1") && JSON.parse(shared.get("nd_err_log_v1")).length === 2);

  /* 导出：文本含两条与堆栈，导出文件走 downloadTxt */
  const txt = b.D.errorText();
  t("E8 导出文本含两条记录与堆栈", txt.indexOf("sync boom") >= 0 && txt.indexOf("promise boom") >= 0
    && txt.indexOf("Error: sync boom") >= 0 && /nd_err_log_v1|最近错误|全局异常/.test(txt));
  if (typeof b.ctx.errLogExport === "function") {
    b.ctx.errLogExport();
    t("E9 导出按钮文件包含两条异常和堆栈", b.ctx.downloads.length === 1
      && b.ctx.downloads[0].txt.indexOf("sync boom") >= 0
      && b.ctx.downloads[0].txt.indexOf("promise boom") >= 0
      && /at /.test(b.ctx.downloads[0].txt));
  } else {
    t("E9 导出按钮文件包含两条异常和堆栈", false);
  }

  /* 刷新后仍能读到（新 context 重载模块） */
  const b2 = boot(shared);
  t("E10 刷新重载后仍读到两条记录及堆栈", b2.D.errors().length === 2
    && b2.D.errors()[0].message === "sync boom" && /at /.test(b2.D.errors()[1].stack));
  b2.ctx.errLogClear();
  const b3 = boot(shared);
  t("E11 清空后落盘也清掉，重载为 0", b3.D.errors().length === 0);
}

/* ---------- 2. 环形上限 50 ---------- */
{
  const b = boot(new Map());
  for (let i = 0; i < 60; i++) {
    const err = new Error("e" + i);
    err.stack = "Error: e" + i + "\n    at file.js:1:1";
    b.fireWin("error", { message: "e" + i, error: err });
  }
  const es = b.D.errors();
  t("E12 最近 50 条封顶并淘汰最旧", es.length === 50 && es[0].message === "e10" && es[49].message === "e59",
    { n: es.length, first: es[0] && es[0].message, last: es[49] && es[49].message });
  t("E13 丢弃计数可见", b.D.errorStats().dropped === 10, b.D.errorStats());
}

/* ---------- 3. 存储满自保 + 异常 reason 健壮 ---------- */
{
  const b = boot(new Map(), { throwOn: "nd_err_log_v1" });
  let threw = null;
  try {
    b.fireWin("error", { message: "quota boom", error: new Error("quota boom") });
    const cyc = {}; cyc.self = cyc;
    b.fireWin("unhandledrejection", { reason: cyc });
    b.fireWin("unhandledrejection", { reason: null });
  } catch (e) { threw = e; }
  t("E14 localStorage 写失败不拖垮页面/不抛错", threw === null, threw && threw.message);
  t("E15 写失败时内存仍留记录且导出可用", b.D.errors().length === 3
    && b.D.errorText().indexOf("quota boom") >= 0 && b.D.errorStats().persistFailed === true);
  t("E16 循环引用/null 的 rejection reason 不崩且可读", b.D.errors()[1].message.length > 0 && b.D.errors()[2].message.length > 0);

  /* 坏 JSON 启动不崩 */
  const bad = new Map([["nd_err_log_v1", "{not json"]]);
  let bootThrew = null;
  try { boot(bad); } catch (e) { bootThrew = e; }
  t("E17 坏 JSON 持久化数据不影响启动", bootThrew === null);
}

/* ---------- 4. 设置页入口 + 源码接线 ---------- */
{
  const b = boot(new Map());
  b.fireWin("error", { message: "card boom", error: new Error("card boom") });
  const card = b.ctx.errSettingsCardHTML ? b.ctx.errSettingsCardHTML() : "";
  t("E18 顶层错误卡显示条数并有查看/导出入口", card.indexOf("最近错误") >= 0 && card.indexOf("1") >= 0
    && /showErrLog|errLogExport/.test(card), card.slice(0, 120));
  t("E19 旧触摸诊断卡仍在（不回归）", typeof b.ctx.diagSettingsCardHTML === "function");
  const src = fs.readFileSync(path.join(WWW, "js", "app_diag.js"), "utf8");
  const app = fs.readFileSync(path.join(WWW, "app.js"), "utf8");
  t("E20 app_diag 注册全局监听且不依赖 enabled", src.indexOf('addEventListener("error"') >= 0
    && src.indexOf('addEventListener("unhandledrejection"') >= 0);
  t("E21 设置页顶层接线错误卡", app.indexOf("errSettingsCardHTML()") >= 0);
}

console.log(`test_errorlog: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
