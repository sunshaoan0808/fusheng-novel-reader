/* RP_PCOMMENTS P1 增强回归：表情包白名单 / 面板缩放 / 自定义主题 / UI 与设置面板接线。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");
const P = require(path.join(ROOT, "www", "rp", "pcomments.js"));
const appPcSrc = read("www/js/app_pcomments.js");
const charSrc = read("www/js/app_character.js");
const cssSrc = read("www/style.css");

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
const ls = mkLS();
try{ global.localStorage = ls; }catch(e){ Object.defineProperty(global, "localStorage", {value: ls, configurable: true}); }
function resetLS(){ Object.keys(ls._m).forEach(k => { delete ls._m[k]; }); }
function block(data){
  return "\n\n<!-- <rppc-data>" + (typeof data === "string" ? data : JSON.stringify(data)) + "</rppc-data> -->";
}
function item(over){
  return Object.assign({
    quote: "这是一段足够长的原文锚点",
    occurrence: 1,
    heat: 42,
    comments: [{
      name: "读者甲", text: "这段写得好", likes: 3, downvotes: 1,
      replies: [{name: "读者乙", text: "同感", likes: 2}]
    }]
  }, over || {});
}

/* ---------- 1. 配置兼容与扩展 ---------- */
t("旧配置默认输出字节不变，新字段以默认值可读", () => {
  const oldJson = '{"enabled":true,"density":"dense","theme":"night","markSize":"lg"}';
  const c = P.normalizeCfg(JSON.parse(oldJson));
  assert.deepStrictEqual(c, {enabled: true, density: "dense", theme: "night", markSize: "lg"});
  assert.strictEqual(c.emoji, false);
  assert.strictEqual(c.panelScale, 1);
  assert.strictEqual(c.customBg, "#fff8fa");
  assert.strictEqual(c.customAccent, "#b24162");
  assert.strictEqual(JSON.stringify(c), oldJson);
  resetLS();
  P.saveCfg({enabled: true, density: "dense", theme: "night", markSize: "lg"});
  assert.strictEqual(ls._m[P.CFG_KEY], oldJson);
  assert.strictEqual(P.normalizeCfg(null).panelScale, 1);
  assert.strictEqual(P.normalizeCfg(null).emoji, false);
});
t("emoji 白名单 8–10 个且唯一，默认关闭", () => {
  assert.ok(Array.isArray(P.EMOJIS));
  assert.ok(P.EMOJIS.length >= 8 && P.EMOJIS.length <= 10, String(P.EMOJIS.length));
  assert.strictEqual(new Set(P.EMOJIS).size, P.EMOJIS.length);
  P.EMOJIS.forEach(e => assert.ok(typeof e === "string" && e.length > 0));
  assert.strictEqual(P.EMOJI_WHITELIST, P.EMOJIS);
  resetLS();
  P.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md"});
  const base = P.buildPrompt();
  assert.ok(base.indexOf("每条主评可选带") < 0);
  P.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md", emoji: false});
  assert.strictEqual(P.buildPrompt(), base);
});
t("emoji 开启时 buildPrompt 追加固定白名单且长度 ≤900", () => {
  resetLS();
  P.saveCfg({enabled: true, density: "dense", theme: "jj", markSize: "md", emoji: true});
  const s = P.buildPrompt();
  assert.ok(s.length <= 900, "长度 " + s.length);
  assert.ok(s.indexOf("每条主评可选带") >= 0);
  assert.ok(s.indexOf('"emoji"') >= 0);
  P.EMOJIS.forEach(e => assert.ok(s.indexOf(e) >= 0, "缺白名单 " + e));
});
t("panelScale 夹紧到 0.8–1.4 且容错", () => {
  assert.strictEqual(P.normalizeCfg({panelScale: 0.1}).panelScale, 0.8);
  assert.strictEqual(P.normalizeCfg({panelScale: 0.8}).panelScale, 0.8);
  assert.strictEqual(P.normalizeCfg({panelScale: 9}).panelScale, 1.4);
  assert.strictEqual(P.normalizeCfg({panelScale: "1.2"}).panelScale, 1.2);
  assert.strictEqual(P.normalizeCfg({panelScale: "abc"}).panelScale, 1);
  assert.strictEqual(P.normalizeCfg({panelScale: NaN}).panelScale, 1);
  assert.strictEqual(P.normalizeCfg({panelScale: Infinity}).panelScale, 1);
  assert.strictEqual(P.normalizeCfg({panelScale: null}).panelScale, 1);
  assert.strictEqual(P.normalizeCfg({panelScale: true}).panelScale, 1);
  const s = P.saveCfg({panelScale: 1.25});
  assert.strictEqual(s.panelScale, 1.25);
  assert.ok(ls._m[P.CFG_KEY].indexOf('"panelScale":1.25') >= 0);
  assert.strictEqual(P.loadCfg().panelScale, 1.25);
});
t("theme=custom 合法/非法色值处理", () => {
  assert.ok(P.THEMES_ALL.indexOf("custom") >= 0);
  assert.strictEqual(P.configLabels().theme.custom, "自定义");
  assert.strictEqual(P.configLabels().themes.custom, "自定义");
  const ok = P.normalizeCfg({theme: "custom", customBg: "#AbC", customAccent: "#123456"});
  assert.strictEqual(ok.theme, "custom");
  assert.strictEqual(ok.customBg, "#AbC");
  assert.strictEqual(ok.customAccent, "#123456");
  const bad = P.normalizeCfg({theme: "custom", customBg: "red", customAccent: "#12345"});
  assert.strictEqual(bad.theme, "custom");
  assert.strictEqual(bad.customBg, "#fff8fa");
  assert.strictEqual(bad.customAccent, "#b24162");
  const legacyBad = P.normalizeCfg({enabled: true, density: "normal", theme: "jj", markSize: "md",
    customBg: "rgb(1,2,3)", customAccent: "#ggg"});
  assert.deepStrictEqual(legacyBad, {enabled: true, density: "normal", theme: "jj", markSize: "md"});
  assert.strictEqual(P.normalizeCfg({theme: "neon"}).theme, "jj");
});

/* ---------- 2. parse / normalizeData / strip ---------- */
t("parse 保留白名单 emoji，白名单外丢弃且不抛", () => {
  const raw = block({items: [item({comments: [
    {name: "甲", text: "好", likes: 1, downvotes: 0, replies: [], emoji: "😀"},
    {name: "乙", text: "坏", likes: 0, downvotes: 0, replies: [], emoji: "💩"},
    {name: "丙", text: "缺", likes: 0, downvotes: 0, replies: []},
    {name: "丁", text: "怪", likes: 0, downvotes: 0, replies: [], emoji: {x: 1}},
    {name: "戊", text: "空", likes: 0, downvotes: 0, replies: [], emoji: null}
  ]})]});
  const r = P.parse(raw);
  assert.strictEqual(r.found, true);
  assert.strictEqual(r.error, "");
  const cs = r.data.items[0].comments;
  assert.strictEqual(cs.length, 5);
  assert.strictEqual(cs[0].emoji, "😀");
  assert.ok(!("emoji" in cs[1]));
  assert.ok(!("emoji" in cs[2]));
  assert.ok(!("emoji" in cs[3]));
  assert.ok(!("emoji" in cs[4]));
  assert.ok(JSON.stringify(cs[1]).indexOf("emoji") < 0);
});
t("normalizeData 校验 emoji，未提供时旧字段输出不变", () => {
  const old = P.normalizeData({items: [item()]});
  assert.ok(JSON.stringify(old).indexOf("emoji") < 0);
  const valid = P.normalizeData({items: [item({comments: [
    {name: "甲", text: "好", likes: 0, downvotes: 0, replies: [], emoji: "👍"}
  ]})]});
  assert.strictEqual(valid.items[0].comments[0].emoji, "👍");
  const invalid = P.normalizeData({items: [item({comments: [
    {name: "甲", text: "好", likes: 0, downvotes: 0, replies: [], emoji: "🚀"}
  ]})]});
  assert.ok(!("emoji" in invalid.items[0].comments[0]));
  assert.strictEqual(invalid.items[0].comments[0].text, "好");
});
t("strip 对含 emoji 的合法块照常剥离", () => {
  const raw = "正文第一段。\n\n正文第二段足够长。" + block({items: [item({
    comments: [{name: "甲", text: "好", likes: 0, downvotes: 0, replies: [], emoji: "😂"}]
  })]});
  const r = P.strip(raw);
  assert.strictEqual(r.changed, true);
  assert.strictEqual(r.text, "正文第一段。\n\n正文第二段足够长。");
  assert.strictEqual(P.strip("普通正文").changed, false);
});

/* ---------- 3. app_pcomments UI ---------- */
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
    return allEls(root, []).filter(el => match(el, sel));
  }
  function El(tag){
    this.nodeType = 1; this.tagName = String(tag).toUpperCase();
    this._class = ""; this.attrs = {}; this.id = "";
    this.childNodes = []; this.parentNode = null; this.listeners = {};
    this.classList = new ClassList(this);
    this.style = {
      _v: {},
      setProperty(k, v){ this._v[k] = String(v); },
      getPropertyValue(k){ return this._v[k] || ""; }
    };
  }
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
        const tn = {nodeType: 3, nodeValue: String(v), parentNode: this};
        Object.defineProperty(tn, "textContent", {
          get(){ return this.nodeValue; },
          set(x){ this.nodeValue = String(x); }
        });
        this.childNodes.push(tn);
      }
    }
  });
  El.prototype.appendChild = function(c){
    if(c.parentNode) c.parentNode.removeChild(c);
    c.parentNode = this; this.childNodes.push(c); return c;
  };
  El.prototype.removeChild = function(c){
    const i = this.childNodes.indexOf(c);
    if(i >= 0){ this.childNodes.splice(i, 1); c.parentNode = null; }
    return c;
  };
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
  El.prototype.addEventListener = function(type, fn){
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  };
  El.prototype.querySelectorAll = function(sel){ return qsa(this, sel); };
  El.prototype.querySelector = function(sel){ return qsa(this, sel)[0] || null; };
  function Doc(){
    this.nodeType = 9; this.listeners = {};
    this.documentElement = new El("html");
    this.body = new El("body");
    this.documentElement.appendChild(this.body);
    this.childNodes = [this.documentElement];
  }
  Doc.prototype.createElement = function(tag){ return new El(tag); };
  Doc.prototype.addEventListener = function(type, fn){
    (this.listeners[type] = this.listeners[type] || []).push(fn);
  };
  Doc.prototype.querySelectorAll = function(sel){ return qsa(this, sel); };
  Doc.prototype.querySelector = function(sel){ return qsa(this, sel)[0] || null; };
  Doc.prototype.getElementById = function(id){
    const els = allEls(this, []);
    for(let i = 0; i < els.length; i++) if(els[i].id === id) return els[i];
    return null;
  };
  return new Doc();
}
function mkUiEnv(){
  const localStorage = mkLS();
  const document = mkDoc();
  const ctx = {console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, isFinite, localStorage, document};
  ctx.globalThis = ctx; ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(read("www/rp/pcomments.js"), ctx, {filename: "rp/pcomments.js"});
  vm.runInContext(appPcSrc, ctx, {filename: "js/app_pcomments.js"});
  return {ctx, document, localStorage, pc: ctx.RP_PCOMMENTS, ui: ctx.RP_PCOMMENTS_UI};
}
function uiItem(over){
  return Object.assign({
    quote: "这是一段足够长的原文锚点", occurrence: 1, heat: 42,
    comments: [{name: "读者甲", text: "写得好", likes: 1, downvotes: 0, replies: []}]
  }, over || {});
}
t("app_pcomments 面板按 panelScale 写 CSS 变量并夹紧，默认关闭不动样式", () => {
  const env = mkUiEnv();
  env.pc.saveCfg({enabled: false, density: "normal", theme: "jj", markSize: "md", panelScale: 1.2});
  env.ui.refreshAll();
  assert.strictEqual(env.document.body.style.getPropertyValue("--pc-scale"), "");
  assert.ok(!env.document.body.classList.contains("pc-size-md"));
  env.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md", panelScale: 1.25});
  const panel = env.ui.openPanel(uiItem());
  assert.ok(panel);
  assert.strictEqual(panel.style.getPropertyValue("--pc-scale"), "1.25");
  const env2 = mkUiEnv();
  env2.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md", panelScale: 9});
  const panel2 = env2.ui.openPanel(uiItem());
  assert.strictEqual(panel2.style.getPropertyValue("--pc-scale"), "1.4");
  const env3 = mkUiEnv();
  env3.pc.saveCfg({enabled: true, density: "normal", theme: "jj", markSize: "md", panelScale: 0.2});
  const panel3 = env3.ui.openPanel(uiItem());
  assert.strictEqual(panel3.style.getPropertyValue("--pc-scale"), "0.8");
});
t("app_pcomments 自定义主题合法色值写 CSS 变量、非法色值不写", () => {
  const env = mkUiEnv();
  env.pc.saveCfg({enabled: true, density: "normal", theme: "custom", markSize: "md",
    customBg: "#abc", customAccent: "#112233", panelScale: 1.1});
  const panel = env.ui.openPanel(uiItem());
  assert.ok(panel.classList.contains("pc-theme-custom"));
  assert.strictEqual(panel.style.getPropertyValue("--pc-bg"), "#abc");
  assert.strictEqual(panel.style.getPropertyValue("--pc-accent"), "#112233");
  assert.strictEqual(panel.style.getPropertyValue("--pc-scale"), "1.1");
  const env2 = mkUiEnv();
  const origLoad = env2.pc.loadCfg;
  env2.pc.loadCfg = () => ({enabled: true, theme: "custom", customBg: "red", customAccent: "#12345", panelScale: "bad"});
  const panel2 = env2.ui.openPanel(uiItem());
  assert.strictEqual(panel2.style.getPropertyValue("--pc-bg"), "");
  assert.strictEqual(panel2.style.getPropertyValue("--pc-accent"), "");
  assert.strictEqual(panel2.style.getPropertyValue("--pc-scale"), "1");
  env2.pc.loadCfg = origLoad;
});
t("app_pcomments 评论 emoji 白名单内用 textContent 显示，白名单外不显示", () => {
  const env = mkUiEnv();
  const panel = env.ui.openPanel(uiItem({comments: [
    {name: "甲", text: "好", likes: 0, downvotes: 0, replies: [], emoji: "😀"},
    {name: "乙", text: "坏", likes: 0, downvotes: 0, replies: [], emoji: "💩"}
  ]}));
  assert.ok(panel);
  const rows = panel.querySelectorAll(".pc-comment");
  assert.strictEqual(rows.length, 2);
  const em1 = rows[0].querySelector(".pc-emoji");
  assert.ok(em1);
  assert.strictEqual(em1.textContent, "😀");
  assert.strictEqual(rows[1].querySelector(".pc-emoji"), null);
  assert.ok(!appPcSrc.includes("innerHTML"));
});
t("style.css 含缩放与自定义主题 CSS 变量且无新内联事件", () => {
  ["--pc-scale", "pc-theme-custom", "--pc-bg", "--pc-accent", ".pc-emoji"].forEach(s => {
    assert.ok(cssSrc.includes(s), "缺 " + s);
  });
  assert.ok(/clamp\(\.8,var\(--pc-scale,1\),1\.4\)/.test(cssSrc));
  assert.ok(!/onclick\s*=/.test(appPcSrc));
});

/* ---------- 4. app_character 段评面板 ---------- */
t("app_character 段评面板含表情包/缩放/自定义主题/颜色控件", () => {
  ["pcommentsEmoji", "pcommentsPanelScale", "pcommentsPanelScaleVal",
   "pcommentsCustomBg", "pcommentsCustomAccent"].forEach(id => {
    assert.ok(charSrc.includes('id="' + id + '"'), "缺 " + id);
  });
  assert.ok(charSrc.includes('value="custom"'));
  assert.ok(charSrc.includes('type="range"'));
  assert.ok(charSrc.includes('min="0.8"') && charSrc.includes('max="1.4"') && charSrc.includes('step="0.05"'));
  assert.ok(/id="pcommentsCustomBg"[^>]*type="color"|type="color"[^>]*id="pcommentsCustomBg"/.test(charSrc) ||
    charSrc.includes('id="pcommentsCustomBg"'));
  const fnSrc = charSrc.slice(charSrc.indexOf("function pcommentsPanelBind(){"),
    charSrc.indexOf("/* ============ 事件线"));
  assert.ok(!/onclick\s*=/.test(fnSrc));
  assert.ok(!/innerHTML/.test(fnSrc));
});
function runBindVM(localStorage, fields){
  const fnSrc = charSrc.slice(charSrc.indexOf("function pcommentsPanelBind(){"),
    charSrc.indexOf("/* ============ 事件线"));
  function field(id){
    return fields[id] || (fields[id] = {
      id, checked: false, value: "", textContent: "", listeners: {},
      addEventListener(t, fn){ (this.listeners[t] = this.listeners[t] || []).push(fn); }
    });
  }
  const refreshes = [];
  const ctx = {
    console, JSON, Math, parseInt, parseFloat, isFinite, localStorage,
    document: {getElementById(id){ return field(id); }},
    RP_PCOMMENTS: P,
    RP_PCOMMENTS_UI: {refreshAll(){ refreshes.push(1); }}
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(fnSrc + "\npcommentsPanelBind();", ctx);
  return {fields: fields, refreshes: refreshes, field: field};
}
t("pcommentsPanelBind 新配置项保存/重载与新字段回填", () => {
  const ls2 = mkLS();
  const fields = {};
  const oldLS = global.localStorage;
  try{ global.localStorage = ls2; }catch(e){}
  const r = runBindVM(ls2, fields);
  assert.strictEqual(fields.pcommentsEmoji.checked, false);
  assert.strictEqual(fields.pcommentsPanelScale.value, "1");
  assert.strictEqual(fields.pcommentsPanelScaleVal.textContent, "1.00×");
  assert.strictEqual(fields.pcommentsCustomBg.value, "#fff8fa");
  assert.strictEqual(fields.pcommentsCustomAccent.value, "#b24162");
  fields.pcommentsEnabled.checked = true;
  fields.pcommentsEmoji.checked = true;
  fields.pcommentsPanelScale.value = "1.25";
  fields.pcommentsPanelScale.listeners.input[0]();
  assert.strictEqual(fields.pcommentsPanelScaleVal.textContent, "1.25×");
  fields.pcommentsTheme.value = "custom";
  fields.pcommentsCustomBg.value = "#abc";
  fields.pcommentsCustomAccent.value = "#123456";
  fields.pcommentsSave.listeners.click[0]();
  assert.strictEqual(r.refreshes.length, 1);
  const saved = JSON.parse(ls2._m[P.CFG_KEY]);
  assert.deepStrictEqual(saved, {
    enabled: true, density: "normal", theme: "custom", markSize: "md",
    emoji: true, panelScale: 1.25, customBg: "#abc", customAccent: "#123456"
  });
  assert.ok(fields.pcommentsMsg.textContent.includes("已保存"));
  const fields2 = {};
  runBindVM(ls2, fields2);
  assert.strictEqual(fields2.pcommentsEnabled.checked, true);
  assert.strictEqual(fields2.pcommentsEmoji.checked, true);
  assert.strictEqual(fields2.pcommentsPanelScale.value, "1.25");
  assert.strictEqual(fields2.pcommentsPanelScaleVal.textContent, "1.25×");
  assert.strictEqual(fields2.pcommentsTheme.value, "custom");
  assert.strictEqual(fields2.pcommentsCustomBg.value, "#abc");
  assert.strictEqual(fields2.pcommentsCustomAccent.value, "#123456");
  try{ global.localStorage = oldLS; }catch(e){}
});
t("pcommentsPanelBind 非法色值/越界缩放由 normalizeCfg 回退夹紧", () => {
  const ls2 = mkLS();
  const fields = {};
  const oldLS = global.localStorage;
  try{ global.localStorage = ls2; }catch(e){}
  runBindVM(ls2, fields);
  fields.pcommentsTheme.value = "custom";
  fields.pcommentsPanelScale.value = "9";
  fields.pcommentsCustomBg.value = "not-color";
  fields.pcommentsCustomAccent.value = "#12345";
  fields.pcommentsSave.listeners.click[0]();
  const saved = JSON.parse(ls2._m[P.CFG_KEY]);
  assert.strictEqual(saved.theme, "custom");
  assert.strictEqual(saved.panelScale, 1.4);
  assert.strictEqual(saved.customBg, "#fff8fa");
  assert.strictEqual(saved.customAccent, "#b24162");
  assert.strictEqual(fields.pcommentsPanelScaleVal.textContent, "1.40×");
  try{ global.localStorage = oldLS; }catch(e){}
});

console.log(`pcomments_plus: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
