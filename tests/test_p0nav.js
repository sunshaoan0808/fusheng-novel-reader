/* p0nav：返回键分层关闭 body 级弹层 + setNav 收口弹层 + 预览走路由 */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const ROOT = path.resolve(__dirname, "..");
const coreSrc = fs.readFileSync(path.join(ROOT, "www/js/app_core.js"), "utf8");

function mkClassList(init) {
  const set = new Set(String(init || "").split(/\s+/).filter(Boolean));
  return {
    add(c) { set.add(c); },
    remove(...cs) { cs.forEach(c => set.delete(c)); },
    toggle(c, f) { if (f === undefined) f = !set.has(c); if (f) set.add(c); else set.delete(c); return f; },
    contains(c) { return set.has(c); }
  };
}
function mkDom() {
  const els = {};
  const all = [];
  function mkEl(id, cls) {
    const el = { id, classList: mkClassList(cls), children: [], attributes: {},
      setAttribute(k, v) { this.attributes[k] = String(v); }, removeAttribute(k) { delete this.attributes[k]; },
      hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attributes, k); },
      remove() { this._removed = true; } };
    if (id) els[id] = el;
    all.push(el);
    return el;
  }
  const doc = {
    body: { classList: mkClassList(""), appendChild() {} },
    documentElement: { getAttribute() { return null; } },
    querySelector(sel) { return mkEl(sel); },
    querySelectorAll(sel) {
      if (sel === ".motion-modal.on") return all.filter(e => e.classList.contains("motion-modal") && e.classList.contains("on"));
      return [];
    },
    getElementById(id) { return els[id] || null; },
    createElement() { return mkEl(); }
  };
  const mainnav = mkEl("mainnav");
  mainnav.querySelectorAll = () => [];
  const tabs = mkEl("tabs"); tabs.classList.add("hidden");
  return { doc, els, all, mkEl, mainnav, tabs };
}
function loadCore() {
  const dom = mkDom();
  const view = { innerHTML: "", children: [], classList: mkClassList(), querySelectorAll: () => [] };
  const titleEl = { textContent: "" }, subEl = { textContent: "" };
  const calls = {};
  const spy = name => (...a) => { (calls[name] = calls[name] || []).push(a); };
  const ctx = {
    console, setTimeout, clearTimeout,
    document: dom.doc, window: {}, nav: {},
    view, titleEl, subEl, tabs: dom.tabs, mainnav: dom.mainnav,
    INDEX: [], RUN: null, TAB: "chars", CHAT: { name: null, mode: "single" },
    toggleDrawer: spy("toggleDrawer"), msgSheet: spy("msgSheet"), openSheet: spy("openSheet"),
    closeChatModelPicker: spy("closeChatModelPicker"), quickCfgClose: spy("quickCfgClose"),
    closeAssistant: spy("closeAssistant"), closeGiftSheet: spy("closeGiftSheet"),
    worldObClose: spy("worldObClose"), onboardDone: spy("onboardDone"),
    showHomeRoute: spy("showHomeRoute"), showRuns: spy("showRuns"),
    setNav: () => {}, mainnavRef: dom.mainnav,
    getCalls: calls
  };
  ctx.document.querySelector = sel => sel === "#view" ? view : sel === "#title" ? titleEl : sel === "#sub" ? subEl
    : sel === "#tabs" ? dom.tabs : sel === "#mainnav" ? dom.mainnav : dom.mkEl(sel);
  ctx.window = ctx;
  ctx.window.scrollTo = () => {};
  ctx.window.__DATA__ = { index: [] };
  const sandbox = vm.createContext(ctx);
  vm.runInContext(coreSrc, sandbox);
  ctx.__calls = calls;
  ctx.__dom = dom;
  return ctx;
}

function openAndBack(id, cls, closerKey) {
  const h = loadCore();
  h.__dom.mkEl(id, cls || "on");
  const ok = h.__onBackPressed();
  const n = (h.__calls[closerKey] || []).length;
  return { ok, n, calls: h.__calls };
}

/* 1. 各类 body 级弹层：返回键只关最上层并消费 */
[
  ["drawer", "on", "toggleDrawer"],
  ["msgsheet", "on", "msgSheet"],
  ["opensheet", "on", "openSheet"],
  ["modelpick", "on", "closeChatModelPicker"],
  ["qcfg", "on", "quickCfgClose"],
  ["asst_win", "on", "closeAssistant"],
  ["giftsheet", "on", "closeGiftSheet"],
  ["worldob", "on", "worldObClose"],
  ["onboard", "on", "onboardDone"]
].forEach(([id, cls, closer]) => {
  if (id === "modelpick") id = "modelpick";
  const r = openAndBack(id, cls, closer);
  t("返回键关闭 #" + id + " 并返回 true", r.ok === true && r.n === 1);
});

/* 2. 通用 mountModal 弹层（.motion-modal.on）走自身 __motionClose */
{
  const h = loadCore();
  let closed = 0;
  const modal = h.__dom.mkEl("customModal", "motion-modal on");
  modal.__motionClose = () => { closed++; modal.classList.remove("on"); };
  const ok = h.__onBackPressed();
  t("通用 .motion-modal.on 返回键调用 __motionClose", ok === true && closed === 1);
}

/* 3. 第二次返回才执行页面 __backAction */
{
  const h = loadCore();
  const sheet = h.__dom.mkEl("msgsheet", "on");
  h.msgSheet = (on) => { if(!on) sheet.classList.remove("on"); };
  vm.runInContext("__backAction = () => { globalThis.__pageBack = (globalThis.__pageBack || 0) + 1; };", h);
  t("第一次返回只关弹层", h.__onBackPressed() === true && !h.__pageBack);
  t("第二次返回执行页面返回", h.__onBackPressed() === true && h.__pageBack === 1);
}

/* 4. setNav 切页时清掉残留 body 弹层 */
{
  const h = loadCore();
  h.__dom.mkEl("msgsheet", "on");
  h.setNav("product");
  t("setNav 切页关闭残留弹层", (h.__calls.msgSheet || []).length >= 1);
}

console.log(`p0nav: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
