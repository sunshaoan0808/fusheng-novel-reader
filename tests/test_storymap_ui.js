/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* P1-14 · Story Map 章节地图 UI 接线回归（源级守卫 + 轻量 VM/DOM 桩，无网络/无模型）。
 * 直接运行：node tests/test_storymap_ui.js
 * 覆盖：index/startup 顺序与计数 236/154/82、RP_STORYMAP 与 app_storymap 在列、
 * openStoryMap / RP_STORYMAP.build / revealLockedTitles:false / esc+textContent、
 * 无未转义 HTML、app.js 仍 2998 行、不自动打开、无模型/网络/聊天/state 写入；
 * VM 验证打开/关闭（按钮/Esc/遮罩）、锁定章去剧透、无数据隐藏/点击无操作。 */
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
const uiSrc = read("www/js/app_storymap.js");
const appSrc = read("www/app.js");

const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
const physical = indexSrc.replace(/<!--[\s\S]*?-->/g, "");
const physicalScripts = [...physical.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);

/* ---------- 1. index / startup 计数与顺序 ---------- */
t("index 静态脚本数同步为 236（P1-14 新增 rp/storymap.js 与 js/app_storymap.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("STARTUP-SOURCES 源数同步为 154（150 -> 154，物理脚本仍 82）",
  sources.length === 154, "当前 " + sources.length);
t("物理脚本数仍为 82（两脚本随 startup 打包，不新增物理请求）",
  physicalScripts.length === 82, "当前 " + physicalScripts.length);
t("index 按依赖顺序加载 rp/storymap.js 与 js/app_storymap.js（均位于 app.js 之前）",
  scripts.includes("rp/storymap.js") && scripts.includes("js/app_storymap.js")
  && scripts.indexOf("rp/storymap.js") > scripts.indexOf("rp/storystate.js")
  && scripts.indexOf("rp/storymap.js") > scripts.indexOf("rp/storyengine.js")
  && scripts.indexOf("rp/storymap.js") < scripts.indexOf("js/app_storymap.js")
  && scripts.indexOf("js/app_storymap.js") < scripts.indexOf("app.js"));
t("STARTUP-SOURCES 含 RP_STORYMAP 与 app_storymap，且顺序为 storymap -> app_storymap",
  sources.includes("rp/storymap.js") && sources.includes("js/app_storymap.js")
  && sources.indexOf("rp/storymap.js") < sources.indexOf("js/app_storymap.js"));
t("www/startup.js 含两个新源与 RP_STORYMAP/openStoryMap 标记",
  startupSrc.includes("STARTUP: rp/storymap.js")
  && startupSrc.includes("STARTUP: js/app_storymap.js")
  && startupSrc.includes("globalThis.RP_STORYMAP = api")
  && startupSrc.includes("openStoryMap"));

/* ---------- 2. app_storymap 源级守卫 ---------- */
t("UI 提供 openStoryMap 并调用 RP_STORYRUNTIME.open / RP_STORYMAP.build(...,{revealLockedTitles:false})",
  /function openStoryMap\(/.test(uiSrc)
  && /globalThis\.openStoryMap\s*=\s*openStoryMap/.test(uiSrc)
  && /RP_STORYRUNTIME\.open\(/.test(uiSrc)
  && /RP_STORYMAP\.build\(/.test(uiSrc)
  && /revealLockedTitles\s*:\s*false/.test(uiSrc));
t("sessionId 取 CHAT.travId，且仅在 traverse 显示入口",
  /c\.mode\s*!==\s*"traverse"/.test(uiSrc) && /c\.travId/.test(uiSrc)
  && /cb-tools/.test(uiSrc) && /chead-main/.test(uiSrc));
t("UI 使用 esc()/textContent 渲染，无未转义 HTML 拼接、无内联 onclick",
  /function _esc\(/.test(uiSrc) && /esc\s*:\s*_esc/.test(uiSrc) && /\.textContent\s*=/.test(uiSrc)
  && !/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML/.test(uiSrc)
  && !/\$\{/.test(uiSrc)
  && !/\bonclick\s*=/i.test(uiSrc));
t("UI 无模型/网络/动态执行/外部依赖",
  !/\bLLM\b|\bRP_NET\b|\bfetch\s*\(|XMLHttpRequest|WebSocket|\beval\s*\(|new\s+Function\b|require\s*\(|import\s+/.test(uiSrc)
  && !/https?:\/\//i.test(uiSrc));
t("UI 不写聊天/不写 state/不改剧情（仅只读 open/build，无 commit/advance/save）",
  !/localStorage|sessionStorage|saveJSON|getHist|commitEvidence|advanceChapter|RP_FATELINE\.save|RP_STORYRUNTIME\.(?:commit|advance)/.test(uiSrc)
  && !/CHAT\s*(?:=|\.mode\s*=|\.travId\s*=)/.test(uiSrc));
t("app.js 行数仍为 2998（不修改 app.js）", (() => {
  const n = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
  return n === 2998;
})(), "当前行数变化");
t("UI 源码加载期不自动调用 openStoryMap", !/\n\s{0,4}openStoryMap\s*\(/.test(uiSrc));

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
    ctx, doc, body, head,
    createdTags,
    load(){ vm.runInContext(uiSrc, ctx, { filename: "js/app_storymap.js" }); return env; },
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

const AUTHORING = { story_id: "synthetic-pilot", version: 1 };
const STORY = { story_id: "synthetic-pilot", version: 1 };
const STATE = { story_id: "synthetic-pilot", story_version: 1, chapter_id: "ch-2" };

function builtMap(){
  return {
    ok: true,
    story_id: "synthetic-pilot",
    summary: { total: 3, complete: 1, unlocked: 2, current: 1, percent: 33 },
    chapters: [
      { chapter_id: "ch-1", order: 1, locked: false, status: "complete",
        complete: true, current: false, title: "第一章 <b>&", objective: "旧目标",
        progress: { completed: 2, required: 2, total: 2 } },
      { chapter_id: "ch-2", order: 2, locked: false, status: "current",
        complete: false, current: true,
        title: "第二章 <img src=x onerror=1>",
        objective: "目标 <script>bad()</script>",
        progress: { completed: 1, required: 3, total: 3 } },
      { chapter_id: "ch-3", order: 3, locked: true, status: "locked",
        title: "秘密标题", objective: "秘密目标", anchors: ["A9"],
        events: ["E9"], scenes: ["S9"],
        progress: { completed: 0, required: 2, total: 2 } }
    ]
  };
}

/* ---------- 4. 加载不自动打开 / 无数据隐藏、点击无操作 ---------- */
t("加载时不自动打开 overlay，也不调用 runtime.open/build", () => {
  const calls = { open: 0, build: 0 };
  const env = makeEnv({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: { open(){ calls.open++; return { ok: true, story: STORY, state: STATE }; } },
    RP_STORYMAP: { build(){ calls.build++; return builtMap(); } }
  });
  env.addHost("cb-tools");
  env.load();
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), false);
  assert.strictEqual(env.doc.getElementById("storyMapOverlay"), null);
  assert.strictEqual(calls.open, 0);
  assert.strictEqual(calls.build, 0);
  assert.ok(env.doc.getElementById("storyMapEntryBtn"));
  return true;
});

t("无 traverse/authoring/runtime 时按钮隐藏且点击无操作", () => {
  const cases = [
    { CHAT: { mode: "chat", travId: "sess-1" }, __FS_STORY_PILOT_AUTHORING__: AUTHORING,
      RP_STORYRUNTIME: { open(){ throw new Error("should not call"); } },
      RP_STORYMAP: { build(){ throw new Error("should not call"); } } },
    { CHAT: { mode: "traverse", travId: "sess-1" },
      RP_STORYRUNTIME: { open(){ throw new Error("should not call"); } },
      RP_STORYMAP: { build(){ throw new Error("should not call"); } } },
    { CHAT: { mode: "traverse", travId: "sess-1" }, __FS_STORY_PILOT_AUTHORING__: AUTHORING,
      RP_STORYMAP: { build(){ throw new Error("should not call"); } } }
  ];
  for(const g of cases){
    const env = makeEnv(g);
    env.addHost("cb-tools");
    env.load();
    assert.strictEqual(env.doc.getElementById("storyMapEntryBtn"), null);
    assert.strictEqual(env.ctx.openStoryMap(), null);
    assert.strictEqual(env.doc.getElementById("storyMapOverlay"), null);
  }
  return true;
});

t("runtime.open 失败/坏 build 时点击无操作、不抛", () => {
  let opens = 0;
  const env = makeEnv({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: { open(){ opens++; return { ok: false, code: "no_state" }; } },
    RP_STORYMAP: { build(){ return { ok: false, code: "invalid_story" }; } }
  });
  env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("storyMapEntryBtn");
  assert.ok(btn);
  btn.click();
  assert.strictEqual(opens, 1);
  assert.strictEqual(env.doc.getElementById("storyMapOverlay"), null);
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), false);
  const env2 = makeEnv({
    CHAT: { mode: "traverse", travId: "sess-2" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: { open(){ return { ok: true, story: STORY, state: STATE }; } },
    RP_STORYMAP: { build(){ return { ok: false, code: "invalid_state" }; } }
  });
  env2.addHost("cb-tools");
  env2.load();
  env2.doc.getElementById("storyMapEntryBtn").click();
  assert.strictEqual(env2.doc.getElementById("storyMapOverlay"), null);
  return true;
});

t("工具条稍后出现时通过 MutationObserver 注入入口；离开 traverse 后移除", () => {
  const env = makeEnv({
    CHAT: { mode: "traverse", travId: "sess-3" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: { open(){ return { ok: true, story: STORY, state: STATE }; } },
    RP_STORYMAP: { build(){ return builtMap(); } }
  });
  env.load();
  assert.strictEqual(env.doc.getElementById("storyMapEntryBtn"), null);
  const host = env.addHost("cb-tools");
  env.triggerMutation();
  const btn = env.doc.getElementById("storyMapEntryBtn");
  assert.ok(btn);
  assert.strictEqual(btn.textContent, "🗺 章节地图");
  assert.strictEqual(btn.parentNode, host);
  env.ctx.CHAT.mode = "chat";
  env.ctx.StoryMapUI.ensureEntry();
  assert.strictEqual(env.doc.getElementById("storyMapEntryBtn"), null);
  return true;
});

/* ---------- 5. 打开/渲染/去剧透/关闭（VM 行为） ---------- */
t("点击入口打开 overlay：session/authoring/build 选项/摘要/当前章/锁定去剧透/无 HTML 注入", () => {
  const openCalls = [], buildCalls = [];
  const env = makeEnv({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: {
      open(sid, auth){ openCalls.push([sid, auth]); return { ok: true, story: STORY, state: STATE }; }
    },
    RP_STORYMAP: {
      build(story, state, opts){ buildCalls.push([story, state, opts]); return builtMap(); }
    }
  });
  const host = env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("storyMapEntryBtn");
  assert.ok(btn);
  assert.strictEqual(btn.getAttribute("onclick"), null);
  assert.strictEqual((btn.listeners.click || []).length, 1);
  assert.strictEqual(btn.parentNode, host);
  btn.click();
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), true);
  assert.strictEqual(openCalls.length, 1);
  assert.strictEqual(openCalls[0][0], "sess-42");
  assert.strictEqual(openCalls[0][1], AUTHORING);
  assert.strictEqual(buildCalls.length, 1);
  assert.strictEqual(buildCalls[0][0], STORY);
  assert.strictEqual(buildCalls[0][1], STATE);
  assert.strictEqual(buildCalls[0][2].revealLockedTitles, false);
  assert.strictEqual(Object.keys(buildCalls[0][2]).length, 1);
  const overlay = env.doc.getElementById("storyMapOverlay");
  assert.ok(overlay);
  assert.ok(env.doc.getElementById("storyMapStyle"));
  const text = overlay.textContent;
  assert.ok(text.indexOf("已完成 1/3 章 · 进度 33%") >= 0);
  assert.ok(text.indexOf("当前章") >= 0);
  assert.ok(text.indexOf("必要锚点：完 1/3") >= 0);
  const curTitle = env.byClass("sm-current-title", overlay)[0];
  assert.strictEqual(curTitle.textContent, "第二章 <img src=x onerror=1>");
  const curObj = env.byClass("sm-current-obj", overlay)[0];
  assert.strictEqual(curObj.textContent, "目标：目标 <script>bad()</script>");
  assert.ok(text.indexOf("秘密标题") < 0 && text.indexOf("秘密目标") < 0
    && text.indexOf("A9") < 0 && text.indexOf("E9") < 0 && text.indexOf("S9") < 0);
  const lockedRows = env.byClass("sm-locked", overlay);
  assert.strictEqual(lockedRows.length, 1);
  assert.ok(lockedRows[0].textContent.indexOf("第 3 章") >= 0);
  assert.ok(lockedRows[0].textContent.indexOf("未解锁") >= 0);
  assert.strictEqual(env.byClass("sm-row-title", lockedRows[0]).length, 0);
  assert.strictEqual(env.byClass("sm-prog", lockedRows[0]).length, 0);
  assert.ok(env.createdTags.every(tag => ["div", "span", "button", "style"].includes(tag)));
  return true;
});

t("关闭按钮 / Esc / 点击遮罩关闭，点面板不关闭；不写 state/聊天", () => {
  let runtimeCalls = [];
  const env = makeEnv({
    CHAT: { mode: "traverse", travId: "sess-7" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING,
    RP_STORYRUNTIME: {
      open(){ runtimeCalls.push("open"); return { ok: true, story: STORY, state: STATE }; }
    },
    RP_STORYMAP: { build(){ return builtMap(); } }
  });
  env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("storyMapEntryBtn");

  btn.click();
  let overlay = env.doc.getElementById("storyMapOverlay");
  env.byClass("sm-close", overlay)[0].click();
  assert.strictEqual(env.doc.getElementById("storyMapOverlay"), null);
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), false);
  assert.strictEqual(env.docListenerCount("keydown"), 0);

  btn.click();
  overlay = env.doc.getElementById("storyMapOverlay");
  env.doc.dispatch("keydown", { key: "Escape" });
  assert.strictEqual(env.doc.getElementById("storyMapOverlay"), null);
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), false);

  btn.click();
  overlay = env.doc.getElementById("storyMapOverlay");
  overlay.click();
  assert.strictEqual(env.doc.getElementById("storyMapOverlay"), null);
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), false);

  btn.click();
  overlay = env.doc.getElementById("storyMapOverlay");
  const panel = env.byClass("sm-panel", overlay)[0];
  env.fire(overlay, "click", { target: panel });
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), true);
  env.doc.dispatch("keydown", { key: "Esc" });
  assert.strictEqual(env.ctx.StoryMapUI.isOpen(), false);

  assert.ok(runtimeCalls.length === 4 && runtimeCalls.every(x => x === "open"));
  return true;
});

console.log("storymap_ui: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
