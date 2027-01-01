/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* P1-16 · Checkpoint + 章末结算面板 UI 接线回归（源级守卫 + 轻量 VM/DOM 桩，无网络/无模型）。
 * 直接运行：node tests/test_storypanels_ui.js
 * 覆盖：index/startup 顺序与计数 236/154/82、RP_STORYCHECKPOINT/RP_STORYSETTLE/app_storypanels 在列、
 * settle(allowIncomplete:true) / create/restore/add / nd_storycp_ 持久化与恢复 / 无剧透下一章 /
 * textContent 与 esc / 无未转义 HTML / 无 LLM/网络 / 不自动打开、不自动恢复、不自动写 state；
 * 关闭按钮/Esc/遮罩、app.js 仍 2998 行、backup prefs 含 nd_storycp_。 */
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
const uiSrc = read("www/js/app_storypanels.js");
const appSrc = read("www/app.js");
const backupSrc = read("www/rp/backup.js");

const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
const physical = indexSrc.replace(/<!--[\s\S]*?-->/g, "");
const physicalScripts = [...physical.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);

/* ---------- 1. index / startup 计数与顺序 ---------- */
t("index 静态脚本数同步为 236（P1-16 新增 rp/storycheckpoint.js + rp/storysettle.js + js/app_storypanels.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("STARTUP-SOURCES 源数同步为 154（150 -> 154，物理脚本仍 82）",
  sources.length === 154, "当前 " + sources.length);
t("物理脚本数仍为 82（三脚本随 startup 打包，不新增物理请求）",
  physicalScripts.length === 82, "当前 " + physicalScripts.length);
t("index 按依赖顺序加载 checkpoint/settle 模块与 app_storypanels（模块在前、UI 在 app.js 前）",
  scripts.includes("rp/storycheckpoint.js")
  && scripts.includes("rp/storysettle.js")
  && scripts.includes("js/app_storypanels.js")
  && scripts.indexOf("rp/storycheckpoint.js") > scripts.indexOf("rp/storystate.js")
  && scripts.indexOf("rp/storysettle.js") > scripts.indexOf("rp/storystate.js")
  && scripts.indexOf("rp/storycheckpoint.js") < scripts.indexOf("js/app_storypanels.js")
  && scripts.indexOf("rp/storysettle.js") < scripts.indexOf("js/app_storypanels.js")
  && scripts.indexOf("js/app_storypanels.js") < scripts.indexOf("app.js"));
t("STARTUP-SOURCES 含三源，且顺序为 checkpoint/settle -> app_storypanels",
  sources.includes("rp/storycheckpoint.js")
  && sources.includes("rp/storysettle.js")
  && sources.includes("js/app_storypanels.js")
  && sources.indexOf("rp/storycheckpoint.js") < sources.indexOf("js/app_storypanels.js")
  && sources.indexOf("rp/storysettle.js") < sources.indexOf("js/app_storypanels.js"));
t("www/startup.js 含三个新源与 RP_STORYCHECKPOINT/RP_STORYSETTLE/openStoryPanels 标记",
  startupSrc.includes("STARTUP: rp/storycheckpoint.js")
  && startupSrc.includes("STARTUP: rp/storysettle.js")
  && startupSrc.includes("STARTUP: js/app_storypanels.js")
  && startupSrc.includes("globalThis.RP_STORYCHECKPOINT = api")
  && startupSrc.includes("globalThis.RP_STORYSETTLE = api")
  && startupSrc.includes("openStoryPanels"));
t("backup.js 的 prefs 前缀含 nd_storycp_", /id:\s*"prefs"[^\n]*nd_storycp_/.test(backupSrc));

/* ---------- 2. app_storypanels 源级守卫 ---------- */
t("UI 提供 openStoryPanels 并调用 RP_STORYRUNTIME.open / RP_STORYSETTLE.settle(...,{allowIncomplete:true})",
  /function openStoryPanels\(/.test(uiSrc)
  && /globalThis\.openStoryPanels\s*=\s*openStoryPanels/.test(uiSrc)
  && /RP_STORYRUNTIME\.open\(/.test(uiSrc)
  && /RP_STORYSETTLE\.settle\(/.test(uiSrc)
  && /allowIncomplete\s*:\s*true/.test(uiSrc));
t("UI 调用 RP_STORYSETTLE.toText 且结果只用 textContent 写入",
  /RP_STORYSETTLE\.toText\(/.test(uiSrc)
  && /pre\.textContent\s*=\s*_txt\(plain\)/.test(uiSrc));
t("sessionId 取 CHAT.travId 并回退 CHAT.trav.id，仅在 traverse 显示入口",
  /c\.mode\s*!==\s*"traverse"/.test(uiSrc) && /c\.travId/.test(uiSrc)
  && /c\.trav\.id/.test(uiSrc)
  && /cb-tools/.test(uiSrc) && /chead-main/.test(uiSrc));
t("检查点保存调用 RP_STORYCHECKPOINT.create(story,state,{label}) 并用 add 去重上限 10",
  /RP_STORYCHECKPOINT\.create\(\s*story\s*,\s*state\s*,\s*\{\s*label\s*:\s*label\s*\}\s*\)/.test(uiSrc)
  && /RP_STORYCHECKPOINT\.add\(/.test(uiSrc)
  && /MAX_CP\s*=\s*10/.test(uiSrc));
t("检查点恢复调用 RP_STORYCHECKPOINT.restore(cp, story)，成功后 RP_STORYSTATE.save + 重开 + refreshStoryHud",
  /RP_STORYCHECKPOINT\.restore\(\s*cp\s*,\s*story\s*\)/.test(uiSrc)
  && /RP_STORYSTATE\.save\(res\.state\)/.test(uiSrc)
  && /RP_STORYRUNTIME\.open\(ctx\.sid,\s*A\)/.test(uiSrc)
  && /refreshStoryHud\s*\(line\)/.test(uiSrc));
t("UI 使用 nd_storycp_ 前缀持久化且只存检查点 JSON 列表",
  /LS_PREFIX\s*=\s*"nd_storycp_"/.test(uiSrc)
  && /JSON\.stringify\(list\)/.test(uiSrc)
  && /JSON\.parse\(raw\)/.test(uiSrc));
t("UI 使用 esc()/textContent 渲染，无未转义 HTML 拼接、无内联 onclick",
  /function _esc\(/.test(uiSrc) && /esc\s*:\s*_esc/.test(uiSrc) && /\.textContent\s*=/.test(uiSrc)
  && !/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML/.test(uiSrc)
  && !/\$\{/.test(uiSrc)
  && !/\bonclick\s*=/i.test(uiSrc));
t("UI 无模型/网络/动态执行/外部依赖",
  !/\bLLM\b|\bRP_NET\b|\bfetch\s*\(|XMLHttpRequest|WebSocket|\beval\s*\(|new\s+Function\b|require\s*\(|import\s+/.test(uiSrc)
  && !/https?:\/\//i.test(uiSrc));
t("UI 不写聊天/不改 CHAT（无 commit/advance/CHAT 赋值）",
  !/CHAT\s*(?:=|\.mode\s*=|\.travId\s*=)/.test(uiSrc)
  && !/RP_STORYRUNTIME\.(?:commit|advance)\(/.test(uiSrc));
t("UI 源码加载期不自动打开、不自动恢复、不自动写 state",
  !/\n\s{0,4}openStoryPanels\s*\(/.test(uiSrc)
  && !/\n\s{0,4}_restoreCheckpoint\s*\(/.test(uiSrc)
  && !/\n\s{0,4}_saveCheckpoint\s*\(/.test(uiSrc));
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
  const store = new Map();
  if(o.store) Object.keys(o.store).forEach(k => store.set(k, o.store[k]));
  const throwSetItem = !!o.throwSetItem;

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
      this.value = "";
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

  const localStorage = {
    get length(){ return store.size; },
    getItem(k){ return store.has(k) ? store.get(k) : null; },
    setItem(k, v){
      if(throwSetItem) throw new Error("quota");
      store.set(k, String(v));
    },
    removeItem(k){ store.delete(k); }
  };
  const ctx = Object.assign({
    console, document: doc, localStorage,
    setTimeout(fn){ fn(); return 0; }, clearTimeout(){},
    MutationObserver: MO
  }, globals || {});
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const env = {
    ctx, doc, body, head, store, createdTags,
    load(){ vm.runInContext(uiSrc, ctx, { filename: "js/app_storypanels.js" }); return env; },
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
const STORY = { story_id: "synthetic-pilot", version: 1, title: "合成故事" };
const STATE = { story_id: "synthetic-pilot", story_version: 1, session_id: "sess-1", chapter_id: "ch-1", scene_id: "sc-1", state_version: 3 };

function baseSettle(overrides){
  return Object.assign({
    ok: true,
    chapter_id: "ch-1",
    title: "第二章 <script>bad()</script>",
    objective: "目标 <b>粗</b>",
    cost: "代价 & <img src=x onerror=1>",
    complete: false,
    counts: { completed: 1, required: 3, optionalCompleted: 1 },
    facts: ["事实一 <img src=x onerror=1>", { text: "事实二" }],
    relationships: [{ character_id: "npc-1", stage: "初识", trust: 2 }, "npc-2"],
    next: { chapter_id: "ch-2", order: 2, locked: true,
      title: "秘密标题", objective: "秘密目标", anchors: ["A9"], events: ["E9"], scenes: ["S9"] },
    toText: "章末结算文本 <b>toText</b>"
  }, overrides || {});
}
function cpOf(id, ver, label, chapter){
  return {
    version: 1, id: id, label: label, story_id: "synthetic-pilot", story_version: 1,
    chapter_id: chapter || "ch-1", scene_id: "sc-1", state_version: ver,
    snapshot: { story_id: "synthetic-pilot", story_version: 1, session_id: "sess-1",
      chapter_id: chapter || "ch-1", scene_id: "sc-1", state_version: ver },
    created_at: 0
  };
}
function makeStubs(over){
  const o = over || {};
  const calls = { open: [], settle: [], create: [], restore: [], add: [], save: [], hud: [] };
  const stubs = {
    openCalls: calls.open, settleCalls: calls.settle, createCalls: calls.create,
    restoreCalls: calls.restore, addCalls: calls.add, saveCalls: calls.save, hudCalls: calls.hud,
    RP_STORYRUNTIME: {
      open(sid, auth){
        calls.open.push([sid, auth]);
        if(o.open) return o.open(sid, auth, calls.open.length);
        return { ok: true, story: STORY, state: STATE };
      }
    },
    RP_STORYSETTLE: {
      settle(story, state, opts){ calls.settle.push([story, state, opts]); return baseSettle(o.settle); },
      toText(r){ return (r && r.toText) || ""; }
    },
    RP_STORYCHECKPOINT: {
      create(story, state, opts){
        calls.create.push([story, state, opts]);
        if(o.create) return o.create(story, state, opts);
        return { ok: true, checkpoint: cpOf("cp:ch-1:sc-1:3", 3, opts && opts.label) };
      },
      add(list, cp, max){
        calls.add.push([list, cp, max]);
        const out = (Array.isArray(list) ? list.slice() : []).filter(x => x && x.id !== cp.id);
        out.push(cp);
        out.sort((a, b) => b.state_version - a.state_version);
        return out.slice(0, max);
      },
      restore(cp, story){
        calls.restore.push([cp, story]);
        if(o.restore) return o.restore(cp, story);
        return { ok: true, state: Object.assign({}, cp.snapshot) };
      }
    },
    RP_STORYSTATE: {
      save(st){ calls.save.push(st); return st; }
    },
    refreshStoryHud(line){ calls.hud.push(line); }
  };
  delete stubs.calls;
  return stubs;
}

/* ---------- 4. 加载不自动打开 / 无数据隐藏与无操作 / 注入 ---------- */
t("加载时不自动打开 overlay，不调用 runtime.open/settle/create/restore，也不写 localStorage", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);
  assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(S.openCalls.length, 0);
  assert.strictEqual(S.settleCalls.length, 0);
  assert.strictEqual(S.createCalls.length, 0);
  assert.strictEqual(S.restoreCalls.length, 0);
  assert.strictEqual(S.saveCalls.length, 0);
  assert.strictEqual(S.hudCalls.length, 0);
  assert.strictEqual(env.store.size, 0);
  assert.ok(env.doc.getElementById("storyPanelsEntryBtn"));
  return true;
});

t("无 traverse/authoring/runtime/settle/checkpoint 时按钮隐藏且点击无操作", () => {
  const base = {
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  };
  const cases = [
    Object.assign({}, base, makeStubs(), { CHAT: { mode: "chat", travId: "sess-1" } }),
    Object.assign({}, base, makeStubs(), { __FS_STORY_PILOT_AUTHORING__: null }),
    Object.assign({}, base, makeStubs(), { RP_STORYRUNTIME: null }),
    Object.assign({}, base, makeStubs(), { RP_STORYSETTLE: null }),
    Object.assign({}, base, makeStubs(), { RP_STORYCHECKPOINT: null })
  ];
  for(const g of cases){
    const env = makeEnv(g);
    env.addHost("cb-tools");
    env.load();
    assert.strictEqual(env.doc.getElementById("storyPanelsEntryBtn"), null);
    assert.strictEqual(env.ctx.openStoryPanels(), null);
    assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  }
  return true;
});

t("runtime.open 失败或 settle 失败时点击不打开、不抛", () => {
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-1" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, makeStubs({ open(){ return { ok: false, code: "no_state" }; } })));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("storyPanelsEntryBtn").click();
  assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);

  const S2 = makeStubs();
  S2.RP_STORYSETTLE.settle = function(){ return { ok: false, code: "invalid_story" }; };
  const env2 = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-2" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S2));
  env2.addHost("cb-tools");
  env2.load();
  env2.doc.getElementById("storyPanelsEntryBtn").click();
  assert.strictEqual(env2.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(env2.ctx.StoryPanelsUI.isOpen(), false);
  return true;
});

t("工具条稍后出现时通过 MutationObserver 注入入口；离开 traverse 后移除", () => {
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-3" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, makeStubs()));
  env.load();
  assert.strictEqual(env.doc.getElementById("storyPanelsEntryBtn"), null);
  const host = env.addHost("cb-tools");
  env.triggerMutation();
  const btn = env.doc.getElementById("storyPanelsEntryBtn");
  assert.ok(btn);
  assert.strictEqual(btn.textContent, "📖 章末结算");
  assert.strictEqual(btn.parentNode, host);
  env.ctx.CHAT.mode = "chat";
  env.ctx.StoryPanelsUI.ensureEntry();
  assert.strictEqual(env.doc.getElementById("storyPanelsEntryBtn"), null);
  return true;
});

/* ---------- 5. 打开/结算展示/去剧透（VM 行为） ---------- */
t("点击入口打开 overlay：session/authoring/settle allowIncomplete:true/文本转义/不泄露锁定下一章", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  const host = env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("storyPanelsEntryBtn");
  assert.ok(btn);
  assert.strictEqual(btn.getAttribute("onclick"), null);
  assert.strictEqual(btn.parentNode, host);
  btn.click();
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), true);
  assert.strictEqual(S.openCalls.length, 1);
  assert.strictEqual(S.openCalls[0][0], "sess-42");
  assert.strictEqual(S.openCalls[0][1], AUTHORING);
  assert.strictEqual(S.settleCalls.length, 1);
  assert.strictEqual(S.settleCalls[0][0], STORY);
  assert.strictEqual(S.settleCalls[0][1], STATE);
  assert.strictEqual(S.settleCalls[0][2].allowIncomplete, true);
  assert.strictEqual(S.settleCalls[0][2].revealNext, undefined);
  assert.strictEqual(S.createCalls.length, 0);
  assert.strictEqual(S.restoreCalls.length, 0);
  assert.strictEqual(S.saveCalls.length, 0);
  assert.strictEqual(S.hudCalls.length, 0);

  const overlay = env.doc.getElementById("storyPanelsOverlay");
  assert.ok(overlay);
  assert.ok(env.doc.getElementById("storyPanelsStyle"));
  const text = overlay.textContent;
  assert.ok(text.indexOf("进行中") >= 0);
  assert.ok(text.indexOf("必选锚点 1/3") >= 0);
  assert.ok(text.indexOf("可选 1") >= 0);
  assert.ok(text.indexOf("事实一 <img src=x onerror=1>") >= 0);
  assert.ok(text.indexOf("事实二") >= 0);
  assert.ok(text.indexOf("npc-1") >= 0 && text.indexOf("阶段 初识") >= 0);
  assert.ok(text.indexOf("下一章安全预览") >= 0);
  assert.ok(text.indexOf("第 2 章") >= 0 && text.indexOf("ch-2") >= 0);
  assert.ok(text.indexOf("未解锁") >= 0);
  /* 锁定下一章的标题/目标/锚点/事件/场景一律不显示 */
  ["秘密标题", "秘密目标", "A9", "E9", "S9"].forEach(x => {
    assert.ok(text.indexOf(x) < 0, "泄露了锁定下一章内容: " + x);
  });
  const titleEl = env.byClass("sp-settle-title", overlay)[0];
  assert.strictEqual(titleEl.textContent, "第二章 <script>bad()</script>");
  const objEl = env.byClass("sp-v", overlay).find(e => e.textContent.indexOf("目标 <b>粗</b>") >= 0);
  assert.ok(objEl);
  assert.ok(text.indexOf("章末结算文本 <b>toText</b>") >= 0);
  assert.ok(env.createdTags.every(tag => ["div", "span", "button", "style", "section", "h3", "input", "ul", "li", "pre"].includes(tag)),
    "出现意外标签: " + env.createdTags.join(","));
  assert.ok(!env.createdTags.includes("script") && !env.createdTags.includes("img") && !env.createdTags.includes("b"));
  return true;
});

t("已完成章显示已完成；解锁下一章只给安全字段（无未来锚点）", () => {
  const S = makeStubs({ settle: {
    complete: true,
    next: { chapter_id: "ch-2", order: 2, locked: false, title: "第二章标题", objective: "下一目标" }
  } });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-c" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("storyPanelsEntryBtn").click();
  const text = env.doc.getElementById("storyPanelsOverlay").textContent;
  assert.ok(text.indexOf("已完成") >= 0);
  assert.ok(text.indexOf("第二章标题") >= 0 && text.indexOf("下一目标") >= 0);
  assert.ok(text.indexOf("未解锁") < 0);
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
  env.doc.getElementById("storyPanelsEntryBtn").click();
  assert.strictEqual(S.openCalls.length, 1);
  assert.strictEqual(S.openCalls[0][0], "trav-9");
  return true;
});

/* ---------- 6. 检查点保存/持久化/恢复 ---------- */
t("保存检查点：create({label}) -> add(...,10) -> localStorage nd_storycp_<sid> 只存 checkpoint 列表", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("storyPanelsEntryBtn").click();
  const input = env.doc.getElementById("spCpLabel");
  assert.ok(input);
  input.value = "手动甲";
  env.doc.getElementById("spCpSaveBtn").click();
  assert.strictEqual(S.createCalls.length, 1);
  assert.strictEqual(S.createCalls[0][0], STORY);
  assert.strictEqual(S.createCalls[0][1], STATE);
  assert.strictEqual(S.createCalls[0][2].label, "手动甲");
  assert.strictEqual(Object.keys(S.createCalls[0][2]).length, 1);
  assert.strictEqual(S.addCalls.length, 1);
  assert.strictEqual(S.addCalls[0][2], 10);
  const raw = env.store.get("nd_storycp_sess-42");
  assert.ok(typeof raw === "string");
  const stored = JSON.parse(raw);
  assert.ok(Array.isArray(stored) && stored.length === 1);
  assert.strictEqual(stored[0].id, "cp:ch-1:sc-1:3");
  assert.strictEqual(stored[0].label, "手动甲");
  assert.ok(stored[0].snapshot && typeof stored[0].snapshot === "object");
  assert.ok(!("story" in stored[0]) && !("state" in stored[0]));
  const listText = env.doc.getElementById("spCpList").textContent;
  assert.ok(listText.indexOf("cp:ch-1:sc-1:3") >= 0);
  assert.ok(listText.indexOf("ch-1") >= 0);
  assert.ok(listText.indexOf("版本 3") >= 0);
  assert.ok(listText.indexOf("手动甲") >= 0);
  assert.strictEqual(S.restoreCalls.length, 0);
  assert.strictEqual(S.saveCalls.length, 0);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), true);
  return true;
});

t("保存失败显示短错误且不写 localStorage；localStorage 异常静默不抛", () => {
  const S = makeStubs({ create(){ return { ok: false, code: "invalid_state" }; } });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-f" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("storyPanelsEntryBtn").click();
  env.doc.getElementById("spCpSaveBtn").click();
  const msg = env.doc.getElementById("spCpMsg");
  assert.ok(msg.textContent.indexOf("保存失败") >= 0 && msg.textContent.indexOf("invalid_state") >= 0);
  assert.strictEqual(env.store.size, 0);

  const S2 = makeStubs();
  const env2 = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-g" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S2), { throwSetItem: true });
  env2.addHost("cb-tools");
  env2.load();
  env2.doc.getElementById("storyPanelsEntryBtn").click();
  env2.doc.getElementById("spCpSaveBtn").click();
  assert.strictEqual(env2.ctx.StoryPanelsUI.isOpen(), true);
  return true;
});

t("列表展示 id/章/版本/标签；点击恢复：restore(cp,story) -> save -> 重开 -> refreshStoryHud -> 关闭", () => {
  const cp1 = cpOf("cp:ch-1:sc-1:3", 3, "甲", "ch-1");
  const cp2 = cpOf("cp:ch-1:sc-1:2", 2, "乙", "ch-1");
  const RESTORED = { story_id: "synthetic-pilot", story_version: 1, session_id: "sess-42", chapter_id: "ch-1", scene_id: "sc-1", state_version: 3, restored: true };
  const S = makeStubs({
    open(sid, auth, n){
      return { ok: true, story: STORY, state: n === 1 ? STATE : RESTORED };
    },
    restore(){ return { ok: true, state: RESTORED }; }
  });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-42" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S), { store: { "nd_storycp_sess-42": JSON.stringify([cp1, cp2]) } });
  env.addHost("cb-tools");
  env.load();
  const chatBefore = JSON.stringify(env.ctx.CHAT);
  env.doc.getElementById("storyPanelsEntryBtn").click();
  const overlay = env.doc.getElementById("storyPanelsOverlay");
  const listText = env.doc.getElementById("spCpList").textContent;
  assert.ok(listText.indexOf("cp:ch-1:sc-1:3") >= 0 && listText.indexOf("甲") >= 0);
  assert.ok(listText.indexOf("cp:ch-1:sc-1:2") >= 0 && listText.indexOf("乙") >= 0);
  assert.ok(listText.indexOf("版本 3") >= 0 && listText.indexOf("版本 2") >= 0);
  /* 打开不自动恢复、不自动写 state */
  assert.strictEqual(S.restoreCalls.length, 0);
  assert.strictEqual(S.saveCalls.length, 0);
  assert.strictEqual(S.hudCalls.length, 0);
  assert.strictEqual(S.openCalls.length, 1);

  const restoreBtns = env.byClass("sp-restore", overlay);
  assert.strictEqual(restoreBtns.length, 2);
  restoreBtns[0].click();
  assert.strictEqual(S.restoreCalls.length, 1);
  assert.strictEqual(S.restoreCalls[0][0].id, cp1.id);
  assert.strictEqual(JSON.stringify(S.restoreCalls[0][0]), JSON.stringify(cp1));
  assert.strictEqual(S.restoreCalls[0][1], STORY);
  assert.strictEqual(S.saveCalls.length, 1);
  assert.strictEqual(S.saveCalls[0], RESTORED);
  assert.strictEqual(S.openCalls.length, 2);
  assert.strictEqual(S.openCalls[1][0], "sess-42");
  assert.strictEqual(S.openCalls[1][1], AUTHORING);
  assert.strictEqual(S.hudCalls.length, 1);
  assert.strictEqual(S.hudCalls[0].runId, "synthetic-pilot");
  assert.strictEqual(S.hudCalls[0].scopeId, "sess-42");
  assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);
  assert.strictEqual(env.docListenerCount("keydown"), 0);
  assert.strictEqual(JSON.stringify(env.ctx.CHAT), chatBefore);
  return true;
});

t("恢复失败显示短错误：不 save/不重开/不刷新 HUD/不关闭", () => {
  const cp1 = cpOf("cp:ch-1:sc-1:3", 3, "甲", "ch-1");
  const S = makeStubs({ restore(){ return { ok: false, code: "invalid_snapshot" }; } });
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-r" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S), { store: { "nd_storycp_sess-r": JSON.stringify([cp1]) } });
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("storyPanelsEntryBtn").click();
  const overlay = env.doc.getElementById("storyPanelsOverlay");
  env.byClass("sp-restore", overlay)[0].click();
  assert.strictEqual(S.restoreCalls.length, 1);
  assert.strictEqual(S.restoreCalls[0][0].id, cp1.id);
  assert.strictEqual(S.restoreCalls[0][1], STORY);
  assert.strictEqual(S.saveCalls.length, 0);
  assert.strictEqual(S.openCalls.length, 1);
  assert.strictEqual(S.hudCalls.length, 0);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), true);
  assert.ok(env.doc.getElementById("storyPanelsOverlay"));
  const msg = env.doc.getElementById("spCpMsg");
  assert.ok(msg.textContent.indexOf("恢复失败") >= 0 && msg.textContent.indexOf("invalid_snapshot") >= 0);
  return true;
});

t("损坏的 localStorage 列表静默忽略，不抛", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-bad" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S), { store: { "nd_storycp_sess-bad": "{not-json" } });
  env.addHost("cb-tools");
  env.load();
  env.doc.getElementById("storyPanelsEntryBtn").click();
  assert.ok(env.doc.getElementById("storyPanelsOverlay"));
  assert.ok(env.doc.getElementById("spCpList").textContent.indexOf("暂无检查点") >= 0);
  return true;
});

/* ---------- 7. 关闭行为 ---------- */
t("关闭按钮 / Esc / 点击遮罩关闭，点面板不关闭；不写 state/聊天", () => {
  const S = makeStubs();
  const env = makeEnv(Object.assign({
    CHAT: { mode: "traverse", travId: "sess-7" },
    __FS_STORY_PILOT_AUTHORING__: AUTHORING
  }, S));
  env.addHost("cb-tools");
  env.load();
  const btn = env.doc.getElementById("storyPanelsEntryBtn");

  btn.click();
  let overlay = env.doc.getElementById("storyPanelsOverlay");
  env.byClass("sp-close", overlay)[0].click();
  assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);
  assert.strictEqual(env.docListenerCount("keydown"), 0);

  btn.click();
  overlay = env.doc.getElementById("storyPanelsOverlay");
  env.doc.dispatch("keydown", { key: "Escape" });
  assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);

  btn.click();
  overlay = env.doc.getElementById("storyPanelsOverlay");
  overlay.click();
  assert.strictEqual(env.doc.getElementById("storyPanelsOverlay"), null);
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);

  btn.click();
  overlay = env.doc.getElementById("storyPanelsOverlay");
  const panel = env.byClass("sp-panel", overlay)[0];
  env.fire(overlay, "click", { target: panel });
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), true);
  env.doc.dispatch("keydown", { key: "Esc" });
  assert.strictEqual(env.ctx.StoryPanelsUI.isOpen(), false);

  assert.strictEqual(S.createCalls.length, 0);
  assert.strictEqual(S.restoreCalls.length, 0);
  assert.strictEqual(S.saveCalls.length, 0);
  assert.strictEqual(S.hudCalls.length, 0);
  assert.strictEqual(S.openCalls.length, 4);
  return true;
});

console.log("storypanels_ui: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
