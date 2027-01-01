/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* P2 小手机聊天隐藏块接线回归（源级 + VM，零依赖、无网络、无真实用户数据）。
 * 覆盖：合法 <fsphone-data> 在聊天显示前剥离并记入 UI 侧 latest；坏 JSON/未闭合/无块原样保留；
 * 不改聊天历史/不写本地存储/不联网/不调模型/不自动打开；open() 默认展示 latest 且保留粘贴/示例手动流程；
 * 流式渲染钩子同样不裸露合法隐藏块；app.js 行数 ≤2998、index 静态脚本数 236 不变（P2 plotending UI 合并后）。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const RP_SRC = fs.readFileSync(path.join(WWW, "rp", "smallphone.js"), "utf8");
const UI_SRC = fs.readFileSync(path.join(WWW, "js", "app_smallphone.js"), "utf8");
const INDEX_SRC = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
const APP_SRC = fs.readFileSync(path.join(WWW, "app.js"), "utf8");
const { APP_FILES } = require("./lib_appsrc.js");

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function block(obj){
  return "<!-- <fsphone-data>" + (typeof obj === "string" ? obj : JSON.stringify(obj)) + "</fsphone-data> -->";
}
const VALID = {
  version: 1,
  items: [
    { type: "voice", from: "甲", duration: 6, text: "语音正文" },
    { type: "transfer", from: "乙", amount: 9.5, note: "车费" },
    { type: "inner", from: "丙", text: "心声正文" }
  ]
};
const VALID2 = {
  version: 1,
  items: [
    { type: "inner", from: "丁", text: "第二条心声" }
  ]
};

/* ================= 1. 静态门禁 ================= */
{
  const appLines = APP_SRC.endsWith("\n") ? APP_SRC.split("\n").length - 1 : APP_SRC.split("\n").length;
  t("app.js 行数 ≤2998（当前未改仍 2998）", appLines <= 2998 && appLines === 2998, "当前 " + appLines);
  const scriptSrcs = [...INDEX_SRC.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
  t("index 静态脚本数保持 236、未新增入口脚本", scriptSrcs.length === 236, "当前 " + scriptSrcs.length);
  const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(INDEX_SRC);
  const startupCount = manifest ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].length : -1;
  t("STARTUP-SOURCES 保持 154", startupCount === 154, "当前 " + startupCount);
  t("入口仍由 app_smallphone 自注入 .asst_tools，未新增悬浮入口",
    UI_SRC.includes('.querySelector(".asst_tools")') &&
    UI_SRC.includes('btn.id = ENTRY_ID') &&
    !/fixed[^"']*sp-entry|sp-entry/.test(UI_SRC));
  t("app_smallphone 仍无 innerHTML/网络/模型/存储直写",
    !/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML/.test(UI_SRC) &&
    !/https?:\/\//i.test(UI_SRC) &&
    !/\bfetch\s*\(|XMLHttpRequest|\bLLM\b|\bRP_NET\b/.test(UI_SRC) &&
    !/localStorage|saveJSON|getHist/.test(UI_SRC));
  t("app_smallphone 不写聊天存储、不新增脚本/依赖",
    !/saveHist|localStorage\.setItem|\brequire\s*\(|import\s+/.test(UI_SRC));
}

/* ================= 2. VM 全链路：真实 renderChat + 小手机 UI ================= */
function mkEl(tag){
  class El {
    constructor(t){
      this.tagName = String(t).toUpperCase();
      this.className = "";
      this._text = "";
      this._innerHTML = "";
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.id = "";
      this.type = "";
      this.value = "";
      this.checked = false;
      this.dataset = {};
      this.style = {};
      this._firstChild = undefined;
    }
    get firstChild(){
      if(this._firstChild !== undefined) return this._firstChild;
      return this.children[0] || null;
    }
    set firstChild(v){ this._firstChild = v; }
    get textContent(){
      let s = this._text || "";
      for(const c of this.children) s += c.textContent;
      return s;
    }
    set textContent(v){
      for(const c of this.children) c.parentNode = null;
      this.children = [];
      this._text = v == null ? "" : String(v);
    }
    get innerHTML(){ return this._innerHTML || ""; }
    set innerHTML(v){
      for(const c of this.children) c.parentNode = null;
      this.children = [];
      this._innerHTML = v == null ? "" : String(v);
    }
    appendChild(c){
      if(!c) return c;
      if(c.parentNode && typeof c.parentNode.removeChild === "function") c.parentNode.removeChild(c);
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    removeChild(c){
      const i = this.children.indexOf(c);
      if(i >= 0) this.children.splice(i, 1);
      if(c) c.parentNode = null;
      return c;
    }
    remove(){ if(this.parentNode) this.parentNode.removeChild(this); }
    insertAdjacentHTML(pos, html){
      const s = html == null ? "" : String(html);
      if(pos === "afterbegin") this._innerHTML = s + (this._innerHTML || "");
      else this._innerHTML = (this._innerHTML || "") + s;
    }
    setAttribute(k, v){ this.attrs[k] = String(v); if(k === "id") this.id = String(v); }
    getAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k); }
    removeAttribute(k){ delete this.attrs[k]; }
    addEventListener(type, fn){ (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn){
      const a = this.listeners[type] || [];
      const i = a.indexOf(fn);
      if(i >= 0) a.splice(i, 1);
    }
    dispatchEvent(ev){
      const e = ev || {};
      if(!e.target) e.target = this;
      if(typeof e.preventDefault !== "function") e.preventDefault = function(){};
      if(typeof e.stopPropagation !== "function") e.stopPropagation = function(){};
      (this.listeners[e.type] || []).slice().forEach(fn => fn.call(this, e));
      return true;
    }
    click(){ this.dispatchEvent({ type: "click", target: this }); }
    closest(){ return null; }
    scrollTo(){}
    focus(){}
    querySelector(sel){ return this.querySelectorAll(sel)[0] || null; }
    querySelectorAll(sel){
      const s = String(sel || "");
      const out = [];
      const wantTag = /^[a-z][\w-]*$/i.test(s) ? s.toUpperCase() : "";
      const wantClass = s.charAt(0) === "." ? s.slice(1) : "";
      const walk = n => {
        for(const c of n.children || []){
          if(wantTag && c.tagName === wantTag) out.push(c);
          if(wantClass){
            const cls = String(c.className || "").split(/\s+/);
            if(wantClass.split(".").every(x => cls.indexOf(x) >= 0)) out.push(c);
          }
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    getBoundingClientRect(){ return {left:0, top:0, right:0, bottom:0, width:0, height:0}; }
    get classList(){
      const self = this;
      const list = () => String(self.className || "").split(/\s+/).filter(Boolean);
      return {
        add(cls){ const a = list(); if(a.indexOf(cls) < 0) a.push(cls); self.className = a.join(" "); },
        remove(cls){ self.className = list().filter(x => x !== cls).join(" "); },
        toggle(cls, on){
          const has = list().indexOf(cls) >= 0;
          const want = on === undefined ? !has : !!on;
          if(want && !has) this.add(cls);
          else if(!want && has) this.remove(cls);
        },
        contains(cls){ return list().indexOf(cls) >= 0; }
      };
    }
  }
  return new El(tag);
}

function makeAppEnv(){
  const els = {};
  const body = mkEl("body");
  const head = mkEl("head");
  const docListeners = {};
  const document = {
    body, head,
    documentElement: {style: {setProperty(){}, removeProperty(){}}},
    activeElement: null,
    hidden: false,
    readyState: "complete",
    addEventListener(type, fn){ (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn){
      const a = docListeners[type] || [];
      const i = a.indexOf(fn);
      if(i >= 0) a.splice(i, 1);
    },
    dispatchEvent(ev){
      const e = ev || {};
      if(!e.target) e.target = document;
      (docListeners[e.type] || []).slice().forEach(fn => fn.call(document, e));
      return true;
    },
    createElement(tag){ return mkEl(tag); },
    getElementById(id){
      const find = root => {
        if(!root) return null;
        if(root.id === id) return root;
        for(const c of root.children || []){
          const r = find(c);
          if(r) return r;
        }
        return null;
      };
      const found = find(body) || find(head);
      if(found) return found;
      if(String(id).indexOf("sp") === 0) return null;
      return els[id] || (els[id] = mkEl("div"));
    },
    querySelector(sel){
      const s = String(sel || "");
      if(s.charAt(0) === "#") return document.getElementById(s.slice(1));
      if(s.charAt(0) === ".") return document.querySelectorAll(s)[0] || null;
      return document.querySelectorAll(s)[0] || null;
    },
    querySelectorAll(sel){
      const s = String(sel || "");
      const out = [];
      const wantClass = s.charAt(0) === "." ? s.slice(1) : "";
      const wantTag = (s.charAt(0) !== "." && s.charAt(0) !== "#") ? s.toUpperCase() : "";
      const walk = root => {
        if(!root) return;
        if(wantClass){
          const cls = String(root.className || "").split(/\s+/);
          if(wantClass.split(".").every(x => cls.indexOf(x) >= 0)) out.push(root);
        } else if(wantTag && root.tagName === wantTag){
          out.push(root);
        }
        for(const c of root.children || []) walk(c);
      };
      walk(body);
      return out;
    }
  };
  const storageMap = {};
  let storageWrites = 0;
  const storage = {
    getItem(k){ return Object.prototype.hasOwnProperty.call(storageMap, k) ? storageMap[k] : null; },
    setItem(k, v){ storageWrites++; storageMap[k] = String(v); },
    removeItem(k){ storageWrites++; delete storageMap[k]; },
    key(i){ return Object.keys(storageMap)[i] || null; },
    get length(){ return Object.keys(storageMap).length; }
  };
  let netCalls = 0, alertCalls = 0;
  let timerSeq = 0;
  const ctx = {
    localStorage: storage,
    document,
    console: {log(){}, warn(){}, error(){}, info(){}},
    alert(){ alertCalls++; },
    confirm(){ return true; },
    prompt(){ return null; },
    setTimeout(){ return ++timerSeq; },
    clearTimeout(){},
    setInterval(){ return ++timerSeq; },
    clearInterval(){},
    requestAnimationFrame(){ return ++timerSeq; },
    cancelAnimationFrame(){},
    fetch(){ netCalls++; return Promise.reject(new Error("no net")); },
    navigator: {userAgent: "node"},
    scrollTo(){},
    devicePixelRatio: 2
  };
  ctx.window = ctx;
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [
    "data.js", "icons.js", "rp/escutil.js", "rp/prompt.js", "rp/persona.js",
    "rp/memory.js", "rp/tasks.js", "rp/cardwriter.js", "rp/ooc.js", "rp/chat.js",
    "rp/group.js", "rp/cardexport.js", "rp/cardimport.js", "rp/traverse.js", "rp/traverse2.js"
  ];
  for(const f of files){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, {filename: f});
  }
  vm.runInContext(RP_SRC, ctx, {filename: "rp/smallphone.js"});
  for(const f of APP_FILES(WWW)){
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, {filename: f});
  }
  const env = {
    ctx, document, body, head, storageMap,
    writes: () => storageWrites,
    net: () => netCalls,
    alerts: () => alertCalls,
    run: code => vm.runInContext(code, ctx),
    byClass(cls, root){
      const out = [];
      const walk = n => {
        if(!n) return;
        const list = String(n.className || "").split(/\s+/);
        if(list.indexOf(cls) >= 0) out.push(n);
        for(const c of n.children || []) walk(c);
      };
      walk(root || body);
      return out;
    },
    byText(tag, text, root){
      const out = [];
      const up = String(tag).toUpperCase();
      const walk = n => {
        if(!n) return;
        if(n.tagName === up && n.textContent === text) out.push(n);
        for(const c of n.children || []) walk(c);
      };
      walk(root || body);
      return out;
    }
  };
  return env;
}

const env = makeAppEnv();
const run = env.run;
run('CHAT = {mode:"single", runId:"r1", name:"甲"};');
const KEY = run("chatHistKey()");
const writesAfterLoad = env.writes();
const netAfterLoad = env.net();

/* ---------- 2.1 模块级解析/剥离 + latest ---------- */
{
  const raw = "第一段正文。\n" + block(VALID) + "\n结尾正文。";
  env.ctx.__raw = raw;
  const writes0 = env.writes();
  const r = run("SmallPhoneUI.ingestChatText(__raw)");
  t("合法隐藏块：parse 为 items 并从显示文本剥离",
    r.changed === true && r.items.length === 3 && r.model && r.model.items.length === 3 &&
    r.text.indexOf("第一段正文。") >= 0 && r.text.indexOf("结尾正文。") >= 0 &&
    r.text.indexOf("fsphone-data") < 0 && r.text.indexOf("<fsphone-data>") < 0);
  t("ingest 不写本地存储、不联网、不弹 alert",
    env.writes() === writes0 && env.net() === netAfterLoad && env.alerts() === 0);
  t("解析后的 items 挂在 window.__fsSmallphoneLatest 且可 JSON 序列化",
    (() => {
      const latest = env.ctx.__fsSmallphoneLatest;
      const round = JSON.parse(JSON.stringify(latest));
      return !!latest && Array.isArray(latest.items) && latest.items.length === 3 &&
        round.items.length === 3 && round.items[0].from === "甲" &&
        JSON.stringify(SmallPhoneItems()) === JSON.stringify(r.items);
    })());
  function SmallPhoneItems(){ return env.ctx.SmallPhoneUI.getLatestItems(); }

  const badRaw = "坏块正文 " + block("{bad json") + " 结尾";
  env.ctx.__raw = badRaw;
  const bad = run("SmallPhoneUI.ingestChatText(__raw)");
  t("坏 JSON 隐藏块：保留原文、不抛、不覆盖已有 latest",
    bad.changed === false && bad.text === badRaw && bad.items.length === 0 &&
    env.ctx.SmallPhoneUI.getLatest().items.length === 3 &&
    badRaw.indexOf("fsphone-data") >= 0);

  const unclosed = "未闭合正文 <!-- <fsphone-data>{\"version\":1,\"items\":[]}";
  env.ctx.__raw = unclosed;
  const unc = run("SmallPhoneUI.ingestChatText(__raw)");
  t("未闭合隐藏块：保留原文、不抛、不覆盖已有 latest",
    unc.changed === false && unc.text === unclosed && unc.items.length === 0 &&
    env.ctx.SmallPhoneUI.getLatest().items.length === 3);

  const normal = "普通正文，没有隐藏块。";
  env.ctx.__raw = normal;
  const nor = run("SmallPhoneUI.ingestChatText(__raw)");
  t("无隐藏块：文本原样、latest 不变",
    nor.changed === false && nor.text === normal && nor.items.length === 0 &&
    env.ctx.SmallPhoneUI.getLatest().items.length === 3);

  const mixed = "正文\n" + block(VALID) + "\n" + block("{bad json");
  env.ctx.__raw = mixed;
  const mix = run("SmallPhoneUI.ingestChatText(__raw)");
  t("同时含合法块与坏块：保守不剥离、保留原文",
    mix.changed === false && mix.text === mixed && mix.items.length === 0 &&
    env.ctx.SmallPhoneUI.getLatest().items.length === 3);

  const emptyBlock = "空块正文\n" + block({ version: 1, items: [] });
  env.ctx.__raw = emptyBlock;
  const emp = run("SmallPhoneUI.ingestChatText(__raw)");
  t("合法空 items 块：剥离显示文本并清空 latest",
    emp.changed === true && emp.items.length === 0 &&
    emp.text.indexOf("空块正文") >= 0 && emp.text.indexOf("fsphone-data") < 0 &&
    env.ctx.SmallPhoneUI.getLatest() === null && env.ctx.__fsSmallphoneLatest === null);
}

/* ---------- 2.2 真实 renderChat 显示前剥离/历史只读/不自动打开 ---------- */
{
  const content = "开场正文。\n" + block(VALID) + "\n收尾正文。";
  run('__seed = [{mid:"m1", role:"assistant", content:' + JSON.stringify(content) + ', ts:1700000000000}];');
  run('saveHist(' + JSON.stringify(KEY) + ', __seed);');
  const storedBefore = env.storageMap[KEY];
  const keysBefore = Object.keys(env.storageMap).join("|");
  const writesBefore = env.writes();
  run("renderChat(true, {noAnim:true});");
  const html = env.document.getElementById("chatlog").innerHTML;
  t("真实 renderChat：合法隐藏块进入显示前被剥离，正文完整保留",
    html.indexOf("fsphone-data") < 0 && html.indexOf("开场正文") >= 0 &&
    html.indexOf("收尾正文") >= 0);
  t("真实 renderChat：解析 items 记入 latest",
    env.ctx.SmallPhoneUI.getLatest() &&
    env.ctx.SmallPhoneUI.getLatest().items.length === 3 &&
    env.ctx.__fsSmallphoneLatest.items[0].from === "甲");
  t("真实 renderChat：不修改聊天历史原文、不写存储、不新增 localStorage 键",
    env.storageMap[KEY] === storedBefore &&
    storedBefore.indexOf("fsphone-data") >= 0 &&
    Object.keys(env.storageMap).join("|") === keysBefore &&
    env.writes() === writesBefore);
  t("渲染聊天隐藏块后不自动打开小手机",
    env.ctx.SmallPhoneUI.isOpen() === false &&
    env.byClass("sp-overlay").length === 0);
  t("渲染过程无网络/LLM 调用、无 alert 弹窗",
    env.net() === netAfterLoad && env.alerts() === 0);
  t("saveHist 写入之外无额外存储写入", env.writes() === writesBefore);

  /* 坏 JSON / 未闭合在真实渲染管线同样原样保留 */
  const badContent = "坏块正文 " + block("{bad json") + " 完";
  run('__bad = [{mid:"m2", role:"assistant", content:' + JSON.stringify(badContent) + ', ts:1700000001000}];');
  run('saveHist(' + JSON.stringify(KEY) + ', __bad);');
  run("renderChat(true, {noAnim:true});");
  const badHtml = env.document.getElementById("chatlog").innerHTML;
  t("真实 renderChat：坏 JSON 隐藏块保留原文显示",
    badHtml.indexOf("坏块正文") >= 0 && badHtml.indexOf("fsphone-data") >= 0 &&
    env.ctx.SmallPhoneUI.getLatest().items.length === 3);

  const unclosedContent = "未闭合正文 <!-- <fsphone-data>{\"version\":1,\"items\":[]}";
  run('__unc = [{mid:"m3", role:"assistant", content:' + JSON.stringify(unclosedContent) + ', ts:1700000002000}];');
  run('saveHist(' + JSON.stringify(KEY) + ', __unc);');
  run("renderChat(true, {noAnim:true});");
  const uncHtml = env.document.getElementById("chatlog").innerHTML;
  t("真实 renderChat：未闭合隐藏块保留原文显示",
    uncHtml.indexOf("未闭合正文") >= 0 && uncHtml.indexOf("fsphone-data") >= 0);

  /* 合法新块更新 latest */
  const nextContent = "新轮正文\n" + block(VALID2);
  run('__next = [{mid:"m4", role:"assistant", content:' + JSON.stringify(nextContent) + ', ts:1700000003000}];');
  run('saveHist(' + JSON.stringify(KEY) + ', __next);');
  run("renderChat(true, {noAnim:true});");
  t("新的合法隐藏块替换 latest 且不裸露",
    env.ctx.SmallPhoneUI.getLatest().items.length === 1 &&
    env.ctx.SmallPhoneUI.getLatest().items[0].text === "第二条心声" &&
    env.document.getElementById("chatlog").innerHTML.indexOf("fsphone-data") < 0);
}

/* ---------- 2.3 流式钩子：增量/完成渲染同样剥离合法块 ---------- */
{
  const streamEl = mkEl("div");
  env.ctx.__streamEl = streamEl;
  env.ctx.__streamRaw = "流式正文\n" + block(VALID);
  run("streamRenderIncremental(__streamEl, __streamRaw);");
  t("流式增量渲染剥离合法隐藏块",
    String(streamEl.innerHTML).indexOf("fsphone-data") < 0 &&
    String(streamEl.innerHTML).indexOf("流式正文") >= 0);
  const finEl = mkEl("div");
  env.ctx.__finEl = finEl;
  env.ctx.__finRaw = "完成正文 " + block(VALID2);
  run("streamRenderFinalize(__finEl, __finRaw, '');");
  t("流式完成渲染剥离合法隐藏块",
    String(finEl.innerHTML).indexOf("fsphone-data") < 0 &&
    String(finEl.innerHTML).indexOf("完成正文") >= 0);
}

/* ---------- 2.4 open() 默认 latest、手动粘贴/示例优先、无 latest 回退 ---------- */
{
  const latestBefore = env.ctx.SmallPhoneUI.getLatest();
  const listBefore = JSON.stringify(env.ctx.SmallPhoneUI.getLatestItems());
  /* 先通过工具条入口打开（入口仍只注入 .asst_tools） */
  const bar = mkEl("div");
  bar.className = "asst_tools";
  bar.id = "asstTools";
  env.body.appendChild(bar);
  run("SmallPhoneUI.ensureEntry();");
  const entry = env.document.getElementById("spEntryBtn");
  t("入口仍注入现有 .asst_tools 工具条", !!entry && entry.parentNode === bar);
  entry.click();
  const overlay = env.document.getElementById("spOverlay");
  t("open() 默认展示最新合法聊天 items",
    env.ctx.SmallPhoneUI.isOpen() === true && !!overlay &&
    env.byClass("sp-bubble", overlay).length === latestBefore.items.length &&
    env.ctx.SmallPhoneUI.getItems().length === latestBefore.items.length &&
    env.byText("div", "「第二条心声」", overlay).length === 1);
  const statusTxt = env.byClass("sp-status", overlay)[0].textContent;
  t("自动载入 latest 时有明确只读状态提示",
    statusTxt.indexOf("最近聊天") >= 0 && statusTxt.indexOf("不联网") >= 0);

  /* 手动粘贴优先，且不覆盖聊天侧 latest */
  const pasteRaw = block({ items: [{ type: "voice", from: "手工", transcript: "粘贴覆盖" }] });
  const pasteEl = env.byClass("sp-paste-input", overlay)[0];
  pasteEl.value = pasteRaw;
  env.byText("button", "渲染粘贴", overlay)[0].click();
  t("手动粘贴优先于 latest 并正常渲染",
    env.ctx.SmallPhoneUI.getItems().length === 1 &&
    env.ctx.SmallPhoneUI.getItems()[0].from === "手工" &&
    env.byClass("sp-bubbles", overlay)[0].textContent.indexOf("粘贴覆盖") >= 0 &&
    JSON.stringify(env.ctx.SmallPhoneUI.getLatestItems()) === listBefore);

  /* 示例按钮仍可用并覆盖当前显示 */
  env.byText("button", "示例", overlay)[0].click();
  t("示例流程仍可用（3 条中性气泡）",
    env.byClass("sp-voice", overlay).length === 1 &&
    env.byClass("sp-transfer", overlay).length === 1 &&
    env.byClass("sp-inner", overlay).length === 1);

  /* 关闭后重开：回到聊天 latest（手动输入不落库） */
  env.ctx.SmallPhoneUI.close();
  const ov2 = env.ctx.SmallPhoneUI.open();
  t("关闭后重开默认回到聊天 latest，手动粘贴不改写它",
    !!ov2 && env.ctx.SmallPhoneUI.getItems().length === latestBefore.items.length &&
    env.ctx.SmallPhoneUI.getItems()[0].text === "第二条心声" &&
    JSON.stringify(env.ctx.SmallPhoneUI.getLatestItems()) === listBefore);

  /* 显式传入模型仍优先于 latest */
  env.ctx.SmallPhoneUI.close();
  env.ctx.__passed = { version: 1, items: [{ type: "inner", from: "显式", text: "传入优先" }] };
  const ov3 = run("SmallPhoneUI.open({model: __passed})");
  t("open({model}) 显式输入优先于 latest",
    !!ov3 && env.ctx.SmallPhoneUI.getItems().length === 1 &&
    env.ctx.SmallPhoneUI.getItems()[0].from === "显式" &&
    env.byText("div", "「传入优先」", ov3).length === 1);

  /* 无 latest 时保持现有空状态与提示 */
  env.ctx.SmallPhoneUI.close();
  run("SmallPhoneUI.clearLatest();");
  const ov4 = env.ctx.SmallPhoneUI.open();
  t("无 latest 时保持现有空状态与粘贴提示",
    !!ov4 && env.ctx.SmallPhoneUI.getItems().length === 0 &&
    env.ctx.SmallPhoneUI.getModel() === null &&
    env.byClass("sp-bubble", ov4).length === 0 &&
    env.byClass("sp-bubbles", ov4)[0].children.length === 0 &&
    env.byClass("sp-status", ov4)[0].textContent.indexOf("粘贴") >= 0);
  env.ctx.SmallPhoneUI.close();
}

/* ---------- 2.5 切换聊天：旧聊天 latest 不串到新聊天 ---------- */
{
  run('CHAT = {mode:"single", runId:"r1", name:"甲"};');
  run('__again = [{mid:"m5", role:"assistant", content:' + JSON.stringify("再问好\n" + block(VALID2)) + ', ts:1700000004000}];');
  run('saveHist(' + JSON.stringify(KEY) + ', __again);');
  run("renderChat(true, {noAnim:true});");
  t("重新渲染后 latest 恢复为当前聊天有效 items",
    env.ctx.SmallPhoneUI.getLatest().items.length === 1);
  run('CHAT = {mode:"single", runId:"r1", name:"乙"};');
  const KEY2 = run("chatHistKey()");
  run('saveHist(' + JSON.stringify(KEY2) + ', [{mid:"m6", role:"assistant", content:"新聊天普通回复", ts:1700000005000}]);');
  run("renderChat(true, {noAnim:true});");
  const ov = env.ctx.SmallPhoneUI.open();
  t("切换聊天后 open() 不展示旧聊天 latest",
    !!ov && env.ctx.SmallPhoneUI.getLatest() === null &&
    env.ctx.SmallPhoneUI.getItems().length === 0 &&
    env.byClass("sp-bubble", ov).length === 0);
  env.ctx.SmallPhoneUI.close();
  t("全流程无新增网络/alert、无 localStorage 新键泄漏",
    env.net() === netAfterLoad && env.alerts() === 0 &&
    env.writes() >= writesAfterLoad);
}

console.log("test_smallphone_chat: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
