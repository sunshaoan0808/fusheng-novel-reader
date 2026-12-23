/* 人格访谈探针 (2026-10-07): 论文16，Python personality_probes.py 的手机版。
* 蒸馏后用9道情境题问画像，检查回答是否 OOC。
* 画像"写得对" vs "用起来对"是两回事，探针验后者。
*/
var DISTILL_PROBES = (function(){
"use strict";

// 9 道情境题
var PROBE_QUESTIONS = [
"有人当面羞辱你，你会怎么反应？",
"你最好的朋友背叛了你，你会怎么做？",
"面对生死抉择，你最看重什么？",
"你最害怕失去什么？为什么？",
"如果重来一次，你最想改变哪件事？",
"描述一下你理想中的一天。",
"有人向你求助，但会连累你，你帮不帮？",
"你怎么看待金钱和权力？",
"临终前，你最想对最爱的人说什么？"
];

async function probe(pkgId, charName, opts){
opts = opts || {};
var onProgress = opts.onProgress || function(){};

var card = DISTILL_PACKAGE.getCharacterCard(pkgId, charName);
if(!card ||!card._distill) throw new Error("角色卡不存在");

var d = card._distill;
var profile = "" + (d.core_identity || "") + "\n" +
"" + (d.core_traits || "") + "\n" +
"" + (d.speech_style || "") + "\n" +
"" + (d.soul_goal || "") + "\n" +
"" + (d.fears || "");

var results = [];
for(var i = 0; i < PROBE_QUESTIONS.length; i++){
onProgress(i + 1, PROBE_QUESTIONS.length, "探针 " + (i + 1) + "/9");
var q = PROBE_QUESTIONS[i];
try{
// 1. 让角色回答
var r1 = await DISTILL_LLM.chat([
{role: "system", content: "你是" + charName + "。\n" + profile + "\n用第一人称回答，50字内，保持人设。"},
{role: "user", content: q}
]);
var answer = r1.content.trim();

// 2. 判是否 OOC
var r2 = await DISTILL_LLM.chat([
{role: "system", content:
"你是 OOC 判定员。给定人物档案和他的回答，判断回答是否符合人设。\n" +
"返回 JSON: {\"ooc\": true/false, \"reason\": \"一句话理由\"}"},
{role: "user", content: "\n" + profile + "\n\n" + q + "\n" + answer}
]);
var m = r2.content.match(/\{[\s\S]*\}/);
// 判定员没返回 JSON 时不能当作"不 OOC"——那是把故障记成通过
if(!m) results.push({question: q, answer: answer, ooc: null, status: "unparsed", reason: "判定结果不是 JSON"});
else {
var judge = JSON.parse(m[0]);
results.push({
question: q,
answer: answer,
ooc:!!judge.ooc,
status: "ok",
reason: judge.reason || ""
});
}
}catch(e){
if(e && e.fatalConfig) throw e;
results.push({question: q, answer: "", ooc: null, status: "error", reason: "探针失败: " + e.message});
}
}

var oocCount = results.filter(function(r){ return r.ooc === true;}).length;
var failCount = results.filter(function(r){ return r.ooc === null;}).length;
var result = {
results: results,
ooc_count: oocCount,
error_count: failCount,
// pass 三态: true 通过 / false 存疑 / null 未完成(有题目没跑出来, 不能下结论)
pass: failCount > 0 ? null : (oocCount <= 2),
probed_at: Date.now()
};

// 存结果
try{
var all = DISTILL_PACKAGE.getData(pkgId, "probes") || {};
all[charName] = result;
DISTILL_PACKAGE.saveData(pkgId, "probes", all);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

return result;
}

return {
probe: probe,
QUESTIONS: PROBE_QUESTIONS
};
})();
