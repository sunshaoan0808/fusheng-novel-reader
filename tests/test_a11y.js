/* a11y.js 行为回归：动态属性/空 ARIA/键盘激活/主导航 aria-current */
"use strict";
const fs = require("fs"), path = require("path"), vm = require("vm");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

function makeEl(tag, opts) {
  opts = opts || {};
  const el = {
    nodeType: 1, tagName: tag.toUpperCase(), attrs: Object.assign({}, opts.attrs || {}),
    textContent: opts.text || "", children: [], parentNode: null, isConnected: true,
    dataset: Object.assign({}, opts.dataset || {}), clickCount: 0, isContentEditable: false,
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    getAttribute(k) { return this.hasAttribute(k) ? this.attrs[k] : null; },
    setAttribute(k, v) { this.attrs[k] = String(v); },
    removeAttribute(k) { delete this.attrs[k]; },
    click() { this.clickCount++; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    querySelectorAll(sel) {
      const out = [];
      const match = n => sel === "button" ? n.tagName === "BUTTON"
        : sel === "[onclick]" ? n.hasAttribute("onclick") : false;
      const walk = n => { for (const c of n.children) { if (match(c)) out.push(c); walk(c); } };
      walk(this);
      return out;
    }
  };
  if (el.attrs.id) el.id = el.attrs.id;
  el.classList = {
    contains(c) { return (el.attrs["class"] || "").split(/\s+/).includes(c); },
    add(c) { const s = (el.attrs["class"] || "").split(/\s+/).filter(Boolean); if (!s.includes(c)) { s.push(c); el.attrs["class"] = s.join(" "); } },
    remove(c) { el.attrs["class"] = (el.attrs["class"] || "").split(/\s+/).filter(x => x && x !== c).join(" "); }
  };
  return el;
}

function loadA11y() {
  const body = makeEl("body");
  const ids = {};
  const keyListeners = [];
  const rafQueue = [];
  let moInstance = null;
  const doc = {
    body,
    addEventListener(type, fn) { if (type === "keydown") keyListeners.push(fn); },
    getElementById(id) { return ids[id] || null; }
  };
  const MO = function (cb) { this.cb = cb; this.options = null; moInstance = this; };
  MO.prototype.observe = function (target, options) { this.target = target; this.options = options; };
  MO.prototype.disconnect = function () {};
  const ctx = {
    document: doc, console, setTimeout, clearTimeout,
    MutationObserver: MO,
    requestAnimationFrame(fn) { rafQueue.push(fn); return rafQueue.length; }
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, "../www/js/a11y.js"), "utf8"), ctx);
  const flushRaf = () => { while (rafQueue.length) rafQueue.shift()(); };
  const mutate = muts => { moInstance.cb(muts); flushRaf(); };
  const key = (target, k) => {
    let prevented = false;
    const ev = { key: k, target, preventDefault() { prevented = true; } };
    for (const fn of keyListeners) fn(ev);
    return prevented;
  };
  return { ctx, doc, body, ids, mutate, flushRaf, key, MO: moInstance, makeEl };
}

/* 1. 空 aria-label / aria-labelledby 不应阻断自动补标签 */
{
  const h = loadA11y();
  const b1 = makeEl("button", { attrs: { "aria-label": "  ", title: "关闭弹窗" } });
  const b2 = makeEl("button", { attrs: { "aria-labelledby": "", "class": "backbtn" } });
  h.body.appendChild(b1); h.body.appendChild(b2);
  h.ctx.RP_A11Y.scan(h.body);
  t("空 aria-label 用 title 补齐", b1.getAttribute("aria-label") === "关闭弹窗");
  t("空 aria-labelledby 用类名补齐", b2.getAttribute("aria-label") === "返回");
}

/* 2. 动态新增/变更属性：后加 onclick、后加图标类名应被观察者补全 */
{
  const h = loadA11y();
  const d = makeEl("div");
  const b = makeEl("button", { text: "‹" });
  h.body.appendChild(d); h.body.appendChild(b);
  d.setAttribute("onclick", "go()");
  h.mutate([{ type: "attributes", target: d, attributeName: "onclick" }]);
  t("后加 onclick 补 role/tabindex", d.getAttribute("role") === "button" && d.getAttribute("tabindex") === "0");
  b.classList.add("backbtn");
  h.mutate([{ type: "attributes", target: b, attributeName: "class" }]);
  t("后加类名补 aria-label", b.getAttribute("aria-label") === "返回");
  t("观察者包含 onclick 过滤", Array.isArray(h.MO.options.attributeFilter) && h.MO.options.attributeFilter.includes("onclick"));
}

/* 3. role="" 应补成 button，避免可聚焦却键盘不响应 */
{
  const h = loadA11y();
  const d = makeEl("div", { attrs: { onclick: "go()", role: "" } });
  h.body.appendChild(d);
  h.ctx.RP_A11Y.scan(h.body);
  t("空 role 规范为 button", d.getAttribute("role") === "button");
  t("键盘 Enter 激活", h.key(d, "Enter") === true && d.clickCount === 1);
}

/* 4. 键盘激活边界 + stopPropagation 排除 */
{
  const h = loadA11y();
  const d = makeEl("div", { attrs: { onclick: "go()" } });
  const stop = makeEl("div", { attrs: { onclick: "event.stopPropagation()" } });
  const btn = makeEl("button", { attrs: { onclick: "native()" } });
  h.body.appendChild(d); h.body.appendChild(stop); h.body.appendChild(btn);
  h.ctx.RP_A11Y.scan(h.body);
  t("冒泡拦截不算按钮", stop.getAttribute("role") == null);
  t("原生 button 不改 role", btn.getAttribute("role") == null);
  t("空格键激活 role=button", h.key(d, " ") === true && d.clickCount === 1);
  t("其他键不触发", h.key(d, "a") === false && d.clickCount === 1);
}

/* 5. mainnav aria-current 双态同步与初始标签 */
{
  const h = loadA11y();
  const nav = makeEl("nav", { attrs: { id: "mainnav" } });
  const b1 = makeEl("button", { attrs: { "class": "active" } });
  const b2 = makeEl("button", {});
  nav.appendChild(b1); nav.appendChild(b2);
  const tabs = makeEl("div", { attrs: { id: "tabs" } });
  h.body.appendChild(nav); h.body.appendChild(tabs);
  h.doc.getElementById = id => id === "mainnav" ? nav : id === "tabs" ? tabs : null;
  h.ctx.RP_A11Y.syncNav();
  t("nav aria-label", nav.getAttribute("aria-label") === "主导航");
  t("active 项 aria-current", b1.getAttribute("aria-current") === "page" && !b2.hasAttribute("aria-current"));
  t("tabs aria-label", tabs.getAttribute("aria-label") === "书目分区");
  b1.classList.remove("active"); b2.classList.add("active");
  h.mutate([{ type: "attributes", target: b1, attributeName: "class" }]);
  t("切换后 aria-current 同步迁移", !b1.hasAttribute("aria-current") && b2.getAttribute("aria-current") === "page");
}


/* 6. 元素自带 onkeydown（已在元素上处理 Enter/空格）时不得再合成 click 双重触发 */
{
  const h = loadA11y();
  const own = makeEl("div", { attrs: { onclick: "flip()", onkeydown: "if(event.key==='Enter'||event.key===' '){event.preventDefault();flip();}" } });
  h.body.appendChild(own);
  h.ctx.RP_A11Y.scan(h.body);
  const prevented = h.key(own, "Enter");
  t("自带 onkeydown 的元素不再被 a11y 合成 click（防双重触发）", own.clickCount === 0 && prevented === false);
  const plain = makeEl("div", { attrs: { onclick: "go()" } });
  h.body.appendChild(plain);
  h.ctx.RP_A11Y.scan(h.body);
  t("普通 onclick div 键盘激活不受影响", h.key(plain, "Enter") === true && plain.clickCount === 1);
}
console.log(`${pass}/${pass + fail}${fail ? " FAIL " + fail : " OK"}`);
process.exit(fail ? 1 : 0);
