/* RP_SELFCHECK 独立调用模式（separate）回归：
 * 配置三模式/非法回落、档案页 select 与转义、prompt 分模式注入（off/inline/separate）、
 * buildSeparateInjection、chat.js send/regenerate 静态接线、wiring 仅 inline 剥离，
 * 以及 VM/stub 验证成功→注入、解析失败→不注入继续。纯 Node，不联网。 */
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

/* ---------- 1. 配置：prompt.js 与 app_character.js 两份 normalize 一致 ---------- */
const { ctx: pCtx, store: pStore } = mkCtx([
  path.join(WWW, "rp", "selfcheck.js"),
  path.join(WWW, "rp", "prompt.js"),
  path.join(WWW, "rp", "preset.js")
]);
const P = vm.runInContext("RP_PROMPT", pCtx);
const SC = vm.runInContext("RP_SELFCHECK", pCtx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", pCtx);
const defPreset = P.normalizeCfg(null).preset;

t("prompt normalizeCfg 允许 off/inline/separate 三模式",
  P.normalizeCfg({ mode: "off", preset: defPreset }).mode === "off"
  && P.normalizeCfg({ mode: "inline", preset: defPreset }).mode === "inline"
  && P.normalizeCfg({ mode: "separate", preset: defPreset }).mode === "separate");
t("prompt normalizeCfg 非法 mode 回落 off 且保留非法字符串输入兼容",
  P.normalizeCfg({ mode: "weird", preset: defPreset }).mode === "off"
  && P.normalizeCfg({ mode: "", preset: defPreset }).mode === "off"
  && P.normalizeCfg({ preset: defPreset }).mode === "off");
t("prompt normalizeCfg 旧配置字符串/损坏回落 off + 默认题",
  P.normalizeCfg(JSON.stringify({ mode: "inline", preset: defPreset })).mode === "inline"
  && P.normalizeCfg("{broken").mode === "off"
  && P.normalizeCfg("{broken").preset.questions.length === 6
  && P.normalizeCfg({ mode: "separate", preset: "bad" }).mode === "off");
t("prompt loadSelfcheckCfg/saveSelfcheckCfg 支持 separate 读回并持久化",
  (() => {
    P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, updatedAt: "" });
    const c = P.loadSelfcheckCfg();
    pStore.delete("nd_rp_selfcheck_cfg_v1");
    return c.mode === "separate" && c.preset.questions.length === 6;
  })());
t("prompt 导出 normalizeCfg/loadSelfcheckCfg/buildSeparateInjection",
  typeof P.normalizeCfg === "function" && typeof P.loadSelfcheckCfg === "function"
  && typeof P.buildSeparateInjection === "function");

const acSrc = fs.readFileSync(path.join(WWW, "js", "app_character.js"), "utf8");
const acNormStart = acSrc.indexOf("function selfcheckDefaultPreset(){");
const acNormEnd = acSrc.indexOf("function selfcheckLoadCfg(){", acNormStart);
const acNormCode = acSrc.slice(acNormStart, acNormEnd);
const acCtx = mkCtx([]).ctx;
acCtx.RP_SELFCHECK = SC;
vm.runInContext(acNormCode, acCtx, { filename: "app_character.selfcheck.js" });
const acNormalize = acCtx.selfcheckNormalizeCfg;
t("app_character selfcheckNormalizeCfg 允许 off/inline/separate",
  acNormalize({ mode: "off", preset: defPreset }).mode === "off"
  && acNormalize({ mode: "inline", preset: defPreset }).mode === "inline"
  && acNormalize({ mode: "separate", preset: defPreset }).mode === "separate");
t("app_character selfcheckNormalizeCfg 非法回落 off 且与 prompt 同口径",
  acNormalize({ mode: "sep", preset: defPreset }).mode === "off"
  && acNormalize("{broken").mode === "off"
  && JSON.stringify(acNormalize({ mode: "separate", preset: defPreset }).preset)
     === JSON.stringify(P.normalizeCfg({ mode: "separate", preset: defPreset }).preset));

/* ---------- 2. 档案页 UI：select 三选项与调用点 ---------- */
t("档案页写作自检模式 select 含三选项与 separate 文案",
  acSrc.includes('<option value="off" selected>关闭（默认）</option>')
  && acSrc.includes('<option value="inline">单 API 内联</option>')
  && acSrc.includes('<option value="separate">独立调用（小助手模型）</option>'));
t("档案页模式文案/刷新/保存均识别 separate",
  /function selfcheckModeText\(mode\)\{[\s\S]*?separate[\s\S]*?独立调用（小助手模型）/.test(acSrc)
  && /selfcheckPanelRefresh\(\)\{[\s\S]*?cfg\.mode === "inline" \|\| cfg\.mode === "separate"/.test(acSrc)
  && /selfcheckCollectCfg\(\)\{[\s\S]*?rawMode === "inline" \|\| rawMode === "separate"/.test(acSrc));
t("档案页面板说明覆盖 separate 注入/不阻断/不送 rp_check 原文",
  /独立调用模式[\s\S]*?小助手模型[\s\S]*?注入主 prompt[\s\S]*?<rp_check>&lt;|&lt;rp_check&gt;/.test(acSrc)
  && acSrc.includes("不阻断正文生成") && acSrc.includes("不改写历史消息"));
t("档案页面板仍走 addEventListener 与 esc/textContent（无内联事件）",
  acSrc.includes('modeEl.addEventListener("change", saveFromForm)')
  && acSrc.includes("el.textContent = msg")
  && !/\bon(?:click|change|input)\s*=\s*["']/.test(acSrc.slice(acSrc.indexOf("/* 1h. 2026-12-18 写作自检"), acSrc.indexOf("/* 2. 世界书"))));

/* ---------- 3. prompt 注入：off/inline/separate + 蓝图 ---------- */
const card = { name: "阿茶", description: "茶馆掌柜。", fields: { background: "茶馆掌柜。" } };
const SENTINEL = "【本轮写作前自检结论（必须落实，不得回显本区）】\n[q1] 边界清晰\n依据：前文未越界";

P.saveSelfcheckCfg({ mode: "off", preset: defPreset, updatedAt: "" });
const bOff = P.buildMessages(card, { novel: "茶馆", history: [], selfcheckText: SENTINEL }, { maxContext: 8192 });
t("off 模式即使传 ctx.selfcheckText 也不注入 selfcheck 段",
  bOff.preview.indexOf("本轮写作前自检结论") < 0
  && bOff.preview.indexOf("【写作前自检】") < 0 && !bOff.stats.segTokens.selfcheck);

P.saveSelfcheckCfg({ mode: "inline", preset: defPreset, updatedAt: "" });
const bInline = P.buildMessages(card, { novel: "茶馆", history: [], selfcheckText: SENTINEL }, { maxContext: 8192 });
const expectedInline = SC.buildInlinePrompt(SC.resolveQuestions([defPreset], "imported::阿茶"));
t("inline 模式仍使用 _selfcheckTextFor/buildInlinePrompt 而非 ctx.selfcheckText",
  bInline.preview.indexOf("【写作前自检】") >= 0
  && bInline.preview.indexOf(expectedInline) >= 0
  && bInline.preview.indexOf(SENTINEL) < 0);
t("inline 模式 _selfcheckTextFor 返回内联提示、含不要求新增内部推理",
  (() => {
    const txt = P._selfcheckTextFor(card, { runId: "imported", name: "阿茶" });
    return txt.indexOf("【写作前自检】") >= 0 && txt.indexOf("不要求新增内部推理") >= 0;
  })());

P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, updatedAt: "" });
const bSep = P.buildMessages(card, { novel: "茶馆", history: [], selfcheckText: SENTINEL }, { maxContext: 8192 });
t("separate 模式使用 ctx.selfcheckText 注入且不含内联提示",
  bSep.preview.indexOf(SENTINEL) >= 0
  && bSep.preview.indexOf("【写作前自检】") < 0
  && bSep.preview.indexOf("<rp_check>") < 0
  && (bSep.stats.segTokens.selfcheck || 0) > 0);
const bSepNoText = P.buildMessages(card, { novel: "茶馆", history: [] }, { maxContext: 8192 });
t("separate 模式 ctx.selfcheckText 为空时不注入 selfcheck 段",
  bSepNoText.preview.indexOf("本轮写作前自检结论") < 0
  && bSepNoText.preview.indexOf("【写作前自检】") < 0
  && !bSepNoText.stats.segTokens.selfcheck);
t("separate 模式 _selfcheckTextFor 不再生成内联提示",
  P._selfcheckTextFor(card, { runId: "imported", name: "阿茶" }) === "");

P.setBlueprintSeg("selfcheck", false);
const bSepBpOff = P.buildMessages(card, { novel: "茶馆", history: [], selfcheckText: SENTINEL }, { maxContext: 8192 });
t("蓝图关闭 selfcheck 段时 separate 也不注入（经典路径）",
  bSepBpOff.preview.indexOf("本轮写作前自检结论") < 0
  && !bSepBpOff.stats.segTokens.selfcheck);
P.setBlueprintSeg("selfcheck", true);

const stPreset = { name: "st-sep-test", prompts: [
  { identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system" },
  { identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system" }
] };
const bStSep = P.buildMessages(card, { novel: "茶馆", history: [], selfcheckText: SENTINEL }, { maxContext: 8192, stPreset });
const stSepAll = bStSep.messages.map(m => m.content).join("\n");
t("ST 路径 separate 注入 selfcheck 系统条目",
  stSepAll.indexOf(SENTINEL) >= 0 && (bStSep.stats.segTokens.selfcheck || 0) > 0);
P.setBlueprintSeg("selfcheck", false);
const bStSepOff = P.buildMessages(card, { novel: "茶馆", history: [], selfcheckText: SENTINEL }, { maxContext: 8192, stPreset });
t("ST 路径蓝图关闭 selfcheck 后 separate 不插条目",
  bStSepOff.messages.map(m => m.content).join("\n").indexOf("本轮写作前自检结论") < 0);
P.setBlueprintSeg("selfcheck", true);

/* ---------- 4. buildSeparateInjection ---------- */
const inj = P.buildSeparateInjection([
  { id: "q1", answer: "只依据已知信息", evidence: "前文只提到茶馆" },
  { id: "q2", answer: "情绪有铺垫" },
  { id: "q3", answer: "", evidence: "无答案应跳过" }
]);
t("buildSeparateInjection 含标题/题号/答案/依据/不回显要求",
  inj.indexOf("【本轮写作前自检结论（必须落实，不得回显本区）】") === 0
  && inj.indexOf("[q1] 只依据已知信息") >= 0
  && inj.indexOf("依据：前文只提到茶馆") >= 0
  && inj.indexOf("[q2] 情绪有铺垫") >= 0
  && inj.indexOf("不得回显") >= 0);
t("buildSeparateInjection 无依据不输出依据行、空答案跳过",
  (() => {
    const i2 = P.buildSeparateInjection([{ id: "q2", answer: "情绪有铺垫" }]);
    return i2.indexOf("依据：") < 0 && i2.indexOf("q3") < 0;
  })());
t("buildSeparateInjection 空输入/空数组返回空串",
  P.buildSeparateInjection([]) === "" && P.buildSeparateInjection(null) === ""
  && P.buildSeparateInjection([{ id: "q1", answer: "" }]) === "");
t("buildSeparateInjection 剥离 rp_check 标签、不携带原文块",
  (() => {
    const i3 = P.buildSeparateInjection([{ id: "q1", answer: "<rp_check>答案</rp_check>", evidence: "</rp_check>依据" }]);
    return i3.indexOf("<rp_check") < 0 && i3.indexOf("</rp_check") < 0 && i3.indexOf("答案") >= 0;
  })());
t("buildSeparateInjection 自包含且总长不超过约 1200 字",
  (() => {
    const big = [];
    for (let i = 0; i < 20; i++) big.push({ id: "q" + (i + 1), answer: "答".repeat(200), evidence: "据".repeat(200) });
    const out = P.buildSeparateInjection(big);
    return out.length > 0 && out.length <= 1200 && out.indexOf("【本轮写作前自检结论") === 0;
  })());

/* ---------- 5. chat.js 静态接线 + wiring 仅 inline ---------- */
const chatSrc = fs.readFileSync(path.join(WWW, "rp", "chat.js"), "utf8");
function bodyBetween(src, startMark, endMark) {
  const a = src.indexOf(startMark);
  if (a < 0) return "";
  const b = src.indexOf(endMark, a + startMark.length);
  return b < 0 ? src.slice(a) : src.slice(a, b);
}
const sendBody = bodyBetween(chatSrc, "async function send(runId, name, text, opts){", "/* regenerate：");
const regenBody = bodyBetween(chatSrc, "async function regenerate(runId, name, opts){", "async function swipe(");
const sepHelperBlock = bodyBetween(chatSrc, "/* ---------- RP_SELFCHECK separate", "/* 发送一轮。");

t("chat.js 提供 selfcheckSeparatePrepare 独立调用助手",
  sepHelperBlock.indexOf("async function selfcheckSeparatePrepare") >= 0
  && sepHelperBlock.indexOf('cfg.mode !== "separate"') >= 0);
t("chat.js 配置优先 RP_LLM.resolve(\"assist\") / RP_LLM.config() 且兼容 LLM",
  sepHelperBlock.indexOf('RP_LLM.resolve("assist")') >= 0
  && sepHelperBlock.indexOf("RP_LLM.config()") >= 0
  && sepHelperBlock.indexOf('LLM.resolve("assist")') >= 0
  && sepHelperBlock.indexOf("LLM.config()") >= 0
  && /!base\s*\|\|\s*!key\s*\|\|\s*!model/.test(sepHelperBlock));
t("chat.js 独立调用使用现有 RP_NET.complete(..., 0.4, ...) + softPrep/AbortSignal",
  /RP_NET\.complete\(acfg,\s*msgs,\s*0\.4,\s*null/.test(sepHelperBlock)
  && sepHelperBlock.indexOf("softPrep(") >= 0
  && sepHelperBlock.indexOf("opts.signal") >= 0);
t("chat.js 独立调用解析使用 parseCheckBlock / resolveQuestions / buildSeparateInjection",
  sepHelperBlock.indexOf("RP_SELFCHECK.parseCheckBlock") >= 0
  && sepHelperBlock.indexOf("resolveQuestions([cfg.preset], key)") >= 0
  && sepHelperBlock.indexOf("buildSeparateMessages") >= 0
  && sepHelperBlock.indexOf("buildSeparateInjection(items)") >= 0);
t("chat.js 上下文档含最近聊天 8 条/2000 字、卡名/描述截断与用户输入",
  sepHelperBlock.indexOf("mapped.slice(-8)") >= 0
  && sepHelperBlock.indexOf("recent.length > 2000") >= 0
  && sepHelperBlock.indexOf("card.description") >= 0
  && sepHelperBlock.indexOf("cardName") >= 0 && sepHelperBlock.indexOf("userInput") >= 0
  && sepHelperBlock.indexOf("desc.length > 800") >= 0);
t("chat.js 成功/失败 last 均带 mode:separate 且不落历史/不抛错",
  /ok:\s*true,\s*mode:\s*"separate"/.test(sepHelperBlock)
  && /ok:\s*false,\s*mode:\s*"separate"/.test(sepHelperBlock)
  && sepHelperBlock.indexOf("nd_rp_selfcheck_last_v1") >= 0
  && !/h\.push\(/.test(sepHelperBlock)
  && /catch\s*\(e\)\s*\{\s*return fail\(/.test(sepHelperBlock));
t("chat.js send 在 buildMessages 前调用 separate 并传 ctx.selfcheckText",
  sendBody.indexOf("selfcheckSeparatePrepare(") >= 0
  && sendBody.indexOf("selfcheckSeparatePrepare(") < sendBody.indexOf("RP_PROMPT.buildMessages(")
  && sendBody.indexOf("selfcheckText: __scSelfcheckText") >= 0
  && sendBody.indexOf("RP_PROMPT.buildMessages(") < sendBody.indexOf("RP_NET.stream("));
t("chat.js send 对 separate 调用包 try/catch 不阻断主请求",
  /try\{[\s\S]{0,400}selfcheckSeparatePrepare\([\s\S]{0,400}\}catch\(e\)/.test(sendBody));
t("chat.js regenerate 也接入 separate 并传 ctx.selfcheckText",
  regenBody.indexOf("selfcheckSeparatePrepare(") >= 0
  && regenBody.indexOf("selfcheckSeparatePrepare(") < regenBody.indexOf("RP_PROMPT.buildMessages(")
  && regenBody.indexOf("selfcheckText: __scSelfcheckTextRe") >= 0
  && /try\{[\s\S]{0,400}selfcheckSeparatePrepare\([\s\S]{0,400}\}catch\(e\)/.test(regenBody));
t("chat.js separate 不把 <rp_check> 原文写进历史/上下文（仅传结论）",
  sepHelperBlock.indexOf("return {text: inj, last: last}") >= 0
  && sendBody.indexOf("selfcheckText: __scSelfcheckText") >= 0
  && !/h\.push\([^)]*selfcheck/i.test(chatSrc));

const wireSrc = fs.readFileSync(path.join(WWW, "rp", "wiring.js"), "utf8");
t("wiring cleanSelfcheckReply 仅 inline 剥离（明确不把 separate 当 inline）",
  wireSrc.includes('c.mode === "inline"')
  && wireSrc.includes('cfg.mode === "inline"')
  && wireSrc.includes("separate 模式") && wireSrc.includes("明确不剥离"));

/* wiring 动态：separate 模式不剥离、不写 last；inline 仍剥离 */
(async () => {
  const { ctx: wCtx, store: wStore } = mkCtx([
    path.join(WWW, "rp", "selfcheck.js"),
    path.join(WWW, "rp", "prompt.js"),
    path.join(WWW, "rp", "wiring.js")
  ]);
  const WP = vm.runInContext("RP_PROMPT", wCtx);
  const W = vm.runInContext("RP_WIRING", wCtx);
  const raw = "前文\n<rp_check><item id=\"q1\"><answer>答</answer><evidence>据</evidence></item></rp_check>\n后文";
  WP.saveSelfcheckCfg({ mode: "separate", preset: WP.normalizeCfg(null).preset, updatedAt: "" });
  wStore.delete("nd_rp_selfcheck_last_v1");
  const rSep = await W.settleReply(raw, { runId: "r1", name: "阿茶" });
  t("separate 模式 settleReply 不剥离 <rp_check>、不写 last",
    rSep.cleanText === raw && !wStore.has("nd_rp_selfcheck_last_v1") && W.selfcheckModeInline() === false);
  WP.saveSelfcheckCfg({ mode: "inline", preset: WP.normalizeCfg(null).preset, updatedAt: "" });
  const rIn = await W.settleReply(raw, { runId: "r1", name: "阿茶" });
  t("inline 模式 settleReply 仍按原逻辑剥离并写 last",
    rIn.cleanText.indexOf("<rp_check>") < 0 && wStore.has("nd_rp_selfcheck_last_v1"));

  /* ---------- 6. VM/stub：成功→注入、解析失败→不注入继续 ---------- */
  const { ctx: sCtx, store: sStore } = mkCtx([]);
  sCtx.Date = Date;
  sCtx.RP_PROMPT = P;
  sCtx.RP_SELFCHECK = SC;
  sCtx.mapHistory = h => (h || []).slice();
  sCtx.softPrep = function(ms, label, sig, fn) { return fn(sig); };
  let needCfgCalls = 0;
  sCtx.llmNeedCfg = function() { needCfgCalls++; };
  let netImpl = async () => "";
  const netCalls = [];
  sCtx.RP_NET = {
    complete: function(cfg, msgs, temp, model, extra) {
      netCalls.push({ cfg: cfg, msgs: msgs, temp: temp, extra: extra });
      return netImpl(cfg, msgs, temp, model, extra);
    }
  };
  let llmCfg = { base: "https://assist.example/v1", key: "sk-assist-secret", model: "assist-m" };
  let rpLlmCfg = { base: "https://rp.example/v1", key: "sk-rp-secret", model: "rp-assist" };
  sCtx.RP_LLM = { resolve: role => (role === "assist" ? rpLlmCfg : null), config: () => rpLlmCfg };
  sCtx.LLM = { resolve: role => (role === "assist" ? llmCfg : null), config: () => llmCfg };
  vm.createContext(sCtx);
  vm.runInContext(sepHelperBlock, sCtx, { filename: "chat.selfcheck.sep.js" });

  const scCard = { name: "阿茶", description: "茶馆掌柜，说话温和。".repeat(80), fields: {} };
  const hist = [
    { role: "user", content: "你好" },
    { role: "assistant", content: "客官请坐" }
  ];
  const histSnap = JSON.stringify(hist);

  /* 成功：优先 RP_LLM.resolve("assist")，解析答案 -> buildSeparateInjection */
  P.saveSelfcheckCfg({ mode: "separate", preset: defPreset, updatedAt: "" });
  sStore.delete("nd_rp_selfcheck_last_v1");
  netImpl = async () => "<rp_check><item id=\"q1\"><answer>没有越界</answer><evidence>只看已知信息</evidence></item></rp_check>";
  const okRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续聊", { cfg: { base: "https://fallback", key: "k", model: "m" } }, "imported", "阿茶");
  const okLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  const okCall = netCalls[netCalls.length - 1];
  t("VM 成功：结论文本由 buildSeparateInjection 生成并含题号/答案/依据",
    okRes && okRes.text.indexOf("【本轮写作前自检结论") === 0
    && okRes.text.indexOf("[q1] 没有越界") >= 0 && okRes.text.indexOf("依据：只看已知信息") >= 0
    && okRes.text.indexOf("<rp_check>") < 0);
  t("VM 成功：last 写 {ok:true,mode:separate,items,at} 且不含 rp_check 原文/密钥",
    okLast && okLast.ok === true && okLast.mode === "separate"
    && Array.isArray(okLast.items) && okLast.items.length === 1 && typeof okLast.at === "number"
    && JSON.stringify(okLast).indexOf("<rp_check>") < 0
    && JSON.stringify(okLast).indexOf("secret") < 0);
  t("VM 成功：优先使用 RP_LLM.resolve(\"assist\") 的配置且温度 0.4",
    okCall && okCall.cfg.model === "rp-assist" && okCall.cfg.base === "https://rp.example/v1"
    && okCall.temp === 0.4 && okCall.msgs.length === 2);
  t("VM 成功：上下文含卡名/截断描述/最近聊天/用户输入",
    (() => {
      const u = okCall.msgs[1].content;
      return u.indexOf("阿茶") >= 0 && u.indexOf("继续聊") >= 0
        && u.indexOf("客官请坐") >= 0 && u.indexOf("茶馆掌柜") >= 0;
    })());
  t("VM 成功：不改写历史消息数组", JSON.stringify(hist) === histSnap);
  t("VM 成功结论经 prompt 注入主上下文",
    (() => {
      const b = P.buildMessages(scCard, { novel: "茶馆", history: [], selfcheckText: okRes.text }, { maxContext: 8192 });
      return b.preview.indexOf("【本轮写作前自检结论") >= 0
        && b.preview.indexOf("[q1] 没有越界") >= 0
        && b.preview.indexOf("<rp_check>") < 0;
    })());

  /* 解析失败：返回空文本、记录 last 失败、不抛错、prompt 不注入 */
  netImpl = async () => "只有普通文本，没有自检块";
  const badRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续聊", {}, "imported", "阿茶");
  const badLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  t("VM 解析失败：不抛错、text 为空、last ok:false/mode:separate/items:[]",
    badRes && badRes.text === ""
    && badLast && badLast.ok === false && badLast.mode === "separate"
    && Array.isArray(badLast.items) && badLast.items.length === 0
    && !!badLast.error && typeof badLast.at === "number");
  t("VM 解析失败：空 selfcheckText 不注入 prompt（主流程可继续）",
    (() => {
      const b = P.buildMessages(scCard, { novel: "茶馆", history: [], selfcheckText: badRes.text }, { maxContext: 8192 });
      return b.preview.indexOf("本轮写作前自检结论") < 0 && b.preview.indexOf("【写作前自检】") < 0;
    })());

  /* 含错误的部分条目仍按 items>0 使用可用答案 */
  netImpl = async () => "<rp_check><item id=\"q1\"><answer>可答</answer><evidence>据</evidence></item><item id=\"q2\"><evidence>缺答案</evidence></item></rp_check>";
  const partRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续聊", {}, "imported", "阿茶");
  t("VM 部分条目缺失：已有 items>0 时仍注入可用答案并成功记录",
    partRes.text.indexOf("[q1] 可答") >= 0
    && JSON.parse(sStore.get("nd_rp_selfcheck_last_v1")).ok === true);

  /* 网络异常：不抛错、记录 error */
  netImpl = async () => { throw new Error("network boom"); };
  const errRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续聊", {}, "imported", "阿茶");
  const errLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  t("VM 请求异常：不抛错、记录 ok:false 错误且不注入",
    errRes.text === "" && errLast.ok === false && errLast.mode === "separate"
    && errLast.error.indexOf("network boom") >= 0 && errLast.items.length === 0);

  /* 无配置：RP_LLM/LLM/fallback 均缺 base/key/model，记录 missing-assist-cfg，提示一次 */
  rpLlmCfg = { base: "", key: "", model: "" };
  llmCfg = { base: "", key: "", model: "only-model" };
  const beforeNet = netCalls.length;
  const noCfgRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续聊", {}, "imported", "阿茶");
  const noCfgLast = JSON.parse(sStore.get("nd_rp_selfcheck_last_v1") || "null");
  t("VM 无配置：不请求、记录 missing-assist-cfg、llmNeedCfg 提示一次",
    noCfgRes.text === "" && noCfgLast.ok === false && noCfgLast.error === "missing-assist-cfg"
    && netCalls.length === beforeNet && needCfgCalls === 1);
  await sCtx.selfcheckSeparatePrepare(scCard, hist, "继续聊", {}, "imported", "阿茶");
  t("VM 无配置：重复失败不重复提示 llmNeedCfg", needCfgCalls === 1);

  /* off/inline：不执行独立调用、不写 last */
  rpLlmCfg = { base: "https://rp.example/v1", key: "k", model: "m" };
  P.saveSelfcheckCfg({ mode: "off", preset: defPreset, updatedAt: "" });
  sStore.delete("nd_rp_selfcheck_last_v1");
  const offRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "", {}, "imported", "阿茶");
  P.saveSelfcheckCfg({ mode: "inline", preset: defPreset, updatedAt: "" });
  const inlineRes = await sCtx.selfcheckSeparatePrepare(scCard, hist, "", {}, "imported", "阿茶");
  t("VM off/inline：不执行 separate、不写 last、返回空文本",
    offRes.text === "" && inlineRes.text === "" && offRes.last === null && inlineRes.last === null
    && !sStore.has("nd_rp_selfcheck_last_v1"));

  console.log(`selfcheck_sep: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("FAIL: exception", e && e.stack || e); process.exit(1); });
