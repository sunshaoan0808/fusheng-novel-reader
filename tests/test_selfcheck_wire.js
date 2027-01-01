/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_SELFCHECK 写作前自检接线回归：脚本加载顺序/上限、配置默认关闭、
 * prompt 注入（off/inline/无题/蓝图关闭/ST 路径）、响应剥离与 last 状态、
 * 档案页「写作自检」面板静态接线与转义/无内联事件。纯 Node + VM，不联网。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

const html = fs.readFileSync("www/index.html", "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/selfcheck.js", scripts.includes("rp/selfcheck.js"));
t("rp/selfcheck.js 紧跟 rp/calendar.js",
  scripts.includes("rp/calendar.js")
  && scripts.indexOf("rp/selfcheck.js") === scripts.indexOf("rp/calendar.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（+rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js / +rp/bgm.js +js/app_bgm.js / +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js +js/app_theater_light.js / +rp/worldtick.js）", scripts.length <= 236);
const p1 = fs.readFileSync("tests/test_p1_media.js", "utf8");
const pf6 = fs.readFileSync("tests/test_pf6_lazy_groups.js", "utf8");
const calTest = fs.readFileSync("tests/test_calendar_wire.js", "utf8");
t("test_p1_media 脚本上限同步 236 且注明 +rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js",
  p1.includes("<= 236") && p1.includes("+rp/selfcheck.js") && p1.includes("+rp/lines.js") && p1.includes("+rp/blobstore.js") && p1.includes("+rp/imgstore.js") && p1.includes("+rp/space.js") && p1.includes("+rp/theater.js") && p1.includes("+rp/events.js") && p1.includes("+rp/darklines.js") && p1.includes("+rp/imglook.js"));
t("test_pf6_lazy_groups 脚本上限同步 236 且注明 +rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js",
  pf6.includes("<= 236") && pf6.includes("+rp/selfcheck.js") && pf6.includes("+rp/lines.js") && pf6.includes("+rp/blobstore.js") && pf6.includes("+rp/imgstore.js") && pf6.includes("+rp/space.js") && pf6.includes("+rp/theater.js") && pf6.includes("+rp/events.js") && pf6.includes("+rp/darklines.js") && pf6.includes("+rp/imglook.js"));
t("test_calendar_wire 脚本上限同步 236", calTest.includes("<= 236"));

function mkCtx(files){
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = { console: {log(){}, warn(){}, error(){}, info(){}}, JSON, Math, Date,
    parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
    localStorage };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f}));
  return { ctx, store };
}

const P_CTX_FILES = ["www/rp/selfcheck.js", "www/rp/prompt.js", "www/rp/preset.js"];
const { ctx, store } = mkCtx(P_CTX_FILES);
const P = vm.runInContext("RP_PROMPT", ctx);
const SC = vm.runInContext("RP_SELFCHECK", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);

/* ---------- 1. 配置默认 off / normalizeCfg 损坏回落 ---------- */
const cfgMissing = P.loadSelfcheckCfg();
t("缺失配置默认 mode=off", cfgMissing && cfgMissing.mode === "off");
t("缺失配置 preset 为默认通用六题",
  cfgMissing && cfgMissing.preset && cfgMissing.preset.questions
  && cfgMissing.preset.questions.length === 6
  && cfgMissing.preset.name === SC.defaultGeneralPreset().name);
t("normalizeCfg 空值回落 off + 默认题",
  P.normalizeCfg(null).mode === "off"
  && P.normalizeCfg(null).preset.questions.length === 6);
t("normalizeCfg 损坏字符串/非法 mode/preset 回落 off + 默认题",
  P.normalizeCfg("{not json").mode === "off"
  && P.normalizeCfg("{not json").preset.questions.length === 6
  && P.normalizeCfg({mode: "weird", preset: "bad"}).mode === "off"
  && P.normalizeCfg({mode: "weird", preset: "bad"}).preset.questions.length === 6
  && P.normalizeCfg({mode: "inline", preset: "bad"}).mode === "off"
  && P.normalizeCfg({mode: "inline", preset: "bad"}).preset.questions.length === 6);
store.set("nd_rp_selfcheck_cfg_v1", "{broken");
const cfgBrokenStore = P.loadSelfcheckCfg();
t("localStorage 中损坏 JSON 也回落 off + 默认题",
  cfgBrokenStore.mode === "off" && cfgBrokenStore.preset.questions.length === 6);
store.delete("nd_rp_selfcheck_cfg_v1");

/* ---------- 2. 蓝图与预设顺序 ---------- */
t("BP_DISABLEABLE 含 selfcheck", P.blueprintKinds.includes("selfcheck"));
t("四套预设都含 selfcheck(3.2) 且排在 rules_before(3.5) 之前",
  ["classic", "lite", "immers", "narr"].every(k => {
    const o = P.PRESETS[k] && P.PRESETS[k].order;
    return o && o.selfcheck === 3.2 && o.rules_before === 3.5
      && o.selfcheck < o.rules_before && o.selfcheck < o.identity;
  }));

/* ---------- 3. off 模式：prompt 零变化、无 selfcheck 段 ---------- */
const bOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("off 模式 preview 不含自检段",
  bOff.preview.indexOf("【写作前自检】") < 0 && bOff.preview.indexOf("rp_check") < 0);
t("off 模式无 segTokens.selfcheck", !bOff.stats.segTokens.selfcheck);

/* ---------- 4. inline 模式：注入 buildInlinePrompt 约束与题号 ---------- */
const defPreset = P.normalizeCfg(null).preset;
P.saveSelfcheckCfg({mode: "inline", preset: defPreset, updatedAt: ""});
const cfgInline = P.loadSelfcheckCfg();
t("保存 inline 配置可读回", cfgInline.mode === "inline" && cfgInline.preset.questions.length === 6);
const inlineQs = SC.resolveQuestions([cfgInline.preset], "imported::阿茶");
const expectedInline = SC.buildInlinePrompt(inlineQs);
const bIn = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("inline 模式 preview 含自检段与 buildInlinePrompt 输出",
  bIn.preview.indexOf("【写作前自检】") >= 0 && expectedInline.length > 0
  && bIn.preview.indexOf(expectedInline) >= 0);
t("inline 注入含默认六题题号 q1-q6",
  ["q1", "q2", "q3", "q4", "q5", "q6"].every(id => bIn.preview.includes("id=\"" + id + "\"")));
t("inline 注入明确既有 thinking 先闭合、块在正文前、不要求新增内部推理",
  bIn.preview.indexOf("先正常闭合") >= 0
  && bIn.preview.indexOf("正文之前") >= 0
  && bIn.preview.indexOf("不要求新增内部推理") >= 0
  && bIn.preview.indexOf("<rp_check>") >= 0);
t("inline 模式计入 segTokens.selfcheck", (bIn.stats.segTokens.selfcheck || 0) > 0);
t("selfcheck 段优先级在 identity 之前",
  bIn.preview.indexOf("【写作前自检】") >= 0
  && bIn.preview.indexOf("【写作前自检】") < bIn.preview.indexOf("你是阿茶"));

/* ---------- 5. inline 但无启用题 / 蓝图关闭：不注入 ---------- */
const disabledPreset = P.normalizeCfg({mode: "inline", preset: {
  name: "禁用全部", kind: "general", enabled: true,
  questions: defPreset.questions.map(q => Object.assign({}, q, {enabled: false}))
}}).preset;
P.saveSelfcheckCfg({mode: "inline", preset: disabledPreset, updatedAt: ""});
const bNoQ = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("inline 但启用题为 0 时不注入 selfcheck",
  bNoQ.preview.indexOf("【写作前自检】") < 0 && !bNoQ.stats.segTokens.selfcheck);
P.saveSelfcheckCfg({mode: "inline", preset: defPreset, updatedAt: ""});
P.setBlueprintSeg("selfcheck", false);
const bOffBp = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭 selfcheck 段时 inline 也不注入",
  bOffBp.preview.indexOf("【写作前自检】") < 0 && !bOffBp.stats.segTokens.selfcheck);
P.setBlueprintSeg("selfcheck", true);

/* ---------- 6. ST 路径注入 + marker:false/group:App 分段 ---------- */
const stPreset = {name: "st-selfcheck-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stAll = bSt.messages.map(m => m.content).join("\n");
t("ST 路径 inline 注入 selfcheck 系统条目",
  stAll.indexOf("【写作前自检】") >= 0 && stAll.indexOf("不要求新增内部推理") >= 0
  && (bSt.stats.segTokens.selfcheck || 0) > 0);
P.setBlueprintSeg("selfcheck", false);
const bStOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
t("ST 路径蓝图关闭 selfcheck 后不插条目",
  bStOff.messages.map(m => m.content).join("\n").indexOf("【写作前自检】") < 0);
P.setBlueprintSeg("selfcheck", true);
const promptSrc = fs.readFileSync("www/rp/prompt.js", "utf8");
t("ST 自检条目形态 marker:false + group:App 分段",
  /name: "写作自检"[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(promptSrc));
t("prompt 调用 RP_SELFCHECK.resolveQuestions/buildInlinePrompt 且使用 characterKey",
  /RP_SELFCHECK\.resolveQuestions\(/.test(promptSrc)
  && /RP_SELFCHECK\.buildInlinePrompt\(/.test(promptSrc)
  && /_selfcheckCharacterKey\(/.test(promptSrc));

/* ---------- 7. 响应剥离与 last 状态（RP_WIRING.settleReply） ---------- */
const W_CTX_FILES = ["www/rp/selfcheck.js", "www/rp/prompt.js", "www/rp/wiring.js"];
const wEnv = mkCtx(W_CTX_FILES);
const W = vm.runInContext("RP_WIRING", wEnv.ctx);
const WP = vm.runInContext("RP_PROMPT", wEnv.ctx);
const WSC = vm.runInContext("RP_SELFCHECK", wEnv.ctx);

async function main(){
  /* 关闭模式（默认）：正文含标签也原样保留、不写 last */
  wEnv.store.delete("nd_rp_selfcheck_cfg_v1");
  wEnv.store.delete("nd_rp_selfcheck_last_v1");
  const rawWithTag = "前文\n<rp_check><item id=\"q1\"><answer>答</answer><evidence>据</evidence></item></rp_check>\n后文";
  const rOff = await W.settleReply(rawWithTag, {runId: "r1", name: "阿茶"});
  t("off 模式 settleReply 不改正文", rOff.cleanText === rawWithTag);
  t("off 模式不写 last 状态", !wEnv.store.has("nd_rp_selfcheck_last_v1"));

  /* inline 完整闭合块：剥离、保存 items、与 stripCheckBlock 一致 */
  WP.saveSelfcheckCfg({mode: "inline", preset: WP.normalizeCfg(null).preset, updatedAt: ""});
  const rOk = await W.settleReply(rawWithTag, {runId: "r1", name: "阿茶"});
  const expectedStrip = WSC.stripCheckBlock(rawWithTag);
  t("完整块被剥离且正文等于 stripCheckBlock 输出",
    rOk.cleanText === expectedStrip.text && rOk.cleanText.indexOf("<rp_check>") < 0
    && rOk.cleanText.indexOf("前文") >= 0 && rOk.cleanText.indexOf("后文") >= 0);
  let lastOk = null;
  try{ lastOk = JSON.parse(wEnv.store.get("nd_rp_selfcheck_last_v1")); }catch(e){ lastOk = null; }
  t("成功写入 last：ok=true + items 解析正确 + at 数字",
    lastOk && lastOk.ok === true && Array.isArray(lastOk.items) && lastOk.items.length === 1
    && lastOk.items[0].id === "q1" && lastOk.items[0].answer === "答"
    && lastOk.items[0].evidence === "据" && typeof lastOk.at === "number");
  t("last 不含 API key/图片/原始整段文本",
    !!lastOk && JSON.stringify(lastOk).indexOf("apiKey") < 0
    && JSON.stringify(lastOk).indexOf("data:image") < 0
    && JSON.stringify(lastOk).indexOf("前文") < 0);

  /* 未闭合：保留原样、last ok=false/error/items=[] */
  const rawUnclosed = "前文<rp_check><item id=\"q1\"><answer>答</answer></item>后文";
  const rUnclosed = await W.settleReply(rawUnclosed, {runId: "r1", name: "阿茶"});
  let lastUnclosed = null;
  try{ lastUnclosed = JSON.parse(wEnv.store.get("nd_rp_selfcheck_last_v1")); }catch(e){}
  t("未闭合块正文原样保留", rUnclosed.cleanText === rawUnclosed);
  t("未闭合块 last 记录 ok=false/error/items=[]",
    lastUnclosed && lastUnclosed.ok === false
    && lastUnclosed.error === WSC.stripCheckBlock(rawUnclosed).error
    && Array.isArray(lastUnclosed.items) && lastUnclosed.items.length === 0
    && typeof lastUnclosed.at === "number");

  /* 无标签：保留原样、last ok=false */
  const rawPlain = "只有正文，没有自检块。";
  const rPlain = await W.settleReply(rawPlain, {runId: "r1", name: "阿茶"});
  let lastPlain = null;
  try{ lastPlain = JSON.parse(wEnv.store.get("nd_rp_selfcheck_last_v1")); }catch(e){}
  t("无标签正文原样保留", rPlain.cleanText === rawPlain);
  t("无标签 last 记录 ok=false/错误 missing-rp-check",
    lastPlain && lastPlain.ok === false && /missing-rp-check/.test(String(lastPlain.error))
    && lastPlain.items.length === 0);

  /* 完整但格式错误（缺 answer）：保留原样、last ok=false */
  const rawMalformed = "前文\n<rp_check><item id=\"q1\"><evidence>只有依据</evidence></item></rp_check>\n后文";
  const rMalformed = await W.settleReply(rawMalformed, {runId: "r1", name: "阿茶"});
  let lastMalformed = null;
  try{ lastMalformed = JSON.parse(wEnv.store.get("nd_rp_selfcheck_last_v1")); }catch(e){}
  t("格式错误（缺 answer）正文原样保留", rMalformed.cleanText === rawMalformed);
  t("格式错误 last 记录 ok=false 且 items 为空",
    lastMalformed && lastMalformed.ok === false && lastMalformed.items.length === 0
    && /missing-answer/.test(String(lastMalformed.error)));

  /* 关闭后再次不写 last：清空后调用保持缺失 */
  wEnv.store.delete("nd_rp_selfcheck_cfg_v1");
  wEnv.store.delete("nd_rp_selfcheck_last_v1");
  const rOffAgain = await W.settleReply(rawWithTag, {runId: "r1", name: "阿茶"});
  t("切回 off 后再次零变化、不写 last",
    rOffAgain.cleanText === rawWithTag && !wEnv.store.has("nd_rp_selfcheck_last_v1"));

  /* ---------- 8. 档案页「写作自检」面板静态断言 ---------- */
  const ac = fs.readFileSync("www/js/app_character.js", "utf8");
  const panelStart = ac.indexOf("/* ============ 写作自检");
  const archiveStart = ac.indexOf("/* 1h. 2026-12-18 写作自检");
  const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
  const panelBlock = panelStart >= 0 ? ac.slice(panelStart, ac.indexOf("window.openCardArchive", panelStart)) : "";
  const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
  const combo = panelBlock + "\n" + archiveBlock;
  t("档案页在写作规则面板后加入写作自检面板",
    ac.indexOf("/* 1g. 2026-12-18 写作规则") < archiveStart
    && archiveStart > 0 && ac.indexOf("/* 2. 世界书") > archiveStart
    && ac.indexOf("rulesPanelBind(runId, nm, card);") < ac.indexOf("selfcheckPanelBind();"));
  t("面板含模式 select 关闭（默认）/单 API 内联（off/inline）",
    combo.includes('id="selfcheckMode"') && combo.includes('value="off"')
    && combo.includes('value="inline"') && combo.includes("关闭（默认）")
    && combo.includes("单 API 内联"));
  t("面板含题目列表/复选框/textarea/保存按钮/最近结果容器",
    combo.includes('id="selfcheckList"') && combo.includes('data-selfcheck-field="enabled"')
    && combo.includes('data-selfcheck-field="text"') && combo.includes("<textarea")
    && combo.includes('id="selfcheckSave"') && combo.includes('id="selfcheckLast"'));
  t("面板调用 RP_SELFCHECK 且使用配置键与 last 键",
    /RP_SELFCHECK\.defaultGeneralPreset\(/.test(panelBlock)
    && /RP_SELFCHECK\.normalizePreset\(/.test(panelBlock)
    && /RP_SELFCHECK\.normalizeQuestion\(/.test(panelBlock)
    && panelBlock.includes("nd_rp_selfcheck_cfg_v1")
    && panelBlock.includes("nd_rp_selfcheck_last_v1"));
  t("面板说明文字提到 rp_check/剥离/失败不丢正文",
    combo.includes("rp_check") && combo.includes("剥离")
    && combo.includes("失败") && combo.includes("正文原样保留"));
  t("面板按钮/select 用 addEventListener，无内联事件",
    panelBlock.includes('addEventListener("click"')
    && panelBlock.includes('addEventListener("change"')
    && !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(combo));
  t("面板动态文本走 esc/textContent（无裸插值）",
    panelBlock.includes("${esc(id)}") && panelBlock.includes("${esc(text)}")
    && panelBlock.includes("${esc(answer)}") && panelBlock.includes("${esc(evidence)}")
    && panelBlock.includes("el.textContent = msg || \"\"")
    && !/\$\{\s*(id|text|answer|evidence|meta|when|mode|msg)\s*\}/.test(panelBlock));
  t("面板使用 data-* 定位题目行且保存写入 localStorage",
    panelBlock.includes("data-selfcheck-q=") && panelBlock.includes("data-selfcheck-idx=")
    && panelBlock.includes("localStorage.setItem(\"nd_rp_selfcheck_cfg_v1\"")
    && panelBlock.includes("localStorage.getItem(\"nd_rp_selfcheck_last_v1\""));
  t("新面板不新增远程脚本/不改 selfcheck.js 语义",
    !/<script[^>]+src=["']\s*https?:/i.test(html)
    && fs.readFileSync("www/rp/selfcheck.js", "utf8").indexOf("root.RP_SELFCHECK = api") >= 0
    && fs.readFileSync("www/rp/selfcheck.js", "utf8").indexOf("RP_SELFCHECK") >= 0
    && fs.readFileSync("www/rp/selfcheck.js", "utf8").indexOf("localStorage") < 0);

  console.log(`selfcheck_wire: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
}

main().catch(e => { console.log("FAIL: exception", e && e.stack || e); process.exit(1); });
