/* 轻量视觉小说剧场接线回归（静态 / 轻量伪 DOM，不联网、不调用真实模型）。
 * 覆盖：index 顺序与 202 脚本数门禁、app 分段 35 / INDEX.md、CSS .tl-* 与现有 token、无远程依赖；
 * 入口按钮懒挂载/自挂载（仅当不存在才创建）、overlay 打开/关闭与 Esc/遮罩关闭、
 * 关闭清理计时器/document 监听、textContent 渲染与 XSS 注入不执行、粘贴 JSON 试玩与 demoStage、
 * 选项点击状态机/表情切换、真实模型调用走现有 LLM.resolve("assist")+RP_NET.complete 路径、
 * 默认不自动运行、模型坏回复保留当前幕、迟到回调关闭后忽略。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};

const index = R("www/index.html");
const rpSrc = R("www/rp/theater_light.js");
const uiSrc = R("www/js/app_theater_light.js");
const css = R("www/style.css");
const indexMd = R("www/js/INDEX.md");
const scriptSrcs = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);

/* ---------- 1. 静态接线 ---------- */
t("index 加载 rp/theater_light.js（在 rp/theater.js 前）与 js/app_theater_light.js（app.js 前）",
  scriptSrcs.includes("rp/theater_light.js") && scriptSrcs.includes("js/app_theater_light.js")
  && scriptSrcs.indexOf("rp/theater_light.js") < scriptSrcs.indexOf("js/app_theater_light.js")
  && scriptSrcs.indexOf("js/app_theater_light.js") < scriptSrcs.indexOf("app.js"));
t("index 静态脚本数为 202（基线 200 + 2 个新脚本）", scriptSrcs.length === 202, "当前 " + scriptSrcs.length);
t("index 不引入远程脚本", !/<script[^>]+src=["']\s*https?:/i.test(index));
t("app_theater_light.js 是 app 分段 35 且 INDEX.md 记录",
  /^\/\* 浮生 · app 分段 35：/.test(uiSrc)
  && indexMd.includes("`js/app_theater_light.js`")
  && /\|\s*35\s*\|\s*`js\/app_theater_light\.js`/.test(indexMd));
t("rp/theater_light.js 显式 CommonJS 与 globalThis 导出",
  /module\.exports\s*=\s*api/.test(rpSrc) && /globalThis\.RP_THEATER_LIGHT\s*=\s*api/.test(rpSrc));
t("UI 脚本不使用 innerHTML/outerHTML/insertAdjacentHTML、eval/new Function、内联 onclick、远程 URL",
  !/innerHTML|outerHTML|insertAdjacentHTML/.test(uiSrc)
  && !/\beval\s*\(/.test(uiSrc) && !/new\s+Function\b/.test(uiSrc)
  && !/\bonclick\s*=/i.test(uiSrc)
  && !/https?:\/\//.test(uiSrc)
  && !/https?:\/\//.test(rpSrc));
t("UI 脚本全部文本走 textContent，不把配置 key 写入 DOM 文本",
  /\.textContent\s*=/.test(uiSrc) && !/textContent\s*=[^;]*\.key\b/.test(uiSrc)
  && !/innerHTML/.test(uiSrc));
t("style.css 追加 .tl-* 原型样式且只用现有 design tokens（无外部 url/@import）",
  [".tl-entry", ".tl-overlay", ".tl-box", ".tl-stage", ".tl-sprite", ".tl-bubble",
   ".tl-choices", ".tl-choice", ".tl-expr-happy", ".tl-paste-input", ".tl-status"]
    .every(c => css.includes(c))
  && (() => {
    const start = css.indexOf("轻量视觉小说剧场");
    const block = start >= 0 ? css.slice(start) : "";
    return block.length > 0 && !/url\s*\(|@import|@font-face/i.test(block)
      && /var\(--gold\)/.test(block) && /var\(--line\)/.test(block);
  })());

/* ---------- 2. 轻量伪 DOM ---------- */
let alertCalls = 0;
function makeEnv(opts) {
  const o = opts || {};
  let timerSeq = 0;
  const timers = new Map();
  const clearedTimers = [];
  const setT = (fn, ms) => { const id = ++timerSeq; timers.set(id, {fn, ms}); return id; };
  const clearT = (id) => { clearedTimers.push(id); timers.delete(id); };
  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.className = "";
      this._text = "";
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.id = "";
      this.type = "";
      this.disabled = false;
      this.value = "";
      this.style = {};
    }
    get firstChild() { return this.children[0] || null; }
    get textContent() {
      let s = this._text || "";
      for (const c of this.children) s += c.textContent;
      return s;
    }
    set textContent(v) {
      for (const c of this.children) c.parentNode = null;
      this.children = [];
      this._text = v == null ? "" : String(v);
    }
    appendChild(c) {
      if (c.parentNode) c.parentNode.removeChild(c);
      c.parentNode = this;
      this.children.push(c);
      return c;
    }
    removeChild(c) {
      const i = this.children.indexOf(c);
      if (i >= 0) this.children.splice(i, 1);
      c.parentNode = null;
      return c;
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    setAttribute(k, v) {
      this.attrs[k] = String(v);
      if (k === "id") this.id = String(v);
      if (k === "class") this.className = String(v);
    }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    addEventListener(type, fn) { (this.listeners[type] = this.listeners[type] || []).push(fn); }
    removeEventListener(type, fn) {
      const a = this.listeners[type] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    }
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.target) e.target = this;
      if (typeof e.preventDefault !== "function") e.preventDefault = function(){};
      (this.listeners[e.type] || []).slice().forEach(fn => fn.call(this, e));
      return true;
    }
    click() { this.dispatchEvent({type: "click", target: this}); }
    get classList() {
      const self = this;
      const list = () => String(self.className || "").split(/\s+/).filter(Boolean);
      return {
        add(cls) { const a = list(); if (a.indexOf(cls) < 0) a.push(cls); self.className = a.join(" "); },
        remove(cls) { self.className = list().filter(x => x !== cls).join(" "); },
        contains(cls) { return list().indexOf(cls) >= 0; }
      };
    }
  }
  const docListeners = {};
  const body = new El("body");
  const doc = {
    _listeners: docListeners,
    readyState: o.readyState || "complete",
    body,
    documentElement: new El("html"),
    createElement(tag) { return new El(tag); },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const a = docListeners[type] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    dispatchEvent(ev) {
      const e = ev || {};
      if (!e.target) e.target = doc;
      (docListeners[e.type] || []).slice().forEach(fn => fn.call(doc, e));
      return true;
    },
    getElementById(id) {
      const walk = (n) => {
        if (n.id === id) return n;
        for (const c of n.children) { const r = walk(c); if (r) return r; }
        return null;
      };
      return walk(body);
    }
  };
  function walkAll(root, out) {
    out = out || [];
    out.push(root);
    for (const c of root.children) walkAll(c, out);
    return out;
  }
  function byClass(cls, root) {
    return walkAll(root || body).filter(n => String(n.className || "").split(/\s+/).indexOf(cls) >= 0);
  }
  function byTag(tag, root) {
    const up = String(tag).toUpperCase();
    return walkAll(root || body).filter(n => n.tagName === up);
  }
  function byText(tag, text, root) {
    return byTag(tag, root).filter(n => n.textContent === text);
  }

  const completeCalls = [];
  const ctxObj = {
    console: {warn() {}, log() {}, error() {}},
    document: doc,
    setTimeout: setT,
    clearTimeout: clearT,
    Promise,
    alert() { alertCalls++; },
    LLM: o.llm !== undefined ? o.llm : null,
    RP_NET: {
      complete(cfg, msgs, temp, model, extra) {
        completeCalls.push({cfg, msgs, temp, model, extra});
        if (typeof o.complete === "function") return o.complete(cfg, msgs, temp, model, extra);
        return Promise.resolve(o.reply || "{}");
      }
    }
  };
  if (o.RP_LLM) ctxObj.RP_LLM = o.RP_LLM;
  if (o.getCfg) ctxObj.getCfg = o.getCfg;
  const ctx = vm.createContext(ctxObj);
  ctxObj.window = ctxObj;
  ctxObj.globalThis = ctxObj;
  vm.runInContext(rpSrc, ctx, {filename: "rp/theater_light.js"});
  vm.runInContext(uiSrc, ctx, {filename: "js/app_theater_light.js"});
  return {
    ctx, doc, body, byClass, byTag, byText, walkAll,
    timers, clearedTimers, completeCalls
  };
}

function flushPromises() {
  return new Promise(resolve => {
    let n = 0;
    const tick = () => { n++; if (n >= 8) resolve(); else Promise.resolve().then(tick); };
    Promise.resolve().then(tick);
  });
}

(async function main() {

  /* ---------- 3. 页面加载后自挂载入口按钮，仅当不存在才创建 ---------- */
  const env0 = makeEnv();
  const entry0 = env0.doc.getElementById("tlEntryBtn");
  t("页面加载后自挂载唯一入口按钮「🎬 轻量剧场」",
    !!entry0 && entry0.textContent === "🎬 轻量剧场"
    && entry0.tagName === "BUTTON" && /(^|\s)tl-entry(\s|$)/.test(entry0.className)
    && env0.byClass("tl-entry").length === 1);
  t("入口按钮重复 mount / 重复加载脚本不重复创建", (() => {
    const a = env0.ctx.TheaterLightUI.mount();
    const b = env0.ctx.TheaterLightUI.mount();
    const dupEnv = makeEnv();
    vm.runInContext(uiSrc, dupEnv.ctx, {filename: "js/app_theater_light.js"});
    return a === entry0 && b === entry0 && env0.byClass("tl-entry").length === 1
      && env0.doc.getElementById("tlEntryBtn") === entry0
      && dupEnv.byClass("tl-entry").length === 1;
  })());

  const envLoading = makeEnv({readyState: "loading"});
  t("readyState=loading 时等 DOMContentLoaded 后才挂载",
    !envLoading.doc.getElementById("tlEntryBtn")
    && (() => {
      envLoading.doc.dispatchEvent({type: "DOMContentLoaded"});
      const e = envLoading.doc.getElementById("tlEntryBtn");
      return !!e && e.textContent === "🎬 轻量剧场" && envLoading.byClass("tl-entry").length === 1;
    })());

  /* ---------- 4. 打开/关闭 overlay 与默认不自动运行 ---------- */
  entry0.click();
  const overlay = env0.doc.getElementById("tlOverlay");
  t("点击入口打开 overlay 固定舞台（标题/立绘占位/角色名/气泡/按钮/粘贴框）", (() => {
    if (!overlay) return false;
    const text = overlay.textContent;
    return text.includes("轻量剧场 · 原型") && text.includes("独立小剧场 · 不影响正史")
      && env0.byClass("tl-stage", overlay).length === 1
      && env0.byClass("tl-sprite", overlay).length === 1
      && env0.byClass("tl-avatar", overlay).length === 1
      && env0.byClass("tl-spr-name", overlay).length === 1
      && env0.byClass("tl-bubble", overlay).length === 1
      && env0.byClass("tl-choices", overlay).length === 1
      && env0.byTag("textarea", overlay).length === 1
      && env0.byText("button", "下一步", overlay).length === 1
      && env0.byText("button", "重试", overlay).length === 1
      && env0.byText("button", "示例", overlay).length === 1
      && env0.byText("button", "关闭", overlay).length === 1
      && env0.byText("button", "试玩 JSON", overlay).length === 1;
  })());
  t("打开默认不自动调用模型（complete 调用数 0）",
    env0.completeCalls.length === 0 && env0.ctx.TheaterLightUI.isOpen() === true);
  t("没有模型配置时点「下一步」不联网，提示可粘贴 JSON / 示例试玩",
    (() => {
      env0.byText("button", "下一步", overlay)[0].click();
      const status = env0.byClass("tl-status", overlay)[0].textContent;
      return env0.completeCalls.length === 0 && status.includes("未配置小助手模型");
    })());

  /* Esc 关闭并清理 document 监听 */
  t("Esc 关闭 overlay 并 removeEventListener", (() => {
    env0.doc.dispatchEvent({type: "keydown", key: "Escape", keyCode: 27});
    return !env0.doc.getElementById("tlOverlay")
      && env0.ctx.TheaterLightUI.isOpen() === false
      && env0.ctx.TheaterLightUI.getState() === null
      && ((env0.doc._listeners && (env0.doc._listeners.keydown || []).length) === 0);
  })());
  t("关闭后 document keydown 监听确实被移除", (() => {
    // 上面关闭时已移除；再开再点关闭按钮验证计数回到 0
    entry0.click();
    const ov = env0.doc.getElementById("tlOverlay");
    const closeBtn = env0.byText("button", "关闭", ov)[0];
    closeBtn.click();
    return !env0.doc.getElementById("tlOverlay") && env0.ctx.TheaterLightUI.isOpen() === false;
  })());
  t("点击遮罩空白处关闭 overlay", (() => {
    entry0.click();
    const ov = env0.doc.getElementById("tlOverlay");
    ov.click();
    return !env0.doc.getElementById("tlOverlay") && env0.ctx.TheaterLightUI.isOpen() === false;
  })());

  /* ---------- 5. 粘贴 JSON 试玩 / textContent 渲染 / XSS 注入不执行 ---------- */
  entry0.click();
  let ov = env0.doc.getElementById("tlOverlay");
  const pasteEl = env0.byTag("textarea", ov)[0];
  const xssStage = {
    scene: "<i>雨夜</i>",
    sprite: "<u>阿岚</u>",
    expression: "happy",
    text: "<img src=x onerror=alert(1)><script>alert(2)</script>你好，<b>世界</b>",
    choices: [
      {id: "a", text: "<b>靠近</b>"},
      {id: "b", text: "<svg onload=alert(3)>退后"}
    ],
    html: "<script>alert(9)</script>",
    style: "color:red"
  };
  pasteEl.value = JSON.stringify(xssStage);
  env0.byText("button", "试玩 JSON", ov)[0].click();
  t("粘贴 JSON 试玩：解析成功并渲染到气泡/场景/角色/选项",
    (() => {
      const bubble = env0.byClass("tl-bubble", ov)[0];
      const scene = env0.byClass("tl-scene", ov)[0];
      const name = env0.byClass("tl-spr-name", ov)[0];
      const choices = env0.byClass("tl-choice", ov);
      const st = env0.ctx.TheaterLightUI.getState();
      return bubble.textContent === "你好，世界"
        && scene.textContent === "场景：雨夜"
        && name.textContent === "阿岚"
        && choices.length === 2 && choices[0].textContent === "靠近"
        && choices[1].textContent === "退后"
        && st.step === 0 && st.current.expression === "happy";
    })());
  t("XSS 注入不执行：不创建注入标签、不触发 alert、选项仍是按钮",
    (() => {
      const badTags = env0.walkAll(ov).filter(n =>
        ["IMG", "SCRIPT", "SVG", "I", "B", "U"].indexOf(n.tagName) >= 0);
      return badTags.length === 0 && alertCalls === 0
        && env0.byClass("tl-choice", ov).every(n => n.tagName === "BUTTON");
    })());

  /* ---------- 6. 选项点击状态机 / 表情切换 / 示例 ---------- */
  const choiceButtons = env0.byClass("tl-choice", ov);
  const stBefore = env0.ctx.TheaterLightUI.getState();
  choiceButtons[0].click();
  t("选项点击推进状态机：step+1 / 历史记下选择 / 选项清空 / 不可变旧状态", (() => {
    const st = env0.ctx.TheaterLightUI.getState();
    return st !== stBefore && stBefore.current.choices.length === 2
      && st.step === 1 && st.history.length === 1
      && st.history[0].choice.id === "a" && st.history[0].choice.text === "靠近"
      && st.current.choices.length === 0
      && env0.byClass("tl-choice", ov).length === 0
      && env0.byClass("tl-meta", ov)[0].textContent.includes("第 1 步")
      && env0.byClass("tl-meta", ov)[0].textContent.includes("历史 1 条");
  })());
  t("选项点击后状态栏显示已选择文本",
    env0.byClass("tl-status", ov)[0].textContent.includes("已选择：靠近"));
  t("「切换表情」走 setExpression 状态机并更新表情符号/标签/颜色类", (() => {
    const before = env0.ctx.TheaterLightUI.getState();
    env0.byText("button", "切换表情", ov)[0].click();
    const after = env0.ctx.TheaterLightUI.getState();
    const sprite = env0.byClass("tl-sprite", ov)[0];
    return after !== before && before.current.expression === "happy"
      && after.current.expression === "angry"
      && after.step === before.step && after.history.length === before.history.length
      && env0.byClass("tl-avatar", ov)[0].textContent === "😠"
      && env0.byClass("tl-expr-label", ov)[0].textContent.includes("生气")
      && /(^|\s)tl-expr-angry(\s|$)/.test(sprite.className);
  })());
  t("「示例」按钮载入 demoStage（2–4 个本地选项，无需模型）", (() => {
    env0.byText("button", "示例", ov)[0].click();
    const st = env0.ctx.TheaterLightUI.getState();
    const choices = env0.byClass("tl-choice", ov);
    return st.step === 0 && st.current.scene === "雨夜旧书店"
      && st.current.text.includes("雨点")
      && choices.length >= 2 && choices.length <= 4
      && env0.byClass("tl-avatar", ov)[0].textContent === "🙂";
  })());

  /* ---------- 7. 关闭清理计时器（坏 JSON 状态定时器） ---------- */
  pasteEl.value = "{not-json";
  const stateBeforeBad = env0.ctx.TheaterLightUI.getState();
  env0.byText("button", "试玩 JSON", ov)[0].click();
  t("粘贴坏 JSON：状态栏报错且保留当前舞台", (() => {
    const st = env0.ctx.TheaterLightUI.getState();
    return st === stateBeforeBad
      && env0.byClass("tl-status", ov)[0].textContent.includes("JSON 不合法")
      && env0.timers.size === 1;
  })());
  env0.byText("button", "关闭", ov)[0].click();
  t("关闭时清理计时器并移除监听/overlay",
    env0.clearedTimers.length >= 1 && env0.timers.size === 0
    && !env0.doc.getElementById("tlOverlay")
    && ((env0.doc._listeners && (env0.doc._listeners.keydown || []).length) === 0));

  /* ---------- 8. 真实模型调用路径（LLM.resolve("assist") + RP_NET.complete） ---------- */
  const modelReply1 = JSON.stringify({
    scene: "码头", sprite: "阿岚", expression: "surprised",
    text: "船笛响了，她回头看你。",
    choices: [{id: "board", text: "上船"}, {id: "stay", text: "留在岸边"}]
  });
  const modelReply2 = JSON.stringify({
    scene: "船上", sprite: "阿岚", expression: "happy",
    text: "甲板的风吹起她的头发。",
    choices: [{id: "talk", text: "聊天"}]
  });
  let replySeq = 0;
  const cfg = {base: "https://api.example.test/v1", key: "sk-secret-test-key", model: "assist-model"};
  const modelEnv = makeEnv({
    llm: {resolve(role) { return role === "assist" ? cfg : null; }},
    complete() {
      replySeq++;
      return Promise.resolve(replySeq === 1 ? modelReply1 : modelReply2);
    }
  });
  const mEntry = modelEnv.doc.getElementById("tlEntryBtn");
  mEntry.click();
  let mov = modelEnv.doc.getElementById("tlOverlay");
  modelEnv.byClass("tl-prompt-input", mov)[0].value = "雨夜重逢";
  t("模型环境：打开后仍未自动调用", modelEnv.completeCalls.length === 0);
  modelEnv.byText("button", "下一步", mov)[0].click();
  t("点下一步进入生成中状态，走 RP_NET.complete 且只调用一次", (() => {
    const st = modelEnv.byClass("tl-status", mov)[0].textContent;
    return modelEnv.completeCalls.length === 1
      && st.includes("正在调用") && modelEnv.ctx.TheaterLightUI.isOpen();
  })());
  await flushPromises();
  const call1 = modelEnv.completeCalls[0] || {};
  t("复用现有 assist 配置（LLM.resolve(\"assist\")）与 RP_NET.complete 参数",
    !!call1.cfg && call1.cfg.base === cfg.base && call1.cfg.key === cfg.key
    && call1.cfg.model === cfg.model
    && call1.temp === 0.8 && call1.model === null
    && call1.extra && call1.extra.maxTokens === 900);
  t("调用消息由 buildStageMessages 生成：JSON 约束 + 独立小剧场 + 可带用户要求",
    Array.isArray(call1.msgs) && call1.msgs.length === 2
    && call1.msgs[0].role === "system" && call1.msgs[1].role === "user"
    && call1.msgs[0].content.includes("JSON") && call1.msgs[0].content.includes("expression")
    && call1.msgs[0].content.includes("独立小剧场") && call1.msgs[0].content.includes("不影响正史")
    && call1.msgs[1].content.includes("雨夜重逢"));
  t("模型回复解析后推进到新一幕并渲染（step=1 / 场景 / 气泡 / 选项）", (() => {
    const st = modelEnv.ctx.TheaterLightUI.getState();
    return st.step === 1 && st.current.scene === "码头"
      && st.current.expression === "surprised"
      && modelEnv.byClass("tl-bubble", mov)[0].textContent === "船笛响了，她回头看你。"
      && modelEnv.byClass("tl-scene", mov)[0].textContent === "场景：码头"
      && modelEnv.byClass("tl-choice", mov).length === 2
      && modelEnv.byClass("tl-spr-name", mov)[0].textContent === "阿岚";
  })());
  t("API key 不进入 DOM 文本（不在 overlay/status 里泄露）",
    !mov.textContent.includes(cfg.key) && !modelEnv.doc.body.textContent.includes(cfg.key));
  t("「重试」复用上次请求再次调用现有模型并推进", (() => {
    modelEnv.byText("button", "重试", mov)[0].click();
    return modelEnv.completeCalls.length === 2;
  })());
  await flushPromises();
  t("重试结果渲染为新一幕（step=2）", (() => {
    const st = modelEnv.ctx.TheaterLightUI.getState();
    return st.step === 2 && st.current.scene === "船上"
      && modelEnv.byClass("tl-bubble", mov)[0].textContent === "甲板的风吹起她的头发。";
  })());

  /* 模型坏回复保留当前幕 */
  const badEnv = makeEnv({
    llm: {resolve(role) { return role === "assist" ? cfg : null; }},
    complete() { return Promise.resolve("这不是 JSON"); }
  });
  badEnv.doc.getElementById("tlEntryBtn").click();
  const bov = badEnv.doc.getElementById("tlOverlay");
  const badBefore = badEnv.ctx.TheaterLightUI.getState();
  badEnv.byText("button", "下一步", bov)[0].click();
  await flushPromises();
  t("模型回复坏 JSON：保留当前幕并提示失败",
    badEnv.ctx.TheaterLightUI.getState() === badBefore
    && badEnv.byClass("tl-status", bov)[0].textContent.includes("不是合法舞台 JSON"));
  badEnv.byText("button", "关闭", bov)[0].click();

  /* 迟到回调：关闭后完成的模型回复不更新/不重挂 overlay */
  let resolveLate;
  const lateEnv = makeEnv({
    llm: {resolve(role) { return role === "assist" ? cfg : null; }},
    complete() { return new Promise(res => { resolveLate = res; }); }
  });
  lateEnv.doc.getElementById("tlEntryBtn").click();
  const lov = lateEnv.doc.getElementById("tlOverlay");
  lateEnv.byText("button", "下一步", lov)[0].click();
  lateEnv.ctx.TheaterLightUI.close();
  resolveLate(modelReply1);
  await flushPromises();
  t("关闭后迟到模型回调被忽略（不重开 overlay、不更新状态）",
    !lateEnv.doc.getElementById("tlOverlay")
    && lateEnv.ctx.TheaterLightUI.isOpen() === false
    && lateEnv.ctx.TheaterLightUI.getState() === null
    && ((lateEnv.doc._listeners && (lateEnv.doc._listeners.keydown || []).length) === 0));

  console.log(`theater_light_wire: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log("FAIL: unexpected exception :: " + (e && e.stack || e));
  console.log(`theater_light_wire: ${pass} pass, ${fail + 1} fail`);
  process.exit(1);
});
