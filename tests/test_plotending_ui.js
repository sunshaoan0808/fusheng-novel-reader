/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 原著线结局 UI 接线回归（源级守卫 + 轻量 VM/DOM 桩，无网络/无模型）。
 * 直接运行：node tests/test_plotending_ui.js
 * 覆盖：index/startup 顺序与计数 236/154/82、RP_PLOTENDING/RP_PLOTENDINGRUNTIME/app_plotending 在列、
 * openPlotending / runtime.open / buildPlan / candidates / settle / prompt / status、
 * 不自动打开、不自动 settle、textContent 与 esc、无未转义 HTML、无模型/网络、
 * 关闭按钮/Esc/遮罩、空计划/空候选“暂无”、app.js 仍 2998 行。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
function t(name, fn, extra){
  try{
    const ok = (typeof fn === "function") ? fn() : fn;
    if(ok) pass++;
    else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
  }catch(e){
    fail++;
    console.log("FAIL:", name, "—", (e && e.stack) || e);
  }
}
const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

const indexSrc = read("www/index.html");
const startupSrc = read("www/startup.js");
const uiSrc = read("www/js/app_plotending.js");
const appSrc = read("www/app.js");

const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
const physical = indexSrc.replace(/<!--[\s\S]*?-->/g, "");
const physicalScripts = [...physical.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);

/* ---------- 1. index / startup 计数与顺序 ---------- */
t("index 静态脚本数同步为 236（P2 新增 rp/plotending.js + rp/plotendingruntime.js + js/app_plotending.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("STARTUP-SOURCES 源数同步为 154（150 -> 154，物理脚本仍 82）",
  sources.length === 154, "当前 " + sources.length);
t("物理脚本数仍为 82（三脚本随 startup 打包，不新增物理请求）",
  physicalScripts.length === 82, "当前 " + physicalScripts.length);
t("index 按依赖顺序加载 plotending 模块与 app_plotending（模块在前、UI 在 app.js 前）",
  scripts.includes("rp/plotending.js")
  && scripts.includes("rp/plotendingruntime.js")
  && scripts.includes("js/app_plotending.js")
  && scripts.indexOf("rp/plotending.js") < scripts.indexOf("rp/plotendingruntime.js")
  && scripts.indexOf("rp/plotendingruntime.js") < scripts.indexOf("js/app_plotending.js")
  && scripts.indexOf("js/app_plotending.js") < scripts.indexOf("app.js"));
t("STARTUP-SOURCES 含三源，且顺序为 plotending -> plotendingruntime -> app_plotending",
  sources.includes("rp/plotending.js")
  && sources.includes("rp/plotendingruntime.js")
  && sources.includes("js/app_plotending.js")
  && sources.indexOf("rp/plotending.js") < sources.indexOf("rp/plotendingruntime.js")
  && sources.indexOf("rp/plotendingruntime.js") < sources.indexOf("js/app_plotending.js"));
t("www/startup.js 含三个新源与 RP_PLOTENDING/RP_PLOTENDINGRUNTIME/openPlotending 标记",
  startupSrc.includes("STARTUP: rp/plotending.js")
  && startupSrc.includes("STARTUP: rp/plotendingruntime.js")
  && startupSrc.includes("STARTUP: js/app_plotending.js")
  && startupSrc.includes("RP_PLOTENDING = api")
  && startupSrc.includes("globalThis.RP_PLOTENDINGRUNTIME = api")
  && startupSrc.includes("openPlotending"));

/* ---------- 2. app_plotending 源级守卫 ---------- */
t("UI 提供 openPlotending 并调用 RP_STORYRUNTIME.open / buildPlan / candidates / settle / prompt / status",
  /function openPlotending\(/.test(uiSrc)
  && /globalThis\.openPlotending\s*=\s*openPlotending/.test(uiSrc)
  && /RP_STORYRUNTIME\.open\(/.test(uiSrc)
  && /RP_PLOTENDINGRUNTIME\.buildPlan\(/.test(uiSrc)
  && /RP_PLOTENDINGRUNTIME\.candidates\(/.test(uiSrc)
  && /RP_PLOTENDINGRUNTIME\.settle\(/.test(uiSrc)
  && /RP_PLOTENDINGRUNTIME\.prompt\(/.test(uiSrc)
  && /RP_PLOTENDINGRUNTIME\.status\(/.test(uiSrc));
t("sessionId 取 CHAT.travId 并回退 CHAT.trav.id，仅在 traverse 显示入口",
  /c\.mode\s*!==\s*"traverse"/.test(uiSrc) && /c\.travId/.test(uiSrc)
  && /c\.trav\.id/.test(uiSrc)
  && /cb-tools/.test(uiSrc) && /chead-main/.test(uiSrc));
t("buildPlan/candidates/settle 均传 {runId: sessionId}，不硬编码 story_id/runId",
  /buildPlan\([^)]*\{\s*runId\s*:\s*sid\s*\}/.test(uiSrc)
  && /candidates\([^)]*\{\s*runId\s*:\s*sid\s*\}/.test(uiSrc)
  && /runId\s*:\s*ctx\.sid/.test(uiSrc)
  && /var opts = \{ runId: ctx\.sid \}/.test(uiSrc)
  && !/synthetic-pilot|sess-|story_id\s*:/.test(uiSrc));
t("UI 使用 esc()/textContent 渲染，无未转义 HTML 拼接、无内联 onclick",
  /function _esc\(/.test(uiSrc) && /esc\s*:\s*_esc/.test(uiSrc) && /\.textContent\s*=/.test(uiSrc)
  && !/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML/.test(uiSrc)
  && !/\$\{/.test(uiSrc)
  && !/\bonclick\s*=/i.test(uiSrc));
t("候选/结论文本只经 textContent 写入（pre.textContent / _el textContent）",
  /pre\.textContent\s*=\s*_txt\(promptText\)/.test(uiSrc)
  && /el\.textContent\s*=\s*_txt\(text\)/.test(uiSrc)
  && /_renderResult\(ctx, true/.test(uiSrc));
t("UI 无模型/网络/动态执行/外部依赖",
  !/\bLLM\b|\bRP_NET\b|\bfetch\s*\(|XMLHttpRequest|WebSocket|\beval\s*\(|new\s+Function\b|require\s*\(|import\s+/.test(uiSrc)
  && !/https?:\/\//i.test(uiSrc));
t("UI 不写聊天/不写 state/不直接写存储（不自动 settle）",
  !/localStorage|sessionStorage|saveJSON|getHist|commitEvidence|advanceChapter|RP_STORYSTATE\.save|RP_STORYRUNTIME\.(?:commit|advance)/.test(uiSrc)
  && !/CHAT\s*(?:=|\.mode\s*=|\.travId\s*=)/.test(uiSrc));
t("UI 源码加载期不自动调用 openPlotending / _settleCandidate",
  !/\n\s{0,4}openPlotending\s*\(/.test(uiSrc)
  && !/\n\s{0,4}_settleCandidate\s*\(/.test(uiSrc));
t("app.js 行数仍为 2998（不修改 app.js）", (() => {
  const n = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
  return n === 2998;
})(), "当前行数变化");

/* ---------- 3. 最小 DOM 桩 ---------- */
function makeEnv(globals, opts){
  const o = opts || {};
  let moCb = null;
  const docListeners = {};
  const createdTags = [];

  function findById(node, id){
    if(node.id === id) return node;
    for(const c of node.children || []){
      const hit = findById(c, id);
      if(hit) return hit;
    }
    return null;
  }
  function findAll(node, pred, out){
    out = out || [];
    for(const c of node.children || []){
      if(pred(c)) out.push(c);
      findAll(c, pred, out);
    }
    return out;
  }
  function matches(el, sel){
    if(!sel) return false;
    if(sel.charAt(0) === "#") return el.id === sel.slice(1);
    if(sel.charAt(0) === ".") return (" " + el.className + " ").indexOf(" " + sel.slice(1) + " ") >= 0;
    return String(el.tagName).toLowerCase() === sel.toLowerCase();
  }
  class El {
    constructor(tag){
      this.tagName = String(tag).toUpperCase();
      this.id = "";
      this._className = "";
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this._text = "";
      this.type = "";
      this.style = {};
    }
    get className(){ return this._className; }
    set className(v){ this._className = v == null ? "" : String(v); }
    get firstChild(){ return this.children[0] || null; }
    get textContent(){
      let s = this._text;
      for(const c of this.children) s += c.textContent;
      return s;
    }
    set textContent(v){
      for(const c of this.children) c.parentNode = null;
      this.children = [];
      this._text = v == null ? "" : String(v);
    }
    appendChild(c){
      if(c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    removeChild(c){
      const i = this.children.indexOf(c);
      if(i >= 0){ this.children.splice(i, 1); c.parentNode = null; }
      return c;
    }
    remove(){ if(this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v){
      this.attrs[k] = String(v);
      if(k === "id") this.id = String(v);
      if(k === "class") this.className = String(v);
      if(k === "type") this.type = String(v);
    }
    getAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k); }
    addEventListener(type, fn){ (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn){
      const a = this.listeners[type] || [];
      const i = a.indexOf(fn);
      if(i >= 0) a.splice(i, 1);
    }
    click(){
      const ev = { target: this, stopPropagation(){} };
      (this.listeners.click || []).slice().forEach(fn => fn(ev));
    }
    querySelector(sel){
      const hit = findAll(this, el => matches(el, sel));
      return hit[0] || null;
    }
    querySelectorAll(sel){ return findAll(this, el => matches(el, sel)); }
  }

  const body = new El("body");
  const head = new El("head");
  const documentElement = new El("html");
  const doc = {
    body, head, documentElement,
    createElement(tag){ createdTags.push(String(tag).toLowerCase()); return new El(tag); },
    getElementById(id){
      return findById(body, id) || findById(head, id) || findById(documentElement, id);
    },
    querySelector(sel){
      return body.querySelector(sel) || head.querySelector(sel) || documentElement.querySelector(sel);
    },
    querySelectorAll(sel){
      return findAll(body, el => matches(el, sel))
        .concat(findAll(head, el => matches(el, sel)))
        .concat(findAll(documentElement, el => matches(el, sel)));
    },
    addEventListener(type, fn){ (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn){
      const a = docListeners[type] || [];
      const i = a.indexOf(fn);
      if(i >= 0) a.splice(i, 1);
    },
    dispatch(type, ev){ (docListeners[type] || []).slice().forEach(fn => fn(ev)); }
  };
  function MO(cb){ moCb = cb; }
  MO.prototype.observe = function(){ this.observed = true; };
  MO.prototype.disconnect = function(){};

  const ctx = Object.assign({
    console, document: doc, setTimeout(fn){ fn(); return 0; }, clearTimeout(){},
    MutationObserver: MO
  }, globals || {});
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const env = {
    ctx, doc, body, head, createdTags,
    load(){ vm.runInContext(uiSrc, ctx, { filename: "js/app_plotending.js" }); return env; },
    addHost(cls){
      const host = doc.createElement("div");
      host.className = cls;
      body.appendChild(host);
      return host;
    },
    triggerMutation(){ if(typeof moCb === "function") moCb([]); },
    byClass(cls, root){ return findAll(root || body, el => (" " + el.className + " ").indexOf(" " + cls + " ") >= 0); },
    docListenerCount(type){ return (docListeners[type] || []).length; },
    fire(el, type, ev){ (el.listeners[type] || []).slice().forEach(fn => fn(ev)); }
  };
  return env;
}

const AUTHORING = { story_id: "fixture-story", version: 1 };
const STORY = {
  story_id: "fixture-story", version: 1, title: "合成故事",
  chapters: [{ chapter_id: "ch-9", title: "未解锁的未来章标题", objective: "未来目标" }]
};
const STATE = {
  story_id: "fixture-story", story_version: 1, session_id: "sess-1",
  chapter_id: "ch-1", scene_id: "sc-1", state_version: 3,
  futureSecret: "未来隐藏内容不应显示"
};

function planResult(overrides){
  return Object.assign({
    ok: true,
    run_id: "sess-1",
    chapter_id: "ch-1",
    plan: [
      {
        eventId: "ev-1",
        original: { title: "旧事件 <b>粗</b>", actorIds: [], dependsOn: [] },
        status: "invalidated",
        replacement: { title: "改道：旧事件 <script>bad()</script>", actorIds: [], dependsOn: [], reason: "因改写「旧事件」<img src=x onerror=1> 已失效" }
      },
      {
        eventId: "ev-2",
        original: { title: "第二旧事件", actorIds: [], dependsOn: [] },
        status: "replaced",
        replacement: { title: "后续：第二旧事件", actorIds: [], dependsOn: [], reason: "已被分支替代" }
      }
    ]
  }, overrides || {});
}
function candidateList(){
  return [
    {
      id: "branch-aftermath", title: "余波 <b>收束</b>", tone: "bittersweet",
      summary: "说明 <img src=x onerror=1> 与余波", basis: "依据 <script>bad()</script>", canonical: false
    },
    {
      id: "branch-rebuild", title: "另起新局", tone: "hopeful",
      summary: "重排后续", basis: "依据二", canonical: false
    },
    {
      id: "branch-open", title: "未竟留白", tone: "open",
      summary: "开放余波", basis: "依据三", canonical: false
    }
  ];
}
function makeStubs(over){
  const o = over || {};
  const calls = { open: [], plan: [], cands: [], settle: [], prompt: [], status: [] };
  const stubs = {
    openCalls: calls.open, planCalls: calls.plan, candCalls: calls.cands,
    settleCalls: calls.settle, promptCalls: calls.prompt, statusCalls: calls.status,
    RP_STORYRUNTIME: {
      open(sid, auth){
        calls.open.push([sid, auth]);
        if(o.open) return o.open(sid, auth, calls.open.length);
        return { ok: true, story: STORY, state: STATE };
      }
    },
    RP_PLOTENDINGRUNTIME: {
      buildPlan(story, state, opts){
        calls.plan.push([story, state, opts]);
        if(o.buildPlan) return o.buildPlan(story, state, opts);
        return planResult();
      },
      candidates(story, state, opts){
        calls.cands.push([story, state, opts]);
        if(o.candidates) return o.candidates(story, state, opts);
        return candidateList();
      },
      settle(story, state, candidate, opts){
        calls.settle.push([story, state, candidate, opts]);
        if(o.settle) return o.settle(story, state, candidate, opts);
        return { ok: true, run_id: "sess-1", settled: { id: candidate.id, title: candidate.title } };
      },
      prompt(story, state, opts){
        calls.prompt.push([story, state, opts]);
        if(o.prompt) return o.prompt(story, state, opts);
        return "【已结算分支结局（非原著结局）】「余波 <b>收束</b>」";
      },
      status(story, state, opts){
        calls.status.push([story, state, opts]);
        if(o.status) return o.status(story, state, opts);
        return { run_id: "sess-1", hasSettled: true, endingId: "branch-aftermath", title: "余波 <b>收束</b>" };
      }
    }
  };
  return stubs;
}

/* ---------- 4. 加载不自动打开 / 无数据隐藏与无操作 / 注入 ---------- */
t("加载时不自动打开 overlay，不调用 runtime.open/buildPlan/candidates/settle/prompt/status", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), false);
  assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  assert.strictEqual(S.openCalls.length, 0);
  assert.strictEqual(S.planCalls.length, 0);
  assert.strictEqual(S.candCalls.length, 0);
  assert.strictEqual(S.settleCalls.length, 0);
  assert.strictEqual(S.promptCalls.length, 0);
  assert.strictEqual(S.statusCalls.length, 0);
  assert.ok(env.doc.getElementById("plotendingEntryBtn"));
  return true;
});

t("无 traverse/authoring/runtime/plotendingruntime 时按钮隐藏且点击无操作", () => {
  const base = {
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  };
  const cases = [
    Object.assign({}, base, makeStubs(), { CHAT: { mode: "chat", travId: "sess-1" } }),
    Object.assign({}, base, makeStubs(), { __FS_STORY_PILOT_AUTHORING__: null }),
    Object.assign({}, base, makeStubs(), { RP_STORYRUNTIME: null }),
    Object.assign({}, base, makeStubs(), { RP_PLOTENDINGRUNTIME: null }),
    Object.assign({}, base, makeStubs(), {
      RP_PLOTENDINGRUNTIME: { buildPlan(){}, candidates(){}, settle(){}, prompt(){} }
    })
  ];
  for(const g of cases){
    const env = makeEnv(g);
    env.addHost("cb-tools");
    env.load();
    assert.strictEqual(env.doc.getElementById("plotendingEntryBtn"), null);
    assert.strictEqual(env.ctx.openPlotending(), null);
    assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  }
  return true;
});

t("runtime.open 失败/无数据时点击不打开、不抛、不调用 buildPlan/candidates", () => {
  const S = makeStubs({ open(){ return { ok: false, code: "no_state" }; } });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("plotendingEntryBtn");
  assert.ok(btn);
  btn.click();
  assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), false);
  assert.strictEqual(S.openCalls.length, 1);
  assert.strictEqual(S.planCalls.length, 0);
  assert.strictEqual(S.candCalls.length, 0);
  assert.strictEqual(S.settleCalls.length, 0);
  return true;
});

t("工具条稍后出现时通过 MutationObserver 注入入口；离开 traverse 后移除", () => {
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-3" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, makeStubs()));
  env.load();
  assert.strictEqual(env.doc.getElementById("plotendingEntryBtn"), null);
  const host = env.addHost("cb-tools");
  env.triggerMutation();
  const btn = env.doc.getElementById("plotendingEntryBtn");
  assert.ok(btn);
  assert.strictEqual(btn.textContent, "🎭 原著结局");
  assert.strictEqual(btn.parentNode, host);
  env.ctx.CHAT.mode = "chat";
  env.ctx.PlotendingUI.ensureEntry();
  assert.strictEqual(env.doc.getElementById("plotendingEntryBtn"), null);
  return true;
});

/* ---------- 5. 打开/候选/结算/去剧透/关闭（VM 行为） ---------- */
t("点击入口打开 overlay：session/authoring/buildPlan/candidates 参数/无自动选择或结算/文本转义/去剧透", () => {
  const S = makeStubs();
  const stateBefore = JSON.stringify(STATE);
  const storyBefore = JSON.stringify(STORY);
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  const host = env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("plotendingEntryBtn");
  assert.ok(btn);
  assert.strictEqual(btn.getAttribute("onclick"), null);
  assert.strictEqual(btn.parentNode, host);
  btn.click();
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), true);
  assert.strictEqual(S.openCalls.length, 1);
  assert.strictEqual(S.openCalls[0][0], "sess-42");
  assert.strictEqual(S.openCalls[0][1], AUTHORING);
  assert.strictEqual(S.planCalls.length, 1);
  assert.strictEqual(S.planCalls[0][0], STORY);
  assert.strictEqual(S.planCalls[0][1], STATE);
  assert.strictEqual(S.planCalls[0][2].runId, "sess-42");
  assert.strictEqual(Object.keys(S.planCalls[0][2]).length, 1);
  assert.strictEqual(S.candCalls.length, 1);
  assert.strictEqual(S.candCalls[0][0], STORY);
  assert.strictEqual(S.candCalls[0][1], STATE);
  assert.strictEqual(S.candCalls[0][2].runId, "sess-42");
  assert.strictEqual(Object.keys(S.candCalls[0][2]).length, 1);
  assert.strictEqual(S.settleCalls.length, 0);
  assert.strictEqual(S.promptCalls.length, 0);
  assert.strictEqual(S.statusCalls.length, 0);

  const overlay = env.doc.getElementById("plotendingOverlay");
  assert.ok(overlay);
  assert.ok(env.doc.getElementById("plotendingStyle"));
  const text = overlay.textContent;
  assert.ok(text.indexOf("当前章：ch-1 · 重排计划 2 项") >= 0);
  assert.ok(text.indexOf("旧事件 <b>粗</b>") >= 0);
  assert.ok(text.indexOf("已失效") >= 0);
  assert.ok(text.indexOf("已替代") >= 0);
  assert.ok(text.indexOf("改道：旧事件 <script>bad()</script>") >= 0);
  assert.ok(text.indexOf("因改写「旧事件」<img src=x onerror=1> 已失效") >= 0);
  assert.ok(text.indexOf("余波 <b>收束</b>") >= 0);
  assert.ok(text.indexOf("说明 <img src=x onerror=1> 与余波") >= 0);
  assert.ok(text.indexOf("依据 <script>bad()</script>") >= 0);
  assert.ok(text.indexOf("另起新局") >= 0);
  assert.ok(text.indexOf("未竟留白") >= 0);
  assert.ok(text.indexOf("结算此结局") >= 0);
  assert.ok(text.indexOf("不会自动选择或自动结算") >= 0);
  /* 未解锁章/未来内容不显示 */
  ["未解锁的未来章标题", "未来目标", "未来隐藏内容不应显示"].forEach(x => {
    assert.ok(text.indexOf(x) < 0, "泄露未来内容: " + x);
  });
  const candTitles = env.byClass("pe-cand-title", overlay);
  assert.strictEqual(candTitles.length, 3);
  assert.strictEqual(candTitles[0].textContent, "余波 <b>收束</b>");
  const pre = env.byClass("pe-prompt", overlay);
  assert.strictEqual(pre.length, 0);
  assert.ok(env.createdTags.every(tag => ["div", "span", "button", "style", "section", "h3", "pre"].includes(tag)),
    "出现意外标签: " + env.createdTags.join(","));
  assert.ok(!env.createdTags.includes("script") && !env.createdTags.includes("img") && !env.createdTags.includes("b"));
  assert.strictEqual(JSON.stringify(STATE), stateBefore);
  assert.strictEqual(JSON.stringify(STORY), storyBefore);
  return true;
});

t("空计划与无候选时明确显示“暂无”，不自动选择/结算", () => {
  const S = makeStubs({
    buildPlan(){ return { ok: true, run_id: "sess-1", chapter_id: "ch-1", plan: [] }; },
    candidates(){ return []; }
  });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("plotendingEntryBtn").click();
  const text = env.doc.getElementById("plotendingOverlay").textContent;
  assert.ok(text.indexOf("暂无重排计划") >= 0);
  assert.ok(text.indexOf("暂无结局候选") >= 0);
  assert.strictEqual(env.byClass("pe-settle-btn").length, 0);
  assert.strictEqual(S.settleCalls.length, 0);
  return true;
});

t("点击第 2 个候选的「结算此结局」才调用 settle(story,state,candidate,{runId})，成功展示 status/prompt", () => {
  const S = makeStubs({
    prompt(){ return "【已结算分支结局（非原著结局）】「另起新局」<b>prompt</b>"; },
    status(){ return { run_id: "sess-42", hasSettled: true, endingId: "branch-rebuild", title: "另起新局" }; }
  });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  const stateBefore = JSON.stringify(STATE);
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("plotendingEntryBtn").click();
  assert.strictEqual(S.settleCalls.length, 0);
  const buttons = env.byClass("pe-settle-btn");
  assert.strictEqual(buttons.length, 3);
  const cand2 = candidateList()[1];
  buttons[1].click();
  assert.strictEqual(S.settleCalls.length, 1);
  assert.strictEqual(S.settleCalls[0][0], STORY);
  assert.strictEqual(S.settleCalls[0][1], STATE);
  assert.strictEqual(JSON.stringify(S.settleCalls[0][2]), JSON.stringify(cand2));
  assert.strictEqual(S.settleCalls[0][3].runId, "sess-42");
  assert.strictEqual(Object.keys(S.settleCalls[0][3]).length, 1);
  assert.strictEqual(S.promptCalls.length, 1);
  assert.strictEqual(S.promptCalls[0][2].runId, "sess-42");
  assert.strictEqual(S.statusCalls.length, 1);
  assert.strictEqual(S.statusCalls[0][2].runId, "sess-42");
  const result = env.doc.getElementById("plotendingResult");
  assert.ok(result);
  const text = result.textContent;
  assert.ok(text.indexOf("已结算：另起新局（branch-rebuild）") >= 0);
  assert.ok(text.indexOf("【已结算分支结局（非原著结局）】「另起新局」<b>prompt</b>") >= 0);
  const pre = env.byClass("pe-prompt", result);
  assert.strictEqual(pre.length, 1);
  assert.strictEqual(pre[0].textContent, "【已结算分支结局（非原著结局）】「另起新局」<b>prompt</b>");
  /* 未点其他候选，不额外结算 */
  assert.strictEqual(S.settleCalls.length, 1);
  assert.strictEqual(JSON.stringify(STATE), stateBefore);
  assert.strictEqual(env.doc.getElementById("plotendingOverlay").textContent.indexOf("秘密"), -1);
  return true;
});

t("结算失败显示短错误（错误码），不调用 prompt/status，不抛", () => {
  const S = makeStubs({
    settle(){ return { ok: false, code: "invalid_ending", errors: [{ message: "x" }] }; }
  });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("plotendingEntryBtn").click();
  env.byClass("pe-settle-btn")[0].click();
  assert.strictEqual(S.settleCalls.length, 1);
  assert.strictEqual(S.promptCalls.length, 0);
  assert.strictEqual(S.statusCalls.length, 0);
  const result = env.doc.getElementById("plotendingResult");
  assert.ok(result);
  assert.strictEqual(result.textContent, "结算失败：invalid_ending");
  assert.ok((" " + result.className + " ").indexOf(" pe-result-err ") >= 0);
  return true;
});

t("CHAT.travId 缺失时回退 CHAT.trav.id", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", trav: { id: "trav-9" } },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("plotendingEntryBtn").click();
  assert.strictEqual(S.openCalls.length, 1);
  assert.strictEqual(S.openCalls[0][0], "trav-9");
  assert.strictEqual(S.planCalls[0][2].runId, "trav-9");
  assert.strictEqual(S.candCalls[0][2].runId, "trav-9");
  return true;
});

t("关闭按钮 / Esc / 点击遮罩关闭，点面板不关闭；关闭后移除 keydown 监听", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-7" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("plotendingEntryBtn");

  btn.click();
  let overlay = env.doc.getElementById("plotendingOverlay");
  assert.ok(overlay);
  env.byClass("pe-close", overlay)[0].click();
  assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), false);
  assert.strictEqual(env.docListenerCount("keydown"), 0);

  btn.click();
  overlay = env.doc.getElementById("plotendingOverlay");
  env.doc.dispatch("keydown", { key: "Escape" });
  assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), false);
  assert.strictEqual(env.docListenerCount("keydown"), 0);

  btn.click();
  overlay = env.doc.getElementById("plotendingOverlay");
  overlay.click();
  assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), false);

  btn.click();
  overlay = env.doc.getElementById("plotendingOverlay");
  const panel = env.byClass("pe-panel", overlay)[0];
  env.fire(overlay, "click", { target: panel });
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), true);
  env.doc.dispatch("keydown", { key: "Esc" });
  assert.strictEqual(env.ctx.PlotendingUI.isOpen(), false);
  assert.strictEqual(env.doc.getElementById("plotendingOverlay"), null);
  assert.strictEqual(S.settleCalls.length, 0);
  return true;
});

console.log("plotending_ui: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
