/* RP_SELFCHECK separate 强规范开关回归：strong 默认关闭零变化、开启后 separate 自检/复盘
 * 请求与注入文本包含强规范要求、旧配置缺省 false、档案页开关读写与运行时桥接。
 * 纯 Node + VM，不联网、零依赖。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

function mkCtx(files) {
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    JSON, Math, Date, parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {},
    localStorage
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, { filename: f }));
  return { ctx, store };
}

const SC_PATH = path.join(WWW, "rp", "selfcheck.js");
const PROMPT_PATH = path.join(WWW, "rp", "prompt.js");
const PRESET_PATH = path.join(WWW, "rp", "preset.js");
const AC_PATH = path.join(WWW, "js", "app_character.js");

const baseEnv = mkCtx([SC_PATH, PROMPT_PATH, PRESET_PATH]);
const P0 = vm.runInContext("RP_PROMPT", baseEnv.ctx);
const SC = vm.runInContext("RP_SELFCHECK", baseEnv.ctx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", baseEnv.ctx);
const defPreset = P0.normalizeCfg(null).preset;
const qs = SC.resolveQuestions([defPreset], "imported::阿茶");
const STRONG_WORDS = /强规范/;

/* ---------- 1. strong 默认关闭：旧配置/省略参数逐字零变化 ---------- */
t("normalizePreset 旧配置缺省不含 strong 字段",
  !Object.prototype.hasOwnProperty.call(SC.normalizePreset(defPreset), "strong"));
t("normalizePreset 保留显式 strong 布尔",
  SC.normalizePreset(Object.assign({}, defPreset, {strong: true})).strong === true
  && SC.normalizePreset(Object.assign({}, defPreset, {strong: false})).strong === false);
t("resolveQuestions 旧预设无强规范标记且返回结构不变",
  (() => {
    const list = SC.resolveQuestions([defPreset], "imported::阿茶");
    return list.__selfcheckStrong === undefined
      && JSON.stringify(list) === JSON.stringify(SC.resolveQuestions([defPreset], ""));
  })());

const reviewOut = "<thinking>隐藏</thinking><content>上一轮正文</content>";
const reviewDefault = SC.buildReviewRequest(
  [{ id: "q1", answer: "旧答", evidence: "旧据" }], reviewOut, { contentOnly: true });
const reviewFalse = SC.buildReviewRequest(
  [{ id: "q1", answer: "旧答", evidence: "旧据" }], reviewOut, { contentOnly: true, strong: false });
const reviewInvalid = SC.buildReviewRequest(
  [{ id: "q1", answer: "旧答", evidence: "旧据" }], reviewOut, { contentOnly: true, strong: "true" });
t("buildReviewRequest 缺省/strong:false/非布尔值均逐字一致且无强规范文本",
  typeof reviewDefault === "string" && reviewDefault.indexOf("【上一轮复盘】") === 0
  && reviewDefault === reviewFalse && reviewDefault === reviewInvalid
  && !STRONG_WORDS.test(reviewDefault));

const reviewTrue = SC.buildReviewRequest(
  [{ id: "q1", answer: "旧答", evidence: "旧据" }], reviewOut, { contentOnly: true, strong: true });
t("buildReviewRequest strong:true 追加 fail/restricted 可执行修正方向要求",
  reviewTrue !== reviewDefault
  && reviewTrue.indexOf(reviewDefault) >= 0
  && /强规范/.test(reviewTrue) && /fail\/restricted/.test(reviewTrue)
  && /可执行/.test(reviewTrue) && /修正方向/.test(reviewTrue)
  && /下一轮修复方向/.test(reviewTrue) && /<suggestion>/.test(reviewTrue));

const separateDefault = SC.buildSeparateMessages(qs, { scene: "书房", step: 2 });
const separateFalse = SC.buildSeparateMessages(qs, { scene: "书房", step: 2, strong: false });
const separateInvalid = SC.buildSeparateMessages(qs, { scene: "书房", step: 2, strong: "true" });
t("buildSeparateMessages strong 缺省/false/非布尔值逐字一致且无强规范文本",
  separateDefault.length === 2
  && JSON.stringify(separateDefault) === JSON.stringify(separateFalse)
  && JSON.stringify(separateDefault) === JSON.stringify(separateInvalid)
  && !STRONG_WORDS.test(separateDefault[0].content)
  && !STRONG_WORDS.test(separateDefault[1].content));

const separateTrue = SC.buildSeparateMessages(qs, { scene: "书房", step: 2, strong: true });
t("buildSeparateMessages strong:true 追加自检强规范要求且不泄漏 strong 上下文键",
  separateTrue[0].content !== separateDefault[0].content
  && separateTrue[0].content.indexOf(separateDefault[0].content) >= 0
  && /强规范/.test(separateTrue[0].content) && /fail\/restricted/.test(separateTrue[0].content)
  && /可执行/.test(separateTrue[0].content) && /修正方向/.test(separateTrue[0].content)
  && /下一轮修复方向/.test(separateTrue[0].content) && /<answer>/.test(separateTrue[0].content)
  && separateTrue[1].content.indexOf('"strong"') < 0
  && separateTrue[1].content.indexOf("书房") >= 0);

const separateThirdOpts = SC.buildSeparateMessages(qs, { scene: "书房" }, { strong: true });
t("buildSeparateMessages 也接受第三参数 opts.strong:true",
  /强规范/.test(separateThirdOpts[0].content));

/* ---------- 2. 复盘/修复方向 + strong：保留原流程并增加强规范 ---------- */
const reviewCtx = { cardName: "阿茶", reviewRequest: "REVIEW_REQ_SENTINEL：请复盘上一轮",
  repairDirectives: ["先补格式再推进", "先补格式再推进", "情绪降温"] };
const rvDefault = SC.buildSeparateMessages(qs, reviewCtx);
const rvStrong = SC.buildSeparateMessages(qs, Object.assign({}, reviewCtx, {strong: true}));
t("复盘+修复方向默认路径不变",
  rvDefault[0].content.indexOf("强规范") < 0
  && rvDefault[1].content.indexOf("1. 先补格式再推进") >= 0
  && rvDefault[1].content.indexOf("2. 情绪降温") >= 0);
t("复盘+修复方向 strong:true 同时包含自检与复盘强规范且保留去重修复方向",
  rvStrong[0].content.indexOf(rvDefault[0].content) >= 0
  && (rvStrong[0].content.match(/强规范/g) || []).length >= 2
  && /fail\/restricted/.test(rvStrong[0].content)
  && /<suggestion>/.test(rvStrong[0].content)
  && /下一轮修复方向/.test(rvStrong[0].content)
  && rvStrong[0].content.indexOf("<rp_previous_review>") < rvStrong[0].content.indexOf("<rp_check>")
  && rvStrong[1].content.indexOf("REVIEW_REQ_SENTINEL") >= 0
  && rvStrong[1].content.indexOf("1. 先补格式再推进") >= 0
  && rvStrong[1].content.indexOf("2. 情绪降温") >= 0
  && rvStrong[1].content.indexOf("3. ") < 0);

const presetStrongQs = SC.resolveQuestions(
  [Object.assign({}, defPreset, {strong: true})], "imported::阿茶");
t("resolveQuestions 读取预设 strong 标记为非枚举并驱动 separate 强规范",
  presetStrongQs.__selfcheckStrong === true
  && Object.keys(presetStrongQs).indexOf("__selfcheckStrong") < 0
  && /强规范/.test(SC.buildSeparateMessages(presetStrongQs, {scene: "书房"})[0].content));

/* ---------- 3. 注入文本：默认逐字兼容、strong 追加要求 ---------- */
const injItems = [
  { id: "q1", answer: "只依据已知信息", evidence: "前文只提到茶馆" },
  { id: "q2", answer: "情绪有铺垫" }
];
const expectedInj = P0.buildSeparateInjection(injItems);
const scInjDefault = SC.buildSeparateInjection(injItems);
const scInjFalse = SC.buildSeparateInjection(injItems, {strong: false});
const scInjStrong = SC.buildSeparateInjection(injItems, {strong: true});
t("buildSeparateInjection 默认输出与既有注入逐字一致且无强规范",
  typeof SC.buildSeparateInjection === "function"
  && scInjDefault === expectedInj && scInjFalse === expectedInj
  && !STRONG_WORDS.test(scInjDefault));
t("buildSeparateInjection strong:true 追加强规范要求且保留题号/答案/依据",
  scInjStrong.indexOf(expectedInj) === 0
  && /强规范/.test(scInjStrong) && /fail\/restricted/.test(scInjStrong)
  && /修正方向/.test(scInjStrong) && /下一轮修复方向/.test(scInjStrong)
  && scInjStrong.indexOf("[q1] 只依据已知信息") >= 0
  && scInjStrong.indexOf("依据：前文只提到茶馆") >= 0);
t("buildSeparateInjection strong 空输入/空答案仍返回空串",
  SC.buildSeparateInjection([], {strong: true}) === ""
  && SC.buildSeparateInjection([{id: "q1", answer: ""}], {strong: true}) === "");

/* ---------- 4. 旧配置迁移与 app_character selfcheckNormalizeCfg ---------- */
const acSrc = fs.readFileSync(AC_PATH, "utf8");
const acNormStart = acSrc.indexOf("function selfcheckDefaultPreset(){");
const acNormEnd = acSrc.indexOf("function selfcheckLoadCfg(){", acNormStart);
const acNormCode = acSrc.slice(acNormStart, acNormEnd);
const acCtx = mkCtx([]).ctx;
acCtx.RP_SELFCHECK = SC;
vm.runInContext(acNormCode, acCtx, { filename: "app_character.selfcheck.strong.js" });
const acNormalize = acCtx.selfcheckNormalizeCfg;
t("app selfcheckNormalizeCfg 旧配置/损坏/非法 strong 缺省 false",
  acNormalize(null).strong === false
  && acNormalize("{broken").strong === false
  && acNormalize({mode: "separate", preset: defPreset}).strong === false
  && acNormalize({mode: "separate", preset: defPreset, strong: "true"}).strong === false
  && acNormalize({mode: "separate", preset: defPreset, strong: 1}).strong === false
  && acNormalize({mode: "separate", preset: defPreset, strong: {}}).strong === false);
t("app selfcheckNormalizeCfg 旧配置不新增 preset.strong 字段",
  !Object.prototype.hasOwnProperty.call(
    acNormalize({mode: "separate", preset: defPreset}).preset, "strong"));
t("app selfcheckNormalizeCfg strong:true 顶层与预设同步且可经 prompt 配置读回",
  (() => {
    const cfg = acNormalize({mode: "separate", preset: defPreset, strong: true});
    const rawStore = new Map();
    const pEnv = mkCtx([SC_PATH, PROMPT_PATH, PRESET_PATH]);
    pEnv.store.set("nd_rp_selfcheck_cfg_v1", JSON.stringify(cfg));
    const P = vm.runInContext("RP_PROMPT", pEnv.ctx);
    const SC2 = vm.runInContext("RP_SELFCHECK", pEnv.ctx);
    const loaded = P.loadSelfcheckCfg();
    const resolved = SC2.resolveQuestions([loaded.preset], "imported::阿茶");
    return cfg.strong === true && cfg.preset.strong === true
      && loaded.mode === "separate" && loaded.preset.strong === true
      && resolved.__selfcheckStrong === true;
  })());

/* ---------- 5. 档案页 UI：强规范复选框渲染/读写/事件/无内联事件 ---------- */
const archiveStart = acSrc.indexOf("/* 1h. 2026-12-18 写作自检");
const archiveEnd = acSrc.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = acSrc.slice(archiveStart, archiveEnd);
t("档案页含强规范复选框与说明且无内联 onclick/裸插值",
  archiveBlock.indexOf('id="selfcheckStrong"') >= 0
  && /开启强规范/.test(archiveBlock) && /fail\/restricted/.test(archiveBlock)
  && /仅独立调用模式生效/.test(archiveBlock)
  && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(archiveBlock));
t("面板绑定 strong 复选框 change 事件与刷新/收集逻辑",
  /strongEl\.addEventListener\("change", saveFromForm\)/.test(acSrc)
  && /strongEl\.checked = cfg\.strong === true/.test(acSrc)
  && /const strong = !!\(strongEl && strongEl\.checked === true\)/.test(acSrc)
  && /强规范：/.test(acSrc));

const panelStart = acSrc.indexOf("/* ============ 写作自检");
const panelEnd = acSrc.indexOf("/* ============ 段评配置", panelStart);
const panelFuncs = acSrc.slice(acNormStart, panelEnd);
const uiEnv = mkCtx([]);
const appStore = new Map();
const els = {};
function mkEl(id) {
  const el = {
    id, value: "", checked: false, disabled: false, innerHTML: "", textContent: "",
    handlers: {},
    addEventListener(ev, fn) { (this.handlers[ev] = this.handlers[ev] || []).push(fn); },
    querySelectorAll() { return []; }
  };
  els[id] = el;
  return el;
}
["selfcheckMode", "selfcheckReview", "selfcheckReviewContentOnly", "selfcheckStrong",
  "selfcheckMeta", "selfcheckList", "selfcheckLast", "selfcheckSave", "selfcheckMsg"
].forEach(mkEl);
const appCtx = uiEnv.ctx;
appCtx.localStorage = {
  getItem: k => appStore.has(k) ? appStore.get(k) : null,
  setItem: (k, v) => { appStore.set(k, String(v)); },
  removeItem: k => { appStore.delete(k); }
};
appCtx.document = { getElementById: id => els[id] || null };
appCtx.esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const uiSCEnv = mkCtx([SC_PATH]);
appCtx.RP_SELFCHECK = vm.runInContext("RP_SELFCHECK", uiSCEnv.ctx);
vm.createContext(appCtx);
vm.runInContext(panelFuncs, appCtx, { filename: "app_character.selfcheck.strong.ui.js" });

appStore.set("nd_rp_selfcheck_cfg_v1", JSON.stringify({
  mode: "separate", preset: defPreset, review: true, reviewContentOnly: false, updatedAt: ""
}));
appCtx.selfcheckPanelBind();
t("旧配置回填 strong 复选框为 false 且 meta 显示强规范关闭",
  els.selfcheckStrong.checked === false
  && els.selfcheckMeta.textContent.indexOf("强规范：关闭") >= 0);

els.selfcheckStrong.checked = true;
const strongChange = (els.selfcheckStrong.handlers.change || [])[0];
if (typeof strongChange === "function") strongChange();
const savedOn = JSON.parse(appStore.get("nd_rp_selfcheck_cfg_v1") || "null");
t("勾选强规范保存到既有配置键：strong=true 且 preset.strong=true 可回读",
  typeof strongChange === "function"
  && savedOn && savedOn.mode === "separate" && savedOn.strong === true
  && savedOn.preset && savedOn.preset.strong === true
  && appCtx.selfcheckLoadCfg().strong === true
  && els.selfcheckMeta.textContent.indexOf("强规范：开启") >= 0);

els.selfcheckStrong.checked = false;
if (typeof strongChange === "function") strongChange();
const savedOff = JSON.parse(appStore.get("nd_rp_selfcheck_cfg_v1") || "null");
t("取消强规范保存后 strong=false、旧行为零残留且回填关闭",
  savedOff && savedOff.strong === false
  && !(savedOff.preset && Object.prototype.hasOwnProperty.call(savedOff.preset, "strong"))
  && appCtx.selfcheckLoadCfg().strong === false
  && els.selfcheckStrong.checked === false);

/* ---------- 6. 运行时桥：strong=false 委托旧实现，strong=true 传入请求与注入 ---------- */
const bridgeEnv = mkCtx([SC_PATH, PROMPT_PATH, PRESET_PATH]);
const BP = vm.runInContext("RP_PROMPT", bridgeEnv.ctx);
const BSC = vm.runInContext("RP_SELFCHECK", bridgeEnv.ctx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", bridgeEnv.ctx);
vm.runInContext(panelFuncs, bridgeEnv.ctx, { filename: "app_character.selfcheck.strong.bridge.js" });
const baseMsgsText = JSON.stringify(SC.buildSeparateMessages(qs, {scene: "书房"}));
const baseInjText = P0.buildSeparateInjection(injItems);
const baseReviewText = SC.buildReviewRequest(
  [{id: "q1", answer: "旧答", evidence: "旧据"}], reviewOut, {contentOnly: true});

bridgeEnv.store.set("nd_rp_selfcheck_cfg_v1", JSON.stringify({
  mode: "separate", preset: defPreset, strong: false, updatedAt: ""
}));
t("运行时桥 strong=false 时请求/复盘/注入均与旧实现逐字一致",
  JSON.stringify(BSC.buildSeparateMessages(qs, {scene: "书房"})) === baseMsgsText
  && BP.buildSeparateInjection(injItems) === baseInjText
  && BSC.buildReviewRequest(
    [{id: "q1", answer: "旧答", evidence: "旧据"}], reviewOut, {contentOnly: true})
    === baseReviewText);

bridgeEnv.store.set("nd_rp_selfcheck_cfg_v1", JSON.stringify({
  mode: "separate", preset: defPreset, strong: true, updatedAt: ""
}));
t("运行时桥 strong=true（配置顶层）时 separate 请求与复盘请求含强规范",
  /强规范/.test(BSC.buildSeparateMessages(qs, {scene: "书房"})[0].content)
  && /强规范/.test(BSC.buildReviewRequest(
    [{id: "q1", answer: "旧答", evidence: "旧据"}], reviewOut, {contentOnly: true})));
t("运行时桥 strong=true 时 RP_PROMPT 注入文本追加强规范且保留原注入",
  (() => {
    const out = BP.buildSeparateInjection(injItems);
    return out.indexOf(baseInjText) === 0 && /强规范/.test(out)
      && /fail\/restricted/.test(out) && /修正方向/.test(out);
  })());

console.log(`selfcheck_strong: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
