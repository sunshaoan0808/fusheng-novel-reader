/* 群聊 v2：对标 SillyTavern Natural Order
 *
 * 发言调度（每轮可 1-3 人依次发言）：
 *   1. 点名：用户消息里出现成员名（全名，或去姓简称≥2字且不重名）→ 被点名者优先发言
 *   2. 未被点名的成员按 talkativeness(0-100, 默认50) 逐人 roll 点激活
 *      0%=Shy（除非被点名否则不主动说），100%=Chatty（必说）
 *   3. 无人激活 → 随机兜底（尽量不连庄）
 * 排序策略（群维度可配）：
 *   natural（默认）：点名优先 + talkativeness 激活
 *   list：按成员列表顺序轮流，一轮一人
 * 手动点名（抽屉点名字 / @名字）在任何策略下都优先。
 */
const RP_GROUP = (function(){
"use strict";

var MAX_SPEAKERS = 3;

function lsGet(k){
  try{
    if(typeof localStorage === "undefined") return null;
    return localStorage.getItem(k);
  }catch(e){ return null; }
}
function lsSet(k, v){
  try{
    if(typeof localStorage === "undefined") return false;
    localStorage.setItem(k, v);
    return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}

/* ---- talkativeness（发言欲 0-100，默认 50） ---- */
function talkKey(runId, name){ return "nd_talk_" + runId + "_" + name; }
function getTalk(runId, name){
  var v = parseInt(lsGet(talkKey(runId, name)), 10);
  return isNaN(v) ? 50 : Math.max(0, Math.min(100, v));
}
function setTalk(runId, name, v){
  v = Math.max(0, Math.min(100, parseInt(v, 10) || 0));
  lsSet(talkKey(runId, name), String(v));
}
function talkMapFor(runId, members){
  var m = {};
  (members || []).forEach(function(n){ m[n] = getTalk(runId, n); });
  return m;
}

/* ---- 禁言（2026-12-02 #12 群聊导演台补件）：硬禁言与发言欲 0 的区别——
 * 禁言后不自动发言、消息里 @点名也不触发；只有抽屉里点头像指定（forcedSpeaker）能让 TA 说。 ---- */
function muteKey(runId, name){ return "nd_mute_" + runId + "_" + name; }
function isMuted(runId, name){ return lsGet(muteKey(runId, name)) === "1"; }
function setMuted(runId, name, on){ return lsSet(muteKey(runId, name), on ? "1" : "0"); }
function mutedMapFor(runId, members){
  var m = {};
  (members || []).forEach(function(n){ if(isMuted(runId, n)) m[n] = true; });
  return m;
}

/* ---- 排序策略（群维度） ---- */
function orderKey(runId, gkey){ return "nd_gorder_" + runId + "_" + gkey; }
function getOrder(runId, gkey){
  return lsGet(orderKey(runId, gkey)) || "natural";
}
function setOrder(runId, gkey, v){
  return lsSet(orderKey(runId, gkey), (v === "list") ? "list" : "natural");
}

/* ---- 点名检测：全名命中，或去姓简称（≥2字且不重名） ---- */
function findMentioned(userText, members){
  if(!userText) return [];
  var out = [], i;
  for(i = 0; i < members.length; i++){
    if(userText.indexOf(members[i]) !== -1) out.push(members[i]);
  }
  if(out.length) return out;
  for(i = 0; i < members.length; i++){
    var short = members[i].length > 1 ? members[i].slice(1) : members[i];
    if(short.length < 2) continue;
    if(userText.indexOf(short) === -1) continue;
    var clash = members.some(function(m, j){
      return j !== i && m.slice(1).indexOf(short) !== -1;
    });
    if(!clash) out.push(members[i]);
  }
  return out;
}

/* ---- 配角点名 (S6): 用户消息里点到 cast 名单时交给 NPC 注入,
 * 不进入 planSpeakers 的发言轮次 (配角不独立成轮)。匹配口径与 findMentioned 一致。 ---- */
function findMentionedNpc(userText, castNames){
  return findMentioned(userText, Array.isArray(castNames) ? castNames : []);
}

/* ---- Natural Order：一轮的发言人序列（点名优先，其次 talkativeness roll） ---- */
function planSpeakers(userText, members, talkMap, lastSpeaker, opts){
  opts = opts || {};
  var maxN = opts.maxSpeakers || MAX_SPEAKERS;
  var muted = opts.muted || {};
  talkMap = talkMap || {};
  var speakers = findMentioned(userText, members).filter(function(n){ return !muted[n]; }).slice(0, maxN);
  var i, m, t;
  if(speakers.length < maxN){
    for(i = 0; i < members.length && speakers.length < maxN; i++){
      m = members[i];
      if(muted[m]) continue;
      if(speakers.indexOf(m) !== -1) continue;
      t = talkMap[m];
      t = (t == null) ? 50 : Math.max(0, Math.min(100, t));
      if(Math.random() * 100 < t) speakers.push(m);
    }
  }
  if(!speakers.length){
    // 随机兜底：尽量不连庄（禁言者不进兜底池；全员禁言时返回空，调用方提示）
    var pool = members.filter(function(x){ return x !== lastSpeaker && !muted[x]; });
    if(!pool.length) pool = members.filter(function(x){ return !muted[x]; });
    if(pool.length) speakers.push(pool[Math.floor(Math.random() * pool.length)]);
  }
  return speakers;
}

/* ---- List Order：按成员顺序轮流，一轮一人 ---- */
function nextInList(members, lastSpeaker, muted){
  if(!members || !members.length) return null;
  muted = muted || {};
  var idx = members.indexOf(lastSpeaker);
  for(var step = 1; step <= members.length; step++){
    var cand = members[(idx + step) % members.length];
    if(!muted[cand]) return cand;
  }
  return null;
}

/* ---- 旧接口：单发言人（兼容保留） ---- */
function pickSpeaker(userText, members, talkMap, lastSpeaker){
  var s = planSpeakers(userText, members, talkMap, lastSpeaker, {maxSpeakers: 1});
  return s.length ? s[0] : null;
}

/* ---- 角色关系设定（对标 Talkie "Add a Relationship": "X is Y's …" 句式） ----
 * 存储: nd_grel_<runId>_<gkey> = [{a, b, rel}]，渲染为 "A是B的rel" 注入群聊 prompt */
function relKey(runId, gkey){ return "nd_grel_" + runId + "_" + gkey; }
function getRels(runId, gkey, strict){
  try{
    var raw = localStorage.getItem(relKey(runId, gkey));
    var v = raw === null ? [] : JSON.parse(raw);
    if(!Array.isArray(v) || v.some(function(r){ return !r || !r.a || !r.b || !r.rel; })) throw new Error('群关系数据损坏');
    return v;
  }catch(e){ return strict ? null : []; }
}
function saveRels(runId, gkey, rels){
  return lsSet(relKey(runId, gkey), JSON.stringify(rels || []));
}
/* 解析建群时的关系文本：每行 "A是B的C"，返回 {ok:[{a,b,rel}], bad:行数} */
function parseRelLines(text, members){
  var ok = [], bad = 0;
  String(text || "").split(/\n/).forEach(function(line){
    line = String(line).trim();
    if(!line) return;
    var m = line.match(/^(.+?)是(.+?)的(.+)$/);
    if(!m){ bad++; return; }
    var a = m[1].trim(), b = m[2].trim(), rel = m[3].trim();
    if(!a || !b || !rel){ bad++; return; }
    if(members && members.length && (members.indexOf(a) < 0 || members.indexOf(b) < 0)){ bad++; return; }
    ok.push({a: a, b: b, rel: rel});
  });
  return {ok: ok, bad: bad};
}
function addRel(runId, gkey, a, b, rel){
  if(!a || !b || !rel) return false;
  var rels = getRels(runId, gkey, true);
  if(!rels) return false;
  rels.push({a: a, b: b, rel: rel});
  return saveRels(runId, gkey, rels);
}
function delRel(runId, gkey, idx){
  var rels = getRels(runId, gkey, true);
  if(!rels || idx < 0 || idx >= rels.length) return false;
  rels.splice(idx, 1);
  return saveRels(runId, gkey, rels);
}
/* 渲染成 prompt 文本："A是B的rel"，每行一条；空返回 "" */
function renderRels(runId, gkey){
  return getRels(runId, gkey).map(function(r){ return r.a + "是" + r.b + "的" + r.rel; }).join("\n");
}

/* 成员一句话简介（兼容旧调用；新路径用 factPackage） */
function memberBrief(card){
var f = (card && card.fields) || {};
var t = f.core_identity || f.soul_goal || "";
t = String(t).replace(/\s+/g, " ").slice(0, 42);
return (card? card.name: "?") + "：" + (t || "在场人物");
}

/* 分层人物事实包：核心身份常驻，场景细节按当前节点/最近对话召回。
 * 事实包只读角色卡，不把整张蒸馏 md 塞进每轮 prompt。字段名按蒸馏卡
 * 的稳定 schema 归组，未知字段仍可作为细节参与关键词召回。 */
var FACT_CORE = [
  ["身份", "core_identity"], ["角色功能", "story_role"],
  ["性格核心", "core_traits"], ["身份锚", "identity_anchor"],
  ["立场", "stance_stability"], ["底线", "moral_bottom_line"],
  ["说话方式", "speech_style"], ["口头禅", "signature_phrases"]
];
var FACT_DETAIL = [
  ["外貌", "appearance_feature"], ["标志物", "signature_items"],
  ["行为习惯", "habit_action"], ["经历", "life_experience"],
  ["时间线", "life_timeline"], ["关系", "key_bonds"],
  ["喜好", "preference_like"], ["雷区", "dislike_hate"],
  ["目标", "soul_goal"], ["内在需求", "inner_need"],
  ["行动模式", "action_pattern"], ["典型台词", "typical_lines"],
  ["视觉锚", "visual_identity"], ["服饰声音", "voice_dressing"]
];
function factValue(v){
  if(v == null) return "";
  if(typeof v === "string") return v.replace(/\s+/g, " ").trim();
  try { return JSON.stringify(v).replace(/\s+/g, " "); } catch(e){ return String(v); }
}
function factTerms(query){
  return String(query || "").replace(/[，。！？、；：,.!?;:\s]+/g, " ").split(" ")
    .map(function(x){ return x.trim(); }).filter(function(x){ return x.length >= 2; });
}
function factScore(text, terms){
  var s = 0;
  terms.forEach(function(t){ if(text.indexOf(t) >= 0) s += t.length >= 3 ? 2 : 1; });
  return s;
}
function factPackage(card, query, opts){
  opts = opts || {};
  var f = (card && card.fields) || {}, name = (card && card.name) || "未知人物";
  var core = [], details = [], terms = factTerms(query);
  FACT_CORE.forEach(function(pair){
    var v = factValue(f[pair[1]]); if(v) core.push(pair[0] + "：" + v.slice(0, opts.coreFieldLimit || 260));
  });
  var ranked = [];
  FACT_DETAIL.forEach(function(pair, ix){
    var v = factValue(f[pair[1]]); if(!v) return;
    ranked.push({ix: ix, label: pair[0], text: v, score: factScore(v, terms)});
  });
  ranked.sort(function(a,b){ return b.score - a.score || a.ix - b.ix; });
  var max = opts.maxDetails == null ? 4 : opts.maxDetails;
  ranked.slice(0, max).forEach(function(x){ details.push(x.label + "：" + x.text.slice(0, opts.detailLimit || 260)); });
  var out = [name + "（核心事实）"].concat(core);
  if(details.length) out.push("场景细节：" + details.join("；"));
  return out.join("\n");
}

/* 群聊 post-history 指令：只许以活跃角色身份说话 */
function groupPostInstructions(active, others, pov, person){
  pov = pov || "player"; person = person || "second";
  var s = "现在是群聊，你正在扮演" + active + "与玩家对话。";
  if(pov === "char")
    s += "叙事以" + active + "为中心：可深入描写" + active + "的所见所感、内心活动与行动。";
  else
    s += "叙事以玩家为中心：镜头跟随玩家，" + active + "通过对话、神态与行动来回应玩家，不要写大段" + active + "的内心独白喧宾夺主。";
  if(person === "first")
    /* 与单聊同口径：第一人称仅限台词，旁白不得用“我” */
    s += "人称：第一人称仅用于" + active + "的台词：" + active + "开口时以“我”自称；旁白一律用“" + active + "”或“他/她”等第三人称指代，不得用“我”充当旁白。用“你”指代玩家。";
  else if(person === "third")
    s += "人称：第三人称叙事，以“" + active + "”或“他/她”指代" + active + "；用“你”指代玩家。";
  else
    s += "人称：第二人称叙事，以“你”指代玩家；叙事部分不要用“我”指代玩家——每条消息已有" + active + "的署名标识，不必反复自报家门，避免“我”泛滥出戏。";
  s += "绝不替在场其他人（" + others.join("、") + "）说话或行动，绝不自称其他人；"
    + "绝不自称 AI/模型/程序；可以用符合人设的方式直接称呼在场人物；回复简洁自然。";
  return s;
}

return {
pickSpeaker: pickSpeaker,
planSpeakers: planSpeakers,
findMentioned: findMentioned,
findMentionedNpc: findMentionedNpc,
nextInList: nextInList,
getTalk: getTalk,
isMuted: isMuted, setMuted: setMuted, mutedMapFor: mutedMapFor,
setTalk: setTalk,
talkMapFor: talkMapFor,
getOrder: getOrder,
setOrder: setOrder,
getRels: getRels,
saveRels: saveRels,
addRel: addRel,
delRel: delRel,
renderRels: renderRels,
parseRelLines: parseRelLines,
memberBrief: memberBrief,
  factPackage: factPackage,
  groupPostInstructions: groupPostInstructions,
MAX_SPEAKERS: MAX_SPEAKERS,
};
})();
