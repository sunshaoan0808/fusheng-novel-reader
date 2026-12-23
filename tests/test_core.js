/* app_core.js 打磨回归：导航诊断隔离、蒸馏懒加载迟到回调守卫、坏数据启动、失败渲染。 */
"use strict";
const fs = require("fs"), vm = require("vm");
const src = fs.readFileSync("www/js/app_core.js", "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n, extra === undefined ? "" : JSON.stringify(extra))); };

function mkEl(id) {
  const attrs = {};
  const cls = new Set();
  return {
    id, textContent: "", innerHTML: "", children: [], style: {}, attrs,
    classList: {
      add(...a){ a.forEach(x => cls.add(x)); },
      remove(...a){ a.forEach(x => cls.delete(x)); },
      toggle(x, on){ if(on === undefined) on = !cls.has(x); on ? cls.add(x) : cls.delete(x); return on; },
      contains(x){ return cls.has(x); }
    },
    setAttribute(k, v){ attrs[k] = String(v); },
    removeAttribute(k){ delete attrs[k]; },
    getAttribute(k){ return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    querySelectorAll(){ return []; },
    addEventListener(){},
    cloneNode(){ return mkEl(this.id); },
    remove(){ this.removed = true; },
    appendChild(c){ this.children.push(c); return c; },
    getBoundingClientRect(){ return { left: 0, top: 0, width: 360, height: 640 }; }
  };
}

function makeCtx(opts) {
  opts = opts || {};
  const els = { "#view": mkEl("view"), "#title": mkEl("title"), "#sub": mkEl("sub"), "#tabs": mkEl("tabs"), "#mainnav": mkEl("mainnav") };
  const ctx = {
    console: { log(){}, warn(){}, error(){} },
    Promise, setTimeout, clearTimeout, Date, Math, JSON, String, Number, Object, Array, RegExp, Error, parseInt, parseFloat, isNaN,
    document: {
      body: mkEl("body"),
      documentElement: mkEl("html"),
      querySelector: s => els[s] || null,
      getElementById: id => id === "drawer" ? null : null,
      createElement: tag => mkEl(tag),
    },
    window: null,
    __DATA__: { index: [] },
    scrollTo(){},
    showMe(){ els["#view"].innerHTML = "ME"; },
    showHomeRoute(){ ctx.__homeCalled = (ctx.__homeCalled || 0) + 1; },
    showCreateHub(){ els["#view"].innerHTML = "CREATE"; },
    DISTILL_UI: { calls: 0, show(){ ctx.DISTILL_UI.calls++; els["#view"].innerHTML = "DISTILL"; } },
    RP_LAZY: { ensureGroup: () => Promise.resolve() },
  };
  Object.assign(ctx, opts);
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx, { filename: "app_core.js" });
  ctx.__els = els;
  return ctx;
}

function deferred() {
  let resolve, reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}
const tick = () => new Promise(r => setImmediate(r));
const unhandled = [];
process.on("unhandledRejection", e => unhandled.push(e));

(async () => {
  /* 1. 诊断钩子抛异常不得打断导航/守卫 */
  {
    const boom = () => { throw new Error("diag boom"); };
    const ctx = makeCtx({ RP_DIAG: { stale: boom, guardDrop: boom, nav: boom, owner: boom } });
    let threw = null;
    try { vm.runInContext("setNav('me')", ctx); } catch (e) { threw = e; }
    t("RP_DIAG 抛错时 setNav 不崩且完成路由", threw === null && vm.runInContext("NAV", ctx) === "me", { threw: threw && threw.message });
    let staleThrew = null, staleRet = null;
    try { staleRet = vm.runInContext("__navStale(-999)", ctx); } catch (e) { staleThrew = e; }
    t("RP_DIAG.stale 抛错时 __navStale 仍返回布尔", staleThrew === null && staleRet === true, { staleThrew: staleThrew && staleThrew.message, staleRet });
    let guardThrew = null, guardRan = false;
    try {
      vm.runInContext("var __g = __navGuard(function(){ __guardRan = true; });", ctx);
      vm.runInContext("setNav('create')", ctx);
      vm.runInContext("__g();", ctx);
      guardRan = !!ctx.__guardRan;
    } catch (e) { guardThrew = e; }
    t("RP_DIAG.guardDrop 抛错时迟到回调仍被静默丢弃", guardThrew === null && guardRan === false, { guardThrew: guardThrew && guardThrew.message, guardRan });
  }

  /* 2. 蒸馏懒加载：迟到 reject 不得覆盖用户后来点的页 */
  {
    const d = deferred();
    const ctx = makeCtx({ DISTILL_UI: undefined, RP_LAZY: { ensureGroup: () => d.promise } });
    vm.runInContext("setNav('distill')", ctx);
    t("蒸馏首屏显示加载中", /正在加载蒸馏模块/.test(ctx.__els["#view"].innerHTML));
    vm.runInContext("setNav('me')", ctx);
    d.reject(); /* 无 reason，且本测试未注入 escH */
    await tick(); await tick();
    t("迟到 reject 不覆盖当前页且不抛未处理异常", ctx.__els["#view"].innerHTML === "ME" && unhandled.length === 0,
      { html: ctx.__els["#view"].innerHTML, unhandled: unhandled.length });
  }

  /* 2b. 失败渲染安全（异步单独断言） */
  {
    const d = deferred();
    const ctx = makeCtx({ DISTILL_UI: undefined, RP_LAZY: { ensureGroup: () => d.promise } });
    const before = unhandled.length;
    vm.runInContext("setNav('distill')", ctx);
    d.reject();
    await tick(); await tick();
    t("仍在蒸馏页时失败能安全渲染错误（空 reason/无 escH）",
      /蒸馏模块加载失败/.test(ctx.__els["#view"].innerHTML) && unhandled.length === before,
      { html: ctx.__els["#view"].innerHTML, bad: unhandled.length - before });
  }

  /* 3. 蒸馏懒加载：旧 Promise 迟到 resolve 不得触发重复 show（代次守卫） */
  {
    const d1 = deferred(), d2 = deferred();
    let n = 0, calls = 0;
    const ctx = makeCtx({ DISTILL_UI: undefined, RP_LAZY: { ensureGroup: () => (++n === 1 ? d1.promise : d2.promise) } });
    vm.runInContext("setNav('distill')", ctx);
    vm.runInContext("setNav('me')", ctx);
    vm.runInContext("setNav('distill')", ctx);
    ctx.DISTILL_UI = { show(){ calls++; } };
    d1.resolve();
    await tick(); await tick();
    t("旧导航代次的蒸馏 resolve 不触发过期 show", calls === 0, { calls });
    d2.resolve();
    await tick(); await tick();
    t("当前导航代次的蒸馏 resolve 正常 show", calls === 1, { calls });
  }

  /* 4. 启动坏数据：__DATA__.index 非数组按「数据未生成」处理，不进入首页渲染 */
  {
    const ctx = makeCtx({ __DATA__: { index: "oops" } });
    let threw = null;
    try { vm.runInContext("boot()", ctx); } catch (e) { threw = e; }
    t("index 非数组时 boot 不崩且显示数据未生成", threw === null && /数据未生成/.test(ctx.__els["#view"].innerHTML) && !ctx.__homeCalled,
      { threw: threw && threw.message, html: ctx.__els["#view"].innerHTML, home: ctx.__homeCalled });
  }

  console.log(`core: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
