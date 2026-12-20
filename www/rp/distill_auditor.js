/* 审计员 (2026-10-07): 借鉴 Talkie ai_novel_agent_auditor。
* 生成后自动审计：逻辑矛盾、人设冲突、与原文矛盾。
* 纯 LLM，一次调用审一个人。
*/
var DISTILL_AUDITOR = (function(){
"use strict";

/* 审计送审文本 (2026-12-12 审计 #19): 旧实现整份档案 slice(0,5000),
 * 95 字段的档案只审到前 60 来个字段, 后面的核心字段 (状态弧光/红线等)
 * 完全没送审。现改为: 核心/高风险字段优先全量送审, 其余字段按原顺序
 * 续接, 超限部分丢弃并在结果 coverage 里标注未覆盖面。上限抬到 12000,
 * 仍只发一次调用, 调用量不变。 */
var AUDIT_TEXT_LIMIT = 12000;
var AUDIT_CORE_FIELDS = [
  "core_identity", "story_role", "faction_position", "core_traits", "fatal_flaw",
  "soul_goal", "hidden_desire", "inner_conflict", "moral_bottom_line", "ooc_redline",
  "key_bonds", "foil_pairs", "life_timeline", "arc_type", "timeline_stage",
  "arc_start", "arc_mid", "arc_end", "speech_style", "signature_phrases",
  "typical_lines", "emotion_model", "stress_response", "anger_triggers", "action_pattern",
  "decision_rules", "self_cognition", "private_self", "worldview", "values",
  "contradiction_note"
];
function auditFieldPriority(k){
  var i = AUDIT_CORE_FIELDS.indexOf(k);
  return i < 0 ? AUDIT_CORE_FIELDS.length : i;
}
/* 纯函数 (供测试): 按优先级拼送审文本, 返回已送/未送字段清单。 */
function buildAuditText(distill, limit){
  limit = limit || AUDIT_TEXT_LIMIT;
  var entries = [];
  Object.keys(distill || {}).forEach(function(k, idx){
    var v = distill[k];
    if(typeof v !== "string") return;
    v = v.replace(/\[(canon|ref|inference|unknown)(:[a-z0-9_\-]+)?\]/gi, "");
    if(!v) return;
    entries.push({k: k, line: k + ": " + v, idx: idx});
  });
  entries.sort(function(a, b){
    var pa = auditFieldPriority(a.k), pb = auditFieldPriority(b.k);
    if(pa !== pb) return pa - pb;
    return a.idx - b.idx;
  });
  var text = "", sent = [], omitted = [];
  entries.forEach(function(e){
    var next = text ? text + "\n" + e.line : e.line;
    if(next.length <= limit){ text = next; sent.push(e.k); }
    else omitted.push(e.k);
  });
  return {text: text, sentFields: sent, omittedFields: omitted,
    totalFields: entries.length, truncated: omitted.length > 0};
}

async function audit(pkgId, charName, opts){
opts = opts || {};
var onProgress = opts.onProgress || function(){};

var card = DISTILL_PACKAGE.getCharacterCard(pkgId, charName);
if(!card ||!card._distill) throw new Error("角色卡不存在");

onProgress("审计 " + charName + "...");

// 档案文本 (去引用标注, 核心字段优先, 超限标注未覆盖面)
var built = buildAuditText(card._distill, AUDIT_TEXT_LIMIT);
var md = built.text;

try{
var r = await DISTILL_LLM.chat([
{role: "system", content:
"你是人物档案审计员。检查档案中的逻辑问题。\n" +
"检查项：\n" +
"1. 内部矛盾：同一档案前后矛盾（如：前面说冷漠，后面说热情）\n" +
"2. 逻辑错误：年龄/身份/时间线不合理\n" +
"3. 过度推断：明显超出原文的臆测\n" +
"返回 JSON: {\"issues\": [{\"type\": \"contradiction|logic|overinfer\", \"field\": \"字段名\", \"desc\": \"问题描述\", \"severity\": \"high|medium|low\"}], \"pass\": true/false}\n" +
"没问题就返回空 issues。"},
{role: "user", content: "" + charName + "\n\n\n" + md}
]);
var m = r.content.match(/\{[\s\S]*\}/);
// 模型没按 JSON 返回 ≠ 审计通过。旧代码返回 pass:true, 于是"审计失败"在界面上显示成"✅ 全员通过"。
if(!m) return {issues: [], pass: null, status: "unparsed", error: "审计结果不是 JSON"};
var obj = JSON.parse(m[0]);
var result = {
issues: obj.issues || [],
pass: obj.pass!== false &&!(obj.issues || []).some(function(i){ return i.severity === "high";}),
status: "ok",
audited_at: Date.now(),
/* 送审覆盖面: 未截断时 sent == total; 截断时 omitted 列出没审到的字段 */
coverage: {
sent: built.sentFields.length,
total: built.totalFields,
omitted: built.omittedFields,
truncated: built.truncated
}
};
// 存审计结果
try{
var all = DISTILL_PACKAGE.getData(pkgId, "audits") || {};
all[charName] = result;
DISTILL_PACKAGE.saveData(pkgId, "audits", all);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return result;
}catch(e){
if(e && e.fatalConfig) throw e;
// fail-open 会让"LLM 全挂"显示成"✅ 全员通过", 这里必须区分"通过"与"未完成"
return {issues: [], pass: null, status: "error", error: e.message};
}
}

async function auditAll(pkgId, charNames, opts){
opts = opts || {};
var onProgress = opts.onProgress || function(){};
var results = {};
/* 内层 audit() 的进度是纯字符串口径（"审计 X..."），与 UI 的 (i, n, msg) 三参口径不同：
 * opts 原样透传会让内层那句覆盖进度行、序号/总数印成 undefined（2026-11-02 截图）。
 * auditAll 自己已逐人报进度，转交时摘掉 onProgress。 */
var innerOpts = Object.assign({}, opts, {onProgress: function(){}});
for(var i = 0; i < charNames.length; i++){
onProgress(i + 1, charNames.length, "审计 " + charNames[i]);
results[charNames[i]] = await audit(pkgId, charNames[i], innerOpts);
}
return results;
}

/* 审计问题 → 改动单请求文本（纯函数，可测）。
 * 审计结果此前只写不读：审完关掉页面等于白审。UI 的「按此修订」按钮
 * 拿这段文本走 DISTILL_CHANGE.proposeChange 生成修订提案，用户确认后落卡。 */
function fixRequest(issue){
issue = issue || {};
var parts = ["修订审计发现的问题"];
var tag = [issue.type, issue.severity].filter(Boolean).join("/");
if(tag) parts[0] += "（" + tag + "）";
parts[0] += "：" + (issue.desc || "");
var req = parts[0];
if(issue.field) req += "（审计定位字段：" + issue.field + "）";
req += "。请只针对这一问题修订相关字段，消除矛盾或过度推断，保持档案其余设定与原文实证不变。";
return req;
}

return {
audit: audit,
auditAll: auditAll,
fixRequest: fixRequest,
_buildAuditText: buildAuditText,
AUDIT_TEXT_LIMIT: AUDIT_TEXT_LIMIT
};
})();
