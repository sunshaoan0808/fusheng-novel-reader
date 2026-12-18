/* 快捷指令接线回归：prompt 3.0 段（always/once）/ 蓝图开关 / ST 路径 /
 * 发送时 consumeQuickOnce 消费口径 / 当前 scope 与 global / chat.js 静态接线。
 * 纯 Node + VM，不联网不调 LLM。 */
"use strict";
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

function mkCtx(){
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
  ["www/rp/rules.js", "www/rp/prompt.js", "www/rp/preset.js"].forEach(f =>
    vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f}));
  return ctx;
}

const ctx = mkCtx();
const P = vm.runInContext("RP_PROMPT", ctx);
const R = vm.runInContext("RP_RULES", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const scope = R.scopeKey("imported", "阿茶");
const HEADER = "【本轮快捷指令（一次性/常开，优先遵守；不要复述指令本身）】";

function mkQuick(id, name, content){
  return {id, name, content};
}
function qState(quicks, pending, persistent){
  return {quickInstructions: quicks,
    pendingInstructionIds: pending || [], persistentInstructionIds: persistent || []};
}

/* ---------- 1. 蓝图与预设位置 ---------- */
t("BP_DISABLEABLE 含 quick", P.blueprintKinds.includes("quick"));
t("四套预设 quick=3.0 且在 selfcheck 3.2 / rules_before 3.5 之前",
  ["classic", "lite", "immers", "narr"].every(k => {
    const o = P.PRESETS[k] && P.PRESETS[k].order;
    return o && o.quick === 3.0 && o.quick < o.selfcheck && o.quick < o.rules_before;
  }));
t("导出 quickTextsFor / consumeQuickOnce / buildQuickBlock 与 scope 助手",
  ["quickTextsFor", "consumeQuickOnce", "buildQuickBlock", "_quickScopeFor", "_quickCharacterKey"]
    .every(k => typeof P[k] === "function"));
t("_quickScopeFor 与 _rulesScopeFor 同口径",
  P._quickScopeFor(card, {}) === P._rulesScopeFor(card, {})
  && P._quickCharacterKey("nd_rp_rules_v1::imported::阿茶") === "imported::阿茶"
  && P._quickCharacterKey(card, {}) === "imported::阿茶");

/* ---------- 2. buildQuickBlock ---------- */
t("buildQuickBlock 空输入返回空串", P.buildQuickBlock([]) === "" && P.buildQuickBlock("") === "");
t("buildQuickBlock 输出标题与每条 - 行",
  P.buildQuickBlock(["简短回答", "别剧透"]) === HEADER + "\n- 简短回答\n- 别剧透");
t("buildQuickBlock 过滤空内容条目", P.buildQuickBlock(["  ", "有效"]) === HEADER + "\n- 有效");

/* ---------- 3. consumeQuickOnce ---------- */
R.clear(scope);
t("无 pending 时 consumeQuickOnce 返回 [] 且不新建 state",
  (() => {
    const out = P.consumeQuickOnce(card, {});
    return Array.isArray(out) && out.length === 0;
  })());

const quicks = [
  mkQuick("q1", "常开", "常开指令A"),
  mkQuick("q2", "临时", "临时指令B"),
  mkQuick("q3", "空", "   "),
  mkQuick("q4", "关闭", "关闭指令D")
];
R.save(scope, qState(quicks, ["q2", "q3"], ["q1"]));
const once1 = P.consumeQuickOnce(card, {});
t("consumeQuickOnce 取出 pending 非空内容", JSON.stringify(once1) === JSON.stringify(["临时指令B"]));
const saved1 = R.load(scope);
t("consumeQuickOnce 清空 pending 并保留 always",
  saved1.pendingInstructionIds.length === 0
  && JSON.stringify(saved1.persistentInstructionIds) === JSON.stringify(["q1"]));
t("consumeQuickOnce 状态已保存且不删 quick 定义",
  saved1.quickInstructions.length === 4
  && saved1.quickInstructions.some(q => q.id === "q2" && q.content === "临时指令B"));
t("重复调用 consumeQuickOnce 不重复返回", P.consumeQuickOnce(card, {}).length === 0);
t("空内容 pending 不会被返回", !once1.includes("   "));

/* ---------- 4. quickTextsFor 收集与顺序 ---------- */
R.save(scope, qState(quicks, [], ["q1"]));
t("quickTextsFor 只取 always 非空文本",
  JSON.stringify(P.quickTextsFor(card, {quickOnceTexts: ["临时指令B"]}))
    === JSON.stringify(["常开指令A", "临时指令B"]));
t("quickTextsFor 按 state.quickInstructions 顺序（不受 persistent 列表顺序影响）",
  (() => {
    const qs = [mkQuick("a", "A", "甲"), mkQuick("b", "B", "乙")];
    R.save(scope, qState(qs, [], ["b", "a"]));
    const got = P.quickTextsFor(card, {});
    return JSON.stringify(got) === JSON.stringify(["甲", "乙"]);
  })());
t("quickTextsFor 去重（同文多条/once 与 always 重复）",
  (() => {
    const qs = [mkQuick("a", "A", "同文"), mkQuick("b", "B", "同文")];
    R.save(scope, qState(qs, [], ["a", "b"]));
    const got = P.quickTextsFor(card, {quickOnceTexts: ["同文", "同文"]});
    return got.length === 1 && got[0] === "同文";
  })());
t("quickTextsFor 忽略空内容 once 文本",
  (() => {
    R.save(scope, qState([mkQuick("a", "A", "甲")], [], ["a"]));
    const got = P.quickTextsFor(card, {quickOnceTexts: ["  ", "乙"]});
    return JSON.stringify(got) === JSON.stringify(["甲", "乙"]);
  })());

/* ---------- 5. 只消费当前 scope / global 只读回落 ---------- */
R.clear(scope);
R.clear("global");
R.save("global", qState([mkQuick("g1", "全局常开", "全局常开G"), mkQuick("g2", "全局临时", "全局临时P")], ["g2"], ["g1"]));
R.save(scope, qState([mkQuick("c1", "当前常开", "当前常开C"), mkQuick("c2", "当前临时", "当前临时O")], ["c2"], ["c1"]));
const curOnce = P.consumeQuickOnce(card, {});
t("consumeQuickOnce 只消费当前 scope 的 pending",
  JSON.stringify(curOnce) === JSON.stringify(["当前临时O"])
  && R.load(scope).pendingInstructionIds.length === 0);
t("consumeQuickOnce 不消费 global 的 pending",
  JSON.stringify(R.load("global").pendingInstructionIds) === JSON.stringify(["g2"]));
t("当前 scope 有快捷指令时 quickTextsFor 不与 global 合并",
  (() => {
    const got = P.quickTextsFor(card, {quickOnceTexts: curOnce});
    return got.includes("当前常开C") && got.includes("当前临时O")
      && !got.includes("全局常开G") && !got.includes("全局临时P");
  })());
R.clear(scope);
t("当前 scope 无快捷指令定义时 quickTextsFor 只读回落 global",
  (() => {
    const got = P.quickTextsFor(card, {});
    return got.includes("全局常开G") && !got.includes("全局临时P");
  })());
t("当前 scope 为空时 consumeQuickOnce 不回落消费 global",
  P.consumeQuickOnce(card, {}).length === 0
  && JSON.stringify(R.load("global").pendingInstructionIds) === JSON.stringify(["g2"]));

/* ---------- 6. prompt 注入：无指令零变化 ---------- */
R.clear(scope);
R.clear("global");
const bNone = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无快捷指令不产生 quick 段",
  !bNone.stats.segTokens.quick && bNone.preview.indexOf(HEADER) < 0);

/* ---------- 7. prompt 注入：always + once ---------- */
R.save(scope, qState([mkQuick("a", "A", "常开文本A"), mkQuick("b", "B", "本轮临时B")], [], ["a"]));
const bAlways = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("always 注入标题与文本并计入 segTokens.quick",
  bAlways.preview.indexOf(HEADER) >= 0
  && bAlways.preview.indexOf("- 常开文本A") >= 0
  && (bAlways.stats.segTokens.quick || 0) > 0);
t("always quick 段排在 identity 之前（高优先级）",
  bAlways.preview.indexOf(HEADER) < bAlways.preview.indexOf("你是阿茶"));
const bOnce = P.buildMessages(card, {novel: "茶馆", history: [], quickOnceTexts: ["本轮临时B"]},
  {maxContext: 8192});
t("ctx.quickOnceTexts 进入 prompt（标题 + 条目）",
  bOnce.preview.indexOf(HEADER) >= 0 && bOnce.preview.indexOf("- 本轮临时B") >= 0);
const bOnceNoCtx = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("未传 ctx.quickOnceTexts 时不出现 once 文本", bOnceNoCtx.preview.indexOf("本轮临时B") < 0);

/* ---------- 8. 蓝图关闭 ---------- */
P.setBlueprintSeg("quick", false);
const bOff = P.buildMessages(card, {novel: "茶馆", history: [], quickOnceTexts: ["本轮临时B"]},
  {maxContext: 8192});
t("蓝图关闭 quick 后 always/once 都不注入",
  bOff.preview.indexOf(HEADER) < 0 && bOff.preview.indexOf("常开文本A") < 0
  && bOff.preview.indexOf("本轮临时B") < 0 && !bOff.stats.segTokens.quick);
P.setBlueprintSeg("quick", true);
const bBack = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图重新开启后恢复注入", bBack.preview.indexOf(HEADER) >= 0 && bBack.preview.indexOf("常开文本A") >= 0);

/* ---------- 9. ST 路径 ---------- */
const stPreset = {name: "st-quick-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: [], quickOnceTexts: ["本轮临时B"]},
  {maxContext: 8192, stPreset});
const stAll = bSt.messages.map(m => m.content).join("\n");
t("ST 路径注入 quick 段（always/once）",
  stAll.indexOf(HEADER) >= 0 && stAll.indexOf("- 常开文本A") >= 0
  && stAll.indexOf("- 本轮临时B") >= 0);
t("ST 路径 quick 排在角色人设之前",
  stAll.indexOf(HEADER) < stAll.indexOf("你是阿茶"));
P.setBlueprintSeg("quick", false);
const bStOff = P.buildMessages(card, {novel: "茶馆", history: [], quickOnceTexts: ["本轮临时B"]},
  {maxContext: 8192, stPreset});
const stOffAll = bStOff.messages.map(m => m.content).join("\n");
t("ST 路径蓝图关闭 quick 后不插条目",
  stOffAll.indexOf(HEADER) < 0 && stOffAll.indexOf("本轮临时B") < 0);
P.setBlueprintSeg("quick", true);
const promptSrc = fs.readFileSync("www/rp/prompt.js", "utf8");
t("prompt 实现 _quickScopeFor 并复用 RP_VARS.scopeFor/RP_RULES.scopeKey",
  /function _quickScopeFor\(/.test(promptSrc) && /RP_VARS\.scopeFor\(/.test(promptSrc)
  && /RP_RULES\.scopeKey\(/.test(promptSrc) && /function _quickCharacterKey\(/.test(promptSrc));
t("prompt 用 quickTextsFor + buildQuickBlock 并 add(\"quick\", ...)",
  /RP_RULES\.load\(/.test(promptSrc) && /function buildQuickBlock\(/.test(promptSrc)
  && /add\("quick", __quickText\)/.test(promptSrc));
t("ST 快捷指令条目为 marker:false + group:App 分段",
  /name: "快捷指令"[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(promptSrc));

/* ---------- 10. chat.js 静态接线 ---------- */
const chatSrc = fs.readFileSync("www/rp/chat.js", "utf8");
function bodyBetween(src, startMark, endMark){
  const s = src.indexOf(startMark);
  const e = src.indexOf(endMark, s + startMark.length);
  return (s >= 0 && e > s) ? src.slice(s, e) : "";
}
const sendBody = bodyBetween(chatSrc, "async function send(runId, name, text, opts){", "/* regenerate：");
const groupBody = bodyBetween(chatSrc, "async function sendGroup(runId, members, speakers, text, opts){", "/* 群聊单发言人生成");
const genBody = bodyBetween(chatSrc, "async function genOneSpeaker(", "/* 群聊重生最后一条");
const hostBody = bodyBetween(chatSrc, "async function sendGroupHost(", "/* 穿越发送一轮");
const regenBody = bodyBetween(chatSrc, "async function regenerate(", "function swipe(");
const travBody = chatSrc.slice(chatSrc.indexOf("async function sendTraverse("));
t("单聊 send 在 buildMessages 前调用 consumeQuickOnce",
  sendBody.includes("RP_PROMPT.consumeQuickOnce")
  && sendBody.indexOf("consumeQuickOnce") < sendBody.indexOf("RP_PROMPT.buildMessages"));
t("单聊 send 把 quickOnceTexts 传入 buildMessages ctx",
  /quickOnceTexts:\s*__quickOnceTexts/.test(sendBody));
t("群聊 sendGroup 调用 consumeQuickOnce 并传给发言人",
  groupBody.includes("RP_PROMPT.consumeQuickOnce")
  && groupBody.includes("_quickOnceTexts: __groupQuickOnce"));
t("genOneSpeaker 把 _quickOnceTexts 以 quickOnceTexts 传入 buildMessages ctx",
  genBody.includes("_quickOnceTexts") && genBody.includes("quickOnceTexts:"));
t("sendGroupHost 校验通过后调用 consumeQuickOnce 并注入构建 ctx",
  hostBody.includes("RP_PROMPT.consumeQuickOnce")
  && hostBody.includes("_quickOnceTexts: __hostQuickOnce")
  && hostBody.indexOf("consumeQuickOnce") < hostBody.indexOf("genOneSpeaker("));
t("regenerate 真实发请求前也消费 once",
  regenBody.includes("RP_PROMPT.consumeQuickOnce")
  && /quickOnceTexts:\s*__quickOnceTexts/.test(regenBody)
  && regenBody.indexOf("consumeQuickOnce") < regenBody.indexOf("RP_PROMPT.buildMessages"));
t("traverse 明确注释未接入原因且不强行消费",
  travBody.includes("未接入 traverse") && !travBody.includes("consumeQuickOnce"));

console.log(`quick_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
