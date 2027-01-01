/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_PCOMMENTS 接线回归：index/顺序/214 门禁（含 +rp/points.js / +rp/theater_light.js / +rp/worldtick.js）、prompt 注入与关闭零变化、chat 四路径静态与 helper VM、
 * app_prefs 渲染挂载、app_pcomments DOM/面板/XSS/主题、app_character 面板、XSS 基线不增长。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const cp = require("child_process");

const ROOT = path.join(__dirname, "..");
const WWW = path.join(ROOT, "www");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const indexPath = path.join(WWW, "index.html");
const indexSrc = read("www/index.html");
const pcommentsSrc = read("www/rp/pcomments.js");
const appPcSrc = read("www/js/app_pcomments.js");
const promptSrc = read("www/rp/prompt.js");
const chatSrc = read("www/rp/chat.js");
const prefsSrc = read("www/js/app_prefs.js");
const charSrc = read("www/js/app_character.js");

let pass = 0, fail = 0;
function t(name, fn){
  try{ fn(); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, "-", (e && e.message) || e); }
}
function mkLS(){
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    _m: m
  };
}
function extractBetween(src, startNeedle, endNeedle){
  const a = src.indexOf(startNeedle);
  assert.ok(a >= 0, "找不到 " + startNeedle);
  const b = src.indexOf(endNeedle, a + startNeedle.length);
  assert.ok(b > a, "找不到 " + endNeedle);
  return src.slice(a, b);
}

/* ================= 1. index 与分段 ================= */
const scriptSrcs = [...indexSrc.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);
t("index 静态脚本数为 236 且全部本地（无远程 script；+rp/points.js / +rp/theater_light.js / +rp/worldtick.js）", () => {
  assert.strictEqual(scriptSrcs.length, 236);
  assert.ok(scriptSrcs.every(s => !/^(?:https?:)?\/\//i.test(s)));
});
t("rp/pcomments.js 位于 rp/bgm_auto.js 之后、rp/fileio.js 之前", () => {
  const i = scriptSrcs.indexOf("rp/pcomments.js");
  assert.ok(i >= 0);
  assert.strictEqual(i, scriptSrcs.indexOf("rp/bgm_auto.js") + 1);
  assert.strictEqual(scriptSrcs.indexOf("rp/fileio.js"), i + 1);
});
t("js/app_pcomments.js 为分段 34 且紧接 app_theater_face / 后接 app_theater_light、app_smallphone 与 app.js", () => {
  const i = scriptSrcs.indexOf("js/app_pcomments.js");
  assert.strictEqual(i, scriptSrcs.indexOf("js/app_theater_face.js") + 1);
  assert.strictEqual(scriptSrcs.indexOf("js/app_theater_light.js"), i + 1);
  assert.strictEqual(scriptSrcs.indexOf("js/app_smallphone.js"), i + 2);
  assert.strictEqual(scriptSrcs.indexOf("app.js"), i + 3);
  /* P1-14/P1-16/P2: js/app_storymap.js、js/app_storypanels.js 与 js/app_plotending.js 随 startup 打包，不计入 app.js 前的 36 个 app 分段。 */
  const allApp = scriptSrcs.filter(s => /^js\/app_[a-z_]+\.js$/.test(s)
    && s !== "js/app_storymap.js" && s !== "js/app_storypanels.js" && s !== "js/app_plotending.js");
  assert.strictEqual(allApp.length, 36);
  assert.strictEqual(allApp[allApp.length - 1], "js/app_smallphone.js");
});
t("app_pcomments.js 文件头注明 app 分段 34，INDEX.md 有分段表条目", () => {
  assert.ok(appPcSrc.startsWith("/* 浮生 · app 分段 34："));
  const idxMd = read("www/js/INDEX.md");
  assert.ok(idxMd.includes("js/app_pcomments.js"));
  assert.ok(/\|\s*34\s*\|\s*`js\/app_pcomments\.js`/.test(idxMd));
});
t("index 注释/门禁说明包含 RP_PCOMMENTS（+rp/pcomments.js +js/app_pcomments.js）", () => {
  assert.ok(indexSrc.includes("RP_PCOMMENTS"));
  const p1 = read("tests/test_p1_media.js");
  const pf6 = read("tests/test_pf6_lazy_groups.js");
  assert.ok(p1.includes("<= 236") && p1.includes("+rp/pcomments.js") && p1.includes("+js/app_pcomments.js"));
  assert.ok(pf6.includes("<= 236") && pf6.includes("+rp/pcomments.js") && pf6.includes("+js/app_pcomments.js"));
});

/* ================= 2. prompt VM：开启注入 / 关闭逐字不变 ================= */
function mkPromptCtx(withPc){
  const ls = mkLS();
  const ctx = {console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, setTimeout, clearTimeout, localStorage: ls};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  if(withPc) vm.runInContext(pcommentsSrc, ctx, {filename: "rp/pcomments.js"});
  ["rp/lorebook.js", "rp/prompt.js", "rp/preset.js"].forEach(f =>
    vm.runInContext(read("www/" + f), ctx, {filename: f}));
  return ctx;
}
function mkPromptCtxWithPcAndCfg(enabled, extra){
  const ctx = mkPromptCtx(true);
  if(enabled) vm.runInContext('RP_PCOMMENTS.saveCfg({enabled:true,density:"normal",theme:"jj",markSize:"md"})', ctx);
  if(extra) vm.runInContext(extra, ctx);
  return ctx;
}
const CARD = {name: "林远", fields: {core_identity: "旧梦村的年轻货郎", core_traits: "冷静寡言", speech_style: "说话简短", background: "自幼在旧梦村长大。"}};
const P_CTX = {
  novel: "旧梦", personaName: "阿哲", memory: "玩家曾在祠堂里见过林远的父亲。",
  worldbook: [{title: "旧铁戒指", trigger_keywords: ["戒指"], content: "林家有一枚传了三代的旧铁戒指。"}],
  history: [{role: "user", content: "这枚戒指有什么来历？"}],
  relations: [{source_character: "林远", target_character: "林父", relationship_summary: "父子"}]
};
function buildPrompt(ctx, ctxObj, budget){
  ctx.__card = CARD; ctx.__ctx = ctxObj; ctx.__budget = budget || {maxContext: 32768};
  return vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, __budget)", ctx);
}
const cloneCtx = o => JSON.parse(JSON.stringify(o));

t("prompt 无 RP_PCOMMENTS 模块（基线）不注入段评", () => {
  const b = buildPrompt(mkPromptCtx(false), cloneCtx(P_CTX));
  assert.ok(!b.messages.some(m => String(m.content || "").includes("rppc-data")));
  assert.ok(!b.preview.includes("rppc-data"));
});
t("prompt 模块存在但默认关闭：messages/preview 与基线逐字一致", () => {
  const base = buildPrompt(mkPromptCtx(false), cloneCtx(P_CTX));
  const off = buildPrompt(mkPromptCtx(true), cloneCtx(P_CTX));
  assert.strictEqual(JSON.stringify(off.messages), JSON.stringify(base.messages));
  assert.strictEqual(off.preview, base.preview);
  assert.strictEqual(off.stats.segTokens.pcomments, undefined);
});
t("prompt 开启后追加独立 system 段、压尾、含 buildPrompt、记 segTokens", () => {
  const ctx = mkPromptCtxWithPcAndCfg(true);
  const b = buildPrompt(ctx, cloneCtx(P_CTX));
  const last = b.messages[b.messages.length - 1];
  assert.strictEqual(last.role, "system");
  assert.ok(last.content.includes("【段评附加（仅本轮，必须执行）】"));
  assert.ok(last.content.includes("<!-- <rppc-data>"));
  assert.ok(last.content.includes("【强制】"));
  assert.ok(last.content.length <= 900);
  assert.ok(last.content.includes(ctx.RP_PCOMMENTS.buildPrompt()));
  assert.ok(b.preview.endsWith("\n\n" + last.content));
  assert.ok(b.stats.segTokens.pcomments > 0);
});
t("prompt 开启时 ST 路径同样压尾注入段评", () => {
  const ctx = mkPromptCtxWithPcAndCfg(true);
  const stPreset = {name: "测试ST", prompts: [
    {name: "总则", role: "system", content: "保持角色。", marker: false, identifier: "", enabled: true, group: "g", injection_position: "", injection_depth: null},
    {name: "角色", role: "system", content: "", marker: true, identifier: "charDescription", enabled: true, group: "g", injection_position: "", injection_depth: null},
    {name: "历史", role: "system", content: "", marker: true, identifier: "chatHistory", enabled: true, group: "g", injection_position: "", injection_depth: null}
  ]};
  const b = buildPrompt(ctx, Object.assign(cloneCtx(P_CTX), {stPreset}), {maxContext: 32768, stPreset});
  const last = b.messages[b.messages.length - 1];
  assert.ok(String(last.content).includes("rppc-data"));
  assert.ok(b.preview.includes("rppc-data"));
});
t("prompt 读配置抛异常/返回空白时按关闭处理、零注入不抛", () => {
  const base = buildPrompt(mkPromptCtx(false), cloneCtx(P_CTX));
  const c1 = mkPromptCtx(true);
  c1.RP_PCOMMENTS = {loadCfg(){ throw new Error("boom"); }, buildPrompt(){ return "X"; }};
  const b1 = buildPrompt(c1, cloneCtx(P_CTX));
  assert.strictEqual(JSON.stringify(b1.messages), JSON.stringify(base.messages));
  const c2 = mkPromptCtx(true);
  c2.RP_PCOMMENTS = {loadCfg(){ return {enabled: true}; }, buildPrompt(){ return "   "; }};
  const b2 = buildPrompt(c2, cloneCtx(P_CTX));
  assert.strictEqual(JSON.stringify(b2.messages), JSON.stringify(base.messages));
});

/* ================= 3. chat.js 四路径 + helper VM ================= */
t("chat.js 定义 pcommentsExtract 且四路径都有 typeof 守卫与内联兜底", () => {
  assert.ok(chatSrc.includes("function pcommentsExtract(raw)"));
  assert.strictEqual((chatSrc.match(/typeof pcommentsExtract === "function"/g) || []).length, 4);
  assert.strictEqual((chatSrc.match(/__PCP\.parse\(reply\)/g) || []).length, 4);
  assert.strictEqual((chatSrc.match(/__PCP\.strip\(reply\)/g) || []).length, 4);
});
t("chat.js 四路径都写消息 pcomments 且重生无评论时删除旧字段", () => {
  assert.ok((chatSrc.match(/\.pcomments = __pcRes\.data/g) || []).length >= 5);
  assert.ok((chatSrc.match(/delete (?:last|regenLast)\.pcomments/g) || []).length >= 3);
  assert.ok(chatSrc.includes("am.pcomments = __pcRes.data"));
  assert.ok(chatSrc.includes("msg.pcomments = __pcRes.data"));
  assert.ok(chatSrc.includes("amT.pcomments = __pcRes.data"));
});
t("chat.js 落盘前先剥离：helper 调用位于 newMsg/赋值之前", () => {
  const sendIdx = chatSrc.indexOf('var am = newMsg("assistant", reply);');
  const extractIdx = chatSrc.indexOf("__pcRes = pcommentsExtract(reply);");
  assert.ok(extractIdx >= 0 && extractIdx < sendIdx);
  const travExtract = chatSrc.lastIndexOf("__pcRes = pcommentsExtract(reply);");
  const travNew = chatSrc.indexOf('var amT = newMsg("assistant", reply);');
  assert.ok(travExtract < travNew && travNew > 0);
});
const chatHelperSrc = extractBetween(chatSrc, "function pcommentsExtract(raw){", "function dispatchBgmChoice(");
function mkChatCtx(){
  const ls = mkLS();
  const ctx = {console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, localStorage: ls};
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(pcommentsSrc, ctx, {filename: "rp/pcomments.js"});
  vm.runInContext(chatHelperSrc + "\nglobalThis.__extract = pcommentsExtract;", ctx, {filename: "chat-helper.js"});
  return ctx;
}
const PC_ITEM = {
  quote: "第二段有可评论的句子", occurrence: 1, heat: 66,
  comments: [{name: "读者甲", text: "这里写得真好", likes: 4, downvotes: 1,
    replies: [{name: "读者乙", text: "同感！", likes: 1}]}]
};
const PC_BLOCK = "\n\n<!-- <rppc-data>" + JSON.stringify({items: [PC_ITEM]}) + "</rppc-data> -->";
const NORMAL_REPLY = "第一段正文。\n第二段有可评论的句子，写得不错。";

t("chat helper 关闭时零变化（text 原样、data null、enabled false）", () => {
  const ctx = mkChatCtx();
  const raw = NORMAL_REPLY + PC_BLOCK;
  const r = ctx.__extract(raw);
  assert.strictEqual(r.text, raw);
  assert.strictEqual(r.data, null);
  assert.strictEqual(r.enabled, false);
});
t("chat helper 开启时剥离隐藏块并返回 data", () => {
  const ctx = mkChatCtx();
  ctx.RP_PCOMMENTS.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const r = ctx.__extract(NORMAL_REPLY + PC_BLOCK + "\n");
  assert.strictEqual(r.enabled, true);
  assert.strictEqual(r.text, NORMAL_REPLY);
  assert.ok(r.data && r.data.items.length === 1);
  assert.strictEqual(r.data.items[0].quote, PC_ITEM.quote);
});
t("chat helper 开启但坏 JSON/未闭合/无块：正文不改、不写评论", () => {
  const ctx = mkChatCtx();
  ctx.RP_PCOMMENTS.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  ["正文\n\n<!-- <rppc-data>{bad</rppc-data> -->", "正文\n<!-- <rppc-data>{\"items\":[]}", "纯正文。"].forEach(raw => {
    const r = ctx.__extract(raw);
    assert.strictEqual(r.enabled, true);
    assert.strictEqual(r.text, raw);
    assert.strictEqual(r.data, null);
  });
});
t("chat helper 开启但空 items：只剥离块、不写 pcomments", () => {
  const ctx = mkChatCtx();
  ctx.RP_PCOMMENTS.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const raw = "正文。" + "\n\n<!-- <rppc-data>{\"items\":[]}</rppc-data> -->";
  const r = ctx.__extract(raw);
  assert.strictEqual(r.enabled, true);
  assert.strictEqual(r.text, "正文。");
  assert.strictEqual(r.data, null);
});
t("chat helper 模块缺失/抛异常时不阻断、原样返回", () => {
  const ctx = mkChatCtx();
  delete ctx.RP_PCOMMENTS;
  const raw = NORMAL_REPLY + PC_BLOCK;
  assert.strictEqual(ctx.__extract(raw).text, raw);
  const ctx2 = mkChatCtx();
  ctx2.RP_PCOMMENTS = {loadCfg(){ throw new Error("cfg boom"); }};
  const r2 = ctx2.__extract(raw);
  assert.strictEqual(r2.text, raw);
  assert.strictEqual(r2.enabled, false);
});

/* ================= 4. app_pcomments 静态 + 行为 VM ================= */
t("app_pcomments 仅 createElement/textContent/className，无 HTML 注入/无内联事件属性", () => {
  assert.ok(appPcSrc.includes("createElement"));
  assert.ok(appPcSrc.includes("textContent"));
  assert.ok(!appPcSrc.includes("innerHTML"));
  assert.ok(!/onclick\s*=/.test(appPcSrc));
  assert.ok(!/\bfetch\s*\(|XMLHttpRequest|localStorage\.setItem/.test(appPcSrc));
  assert.ok(appPcSrc.includes("addEventListener"));
  assert.ok(appPcSrc.includes("globalThis.RP_PCOMMENTS_UI") || appPcSrc.includes("root.RP_PCOMMENTS_UI"));
});
t("app_pcomments 静态含 marker 清理、anchor 调用、Esc、面板类与导出", () => {
  ["pc-mark", "pc-panel", "pc-scrim", "pc-sheet", "pc-close", "pc-quote", "pc-heat", "pc-reply-fold"].forEach(c => {
    assert.ok(appPcSrc.includes(c), "缺 " + c);
  });
  assert.ok(appPcSrc.includes("PC.anchor(") || appPcSrc.includes("anchor(items, m.content)"));
  assert.ok(appPcSrc.includes('ev.key === "Escape"'));
  assert.ok(appPcSrc.includes("data-pci"));
  assert.ok(appPcSrc.includes("aria-label"));
  assert.ok(appPcSrc.includes("refreshAll"));
  assert.ok(appPcSrc.includes("decorate"));
  assert.ok(appPcSrc.includes("openPanel"));
});

/* ---- 极简假 DOM（支持 childNodes/class/attr/querySelectorAll/事件冒泡） ---- */
function mkDoc(){
  function ClassList(el){ this.el = el; }
  ClassList.prototype._arr = function(){ return String(this.el._class || "").split(/\s+/).filter(Boolean); };
  ClassList.prototype._set = function(a){ this.el._class = a.join(" "); this.el.attrs["class"] = this.el._class; };
  ClassList.prototype.add = function(c){ const a = this._arr(); if(a.indexOf(c) < 0){ a.push(c); this._set(a); } };
  ClassList.prototype.remove = function(c){ this._set(this._arr().filter(x => x !== c)); };
  ClassList.prototype.contains = function(c){ return this._arr().indexOf(c) >= 0; };
  function match(el, sel){
    sel = sel.trim();
    if(!sel) return false;
    if(sel[0] === ".") return el.classList.contains(sel.slice(1));
    if(sel[0] === "#") return el.id === sel.slice(1);
    if(sel[0] === "["){
      const m = sel.match(/^\[([\w-]+)(?:="([^"]*)")?\]$/);
      if(!m) return false;
      const v = el.getAttribute(m[1]);
      return v !== null && (m[2] === undefined || v === m[2]);
    }
    return String(el.tagName).toUpperCase() === sel.toUpperCase();
  }
  function allEls(node, out){
    const kids = node.childNodes || [];
    for(let i = 0; i < kids.length; i++){
      const c = kids[i];
      if(c.nodeType === 1){ out.push(c); allEls(c, out); }
    }
    return out;
  }
  function qsa(root, sel){
    const parts = sel.split(",").map(s => s.trim()).filter(Boolean);
    const els = allEls(root, []);
    return els.filter(el => parts.some(p => match(el, p)));
  }
  function Base(){ this.listeners = {}; this.childNodes = []; this.parentNode = null; }
  Base.prototype.appendChild = function(c){
    if(c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this; this.childNodes.push(c); return c;
  };
  Base.prototype.removeChild = function(c){
    const i = this.childNodes.indexOf(c);
    if(i >= 0){ this.childNodes.splice(i, 1); c.parentNode = null; }
    return c;
  };
  Base.prototype.insertBefore = function(c, ref){
    if(c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this;
    if(ref == null){ this.childNodes.push(c); return c; }
    const i = this.childNodes.indexOf(ref);
    if(i < 0) this.childNodes.push(c); else this.childNodes.splice(i, 0, c);
    return c;
  };
  Base.prototype.addEventListener = function(type, fn){
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  };
  Base.prototype.dispatchEvent = function(ev){
    ev = ev || {}; ev.type = ev.type || "click";
    if(!ev.target) ev.target = this;
    if(typeof ev.preventDefault !== "function") ev.preventDefault = function(){ ev.defaultPrevented = true; };
    if(typeof ev.stopPropagation !== "function") ev.stopPropagation = function(){ ev._stopped = true; };
    let cur = this;
    while(cur){
      const list = (cur.listeners[ev.type] || []).slice();
      for(let i = 0; i < list.length; i++) list[i].call(cur, ev);
      if(ev._stopped) break;
      cur = cur.parentNode || null;
    }
  };
  Object.defineProperty(Base.prototype, "nextSibling", {
    get(){
      if(!this.parentNode) return null;
      const a = this.parentNode.childNodes;
      const i = a.indexOf(this);
      return i >= 0 ? (a[i + 1] || null) : null;
    }
  });
  function Text(t){
    this.nodeType = 3; this.nodeValue = String(t); this.parentNode = null;
  }
  Object.defineProperty(Text.prototype, "textContent", {
    get(){ return this.nodeValue; },
    set(v){ this.nodeValue = String(v); }
  });
  function El(tag){
    Base.call(this);
    this.nodeType = 1; this.tagName = String(tag).toUpperCase();
    this._class = ""; this.attrs = {}; this.id = "";
    this.classList = new ClassList(this);
  }
  El.prototype = Object.create(Base.prototype);
  El.prototype.constructor = El;
  Object.defineProperty(El.prototype, "className", {
    get(){ return this._class; },
    set(v){ this._class = String(v == null ? "" : v); this.attrs["class"] = this._class; }
  });
  Object.defineProperty(El.prototype, "textContent", {
    get(){
      let s = "";
      for(let i = 0; i < this.childNodes.length; i++) s += this.childNodes[i].textContent || "";
      return s;
    },
    set(v){
      for(let i = 0; i < this.childNodes.length; i++) this.childNodes[i].parentNode = null;
      this.childNodes = [];
      if(v != null && String(v).length !== 0){
        const tn = new Text(String(v)); tn.parentNode = this; this.childNodes.push(tn);
      }
    }
  });
  El.prototype.setAttribute = function(k, v){
    this.attrs[k] = String(v);
    if(k === "class") this._class = String(v);
    if(k === "id") this.id = String(v);
  };
  El.prototype.getAttribute = function(k){
    if(k === "class") return this._class || null;
    if(k === "id") return this.id || null;
    return (k in this.attrs) ? this.attrs[k] : null;
  };
  El.prototype.remove = function(){ if(this.parentNode) this.parentNode.removeChild(this); };
  El.prototype.querySelectorAll = function(sel){ return qsa(this, sel); };
  El.prototype.querySelector = function(sel){ return qsa(this, sel)[0] || null; };
  El.prototype.closest = function(sel){
    const parts = sel.split(",").map(s => s.trim());
    let cur = this;
    while(cur && cur.nodeType === 1){
      if(parts.some(p => match(cur, p))) return cur;
      cur = cur.parentNode;
    }
    return null;
  };
  function Doc(){
    Base.call(this);
    this.nodeType = 9; this.tagName = "#DOCUMENT";
    this.documentElement = new El("html");
    this.body = new El("body");
    this.documentElement.appendChild(this.body);
    this.appendChild(this.documentElement);
  }
  Doc.prototype = Object.create(Base.prototype);
  Doc.prototype.constructor = Doc;
  Doc.prototype.createElement = function(tag){ return new El(tag); };
  Doc.prototype.createTextNode = function(t){ return new Text(t); };
  Doc.prototype.getElementById = function(id){
    const els = allEls(this, []);
    for(let i = 0; i < els.length; i++){
      if(els[i].id === id || els[i].getAttribute("id") === id) return els[i];
    }
    return null;
  };
  Doc.prototype.querySelectorAll = function(sel){ return qsa(this, sel); };
  Doc.prototype.querySelector = function(sel){ return qsa(this, sel)[0] || null; };
  return new Doc();
}

function mkPcEnv(){
  const ls = mkLS();
  const doc = mkDoc();
  const ctx = {console, JSON, Math, Date, Object, Array, String, Number, RegExp, parseInt, parseFloat, localStorage: ls, document: doc};
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(pcommentsSrc, ctx, {filename: "rp/pcomments.js"});
  vm.runInContext(appPcSrc, ctx, {filename: "js/app_pcomments.js"});
  return {ctx, doc, ls, ui: ctx.RP_PCOMMENTS_UI, pc: ctx.RP_PCOMMENTS};
}
function mkEl(doc, tag, cls, text){
  const el = doc.createElement(tag);
  if(cls) el.className = cls;
  if(text != null) el.textContent = text;
  return el;
}
function mkMsg(doc, content){
  const msg = mkEl(doc, "div", "msg");
  msg.setAttribute("data-pc-idx", "0");
  const bubble = mkEl(doc, "div", "bubble");
  const p = mkEl(doc, "p", "", content);
  bubble.appendChild(p);
  msg.appendChild(bubble);
  return {msg, bubble, p};
}
function mkData(pc, over){
  return pc.normalizeData({items: [Object.assign({}, PC_ITEM, over || {})]});
}

t("app_pcomments decorate 按原文锚点插入 marker、数量为 主评+楼中楼", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const content = "第一段正文。\n第二段有可评论的句子，写得不错。";
  const dom = mkMsg(env.doc, content);
  env.doc.body.appendChild(dom.msg);
  const data = mkData(env.pc);
  const n = env.ui.decorate(dom.msg, {content: content, pcomments: data});
  assert.strictEqual(n, 1);
  const marks = dom.msg.querySelectorAll(".pc-mark");
  assert.strictEqual(marks.length, 1);
  const mk = marks[0];
  assert.strictEqual(mk.tagName, "BUTTON");
  assert.strictEqual(mk.getAttribute("type"), "button");
  assert.strictEqual(mk.getAttribute("data-pci"), "0");
  assert.strictEqual(mk.getAttribute("aria-label"), "查看段评");
  assert.strictEqual(mk.textContent, "💬2");
  assert.strictEqual(dom.p.childNodes[0].nodeValue, content);
  assert.strictEqual(dom.p.parentNode, dom.bubble);
});
t("app_pcomments decorate 重复调用先清旧 marker，不叠加", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const content = "第一段正文。\n第二段有可评论的句子，写得不错。";
  const dom = mkMsg(env.doc, content);
  const data = mkData(env.pc);
  env.ui.decorate(dom.msg, {content: content, pcomments: data});
  env.ui.decorate(dom.msg, {content: content, pcomments: data});
  assert.strictEqual(dom.msg.querySelectorAll(".pc-mark").length, 1);
});
t("app_pcomments decorate 锚点不存在/无 pcomments/关闭时零变化", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const content = "第一段正文。\n第二段有可评论的句子，写得不错。";
  const dom = mkMsg(env.doc, content);
  const miss = env.pc.normalizeData({items: [Object.assign({}, PC_ITEM, {quote: "完全不存在的锚点句子"})]});
  assert.strictEqual(env.ui.decorate(dom.msg, {content: content, pcomments: miss}), 0);
  assert.strictEqual(dom.msg.querySelectorAll(".pc-mark").length, 0);
  assert.strictEqual(env.ui.decorate(dom.msg, {content: content}), 0);
  env.pc.saveCfg({enabled: false, density: "normal", theme: "jj", markSize: "md"});
  assert.strictEqual(env.ui.decorate(dom.msg, {content: content, pcomments: mkData(env.pc)}), 0);
  assert.strictEqual(dom.msg.querySelectorAll(".pc-mark").length, 0);
});
t("app_pcomments marker 点击（事件委托）打开面板，内容用 textContent 安全渲染", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "night", markSize: "lg"});
  const content = "第一段正文。\n第二段有可评论的句子，写得不错。";
  const dom = mkMsg(env.doc, content);
  env.doc.body.appendChild(dom.msg);
  const data = mkData(env.pc, {
    heat: 77,
    comments: [{
      name: "<b>读者甲</b>", text: "<img src=x onerror=alert(1)>", likes: 3, downvotes: 1,
      replies: [{name: "读者乙", text: "同感！", likes: 2}]
    }]
  });
  env.ui.decorate(dom.msg, {content: content, pcomments: data});
  const mk = dom.msg.querySelector(".pc-mark");
  mk.dispatchEvent({type: "click", target: mk});
  const panel = env.doc.querySelector(".pc-panel");
  assert.ok(panel, "面板未打开");
  assert.ok(panel.classList.contains("pc-panel"));
  assert.ok(panel.classList.contains("pc-theme-night"));
  assert.strictEqual(env.doc.querySelector(".pc-quote").textContent, PC_ITEM.quote);
  assert.strictEqual(env.doc.querySelector(".pc-heat").textContent, "热度 77");
  assert.strictEqual(env.doc.querySelector(".pc-comments").querySelectorAll(".pc-comment").length, 1);
  const cEl = env.doc.querySelector(".pc-comment");
  assert.strictEqual(cEl.querySelector(".pc-text").textContent, "<img src=x onerror=alert(1)>");
  assert.strictEqual(cEl.querySelector(".pc-author").textContent, "<b>读者甲</b>");
  assert.strictEqual(cEl.querySelector(".pc-like").textContent, "👍 3");
  assert.strictEqual(cEl.querySelector(".pc-down").textContent, "👎 1");
  const fold = env.doc.querySelector(".pc-reply-fold");
  assert.ok(fold && fold.open === true && fold.getAttribute("open") === "open");
  const rEl = env.doc.querySelector(".pc-reply");
  assert.strictEqual(rEl.querySelector(".pc-author").textContent, "读者乙");
  assert.strictEqual(rEl.querySelector(".pc-text").textContent, "同感！");
  const tags = queryAllTags(panel);
  assert.ok(tags.indexOf("IMG") < 0 && tags.indexOf("B") < 0, "危险标签被解析: " + tags.join(","));
});
function queryAllTags(node, out){
  out = out || [];
  const kids = node.childNodes || [];
  for(let i = 0; i < kids.length; i++){
    if(kids[i].nodeType === 1){ out.push(kids[i].tagName); queryAllTags(kids[i], out); }
  }
  return out;
}
t("app_pcomments Esc 关闭面板", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const panel = env.ui.openPanel(mkData(env.pc).items[0]);
  assert.ok(panel && env.doc.querySelector(".pc-panel"));
  env.doc.dispatchEvent({type: "keydown", key: "Escape", target: env.doc});
  assert.strictEqual(env.doc.querySelector(".pc-panel"), null);
});
t("app_pcomments 关闭按钮与遮罩点击都能关闭面板", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const item = mkData(env.pc).items[0];
  env.ui.openPanel(item);
  const close = env.doc.querySelector(".pc-close");
  assert.ok(close);
  close.dispatchEvent({type: "click", target: close});
  assert.strictEqual(env.doc.querySelector(".pc-panel"), null);
  env.ui.openPanel(item);
  const scrim = env.doc.querySelector(".pc-scrim");
  assert.ok(scrim);
  scrim.dispatchEvent({type: "click", target: scrim});
  assert.strictEqual(env.doc.querySelector(".pc-panel"), null);
});
t("app_pcomments 主题/标记大小通过 body class 切换，关闭时清理", () => {
  const env = mkPcEnv();
  const content = "第一段正文。\n第二段有可评论的句子，写得不错。";
  const dom = mkMsg(env.doc, content);
  env.doc.body.appendChild(dom.msg);
  const data = mkData(env.pc);
  env.pc.saveCfg({enabled: true, density: "normal", theme: "night", markSize: "lg"});
  env.ui.decorate(dom.msg, {content: content, pcomments: data});
  assert.ok(env.doc.body.classList.contains("pc-theme-night"));
  assert.ok(env.doc.body.classList.contains("pc-size-lg"));
  env.pc.saveCfg({enabled: true, density: "normal", theme: "blue", markSize: "sm"});
  env.ui.decorate(dom.msg, {content: content, pcomments: data});
  assert.ok(env.doc.body.classList.contains("pc-theme-blue"));
  assert.ok(env.doc.body.classList.contains("pc-size-sm"));
  assert.ok(!env.doc.body.classList.contains("pc-theme-night"));
  assert.ok(!env.doc.body.classList.contains("pc-size-lg"));
  env.pc.saveCfg({enabled: false, density: "normal", theme: "blue", markSize: "sm"});
  env.ui.refreshAll();
  assert.ok(!env.doc.body.classList.contains("pc-theme-blue"));
  assert.strictEqual(dom.msg.querySelectorAll(".pc-mark").length, 0);
});
t("app_pcomments refreshAll 按 chatlog/data-pc-idx 重新装饰，缺失环境不抛", () => {
  const env = mkPcEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "pink", markSize: "md"});
  const content = "第一段正文。\n第二段有可评论的句子，写得不错。";
  const dom = mkMsg(env.doc, content);
  const log = mkEl(env.doc, "div", "", "");
  log.setAttribute("id", "chatlog");
  log.appendChild(dom.msg);
  env.doc.body.appendChild(log);
  const data = mkData(env.pc);
  env.ui.decorate(dom.msg, {content: content, pcomments: data});
  assert.strictEqual(dom.msg.querySelectorAll(".pc-mark").length, 1);
  env.ui.refreshAll();
  assert.strictEqual(dom.msg.querySelectorAll(".pc-mark").length, 1);
  const ctxNoDoc = {console}; ctxNoDoc.globalThis = ctxNoDoc;
  vm.runInNewContext(appPcSrc, ctxNoDoc);
  ctxNoDoc.RP_PCOMMENTS_UI.refreshAll();
  ctxNoDoc.RP_PCOMMENTS_UI.decorate(null, null);
  ctxNoDoc.RP_PCOMMENTS_UI.closePanel();
});
t("app_pcomments 面板 XSS 文本不生成标签且不发请求/不写历史", () => {
  const env = mkPcEnv();
  const item = {
    quote: "<script>alert(1)</script>", heat: 1,
    comments: [{name: "x", text: "<a href='javascript:alert(1)'>点我</a>", likes: 0, downvotes: 0, replies: []}]
  };
  const panel = env.ui.openPanel(item);
  assert.ok(panel);
  const tags = queryAllTags(panel);
  assert.ok(tags.indexOf("SCRIPT") < 0 && tags.indexOf("A") < 0, tags.join(","));
  assert.strictEqual(env.doc.querySelector(".pc-quote").textContent, "<script>alert(1)</script>");
  assert.strictEqual(env.doc.querySelector(".pc-comment").querySelector(".pc-text").textContent, "<a href='javascript:alert(1)'>点我</a>");
});

/* ================= 5. app_prefs / app_character / XSS ================= */
t("app_prefs 消息模板带 data-pc-idx，renderChat 末尾与 __fillOlder 均调用装饰", () => {
  assert.ok(prefsSrc.includes('data-pc-idx="${jq(idx)}"'));
  assert.ok(prefsSrc.includes("function renderPcommentsDecorations()"));
  assert.ok(prefsSrc.includes("RP_PCOMMENTS_UI.decorate(el, m)"));
  const calls = prefsSrc.match(/renderPcommentsDecorations\(\);/g) || [];
  assert.ok(calls.length >= 2, "调用次数 " + calls.length);
  const idxRender = prefsSrc.indexOf("function renderChat(forceBottom, opts){");
  const idxAnim = prefsSrc.indexOf("animateWireNum(log);", idxRender);
  const idxCall = prefsSrc.indexOf("renderPcommentsDecorations();", idxAnim);
  assert.ok(idxAnim > 0 && idxCall > idxAnim, "renderChat 尾部应在 animateWireNum 后调用");
});
t("app_prefs 仅对带 pcomments 的消息调用 decorate，关闭/缺失模块不抛", () => {
  const fnSrc = extractBetween(prefsSrc, "function renderPcommentsDecorations(){", "function renderChat(forceBottom, opts){");
  const calls = [];
  const ctx = {
    console, RP_PCOMMENTS_UI: {decorate(el, m){ calls.push([el, m]); }},
    getHistSafe(){ return [{content: "无评论"}, {content: "有评论", pcomments: {items: [PC_ITEM]}}]; },
    chatHistKey(){ return "k"; },
    document: {getElementById(){ return {querySelectorAll(){ return [
      {getAttribute(){ return "0"; }},
      {getAttribute(){ return "1"; }}
    ]; }}; }}
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fnSrc + "\nrenderPcommentsDecorations();", ctx);
  assert.strictEqual(calls.length, 1);
  assert.strictEqual(calls[0][1].content, "有评论");
  const ctx2 = {console, document: {getElementById(){ return null; }}};
  ctx2.globalThis = ctx2;
  vm.runInNewContext(fnSrc + "\nrenderPcommentsDecorations();", ctx2);
});
t("app_character 段评面板含开关/密度/主题/大小/保存/提示 ID 且默认关闭", () => {
  ["pcommentsPanel", "pcommentsEnabled", "pcommentsDensity", "pcommentsTheme",
   "pcommentsMarkSize", "pcommentsSave", "pcommentsMsg"].forEach(id => {
    assert.ok(charSrc.includes('id="' + id + '"'), "缺 " + id);
  });
  assert.ok(charSrc.includes("💬 段评"));
  assert.ok(charSrc.includes("默认关闭"));
  assert.ok(charSrc.includes("同次回复，不增加 API 调用"));
  assert.ok(charSrc.includes("不写进正文/导出"));
  ["sparse", "normal", "dense", "jj", "auto", "blue", "pink", "green", "day", "night", "glass", "sm", "md", "lg"].forEach(v => {
    assert.ok(charSrc.includes('value="' + v + '"'), "缺 option " + v);
  });
});
t("app_character pcommentsPanelBind 读写配置、无内联事件属性、保存后 refreshAll", () => {
  const fnSrc = extractBetween(charSrc, "function pcommentsPanelBind(){", "/* ============ 事件线");
  assert.ok(fnSrc.includes("RP_PCOMMENTS"));
  assert.ok(fnSrc.includes("loadCfg"));
  assert.ok(fnSrc.includes("saveCfg"));
  assert.ok(fnSrc.includes("RP_PCOMMENTS_UI.refreshAll"));
  assert.ok(!/onclick\s*=/.test(fnSrc));
  assert.ok(!/innerHTML/.test(fnSrc));
  assert.ok(charSrc.includes("pcommentsPanelBind();"));
  const openIdx = charSrc.indexOf("window.openCardArchive");
  const bindIdx = charSrc.lastIndexOf("pcommentsPanelBind();");
  assert.ok(openIdx >= 0 && bindIdx > openIdx);
  assert.ok(charSrc.includes("h += pcommentsPanelHTML();"));
  assert.ok(charSrc.includes("body.appendChild(pcommentsPanelDom());"));
});
t("app_character pcommentsPanelBind VM：默认关闭回填、保存落盘并刷新", () => {
  const fnSrc = extractBetween(charSrc, "function pcommentsPanelBind(){", "/* ============ 事件线");
  const ls = mkLS();
  const fields = {};
  function field(id){
    return fields[id] || (fields[id] = {
      id, checked: false, value: "", textContent: "", listeners: {},
      addEventListener(t, fn){ (this.listeners[t] = this.listeners[t] || []).push(fn); }
    });
  }
  const refreshes = [];
  const oldLS = global.localStorage;
  try{ global.localStorage = ls; }catch(e){}
  const ctx = {
    console, JSON, localStorage: ls, document: {getElementById(id){ return field(id); }},
    RP_PCOMMENTS: require(path.join(ROOT, "www", "rp", "pcomments.js")),
    RP_PCOMMENTS_UI: {refreshAll(){ refreshes.push(1); }}
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fnSrc + "\npcommentsPanelBind();", ctx);
  assert.strictEqual(fields.pcommentsEnabled.checked, false);
  assert.strictEqual(fields.pcommentsDensity.value, "normal");
  assert.strictEqual(fields.pcommentsTheme.value, "jj");
  assert.strictEqual(fields.pcommentsMarkSize.value, "md");
  fields.pcommentsEnabled.checked = true;
  fields.pcommentsDensity.value = "dense";
  fields.pcommentsTheme.value = "glass";
  fields.pcommentsMarkSize.value = "sm";
  fields.pcommentsSave.listeners.click[0]();
  assert.strictEqual(refreshes.length, 1);
  const saved = JSON.parse(ls._m["nd_rp_pcomments_cfg_v1"]);
  assert.deepStrictEqual(saved, {enabled: true, density: "dense", theme: "glass", markSize: "sm"});
  assert.ok(fields.pcommentsMsg.textContent.includes("已保存"));
  fields.pcommentsEnabled.checked = false;
  fields.pcommentsSave.listeners.click[0]();
  assert.ok(fields.pcommentsMsg.textContent.includes("已关闭"));
  try{ global.localStorage = oldLS; }catch(e){}
});
t("style.css 含 .pc-mark/.pc-panel 与主题/尺寸/暗色/移动端规则", () => {
  const css = read("www/style.css");
  [".pc-mark", ".pc-panel", ".pc-scrim", ".pc-sheet", ".pc-theme-jj", ".pc-theme-night",
   ".pc-size-sm", ".pc-size-lg", "prefers-color-scheme: dark", "max-width:520px"].forEach(s => {
    assert.ok(css.includes(s), "缺 " + s);
  });
  assert.ok(css.includes("pc-theme-glass"));
  assert.ok(css.includes("pc-theme-auto"));
});
t("现有 test_xss_guard 仍全过且基线不增长", () => {
  const r = cp.spawnSync(process.execPath, [path.join(ROOT, "tests", "test_xss_guard.js")], {encoding: "utf8"});
  assert.strictEqual(r.status, 0, r.stdout + r.stderr);
  assert.ok(/0 fail/.test(r.stdout), r.stdout);
});
t("现有 test_globals_export/test_app_split 仍全过", () => {
  ["test_globals_export.js", "test_app_split.js"].forEach(f => {
    const r = cp.spawnSync(process.execPath, [path.join(ROOT, "tests", f)], {encoding: "utf8"});
    assert.strictEqual(r.status, 0, f + ": " + r.stdout + r.stderr);
    assert.ok(/0 fail/.test(r.stdout), f + ": " + r.stdout);
  });
});
t("www/app.js 未在本任务修改且行数 ≤3000、无远程脚本标签", () => {
  const appSrc = read("www/app.js");
  assert.ok(appSrc.split(/\r?\n/).length <= 3000);
  assert.ok(!/<script\b[^>]*\bsrc=["'](?:https?:)?\/\//i.test(indexSrc));
});

console.log(`pcomments_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
