/* RP_OUTLINE 生成入口回归：按钮/函数标识、蒸馏 run 禁用、最近正文读取、
 * buildCreationPrompt/parseOutline/RP_NET.complete 接线、候选阶段不落盘、
 * 点击应用才 applyDraft、无配置/空响应/解析失败分支。纯 Node + VM，不联网。 */
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };

const ac = fs.readFileSync("www/js/app_character.js", "utf8");
const startMark = "/* ============ 剧情大纲 · 面（手动导入/推进 + AI 生成候选；候选不落盘） ============ */";
const endMark = "/* ============ 事件账本 · 刻度";
const blockStart = ac.indexOf(startMark);
const blockEnd = ac.indexOf(endMark, blockStart);
const block = blockStart >= 0 && blockEnd > blockStart ? ac.slice(blockStart, blockEnd) : "";
const genStart = ac.indexOf("async function outlineGenerate(");
const genEnd = ac.indexOf("/* ============ 事件账本 · 刻度", genStart);
const genFnSrc = genStart >= 0 && genEnd > genStart ? ac.slice(genStart, genEnd) : "";

/* ---------- 静态断言 ---------- */
t("面板含 #outlineGen 按钮与「AI 生成大纲」文案",
  ac.includes('id="outlineGen"') && ac.includes("AI 生成大纲"));
t("存在 imported/custom 判断函数 outlineGenAllowed",
  /function outlineGenAllowed\(runId\)/.test(ac)
  && ac.includes('return runId === "imported" || runId === "custom";'));
t("生成入口函数调用 buildCreationPrompt / parseOutline / RP_NET.complete",
  /RP_OUTLINE\.buildCreationPrompt\(/.test(genFnSrc)
  && /RP_OUTLINE\.parseOutline\(/.test(genFnSrc)
  && /RP_NET\.complete\(/.test(genFnSrc));
t("无配置分支调用 llmNeedCfg(\"assist\")",
  /llmNeedCfg\("assist"\)/.test(genFnSrc) && genFnSrc.includes("!cfg.key || !cfg.base || !cfg.model"));
t("空响应与解析失败分支有明确提示",
  genFnSrc.includes('respText === "(空回复)"') && genFnSrc.includes("模型返回为空")
  && genFnSrc.includes("解析失败") && genFnSrc.includes("!beats || !beats.length"));
t("生成函数本身不调用 applyDraft、不写 localStorage、不拼 innerHTML",
  genFnSrc.length > 0 && !/applyDraft\s*\(/.test(genFnSrc)
  && !/localStorage\.setItem/.test(genFnSrc) && !/\.innerHTML\s*=/.test(genFnSrc)
  && /ta\.value\s*=\s*normalized/.test(genFnSrc));
t("面板绑定里应用按钮才调用 applyDraft，并清候选标记",
  /RP_OUTLINE\.applyDraft\(/.test(block) && block.includes("OUTLINE_CANDIDATE = false")
  && block.includes('removeAttribute("data-candidate")'));
t("生成期间按钮禁用并显示「生成中…」",
  genFnSrc.includes('btn.disabled = true') && genFnSrc.includes('btn.textContent = "生成中…"')
  && genFnSrc.includes("OUTLINE_GENERATING"));
t("候选状态文案与最近正文 helper 存在",
  genFnSrc.includes("候选（未应用）") && /function outlineRecentText\(runId, nm\)/.test(block)
  && block.includes("RP_AIFILL._recentChatCtx") && block.includes("OUTLINE_GEN_RECENT_MAX = 2000"));

/* ---------- VM 行为断言 ---------- */
function mkEl(){
  const attrs = {};
  return {
    id: "", innerHTML: "", textContent: "", value: "", disabled: false, title: "", onclick: null,
    setAttribute(k, v){ attrs[k] = String(v); },
    getAttribute(k){ return k in attrs ? attrs[k] : null; },
    removeAttribute(k){ delete attrs[k]; },
    attrs
  };
}
const els = {};
["outlinePanel", "outlineMeta", "outlineList", "outlineRaw", "outlineApply",
 "outlineBack", "outlineAdvance", "outlineGen", "outlineMsg"].forEach(id => { els[id] = mkEl(); els[id].id = id; });

const store = new Map();
const localStorage = {
  getItem: k => store.has(k) ? store.get(k) : null,
  setItem: (k, v) => store.set(k, String(v)),
  removeItem: k => store.delete(k)
};
const ctx = {
  console: { log(){}, warn(){}, error(){}, info(){} }, JSON, Math, Date, setTimeout, clearTimeout,
  localStorage,
  esc: s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]))
};
ctx.window = ctx; ctx.globalThis = ctx;
ctx.document = { getElementById: id => els[id] || (els[id] = mkEl()) };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("www/rp/outline.js", "utf8"), ctx, { filename: "rp/outline.js" });

const O = vm.runInContext("RP_OUTLINE", ctx);
const raw = "<outline_widget>\n" +
  "Beat: 第一天|候选节点一|主线|茶馆线|客人上门\n" +
  "Scene: 茶客推门而入。\nSubtext: 门铃响。\nThink: 开场。\n" +
  "Beat: 第二天|候选节点二|主线|茶馆线|旧事重提\n" +
  "Scene: 茶桌上提起旧账。\nSubtext: 茶凉了。\nThink: 推进。\n" +
  "</outline_widget>";

const calls = { complete: 0, build: 0, parse: 0, apply: 0, needCfg: 0, toasts: [], resolveRole: "" };
let cfgMode = "ok";
let completeHandler = null;
ctx.LLM = {
  resolve: role => {
    calls.resolveRole = role;
    return cfgMode === "ok"
      ? { base: "https://example.invalid/v1", key: "sk-test-secret", model: "test-model" }
      : {};
  }
};
ctx.RP_NET = {
  complete: (cfg, messages, temperature, modelOverride, extra) => {
    calls.complete++;
    calls.lastCfg = cfg; calls.lastMessages = messages; calls.lastTemp = temperature;
    if(completeHandler) return completeHandler(cfg, messages, temperature, modelOverride, extra);
    return Promise.resolve(raw);
  }
};
ctx.llmNeedCfg = role => { calls.needCfg++; calls.needRole = role; return "need cfg"; };
ctx.rpToast = msg => { calls.toasts.push(String(msg)); };
ctx.getHistSafe = k => {
  const v = store.get(k);
  try{ return v ? JSON.parse(v) : []; }catch(e){ return []; }
};

const origBuild = O.buildCreationPrompt, origParse = O.parseOutline, origApply = O.applyDraft;
O.buildCreationPrompt = function(card, recentText, opts){
  calls.build++; calls.recent = String(recentText || "");
  return origBuild(card, recentText, opts);
};
O.parseOutline = function(s){
  calls.parse++; calls.parseInput = String(s == null ? "" : s);
  return origParse(s);
};
O.applyDraft = function(scope, draftOrRaw){
  calls.apply++; calls.applyScope = scope; calls.applyInput = draftOrRaw;
  return origApply(scope, draftOrRaw);
};

vm.runInContext(block, ctx, { filename: "app_character_outline_block.js" });
const genAllowedFn = vm.runInContext("outlineGenAllowed", ctx);
const generateFn = vm.runInContext("outlineGenerate", ctx);
const bindFn = vm.runInContext("outlinePanelBind", ctx);
const recentFn = vm.runInContext("outlineRecentText", ctx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const card = { name: "阿茶", description: "茶馆掌柜。", scenario: "老街茶馆", worldbook: [] };

(async () => {
  t("outlineGenAllowed: 仅 imported/custom 为真，蒸馏 run 为假",
    genAllowedFn("imported") === true && genAllowedFn("custom") === true
    && genAllowedFn("run_distill") === false && genAllowedFn(null) === false
    && genAllowedFn("") === false);

  const hist = [];
  for(let i = 1; i <= 10; i++) hist.push({ role: i % 2 ? "user" : "assistant", content: "第" + i + "条消息" });
  store.set("nd_chat_imported_阿茶", JSON.stringify(hist));
  els.outlineGen.textContent = "AI 生成大纲";
  bindFn("imported", "阿茶", card);
  t("导入卡绑定后 #outlineGen 可用并绑定点击",
    els.outlineGen.disabled === false && typeof els.outlineGen.onclick === "function");

  els.outlineRaw.value = "旧内容";
  const ok1 = await generateFn("imported", "阿茶", card);
  t("生成成功调用 buildCreationPrompt / parseOutline / RP_NET.complete",
    ok1 === true && calls.build === 1 && calls.parse === 1 && calls.complete === 1);
  t("最近正文取最近 8 条（不含第 1 条）且不超过 2000 字",
    calls.recent.indexOf("第10条消息") >= 0 && calls.recent.indexOf("第1条消息") < 0
    && calls.recent.length > 0 && calls.recent.length <= 2000);
  t("模型调用使用小助手配置、user message、temperature 0.8",
    calls.resolveRole === "assist" && calls.lastCfg.base === "https://example.invalid/v1"
    && calls.lastCfg.model === "test-model" && calls.lastTemp === 0.8
    && Array.isArray(calls.lastMessages) && calls.lastMessages.length === 1
    && calls.lastMessages[0].role === "user" && calls.lastMessages[0].content.indexOf("<outline_widget>") >= 0);
  t("生成结果规范化填入 textarea，不调用 applyDraft、不写大纲存储",
    els.outlineRaw.value.indexOf("<outline_widget>") >= 0
    && els.outlineRaw.value.indexOf("候选节点一") >= 0
    && calls.apply === 0 && store.get("nd_rp_outline_v1::imported::阿茶") === undefined);
  t("候选标记为「候选（未应用）」并设置 data-candidate",
    els.outlineMsg.textContent.indexOf("候选（未应用）") >= 0
    && els.outlineRaw.getAttribute("data-candidate") === "1");
  t("生成完成后按钮恢复可点、文案还原",
    els.outlineGen.disabled === false && els.outlineGen.textContent === "AI 生成大纲");

  els.outlineApply.onclick();
  const savedRaw = store.get("nd_rp_outline_v1::imported::阿茶");
  t("点击 #outlineApply 才调用 applyDraft 落盘并清候选标记",
    calls.apply === 1 && !!savedRaw && JSON.parse(savedRaw).beats.length === 2
    && els.outlineRaw.getAttribute("data-candidate") === null
    && /^已应用 2 个节点/.test(els.outlineMsg.textContent));

  const longHist = [];
  for(let i = 0; i < 8; i++) longHist.push({ role: "user", content: i + "：" + "乙".repeat(320) });
  store.set("nd_chat_custom_长文", JSON.stringify(longHist));
  const rtLong = recentFn("custom", "长文");
  t("长历史正文截到约 2000 字且保留尾部",
    rtLong.length > 0 && rtLong.length <= 2000
    && rtLong.indexOf("7：") >= 0 && rtLong.indexOf("0：") < 0);

  /* 无配置分支 */
  const applyBeforeNoCfg = calls.apply;
  const completeBeforeNoCfg = calls.complete;
  cfgMode = "empty";
  els.outlineRaw.value = "原稿";
  const okNoCfg = await generateFn("imported", "阿茶", card);
  t("无配置分支提示 llmNeedCfg(\"assist\") 且不调模型/不覆盖文本",
    okNoCfg === false && calls.needCfg === 1 && calls.needRole === "assist"
    && calls.complete === completeBeforeNoCfg && calls.apply === applyBeforeNoCfg
    && els.outlineRaw.value === "原稿" && els.outlineMsg.textContent.indexOf("小助手") >= 0);

  /* 空响应分支 */
  cfgMode = "ok";
  completeHandler = () => Promise.resolve("(空回复)");
  const parseBeforeEmpty = calls.parse;
  els.outlineRaw.value = "空响应前";
  const okEmpty = await generateFn("imported", "阿茶", card);
  t("空响应分支提示且不解析/不落盘",
    okEmpty === false && calls.parse === parseBeforeEmpty
    && calls.apply === applyBeforeNoCfg && els.outlineRaw.value === "空响应前"
    && els.outlineMsg.textContent.indexOf("返回为空") >= 0);

  /* 解析失败分支 */
  completeHandler = () => Promise.resolve("这是一段没有 Beat/Scene 的普通文本");
  els.outlineRaw.value = "解析失败前";
  const okBad = await generateFn("imported", "阿茶", card);
  t("解析失败分支提示且不落盘",
    okBad === false && calls.apply === applyBeforeNoCfg
    && els.outlineRaw.value === "解析失败前"
    && els.outlineMsg.textContent.indexOf("解析失败") >= 0);

  /* 并发与生成中状态 */
  let release;
  const pending = new Promise(res => { release = res; });
  completeHandler = () => pending;
  const completeBeforeBusy = calls.complete;
  els.outlineRaw.value = "并发前";
  const p1 = generateFn("imported", "阿茶", card);
  const busyDisabled = els.outlineGen.disabled;
  const busyText = els.outlineGen.textContent;
  const p2 = generateFn("imported", "阿茶", card);
  const r2 = await p2;
  t("生成中按钮禁用并显示「生成中…」",
    busyDisabled === true && busyText === "生成中…");
  t("并发重复点击被拦截：第二次直接返回 false 且不重复调模型",
    r2 === false && calls.complete === completeBeforeBusy + 1);
  release(raw);
  const r1 = await p1;
  t("并发结束后恢复按钮并保留候选未应用",
    r1 === true && els.outlineGen.disabled === false && els.outlineGen.textContent === "AI 生成大纲"
    && els.outlineRaw.value.indexOf("候选节点一") >= 0 && els.outlineRaw.getAttribute("data-candidate") === "1");
  completeHandler = null;

  /* 蒸馏 run 禁用 */
  bindFn("run_distill", "阿茶", card);
  const completeBeforeDistill = calls.complete;
  const okDistill = await generateFn("run_distill", "阿茶", card);
  t("蒸馏 run 按钮禁用且生成直接拒绝、不调模型",
    els.outlineGen.disabled === true && typeof els.outlineGen.onclick !== "function"
    && okDistill === false && calls.complete === completeBeforeDistill);

  console.log(`outline_gen: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})().catch(e => {
  console.log("FAIL: 未捕获异常", e && e.stack || e);
  process.exit(1);
});
