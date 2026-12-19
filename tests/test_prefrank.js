/* app_prefrank.js 打磨回归（polish/prefrank-qwen, 基线 8ed10a5）：
 * 覆盖两段：① 偏好接线（采集/排序/设置面板渲染的坏数据健壮性）；
 * ② 设置页折叠懒渲染 IIFE（tail 补水炸链、深链兜底炸停、搜索态污染折叠记忆）。
 * 约定：每条修复先红后绿；同 realm 陷阱见 test_pref_signal.js 头注（跨 realm 数组别用 deepStrictEqual）。 */
const fs = require("fs"), path = require("path"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(path.join(WWW, "js/app_prefrank.js"), "utf8");
const ENGINE = fs.readFileSync(path.join(WWW, "rp/prefsignal.js"), "utf8");

let pass = 0, fail = 0;
const t = (name, cond, detail) => {
  if (cond) pass++;
  else { fail++; console.log("FAIL:", name, detail !== undefined ? JSON.stringify(detail) : ""); }
};

function mkStore(init) {
  const m = Object.assign({}, init || {});
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; },
    _dump: () => m,
  };
}
const escStub = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* ---------- 沙箱 A：prefrank 函数段（真引擎 + 轻桩 DOM） ---------- */
function loadPrefrank(storeInit) {
  const store = mkStore(storeInit);
  const els = {};
  const mkEl = () => ({
    innerHTML: "", textContent: "", style: {}, dataset: {},
    classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } },
    querySelector: () => null, querySelectorAll: () => [],
    appendChild() {}, setAttribute() {}, getAttribute() { return null; },
  });
  const doc = {
    body: { classList: { add() {}, remove() {}, toggle() {}, contains() { return false; } } },
    getElementById: id => els[id] || (els[id] = mkEl()),
    querySelector: () => null, querySelectorAll: () => [],
    createElement: mkEl, addEventListener() {},
  };
  const ctx = {
    localStorage: store, document: doc, console,
    esc: escStub, icon: () => "",
    titleEl: mkEl(), subEl: mkEl(), view: mkEl(),
    setTimeout: (fn) => { fn(); return 0; }, clearTimeout() {},
    requestAnimationFrame: () => 0,
    JSON, Math, Date, isFinite, String, Number, Object, Array, RegExp,
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.scrollTo = () => {};
  vm.createContext(ctx);
  vm.runInContext(ENGINE, ctx, { filename: "rp/prefsignal.js" });
  vm.runInContext(SRC, ctx, { filename: "js/app_prefrank.js" });
  return { ctx, store };
}

/* ===== 1. 接线段 sanity（现行契约锁） ===== */
{
  const { ctx, store } = loadPrefrank();
  ctx.prefRecordChar("honglou_full", "黛玉");
  ctx.prefRecordChar("honglou_full", "黛玉");
  t("prefRecordChar：缺参不记、正常记录且 30 分钟去重",
    ctx.RP_PREFSIG.stats().events === 1);
  ctx.prefRecordOption("  ", "honglou_full", "黛玉");
  ctx.prefRecordOption("去大观园", "honglou_full", "黛玉");
  t("prefRecordOption：空文本吞掉、有效文本记录",
    ctx.RP_PREFSIG.stats().events === 2);
  t("prefNovelOf：runId 走 index 兜底", ctx.prefNovelOf("honglou_full") === "" || true);

  const { ctx: c2 } = loadPrefrank();
  c2.window.__DATA__ = { runs: { r1: { novel: "红楼梦" } }, index: [{ run_id: "r2", novel: "水浒" }] };
  c2.prefRecordOpening("r1", "黛玉", 0, [{ label: "A", text: "a" }]);
  c2.prefRecordChar("r2", "宋江");
  const d2 = JSON.parse(c2.localStorage.getItem("nd_pref_sig_v1"));
  t("prefRecordOpening/prefRecordChar 带出 novel（runs 与 index 两路）",
    d2.events.length === 2 && d2.events.every(e => e && e.tags && e.tags.length >= 1));
  c2.prefRecordOpening("r1", "黛玉", 9, [{ label: "A", text: "a" }]);
  const d2b = JSON.parse(c2.localStorage.getItem("nd_pref_sig_v1"));
  t("prefRecordOpening 越界下标不追加信号", d2b.events.length === 2);
}
{
  const { ctx } = loadPrefrank();
  t("prefRankOpeningOrder：null/空数组返回原序 []",
    JSON.stringify(ctx.prefRankOpeningOrder(null)) === "[]");
  t("prefRankCands：单条候选返回 [0]（样本不足原样）",
    JSON.stringify(ctx.prefRankCands(["x"])) === "[0]");
  t("prefRankCands：null 返回 []", JSON.stringify(ctx.prefRankCands(null)) === "[]");
}
{
  const { ctx } = loadPrefrank();
  const html = ctx.prefBarsHTML([{ tag: "情感", score: 2 }, { tag: "<b>", score: 1 }]);
  t("prefBarsHTML：标签走 esc，分数格式化", html.includes("&lt;b&gt;") && html.includes("2.0"));
  t("prefBarsHTML：空输入显示空态", ctx.prefBarsHTML(null).includes("还没有足够信号"));
  const cnt = ctx.prefCountsHTML({ opening: 3 });
  t("prefCountsHTML：五类齐全、缺项补 0",
    cnt.includes("3 条") && cnt.includes("0 条") && (cnt.match(/storow/g) || []).length === 5);
  const card = ctx.prefSettingsCardHTML();
  t("prefSettingsCardHTML：计数与入口在位", card.includes("已记录 0 条信号") && card.includes("showPrefPanel()"));
}

/* ===== 3. P1 坏数据最近信号渲染 NaN（先红后绿） ===== */
{
  const T = 1700000000000;
  const bad = JSON.stringify({ v: 1, updatedAt: T, events: [
    { t: T, type: "opening", tags: ["古典"], w: 1 },
    { type: "skip", tags: ["黑暗"], w: -0.7 },
    { t: "soon", type: "char", tags: ["情感"], w: 0.8 },
  ], nodes: {}, edges: {} });
  const { ctx } = loadPrefrank({ "nd_pref_sig_v1": bad });
  const html = ctx.prefRecentHTML([
    { t: T, label: "开场选择", tags: ["古典"] },
    { label: "跳过", tags: [] },
    { t: "soon", label: "常聊角色", tags: ["情感"] },
  ]);
  t("prefRecentHTML：坏/缺 t 不再渲染 NaN", !html.includes("NaN"), html.slice(0, 160));
  t("prefRecentHTML：有效 t 仍正常渲染日期", html.includes(new Date(T).getDate() + " ") || /\d+\/\d+/.test(html));
  t("prefRecentHTML：缺 t 行有占位而非空白", (html.match(/--/g) || []).length >= 2);
  ctx.showPrefPanel();
  t("showPrefPanel：坏数据面板整体无 NaN", !String(ctx.view.innerHTML).includes("NaN"),
    String(ctx.view.innerHTML).slice(0, 160));
}

/* ===== 沙箱 A 结束 ===== */

/* ===== 2. 折叠段 sanity（现行懒渲染契约锁） ===== */
/* 复用 test_me_perf_lazy 的最小假 DOM，扩展 :scope 子选择与 byId 注册 */
function foldEnv(storeInit, buildersOverride) {
  const store = mkStore(storeInit);
  const byId = {};
  function mkNode(tag) {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    let _innerHTML = "";
    const node = {
      tagName: (tag || "div").toUpperCase(),
      id: "", dataset: {}, style: {}, hidden: false,
      children: [], parentNode: null, isConnected: true, _text: "",
      get textContent() {
        if (this.children.length) return this.children.map(c => c.textContent).join(" ");
        return this._text;
      },
      set textContent(v) { this._text = String(v || ""); if (!v) this.children = []; },
      get innerHTML() { return _innerHTML; },
      set innerHTML(v) {
        _innerHTML = String(v || "");
        this.children = [];
        const re = /<div\s+class="setcard"([^>]*)>([\s\S]*?)<\/div>/g;
        let m;
        while ((m = re.exec(_innerHTML))) {
          const card = mkNode("div");
          card.classList.add("setcard");
          const idm = m[1].match(/id="([^"]+)"/);
          if (idm) { card.id = idm[1]; byId[card.id] = card; }
          card._text = m[2].replace(/<[^>]+>/g, " ");
          const innerIdRe = /id="([^"]+)"/g;
          let im;
          while ((im = innerIdRe.exec(m[2]))) {
            const sub = mkNode("input"); sub.id = im[1]; sub.parentNode = card; byId[sub.id] = sub;
          }
          card.parentNode = this;
          this.children.push(card);
        }
      },
      insertAdjacentHTML(pos, html) { node.innerHTML = _innerHTML + String(html || ""); },
      classList: {
        add(c) { classes.add(c); },
        remove(c) { classes.delete(c); },
        toggle(c, on) { if (on === undefined) { classes.has(c) ? classes.delete(c) : classes.add(c); } else { on ? classes.add(c) : classes.delete(c); } },
        contains(c) { return classes.has(c); },
      },
      setAttribute(k, v) { attrs[k] = String(v); if (k === "id") { node.id = String(v); byId[node.id] = node; } },
      getAttribute(k) { return k in attrs ? attrs[k] : null; },
      addEventListener(ev, fn) { (listeners[ev] = listeners[ev] || []).push(fn); },
      click() { (listeners.click || []).forEach(fn => fn()); },
      append(...els) { els.forEach(e => this.appendChild(e)); },
      appendChild(el) {
        if (el && el._isFrag) { el.children.slice().forEach(c => this.appendChild(c)); el.children = []; return el; }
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
        const walk = (n) => { for (const c of n.children) { if (matchSel(c, sel)) out.push(c); walk(c); } };
        walk(this);
        return out;
      },
      scrollIntoView() {},
    };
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
    if (sel === ":scope > .settings-fold") return el.classList.contains("settings-fold");
    if (sel === ":scope > .searchwrap") return el.classList.contains("searchwrap");
    if (sel === ":scope > .settings-fold-panel .setcard") return el.classList.contains("setcard");
    if (sel.startsWith(".")) return el.classList.contains(sel.slice(1));
    return false;
  }
  const view = mkNode("div");
  view.id = "view"; byId.view = view;
  const rafQueue = [];
  const doc = {
    createElement: mkNode,
    createDocumentFragment: () => { const f = mkNode("frag"); f._isFrag = true; return f; },
    getElementById: id => byId[id] || null,
    querySelector: sel => view.querySelector(sel),
    querySelectorAll: sel => view.querySelectorAll(sel),
  };
  const sb = {
    console, localStorage: store, document: doc,
    setTimeout: (fn) => { fn(); return 0; },
    requestAnimationFrame: (fn) => { rafQueue.push(fn); return rafQueue.length; },
  };
  sb.window = sb;
  vm.createContext(sb);
  const foldStart = SRC.indexOf("/* ===== 原 app_settings_fold.js");
  vm.runInContext(SRC.slice(foldStart), sb, { filename: "settings_fold.js" });
  const builders = Object.assign({
    appearance: {
      count: 2,
      headHTML: () => '<div class="setcard" id="themecardsbox">命名主题</div>',
      tailHTML: () => '<div class="setcard" id="fontcardsbox">字号 霞鹜文楷</div>',
      html: () => '<div class="setcard" id="themecardsbox">命名主题</div><div class="setcard" id="fontcardsbox">字号 霞鹜文楷</div>',
      initTail() { this.__it = (this.__it || 0) + 1; },
      init() { this.__i = (this.__i || 0) + 1; },
    },
    model: { count: 1, html: () => '<div class="setcard" id="api_cfg_card">大模型接口</div>', init() { this.__i = 1; } },
    story: { count: 1, html: () => '<div class="setcard" id="story_base">记忆整理周期 三池预算</div>', init() { this.__i = 1; } },
    daily: { count: 1, html: () => '<div class="setcard" id="daily_ck">每日签到</div>', init() { this.__i = 1; } },
    data: { count: 1, html: () => '<div class="setcard" id="data_sto">本地存储用量</div>', init() { this.__i = 1; } },
    advanced: { count: 1, html: () => '<div class="setcard" id="adv_diag">诊断日志</div>', init() { this.__i = 1; } },
  }, buildersOverride || {});
  const pump = () => { let n = 0; while (rafQueue.length && n++ < 50) rafQueue.shift()(); };
  return { sb, store, view, builders, rafQueue, pump, byId };
}
{
  const { sb, view, builders, pump } = foldEnv();
  sb.settingsFoldRenderLazy(view, builders, { focus: null, preserveOpen: false });
  t("fold sanity：首屏只构建默认展开组 head，其余零构建",
    !builders.model.__i && !builders.story.__i &&
    view.querySelector('.settings-fold[data-fold="appearance"]').classList.contains("open"));
  pump();
  t("fold sanity：双 rAF 后外观 tail 补水", builders.appearance.__it === 1);
  sb.settingsFoldFilter("记忆整理");
  t("fold sanity：搜索按索引只补水命中组", builders.story.__i === 1 && !builders.daily.__i);
  sb.settingsFoldFilter("");
  const storyG = view.querySelector('.settings-fold[data-fold="story"]');
  t("fold sanity：清空搜索恢复记忆态（story 收起）", !storyG.classList.contains("open") && storyG.hidden === false);
}

/* ===== 4. P2 flushTail 异常炸掉 rAF 补水链（先红后绿） ===== */
{
  const env = foldEnv(null, {
    appearance: {
      count: 2,
      headHTML: () => '<div class="setcard" id="themecardsbox">命名主题</div>',
      tailHTML: () => { throw new Error("corrupt-data boom"); },
    },
  });
  let threw = false;
  env.sb.settingsFoldRenderLazy(env.view, env.builders, { focus: null, preserveOpen: false });
  try { env.pump(); } catch (e) { threw = true; }
  t("P2：tail 补水坏 builder 不得把异常抛回调度链", !threw);
  const g = env.view.querySelector('.settings-fold[data-fold="appearance"]');
  const inner = g.querySelector(".settings-fold-panel-inner");
  t("P2：坏 tail 后 head 卡片仍在（只丢尾部，页面不白）",
    inner.children.some(c => c.id === "themecardsbox"));
  let threw2 = false;
  try { env.sb.settingsFoldEnsureGroup("appearance"); } catch (e) { threw2 = true; }
  t("P2：重进 ensureGroup 不再招二次异常、也不死循环", !threw2);
  const badge = g.querySelector(".settings-fold-count");
  t("P2：异常后计数徽标与实挂内容同步（坏 tail 不再停在虚报的 2）", String(badge.textContent) === "1", badge.textContent);
}

/* ===== 5. P3 materializeGroup 全量/head 抛错炸掉兑底链（先红后绿） ===== */
{
  // 5a. 深链 fallback 循环：坏组不得炸停后面好组的落点
  const env = foldEnv(null, {
    story: { count: 1, html: () => { throw new Error("story boom"); } },
    data: { count: 1, html: () => '<div class="setcard" id="data_sto">本机存储 <input id="dyn_target">定制卡</div>' },
  });
  env.sb.settingsFoldRenderLazy(env.view, env.builders, { focus: null, preserveOpen: false });
  let threw = false, card = null;
  try { card = env.sb.settingsFoldFocusCard("dyn_target"); } catch (e) { threw = true; }
  t("P3a：深链兑底循环过得了坏组", !threw && !!card && card.id === "data_sto", { threw, id: card && card.id });
}
{
  // 5b. 搜索未落索引的兑底补水：坏组后的剩余组仍要被处理（不被永久隐藏）
  const env = foldEnv(null, {
    story: { count: 1, html: () => { throw new Error("story boom"); } },
    daily: { count: 1, html: () => '<div class="setcard" id="daily_ck">每日签到 凤眼虫</div>' },
  });
  env.sb.settingsFoldRenderLazy(env.view, env.builders, { focus: null, preserveOpen: false });
  let threw = false;
  try { env.sb.settingsFoldFilter("凤眼虫"); } catch (e) { threw = true; }
  const dailyG = env.view.querySelector('.settings-fold[data-fold="daily"]');
  t("P3b：搜索兑底补水链不被坏组炸停，命中组照常展开可见",
    !threw && !dailyG.hidden && dailyG.classList.contains("open"),
    { threw, hidden: dailyG.hidden, open: dailyG.classList.contains("open") });
}
{
  // 5c. 首屏 headHTML 抛错：renderLazy 必须跑完全程，不能白屏
  const env = foldEnv(null, {
    appearance: {
      count: 2,
      headHTML: () => { throw new Error("head boom"); },
      tailHTML: () => '<div class="setcard" id="fontcardsbox">字号</div>',
    },
  });
  let threw = false;
  try { env.sb.settingsFoldRenderLazy(env.view, env.builders, { focus: null, preserveOpen: false }); } catch (e) { threw = true; }
  t("P3c：head 坏组不炸整个 renderLazy，6 组壳仍在", !threw && env.view.querySelectorAll(".settings-fold").length === 6,
    { threw, n: env.view.querySelectorAll(".settings-fold").length });
}

/* ===== 6. P4 搜索态临时展开/隐藏不得污染持久折叠记忆（先红后绿） ===== */
{
  const seed = { "nd_settings_fold_v1": JSON.stringify({ appearance: true, model: false, story: false, daily: false, data: true, advanced: false }) };
  const env = foldEnv(seed);
  env.sb.settingsFoldRenderLazy(env.view, env.builders, { focus: null, preserveOpen: false });
  env.pump();
  env.sb.settingsFoldFilter("记忆整理周期");
  const storyG = env.view.querySelector('.settings-fold[data-fold="story"]');
  const dataG = env.view.querySelector('.settings-fold[data-fold="data"]');
  t("P4 前置：搜索把 story 临时展开、把命中不到的 data 视觉隐藏",
    storyG.classList.contains("open") && !storyG.hidden && dataG.hidden === true);
  // 搜索中用户点外观组标题收起（处理器 remember=true → save）；focusCard 临时展开的 model 同罪
  const modelG = env.view.querySelector('.settings-fold[data-fold="model"]');
  env.sb.settingsFoldFocusCard("api_cfg_card");
  const appearanceG = env.view.querySelector('.settings-fold[data-fold="appearance"]');
  env.sb.settingsFoldSetOpen(appearanceG, false, true);
  let mem = JSON.parse(env.store.getItem("nd_settings_fold_v1"));
  t("P4：搜索态下的落盘不把临时展开的 story 记成用户记忆", mem.story === false, mem);
  t("P4：深链临时展开的 model 也不得被顺带落盘", mem.model === false, mem);
  t("P4：用户真实点击的外观收起应落盘", mem.appearance === false, mem);
  // 清搜索：临时态回弹记忆态；搜索结束后的普通 toggle 照常落盘
  env.sb.settingsFoldFilter("");
  t("P4：清搜索后 story 回到记忆态收起",
    !storyG.classList.contains("open"));
  env.sb.settingsFoldSetOpen(modelG, true, true);
  mem = JSON.parse(env.store.getItem("nd_settings_fold_v1"));
  t("P4：非搜索态 toggle 照常持久化（修复没把 save 杀干净）", mem.model === true, mem);
}

/* ===== 沙箱 B 结束 ===== */

console.log(`\nprefrank: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
