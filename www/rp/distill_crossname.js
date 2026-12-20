/* 串名防线第二步 (2026-12-03): 高危字段主语分诊 -> LLM 裁判复核。
 * 第一步 (parseFullProfile 别名感知选段) 防的是"整段拿错"; 本步防的是
 * "段拿对了、字段值里写的是别人的事": 画像组装完成后, 先用确定性规则
 * 分诊 (只分诊、不定罪), 再把被标记字段连同证据交给裁判模型判定,
 * 判 cross 的字段才清空。裁判失败/解析失败一律保留字段记 unverified,
 * 绝不阻塞蒸馏主流程。分诊纯本地计算; 无标记的角色零额外 LLM 调用。
 * 接线: distill_core.js 的 distillNovelFull 收尾段在 final 组装后调用
 * reviewProfiles, 结果挂 final.crossnameStripped / crossnameUnverified
 * (不可枚举, 与 parseStats 同挂法)。本模块不在场时主流程自动跳过。 */
var DISTILL_CROSSNAME = (function(){
"use strict";

/* 高危字段名单: 身份/经历类。入选口径: 字段值的主语理应是角色本人,
 * 一旦整段在讲别人就是串名。
 * - 合成字段 (buildFinalFor 顶层拼装): brief_intro / key_events / arc_summary
 * - 身份类 (基础身份定位组 + 社会经济补足): core_identity / faction_position /
 *   world_belong / story_role / identity_anchor / socio_economics
 * - 经历类 (legacy 背景 + 根源底层组): background / background_imprint /
 *   life_experience / trauma_scar
 * - 经历类 (生平与社会组): life_timeline / social_soil
 * - 经历类 (弧光三段 + 出场前): arc_start / arc_mid / arc_end / pre_intro
 * - 性格/心理类 (审计 #9 扩围): 性格心理组 (core_traits / temperament_type /
 *   big_five / self_cognition / private_self / disguise_switch / shadow_side /
 *   fatal_flaw / pressure_truth)、情感应激组 (emotion_model / fear_triggers /
 *   stress_response / anger_style / joy_style / grievance_style / inner_conflict)、
 *   思维决策组 (thinking_style / cognitive_limits / decision_rules / reward_logic)、
 *   信念价值组 (soul_goal / hidden_desire / inner_need / values / worldview /
 *   belief_anchor / moral_bottom_line / moral_position / restraint_threshold)。
 *   这些字段同样以角色本人为主语, 整段写别人也是串名; 原先只复核 19 个
 *   身份/经历字段, 性格/心理类串名无人复核。
 * 明确排除: relationships_summary / others_impression / key_bonds /
 * foil_pairs (天然写别人), reputation (外界评价, 与他人印象同族),
 * 能力/语言/物品类字段 (主语归属不是其语义)。 */
var HIGH_RISK_FIELDS = [
  "brief_intro", "key_events", "arc_summary",
  "core_identity", "faction_position", "world_belong", "story_role", "identity_anchor", "socio_economics",
  "background", "background_imprint", "life_experience", "trauma_scar",
  "life_timeline", "social_soil",
  "arc_start", "arc_mid", "arc_end", "pre_intro",
  "core_traits", "temperament_type", "big_five", "self_cognition", "private_self",
  "disguise_switch", "shadow_side", "fatal_flaw", "pressure_truth",
  "emotion_model", "fear_triggers", "stress_response", "anger_style", "joy_style", "anger_triggers",
  "grievance_style", "inner_conflict",
  "thinking_style", "cognitive_limits", "decision_rules", "reward_logic",
  "soul_goal", "hidden_desire", "inner_need", "values", "worldview",
  "belief_anchor", "moral_bottom_line", "moral_position", "restraint_threshold"
];

/* 裁判单字段文本上限: 只限发给裁判的副本, 不动原字段 */
var JUDGE_TEXT_CAP = 1200;

function termsOf(name, aliasIndex){
  var t = [name];
  ((aliasIndex && aliasIndex[name]) || []).forEach(function(a){
    if(a && t.indexOf(a) < 0) t.push(a);
  });
  return t;
}
function containsAny(text, terms){
  for(var i = 0; i < terms.length; i++){
    if(terms[i] && text.indexOf(terms[i]) >= 0) return true;
  }
  return false;
}

/* 分诊 (纯函数, 确定性): 扫高危字段, 命中"出现他人名 (本名/别名) 且
 * 本人本名/别名一次都没出现"的字段标记待复核。
 * 返回 [{field, value, others:[命中的他人本名]}]。 */
function triageFields(fields, ch, rosterNames, aliasIndex){
  var self = termsOf(ch, aliasIndex);
  var others = [];
  (rosterNames || []).forEach(function(n){
    if(n && n !== ch) others.push({name: n, terms: termsOf(n, aliasIndex)});
  });
  var flagged = [];
  HIGH_RISK_FIELDS.forEach(function(k){
    var v = fields && fields[k];
    if(typeof v !== "string" || !v.trim()) return;
    if(containsAny(v, self)) return; /* 本人出现过 -> 不分诊 (宁漏勿滥) */
    var hits = [];
    others.forEach(function(o){
      if(containsAny(v, o.terms)) hits.push(o.name);
    });
    if(hits.length) flagged.push({field: k, value: v, others: hits});
  });
  return flagged;
}

var JUDGE_SYSTEM = [
  "你是小说人物档案的串名复核员。下面给你一个角色（附别名）和他的若干档案字段。",
  "这些字段有个共同点：文中提到了其他人物，却一次都没出现该角色的本名或别名，怀疑蒸馏时把别人的事迹/身份错安到了他头上（串名）。",
  "逐字段判断：",
  "- \"cross\"：这段文字实质写的是别人的事迹/身份/经历，只是被放进了该角色的档案；该角色至多是旁观者，不是这段文字的主角。",
  "- \"ok\"：这段文字实质写的就是该角色本人——可能以称谓、亲属关系、代词指代他，或叙述落点是他本人的事迹，提到别人只是配角、对手或对照。",
  "只返回 JSON：{\"字段名\": \"ok\" 或 \"cross\"}，给出的每个字段都必须判定，不要解释、不要多余文字。"
].join("\n");

/* 裁判: 一个角色一次调用, 判其全部被标记字段。
 * 返回 {字段名: "ok"|"cross"}; 调用/解析失败抛错, 由调用方记 unverified。 */
async function judgeCharacter(ch, flagged, aliasIndex, opts){
  opts = opts || {};
  if(typeof DISTILL_LLM === "undefined" || !DISTILL_LLM.chat)
    throw new Error("DISTILL_LLM 不在场");
  var payload = {
    character: ch,
    aliases: termsOf(ch, aliasIndex).slice(1),
    fields: flagged.map(function(f){
      return {field: f.field, mentioned_others: f.others, text: String(f.value).slice(0, JUDGE_TEXT_CAP)};
    })
  };
  var r = await DISTILL_LLM.chat([
    {role: "system", content: JUDGE_SYSTEM},
    {role: "user", content: JSON.stringify(payload, null, 1)}
  ], {maxTokens: 2400, signal: opts.signal, stage: "judge"});
  var m = String((r && r.content) || "").match(/\{[\s\S]*\}/);
  if(!m) throw new Error("裁判结果不是 JSON");
  var obj = DISTILL_LLM.parseJsonLoose ? DISTILL_LLM.parseJsonLoose(m[0]) : JSON.parse(m[0]);
  if(!obj || typeof obj !== "object") throw new Error("裁判结果不是对象");
  return obj;
}

/* 复核入口: 遍历 final 各角色 -> 分诊 -> (有标记才) 裁判 -> 处置。
 * 判 cross: 字段清空 (置空串, 与 buildFinalFor 缺字段口径一致) 并记 stripped;
 * 判 ok: 原样保留; 裁判失败/未判: 字段保留并记 unverified。
 * 就地修改 entry.fields; 返回 {stripped, unverified}。本函数不抛错。 */
async function reviewProfiles(final, opts){
  opts = opts || {};
  var stripped = [], unverified = [];
  var rosterNames = opts.rosterNames || opts.characters || [];
  var aliasIndex = opts.aliasIndex || {};
  var onProgress = opts.onProgress || function(){};
  var chars = Object.keys(final || {});
  for(var i = 0; i < chars.length; i++){
    var ch = chars[i];
    var entry = final[ch];
    if(!entry || !entry.fields) continue;
    var flagged = triageFields(entry.fields, ch, rosterNames, aliasIndex);
    if(!flagged.length) continue; /* 无标记: 零额外调用 */
    onProgress(0, 0, "串名复核 " + ch + " (" + flagged.length + " 个字段)");
    var verdicts = null, jerr = null;
    try{ verdicts = await judgeCharacter(ch, flagged, aliasIndex, opts); }
    catch(e){
      if(e && e.fatalConfig) throw e;
      jerr = e;
    }
    flagged.forEach(function(f){
      var v = verdicts && verdicts[f.field];
      if(v === "cross"){
        entry.fields[f.field] = "";
        stripped.push({character: ch, field: f.field, others: f.others});
      }else if(v === "ok"){
        /* 裁判确认归属本人, 原样保留 */
      }else{
        unverified.push({character: ch, field: f.field, others: f.others,
          error: jerr ? String((jerr && jerr.message) || jerr) : "裁判未给出该字段判定"});
      }
    });
  }
  return {stripped: stripped, unverified: unverified};
}

return {
  HIGH_RISK_FIELDS: HIGH_RISK_FIELDS,
  triageFields: triageFields,
  judgeCharacter: judgeCharacter,
  reviewProfiles: reviewProfiles
};
})();
