/* 背景音乐迷你条全局化回归：静态接线 + Mock DOM（无 .chatbar 仍能挂 body 并保持显示/隐藏与点击）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const vm = require("vm");

let pass = 0, fail = 0;
function t(name, cond, extra){
  try{ assert.ok(cond, extra || ""); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function read(rel){ return fs.readFileSync(path.join(__dirname, "..", rel), "utf8"); }

const appBgm = read("www/js/app_bgm.js");
const style = read("www/style.css");

const ensureStart = appBgm.indexOf("function ensureMiniBar()");
const ensureEnd = appBgm.indexOf("function syncMiniBar()", ensureStart);
const ensureSeg = appBgm.slice(ensureStart, ensureEnd);
const syncStart = ensureEnd;
const syncEnd = appBgm.indexOf("function ensureSettingsEntry()", syncStart);
const syncSeg = appBgm.slice(syncStart, syncEnd);

/* ================= 1. ensureMiniBar 全局挂载与复用 ================= */
t("ensureMiniBar 复用已有 #bgmMini", /var mini = _id\(MINI_ID\);[\s\S]{0,40}if\(mini\) return mini;/.test(ensureSeg));
t("ensureMiniBar 无 .chatbar 时挂 document.body", /document\.body\.appendChild\(mini\)/.test(ensureSeg));
t("ensureMiniBar 不再因缺少 .chatbar 直接返回 null", !/if\(!bar \|\| !bar\.parentNode\)\s*return null;/.test(ensureSeg));
t("ensureMiniBar 对无 body 环境有兜底不抛错", /else\s*\{\s*return null;\s*\}/.test(ensureSeg));
t("ensureMiniBar 保留聊天页 insertBefore 旧路径或 body 优先", /bar\.parentNode\.insertBefore\(mini, bar\)/.test(ensureSeg) || /document\.body\.appendChild\(mini\)/.test(ensureSeg));
t("ensureMiniBar 无内联 onclick，走 addEventListener + data-bgm-act", !/onclick\s*=/i.test(ensureSeg) && /addEventListener\("click"/.test(ensureSeg) && /closest\("\[data-bgm-act\]"\)/.test(ensureSeg));
t("迷你条点击动作保留 open/mini-auto/mini-toggle/mini-next", ["open", "mini-auto", "mini-toggle", "mini-next"].every(a => ensureSeg.includes('act === "' + a + '"')));
t("迷你条按钮 aria-label 齐备", [
  'aria-label="打开背景音乐"', 'aria-label="播放角色选曲"', 'aria-label="播放或暂停"', 'aria-label="下一首"'
].every(x => ensureSeg.includes(x)));
t("syncMiniBar 文案使用 textContent 不执行远端字段", /\.textContent\s*=/.test(syncSeg) && !/innerHTML\s*=/.test(syncSeg));

/* ================= 2. syncMiniBar 显隐与 body class ================= */
t("syncMiniBar 在 body 未就绪时等待 DOMContentLoaded", /DOMContentLoaded/.test(syncSeg) && /document\.body/.test(syncSeg));
t("syncMiniBar 无 RP_BGM 时隐藏并移除 has-bgm-mini", /if\(!B\)\{[\s\S]{0,220}oldMini\.classList\.add\("hidden"\)[\s\S]{0,120}classList\.remove\("has-bgm-mini"\)/.test(syncSeg));
t("syncMiniBar 无当前曲目或面板打开时隐藏并移除 has-bgm-mini", /if\(!tr \|\| ui\.open\)\{[\s\S]{0,180}classList\.add\("hidden"\)[\s\S]{0,120}classList\.remove\("has-bgm-mini"\)/.test(syncSeg));
t("syncMiniBar 有曲目时移除 hidden 并加 has-bgm-mini", /classList\.remove\("hidden"\)[\s\S]{0,120}classList\.add\("has-bgm-mini"\)/.test(syncSeg));
t("syncMiniBar 更新标题/待播按钮/播放暂停 aria-label", /bgmMiniTitle/.test(syncSeg) && /bgmMiniAuto/.test(syncSeg) && /aria-label/.test(syncSeg));
t("面板打开时隐藏迷你条、关闭后同步恢复（不停止音乐）", (() => {
  const openStart = appBgm.indexOf("function openBgmPanel()");
  const openEnd = appBgm.indexOf("function closeBgmPanel()", openStart);
  const openSeg = appBgm.slice(openStart, openEnd);
  const closeEnd = appBgm.indexOf("function toggleBgmPanel()", openEnd);
  const closeSeg = appBgm.slice(openEnd, closeEnd);
  return /ui\.open = true;[\s\S]{0,260}syncMiniBar\(\)/.test(openSeg) && /ui\.open = false;[\s\S]{0,260}syncMiniBar\(\)/.test(closeSeg) && !/\.stop\(\)/.test(closeSeg);
})());
t("onStateChange 与 refresh 仍调用 syncMiniBar 保持切页/状态同步", /onStateChange\(function\(info\)[\s\S]*?syncMiniBar\(\)/.test(appBgm) && /refresh:\s*function\(\)\{[\s\S]*?syncMiniBar\(\)/.test(appBgm));
t("setupObserver 仍监听 #view 并安排 syncMiniBar", /MutationObserver/.test(appBgm) && /scheduleMiniSync/.test(appBgm) && /syncMiniBar\(\)/.test(appBgm));
t("app_bgm 无内联 onclick / alert", !/onclick\s*=/i.test(appBgm) && !/\balert\s*\(/.test(appBgm));
t("app_bgm 保持 esc() 安全转义", /esc\(/.test(appBgm));

/* ================= 3. CSS 全局 fixed / safe-area / z-index ================= */
const cssSegStart = style.indexOf(".bgm-mini{");
const cssSegEnd = style.indexOf("/* ===== 小剧场交互面", cssSegStart);
const miniCss = style.slice(cssSegStart, cssSegEnd);
t("CSS .bgm-mini 使用 position:fixed", /\.bgm-mini\{[^}]*position:fixed/.test(miniCss));
t("CSS .bgm-mini 宽度自适应不溢出", /width:min\(620px,calc\(100vw - 20px\)\)/.test(miniCss) && /box-sizing:border-box/.test(miniCss));
t("CSS 迷你条底部适配安全区（聊天页 safe-area）", /body\.chatmode \.bgm-mini\{[^}]*bottom:calc\(var\(--chatbar-fixed-h,116px\) \+ env\(safe-area-inset-bottom\) \+ 6px\)/.test(miniCss));
t("CSS 非聊天页贴底栏上方（--nav-h 含安全区，不挡底栏按钮）", /\.bgm-mini\{[^}]*bottom:calc\(var\(--nav-h,58px\) \+ 10px\)/.test(miniCss));
t("CSS 迷你条 z-index 使用 --z-sheet，低于遮罩与面板/模态", (() => {
  const z = (name) => {
    const m = new RegExp("--" + name + ":\\s*(\\d+);").exec(style);
    return m ? Number(m[1]) : NaN;
  };
  const sheet = z("z-sheet"), overlay = z("z-overlay"), panel = z("z-panel"), modal = z("z-modal"), nav = z("z-nav"), base = z("z-base");
  return /\.bgm-mini\{[^}]*z-index:var\(--z-sheet\)/.test(miniCss) &&
    sheet > base && sheet > nav && sheet < overlay && sheet < panel && sheet < modal;
})(), "sheet/nav/overlay/modal 阶梯异常");
t("CSS BGM 面板仍用 --z-modal 且高于迷你条", /\.bgm-overlay\{[^}]*z-index:var\(--z-modal\)/.test(style));
t("CSS 窄屏 360px 媒体查询保证按钮可点", /@media \(max-width:380px\)\{[\s\S]*?\.bgm-mini\{[\s\S]*?\.bgm-mini-btn\{[^}]*width:36px/.test(miniCss));
t("CSS 保留 body.has-bgm-mini #tobottom 上移与隐藏态", miniCss.includes("body.has-bgm-mini #tobottom") && /\.bgm-mini\.hidden\{ display:none !important; \}/.test(miniCss));

/* ================= 4. VM mock DOM：无 .chatbar 也全局创建/同步/点击 ================= */
function createMockEnv(opts){
  opts = opts || {};
  const env = { byId: new Map() };

  function makeEl(tag){
    const classes = new Set();
    const attrs = new Map();
    const listeners = new Map();
    let idVal = "";
    let textVal = "";
    let htmlVal = "";
    const el = {
      tagName: String(tag || "div").toUpperCase(),
      children: [],
      parentNode: null,
      type: "",
      style: {},
      get id(){ return idVal; },
      set id(v){ idVal = String(v); if(idVal) env.byId.set(idVal, el); },
      get className(){ return Array.from(classes).join(" "); },
      set className(v){ classes.clear(); String(v || "").split(/\s+/).filter(Boolean).forEach(c => classes.add(c)); },
      classList: {
        add: function(c){ classes.add(String(c)); },
        remove: function(c){ classes.delete(String(c)); },
        contains: function(c){ return classes.has(String(c)); }
      },
      setAttribute: function(k, v){ attrs.set(String(k), String(v)); if(k === "id") el.id = v; },
      getAttribute: function(k){ return attrs.has(k) ? attrs.get(k) : null; },
      removeAttribute: function(k){ attrs.delete(k); },
      addEventListener: function(type, fn){
        if(!listeners.has(type)) listeners.set(type, []);
        listeners.get(type).push(fn);
      },
      removeEventListener: function(){},
      appendChild: function(child){
        if(child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        child.parentNode = el;
        el.children.push(child);
        return child;
      },
      insertBefore: function(child, ref){
        if(child.parentNode && child.parentNode.removeChild) child.parentNode.removeChild(child);
        const idx = el.children.indexOf(ref);
        if(idx < 0) el.children.push(child); else el.children.splice(idx, 0, child);
        child.parentNode = el;
        return child;
      },
      removeChild: function(child){
        const idx = el.children.indexOf(child);
        if(idx >= 0) el.children.splice(idx, 1);
        child.parentNode = null;
        return child;
      },
      remove: function(){ if(el.parentNode && el.parentNode.removeChild) el.parentNode.removeChild(el); },
      closest: function(){ return null; },
      querySelector: function(sel){
        const actRe = /^\[data-bgm-act=['"]([^'"]+)['"]\]$/;
        const m = actRe.exec(sel);
        const find = function(node, pred){
          for(const ch of node.children){
            if(pred(ch)) return ch;
            const got = find(ch, pred);
            if(got) return got;
          }
          return null;
        };
        if(m){
          return find(el, function(ch){ return ch.getAttribute("data-bgm-act") === m[1]; });
        }
        if(sel.charAt(0) === "#") return env.byId.get(sel.slice(1)) || null;
        return null;
      },
      querySelectorAll: function(){ return []; },
      _listeners: listeners
    };
    Object.defineProperty(el, "textContent", {
      get: function(){ return textVal; },
      set: function(v){ textVal = String(v); }
    });
    Object.defineProperty(el, "innerHTML", {
      get: function(){ return htmlVal; },
      set: function(v){
        htmlVal = String(v);
        if(idVal === "bgmMini"){
          let m;
          const idRe = /\bid="([^"]+)"/g;
          while((m = idRe.exec(htmlVal))){
            const child = makeEl("span");
            child.id = m[1];
            el.appendChild(child);
          }
          const actRe = /\bdata-bgm-act="([^"]+)"/g;
          while((m = actRe.exec(htmlVal))){
            const btn = makeEl("button");
            btn.setAttribute("data-bgm-act", m[1]);
            el.appendChild(btn);
          }
        }
      }
    });
    Object.defineProperty(el, "firstChild", {
      get: function(){ return el.children[0] || null; }
    });
    return el;
  }

  const body = makeEl("body");
  if(opts.bodyClass) body.className = opts.bodyClass;
  const doc = {
    body: body,
    documentElement: makeEl("html"),
    getElementById: function(id){ return env.byId.get(id) || null; },
    querySelector: function(sel){
      if(sel === ".chatbar") return env.getChatbar ? env.getChatbar() : null;
      return null;
    },
    querySelectorAll: function(){ return []; },
    createElement: function(tag){ return makeEl(tag); },
    addEventListener: function(){},
    removeEventListener: function(){}
  };
  env.document = doc;
  env.body = body;
  env.win = {
    __bgmUserEpoch: 0,
    addEventListener: function(){}
  };
  env.win.window = env.win;
  return env;
}

function runBgm(env, bgm){
  const ctx = {
    window: env.win,
    document: env.document,
    console: console
  };
  if(bgm) ctx.RP_BGM = bgm;
  vm.createContext(ctx);
  vm.runInContext(appBgm, ctx, {filename: "www/js/app_bgm.js"});
  return ctx;
}

function makeBgmStub(){
  const calls = { toggle: 0, next: 0, onStateChange: 0 };
  let state = {
    queue: [{ id: "t1", title: "月下独酌", artist: "测试歌手", album: "专辑" }],
    index: 0,
    volume: 0.7,
    mode: "list"
  };
  const info = { playing: true, index: 0, duration: 180, currentTime: 12, needsGesture: false };
  const stub = {
    _calls: calls,
    _setTrack: function(track){
      state = { queue: track ? [track] : [], index: 0, volume: 0.7, mode: "list" };
    },
    loadState: function(){ return state; },
    currentTrack: function(st){
      if(!st || !Array.isArray(st.queue) || !st.queue.length) return null;
      return st.queue[Math.max(0, Number(st.index) || 0)] || st.queue[0];
    },
    getPlaybackInfo: function(){ return info; },
    onStateChange: function(){ calls.onStateChange++; },
    toggle: function(){ calls.toggle++; return Promise.resolve({ok: true}); },
    next: function(){ calls.next++; return Promise.resolve({ok: true}); },
    loadCfg: function(){ return {base: "", token: ""}; },
    saveCfg: function(c){ return c || {base: "", token: ""}; },
    discover: function(){ return Promise.resolve([]); },
    account: function(){ return Promise.resolve({loggedIn: false, user: null}); },
    search: function(){ return Promise.resolve([]); }
  };
  return stub;
}

(async () => {
  /* 4.1 无 .chatbar：初始载入即挂 body 并显示 */
  {
    const env = createMockEnv();
    const stub = makeBgmStub();
    runBgm(env, stub);
    const mini = env.document.getElementById("bgmMini");
    t("VM 无 .chatbar 时仍创建 #bgmMini", !!mini);
    t("VM #bgmMini 挂载在 document.body", !!mini && mini.parentNode === env.body);
    t("VM 有当前曲目时显示迷你条并加 has-bgm-mini", !!mini && !mini.classList.contains("hidden") && env.body.classList.contains("has-bgm-mini"));
    t("VM 曲目名写入 textContent", !!env.document.getElementById("bgmMiniTitle") && env.document.getElementById("bgmMiniTitle").textContent === "月下独酌");
    t("VM 播放态按钮更新为暂停", (() => {
      const btn = mini ? mini.querySelector("[data-bgm-act='mini-toggle']") : null;
      return !!btn && btn.textContent === "⏸" && btn.getAttribute("aria-label") === "暂停";
    })());

    /* 切页/刷新后仍显示在 body，不依赖 chatbar */
    env.getChatbar = function(){ return null; };
    env.win.bgPanel.refresh();
    t("VM 切页后 refresh 仍显示全局迷你条", !!mini && mini.parentNode === env.body && !mini.classList.contains("hidden") && env.body.classList.contains("has-bgm-mini"));

    /* 点击播放/暂停按钮走事件委托并递增手动代次 */
    const toggleBtn = mini ? mini.querySelector("[data-bgm-act='mini-toggle']") : null;
    const clickFn = mini && mini._listeners.get("click") && mini._listeners.get("click")[0];
    if(clickFn && toggleBtn){
      clickFn({target: {closest: function(){ return toggleBtn; }}});
      await new Promise(r => setImmediate(r));
    }
    t("VM 点击迷你条播放/暂停调用 RP_BGM.toggle 并 userTouch", stub._calls.toggle === 1 && env.win.__bgmUserEpoch === 1);

    /* 面板打开自动隐藏，关闭后恢复且音乐未停 */
    env.win.bgPanel.open();
    await new Promise(r => setImmediate(r));
    const root = env.document.getElementById("bgmPanel");
    t("VM 面板打开时隐藏迷你条并移除 has-bgm-mini", !!root && root.classList.contains("on") && mini.classList.contains("hidden") && !env.body.classList.contains("has-bgm-mini"));
    const toggleCallsBeforeClose = stub._calls.toggle;
    env.win.bgPanel.close();
    t("VM 面板关闭后迷你条恢复且未调用 stop/toggle", !mini.classList.contains("hidden") && env.body.classList.contains("has-bgm-mini") && stub._calls.toggle === toggleCallsBeforeClose);

    /* 无曲目 → 隐藏并移除 body class */
    stub._setTrack(null);
    env.win.bgPanel.refresh();
    t("VM 无当前曲目时隐藏迷你条并移除 has-bgm-mini", mini.classList.contains("hidden") && !env.body.classList.contains("has-bgm-mini"));
  }

  /* 4.2 无 RP_BGM：不创建迷你条并清掉遗留 class */
  {
    const env = createMockEnv({bodyClass: "has-bgm-mini"});
    runBgm(env, null);
    t("VM 无 RP_BGM 时不创建迷你条", !env.document.getElementById("bgmMini"));
    t("VM 无 RP_BGM 时移除 has-bgm-mini", !env.body.classList.contains("has-bgm-mini"));
  }

  /* 4.3 有 .chatbar 时保留旧插入路径 */
  {
    const env = createMockEnv();
    const viewHost = env.document.createElement("div");
    const chatbar = env.document.createElement("div");
    chatbar.className = "chatbar";
    viewHost.appendChild(chatbar);
    env.getChatbar = function(){ return chatbar; };
    const stub = makeBgmStub();
    runBgm(env, stub);
    const mini = env.document.getElementById("bgmMini");
    t("VM 有 .chatbar 时迷你条仍插在 chatbar 前（旧路径兼容）", !!mini && mini.parentNode === viewHost && viewHost.children.indexOf(mini) === 0);
  }

  console.log(`bgm_minibar: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log("FAIL: VM 测试异常 —", e && e.stack || e);
  console.log(`bgm_minibar: ${pass} pass, ${fail + 1} fail`);
  process.exit(1);
});
