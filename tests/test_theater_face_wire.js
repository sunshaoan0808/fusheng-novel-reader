/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 小剧场交互面接线回归（纯 Node，无依赖、无网络）。
 * 覆盖：index 脚本顺序/数量与脚本数门禁同步；theater.js buildMessages face 选项与 piece face 保存；
 * app_character 面板 checkbox/cfg 合并/传递 face/parse+strip/候选与采用带 face/打开按钮/esc/无内联/不写历史；
 * app_theater_face 只用 textContent 无 innerHTML/脚本注入，DOM 交互后可见变化、applyAction+saveFaceState、Esc/遮罩关闭；
 * xss 基线不增长、test_theater/test_theater_cand_wire 仍过。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

const ROOT = path.join(__dirname, "..");
const R = (p) => fs.readFileSync(path.join(ROOT, p), "utf8");
let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};

const index = R("www/index.html");
const rpFace = R("www/rp/theater_face.js");
const theaterJs = R("www/rp/theater.js");
const appChar = R("www/js/app_character.js");
const appFace = R("www/js/app_theater_face.js");
const css = R("www/style.css");
const p1 = R("tests/test_p1_media.js");
const pf6 = R("tests/test_pf6_lazy_groups.js");
const indexMd = R("www/js/INDEX.md");

/* ================= 1. index 顺序与脚本数 ================= */
const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/theater_face.js 且紧跟 rp/theater.js（在 rp/events.js 之前）",
  scripts.includes("rp/theater_face.js")
  && scripts.indexOf("rp/theater_face.js") === scripts.indexOf("rp/theater.js") + 1
  && scripts.indexOf("rp/events.js") === scripts.indexOf("rp/theater_face.js") + 1);
t("index 加载 js/app_theater_face.js 且紧跟 js/app_bgm.js、后接 js/app_pcomments.js、js/app_theater_light.js、js/app_smallphone.js 与 app.js",
  scripts.includes("js/app_theater_face.js")
  && scripts.indexOf("js/app_theater_face.js") === scripts.indexOf("js/app_bgm.js") + 1
  && scripts.indexOf("js/app_pcomments.js") === scripts.indexOf("js/app_theater_face.js") + 1
  && scripts.indexOf("js/app_theater_light.js") === scripts.indexOf("js/app_pcomments.js") + 1
  && scripts.indexOf("js/app_smallphone.js") === scripts.indexOf("js/app_theater_light.js") + 1
  && scripts.indexOf("app.js") === scripts.indexOf("js/app_smallphone.js") + 1);
t("index 静态脚本数为 236（基线 193 + 2，另 +rp/points.js + 2，再 +rp/worldtick.js，2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js 同步 236）", scripts.length === 236, "当前 " + scripts.length);
t("index 不引入远程脚本", !/<script[^>]+src=["']\s*https?:/i.test(index));
t("脚本数门禁同步 236 且 p1/pf6 注明 +rp/theater_face.js +js/app_theater_face.js / +rp/points.js",
  p1.includes("<= 236") && p1.includes("+rp/theater_face.js") && p1.includes("+js/app_theater_face.js") && p1.includes("+rp/points.js")
  && pf6.includes("<= 236") && pf6.includes("+rp/theater_face.js") && pf6.includes("+js/app_theater_face.js") && pf6.includes("+rp/points.js"));
t("app 分段 33 + INDEX.md 记录 app_theater_face.js",
  /^\/\* 浮生 · app 分段 33：/.test(appFace)
  && /分段 33/.test(indexMd) && indexMd.includes("js/app_theater_face.js"));

/* ================= 2. theater_face 模块 + theater.js 行为 ================= */
function mkStore() {
  const m = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    _dump() { return m; }
  };
}
const store = mkStore();
const prevLS = globalThis.localStorage;
globalThis.localStorage = store;
const F = require(path.join(ROOT, "www", "rp", "theater_face.js"));
globalThis.RP_THEATER_FACE = F;
const T = require(path.join(ROOT, "www", "rp", "theater.js"));

const faceObj = {
  version: 1, title: "接线测试面",
  blocks: [
    {type: "text", text: "正文段落"},
    {type: "tabs", tabs: [
      {label: "甲", blocks: [
        {type: "text", text: "甲页"},
        {type: "reveal", label: "线索", text: "隐藏线索"},
        {type: "choice", options: [{label: "左", text: "左结果"}, {label: "右", text: "右结果"}]}
      ]},
      {label: "乙", blocks: [{type: "text", text: "乙页"}]}
    ]},
    {type: "reveal", label: "顶部", text: "顶部隐藏"},
    {type: "choice", options: [{label: "A", text: "A 文"}, {label: "B", text: "B 文"}]}
  ]
};

const msgOff = T.buildMessages("雨夜重逢", "角色：棱", {style: "短句"});
const msgFalse = T.buildMessages("雨夜重逢", "角色：棱", {style: "短句", face: false});
t("buildMessages face 关闭/缺省时旧输出逐字不变",
  msgOff.length === 2 && msgOff[0].content === msgFalse[0].content
  && !msgOff[0].content.includes("fsstage-data")
  && !msgOff[0].content.includes("交互面"));
const faceOpts = {style: "短句", variant: 2, face: true};
const faceOptsSnap = JSON.stringify(faceOpts);
const msgOn = T.buildMessages("雨夜重逢", "角色：棱", faceOpts);
t("buildMessages face:true 追加 buildFacePrompt 到 system 且不改 opts",
  msgOn.length === 2
  && msgOn[1].content === "雨夜重逢"
  && msgOn[0].content.includes("【交互面（实验）】")
  && msgOn[0].content.includes(F.buildFacePrompt())
  && msgOn[0].content.includes("fsstage-data")
  && JSON.stringify(faceOpts) === faceOptsSnap);
const oldPromptMsg = T.buildMessages("需求", "", {style: ""});
t("theater.js 无 face 模块守卫且不改变原有风格/候选文字",
  theaterJs.includes('typeof RP_THEATER_FACE !== "undefined"')
  && oldPromptMsg[0].content.includes("独立小剧场")
  && oldPromptMsg[0].content.includes("换一种展开方式") === false);

t("makePiece 可选 face：合法经 normalize 保留、无 face 不带该字段",
  (() => {
    const withFace = T.makePiece({title: "带面", prompt: "p", content: "c", at: "t", face: faceObj});
    const noFace = T.makePiece({title: "无面", prompt: "p", content: "c", at: "t"});
    return !!withFace.face && JSON.stringify(withFace.face) === JSON.stringify(F.normalizeFace(faceObj))
      && !Object.prototype.hasOwnProperty.call(noFace, "face");
  })());
t("makePiece 非法 face 被丢弃（不落非法对象/不抛）",
  (() => {
    const bad1 = T.makePiece({title: "坏", prompt: "p", content: "c", at: "t", face: {version: 1, title: "", blocks: [{type: "html"}]}});
    const bad2 = T.makePiece({title: "坏2", prompt: "p", content: "c", at: "t", face: "not-object"});
    const huge = {version: 1, title: "", blocks: Array.from({length: 12}, () => ({type: "text", text: "长".repeat(1100)}))};
    const bad3 = T.makePiece({title: "坏3", prompt: "p", content: "c", at: "t", face: huge});
    return !bad1.face && !bad2.face && !bad3.face;
  })());
t("addPiece 保存 face；state save/load 往返保留 face 且旧条目不受影响",
  (() => {
    const scope = T.scopeKey("wire", "甲");
    let st = T.emptyState();
    st = T.addPiece(st, {title: "旧篇", prompt: "p0", content: "c0", at: "t0"});
    st = T.addPiece(st, {title: "新篇", prompt: "p1", content: "c1", at: "t1", face: faceObj});
    T.save(scope, st);
    const loaded = T.load(scope);
    return loaded.items.length === 2
      && !Object.prototype.hasOwnProperty.call(loaded.items[0], "face")
      && !!loaded.items[1].face && loaded.items[1].face.title === "接线测试面"
      && JSON.stringify(loaded.items[1].face) === JSON.stringify(F.normalizeFace(faceObj));
  })());
t("normalizeState 保留合法 face、丢弃非法 face、上限 60 截断后仍保留",
  (() => {
    const raw = {version: 1, updatedAt: "", items: [
      {id: "T1", title: "a", prompt: "", content: "a", at: "t", face: faceObj},
      {id: "T2", title: "b", prompt: "", content: "b", at: "t", face: {version: 1, title: "", blocks: [{type: "wtf"}]}}
    ]};
    const st = T.normalizeState(raw);
    let many = T.emptyState();
    for (let i = 0; i < 61; i++) many = T.addPiece(many, {prompt: "p" + i, content: "c" + i, at: "t" + i, face: i === 60 ? faceObj : null});
    return !!st.items[0].face && !st.items[1].face
      && many.items.length === 60 && !!many.items[59].face
      && many.items[59].face.title === "接线测试面";
  })());
t("makeCandidates/pickCandidate 保留候选 face；无 face 旧返回键不变",
  (() => {
    const cands = T.makeCandidates([
      {title: "甲", content: "正文甲", prompt: "p", at: "t", face: faceObj},
      {title: "乙", content: "正文乙", prompt: "p", at: "t"}
    ], "需求", "t0");
    const picked = T.pickCandidate(cands, 1);
    const picked2 = T.pickCandidate(cands, 2);
    const legacyCands = T.makeCandidates([{title: "旧", content: "旧正文"}], "旧需求", "t0");
    const legacyPick = T.pickCandidate(legacyCands, 1);
    return cands.length === 2 && !!cands[0].face && !cands[1].face
      && !!picked.face && picked.face.title === "接线测试面"
      && !picked2.face
      && Object.keys(legacyPick).sort().join(",") === "content,prompt,title"
      && !Object.prototype.hasOwnProperty.call(legacyCands[0], "face");
  })());
t("theater.js 不写聊天历史/主线存储",
  !/\b(?:saveHist|getHist|setHist)\s*\(/.test(theaterJs)
  && !theaterJs.includes("localStorage.setItem"));

/* ================= 3. app_character 面板接线 ================= */
const panelStart = appChar.indexOf("/* ============ 小剧场 · 棱");
const panelEnd = appChar.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? appChar.slice(panelStart, panelEnd) : "";
const archiveStart = appChar.indexOf("/* 1k. 2026-12-18 小剧场 · 棱");
const archiveEnd = appChar.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? appChar.slice(archiveStart, archiveEnd) : "";
const combo = panelBlock + "\n" + archiveBlock;

t("档案页面板有「交互面（实验）」checkbox（默认未勾选，不新增内联事件）",
  archiveBlock.includes('id="theaterFaceOpt"')
  && archiveBlock.includes('type="checkbox"')
  && archiveBlock.includes("交互面（实验）")
  && !/\bchecked\b/.test(archiveBlock)
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo));
t("cfg 读取容错默认 face=false 且保留 candidates",
  (() => {
    const a = panelBlock.indexOf("function theaterCandCfgLoad");
    const b = panelBlock.indexOf("function theaterCandCfgSave", a);
    const fn = panelBlock.slice(a, b);
    return fn.includes("let face = false")
      && fn.includes("parsed.face === true")
      && fn.includes("catch(e){ n = 1; }")
      && fn.includes("return {candidates: n, face: face}");
  })());
t("cfg 保存合并 candidates+face（改候选数不覆盖 face、改 face 不覆盖候选数）",
  panelBlock.includes("JSON.stringify({candidates: n, face: face})")
  && panelBlock.includes("theaterCandCfgSave({candidates: candSel.value})")
  && panelBlock.includes("theaterCandCfgSave({face: !!faceOpt.checked})")
  && panelBlock.includes("hasFace ? (cfg.face === true) : !!prev.face")
  && panelBlock.includes("hasCand ? cfg.candidates : prev.candidates"));
t("面板绑定读取 checkbox 初始状态并监听 change",
  panelBlock.includes("faceOpt.checked = !!theaterCandCfgLoad().face")
  && panelBlock.includes('faceOpt.addEventListener("change"'));
t("单候选/多候选都把 face:true 传给 buildMessages（face 关仍走旧调用）",
  panelBlock.includes("RP_THEATER.buildMessages(text, contextText, {style: style, face: true, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})")
  && panelBlock.includes("RP_THEATER.buildMessages(text, contextText, {style: style, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})")
  && panelBlock.includes("RP_THEATER.buildMessages(text, contextText, {style: style, variant: i + 1, face: true, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})")
  && panelBlock.includes("RP_THEATER.buildMessages(text, contextText, {style: style, variant: i + 1, card: card || null, runId: runId, name: nm, selfcheckText: theaterSelfcheck})"));
t("返回文本先 parseFace + stripFace 再保存，非法块不删正文/不显示交互面",
  panelBlock.includes("RP_THEATER_FACE.parseFace(content)")
  && panelBlock.includes("RP_THEATER_FACE.stripFace(content)")
  && panelBlock.includes("if(parsed && parsed.face) face = parsed.face")
  && panelBlock.includes("const got = theaterParseFaceReply(reply)")
  && panelBlock.includes("String(got.content == null ? \"\" : got.content).trim()"));
t("单候选与多候选都经过 parse+strip，合法 face 随 addPiece/候选保存",
  (panelBlock.match(/theaterParseFaceReply\(reply\)/g) || []).length >= 2
  && panelBlock.includes("{prompt: text, content: content, at: at, face: got.face}")
  && panelBlock.includes("face: got.face")
  && panelBlock.includes("face: picked.face || null"));
t("候选卡片显示「含交互面」标记且全部动态文本 esc",
  panelBlock.includes("含交互面")
  && (() => {
    const a = panelBlock.indexOf("function theaterCandListHTML");
    const b = panelBlock.indexOf("function theaterParseFaceReply", a);
    const fn = a >= 0 && b > a ? panelBlock.slice(a, b) : "";
    return fn.includes("c.face && typeof c.face === \"object\"")
      && fn.includes("esc(String(c.idx))") && fn.includes("esc(c.title || \"\")")
      && fn.includes("esc(content)") && fn.includes("esc(f.error || \"未知错误\")");
  })());
t("列表每条有 face 才显示「🎭 打开交互面」按钮（data-theater-face-id）",
  panelBlock.includes("data-theater-face-id=\"${esc(m.id)}\"")
  && panelBlock.includes("🎭 打开交互面")
  && panelBlock.includes("m.face && typeof m.face === \"object\"")
  && /const faceBtn = \(m\.face && typeof m\.face === "object"\)\s*\n\s*\?/.test(panelBlock));
t("打开按钮点击走事件委托调用 TheaterFaceUI.open 且不写历史",
  panelBlock.includes('target.closest("[data-theater-face-id]")')
  && panelBlock.includes("TheaterFaceUI.open(")
  && panelBlock.includes("scope: scope")
  && panelBlock.includes("pieceId: piece.id")
  && panelBlock.includes("face: piece.face")
  && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(combo)
  && !/localStorage\.setItem\(/.test(combo));
t("面板无新增内联 onclick，列表文本全走 esc/textContent",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo)
  && panelBlock.includes('addEventListener("click"')
  && combo.includes("esc(m.title") && combo.includes("esc(m.content)"));

/* ================= 4. app_theater_face 静态安全与行为 ================= */
t("渲染器只用 createElement + textContent，不含 innerHTML/outerHTML 插入",
  appFace.includes("createElement")
  && appFace.includes("textContent")
  && !/innerHTML|outerHTML/.test(appFace));
t("渲染器不执行脚本/不加载外部资源/无 URL 执行",
  !/\beval\s*\(/.test(appFace)
  && !/new\s+Function\b/.test(appFace)
  && !/createElement\s*\(\s*["']script["']\s*\)/.test(appFace)
  && !/onclick\s*=/i.test(appFace)
  && !/https?:\/\//.test(appFace));
t("渲染器调用 loadFaceState/applyAction/saveFaceState/normalizeFace/initialState",
  ["loadFaceState(", "applyAction(", "saveFaceState(", "normalizeFace(", "initialState("]
    .every(k => appFace.includes(k)));
t("渲染器按钮 type=button、有关闭按钮/Esc/遮罩关闭、局部 replaceChild 重渲染",
  /\.type\s*=\s*"button"/.test(appFace)
  && appFace.includes("aria-label") && appFace.includes("关闭交互面")
  && appFace.includes('"Escape"') && appFace.includes("ev.target === overlay")
  && appFace.includes("replaceChild")
  && appFace.includes("addEventListener"));
t("style.css 有 tface 样式且 z-index 高于面板（--z-modal + 10）",
  css.includes(".tface-overlay") && css.includes("calc(var(--z-modal) + 10)")
  && css.includes(".tface-tab.on") && css.includes(".tface-option.on")
  && css.includes(".tface-reveal-body") && css.includes(".tface-choice-text"));

/* ---- 轻量假 DOM，真实驱动渲染器验证「交互后必须变」+ 持久化 ---- */
function makeDom() {
  class El {
    constructor(tag) {
      this.tagName = String(tag).toUpperCase();
      this.className = "";
      this.textContent = "";
      this.children = [];
      this.parentNode = null;
      this.attrs = {};
      this.listeners = {};
      this.id = "";
      this.type = "";
      this.disabled = false;
      this.checked = false;
      this.value = "";
    }
    get firstChild() { return this.children[0] || null; }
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
    replaceChild(n, o) {
      const i = this.children.indexOf(o);
      if (i < 0) return o;
      if (n.parentNode) n.parentNode.removeChild(n);
      this.children[i] = n;
      n.parentNode = this;
      o.parentNode = null;
      return o;
    }
    setAttribute(k, v) { this.attrs[k] = String(v); }
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; }
    removeAttribute(k) { delete this.attrs[k]; }
    addEventListener(type, fn) {
      (this.listeners[type] = this.listeners[type] || []).push(fn);
    }
    removeEventListener(type, fn) {
      const a = this.listeners[type] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    }
    dispatch(type, ev) {
      const e = ev || {target: this};
      (this.listeners[type] || []).slice().forEach(fn => fn(e));
    }
    click() { this.dispatch("click", {target: this}); }
    get classList() {
      const self = this;
      const list = () => String(self.className || "").split(/\s+/).filter(Boolean);
      return {
        add(cls) { const a = list(); if (a.indexOf(cls) < 0) a.push(cls); self.className = a.join(" "); },
        remove(cls) { self.className = list().filter(x => x !== cls).join(" "); },
        contains(cls) { return list().indexOf(cls) >= 0; },
        toggle(cls, on) { on ? this.add(cls) : this.remove(cls); }
      };
    }
  }
  const docListeners = {};
  const doc = {
    body: new El("body"),
    documentElement: new El("html"),
    createElement(tag) { return new El(tag); },
    addEventListener(type, fn) { (docListeners[type] = docListeners[type] || []).push(fn); },
    removeEventListener(type, fn) {
      const a = docListeners[type] || [];
      const i = a.indexOf(fn);
      if (i >= 0) a.splice(i, 1);
    },
    dispatchKey(key) {
      (docListeners.keydown || []).slice().forEach(fn => fn({key: key}));
    },
    _listenerCount(type) { return (docListeners[type] || []).length; }
  };
  return {El, doc};
}
function findAll(root, pred, acc) {
  acc = acc || [];
  if (!root) return acc;
  if (pred(root)) acc.push(root);
  for (const c of root.children || []) findAll(c, pred, acc);
  return acc;
}
function byClass(root, cls) {
  return findAll(root, el => String(el.className || "").split(/\s+/).includes(cls));
}
function textOf(el) {
  let s = el.textContent || "";
  for (const c of el.children || []) s += "\n" + textOf(c);
  return s;
}

(async () => {
  const {doc} = makeDom();
  const savedCalls = { apply: 0, save: 0 };
  const Fspy = Object.create(F);
  Fspy.applyAction = function(state, face, action) {
    savedCalls.apply++;
    return F.applyAction(state, face, action);
  };
  Fspy.saveFaceState = function(a, b, c) {
    savedCalls.save++;
    return F.saveFaceState(a, b, c);
  };
  const ctx = {
    console, document: doc, RP_THEATER_FACE: Fspy, localStorage: store,
    setTimeout, clearTimeout
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(appFace, ctx, {filename: "app_theater_face.js"});
  t("app_theater_face 载入后导出 globalThis.TheaterFaceUI.open",
    !!ctx.TheaterFaceUI && typeof ctx.TheaterFaceUI.open === "function"
    && typeof ctx.TheaterFaceUI.close === "function");

  const scope = "nd_rp_theater_v1::wire::甲";
  const overlay = ctx.TheaterFaceUI.open({face: faceObj, scope, pieceId: "T1", title: "测试小剧场"});
  t("open 创建 .tface-overlay 模态并挂到 body，标题走 textContent",
    !!overlay && overlay.className.includes("tface-overlay")
    && doc.body.children.includes(overlay)
    && byClass(overlay, "tface-title")[0].textContent === "测试小剧场");
  const body0 = byClass(overlay, "tface-body")[0];
  t("text 段落直接 textContent 渲染（<script> 只作文字）",
    byClass(body0, "tface-text").some(el => el.textContent === "正文段落"));
  t("tabs 初始显示第 0 页且标签高亮、aria-selected 正确",
    byClass(body0, "tface-tab").length === 2
    && byClass(body0, "tface-tab")[0].classList.contains("on")
    && byClass(body0, "tface-tab")[0].getAttribute("aria-selected") === "true"
    && textOf(body0).includes("甲页")
    && !textOf(body0).includes("乙页"));

  // tab 切换
  byClass(body0, "tface-tab")[1].click();
  const body1 = byClass(overlay, "tface-body")[0];
  t("点击 tab 后 DOM 可见变化：第 2 页高亮/内容切换，applyAction+saveFaceState 被调用",
    savedCalls.apply >= 1 && savedCalls.save >= 1
    && byClass(body1, "tface-tab")[1].classList.contains("on")
    && byClass(body1, "tface-tab")[1].getAttribute("aria-selected") === "true"
    && !byClass(body1, "tface-tab")[0].classList.contains("on")
    && textOf(body1).includes("乙页")
    && !textOf(body1).includes("甲页"));

  // reveal 展开/收起（顶部）
  const findRevealBtn = (root) => byClass(root, "tface-reveal-btn")
    .find(b => b.textContent.includes("顶部"));
  t("reveal 初始为收起（按钮文案带 ▸、无隐藏正文）",
    !!findRevealBtn(body1)
    && findRevealBtn(body1).textContent.startsWith("▸ ")
    && !textOf(body1).includes("顶部隐藏"));
  findRevealBtn(body1).click();
  const body2 = byClass(overlay, "tface-body")[0];
  const revealBtn2 = findRevealBtn(body2);
  t("点击 reveal 后可见变化：文案变 ▾、aria-expanded=true、隐藏正文出现",
    revealBtn2.textContent.startsWith("▾ ")
    && revealBtn2.classList.contains("on")
    && revealBtn2.getAttribute("aria-expanded") === "true"
    && textOf(body2).includes("顶部隐藏"));
  revealBtn2.click();
  const body3 = byClass(overlay, "tface-body")[0];
  t("再次点击 reveal 收起且可见变化",
    findRevealBtn(body3).textContent.startsWith("▸ ")
    && findRevealBtn(body3).getAttribute("aria-expanded") === "false"
    && !textOf(body3).includes("顶部隐藏"));

  // choice 选中与切换（顶层最后一个 choice 的按钮是 "A"/"B"）
  const findChoiceOpts = (root) => byClass(root, "tface-option")
    .filter(b => /^[✓ ]?\s*[AB]$/.test(b.textContent.trim()));
  t("choice 初始无选中（aria-pressed=false、无结果文本）",
    findChoiceOpts(body3).length === 2
    && findChoiceOpts(body3).every(b => b.getAttribute("aria-pressed") === "false")
    && !textOf(body3).includes("A 文") && !textOf(body3).includes("B 文"));
  findChoiceOpts(body3)[1].click();
  const body4 = byClass(overlay, "tface-body")[0];
  t("点击 choice 选中后可见变化：选中标记 ✓/on、aria-pressed、显示对应 text",
    findChoiceOpts(body4)[1].classList.contains("on")
    && findChoiceOpts(body4)[1].classList.contains("selected")
    && findChoiceOpts(body4)[1].textContent.includes("✓")
    && findChoiceOpts(body4)[1].getAttribute("aria-pressed") === "true"
    && textOf(body4).includes("B 文")
    && !textOf(body4).includes("A 文"));
  findChoiceOpts(body4)[0].click();
  const body5 = byClass(overlay, "tface-body")[0];
  t("切换 choice 选项后只有新选项选中并切换 text",
    findChoiceOpts(body5)[0].classList.contains("on")
    && !findChoiceOpts(body5)[1].classList.contains("on")
    && findChoiceOpts(body5)[0].textContent.includes("✓")
    && textOf(body5).includes("A 文")
    && !textOf(body5).includes("B 文"));

  // 状态已持久化：检查 storage
  const savedRaw = JSON.parse(store.getItem(F.faceStateKey(scope, "T1")) || "{}");
  t("交互后状态写入 faceStateKey（tab=1 / reveal 回到 false / choice=0）",
    !!savedRaw && savedRaw.tabs && savedRaw.tabs["1"] === 1
    && savedRaw.revealed && savedRaw.revealed["2"] === false
    && savedRaw.selected && savedRaw.selected["3"] === 0);

  // 切回 tab0 并操作 tabs 内 reveal
  byClass(body5, "tface-tab")[0].click();
  const body6 = byClass(overlay, "tface-body")[0];
  const innerReveal = byClass(body6, "tface-reveal-btn").find(b => b.textContent.includes("线索"));
  t("tabs 内 reveal 可展开（路径 1.1）",
    !!innerReveal && !textOf(body6).includes("隐藏线索"));
  innerReveal.click();
  const body7 = byClass(overlay, "tface-body")[0];
  t("tabs 内 reveal 点击后显示正文且状态持久化",
    byClass(body7, "tface-reveal-btn").find(b => b.textContent.includes("线索")).textContent.startsWith("▾ ")
    && textOf(body7).includes("隐藏线索")
    && JSON.parse(store.getItem(F.faceStateKey(scope, "T1"))).revealed["1.1"] === true);

  // 关闭再开：状态从 loadFaceState 恢复
  byClass(overlay, "tface-close")[0].click();
  t("关闭按钮移除模态并解绑 keydown 监听",
    !doc.body.children.includes(overlay) && doc._listenerCount("keydown") === 0);
  const overlay2 = ctx.TheaterFaceUI.open({face: faceObj, scope, pieceId: "T1", title: "测试小剧场"});
  const bodyR = byClass(overlay2, "tface-body")[0];
  t("重新打开恢复持久化状态（tab=0 内 reveal 展开 / choice A 选中）",
    byClass(bodyR, "tface-tab")[0].classList.contains("on")
    && textOf(bodyR).includes("隐藏线索")
    && byClass(bodyR, "tface-option").find(b => b.textContent.trim() === "✓ A").classList.contains("on")
    && textOf(bodyR).includes("A 文"));

  // Esc 关闭
  doc.dispatchKey("Escape");
  t("Esc 关闭模态并解绑监听",
    !doc.body.children.includes(overlay2) && doc._listenerCount("keydown") === 0);

  // 点遮罩关闭
  const overlay3 = ctx.TheaterFaceUI.open({face: faceObj, scope, pieceId: "T1", title: "测试小剧场"});
  overlay3.dispatch("click", {target: overlay3});
  t("点遮罩关闭模态", !doc.body.children.includes(overlay3) && doc._listenerCount("keydown") === 0);

  // 点内部不关闭
  const overlay4 = ctx.TheaterFaceUI.open({face: faceObj, scope, pieceId: "T1", title: "测试小剧场"});
  const box4 = byClass(overlay4, "tface-box")[0];
  overlay4.dispatch("click", {target: box4});
  t("点模态内部不误关闭", doc.body.children.includes(overlay4));
  ctx.TheaterFaceUI.close();

  // face=null 空态不崩
  let nullErr = null;
  let overlayNull = null;
  try { overlayNull = ctx.TheaterFaceUI.open({face: null, scope: "sNull", pieceId: "T0", title: "空"}); }
  catch (e) { nullErr = e; }
  t("face 为 null 时显示空态不崩",
    !nullErr && !!overlayNull
    && byClass(overlayNull, "tface-empty").length === 1
    && byClass(overlayNull, "tface-empty")[0].textContent.includes("暂无可显示内容"));
  ctx.TheaterFaceUI.close();

  // XSS：schema 文本含脚本标签仍只是 textContent
  const xssFace = {version: 1, title: "<img src=x onerror=alert(1)>", blocks: [
    {type: "text", text: "<script>alert(1)</script>"},
    {type: "choice", options: [{label: "<b>标签</b>", text: "<img src=x onerror=1>"}]}
  ]};
  const overlayX = ctx.TheaterFaceUI.open({face: xssFace, scope: "sXss", pieceId: "T1", title: "xss"});
  const bodyX = byClass(overlayX, "tface-body")[0];
  const optX = byClass(bodyX, "tface-option")[0];
  const labelOk = optX.textContent === "<b>标签</b>";
  optX.click();
  const bodyX2 = byClass(overlayX, "tface-body")[0];
  const imgTextEl = byClass(bodyX2, "tface-text").find(el => el.textContent.includes("<img"));
  t("schema 里的 HTML/脚本字符串仅作为 textContent，不生成子元素",
    byClass(bodyX2, "tface-text").some(el => el.textContent === "<script>alert(1)</script>")
    && labelOk && !!imgTextEl && imgTextEl.textContent === "<img src=x onerror=1>"
    && imgTextEl.children.length === 0);
  ctx.TheaterFaceUI.close();

  /* ================= 5. 既有测试仍过 / XSS 基线不增长 ================= */
  function runTest(file) {
    const r = spawnSync(process.execPath, [path.join(__dirname, file)], {cwd: ROOT, encoding: "utf8"});
    return {ok: r.status === 0, out: String(r.stdout || "") + String(r.stderr || "")};
  }
  const xss = runTest("test_xss_guard.js");
  t("test_xss_guard 基线不增长（pass, 0 fail）",
    xss.ok && /xss_guard:\s*\d+\s+pass,\s*0\s+fail/.test(xss.out), xss.out.slice(-200));
  const theaterRun = runTest("test_theater.js");
  t("test_theater 仍通过（0 fail）",
    theaterRun.ok && /theater:\s*\d+\s+pass,\s*0\s+fail/.test(theaterRun.out), theaterRun.out.slice(-200));
  const candRun = runTest("test_theater_cand_wire.js");
  t("test_theater_cand_wire 仍通过（0 fail）",
    candRun.ok && /theater_cand_wire:\s*\d+\s+pass,\s*0\s+fail/.test(candRun.out), candRun.out.slice(-200));

  if (prevLS === undefined) delete globalThis.localStorage;
  else globalThis.localStorage = prevLS;

  console.log(`theater_face_wire: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log("FAIL: harness crashed :: " + (e && e.stack || e));
  console.log(`theater_face_wire: ${pass} pass, ${fail + 1} fail`);
  process.exit(1);
});
