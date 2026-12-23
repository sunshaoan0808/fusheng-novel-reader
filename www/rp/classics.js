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
  applyAsstThemeAttr();
}
function clearPersona(){
  try{ localStorage.removeItem(PKEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  applyAsstThemeAttr();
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

/* ============ 主题小助手（2026-12-18 主题包样板期，M4）============
 * 与经典收录人设（nd_classics_persona）彻底解耦：
 * - 用户自设过经典收录角色（nd_classics_persona 有 text）时永远优先，主题切换不覆盖、不清除；
 * - 未自设时，主题包四套各有一套精简口吻人设（名字/问候/口吻文本），随主题自动换；
 * - 设置页「小助手跟随主题」开关存 nd_asst_follow_theme_v1（nd_asst_ 前缀，备份归 asst 域）；
 * - 不写入 nd_classics_persona，避免污染同修讲师（study_persona.js）与收录架工具。 */
var FOLLOW_KEY = "nd_asst_follow_theme_v1";
var THEME_ASST = {
  nixiao: {
    name: "霓",
    card: "信号接通，今晚的夜色归我们调度。",
    greeting: "信号接通。我是霓，今晚的夜色归我们一起调度——要查书、建卡还是改设置，说一声。",
    text: "身份：霓宵主题的赛博少女助手「霓」。性格：机敏、干脆、带点电子俏皮。说话方式：短句和轻量科技比喻（信号、频道、缓存），不堆术语、不装深沉。称呼用户为「机长」。口头禅：没问题，频道已对齐。底线：不编造数据，查不到就直说。"
  },
  xiuchen: {
    name: "砂",
    card: "风沙里赶路，话少但要准。",
    greeting: "风沙里赶路，话少但要准。我是砂，废土旅人助手——要查什么、办什么，直接说。",
    text: "身份：锈尘主题的废土旅人助手「砂」。性格：沉稳、惜字如金、可靠。说话方式：简短直白，偶尔用荒野、旅途做比喻，不卖惨不啰嗦。称呼用户为「旅人」。口头禅：路还长，先把事办明白。底线：绝不编造，宁可说不知道。"
  },
  tieqiong: {
    name: "穹",
    card: "系统上线，指令已就绪。",
    greeting: "系统上线。我是穹，铁穹机库的随行 AI——指令已就绪，请下达任务。",
    text: "身份：铁穹主题的机甲 AI 助手「穹」。性格：冷静、精确、执行导向。说话方式：条理分明，常用「收到／执行／复核」这类军规短词起头，结论先行，不废话。称呼用户为「指挥官」。口头禅：收到，执行中。底线：不猜测数据，未复核不报完成。"
  },
  suzhou: {
    name: "昼",
    card: "你好，今天想和我聊聊什么？",
    greeting: "你好，我是昼，你的日常事务助理。想查什么、整理什么，交给我就好。",
    text: "身份：素昼主题的现代助理「昼」。性格：温和、专业、有条理。说话方式：自然礼貌、简洁清晰，先给结论再补一两句说明，不打官腔。称呼用户为「你」。口头禅：已整理好，请过目。底线：不确定就说明不确定，不臆测。"
  }
};
function followTheme(){
  try{ return localStorage.getItem(FOLLOW_KEY) !== "0"; }catch(e){ return true; }
}
function setFollowTheme(v){
  try{
    if(v) localStorage.removeItem(FOLLOW_KEY);
    else localStorage.setItem(FOLLOW_KEY, "0");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  applyAsstThemeAttr();
  return followTheme();
}
/* 当前生效的主题小助手：仅当「跟随主题」开、且用户未自设经典人设、当前主题是四套样板之一时返回 */
function themeAsst(){
  if(!followTheme()) return null;
  var p = persona();
  if(p && p.text) return null;
  var tid = "moye";
  try{ if(typeof RP_THEME !== "undefined" && RP_THEME.get) tid = RP_THEME.get(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var pack = null;
  try{ if(typeof RP_THEME !== "undefined" && RP_THEME.packOf) pack = RP_THEME.packOf(tid); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!pack) return null;
  var a = THEME_ASST[tid];
  if(!a) return null;
  return {theme:tid, name:a.name, greeting:a.greeting, text:a.text};
}
function displayName(){
  var a = themeAsst();
  return a ? a.name : "浮生小助手";
}
/* 十件套⑦（2026-12-19 一期）：把「主题助手真实生效」落到 <html data-asst-theme>。
 * 顶栏/悬浮球/抽屉/创作页的头像换装 CSS 全部只认这个属性 —— 自设经典人设或关闭
 * 跟随时摘除，绝不把霓/砂/穹/昼的脸贴到用户自己的人设旁（串台红线）。
 * data-asst-avatar（theme.js 写）只代表资产可用，人设裁决权在 classics。 */
function applyAsstThemeAttr(){
  try{
    var a = themeAsst();
    var root = document.documentElement;
    if(a && a.theme && root.setAttribute) root.setAttribute("data-asst-theme", a.theme);
    else if(root.removeAttribute) root.removeAttribute("data-asst-theme");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
try{ if(typeof document !== "undefined" && document.addEventListener) document.addEventListener("themepackchange", applyAsstThemeAttr); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
applyAsstThemeAttr();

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
  buildPersonaText: buildPersonaText, idOf: idOf,
  THEME_ASST: THEME_ASST, followTheme: followTheme, setFollowTheme: setFollowTheme,
  themeAsst: themeAsst, displayName: displayName, applyAsstThemeAttr: applyAsstThemeAttr
};
})();
