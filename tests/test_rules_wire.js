/* RP_RULES 写作规则接线回归：prompt 三位置注入 / 无规则零变化 / 蓝图开关 /
 * scope 与 global 回落（不合并）/ ST 路径 / RP_VARS scope 口径 / 旧 Horon API 保留 /
 * 档案页「写作规则」面板静态接线与转义/无内联事件。纯 Node + VM，不联网不调 LLM。 */
"use strict";
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if(ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

const html = fs.readFileSync("www/index.html", "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 已加载 rp/rules.js", scripts.includes("rp/rules.js"));

function mkCtx(withVars){
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = { console: {log(){}, warn(){}, error(){}, info(){}}, JSON, Math, Date,
    parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    localStorage, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [];
  if(withVars) files.push("www/rp/vars.js");
  files.push("www/rp/rules.js", "www/rp/prompt.js", "www/rp/preset.js");
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f}));
  return ctx;
}

const ctx = mkCtx(false);
const P = vm.runInContext("RP_PROMPT", ctx);
const R = vm.runInContext("RP_RULES", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
const HEAD_BEFORE = "【其他资料：世界底色】";
const HEAD_PROMPT = "【文风：清冷文风】";
const HEAD_CHAT = "【强制限制：禁剧透】";
const BODY_BEFORE = "保持民国茶馆口吻，不写现代词。";
const BODY_PROMPT = "短句克制，留白优先。";
const BODY_CHAT = "不要提前透露结局真相。";

function mkRule(name, type, content, position, enabled){
  let r = R.createRule(name, type);
  r.content = content;
  if(position) r.position = position;
  if(enabled === false) r.enabled = false;
  return R.normalizeRule(r);
}

/* ---------- 1. 蓝图与预设有 rules 位置 ---------- */
t("BP_DISABLEABLE 含 rules_before/rules_prompt/rules_chat",
  ["rules_before", "rules_prompt", "rules_chat"].every(k => P.blueprintKinds.includes(k)));
t("四套预设都含 rules_before(3.5) 与 rules_prompt(7.5) 且位置正确",
  ["classic", "lite", "immers", "narr"].every(k => {
    const o = P.PRESETS[k] && P.PRESETS[k].order;
    return o && o.rules_before === 3.5 && o.rules_prompt === 7.5
      && o.rules_before < o.calendar && o.rules_before < o.identity
      && o.rules_prompt > o.persona && o.rules_prompt > o.sysprompt
      && o.rules_prompt < o.tags;
  }));

/* ---------- 2. 无规则：零变化 ---------- */
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const bNone = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无规则时不产生 rules 段/消息",
  !bNone.stats.segTokens.rules_before && !bNone.stats.segTokens.rules_prompt
  && !bNone.stats.segTokens.rules_chat
  && bNone.preview.indexOf("【文风：") < 0 && bNone.preview.indexOf("【强制限制：") < 0
  && bNone.preview.indexOf("【其他资料：") < 0);
t("无规则时不追加末尾 system 规则消息",
  bNone.messages.length === 2
  && bNone.messages[0].role === "system" && bNone.messages[1].role === "system"
  && !/禁剧透|清冷文风|世界底色/.test(bNone.messages.map(m => m.content).join("\n")));

/* ---------- 3. 当前 scope 三规则注入 ---------- */
const scope = R.scopeKey("imported", "阿茶");
const beforeRule = mkRule("世界底色", "other", BODY_BEFORE);
const promptRule = mkRule("清冷文风", "style", BODY_PROMPT);
const chatRule = mkRule("禁剧透", "restriction", BODY_CHAT);
R.save(scope, {rules: [beforeRule, promptRule, chatRule]});
const b1 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("before 规则标题与内容注入 prompt", b1.preview.indexOf(HEAD_BEFORE) >= 0 && b1.preview.indexOf(BODY_BEFORE) >= 0);
t("prompt 规则标题与内容注入 prompt", b1.preview.indexOf(HEAD_PROMPT) >= 0 && b1.preview.indexOf(BODY_PROMPT) >= 0);
t("chat 规则标题与内容追加到最终 messages 末尾",
  b1.messages.length === 3
  && b1.messages[b1.messages.length - 1].role === "system"
  && b1.messages[b1.messages.length - 1].content.indexOf(HEAD_CHAT) >= 0
  && b1.messages[b1.messages.length - 1].content.indexOf(BODY_CHAT) >= 0
  && b1.preview.indexOf(HEAD_CHAT) >= 0);
t("chat 规则不塞进 systemParts（首条 system 不含 chat 规则）",
  b1.messages[0].content.indexOf(HEAD_CHAT) < 0 && b1.messages[0].content.indexOf(BODY_CHAT) < 0);
t("rules_before 排在 identity 前，rules_prompt 排在其后",
  b1.preview.indexOf(HEAD_BEFORE) < b1.preview.indexOf("你是阿茶")
  && b1.preview.indexOf(HEAD_PROMPT) > b1.preview.indexOf("你是阿茶"));
t("三组规则计入 segTokens",
  (b1.stats.segTokens.rules_before || 0) > 0
  && (b1.stats.segTokens.rules_prompt || 0) > 0
  && (b1.stats.segTokens.rules_chat || 0) > 0);
t("注入文本与 groupForInjection + renderRuleText 输出一致",
  b1.preview.indexOf(R.renderRuleText(beforeRule)) >= 0
  && b1.preview.indexOf(R.renderRuleText(promptRule)) >= 0
  && b1.messages[b1.messages.length - 1].content === R.renderRuleText(chatRule));
const grp = R.groupForInjection([beforeRule, promptRule, chatRule]);
t("VM 运行 groupForInjection 分组正确且 renderRuleText 保留原标题",
  grp.before.length === 1 && grp.prompt.length === 1 && grp.chat.length === 1
  && grp.before[0].text === R.renderRuleText(beforeRule)
  && grp.prompt[0].text === R.renderRuleText(promptRule)
  && grp.chat[0].text === R.renderRuleText(chatRule)
  && grp.prompt[0].header === HEAD_PROMPT);

/* ---------- 4. 禁用规则不注入 ---------- */
const disabledRule = mkRule("不启用", "style", "禁用规则内容不应出现。", "prompt", false);
R.save(scope, {rules: [beforeRule, disabledRule]});
const bDis = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("停用规则不注入", bDis.preview.indexOf("禁用规则内容不应出现") < 0 && bDis.preview.indexOf("不启用") < 0);

/* ---------- 5. 蓝图关闭 ---------- */
R.save(scope, {rules: [beforeRule, promptRule, chatRule]});
P.setBlueprintSeg("rules_before", false);
const bOffBefore = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭 rules_before 只关 before 组",
  bOffBefore.preview.indexOf(HEAD_BEFORE) < 0
  && bOffBefore.preview.indexOf(HEAD_PROMPT) >= 0
  && bOffBefore.messages[bOffBefore.messages.length - 1].content.indexOf(HEAD_CHAT) >= 0);
P.setBlueprintSeg("rules_prompt", false);
P.setBlueprintSeg("rules_chat", false);
const bOffAll = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭三组后全部规则不注入（段与末尾消息都不产生）",
  bOffAll.preview.indexOf(HEAD_BEFORE) < 0 && bOffAll.preview.indexOf(HEAD_PROMPT) < 0
  && bOffAll.preview.indexOf(HEAD_CHAT) < 0
  && !bOffAll.stats.segTokens.rules_before && !bOffAll.stats.segTokens.rules_prompt
  && !bOffAll.stats.segTokens.rules_chat
  && !bOffAll.messages.some(m => m.content.indexOf(HEAD_CHAT) >= 0));
["rules_before", "rules_prompt", "rules_chat"].forEach(k => P.setBlueprintSeg(k, true));
const bBack = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图重新开启后恢复注入", bBack.preview.indexOf(HEAD_BEFORE) >= 0 && bBack.preview.indexOf(HEAD_PROMPT) >= 0);

/* ---------- 6. scope 隔离与 global 回落（不合并） ---------- */
const otherScope = R.scopeKey("imported", "别人");
const otherRule = mkRule("别人规则", "style", "只属于别人的规则内容", "prompt");
R.save(otherScope, {rules: [otherRule]});
const bOther = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("别的 chat scope 规则不串注入", bOther.preview.indexOf("只属于别人的规则内容") < 0);

R.clear(scope);
const globalRule = mkRule("全局规则", "other", "global 兜底规则内容", "before");
R.save("global", {rules: [globalRule]});
const bFallback = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("当前 scope 无规则时回落 global 规则",
  bFallback.preview.indexOf("【其他资料：全局规则】") >= 0
  && bFallback.preview.indexOf("global 兜底规则内容") >= 0);
const curOnly = mkRule("当前规则", "style", "当前 scope 专属规则内容", "prompt");
R.save(scope, {rules: [curOnly]});
const bCur = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("当前 scope 有规则时只用当前 scope，不与 global 合并",
  bCur.preview.indexOf("当前 scope 专属规则内容") >= 0
  && bCur.preview.indexOf("global 兜底规则内容") < 0
  && bCur.preview.indexOf("【其他资料：全局规则】") < 0);
R.save(scope, {rules: [beforeRule, promptRule, chatRule]});

/* ---------- 7. ST 预设路径 ---------- */
const stPreset = {name: "st-rules-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stAll = bSt.messages.map(m => m.content).join("\n");
t("ST 路径注入 rules_before/rules_prompt/rules_chat 三组",
  stAll.indexOf(HEAD_BEFORE) >= 0 && stAll.indexOf(BODY_BEFORE) >= 0
  && stAll.indexOf(HEAD_PROMPT) >= 0 && stAll.indexOf(BODY_PROMPT) >= 0
  && bSt.messages[bSt.messages.length - 1].role === "system"
  && bSt.messages[bSt.messages.length - 1].content.indexOf(HEAD_CHAT) >= 0);
["rules_before", "rules_prompt", "rules_chat"].forEach(k => P.setBlueprintSeg(k, false));
const bStOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stOffAll = bStOff.messages.map(m => m.content).join("\n");
t("ST 路径蓝图关闭三组后不插规则条目",
  stOffAll.indexOf(HEAD_BEFORE) < 0 && stOffAll.indexOf(HEAD_PROMPT) < 0
  && stOffAll.indexOf(HEAD_CHAT) < 0);
["rules_before", "rules_prompt", "rules_chat"].forEach(k => P.setBlueprintSeg(k, true));

/* ST 插入条目形态 marker:false + group:App 分段 */
const promptSrc = fs.readFileSync("www/rp/prompt.js", "utf8");
t("prompt 实现 _rulesScopeFor 并复用 RP_VARS.scopeFor 前缀转换",
  /function _rulesScopeFor\(/.test(promptSrc)
  && /RP_VARS\.scopeFor\(/.test(promptSrc)
  && /RP_RULES\.scopeKey\(/.test(promptSrc)
  && promptSrc.includes("nd_rp_vars_v1::"));
t("prompt 用 RP_RULES.resolveRules + characterKey runId::name + 回落 global 注释",
  /RP_RULES\.resolveRules\(/.test(promptSrc)
  && /_rulesCharacterKey\(/.test(promptSrc)
  && promptSrc.includes('"nd_rp_rules_v1::"')
  && promptSrc.includes("回落") && promptSrc.includes("不合并"));
t("ST 写作规则条目为 marker:false + group:App 分段",
  /name: "写作规则·前置"[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(promptSrc)
  && /name: "写作规则·提示"[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(promptSrc));

/* ---------- 8. 加载 RP_VARS 时的 scope 口径（single/group 前缀转换） ---------- */
const ctxV = mkCtx(true);
const PV = vm.runInContext("RP_PROMPT", ctxV);
const RV = vm.runInContext("RP_RULES", ctxV);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctxV);
const vScope = RV.scopeKey("imported", "阿茶");
const vRule = (()=>{ let r = RV.createRule("变量仓口径", "style"); r.content = "VARS_SCOPE_RULE"; return RV.normalizeRule(r); })();
RV.save(vScope, {rules: [vRule]});
const bV = PV.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有 RP_VARS 时 single chat 仍读 rules scopeKey 口径", bV.preview.indexOf("VARS_SCOPE_RULE") >= 0);
vm.runInContext("CHAT = {mode:'group', members:['乙','甲']};", ctxV);
const gScope = RV.scopeKey("group", ["乙","甲"].map(x=>encodeURIComponent(x)).sort().join("|"));
const gRule = (()=>{ let r = RV.createRule("群聊规则", "style"); r.content = "GROUP_SCOPE_RULE"; return RV.normalizeRule(r); })();
RV.save(gScope, {rules: [gRule]});
const bG = PV.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("group 模式 scope 与 vars 前缀转换一致", bG.preview.indexOf("GROUP_SCOPE_RULE") >= 0);

/* ---------- 9. 旧 Horon API 保留且未被覆盖 ---------- */
const legacyNames = ["result", "isResult", "emit", "events", "clearEvents", "touch", "note",
  "auditOf", "auditReport", "resetAudit", "enqueue", "pending", "drain", "ack", "fail",
  "clearQueue", "generation", "bumpGeneration", "capture", "isCurrent", "resetAll"];
t("旧 Horon API 全部仍存在且为函数", legacyNames.every(n => typeof R[n] === "function"));
const resOld = R.result("wire.rule", false, {reason: "blocked", missing: ["x"]});
const evOld = R.emit("user_message", {text: "hi"}, "wire-scope");
const qOld = R.enqueue("wire-scope", {source: "wire", text: "旧通知"});
t("旧 Horon result/emit/enqueue 行为未被新接口覆盖",
  resOld.ok === false && resOld.ruleId === "wire.rule" && resOld.status === "blocked"
  && evOld && evOld.type === "user_message" && evOld.seq >= 1
  && qOld && qOld.status === "pending" && R.pending("wire-scope").length >= 1);
t("新写作规则 API 同时存在",
  ["load", "save", "loadPlans", "savePlans", "createRule", "normalizeRule", "resolveRules",
    "groupForInjection", "renderRuleText", "renderAutoQuestion", "scopeKey"].every(n => typeof R[n] === "function"));

/* ---------- 10. 档案页写作规则面板静态接线 ---------- */
const ac = fs.readFileSync("www/js/app_character.js", "utf8");
t("档案页含「写作规则」面板标识与表单控件",
  ac.includes("写作规则") && ac.includes('id="rulesPanel"')
  && ac.includes('id="rulesMeta"') && ac.includes('id="rulesList"')
  && ac.includes('id="rulesGlobalList"') && ac.includes('id="rulesNewName"')
  && ac.includes('id="rulesNewType"') && ac.includes('id="rulesNewContent"')
  && ac.includes('id="rulesNewPosition"') && ac.includes('id="rulesNewRole"')
  && ac.includes('id="rulesNewDepth"') && ac.includes('id="rulesNewEnabled"')
  && ac.includes('id="rulesAdd"') && ac.includes('id="rulesMsg"'));
t("档案页调用 RP_RULES.createRule/normalizeRule/load/save/renderAutoQuestion",
  /RP_RULES\.createRule\(/.test(ac) && /RP_RULES\.normalizeRule\(/.test(ac)
  && /RP_RULES\.load\(/.test(ac) && /RP_RULES\.save\(/.test(ac)
  && /RP_RULES\.renderAutoQuestion\(/.test(ac));
t("档案页 rulesScopeFor 与 vars/rules 同口径",
  /function rulesScopeFor\(/.test(ac) && /RP_VARS\.scopeFor\(/.test(ac)
  && /RP_RULES\.scopeKey\(/.test(ac) && ac.includes("nd_rp_rules_v1::"));
t("面板放在历法面板后、档案区块在历法区块后",
  ac.indexOf("function calendarPanelBind(") < ac.indexOf("function rulesScopeFor(")
  && ac.indexOf("function rulesScopeFor(") < ac.indexOf("window.openCardArchive")
  && ac.indexOf("/* 1f. 2026-12-18 历法") < ac.indexOf("/* 1g. 2026-12-18 写作规则")
  && ac.indexOf("/* 1g. 2026-12-18 写作规则") < ac.indexOf("/* 2. 世界书"));
const panelStart = ac.indexOf("/* ============ 写作规则");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1g. 2026-12-18 写作规则");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("写作规则面板与档案区块无内联事件",
  panelBlock.length > 0 && archiveBlock.length > 0
  && !/\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock));
t("写作规则按钮用 data-rules-act/data-id/data-scope + addEventListener",
  panelBlock.includes("data-rules-act=") && panelBlock.includes('data-id="${esc(id)}"')
  && panelBlock.includes('data-scope="${esc(scope)}"')
  && panelBlock.includes('addEventListener("click"') && panelBlock.includes('addEventListener("change"'));
t("写作规则动态文本全部走 esc/textContent",
  panelBlock.includes("${esc(name") && panelBlock.includes("${esc(content)}")
  && panelBlock.includes("${esc(id)}") && panelBlock.includes("${esc(scope)}")
  && panelBlock.includes('el.textContent = msg || ""')
  && archiveBlock.includes("${esc(rulesMetaHTML(")
  && !/\$\{\s*(name|content|id|scope|type|pos|role|enabled|aq)\s*\}/.test(panelBlock));

console.log(`rules_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
