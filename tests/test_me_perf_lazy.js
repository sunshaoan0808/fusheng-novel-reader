/* 「我的」页打开性能优化回归（feat/gemini-perf-me）：
 * 1) RP_PRESET.listMeta() / getParams() 零深拷贝且与 list() 计数完全一致；
 * 2) fontCardsHTML() 非当前激活字体用 data-font-family 延迟加载，不抢首屏解码；
 * 3) settingsFoldRenderLazy 未展开 5 组零构建、零初始化，展开/搜索/深链按索引补水；
 * 4) 收起态面板 display:none 规则与 app.js 3000 行闸守卫。 */
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (name, cond, detail) => {
  if (cond) { pass++; }
  else { fail++; console.log("FAIL:", name, detail !== undefined ? detail : ""); }
};

/* ---------- 1. RP_PRESET.listMeta / getParams 契约 ---------- */
{
  const store = {};
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const sb = { console, localStorage: ls, JSON, Object, Array, String, Math, RegExp };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/preset_builtin.js"), "utf8"), sb, { filename: "preset_builtin.js" });
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/preset_zhongshengxiang.js"), "utf8"), sb, { filename: "preset_zhongshengxiang.js" });
  vm.runInContext(fs.readFileSync(path.join(WWW, "rp/preset.js"), "utf8"), sb, { filename: "preset.js" });

  const full = sb.RP_PRESET.list();
  const meta = sb.RP_PRESET.listMeta();
  t("RP_PRESET.listMeta 返回数量与 list 一致", Array.isArray(meta) && meta.length === full.length && meta.length >= 4, [meta.length, full.length]);
  const parity = meta.every((m, i) => {
    const p = full[i];
    const n = (p.prompts || []).length;
    const on = (p.prompts || []).filter(e => e && e.enabled !== false).length;
    return m.id === p.id && m.name === p.name && m.builtin === !!p.builtin && m.promptCount === n && m.enabledCount === on;
  });
  t("listMeta 的 id/name/builtin/启用数 与 list() 逐项一致", parity);
  t("listMeta 不携带整包 prompts 正文（零深拷贝）", meta.every(m => !("prompts" in m) && !("regexScripts" in m)));

  const firstWithParams = full.find(p => p && p.params && (p.params.temperature != null || p.params.top_p != null));
  if (firstWithParams) {
    const gp = sb.RP_PRESET.getParams(firstWithParams.id);
    t("getParams 返回参数与 get().params 一致", JSON.stringify(gp) === JSON.stringify(firstWithParams.params));
  }
  const prefsSrc = fs.readFileSync(path.join(WWW, "js/app_prefs.js"), "utf8");
  t("renderStPresetSel 优先使用 RP_PRESET.listMeta", prefsSrc.includes("RP_PRESET.listMeta"));
  t("syncSamplingLock 优先使用 RP_PRESET.getParams", prefsSrc.includes("RP_PRESET.getParams"));
}

/* ---------- 2. 字体预览懒加载契约 ---------- */
{
  const prefsSrc = fs.readFileSync(path.join(WWW, "js/app_prefs.js"), "utf8");
  const start = prefsSrc.indexOf("function observeFontPreviews");
  const end = prefsSrc.indexOf("/* ============ 字号缩放");
  const sb = {
    console,
    esc: s => String(s),
    jq: s => String(s),
    RP_FONT: {
      get: () => "default",
      SETS: [
        { id: "default", name: "默认", desc: "d", serif: '"Noto Serif SC",serif' },
        { id: "wenkai", name: "文楷", desc: "w", serif: '"LXGW WenKai",serif' },
        { id: "maobi", name: "毛笔", desc: "m", serif: '"Ma Shan Zheng",serif' },
        { id: "deyi", name: "得意", desc: "y", serif: '"Smiley Sans",sans-serif' },
      ],
    },
  };
  sb.window = sb;
  vm.createContext(sb);
  vm.runInContext(prefsSrc.slice(start, end), sb, { filename: "fontCards.js" });
  const html = sb.fontCardsHTML();
  t("默认字体卡直接带 style font-family", html.includes("style=\"font-family:'Noto Serif SC',serif\""));
  const lazyMatches = html.match(/data-font-family="/g) || [];
  t("其余 3 套非当前字体使用 data-font-family 延迟触发", lazyMatches.length === 3, lazyMatches.length);
  t("非当前字体首屏不写内联 style font-family", !html.includes("style=\"font-family:'LXGW WenKai'") && !html.includes("style=\"font-family:'Ma Shan Zheng'"));
}

/* ---------- 3. 折叠组懒渲染 + 搜索/深链索引分离 ---------- */
{
  const store = {};
  const ls = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const byId = {};
  function mkNode(tag) {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    let _innerHTML = "";
    const node = {
      tagName: (tag || "div").toUpperCase(),
      id: "",
      className: "",
      dataset: {},
      style: {},
      hidden: false,
      children: [],
      parentNode: null,
      isConnected: true,
      _text: "",
      get textContent() {
        if (this.children.length) return this.children.map(c => c.textContent).join(" ");
        return this._text;
      },
      set textContent(v) {
        this._text = String(v || "");
        if (!v) this.children = [];
      },
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) {
        _innerHTML = String(v || "");
        this.children = [];
        /* 解析最小化 <div class="setcard" id="...">text</div> 结构供搜索/深链测试 */
        const re = /<div\s+class="setcard"([^>]*)>([\s\S]*?)<\/div>/g;
        let m;
        while ((m = re.exec(_innerHTML))) {
          const card = mkNode("div");
          card.className = "setcard";
          card.classList.add("setcard");
          const idm = m[1].match(/id="([^"]+)"/);
          if (idm) { card.id = idm[1]; byId[card.id] = card; }
          card._text = m[2].replace(/<[^>]+>/g, " ");
          const innerIdRe = /id="([^"]+)"/g;
          let im;
          while ((im = innerIdRe.exec(m[2]))) {
            const sub = mkNode("input");
            sub.id = im[1];
            sub.parentNode = card;
            byId[sub.id] = sub;
          }
          card.parentNode = this;
          this.children.push(card);
        }
      },
      insertAdjacentHTML(pos, html) {
        this.innerHTML = _innerHTML + String(html || "");
      },
      classList: {
        add(c) { classes.add(c); syncCls(); },
        remove(c) { classes.delete(c); syncCls(); },
        toggle(c, on) { if (on === undefined) { classes.has(c) ? classes.delete(c) : classes.add(c); } else { on ? classes.add(c) : classes.delete(c); } syncCls(); },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); if (k === "id") { node.id = String(v); byId[node.id] = node; } },
      getAttribute(k) { return k in attrs ? attrs[k] : null; },
      addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
      click() { (listeners.click || []).forEach(fn => fn()); },
      append(...els) { els.forEach(e => this.appendChild(e)); },
      appendChild(el) {
        if (el && el._isFrag) {
          el.children.slice().forEach(c => this.appendChild(c));
          el.children = [];
          return el;
        }
        el.parentNode = this;
        this.children.push(el);
        if (el.id) byId[el.id] = el;
        return el;
      },
      remove() {
        if (this.parentNode) this.parentNode.children = this.parentNode.children.filter(c => c !== this);
        this.parentNode = null;
      },
      closest(sel) {
        let cur = this;
        while (cur) {
          if (sel === ".settings-fold" && cur.classList.contains("settings-fold")) return cur;
          if (sel === ".setcard" && cur.classList.contains("setcard")) return cur;
          cur = cur.parentNode;
        }
        return null;
      },
      querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = (n) => {
          for (const c of n.children) {
            if (matchSel(c, sel)) out.push(c);
            walk(c);
          }
        };
        walk(this);
        return out;
      },
      scrollIntoView() {},
    };
    function syncCls() { node.className = [...classes].join(" "); }
    Object.defineProperty(node, "className", {
      get() { return [...classes].join(" "); },
      set(v) { classes.clear(); String(v || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
    });
    return node;
  }
  function matchSel(el, sel) {
    if (sel.includes(".settings-fold[data-fold=")) {
      const m = sel.match(/data-fold="([^"]+)"/);
      return el.classList.contains("settings-fold") && m && el.dataset.fold === m[1];
    }
    if (sel === "#view .settings-fold" || sel === ".settings-fold") return el.classList.contains("settings-fold");
    if (sel === ":scope > .settings-fold.open") return el.classList.contains("settings-fold") && el.classList.contains("open");
    if (sel === ":scope > .settings-fold-panel .setcard") return el.classList.contains("setcard");
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    return false;
  }

  const view = mkNode("div");
  view.id = "view";
  byId.view = view;
  const rafQueue = [];
  const doc = {
    createElement: tag => mkNode(tag),
    createDocumentFragment: () => { const f = mkNode("frag"); f._isFrag = true; return f; },
    getElementById: id => byId[id] || null,
    querySelector: sel => view.querySelector(sel),
    querySelectorAll: sel => view.querySelectorAll(sel),
  };
  const sb = {
    console, localStorage: ls, document: doc,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
  };
  sb.window = sb;
  vm.createContext(sb);
  const prefrankSrc = fs.readFileSync(path.join(WWW, "js/app_prefrank.js"), "utf8");
  const foldStart = prefrankSrc.indexOf("/* ===== 原 app_settings_fold.js");
  vm.runInContext(prefrankSrc.slice(foldStart), sb, { filename: "settings_fold.js" });

  const built = {};
  const inited = {};
  const builders = {
    appearance: {
      count: 8,
      headHTML: () => { built.appearance_head = (built.appearance_head || 0) + 1; return '<div class="setcard" id="c_theme">命名主题</div>'; },
      tailHTML: () => { built.appearance_tail = (built.appearance_tail || 0) + 1; return '<div class="setcard" id="c_font">字体 霞鹜文楷</div>'; },
      html: () => '<div class="setcard" id="c_theme">命名主题</div><div class="setcard" id="c_font">字体 霞鹜文楷</div>',
      initTail: () => { inited.appearance_tail = (inited.appearance_tail || 0) + 1; },
      init: () => { inited.appearance = (inited.appearance || 0) + 1; },
    },
    model: {
      count: 6,
      html: () => { built.model = (built.model || 0) + 1; return '<div class="setcard" id="api_cfg_card">大模型接口 <input id="c_base"></div>'; },
      init: () => { inited.model = (inited.model || 0) + 1; },
    },
    story: {
      count: 4,
      html: () => { built.story = (built.story || 0) + 1; return '<div class="setcard" id="story_base">记忆整理周期 <input id="r_memcycle"></div>'; },
      init: () => { inited.story = (inited.story || 0) + 1; },
    },
    daily: {
      count: 4,
      html: () => { built.daily = (built.daily || 0) + 1; return '<div class="setcard" id="daily_ck">每日签到 自定义彩蛋词</div>'; },
      init: () => { inited.daily = (inited.daily || 0) + 1; },
    },
    data: {
      count: 3,
      html: () => { built.data = (built.data || 0) + 1; return '<div class="setcard" id="data_sto">本地存储用量</div>'; },
      init: () => { inited.data = (inited.data || 0) + 1; },
    },
    advanced: {
      count: 3,
      html: () => { built.advanced = (built.advanced || 0) + 1; return '<div class="setcard" id="adv_diag">诊断日志 <input id="diag_log_toggle"></div>'; },
      init: () => { inited.advanced = (inited.advanced || 0) + 1; },
    },
  };

  sb.settingsFoldRenderLazy(view, builders, { focus: null, preserveOpen: false });
  t("首屏同步仅构建默认展开组 head（未展开 5 组零构建）",
    built.appearance_head === 1 && !built.appearance_tail && !built.model && !built.story && !built.daily && !built.data && !built.advanced,
    built);
  const allGroups = view.querySelectorAll(".settings-fold");
  t("首屏挂齐 6 个折叠组且计数徽标均为正数",
    allGroups.length === 6 && allGroups.every(g => Number(g.querySelector(".settings-fold-count").textContent) > 0));
  t("未展开组面板初始 DOM 为空",
    allGroups.filter(g => g.dataset.fold !== "appearance").every(g => g.querySelector(".settings-fold-panel-inner").children.length === 0));

  /* 跑两帧 rAF：appearance 尾部应分片挂载，其余 5 组仍零构建 */
  while (rafQueue.length) rafQueue.shift()();
  t("双 rAF 后外观组尾部挂载且其余 5 组仍未构建",
    built.appearance_tail === 1 && inited.appearance_tail === 1 && !built.model && !built.story && !built.data);

  /* 搜索折叠组内词：只补水命中组（story），不补水无关组（data/daily/advanced） */
  sb.settingsFoldFilter("记忆整理周期");
  const storyG = view.querySelector('.settings-fold[data-fold="story"]');
  t("搜索折叠组内词按索引仅补水并展开 story 组",
    built.story === 1 && inited.story === 1 && storyG.classList.contains("open") && !built.data && !built.daily && !built.advanced,
    { built, open: storyG.classList.contains("open") });

  /* 清空搜索恢复记忆态（story 收起、appearance 展开） */
  sb.settingsFoldFilter("");
  t("清空搜索恢复用户记忆态",
    !storyG.classList.contains("open") && view.querySelector('.settings-fold[data-fold="appearance"]').classList.contains("open"));

  /* 深链定位未渲染的 api 组 */
  const apiCard = sb.settingsFoldFocusCard("api");
  t("深链 focus('api') 按索引补水 model 组并返回卡片",
    !!apiCard && apiCard.id === "api_cfg_card" && built.model === 1 && view.querySelector('.settings-fold[data-fold="model"]').classList.contains("open"));

  /* 搜索动态词（不在静态索引内）：兜底补水剩余组仍能命中 */
  sb.settingsFoldFilter("自定义彩蛋词");
  const dailyG = view.querySelector('.settings-fold[data-fold="daily"]');
  t("动态词未落静态索引时兜底补水仍可命中",
    built.daily === 1 && dailyG.classList.contains("open") && !dailyG.hidden);
}

/* ---------- 4. CSS 折叠隐藏与 app.js 闸门 ---------- */
{
  const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
  t("收起态折叠面板 inner 置 display:none 避免重闭布局",
    css.includes(".settings-fold:not(.open) > .settings-fold-panel > .settings-fold-panel-inner{ display:none; }"));
  const appLines = fs.readFileSync(path.join(WWW, "app.js"), "utf8").split("\n").length;
  t("app.js 行数保持在 3000 以内", appLines < 3000, appLines);
}

console.log(`me_perf_lazy: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
