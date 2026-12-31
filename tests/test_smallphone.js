/* RP_SMALLPHONE 纯模块 + 小手机 overlay 原型回归（零依赖，无网络，无真实用户数据）。
 * 覆盖：隐藏块 parse/strip、坏 JSON/未闭合/未知字段/原型键/上限、正文不被 strip 影响、
 * 工具条入口自注入（无全局悬浮按钮、无内联 onclick）、overlay 示例/粘贴/传入模型渲染、
 * textContent 防注入、默认不自动打开/不联网/不改聊天记录、配置与数据可序列化。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const RP_SRC = fs.readFileSync(path.join(ROOT, "www", "rp", "smallphone.js"), "utf8");
const UI_SRC = fs.readFileSync(path.join(ROOT, "www", "js", "app_smallphone.js"), "utf8");
const INDEX_SRC = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
const A = require(path.join(ROOT, "www", "rp", "smallphone.js"));

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
function block(obj){
  return "<!-- <fsphone-data>" + (typeof obj === "string" ? obj : JSON.stringify(obj)) + "</fsphone-data> -->";
}
const NEUTRAL = {
  version: 1,
  items: [
    { type: "voice", from: "阿澄", duration: 8.2, text: "今晚风有点凉，记得加件外套。" },
    { type: "voice", from: "小禾", transcript: "语音转写文本" },
    { type: "transfer", from: "阿澄", amount: 12.345, note: "热饮钱" },
    { type: "inner", from: "小禾", text: "其实还想多聊两句。" }
  ]
};

/* ================= 1. 模块 API 与 UMD ================= */
t("模块导出 parse/strip/buildPrompt/normalizeData/LIMITS",
  typeof A.parse === "function" && typeof A.strip === "function" &&
  typeof A.buildPrompt === "function" && typeof A.normalizeData === "function" &&
  !!A.LIMITS && typeof A.LIMITS.items === "number");
t("require 后也挂 globalThis.RP_SMALLPHONE",
  typeof globalThis.RP_SMALLPHONE === "object" && globalThis.RP_SMALLPHONE === A);
t("UMD 在无 module 的全局环境同样挂 RP_SMALLPHONE", (() => {
  const sb = { console };
  sb.window = sb; sb.globalThis = sb;
  vm.createContext(sb);
  vm.runInContext(RP_SRC, sb, { filename: "rp/smallphone.js" });
  return sb.RP_SMALLPHONE && typeof sb.RP_SMALLPHONE.parse === "function";
})());
function stripComments(src){
  let out = "", i = 0, q = null;
  while(i < src.length){
    const c = src[i], n = src[i + 1];
    if(q){
      out += c; i++;
      if(c === "\\"){ out += src[i] || ""; i++; continue; }
      if(c === q) q = null;
      continue;
    }
    if(c === '"' || c === "'" || c === "`"){ q = c; out += c; i++; continue; }
    if(c === "/" && n === "/"){ while(i < src.length && src[i] !== "\n") i++; continue; }
    if(c === "/" && n === "*"){
      i += 2;
      while(i < src.length && !(src[i] === "*" && src[i + 1] === "/")){
        if(src[i] === "\n") out += "\n";
        i++;
      }
      i += 2;
      continue;
    }
    out += c; i++;
  }
  return out;
}
t("纯模块源码不碰 DOM/存储/网络/LLM/chat",
  !/\bdocument\b|\blocalStorage\b|\bfetch\s*\(|XMLHttpRequest|\bLLM\b|\bRP_NET\b|\bCHAT\b/.test(stripComments(RP_SRC)));
t("模块导出常量为可 JSON 序列化纯数据",
  (() => {
    const round = JSON.parse(JSON.stringify({ LIMITS: A.LIMITS, TAG: A.TAG, PROTOCOL_VERSION: A.PROTOCOL_VERSION }));
    return round.LIMITS.items === A.LIMITS.items && round.TAG === "fsphone-data" && round.PROTOCOL_VERSION === 1;
  })());

/* ================= 2. parse 正常归一化 ================= */
t("parse 解析注释包裹隐藏块并归一化三类条目", (() => {
  const raw = "开场正文。\n" + block(NEUTRAL) + "\n收尾正文。";
  const r = A.parse(raw);
  return r.ok && r.found && r.error === "" && r.data && r.data.version === 1 &&
    r.items.length === 4 && r.data.items.length === 4 &&
    r.items[0].type === "voice" && r.items[0].from === "阿澄" &&
    r.items[0].duration === 8.2 && r.items[0].text === "今晚风有点凉，记得加件外套。" &&
    r.items[0].transcript === r.items[0].text &&
    r.items[1].type === "voice" && r.items[1].text === "语音转写文本" &&
    r.items[1].transcript === "语音转写文本" && r.items[1].duration === 0 &&
    r.items[2].type === "transfer" && r.items[2].amount === 12.35 && r.items[2].note === "热饮钱" &&
    r.items[3].type === "inner" && r.items[3].text === "其实还想多聊两句。";
})());
t("parse 接受裸标签 <fsphone-data> 块", (() => {
  const raw = "前文<fsphone-data>" + JSON.stringify({ items: [{ type: "inner", from: "甲", text: "心声" }] }) + "</fsphone-data>后文";
  const r = A.parse(raw);
  return r.ok && r.found && r.items.length === 1 && r.items[0].type === "inner";
})());
t("parse 接受空 items 与 version 缺省", (() => {
  const r1 = A.parse(block({ version: 1, items: [] }));
  const r2 = A.parse(block({ items: [] }));
  return r1.ok && r1.found && r1.data.items.length === 0 &&
    r2.ok && r2.found && r2.data.items.length === 0;
})());
t("parse 合并多个完整合法块", (() => {
  const raw = block({ items: [{ type: "inner", from: "甲", text: "一" }] }) + "\n" +
    block({ items: [{ type: "inner", from: "乙", text: "二" }] });
  const r = A.parse(raw);
  return r.ok && r.found && r.items.length === 2 && r.items[0].from === "甲" && r.items[1].from === "乙";
})());

/* ================= 3. parse/strip 坏块与异常输入 ================= */
t("parse 非字符串输入不抛且 ok/found=false", (() => {
  const a = A.parse(null), b = A.parse(123), c = A.parse({ items: [] });
  return !a.ok && !a.found && !b.ok && !b.found && !c.ok && !c.found && Array.isArray(a.items) &&
    A.strip(null).changed === false && A.strip(123).text === 123;
})());
t("parse 普通正文无块：found=false/ok=false，strip 原样返回", (() => {
  const raw = "没有任何隐藏块的普通正文。\n第二行。";
  const r = A.parse(raw), s = A.strip(raw);
  return !r.ok && !r.found && r.data === null && r.items.length === 0 &&
    s.changed === false && s.text === raw;
})());
t("坏 JSON 完整块：parse 报 bad-json，strip 保留原文不抛", (() => {
  const raw = "前文\n" + block("{not valid json") + "\n后文";
  const r = A.parse(raw), s = A.strip(raw);
  return r.found === true && r.ok === false && r.error === "bad-json" && r.data === null &&
    s.changed === false && s.text === raw;
})());
t("未闭合标签：parse 不接收，strip 原样保留", (() => {
  const raw = "正文 <fsphone-data>" + JSON.stringify({ items: [] }) + "\n尾部正文";
  const r = A.parse(raw), s = A.strip(raw);
  return r.found === false && r.ok === false && s.changed === false && s.text === raw;
})());
t("未闭合 HTML 注释内的块不接收，strip 保留原文", (() => {
  const raw = "正文 <!-- <fsphone-data>" + JSON.stringify({ items: [] }) + "</fsphone-data>";
  const r = A.parse(raw), s = A.strip(raw);
  return r.found === false && r.ok === false && s.changed === false && s.text === raw;
})());
t("空块/空 JSON 对象/顶层数组拒绝", (() => {
  const a = A.parse(block("   ")), b = A.parse(block({})), c = A.parse(block("[]"));
  return !a.ok && a.found && a.error === "bad-json" &&
    !b.ok && b.found && b.error.length > 0 && !c.ok && c.found && c.error === "invalid-data";
})());
t("字段白名单：根/条目未知字段整块拒绝且 strip 不改写", (() => {
  const r1raw = block({ version: 1, items: [], extra: true });
  const r2raw = block({ items: [{ type: "inner", from: "甲", text: "你好", extra: 1 }] });
  const r1 = A.parse(r1raw), r2 = A.parse(r2raw);
  return !r1.ok && r1.error.indexOf("unknown-field") >= 0 && A.strip(r1raw).text === r1raw &&
    !r2.ok && r2.error.indexOf("unknown-field") >= 0 && A.strip(r2raw).text === r2raw;
})());
t("类型/必填/数值校验：错误条目拒绝", (() => {
  const bad = [
    { items: [{ type: "photo", from: "甲", text: "x" }] },
    { items: [{ type: "voice", from: "甲" }] },
    { items: [{ type: "voice", from: "甲", duration: 5 }] },
    { items: [{ type: "voice", from: "甲", text: "x", duration: -1 }] },
    { items: [{ type: "voice", from: "甲", text: "x", duration: "5" }] },
    { items: [{ type: "transfer", from: "甲", amount: 0 }] },
    { items: [{ type: "transfer", from: "甲", amount: -3 }] },
    { items: [{ type: "transfer", from: "甲", amount: "3" }] },
    { items: [{ type: "transfer", from: "甲", amount: 2, note: 5 }] },
    { items: [{ type: "inner", from: "", text: "x" }] },
    { items: [{ type: "inner", from: "甲", text: "x", text2: "y" }] },
    { version: 2, items: [] },
    { items: "not-array" }
  ];
  return bad.every(obj => {
    const raw = block(obj);
    const r = A.parse(raw);
    return r.found === true && r.ok === false && r.data === null && A.strip(raw).text === raw;
  });
})());
t("拒绝原型键 __proto__/constructor/prototype 且不污染对象", (() => {
  const raws = [
    '<!-- <fsphone-data>{"version":1,"items":[{"type":"inner","from":"甲","text":"你好","__proto__":{"polluted":1}}]}</fsphone-data> -->',
    '<!-- <fsphone-data>{"version":1,"items":[],"constructor":{"x":1}}</fsphone-data> -->',
    '<!-- <fsphone-data>{"version":1,"items":[{"type":"inner","from":"甲","text":"你好","prototype":{"y":2}}]}</fsphone-data> -->'
  ];
  const results = raws.map(raw => {
    const r = A.parse(raw);
    return r.found === true && r.ok === false && r.error === "forbidden-key" && A.strip(raw).text === raw;
  });
  return results.every(Boolean) && ({}).polluted === undefined && Object.prototype.polluted === undefined;
})());
t("条数上限：items 超量截断到 LIMITS.items", (() => {
  const many = [];
  for(let i = 0; i < A.LIMITS.items + 7; i++) many.push({ type: "inner", from: "甲", text: "第" + i + "条" });
  const r = A.parse(block({ items: many }));
  return r.ok && r.items.length === A.LIMITS.items && r.data.items.length === A.LIMITS.items;
})());
t("块数上限与原文长度上限拒绝", (() => {
  const blocks = [];
  for(let i = 0; i < A.LIMITS.blocks + 1; i++) blocks.push(block({ items: [] }));
  const rawMany = blocks.join("\n");
  const r1 = A.parse(rawMany);
  const rawBig = "正".repeat(A.LIMITS.raw + 1);
  const r2 = A.parse(rawBig), s2 = A.strip(rawBig);
  return r1.found && !r1.ok && r1.error === "too-many-blocks" && A.strip(rawMany).text === rawMany &&
    !r2.ok && !r2.found && r2.error === "too-large" && s2.changed === false && s2.text === rawBig;
})());
t("字段长度上限：超长 from/text/note 截断到上限", (() => {
  const longFrom = "甲".repeat(A.LIMITS.from + 20);
  const longText = "文".repeat(A.LIMITS.text + 50);
  const longNote = "注".repeat(A.LIMITS.note + 30);
  const raw = block({ items: [
    { type: "voice", from: longFrom, duration: 999999, text: longText },
    { type: "voice", from: "乙", text: "x", duration: A.LIMITS.duration + 1 },
    { type: "transfer", from: longFrom, amount: A.LIMITS.amount + 1, note: longNote },
    { type: "inner", from: longFrom, text: longText }
  ] });
  const r = A.parse(block({ items: [
    { type: "voice", from: longFrom, duration: 3, text: longText },
    { type: "transfer", from: longFrom, amount: 1, note: longNote },
    { type: "inner", from: longFrom, text: longText }
  ] }));
  const overDuration = A.parse(raw);
  return r.ok && r.items[0].from.length <= A.LIMITS.from && r.items[0].text.length <= A.LIMITS.text &&
    r.items[0].transcript.length <= A.LIMITS.transcript &&
    r.items[1].from.length <= A.LIMITS.from && r.items[1].note.length <= A.LIMITS.note &&
    r.items[2].text.length <= A.LIMITS.text &&
    !overDuration.ok;
})());

/* ================= 4. strip 只剥离合法块，不影响正文 ================= */
t("strip 剥离独立行块并保持正文可读", (() => {
  const raw = "第一段正文。\n" + block(NEUTRAL) + "\n第二段正文。";
  const s = A.strip(raw);
  const r = A.parse(raw);
  return r.ok && s.changed === true &&
    s.text === "第一段正文。\n第二段正文。" &&
    s.text.indexOf("<fsphone-data>") < 0 &&
    A.strip(s.text).changed === false;
})());
t("strip 行内块只删块本身", (() => {
  const raw = "前文" + block({ items: [{ type: "inner", from: "甲", text: "心声" }] }) + "后文";
  const s = A.strip(raw);
  return s.changed === true && s.text === "前文后文";
})());
t("strip 保留正文空行结构（块独占行不额外制造空行）", (() => {
  const raw = "前文\n\n" + block(NEUTRAL) + "\n\n后文";
  const s = A.strip(raw);
  return s.changed === true && s.text === "前文\n\n后文";
})());
t("strip 多合法块全部剥离、坏块保留原文", (() => {
  const good = block({ items: [{ type: "inner", from: "甲", text: "可剥离" }] });
  const bad = block("{bad json");
  const raw = "正文\n" + good + "\n" + bad + "\n结尾";
  const s = A.strip(raw);
  const r = A.parse(raw);
  return !r.ok && r.found && r.error === "bad-json" &&
    s.changed === true && s.text.indexOf("可剥离") < 0 &&
    s.text.indexOf(bad) >= 0 && s.text.indexOf("正文") >= 0 && s.text.indexOf("结尾") >= 0;
})());

/* ================= 5. buildPrompt 与数据可序列化 ================= */
t("buildPrompt 包含隐藏块协议/三类条目/上限且确定性、无真实数据",
  (() => {
    const p1 = A.buildPrompt(), p2 = A.buildPrompt();
    return typeof p1 === "string" && p1 === p2 && p1.length > 0 && p1.length < 1200 &&
      p1.indexOf("<!-- <fsphone-data>") >= 0 &&
      p1.indexOf("</fsphone-data> -->") >= 0 &&
      p1.indexOf("voice") >= 0 && p1.indexOf("transfer") >= 0 && p1.indexOf("inner") >= 0 &&
      p1.indexOf("transcript") >= 0 && p1.indexOf("items 最多 " + A.LIMITS.items + " 条") >= 0 &&
      !/https?:\/\//i.test(p1) && !/api[_-]?key|secret|token/i.test(p1);
  })());
t("归一化模型/示例数据可 JSON 往返序列化", (() => {
  const r = A.parse(block(NEUTRAL));
  const json = JSON.stringify(r.data);
  const round = JSON.parse(json);
  return JSON.stringify(round) === json &&
    JSON.stringify(round.items) === JSON.stringify(r.data.items) &&
    A.normalizeData(round) !== null;
})());

/* ================= 6. UI 原型：纯 Node 假 DOM ================= */
function makeEnv(opts){
  const o = opts || {};
  class El {
    constructor(tag){
      this.tagName = String(tag).toUpperCase();
      this.className = "";
      this._text = "";
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.id = "";
      this.type = "";
      this.value = "";
      this.style = {};
    }
    get firstChild(){ return this.children[0] || null; }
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
    appendChild(c){
      if(c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    removeChild(c){
      const i = this.children.indexOf(c);
      if(i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    }
    remove(){ if(this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v){ this.attrs[k] = String(v); if(k === "id") this.id = String(v); }
    getAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    hasAttribute(k){ return Object.prototype.hasOwnProperty.call(this.attrs, k); }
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
      (this.listeners[e.type] || []).slice().forEach(fn => fn.call(this, e));
      return true;
    }
    click(){ this.dispatchEvent({ type: "click", target: this }); }
    get classList(){
      const self = this;
      const list = () => String(self.className || "").split(/\s+/).filter(Boolean);
      return {
        add(cls){ const a = list(); if(a.indexOf(cls) < 0) a.push(cls); self.className = a.join(" "); },
        remove(cls){ self.className = list().filter(x => x !== cls).join(" "); },
        contains(cls){ return list().indexOf(cls) >= 0; }
      };
    }
  }
  function walkAll(root, out){
    out = out || [];
    if(!root) return out;
    out.push(root);
    for(const c of root.children) walkAll(c, out);
    return out;
  }
  function byClass(cls, root){
    return walkAll(root || body).filter(n => String(n.className || "").split(/\s+/).indexOf(cls) >= 0);
  }
  function byTag(tag, root){
    const up = String(tag).toUpperCase();
    return walkAll(root || body).filter(n => n.tagName === up);
  }
  function byText(tag, text, root){
    return byTag(tag, root).filter(n => n.textContent === text);
  }
  const docListeners = {};
  const body = new El("body");
  const head = new El("head");
  const html = new El("html");
  const doc = {
    _listeners: docListeners,
    readyState: o.readyState || "complete",
    body, head, documentElement: html,
    createElement(tag){ return new El(tag); },
    addEventListener(type, fn){ (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn){
      const a = docListeners[type] || [];
      const i = a.indexOf(fn);
      if(i >= 0) a.splice(i, 1);
    },
    dispatchEvent(ev){
      const e = ev || {};
      if(!e.target) e.target = doc;
      (docListeners[e.type] || []).slice().forEach(fn => fn.call(doc, e));
      return true;
    },
    getElementById(id){
      const find = root => {
        for(const n of walkAll(root)) if(n.id === id) return n;
        return null;
      };
      return find(body) || find(head);
    },
    querySelector(sel){
      if(String(sel).charAt(0) === "#") return doc.getElementById(String(sel).slice(1));
      if(String(sel).charAt(0) === ".") return byClass(String(sel).slice(1))[0] || null;
      return byTag(sel)[0] || null;
    },
    querySelectorAll(sel){
      if(String(sel).charAt(0) === "#"){
        const n = doc.getElementById(String(sel).slice(1));
        return n ? [n] : [];
      }
      if(String(sel).charAt(0) === ".") return byClass(String(sel).slice(1));
      return byTag(sel);
    }
  };
  let moCb = null;
  const moObserved = [];
  class MO {
    constructor(cb){ moCb = cb; }
    observe(target, config){ moObserved.push({ target, config }); }
    disconnect(){}
  }
  const storageMap = {};
  let storageWrites = 0;
  const storage = {
    getItem(k){ return Object.prototype.hasOwnProperty.call(storageMap, k) ? storageMap[k] : null; },
    setItem(k, v){ storageWrites++; storageMap[k] = String(v); },
    removeItem(k){ delete storageMap[k]; }
  };
  let alertCalls = 0;
  let timerSeq = 0;
  const timers = [];
  const ctxObj = {
    console: { warn(){}, log(){}, error(){}, info(){} },
    document: doc,
    setTimeout(fn, ms){ const id = ++timerSeq; timers.push({ id, fn, ms }); return id; },
    clearTimeout(){},
    localStorage: storage,
    MutationObserver: o.noMO ? undefined : MO,
    alert(){ alertCalls++; },
    fetch(){ throw new Error("UI 原型不应联网"); }
  };
  ctxObj.window = ctxObj;
  ctxObj.globalThis = ctxObj;
  vm.createContext(ctxObj);
  const env = { ctx: ctxObj, doc, body, head, byClass, byTag, byText, walkAll, docListeners, moObserved, timers, storageMap };
  env.storageWrites = () => storageWrites;
  env.alertCalls = () => alertCalls;
  env.triggerMutation = () => { if(typeof moCb === "function") moCb([]); };
  env.addToolbar = () => {
    const bar = doc.createElement("div");
    bar.className = "asst_tools";
    bar.id = "asstTools";
    body.appendChild(bar);
    return bar;
  };
  env.load = () => {
    vm.runInContext(RP_SRC, ctxObj, { filename: "rp/smallphone.js" });
    vm.runInContext(UI_SRC, ctxObj, { filename: "js/app_smallphone.js" });
    return env;
  };
  if(o.toolbar) env.addToolbar();
  return env;
}

/* 静态守卫：新入口脚本、无全局悬浮、无内联 onclick/未转义模板插值/远程脚本 */
t("index 引入 rp/smallphone.js 与 js/app_smallphone.js", (() => {
  const srcs = [...INDEX_SRC.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
  return srcs.includes("rp/smallphone.js") && srcs.includes("js/app_smallphone.js") &&
    srcs.indexOf("rp/smallphone.js") < srcs.indexOf("app.js") &&
    srcs.indexOf("js/app_smallphone.js") < srcs.indexOf("app.js");
})());
t("app_smallphone.js 文件头是 app 分段 36", /^\/\* 浮生 · app 分段 36：/.test(UI_SRC));
t("UI 源码无内联 onclick/未转义模板插值/innerHTML/远程脚本/网络/模型调用",
  !/onclick\s*=/.test(UI_SRC) && !/\$\{/.test(UI_SRC) &&
  !/\.innerHTML\b|\.outerHTML\b|insertAdjacentHTML/.test(UI_SRC) &&
  !/https?:\/\//i.test(UI_SRC) && !/\bfetch\s*\(|XMLHttpRequest|\bLLM\b|\bRP_NET\b|\bCHAT\b/.test(UI_SRC));
t("UI 源码不写本地存储/聊天记录/不新增依赖", !/localStorage|saveJSON|getHist/.test(UI_SRC) &&
  !/require\s*\(|import\s+/.test(UI_SRC));

/* 入口注入与默认不自动打开 */
{
  const env = makeEnv({ toolbar: false });
  env.load();
  t("加载时不自动打开 overlay、不自动写数据",
    env.ctx.SmallPhoneUI.isOpen() === false &&
    env.ctx.SmallPhoneUI.getModel() === null &&
    env.byClass("sp-overlay").length === 0 &&
    env.storageWrites() === 0 && env.alertCalls() === 0);
  t("找不到 .asst_tools 时静默等待、无全局 fixed 悬浮按钮",
    typeof env.ctx.SmallPhoneUI.ensureEntry === "function" &&
    env.byClass("asst_tool").length === 0 &&
    env.byClass("sp-entry").length === 0 &&
    env.doc.getElementById("spEntryBtn") === null);
  env.addToolbar();
  env.triggerMutation();
  t("工具条出现后自动注入「📱 小手机」入口",
    env.doc.getElementById("spEntryBtn") !== null &&
    env.doc.getElementById("spEntryBtn").textContent === "📱 小手机" &&
    env.doc.getElementById("spEntryBtn").className === "asst_tool" &&
    env.doc.getElementById("spEntryBtn").parentNode.className === "asst_tools");
  t("入口按钮无 onclick 属性、使用 addEventListener 点击",
    env.doc.getElementById("spEntryBtn").getAttribute("onclick") === null &&
    (env.doc.getElementById("spEntryBtn").listeners.click || []).length === 1);
  env.doc.getElementById("spEntryBtn").click();
  t("点击入口打开独立 overlay（含标题/粘贴区/示例/渲染/关闭）",
    env.ctx.SmallPhoneUI.isOpen() === true &&
    env.byClass("sp-overlay").length === 1 &&
    env.doc.getElementById("spOverlay") !== null &&
    env.byText("span", "📱 小手机 · 彩蛋原型").length === 1 &&
    env.byText("button", "示例").length === 1 &&
    env.byText("button", "渲染粘贴").length === 1 &&
    env.byText("button", "关闭").length === 1 &&
    env.byClass("sp-paste-input").length === 1);
  const style = env.doc.getElementById("spStyle");
  t("样式自包含注入：含三类气泡类、无 url/@import/远程字体",
    !!style && style.tagName === "STYLE" &&
    style.textContent.indexOf(".sp-voice") >= 0 &&
    style.textContent.indexOf(".sp-transfer") >= 0 &&
    style.textContent.indexOf(".sp-inner") >= 0 &&
    !/url\s*\(|@import|@font-face/i.test(style.textContent));
  t("overlay 与文档内无内联 onclick 属性",
    env.walkAll(env.body).every(n => !n.hasAttribute("onclick")));
}

/* 示例 / 粘贴 / 传入模型渲染 + textContent 防注入 + 关闭 */
{
  const env = makeEnv({ toolbar: true }).load();
  env.doc.getElementById("spEntryBtn").click();
  const overlay = env.doc.getElementById("spOverlay");
  const demoBtn = env.byText("button", "示例", overlay)[0];
  demoBtn.click();
  t("「示例」生成并渲染中性虚构三类气泡",
    env.byClass("sp-voice", overlay).length === 1 &&
    env.byClass("sp-transfer", overlay).length === 1 &&
    env.byClass("sp-inner", overlay).length === 1 &&
    env.byText("div", "「明明想多聊两句，却只回了句晚安。」", overlay).length === 1 &&
    env.byClass("sp-bubbles", overlay)[0].textContent.indexOf("18.50") >= 0 &&
    env.byClass("sp-bubbles", overlay)[0].textContent.indexOf("今晚风有点凉") >= 0);
  t("示例同时把隐藏块 JSON 填入粘贴框且可被模块 parse",
    (() => {
      const val = env.byClass("sp-paste-input", overlay)[0].value;
      const r = env.ctx.RP_SMALLPHONE.parse(val);
      return val.indexOf("<!-- <fsphone-data>") === 0 && r.ok && r.items.length === 3;
    })());
  t("示例模型可序列化且无环", (() => {
    const dm = env.ctx.SmallPhoneUI.demoModel();
    const json = JSON.stringify(dm);
    return typeof json === "string" && JSON.parse(json).items.length === 3;
  })());

  const pasteEl = env.byClass("sp-paste-input", overlay)[0];
  const renderBtn = env.byText("button", "渲染粘贴", overlay)[0];
  pasteEl.value = block({ items: [
    { type: "voice", from: "甲", transcript: "粘贴语音转写", duration: 3 },
    { type: "transfer", from: "乙", amount: 5, note: "拼车" }
  ] });
  renderBtn.click();
  t("粘贴隐藏块后渲染对应气泡并替换旧内容",
    env.byClass("sp-voice", overlay).length === 1 &&
    env.byClass("sp-transfer", overlay).length === 1 &&
    env.byClass("sp-inner", overlay).length === 0 &&
    env.byClass("sp-bubbles", overlay)[0].textContent.indexOf("粘贴语音转写") >= 0 &&
    env.byClass("sp-bubbles", overlay)[0].textContent.indexOf("5.00") >= 0);

  pasteEl.value = block("{bad json");
  renderBtn.click();
  t("粘贴坏 JSON 不抛、显示错误状态且保留已渲染气泡",
    env.byClass("sp-status", overlay)[0].textContent.indexOf("不合法") >= 0 ||
    env.byClass("sp-status", overlay)[0].textContent.indexOf("未闭合") >= 0 ||
    env.byClass("sp-status", overlay)[0].textContent.indexOf("非法") >= 0);
  t("粘贴坏 JSON 后仍保持原型可用", env.ctx.SmallPhoneUI.isOpen() === true &&
    env.byClass("sp-voice", overlay).length === 1);

  env.ctx.SmallPhoneUI.close();
  t("关闭移除 overlay 并清理键盘监听",
    env.ctx.SmallPhoneUI.isOpen() === false &&
    env.doc.getElementById("spOverlay") === null &&
    (env.docListeners.keydown || []).length === 0);

  const passed = {
    version: 1,
    items: [{ type: "inner", from: "丙", text: "传入模型渲染" }]
  };
  const ov2 = env.ctx.SmallPhoneUI.open({ model: passed });
  t("open({model}) 直接渲染传入的归一化模型",
    !!ov2 && env.ctx.SmallPhoneUI.isOpen() &&
    env.byClass("sp-inner", ov2).length === 1 &&
    env.byText("div", "「传入模型渲染」", ov2).length === 1);

  const ovRaw = env.ctx.SmallPhoneUI.open({ raw: block({ items: [{ type: "voice", from: "丁", text: "原始块" }] }) });
  t("open({raw}) 渲染隐藏块文本",
    !!ovRaw && env.byClass("sp-voice", ovRaw).length === 1 &&
    env.byClass("sp-bubbles", ovRaw)[0].textContent.indexOf("原始块") >= 0);

  const xssText = '<img src=x onerror="window.__spXss=1"><script>window.__spXss=2</script>';
  const xssModel = { items: [{ type: "inner", from: "<b>甲</b>", text: xssText }] };
  const ovXss = env.ctx.SmallPhoneUI.open({ model: xssModel });
  t("模型文本只用 textContent 渲染：不生成 img/script，不执行注入",
    env.byTag("img", ovXss).length === 0 && env.byTag("script", ovXss).length === 0 &&
    env.ctx.__spXss === undefined && env.alertCalls() === 0 &&
    env.byClass("sp-inner", ovXss)[0].textContent.indexOf("<img src=x") >= 0 &&
    env.byClass("sp-inner", ovXss)[0].textContent.indexOf("<script>") >= 0);

  env.doc.dispatchEvent({ type: "keydown", key: "Escape" });
  t("Esc 关闭 overlay", env.ctx.SmallPhoneUI.isOpen() === false &&
    env.doc.getElementById("spOverlay") === null);
  t("全流程无聊天/模型/网络/存储写入、无 alert 弹窗",
    env.storageWrites() === 0 && env.alertCalls() === 0);
  t("overlay 内容与模型数据可 JSON 序列化",
    (() => {
      const ov = env.ctx.SmallPhoneUI.open({ model: NEUTRAL });
      const items = env.ctx.SmallPhoneUI.getItems();
      const model = env.ctx.SmallPhoneUI.getModel();
      const ok = JSON.stringify(items) === JSON.stringify(model.items) &&
        JSON.stringify(JSON.parse(JSON.stringify(model))) === JSON.stringify(model);
      env.ctx.SmallPhoneUI.close();
      return !!ov && ok;
    })());
}

/* 无 MutationObserver 时重试/事件兜底仍能找到工具条 */
{
  const env = makeEnv({ toolbar: false, noMO: true }).load();
  env.addToolbar();
  env.doc.dispatchEvent({ type: "DOMContentLoaded" });
  t("无 MutationObserver 时 DOMContentLoaded 后仍注入入口",
    env.doc.getElementById("spEntryBtn") !== null);
}

console.log("test_smallphone: " + pass + " pass, " + fail + " fail");
if(fail) process.exit(1);
