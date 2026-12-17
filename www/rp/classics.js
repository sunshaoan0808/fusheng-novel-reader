/* 经典收录 (2026-12-06 用户拍板的产品分层): 全书只挑极少数真正经典的人物
 * 收录进跨书收藏, 规格高于普通角色 —— 当前落地: 收录标记 + 跨书收录架 +
 * 可设为小助手人设 (助手能力不变, 换成这个角色的身份与口吻说话)。
 * 注册表只存小数据, 直存 localStorage; 本文件首屏 eager 加载 (assistant.js
 * 要读人设), 不进蒸馏 lazy 组。 */
var ND_CLASSICS = (function(){
"use strict";

var KEY = "nd_classics";
var PKEY = "nd_classics_persona";

function load(){
  try{ return JSON.parse(localStorage.getItem(KEY) || "{}") || {}; }catch(e){ return {}; }
}
function save(m){
  try{ localStorage.setItem(KEY, JSON.stringify(m)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function idOf(pkgId, name){ return pkgId + "|" + name; }
function isClassic(pkgId, name){ return !!load()[idOf(pkgId, name)]; }
/* 收纳层级: 只有重点角色 (lead) 可收录; 配角 (supporting) 不可收录。
 * 老包 / 无 tier / 读不到包时一律按 lead 放行 —— 不误伤存量收录。 */
function tierOf(pkgId, name){
  try{
    if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE && DISTILL_PACKAGE.getPackage){
      var pkg = DISTILL_PACKAGE.getPackage(pkgId);
      var cs = (pkg && pkg.characters) || [];
      for(var i = 0; i < cs.length; i++){
        if(cs[i] && cs[i].name === name)
          return cs[i].tier === "supporting" ? "supporting" : "lead";
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return "lead";
}
function canCollect(pkgId, name){ return tierOf(pkgId, name) === "lead"; }
function toggle(pkgId, name, novel){
  var m = load(), id = idOf(pkgId, name);
  if(m[id]){ delete m[id]; save(m); return false; }
  if(!canCollect(pkgId, name)) return false; /* 配角不可收录: 先升为重点 */
  m[id] = {pkgId: pkgId, name: name, novel: novel || "", ts: Date.now()};
  save(m);
  return true;
}
function list(){
  var m = load();
  return Object.keys(m).map(function(k){ return m[k]; })
    .sort(function(a, b){ return (a.ts || 0) - (b.ts || 0); });
}
/* 删包/整本重蒸时连带清: 收录条目与指向该包的助手人设一并失效 */
function removePackage(pkgId){
  var m = load(), changed = false;
  Object.keys(m).forEach(function(k){
    if(m[k] && m[k].pkgId === pkgId){ delete m[k]; changed = true; }
  });
  if(changed) save(m);
  var p = persona();
  if(p && p.pkgId === pkgId) clearPersona();
}
function persona(){
  try{ return JSON.parse(localStorage.getItem(PKEY) || "null"); }catch(e){ return null; }
}
function setPersona(rec){
  try{ localStorage.setItem(PKEY, JSON.stringify(rec)); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function clearPersona(){
  try{ localStorage.removeItem(PKEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* 助手人设文本: 从角色卡全量层取人格核心字段 (身份/性格/语言/红线),
 * 设人设的那一刻组装并存进注册表 —— 助手侧只读注册表, 不依赖蒸馏包存储。 */
var PERSONA_KEYS = [
  ["core_identity", "身份"], ["core_traits", "性格"], ["temperament_type", "气质"],
  ["speech_style", "说话方式"], ["typical_lines", "典型台词"], ["signature_phrases", "口头禅"],
  ["soul_goal", "追求"], ["values", "价值观"], ["worldview", "世界观"],
  ["key_bonds", "重要关系"], ["background", "背景"], ["life_experience", "经历"],
  ["moral_bottom_line", "底线"], ["pressure_truth", "压力下的真面目"], ["ooc_redline", "绝不可违背的红线"]
];
function personaTextFromCard(card){
  if(!card) return "";
  var d = (card._distill && Object.keys(card._distill).length) ? card._distill : (card.fields || card);
  var lines = [];
  PERSONA_KEYS.forEach(function(pair){
    var v = d[pair[0]] != null ? d[pair[0]] : card[pair[0]];
    if(v != null && String(v).trim()) lines.push(pair[1] + ": " + String(v).trim().slice(0, 200));
  });
  return lines.join("\n").slice(0, 1500);
}
/* 蒸馏包卡优先；包模块未加载时回落内置书的 __DATA__.rp_cards（结构同字段名）。
 * 内置书 run 数据按需加载，未拉到时返回空串，调用方按无卡处理，不编造。 */
function buildPersonaText(pkgId, name){
  var card = null;
  try{
    if(typeof DISTILL_PACKAGE !== "undefined" && DISTILL_PACKAGE && typeof DISTILL_PACKAGE.getCharacterCard === "function")
      card = DISTILL_PACKAGE.getCharacterCard(pkgId, name);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!card){
    try{
      var data = (typeof window !== "undefined" && window.__DATA__) ? window.__DATA__ : null;
      var cards = (data && data.rp_cards && data.rp_cards[pkgId]) || [];
      for(var i = 0; i < cards.length; i++){
        if(cards[i] && cards[i].name === name){ card = cards[i]; break; }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  return personaTextFromCard(card);
}

/* 串门绑定只存来源身份，不复制角色卡或世界数据。成员名始终带来源，
 * 同名主角不会被覆盖；持久绑定让重进群聊/读档后仍按原包取卡。 */
var VISIT_KEY = "nd_crossbook_v1";
function visitBindings(){
  try{ return JSON.parse(localStorage.getItem(VISIT_KEY) || "{}") || {}; }catch(e){ return {}; }
}
function visitorFor(runId, member){
  var m = visitBindings();
  return Object.prototype.hasOwnProperty.call(m, runId) && m[runId] &&
    Object.prototype.hasOwnProperty.call(m[runId], member) ? m[runId][member] : null;
}
function bindVisitor(pkgId, name, runId, hosts){
  if(!isClassic(pkgId, name)) throw new Error("请先在经典收录架收录这位角色");
  var pkg = DISTILL_PACKAGE.getPackage(pkgId);
  if(!pkg || !DISTILL_PACKAGE.getCharacterCard(pkgId, name)) throw new Error("访客卡已失效，请先重新蒸馏");
  if(!runId || runId === "distill_" + pkgId) throw new Error("请选择另一本书");
  if(!Array.isArray(hosts) || hosts.length < 1 || hosts.length > 2 || new Set(hosts).size !== hosts.length)
    throw new Error("请选择目标书的 1–2 位主角");
  var m = visitBindings(), rows = Object.prototype.hasOwnProperty.call(m, runId) ? m[runId] : {};
  m = Object.assign(Object.create(null), m);
  rows = Object.assign(Object.create(null), rows);
  var base = name + "（来自《" + (pkg.novel || "原书") + "》）", alias = base, i = 1;
  while(hosts.indexOf(alias) >= 0 || (Object.prototype.hasOwnProperty.call(rows, alias) &&
    (rows[alias].pkgId !== pkgId || rows[alias].name !== name))) alias = base + "·" + (++i);
  rows[alias] = {pkgId:pkgId, name:name, novel:pkg.novel || "", worldRunId:runId};
  m[runId] = rows;
  localStorage.setItem(VISIT_KEY, JSON.stringify(m)); /* 写失败不建群，避免不可恢复的成员 */
  return {member:alias, members:[alias].concat(hosts), worldRunId:runId};
}
/* 白名单：只注入实际存在的人格证据。世界书/场景/系统提示/原著剧情不得穿过世界门禁。 */
function visitorCard(runId, member, source){
  var rec = visitorFor(runId, member);
  if(!rec) return null;
  var fields = {}, src = (source && source.fields) || {};
  PERSONA_KEYS.forEach(function(pair){
    if(src[pair[0]] != null) fields[pair[0]] = src[pair[0]];
  });
  return {name:member, originName:rec.name, originPkgId:rec.pkgId, novel:rec.novel,
    worldRunId:runId, fields:fields, description:(source && source.description) || "",
    personality:(source && source.personality) || "", worldbook:[], scenario:"", greeting:"",
    altGreetings:[], exampleDialogue:"", oocCorrections:[], visitor:true,
    thin:!source || (!Object.keys(fields).length && !source.description && !source.personality)};
}

return {
  visitorFor:visitorFor, bindVisitor:bindVisitor, visitorCard:visitorCard,
  isClassic: isClassic, toggle: toggle, list: list, removePackage: removePackage,
  tierOf: tierOf, canCollect: canCollect,
  persona: persona, setPersona: setPersona, clearPersona: clearPersona,
  buildPersonaText: buildPersonaText, idOf: idOf
};
})();
