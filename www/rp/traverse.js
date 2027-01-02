/* 穿越 P0: 魂穿 / 肉身穿越 核心
* 会话 / 世界卡 / 世界状态 / prompt 组装 / 开场生成 / AI 身份向导（简版）
* 依赖: RP_PROMPT（token 估算/lore/字段渲染）、RP_GROUP（在场简介）、RP_CARDIMPORT（卡片世界）
*/
const RP_TRAVERSE = (function(){
"use strict";
var SES_PRE = "nd_trav_";
var LIST_KEY = "nd_trav_list";
var WS_PRE = "nd_travws_";
var IDENT_PRE = "nd_identity_";
var MODES = {soul: "魂穿", body: "肉身穿越", plotline: "走原著线", isekai: "异世界穿越"};
/* 能落盘的 4 个正式 mode。party 不是 mode（组团= soul/body 主身份 + 队友, 队友另存
 * nd_travparty_<id>）; 旧值若以 "party" 出现, newSession 按有没有 charName 归到 soul/body。 */
var VALID_MODES = ["soul", "body", "plotline", "isekai"];
/* 会话字段派生（2026-12-15 模式统一）: 各 mode 的「玩家身份 / 徽章」判定收到这里,
 * 别处 (app.js travPlayerName / travRecentHTML / showTraverseChat) 只调它们。
 *   玩家身份: plotline=旅人; soul/isekai/party=charName; body=身份卡名
 *   徽章: 有同行者(RP_TRAVERSE2.getCompanions)=组团穿越, 否则 MODES[mode] (party 兜底)
 * 旧实现在 4 处各写一份并列 if, isekai/party 常有漏掉的分支 (badge 恒"穿越")。 */
function playerNameOf(trav){
if(!trav) return "我";
if(trav.mode === "plotline"){
var idt = getIdentity(trav.identityId) || {};
return idt.name || "旅人";
}
if(trav.mode === "soul" || trav.mode === "isekai" || trav.mode === "party") return trav.charName || "我";
var idt = getIdentity(trav.identityId) || {};
return idt.name || "我";
}
function modeLabel(trav){
if(!trav) return "穿越";
if(trav.mode === "party") return "组团穿越";
return MODES[trav.mode] || "穿越";
}

/* ================= 会话 ================= */
function newSession(o){
o = o || {};
/* 2026-12-15 模式白名单: mode 只接受 soul|body|plotline|isekai;
 * 历史/非法值兜底 (party → 按 charName 归 soul/body, 其它 → soul), 不再落脏 mode。 */
var _m = String(o.mode || "");
if(VALID_MODES.indexOf(_m) < 0) _m = (_m === "party") ? (o.charName ? "soul" : "body") : "soul";
var s = {
id: "t" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36),
mode: _m, // soul | body | plotline | isekai
worldKind: o.worldKind, // book | card
worldId: o.worldId, // runId | cardId
worldName: o.worldName || "",
charName: o.charName || "", // 魂穿目标
identityId: o.identityId || "",// 肉身身份卡 id
directorMode: (o.directorMode === "canon" || o.directorMode === "rewrite") ? o.directorMode : "", // 原著线导演档
anchorTitle: o.anchorTitle || "",
entryChapter: (typeof o.entryChapter === "number") ? o.entryChapter : -1, // 时间线：章节索引
entryPlace: o.entryPlace || "", // 地点
entryEvent: o.entryEvent || "", // 事件
openingHint: o.openingHint || "", // 选中的角色卡开场仅作情境参考，不直接种入魂穿历史
plotrunId: o.plotrunId || null, // 走原著线 / 黄金路径：剧情运行时 id（RP_PLOTRUN）
oocRemind: o.oocRemind!== false,
createdAt: Date.now(), updatedAt: Date.now(),
};
save(s);
var ids = recentIds();
ids.unshift(s.id);
try { localStorage.setItem(LIST_KEY, JSON.stringify(ids.slice(0, 20)));} catch(e){ console.warn('[fusheng]', e && e.message || e); }
return s;
}
function get(id){
try { return JSON.parse(localStorage.getItem(SES_PRE + id)) || null;} catch(e){ return null;}
}
function save(s){
s.updatedAt = Date.now();
try { localStorage.setItem(SES_PRE + s.id, JSON.stringify(s));}
catch(e){ typeof RP_WARN!=="undefined"&&RP_WARN.saveFail("穿越会话保存失败", e); }
}
function del(id){
try { localStorage.removeItem(SES_PRE + id);} catch(e){ console.warn('[fusheng]', e && e.message || e); }
try {
localStorage.setItem(LIST_KEY, JSON.stringify(recentIds().filter(function(x){ return x!== id;})));
} catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function recentIds(){
try { return JSON.parse(localStorage.getItem(LIST_KEY)) || [];} catch(e){ return [];}
}
function recent(){
return recentIds().map(get).filter(Boolean);
}

/* ================= 身份卡（肉身穿越） ================= */
function saveIdentity(idt){
if(!idt.id) idt.id = "i" + Date.now().toString(36) + Math.floor(Math.random() * 1e4).toString(36);
try { localStorage.setItem(IDENT_PRE + idt.id, JSON.stringify(idt));} catch(e){ console.warn('[fusheng]', e && e.message || e); }
return idt;
}
function getIdentity(id){
try { return JSON.parse(localStorage.getItem(IDENT_PRE + id)) || null;} catch(e){ return null;}
}
/* AI 一句话向导（简版）：愿望 -> 完整身份卡 JSON */
async function genIdentity(wish, worldName, cfg, callChat){
var scfg = {base: cfg.base, key: cfg.key, model: cfg.summaryModel || cfg.model};
var prompt = "玩家想以「" + wish + "」穿越到" + worldName + "的世界。请生成一个合理的古代身份卡，" +
"只输出一个 JSON 对象，不要解释：{\"name\":\"姓名\",\"gender\":\"男/女\",\"age\":\"年龄\"," +
"\"origin\":\"出身（一句话）\",\"traits\":\"性格（一句话）\",\"talent\":\"特长（一句话）\"," +
"\"situation\":\"当前处境（一句话，交代开场时身在何处、在做什么）\"}。" +
"要求：身份必须符合该世界的时代与逻辑，具体不悬浮。";
var raw = await callChat(scfg, [{role: "user", content: prompt}], 0.7);
var t = String(raw || "").replace(/```json|```/g, "");
var a = t.indexOf("{"), b = t.lastIndexOf("}");
if(a < 0 || b <= a) throw new Error("身份生成失败，换个说法重试");
var o = JSON.parse(t.slice(a, b + 1));
return {
name: o.name || "无名氏", gender: o.gender || "", age: o.age || "",
origin: o.origin || "", traits: o.traits || "", talent: o.talent || "",
situation: o.situation || "", modern: false, wish: wish, worldName: worldName,
};
}

/* ================= 世界 ================= */
function worldDisplayName(kind, id){
if(kind === "book"){
var r = (window.__DATA__ && window.__DATA__.runs || {})[id];
if(r) return "《" + r.novel + "》";
/* P2: 世界模板注册表回退（如水浒 pending 模板） */
if(typeof RP_TRAVERSE2!== "undefined" && RP_TRAVERSE2.getWorld){
try{ var w = RP_TRAVERSE2.getWorld(id); if(w) return "《" + w.title + "》"; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
return "未知世界";
}
if(typeof RP_CARDIMPORT!== "undefined"){
var c = RP_CARDIMPORT.findById(id);
return c? ("《" + c.name + "》的世界"): "未知世界";
}
return "未知世界";
}
/* 章节封存线：entryChapter 是 section 索引，封存线取该 section 的最后一个 chunk。 */
function chapterCutoffFor(trav, ctx){
  if(!trav) return null;
  var run = (window.__DATA__ && window.__DATA__.runs || {})[trav.worldId] || {};
  var sections = Array.isArray(run.sections) ? run.sections : [];
  var ci = (ctx && typeof ctx.chapterIdx === "number" && ctx.chapterIdx >= 0)
    ? ctx.chapterIdx : (typeof trav.entryChapter === "number" ? trav.entryChapter : -1);
  if(ci < 0 && typeof plotlineChapterIdx === "function"){
    try{ ci = plotlineChapterIdx(trav, sections); }catch(e){}
  }
  if(ci < 0) return null;
  try{
    var sec = sections[ci];
    var sc = String(sec && (sec.source_chapters || sec.sourceChapters) || "");
    var nums = sc.match(/\d+/g);
    if(nums && nums.length){
      var mx = 0;
      nums.forEach(function(x){ mx = Math.max(mx, parseInt(x, 10)); });
      if(mx > 0) return mx;
    }
    var cr = sec && (sec.chunk_range || sec.chunkRange) || [];
    var last = cr.length ? String(cr[cr.length - 1]) : "";
    var m = last.match(/ch(\d+)/i);
    if(m) return parseInt(m[1], 10);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return ci + 1;
}
function sealCitationText(text, cutoff){
  var s = String(text == null ? "" : text);
  if(typeof cutoff !== "number") return s;
  try{
    if(typeof RP_PROMPT !== "undefined" && RP_PROMPT.gateByCitations)
      return RP_PROMPT.gateByCitations(s, cutoff);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!/ch\d+/i.test(s)) return s;
  return s.split(/\n/).filter(function(line){
    var ms = line.match(/ch(\d+)/ig) || [], max = 0;
    ms.forEach(function(x){ max = Math.max(max, parseInt(x.replace(/[^0-9]/g, ""), 10)); });
    return !max || max <= cutoff;
  }).join("\n").trim();
}
function sealLoreEntries(list, cutoff){
  if(typeof cutoff !== "number") return list || [];
  return (list || []).map(function(e){
    if(!e) return null;
    /* 蒸馏世界书条目带 first_chunk；尚未在原著出现过的条目不注入。 */
    var fc = String(e.first_chunk || e.firstChunk || "");
    var fm = fc.match(/ch(\d+)/i);
    if(fm && parseInt(fm[1], 10) > cutoff) return null;
    var out = {};
    Object.keys(e).forEach(function(k){ out[k] = e[k]; });
    ["title", "content", "rules", "description"].forEach(function(k){
      if(typeof out[k] === "string") out[k] = sealCitationText(out[k], cutoff);
    });
    if((e.content || e.rules || e.description) && !(out.content || out.rules || out.description)) return null;
    if(e.title && !out.title) return null;
    return out;
  }).filter(Boolean);
}
/* 世界卡（World Bible v1）：书中世界=小说+常驻世界书；卡片世界=卡片设定+自带世界书 */
function buildWorldBible(kind, id, cutoff, trav){
var name = worldDisplayName(kind, id);
try{
if(typeof RP_TAGS!== "undefined" && RP_TAGS && RP_TAGS.cleanName) name = RP_TAGS.cleanName(name);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
var bg = "", loreEntries = [], greeting = "";
if(kind === "book"){
var run = (window.__DATA__ && window.__DATA__.runs || {})[id] || {};
/* P2: 注册表 pending 世界（如水浒）：不编造人物剧情，用开放式异世界推进 */
if(!run.run_id && typeof RP_TRAVERSE2!== "undefined" && RP_TRAVERSE2.getWorld){
try{
var reg = RP_TRAVERSE2.getWorld(id);
if(reg && reg.status === "pending"){
bg = name + "的世界。（蒸馏数据尚未落地：不要编造该世界的具体人物与剧情，"
+ "用开放式异世界遭遇推进——陌生地域、神秘人物剪影、未知的势力暗流。）";
return {key: kind + ":" + id, name: name, bg: bg, loreEntries: []};
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
bg = (run && run.bg) ? String(run.bg) : (name + "的世界。时间、地点、人物关系、社会风俗严格遵循原著；" +
"没有原著依据的事，不要编造得违背常识。");
var wb = run.worldbook || [];
wb.forEach(function(e){
if(!e) return;
var tagged = false;
try{ tagged = !!(typeof RP_TAGS!== "undefined" && RP_TAGS && RP_TAGS.isTagged && RP_TAGS.isTagged(e.title != null ? e.title : e.name)); }catch(_e){}
if(tagged || e.constant || e.enabled!== false) loreEntries.push(e);
});
} else if(typeof RP_CARDIMPORT!== "undefined"){
var card = RP_CARDIMPORT.findById(id);
if(card){
var f = card.fields || {};
bg = "世界设定：" + (card.scenario || f.core_identity || "（卡片未写明世界设定）") +
"\n主角：" + card.name + (f.core_traits? "，" + String(f.core_traits).slice(0, 80): "");
loreEntries = (card.worldbook || []).filter(function(e){
if(!e) return false;
var tagged = false;
try{ tagged = !!(typeof RP_TAGS!== "undefined" && RP_TAGS && RP_TAGS.isTagged && RP_TAGS.isTagged(e.title != null ? e.title : e.name)); }catch(_e){}
return tagged || e.enabled!== false;
});
/* 卡片原开场白: 开场生成时作为情境参考 */
greeting = card.greeting || "";
/* ST 宏替换: 卡片 description 常带 {{char}}/{{user}} */
if(bg && typeof RP_PROMPT !== "undefined" && RP_PROMPT.subMacros) bg = RP_PROMPT.subMacros(bg, card.name, "");
}
}
/* P1: 用户已确认的 AI 世界补完（nd_wb2_），与原文合并，补完部分自带来源标注 */
try{
var done = JSON.parse(localStorage.getItem("nd_wb2_" + kind + "_" + id) || "null");
if(done){
if(done.bg) bg += "\n「AI 补完世界设定」\n" + done.bg;
(done.anchors || []).forEach(function(a){
loreEntries.push({title: "AI 补完 · 剧情锚点", content: a, constant: true});
});
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
loreEntries = sealLoreEntries(loreEntries, cutoff);
  /* P1: 按当前幕的知识边界过滤世界书 / 世界背景；未到 revealAt 的条目不注入 prompt。 */
  try{
    if(trav && typeof RP_KNOWLEDGE !== "undefined" && RP_KNOWLEDGE){
      var __kc = RP_KNOWLEDGE.contextForTrav(trav);
      if(__kc){
        bg = __kc.mask(bg);
        loreEntries = __kc.filter(loreEntries);
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {key: kind + ":" + id, name: name, bg: bg, loreEntries: loreEntries, greeting: greeting};
}

/* ================= 世界状态 ================= */
function defaultState(){
return {date: "", loc: "", favor: {}, items: [], progress: "", flags: {}};
}
function getState(travId){
try {
return JSON.parse(localStorage.getItem(WS_PRE + travId)) || defaultState();
} catch(e){ return defaultState();}
}
function saveState(travId, st){
try { localStorage.setItem(WS_PRE + travId, JSON.stringify(st));}
catch(e){ typeof RP_WARN!=="undefined"&&RP_WARN.saveFail("穿越世界状态保存失败", e); }
}
/* ================= 运行时角色状态 =================
 * 静态 _distill 三期为底色；本层存剧情中已经发生的关系/情绪/禁区变化，
 * 合并时优先于当前阶段字段，保证“第99幕后”不会被 late 旧态度拉回去。
 * localStorage: nd_charstate_v1 = { [travId]: { [charName]: {overrides,relations,mood,goal,evidence[]} } }
 */
var CS_KEY = "nd_charstate_v1";
function csLoadAll(){ try{ var o=JSON.parse(localStorage.getItem(CS_KEY)||"{}"); return (o&&typeof o==="object")?o:{}; }catch(e){ return {}; } }
function csSaveAll(o){ try{ localStorage.setItem(CS_KEY, JSON.stringify(o||{})); }catch(e){} }
function csTravId(trav){
  try{ if(trav && trav.id) return String(trav.id);
    if(typeof CHAT!=="undefined" && CHAT && CHAT.travId) return String(CHAT.travId);
    if(trav && trav.plotrunId) return String(trav.plotrunId);
  }catch(e){}
  return "";
}
function charStateOf(travId, name){
  var all=csLoadAll(), box=all[travId]||{};
  return (name && box[name]) ? box[name] : null;
}
function setCharState(travId, name, patch, opts){
  if(!travId || !name || !patch) return null;
  var all=csLoadAll(); all[travId]=all[travId]||{};
  var cur=all[travId][name]||{overrides:{},relations:{},mood:"",goal:"",evidence:[]};
  if(opts && opts.clear){ delete all[travId][name]; csSaveAll(all); return null; }
  ["overrides","relations"].forEach(function(k){
    if(patch[k] && typeof patch[k]==="object"){ cur[k]=cur[k]||{}; Object.keys(patch[k]).forEach(function(x){ if(patch[k][x]!=="") cur[k][x]=patch[k][x]; }); }
  });
  if(patch.mood!=null && patch.mood!=="") cur.mood=String(patch.mood);
  if(patch.goal!=null && patch.goal!=="") cur.goal=String(patch.goal);
  if(patch.evidence){ cur.evidence=Array.isArray(cur.evidence)?cur.evidence:[]; var ev=String(patch.evidence); if(cur.evidence.indexOf(ev)<0) cur.evidence.push(ev); }
  cur.updatedAt=Date.now();
  all[travId][name]=cur; csSaveAll(all); return cur;
}
function applyCharState(card, state){
  if(!card || !state || !state.overrides || !Object.keys(state.overrides).length) return card;
  var c={}; Object.keys(card).forEach(function(k){ c[k]=card[k]; });
  var f={}; Object.keys(card.fields||{}).forEach(function(k){ f[k]=card.fields[k]; });
  Object.keys(state.overrides).forEach(function(k){ f[k]=state.overrides[k]; });
  c.fields=f; c.__runtimeState=state; return c;
}
function runtimeStateText(travId){
  var all=csLoadAll(), box=all[travId]||{}, names=Object.keys(box);
  if(!names.length) return "";
  var lines=[];
  names.forEach(function(nm){
    var st=box[nm]||{}, bits=[];
    if(st.mood) bits.push("情绪="+st.mood);
    if(st.goal) bits.push("目标="+st.goal);
    if(st.relations) Object.keys(st.relations).forEach(function(k){ bits.push("对"+k+"="+st.relations[k]); });
    if(st.overrides) Object.keys(st.overrides).forEach(function(k){ bits.push(k+"="+String(st.overrides[k]).slice(0,80)); });
    if(bits.length) lines.push("- "+nm+"："+bits.join("；"));
  });
  if(!lines.length) return "";
  return "【运行时角色状态（最高优先级，覆盖静态阶段词条）】\n"+lines.join("\n")+
    "\n以上是剧情已经发生后的当前状态，与卡片早期/后期旧词条冲突时，以这里为准；不得用旧仇恨、旧禁忌、旧身份否定已发生的事件。";
}
function applyStageStateEffects(trav){
  try{
    if(!trav || typeof RP_PLOTRUN==="undefined" || !trav.plotrunId) return;
    var st=RP_PLOTRUN.load(trav.plotrunId); if(!st) return;
    var m=/stage-(\d+)/.exec(String(st.stageId||"")); if(!m) return;
    var run=(window.__DATA__ && window.__DATA__.runs || {})[trav.worldId]||{};
    var sec=(run.sections||[])[parseInt(m[1],10)]; if(!sec || !Array.isArray(sec.stateEffects)) return;
    var tid=csTravId(trav);
    sec.stateEffects.forEach(function(ef){
      if(!ef || !ef.character) return;
      var patch={overrides:ef.overrides||{},relations:ef.relations||{}};
      if(ef.mood) patch.mood=ef.mood; if(ef.goal) patch.goal=ef.goal; if(ef.evidence) patch.evidence=ef.evidence;
      setCharState(tid, ef.character, patch);
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 从回复里提取最后一个 <ws>{...}</ws> 块；返回 {clean, patch} */
function parseWsBlock(text){
var re = /<ws>([\s\S]*?)<\/ws>/g, m, last = null;
while((m = re.exec(text))) last = m;
var clean = String(text || "").replace(/<ws>[\s\S]*?<\/ws>/g, "").trim();
if(!last) return {clean: clean, patch: null};
var patch = null;
try { patch = JSON.parse(last[1]);} catch(e){ patch = null;}
return {clean: clean, patch: patch};
}
/* ================= 原著线 P1-c：改命分支接线 ================= */
/* 导演档 -> plotrun.branch.mode 映射（旧会话无 directorMode 按默认改命档 rewrite） */
function travDirectorMode(trav){
  return (trav && trav.directorMode === "canon") ? "canon" : "rewrite";
}
/* 同步分支状态到 plotrun state 并落盘；RP_PLOTBRANCH 未加载时零变化 */
function syncPlotBranch(trav){
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return null;
  if(typeof RP_PLOTRUN === "undefined" || typeof RP_PLOTBRANCH === "undefined" || !RP_PLOTRUN || !RP_PLOTBRANCH) return null;
  try{
    var mode = travDirectorMode(trav);
    if(typeof RP_PLOTRUN.syncBranch === "function"){
      var st = RP_PLOTRUN.syncBranch(trav.plotrunId, mode);
      if(st && st.branch) return st;
    }
    var st2 = RP_PLOTRUN.load(trav.plotrunId);
    if(!st2) return null;
    var ensured = RP_PLOTBRANCH.ensureState(st2);
    var next = RP_PLOTBRANCH.setMode(ensured, mode);
    var oldJ = st2.branch ? JSON.stringify(st2.branch) : "";
    if(!st2.branch || oldJ !== JSON.stringify(next.branch)){
      st2.branch = next.branch;
      if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st2);
    }
    return st2;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
}
/* ================= 原著线 P1-g：世界推进 RP_WORLDTICK 接线 =================
 * 世界状态只存 plotrun.worldTick（RP_PLOTRUN 持久化），不进全局/主线/聊天历史。
 * 知识只写被明确指定/被告知的那个 actor，不广播；旧 plotrun 无 worldTick 时按需初始化，
 * 已有世界状态只做归一化、不覆盖知识/事件/时钟。 */
function _wtApi(){
  try{ return (typeof RP_WORLDTICK !== "undefined" && RP_WORLDTICK) ? RP_WORLDTICK : null; }catch(e){ return null; }
}
function _plotWorldNameMap(st){
  var cmap = {};
  try{
    var wc = null;
    if(typeof getWorldcard === "function") wc = getWorldcard(st && st.runId);
    if(!wc && typeof window !== "undefined" && window) wc = window["__WORLDCARD_" + (st && st.runId)];
    var dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
    ((dd && dd.characters) || (wc && wc.characters) || []).forEach(function(c){
      if(c && c.id) cmap[String(c.id)] = c;
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return cmap;
}
/* P2-c：从世界卡 characters 的 faction/affiliation/group 与 factions 配置提取势力/关系种子。
 * 兼容字符串/对象写法、hostile/enemies、trust/relay（含 attrs 内字段）；坏数据静默跳过。 */
function _relIdList(v, max){
  var out = [], seen = Object.create(null);
  function add(x){
    if(isObj(x)) x = ownGetRel(x, "id") || ownGetRel(x, "name");
    var id = plKnowSafeId(x);
    if(!id || seen[id]) return;
    seen[id] = 1;
    if(out.length < (max || 100)) out.push(id);
  }
  if(Array.isArray(v)){
    for(var i = 0; i < v.length && out.length < (max || 100); i++) add(v[i]);
  } else if(typeof v === "string" || typeof v === "number"){
    var parts = String(v).split(/[\s,，;；]+/);
    for(var j = 0; j < parts.length && out.length < (max || 100); j++) add(parts[j]);
  }
  return out;
}
function _relTrustCopy(v){
  if(typeof v === "number" || typeof v === "string"){
    var n = Number(v);
    return isFinite(n) ? Math.max(0, Math.min(1, n)) : undefined;
  }
  if(isObj(v)){
    var out = {}, keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length && i < 100; i++){
      var tid = plKnowSafeId(keys[i]);
      if(!tid) continue;
      var n2 = Number(v[keys[i]]);
      if(isFinite(n2)) out[tid] = Math.max(0, Math.min(1, n2));
    }
    return Object.keys(out).length ? out : undefined;
  }
  return undefined;
}
function _worldRelationConfigFor(st){
  var cfg = { factions: {}, actors: {} };
  try{
    var wc = null;
    if(typeof getWorldcard === "function") wc = getWorldcard(st && st.runId);
    if(!wc && typeof window !== "undefined" && window) wc = window["__WORLDCARD_" + (st && st.runId)];
    var dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
    function ensureFaction(raw, fallbackId){
      var id = "", name = "";
      if(isObj(raw)){
        id = plKnowSafeId(ownGetRel(raw, "id") || ownGetRel(raw, "name") || fallbackId);
        name = plKnowCleanText(ownGetRel(raw, "name") || id, 80) || id;
      } else if(typeof raw === "string" || typeof raw === "number"){
        id = plKnowSafeId(raw);
        name = plKnowCleanText(raw, 80) || id;
      } else {
        id = plKnowSafeId(fallbackId);
        name = id;
      }
      if(!id) return "";
      if(!cfg.factions[id]) cfg.factions[id] = { id: id, name: name || id, hostile: [] };
      else if(!cfg.factions[id].name && name) cfg.factions[id].name = name;
      if(isObj(raw)){
        var hv = ownGetRel(raw, "hostile");
        if(hv === undefined) hv = ownGetRel(raw, "enemies");
        var hs = _relIdList(hv, 100);
        for(var h = 0; h < hs.length; h++){
          if(cfg.factions[id].hostile.indexOf(hs[h]) < 0) cfg.factions[id].hostile.push(hs[h]);
        }
        var rv = ownGetRel(raw, "relay");
        if(rv !== undefined) cfg.factions[id].relay = rv;
      }
      return id;
    }
    function ingestFactions(raw){
      if(Array.isArray(raw)){
        for(var i = 0; i < raw.length && i < 200; i++) ensureFaction(raw[i], "");
      } else if(isObj(raw)){
        var keys;
        try { keys = Object.keys(raw); } catch(e){ keys = []; }
        for(var j = 0; j < keys.length && j < 200; j++){
          if(keys[j] === "__proto__" || keys[j] === "constructor" || keys[j] === "prototype") continue;
          var fv = ownGetRel(raw, keys[j]);
          if(isObj(fv)) ensureFaction(fv, keys[j]);
          else if(typeof fv === "string" || typeof fv === "number") ensureFaction({ id: keys[j], name: fv }, keys[j]);
        }
      }
    }
    ingestFactions(dd && dd.factions);
    ingestFactions(wc && wc.factions);
    var chars = (dd && Array.isArray(dd.characters)) ? dd.characters : [];
    if((!chars || !chars.length) && wc && Array.isArray(wc.characters)) chars = wc.characters;
    for(var ci = 0; ci < chars.length && ci < 500; ci++){
      var c = chars[ci];
      if(!isObj(c)) continue;
      var cid = plKnowSafeId(c.id);
      if(!cid) continue;
      var ov = {};
      var facRaw = c.factionId;
      if(facRaw == null || facRaw === "") facRaw = c.faction;
      if(facRaw == null || facRaw === "") facRaw = c.affiliation;
      if(facRaw == null || facRaw === "") facRaw = c.group;
      var fid = "";
      if(isObj(facRaw)) fid = ensureFaction(facRaw, "");
      else if(facRaw != null && cleanStrRel(facRaw) !== "") fid = ensureFaction(facRaw, "");
      if(fid) ov.factionId = fid;
      var trustRaw = c.trust;
      if(trustRaw === undefined && isObj(c.attrs)) trustRaw = ownGetRel(c.attrs, "trust");
      var trustVal = _relTrustCopy(trustRaw);
      if(trustVal !== undefined) ov.trust = trustVal;
      var relayRaw = c.relay;
      if(relayRaw === undefined && isObj(c.attrs)) relayRaw = ownGetRel(c.attrs, "relay");
      if(relayRaw !== undefined){
        if(Array.isArray(relayRaw) || typeof relayRaw === "string" || typeof relayRaw === "number"){
          ov.relay = _relIdList(relayRaw, 100);
        } else if(isObj(relayRaw)) {
          var rkeys = [], rlist = [];
          try { rkeys = Object.keys(relayRaw); } catch(e){ rkeys = []; }
          for(var rk = 0; rk < rkeys.length && rlist.length < 100; rk++){
            if(relayRaw[rkeys[rk]]){
              var rid = plKnowSafeId(rkeys[rk]);
              if(rid) rlist.push(rid);
            }
          }
          if(rlist.length) ov.relay = rlist;
        }
      }
      var hostileRaw = c.hostile;
      if(hostileRaw === undefined) hostileRaw = c.enemies;
      if(hostileRaw === undefined && isObj(c.attrs)) hostileRaw = ownGetRel(c.attrs, "hostile");
      var hlist = _relIdList(hostileRaw, 100);
      if(hlist.length) ov.hostile = hlist;
      if(isObj(c.attrs)){
        var attrs = {};
        ["ability", "resource", "busy", "busyUntilDay", "timeOk", "locationId"].forEach(function(k){
          if(c.attrs[k] !== undefined) attrs[k] = c.attrs[k];
        });
        if(trustVal !== undefined) attrs.trust = trustVal;
        if(ov.relay) attrs.relay = ov.relay.slice();
        if(Object.keys(attrs).length) ov.attrs = attrs;
      }
      cfg.actors[cid] = ov;
    }
    /* hostile 里写 faction 名称时映射到 faction id */
    var nameToId = Object.create(null);
    Object.keys(cfg.factions).forEach(function(fid){
      var f = cfg.factions[fid];
      if(f && f.name && !nameToId[f.name]) nameToId[f.name] = fid;
    });
    Object.keys(cfg.factions).forEach(function(fid){
      var f = cfg.factions[fid];
      if(!f || !Array.isArray(f.hostile)) return;
      for(var i = 0; i < f.hostile.length; i++){
        if(!cfg.factions[f.hostile[i]] && nameToId[f.hostile[i]]) f.hostile[i] = nameToId[f.hostile[i]];
      }
    });
    Object.keys(cfg.actors).forEach(function(aid){
      var ov = cfg.actors[aid];
      if(!ov || !Array.isArray(ov.hostile)) return;
      for(var i = 0; i < ov.hostile.length; i++){
        if(cfg.factions[ov.hostile[i]]) continue;
        if(nameToId[ov.hostile[i]]) ov.hostile[i] = nameToId[ov.hostile[i]];
      }
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return cfg;
}
function ownGetRel(o, k){
  try{ return (o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k)) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function cleanStrRel(v){
  try{ return String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim(); }
  catch(e){ return ""; }
}
function _hydrateWorldRelationsFromCard(world, st){
  var changed = false;
  try{
    var cfg = _worldRelationConfigFor(st);
    if(!world || typeof world !== "object") return false;
    if(!isObj(world.factions)) world.factions = {};
    Object.keys(cfg.factions).sort().forEach(function(fid){
      var f = cfg.factions[fid];
      if(!f) return;
      if(!hasOwnWorld(world.factions, fid)){
        world.factions[fid] = { id: fid, name: f.name || fid, hostile: Array.isArray(f.hostile) ? f.hostile.slice() : [] };
        if(f.relay !== undefined) world.factions[fid].relay = f.relay;
        changed = true;
      } else {
        var wf = world.factions[fid];
        if(!wf.name && f.name){ wf.name = f.name; changed = true; }
        if(Array.isArray(f.hostile)){
          if(!Array.isArray(wf.hostile)) wf.hostile = [];
          for(var i = 0; i < f.hostile.length; i++){
            if(wf.hostile.indexOf(f.hostile[i]) < 0){ wf.hostile.push(f.hostile[i]); changed = true; }
          }
        }
        if(f.relay !== undefined && wf.relay === undefined){ wf.relay = f.relay; changed = true; }
      }
    });
    Object.keys(cfg.actors).sort().forEach(function(aid){
      var actor = world.actors && hasOwnWorld(world.actors, aid) ? world.actors[aid] : null;
      if(!actor) return;
      var ov = cfg.actors[aid];
      if(!ov) return;
      if(!actor.factionId && ov.factionId){ actor.factionId = ov.factionId; changed = true; }
      if(ov.trust !== undefined && actor.trust === undefined && !(isObj(actor.attrs) && ownGetRel(actor.attrs, "trust") !== undefined)){
        actor.trust = _relTrustCopy(ov.trust);
        if(actor.trust !== undefined) changed = true;
      }
      if(ov.relay !== undefined && actor.relay === undefined && !(isObj(actor.attrs) && ownGetRel(actor.attrs, "relay") !== undefined)){
        actor.relay = ov.relay.slice(); changed = true;
      }
      if(Array.isArray(ov.hostile) && actor.hostile === undefined){
        actor.hostile = ov.hostile.slice(); changed = true;
      }
      if(isObj(ov.attrs)){
        if(!isObj(actor.attrs)) actor.attrs = {};
        Object.keys(ov.attrs).forEach(function(k){
          if(actor.attrs[k] === undefined){ actor.attrs[k] = ov.attrs[k]; changed = true; }
        });
      }
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return changed;
}
function hasOwnWorld(o, k){
  try{ return !!o && typeof o === "object" && Object.prototype.hasOwnProperty.call(o, k); }
  catch(e){ return false; }
}
/* 按实际 plotEventsFor 输出构造 worldtick 事件图：只保留稳定 schema 字段，容错 nodes 数组/坏项。 */
function worldEventsForPlot(st){
  var raw = [];
  try{ raw = plotEventsFor(st) || []; }catch(e){ raw = []; }
  if(!Array.isArray(raw)) return [];
  var out = [], seen = Object.create(null);
  for(var i = 0; i < raw.length && i < 5000; i++){
    var e = raw[i];
    if(!e || typeof e !== "object") continue;
    var id = String(e.id || e.refId || "").trim();
    if(!id || seen[id]) continue;
    if(id === "__proto__" || id === "constructor" || id === "prototype") continue;
    seen[id] = 1;
    var actorIds = [];
    if(Array.isArray(e.actorIds)){
      for(var a = 0; a < e.actorIds.length && a < 100; a++){
        var aid = String(e.actorIds[a] == null ? "" : e.actorIds[a]).trim();
        if(aid && actorIds.indexOf(aid) < 0) actorIds.push(aid);
      }
    } else if(Array.isArray(e.actors)){
      for(var x = 0; x < e.actors.length && x < 100; x++){
        var ax = e.actors[x];
        var xid = (ax && typeof ax === "object") ? (ax.id || ax.refId) : ax;
        xid = String(xid == null ? "" : xid).trim();
        if(xid && actorIds.indexOf(xid) < 0) actorIds.push(xid);
      }
    }
    var deps = [];
    if(Array.isArray(e.dependsOn)){
      for(var d = 0; d < e.dependsOn.length && d < 100; d++){
        var dep = String(e.dependsOn[d] == null ? "" : e.dependsOn[d]).trim();
        if(dep && deps.indexOf(dep) < 0) deps.push(dep);
      }
    }
    var tags = [];
    if(Array.isArray(e.tags)){
      for(var t = 0; t < e.tags.length && t < 50; t++){
        var tg = String(e.tags[t] == null ? "" : e.tags[t]).trim();
        if(tg && tags.indexOf(tg) < 0) tags.push(tg);
      }
    }
    out.push({
      id: id,
      title: String(e.title || e.label || e.name || id),
      intent: String(e.intent || e.description || ""),
      status: e.status || "canon",
      dependsOn: deps,
      actorIds: actorIds,
      stageId: String(e.stageId || ""),
      tags: tags,
      reason: String(e.reason || e.note || "")
    });
  }
  return _enrichPlotEvents(out);
}
/* 构建初始世界种子：plotrun 事件图 + worldcard 人物 + 当前节点 actors（不编造目标/计划）。 */
function _worldTickSeedFor(st){
  var cmap = _plotWorldNameMap(st);
  var relCfg = _worldRelationConfigFor(st);
  var events = worldEventsForPlot(st);
  var actors = [], seen = Object.create(null);
  function addActor(id, name, src){
    id = String(id == null ? "" : id).trim();
    if(!id || seen[id] || id === "__proto__" || id === "constructor" || id === "prototype") return;
    seen[id] = 1;
    var a = { id: id, name: String(name || id) };
    if(src && typeof src === "object"){
      if(Array.isArray(src.goals)) a.goals = src.goals.slice(0, 20);
      if(Array.isArray(src.plan)) a.plan = src.plan.slice(0, 20);
      if(Array.isArray(src.tags)) a.tags = src.tags.slice(0, 20);
      if(src.alive === false || src.alive === 0 || src.alive === "false") a.alive = false;
    }
    var ov = relCfg.actors[id];
    if(ov){
      if(ov.factionId) a.factionId = ov.factionId;
      if(ov.trust !== undefined) a.trust = _relTrustCopy(ov.trust);
      if(ov.relay) a.relay = ov.relay.slice();
      if(ov.hostile) a.hostile = ov.hostile.slice();
      if(ov.attrs && isObj(ov.attrs)) a.attrs = ov.attrs;
    }
    actors.push(a);
  }
  try{
    Object.keys(cmap).forEach(function(id){
      var c = cmap[id];
      addActor(id, c.name || id, c);
    });
  }catch(e){}
  try{
    var node = currentPlotNodeFor(st);
    ((node && node.actors) || []).forEach(function(a){
      if(a && a.id) addActor(a.id, a.name || (cmap[a.id] && cmap[a.id].name) || a.id, cmap[a.id]);
    });
  }catch(e){}
  for(var i = 0; i < events.length; i++){
    for(var j = 0; j < events[i].actorIds.length; j++){
      var aid = events[i].actorIds[j];
      addActor(aid, (cmap[aid] && cmap[aid].name) || aid, cmap[aid]);
    }
  }
  return {
    clock: { day: 0, label: "" },
    factions: relCfg.factions,
    actors: actors,
    events: events
  };
}
function _ensureWorldInState(st){
  var wt = _wtApi();
  if(!wt || !st) return null;
  var had = st.worldTick;
  var world;
  if(had !== undefined && had !== null){
    world = wt.ensureWorld(had);
    try{
      if(_hydrateWorldRelationsFromCard(world, st)) world = wt.ensureWorld(world);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  } else {
    world = wt.ensureWorld(_worldTickSeedFor(st));
  }
  var oldJ = "";
  try{ oldJ = had === undefined ? "" : JSON.stringify(had); }catch(e){ oldJ = ""; }
  var newJ = "";
  try{ newJ = JSON.stringify(world); }catch(e){ newJ = ""; }
  var changed = (had === undefined || had === null || oldJ !== newJ);
  if(changed) st.worldTick = world;
  return { world: world, changed: changed };
}
function _deriveRelationsInWorld(world, opts){
  var wt = _wtApi();
  if(!wt || typeof wt.deriveRelations !== "function") return world;
  try{
    var rr = wt.deriveRelations(world, opts || {});
    if(rr && rr.ok && rr.state) return rr.state;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return world;
}
/* P1-n：世界 tick 的依赖传播不得把规则行动已限跳的事件链再次全图 invalidated。
 * tick 前记录各事件状态，tick 后把「本轮才被传播成 invalidated」的事件回退到原状态
 * （知识/时间/默认规则只允许 at_risk；事件失效只走 applyPlotAction 的限跳传播）。 */
function _plotSnapEventStatuses(world){
  var m = Object.create(null);
  try{
    var evs = (world && world.events) || {};
    Object.keys(evs).forEach(function(id){
      var e = evs[id];
      if(!e) return;
      m[id] = { status: e.status || "canon", reason: e.reason || "" };
    });
  }catch(e){}
  return m;
}
function _plotRestoreBoundedInvalidation(world, snap, changes){
  var restored = Object.create(null);
  try{
    var evs = (world && world.events) || {};
    Object.keys(evs).forEach(function(id){
      var e = evs[id], b = snap && snap[id];
      if(!e || !b) return;
      if(e.status === "invalidated" && b.status !== "invalidated"){
        e.status = b.status;
        e.reason = b.reason || "";
        restored[id] = 1;
      }
    });
  }catch(e){}
  if(Array.isArray(changes)){
    var out = [];
    for(var i = 0; i < changes.length; i++){
      var ch = changes[i];
      if(ch && ch.type === "event_status" && ch.after === "invalidated"
         && restored[ch.eventId]) continue;
      out.push(ch);
    }
    return out;
  }
  return changes;
}
/* 世界 tick 的原始 log 在 restore 之前写入，会把全图传播的 80 条 invalidated
 * 记进日志，但实际状态已被 _plotRestoreBoundedInvalidation 收回。只把同一条
 * 新 log 的 changes 换成收回后的 changes，避免日志/状态互相打脸。 */
function _plotFixTickLog(state, beforeLen, changes){
  try{
    var log = state && state.log;
    if(!Array.isArray(log) || !log.length) return;
    if(beforeLen >= 0 && log.length <= beforeLen && log.length < 200) return;
    var rec = log[log.length - 1];
    if(rec && Array.isArray(rec.changes)) rec.changes = (Array.isArray(changes) ? changes : []).slice();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 为 plotline 会话/plotrun 确保 st.worldTick 并落盘；已有世界状态不覆盖，返回 world state。 */
function syncWorldTick(trav){
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return null;
  if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function") return null;
  var wt = _wtApi();
  if(!wt) return null;
  try{
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st) return null;
    var res = _ensureWorldInState(st);
    if(!res) return null;
    /* P1-k：知识入账后即使旧存档/重同步把事件归一化回 canon，只要 actor 私有
     * 风险知识仍在且不是原著档，就重新走一次零时间默认规则（只到 at_risk，
     * 不产生 invalidated、不激活分支）；重复 sync 幂等。 */
    try{
      var mode = _worldModeOfTrav(trav, st);
      if(mode !== "canon" && typeof wt.tick === "function" && typeof wt.defaultRules === "function"){
        var wopts = _worldTickOptsFor(trav, st, {});
        var rules = defaultWorldTickRules(res.world, {
          nodeId: wopts.nodeId, stageId: wopts.stageId, actorIds: wopts.actorIds
        });
        if(rules && rules.length){
          var beforeJ = "";
          try{ beforeJ = JSON.stringify(res.world); }catch(e){ beforeJ = ""; }
          var snapEv = _plotSnapEventStatuses(res.world);
          var logLenBeforeSync = (res.world.log && Array.isArray(res.world.log)) ? res.world.log.length : 0;
          var rr = wt.tick(res.world, { days: 0, rules: rules });
          if(rr && rr.ok && rr.state){
            rr.changes = _plotRestoreBoundedInvalidation(rr.state, snapEv, rr.changes);
            _plotFixTickLog(rr.state, logLenBeforeSync, rr.changes);
            res.world = rr.state;
            var afterJ = "";
            try{ afterJ = JSON.stringify(res.world); }catch(e){ afterJ = ""; }
            if(beforeJ !== afterJ) res.changed = true;
          }
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    /* P2-c：势力/关系（allied/enemy/informed）固定点重算并随状态保存，不调 LLM。 */
    try{
      var beforeRelJ = JSON.stringify(res.world);
      var relWorld = _deriveRelationsInWorld(res.world, {});
      var afterRelJ = JSON.stringify(relWorld);
      if(afterRelJ !== beforeRelJ){ res.world = relWorld; res.changed = true; }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    if(res.changed){
      st.worldTick = res.world;
      try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
    }
    return res.world;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return null; }
}
/* 只读当前已存在的 worldTick（不初始化），供 UI 判断“未初始化”。 */
function worldTickFor(trav){
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return null;
  if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function") return null;
  try{
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st || st.worldTick === undefined || st.worldTick === null) return null;
    var wt = _wtApi();
    return wt ? wt.ensureWorld(st.worldTick) : st.worldTick;
  }catch(e){ return null; }
}
function defaultWorldTickRules(world, opts){
  var wt = _wtApi();
  if(!wt || typeof wt.defaultRules !== "function") return [];
  try{ return wt.defaultRules(world, opts) || []; }catch(e){ return []; }
}
function _worldModeOfTrav(trav, st){
  try{
    var b = st && st.branch;
    if(b && (b.active === true || b.state === "branch")) return "rewrite";
    if(trav && trav.directorMode === "canon" && !(b && b.brokenAnchors && b.brokenAnchors.length)) return "canon";
    if(b && b.mode === "canon") return "canon";
    if(trav && trav.directorMode === "rewrite") return "rewrite";
  }catch(e){}
  return travDirectorMode(trav || {});
}
function _worldTickOptsFor(trav, st, opts){
  var o = opts || {};
  var node = null;
  try{ node = currentPlotNodeFor(st); }catch(e){ node = null; }
  var actorIds = [];
  if(node){
    if(Array.isArray(node.actorIds)) actorIds = node.actorIds.slice();
    else if(Array.isArray(node.actors)) actorIds = node.actors.map(function(a){ return a && a.id; }).filter(Boolean);
  }
  if(Array.isArray(o.actorIds)){
    o.actorIds.forEach(function(id){ if(id && actorIds.indexOf(id) < 0) actorIds.push(id); });
  }
  var eventIds = [];
  if(node && node.id) eventIds.push(node.id);
  if(Array.isArray(o.eventIds)){
    o.eventIds.forEach(function(id){ if(id && eventIds.indexOf(id) < 0) eventIds.push(id); });
  }
  return {
    node: node,
    nodeId: node && node.id || "",
    stageId: (node && node.stageId) || (st && st.stageId) || "",
    actorIds: actorIds,
    eventIds: eventIds
  };
}
/* P1-h：把世界 tick 产生的 invalidated 事件同步为分支断点（event_prevented）。
 * 只取尚未被 branch.invalidatedEventIds/已有断点覆盖的根失效事件（其下游由
 * branch 因果图传播补齐），避免重复断点；canon 永不从本路径激活分支。 */
function _wtEventTitle(ev, id){
  try{
    var t = plKnowCleanText((ev && (ev.title || ev.label || ev.name)) || id, 80);
    var r = plKnowCleanText((ev && ev.reason) || "", 80);
    if(t && r && t === id) return r || t;
    return t || r || id;
  }catch(e){ return String(id || ""); }
}
function _syncWorldInvalidationToBranch(trav, st, world, mode, directIds){
  var out = { attempted:false, called:0, recorded:0, duplicates:0, branchBecameActive:false,
    errors:[], reason:"", state:null, branch:null };
  try{
    if(!trav || !st || !world || trav.mode !== "plotline" || !trav.plotrunId || mode === "canon") return out;
    if(typeof RP_PLOTRUN === "undefined" || typeof RP_PLOTBRANCH === "undefined" || typeof recordBranchBreak !== "function") return out;
    var b = st.branch || (RP_PLOTBRANCH.ensureState ? RP_PLOTBRANCH.ensureState(st).branch : null);
    if(b && b.mode === "canon" && !isBranchStateActive(b)) return out;
    var evs = (world && world.events && typeof world.events === "object") ? world.events : null;
    if(!evs) return out;
    var covered = Object.create(null);
    function cover(v){
      v = plKnowSafeId(v);
      if(v) covered[v] = 1;
    }
    if(b && Array.isArray(b.invalidatedEventIds)){
      for(var i = 0; i < b.invalidatedEventIds.length; i++) cover(b.invalidatedEventIds[i]);
    }
    var anchors = (b && Array.isArray(b.brokenAnchors)) ? b.brokenAnchors : [];
    for(var a = 0; a < anchors.length; a++){
      var an = anchors[a];
      if(!an || typeof an !== "object") continue;
      if(an.kind === "event_prevented") cover(an.refId);
      if(Array.isArray(an.eventIds)){
        for(var e = 0; e < an.eventIds.length; e++) cover(an.eventIds[e]);
      }
    }
    var ids = [];
    try{ ids = Object.keys(evs).sort(); }catch(err){ ids = []; }
    var directSet = Object.create(null);
    if(Array.isArray(directIds)){
      for(var di = 0; di < directIds.length; di++){
        var did = plKnowSafeId(directIds[di]);
        if(did) directSet[did] = 1;
      }
    }
    var candidates = [], roots = [];
    for(var j = 0; j < ids.length && j < 5000; j++){
      var id = plKnowSafeId(ids[j]);
      if(!id) continue;
      var ev = evs[ids[j]];
      if(!ev || typeof ev !== "object" || ev.status !== "invalidated") continue;
      if(covered[id]) continue;
      var item = { id: id, ev: ev };
      candidates.push(item);
      var deps = Array.isArray(ev.dependsOn) ? ev.dependsOn : [];
      var hasInvDep = false;
      for(var d = 0; d < deps.length; d++){
        var dep = plKnowSafeId(deps[d]);
        var up = dep ? evs[dep] : null;
        if(up && typeof up === "object" && up.status === "invalidated"){ hasInvDep = true; break; }
      }
      if(!hasInvDep || directSet[id]) roots.push(item);
    }
    var chosen = roots.length ? roots : (candidates.length ? [candidates[0]] : []);
    if(!chosen.length) return out;
    var payload = [];
    for(var c = 0; c < chosen.length && c < 20; c++){
      payload.push({
        kind: "event_prevented",
        refId: chosen[c].id,
        label: _wtEventTitle(chosen[c].ev, chosen[c].id),
        nodeId: (st && st.currentNodeId) ? String(st.currentNodeId) : "",
        eventIds: [chosen[c].id]
      });
    }
    out.attempted = true;
    out.called = payload.length;
    var rec = recordBranchBreak(trav, payload, { bounded: true });
    if(rec && typeof rec === "object"){
      out.recorded = rec.recorded || 0;
      out.duplicates = rec.duplicates || 0;
      out.branchBecameActive = !!rec.branchBecameActive;
      out.errors = Array.isArray(rec.errors) ? rec.errors.slice(0, 20) : [];
      out.reason = rec.reason || "";
      out.state = rec.state || null;
      out.branch = rec.branch || null;
    }
  }catch(e){
    out.errors.push(String(e && e.message || e));
  }
  return out;
}
/* 执行一次世界推进/重算（纯规则；canon 档只推进时钟，不改事件/计划）。
 * opts: {days, rules?, avoidText?, node?, actorIds?, eventIds?} */
function runWorldTick(travRef, opts){
  var out = { ok:false, world:null, changes:[], report:null, mode:"", invalidation:null,
    branch:null, branchSync:null, error:"" };
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId){ out.error = "not_plotline"; return out; }
    var wt = _wtApi();
    if(!wt || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN){ out.error = "unavailable"; return out; }
    var o = opts || {};
    var world = syncWorldTick(trav);
    if(!world){ out.error = "no_state"; return out; }
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st){ out.error = "no_state"; return out; }
    world = wt.ensureWorld(st.worldTick || world);
    var mode = _worldModeOfTrav(trav, st);
    var wopts = _worldTickOptsFor(trav, st, o);
    var rules = [];
    if(mode !== "canon"){
      rules = Array.isArray(o.rules) ? o.rules : defaultWorldTickRules(world, {
        nodeId: wopts.nodeId, stageId: wopts.stageId, actorIds: wopts.actorIds
      });
      /* P1-j：知识/时间推进只允许 canon→at_risk；显式规则里的 invalidated 降级。 */
      try{
        rules = rules.map(function(r){
          if(!r || typeof r !== "object") return r;
          var copy = {};
          Object.keys(r).forEach(function(k){ copy[k] = r[k]; });
          if(Array.isArray(copy.eventEffects)){
            copy.eventEffects = copy.eventEffects.map(function(ef){
              if(ef && ef.status === "invalidated"){
                var e2 = {};
                Object.keys(ef).forEach(function(k){ e2[k] = ef[k]; });
                e2.status = "at_risk";
                return e2;
              }
              return ef;
            });
          }
          return copy;
        });
      }catch(e){ rules = Array.isArray(o.rules) ? o.rules : []; }
    }
    var days = (o.days === undefined || o.days === null) ? 0 : o.days;
    var snapEvRun = _plotSnapEventStatuses(world);
    var logLenBeforeRun = (world.log && Array.isArray(world.log)) ? world.log.length : 0;
    var r1 = wt.tick(world, { days: days, rules: rules });
    var state = r1.state;
    var changes = r1.changes ? r1.changes.slice() : [];
    changes = _plotRestoreBoundedInvalidation(state, snapEvRun, changes);
    _plotFixTickLog(state, logLenBeforeRun, changes);
    state = _deriveRelationsInWorld(state, {});
    /* P1-j：普通正文/规避关键词不再直推 invalidated；事件失效只走 applyPlotAction
     * 规则行动校验。知识写入最多 canon→at_risk，且不在此路径激活分支。 */
    var invalidation = null;
    st = RP_PLOTRUN.load(trav.plotrunId) || st;
    st.worldTick = state;
    try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
    var branchSync = { attempted:false, called:0, recorded:0, duplicates:0,
      branchBecameActive:false, errors:[], reason:"rule_action_only", state:null, branch:st.branch || null };
    out.branch = st.branch || null;
    out.branchSync = branchSync;
    out.ok = true;
    out.world = state;
    out.changes = changes;
    out.report = wt.reportState ? wt.reportState(state) : null;
    out.mode = mode;
    out.invalidation = invalidation;
    return out;
  }catch(e){
    out.error = String(e && e.message || e);
    return out;
  }
}
/* 写入知识账（只写指定 actor，不广播）并触发一次世界 tick/保存。 */
function addPlotKnowledge(travRef, entries, opts){
  var out = { ok:false, added:0, updated:0, rejected:0, applied:0, world:null, changes:[], report:null, error:"" };
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId){ out.error = "not_plotline"; return out; }
    var wt = _wtApi();
    if(!wt || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN){ out.error = "unavailable"; return out; }
    var o = opts || {};
    var world = syncWorldTick(trav);
    if(!world){ out.error = "no_state"; return out; }
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st){ out.error = "no_state"; return out; }
    world = wt.ensureWorld(st.worldTick || world);
    var list = Array.isArray(entries) ? entries : (entries ? [entries] : []);
    var added = 0, updated = 0, rejected = 0;
    for(var i = 0; i < list.length && i < 50; i++){
      var ent = list[i];
      if(!ent || typeof ent !== "object"){ rejected++; continue; }
      var actorId = String(ent.actorId == null ? "" : ent.actorId).trim();
      var text = String(ent.text == null ? "" : ent.text).trim();
      var factId = String(ent.factId || ent.id || "").trim();
      if(!actorId || (!text && !factId)){ rejected++; continue; }
      var fact = {
        id: factId || undefined,
        text: text || factId,
        tags: Array.isArray(ent.tags) ? ent.tags.slice(0, 20) : [],
        source: ent.source || "traveler"
      };
      if(ent.confidence !== undefined && ent.confidence !== null && ent.confidence !== ""){
        var confNum = Number(ent.confidence);
        if(isFinite(confNum)) fact.confidence = Math.max(0, Math.min(1, confNum));
      }
      var knowMeta = { tags: fact.tags, source: fact.source, day: world.clock.day };
      if(fact.confidence !== undefined) knowMeta.confidence = fact.confidence;
      var ar = wt.addKnowledge(world, actorId, fact, knowMeta);
      if(!ar || !ar.ok){ rejected++; continue; }
      world = ar.state;
      if(ar.added) added++;
      else if(ar.updated) updated++;
    }
    var changed = added + updated;
    st = RP_PLOTRUN.load(trav.plotrunId) || st;
    st.worldTick = world;
    var tickRes = null;
    if(changed > 0 || o.forceTick || o.avoidText || list.length > 0){
      try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
      var avoidParts = [];
      if(typeof o.reply === "string") avoidParts.push(o.reply);
      if(typeof o.playerText === "string") avoidParts.push(o.playerText);
      if(typeof o.text === "string") avoidParts.push(o.text);
      var tickOpts = {};
      Object.keys(o).forEach(function(k){ tickOpts[k] = o[k]; });
      tickOpts.days = (o.days === undefined || o.days === null) ? 0 : o.days;
      tickOpts.avoidText = o.avoidText || avoidParts.join("\n");
      tickRes = runWorldTick(trav, tickOpts);
      if(tickRes && tickRes.ok){ world = tickRes.world; }
    }
    out.ok = true;
    out.added = added;
    out.updated = updated;
    out.rejected = rejected;
    out.applied = changed;
    out.world = world;
    out.changes = (tickRes && tickRes.changes) || [];
    out.report = (tickRes && tickRes.report) || (wt.reportState ? wt.reportState(world) : null);
    out.tick = tickRes;
    return out;
  }catch(e){
    out.error = String(e && e.message || e);
    return out;
  }
}
function advanceWorldTick(travRef, days, opts){
  var o = {};
  if(opts && typeof opts === "object"){ Object.keys(opts).forEach(function(k){ o[k] = opts[k]; }); }
  var d = Number(days);
  if(!isFinite(d) || d < 0) d = 1;
  o.days = Math.floor(d);
  return runWorldTick(travRef, o);
}
/* ================= 原著线 P2-a：时间推进自动触发（后台 tick） =================
 * 供跨天/离场/章末等真实运行时入口调用：默认不调用 LLM/judge、不弹幕间、不写聊天历史，
 * 只推进 plotrun.worldTick 并落盘。canon 原著档不触发；坏输入/坏会话不抛。 */
function _bgTickReason(o){
  var r = "";
  try{ r = String((o && o.reason != null) ? o.reason : "time_advance").trim(); }catch(e){ r = ""; }
  r = r.replace(/[^\w:\-\.]+/g, "_").slice(0, 60);
  return r || "time_advance";
}
function _bgTickKey(o, reason){
  try{
    if(o && typeof o.key === "string" && o.key.trim())
      return (reason + "|" + o.key.trim()).slice(0, 160);
  }catch(e){}
  var parts = [reason];
  try{
    if(o && o.nodeId) parts.push("node:" + String(o.nodeId).slice(0, 80));
    if(o && o.stageId) parts.push("stage:" + String(o.stageId).slice(0, 80));
    if(o && o.day !== undefined && o.day !== null) parts.push("day:" + String(o.day).slice(0, 40));
    else if(o && o.targetDay !== undefined && o.targetDay !== null) parts.push("day:" + String(o.targetDay).slice(0, 40));
    else if(o && o.date) parts.push("date:" + String(o.date).slice(0, 40));
    else if(o && o.dayKey) parts.push("day:" + String(o.dayKey).slice(0, 40));
  }catch(e){}
  return parts.join("|").slice(0, 160);
}
function _bgDowngradeRules(rules){
  try{
    return (Array.isArray(rules) ? rules : []).map(function(r){
      if(!r || typeof r !== "object") return r;
      var copy = {};
      Object.keys(r).forEach(function(k){ copy[k] = r[k]; });
      if(Array.isArray(copy.eventEffects)){
        copy.eventEffects = copy.eventEffects.map(function(ef){
          if(ef && ef.status === "invalidated"){
            var e2 = {};
            Object.keys(ef).forEach(function(k){ e2[k] = ef[k]; });
            e2.status = "at_risk";
            return e2;
          }
          return ef;
        });
      }
      return copy;
    });
  }catch(e){ return []; }
}
function runBackgroundTick(travRef, opts){
  var out = { ok:false, changed:false, duplicate:false, skipped:"", state:null, world:null,
    branch:null, tick:null, changes:[], report:null, reason:"", key:"", day:0, fromDay:0, error:"" };
  try{
    var o = (opts && typeof opts === "object" && !Array.isArray(opts)) ? opts : {};
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId){ out.error = "not_plotline"; out.skipped = "not_plotline"; return out; }
    var wt = _wtApi();
    if(!wt || typeof wt.tick !== "function" || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN
       || typeof RP_PLOTRUN.load !== "function" || typeof RP_PLOTRUN.save !== "function"){
      out.error = "unavailable"; out.skipped = "unavailable"; return out;
    }
    var st0 = RP_PLOTRUN.load(trav.plotrunId);
    if(!st0){ out.error = "no_state"; out.skipped = "no_state"; return out; }
    var mode = _worldModeOfTrav(trav, st0);
    if(mode === "canon"){
      var ex = null;
      try{ if(st0.worldTick !== undefined && st0.worldTick !== null) ex = wt.ensureWorld(st0.worldTick); }catch(e){ ex = null; }
      out.error = "canon"; out.skipped = "canon"; out.state = ex; out.world = ex;
      out.branch = st0.branch || null;
      out.day = (ex && ex.clock && isFinite(ex.clock.day)) ? ex.clock.day : 0;
      out.fromDay = out.day;
      return out;
    }
    var reason = _bgTickReason(o);
    var daysRaw = (o.days === undefined || o.days === null) ? 1 : Number(o.days);
    var days = (isFinite(daysRaw) && daysRaw > 0) ? Math.floor(daysRaw) : 0;
    if(days > 3650) days = 3650;
    var ensured = _ensureWorldInState(st0);
    if(!ensured || !ensured.world){ out.error = "no_state"; out.skipped = "no_state"; return out; }
    var world = ensured.world;
    var beforeDay = (world.clock && isFinite(world.clock.day)) ? world.clock.day : 0;
    var key = _bgTickKey(o, reason);
    var marks = Array.isArray(st0.backgroundTickKeys) ? st0.backgroundTickKeys : [];
    var dup = (st0.lastTickKey === key || marks.indexOf(key) >= 0);
    if(dup){
      try{
        var dupOldJ = JSON.stringify(world);
        var dupWorld = _deriveRelationsInWorld(world, {});
        if(JSON.stringify(dupWorld) !== dupOldJ){
          world = dupWorld;
          st0.worldTick = world;
          try{ RP_PLOTRUN.save(st0); }catch(e){}
        }
      }catch(e){}
      out.ok = true; out.changed = false; out.duplicate = true; out.skipped = "duplicate";
      out.state = world; out.world = world; out.branch = st0.branch || null;
      out.reason = reason; out.key = key; out.day = beforeDay; out.fromDay = beforeDay;
      try{ out.report = wt.reportState ? wt.reportState(world) : null; }catch(e){}
      return out;
    }
    var wopts = _worldTickOptsFor(trav, st0, o);
    var rules = defaultWorldTickRules(world, {
      nodeId: wopts.nodeId, stageId: wopts.stageId, actorIds: wopts.actorIds
    });
    rules = _bgDowngradeRules(rules);
    var snapEv = _plotSnapEventStatuses(world);
    var beforeJ = "";
    try{ beforeJ = JSON.stringify(world); }catch(e){ beforeJ = ""; }
    var logLenBeforeAdv = (world.log && Array.isArray(world.log)) ? world.log.length : 0;
    var r1 = wt.tick(world, { days: days, rules: rules, reason: reason });
    if(!r1 || !r1.ok || !r1.state){ out.error = "tick_failed"; out.state = world; out.world = world; out.branch = st0.branch || null; return out; }
    var state = r1.state;
    var changes = r1.changes ? r1.changes.slice() : [];
    changes = _plotRestoreBoundedInvalidation(state, snapEv, changes);
    _plotFixTickLog(state, logLenBeforeAdv, changes);
    state = _deriveRelationsInWorld(state, {});
    var afterDay = (state.clock && isFinite(state.clock.day)) ? state.clock.day : beforeDay;
    var tickChanged = (beforeDay !== afterDay) || changes.length > 0;
    try{
      if(!tickChanged && beforeJ){
        var tickJ = JSON.stringify(state);
        if(tickJ !== beforeJ) tickChanged = true;
      }
    }catch(e){}
    if(tickChanged){
      try{
        var alog = Array.isArray(state.actionLog) ? state.actionLog.slice() : [];
        alog.push({ type:"background_tick", reason:reason, day:afterDay, days:days, source:"time_advance" });
        if(alog.length > 200) alog = alog.slice(alog.length - 200);
        state.actionLog = alog;
      }catch(e){}
    }
    try{
      if(state.log && state.log.length){
        var lastLog = state.log[state.log.length - 1];
        if(lastLog && lastLog.day === afterDay && lastLog.reason !== reason) lastLog.reason = reason;
      }
    }catch(e){}
    state.lastTickKey = key;
    state.lastTickReason = reason;
    var changed = tickChanged;
    var st2 = RP_PLOTRUN.load(trav.plotrunId) || st0;
    st2.worldTick = state;
    st2.lastTickKey = key;
    st2.lastTickReason = reason;
    var keys = Array.isArray(st2.backgroundTickKeys) ? st2.backgroundTickKeys.slice() : [];
    if(keys.indexOf(key) < 0) keys.push(key);
    if(keys.length > 60) keys = keys.slice(keys.length - 60);
    st2.backgroundTickKeys = keys;
    try{ RP_PLOTRUN.save(st2); }catch(e){}
    out.ok = true; out.changed = !!changed; out.duplicate = false;
    out.state = state; out.world = state; out.branch = st2.branch || null;
    out.tick = r1; out.changes = changes;
    out.report = wt.reportState ? wt.reportState(state) : null;
    out.reason = reason; out.key = key; out.day = afterDay; out.fromDay = beforeDay;
    return out;
  }catch(e){
    out.error = String(e && e.message || e);
    try{ console.warn('[fusheng]', out.error); }catch(_e){}
    return out;
  }
}
function advanceWorldDay(travRef, days, reason, opts){
  var o = {};
  if(opts && typeof opts === "object" && !Array.isArray(opts)){
    Object.keys(opts).forEach(function(k){ o[k] = opts[k]; });
  }
  if(reason && typeof reason === "object" && !Array.isArray(reason)){
    if(!opts) Object.keys(reason).forEach(function(k){ if(o[k] === undefined) o[k] = reason[k]; });
    reason = reason.reason;
  }
  var d = Number(days);
  if(!isFinite(d) || d < 0) d = 1;
  o.days = Math.floor(d);
  if(reason !== undefined && reason !== null && String(reason) !== "") o.reason = String(reason);
  if(!o.reason) o.reason = "time_advance";
  return runBackgroundTick(travRef, o);
}
/* 通过 plotrunId 找绑定的 plotline 会话（供 RP_PLOTRUN 离场/章末钩子回查）。 */
function travForPlotrun(plotrunId){
  try{
    if(!plotrunId) return null;
    var list = recent() || [];
    for(var i = 0; i < list.length; i++){
      var t = list[i];
      if(t && t.mode === "plotline" && t.plotrunId === plotrunId) return t;
    }
    try{
      for(var j = 0; j < localStorage.length && j < 500; j++){
        var k = localStorage.key(j);
        if(!k || k.indexOf("nd_trav_") !== 0 || k === "nd_trav_list" || k.indexOf("nd_travws_") === 0) continue;
        var id = k.slice("nd_trav_".length);
        var s = get(id);
        if(s && s.mode === "plotline" && s.plotrunId === plotrunId) return s;
      }
    }catch(e){}
  }catch(e){}
  return null;
}
/* 从分支失效同步到 worldTick：把 branch invalidated/断点关联事件标 invalidated 并传播。 */
function _syncWorldInvalidatedFromBranch(st){
  try{
    var wt = _wtApi();
    if(!wt || !st) return;
    var b = st.branch;
    if(!b) return;
    var ensured = _ensureWorldInState(st);
    if(!ensured || !ensured.world) return;
    var world = ensured.world;
    var ids = [];
    function addId(id){
      id = String(id == null ? "" : id).trim();
      if(id && ids.indexOf(id) < 0) ids.push(id);
    }
    if(Array.isArray(b.invalidatedEventIds)) b.invalidatedEventIds.forEach(addId);
    var anchors = Array.isArray(b.brokenAnchors) ? b.brokenAnchors : [];
    for(var a = 0; a < anchors.length; a++){
      var an = anchors[a] || {};
      if(an.kind === "event_prevented" || an.kind === "object_destroyed" || an.kind === "anchor_broken"){
        addId(an.refId);
      }
      if(Array.isArray(an.eventIds)) an.eventIds.forEach(addId);
    }
    var changed = false;
    for(var i = 0; i < ids.length; i++){
      var ev = world.events && world.events[ids[i]];
      if(!ev) continue;
      if(ev.status === "invalidated" || ev.status === "replaced") continue;
      ev.status = "invalidated";
      ev.reason = "分支断点导致原著事件失效";
      changed = true;
    }
    if(changed || ensured.changed){
      var mode = (b.mode === "canon") ? "canon" : "rewrite";
      var rules = mode === "canon" ? [] : (wt.defaultRules ? wt.defaultRules(world, {}) : []);
      var tick = wt.tick(world, { days: 0, rules: rules });
      st.worldTick = _deriveRelationsInWorld(tick.state, {});
    } else {
      st.worldTick = _deriveRelationsInWorld(world, {});
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}

/* P1-h：无 worldtick 时的独立 enrich 兜底（RP_TRAVERSE.enrichEventGraph 可直接调用）；
 * plotEventsFor 自身只在 RP_WORLDTICK 已加载时启用 enrich，避免改变旧独立上下文语义。 */
function _egSafeId(v){
  var s = String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").trim();
  if(s.length > 120) s = s.slice(0, 120);
  if(!s || s === "__proto__" || s === "constructor" || s === "prototype") return "";
  return s;
}
function _egListIds(v, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  var lim = Math.min(v.length, max || 100);
  for(var i = 0; i < lim; i++){
    var id = _egSafeId(v[i]);
    if(!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}
function _egReach(startId, targetId, depsMap, maxNodes){
  if(!startId || !targetId) return false;
  var stack = [startId], seen = Object.create(null), guard = 0;
  var lim = (maxNodes > 0) ? maxNodes : 5000;
  while(stack.length && guard < lim){
    guard++;
    var cur = stack.pop();
    if(cur === targetId) return true;
    if(seen[cur]) continue;
    seen[cur] = 1;
    var deps = depsMap[cur];
    if(!Array.isArray(deps)) continue;
    for(var i = 0; i < deps.length; i++){
      var d = _egSafeId(deps[i]);
      if(d && !seen[d]) stack.push(d);
    }
  }
  return false;
}
function _enrichEventGraphLocal(events, opts){
  try{
    if(!Array.isArray(events)) return [];
    var o = (opts && typeof opts === "object" && !Array.isArray(opts)) ? opts : {};
    var strict = o.strict === true;
    var out = [], seen = Object.create(null), stageOf = Object.create(null), depsMap = Object.create(null);
    var lim = Math.min(events.length, 5000);
    for(var i = 0; i < lim; i++){
      var raw = events[i];
      if(!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      var id = _egSafeId(raw.id);
      if(!id || seen[id]) continue;
      var ev = {};
      var keys = [];
      try{ keys = Object.keys(raw); }catch(e){ keys = []; }
      for(var k = 0; k < keys.length; k++){
        var key = keys[k];
        if(key === "__proto__" || key === "constructor" || key === "prototype") continue;
        var val;
        try{ val = raw[key]; }catch(e){ continue; }
        ev[key] = Array.isArray(val) ? val.slice() : val;
      }
      ev.id = id;
      ev.dependsOn = _egListIds(raw.dependsOn, 100);
      ev.actorIds = _egListIds(raw.actorIds, 100);
      seen[id] = 1;
      stageOf[id] = _egSafeId(raw.stageId);
      depsMap[id] = ev.dependsOn;
      out.push(ev);
    }
    var lastByStage = Object.create(null);
    for(var idx = 0; idx < out.length; idx++){
      var B = out[idx];
      var stageId = stageOf[B.id] || "";
      if(!Object.prototype.hasOwnProperty.call(lastByStage, stageId)) lastByStage[stageId] = Object.create(null);
      var prev = lastByStage[stageId];
      var actors = B.actorIds || [];
      var deps = B.dependsOn || [];
      if(actors.length){
        var skip = false;
        if(strict){
          if(deps.length) skip = true;
        } else {
          for(var d = 0; d < deps.length; d++){
            var depId = _egSafeId(deps[d]);
            if(depId && Object.prototype.hasOwnProperty.call(stageOf, depId) && stageOf[depId] === stageId){
              skip = true;
              break;
            }
          }
        }
        if(!skip){
          var bestIdx = -1, bestId = "";
          for(var ai = 0; ai < actors.length; ai++){
            var rec = prev[actors[ai]];
            if(rec && rec.idx > bestIdx){ bestIdx = rec.idx; bestId = rec.id; }
          }
          if(bestId && bestId !== B.id && deps.indexOf(bestId) < 0){
            if(!_egReach(bestId, B.id, depsMap, out.length + 2)) deps.push(bestId);
          }
        }
      }
      for(var ua = 0; ua < actors.length; ua++) prev[actors[ua]] = { idx: idx, id: B.id };
    }
    return out;
  }catch(e){
    return [];
  }
}
function enrichEventGraph(events, opts){
  var wt = _wtApi();
  if(wt && typeof wt.enrichEventGraph === "function") return wt.enrichEventGraph(events, opts);
  return _enrichEventGraphLocal(events, opts);
}
function _enrichPlotEvents(events){
  try{
    if(!Array.isArray(events)) return [];
    var wt = _wtApi();
    if(wt && typeof wt.enrichEventGraph === "function") return wt.enrichEventGraph(events);
    return events;
  }catch(e){
    return Array.isArray(events) ? events : [];
  }
}
/* 取原著事件数组（directorDefinitions[0].events 优先，兼容旧卡 nodes）。
 * P1-h：返回补齐同幕同角色隐式因果边的事件副本（不改 worldcard 原始对象）。 */
function plotEventsFor(x){
  var runId = "";
  try{
    if(typeof x === "string") runId = x;
    else if(x && typeof x === "object") runId = x.runId || x.worldId || "";
  }catch(e){ runId = ""; }
  if(!runId) return [];
  var wc = null;
  try{ if(typeof getWorldcard === "function") wc = getWorldcard(runId); }catch(e){}
  if(!wc){
    try{ if(typeof window !== "undefined" && window && window["__WORLDCARD_" + runId]) wc = window["__WORLDCARD_" + runId]; }catch(e){}
  }
  var dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
  if(dd){
    if(Array.isArray(dd.events) && dd.events.length) return _enrichPlotEvents(dd.events);
    if(Array.isArray(dd.nodes)) return _enrichPlotEvents(dd.nodes);
  }
  try{
    if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.allNodes === "function")
      return _enrichPlotEvents(RP_PLOTRUN.allNodes(runId) || []);
  }catch(e){}
  return [];
}
/* P1-e：把当前 plotrun 节点整理成判定/提示用的只读结构（id/标题/演员 id+名字）。
 * 演员 id 来自节点 actorIds，名字用世界卡 characters 映射；世界卡/剧情模块缺失时降级为 id。 */
function currentPlotNodeFor(st){
  if(!st || !st.currentNodeId) return null;
  var node = null;
  try{
    if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN){
      if(typeof RP_PLOTRUN.currentNode === "function") node = RP_PLOTRUN.currentNode(st);
      if(!node && typeof RP_PLOTRUN.nodeById === "function") node = RP_PLOTRUN.nodeById(st.runId, st.currentNodeId);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!node) node = { id: st.currentNodeId, title: "", stageId: st.stageId || "" };
  var cmap = {};
  try{
    var wc = null;
    if(typeof getWorldcard === "function") wc = getWorldcard(st.runId);
    if(!wc && typeof window !== "undefined" && window) wc = window["__WORLDCARD_" + st.runId];
    var dd = wc && wc.directorDefinitions && wc.directorDefinitions[0];
    ((dd && dd.characters) || []).forEach(function(c){
      if(c && c.id) cmap[String(c.id)] = String(c.name || c.id);
    });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var actors = [], seen = {};
  var ids = Array.isArray(node.actorIds) ? node.actorIds : [];
  for(var i = 0; i < ids.length && i < 30; i++){
    var id = String(ids[i] == null ? "" : ids[i]).trim();
    if(!id || seen[id]) continue;
    seen[id] = 1;
    actors.push({ id: id, name: cmap[id] || id });
  }
  if(Array.isArray(node.actors)){
    for(var j = 0; j < node.actors.length && j < 30; j++){
      var a = node.actors[j];
      if(!a || typeof a !== "object") continue;
      var aid = String(a.id || a.refId || "").trim();
      if(!aid || seen[aid]) continue;
      seen[aid] = 1;
      actors.push({ id: aid, name: String(a.name || a.label || cmap[aid] || aid) });
    }
  }
  return {
    id: String(node.id || st.currentNodeId || ""),
    title: String(node.title || ""),
    label: String(node.label || node.name || node.title || ""),
    intent: String(node.intent || ""),
    description: String(node.intent || ""),
    stageId: String(node.stageId || st.stageId || ""),
    actorIds: ids.slice(),
    actors: actors,
    execution: String(node.execution || ""),
    conditions: Array.isArray(node.conditions) ? node.conditions.slice(0, 12) : [],
    dependsOn: Array.isArray(node.dependsOn) ? node.dependsOn.slice(0, 20) : []
  };
}
function pbPromptSafe(v, max){
  var s = String(v == null ? "" : v).replace(/[<>]/g, "").replace(/\s+/g, " ").trim();
  if(max > 0 && s.length > max) s = s.slice(0, max - 1) + "…";
  return s;
}
function isBranchStateActive(b){
  return !!(b && (b.active === true || b.state === "branch" || (b.brokenAnchors && b.brokenAnchors.length)));
}
/* 原著线主视角铁律：镜头始终跟随旅人；不在场的关键事件不在正文硬切，交给幕间小剧场。 */
function plotPerspectiveRule(){
  return "【主视角铁律】叙事镜头始终跟随旅人（玩家本人），只写旅人所在场景可感知的人/事、他人对旅人的言行、旅人自己的动作与感受；" +
    "不得跳场写旅人不在场的原著角色内心、幕后事件或全知信息。" +
    "关键事件若旅人不在场：正文不得硬切视角去演；后果交由「命运扰动 · 幕间小剧场」另呈，旅人不能凭空知道幕间内容。";
}
/* 《网调》防剧透知识边界：第1~4章只给线索和怀疑，第5章《搜查》才由沈渊确认；
 * 沈清鸢到第28章《赴约》开门才认出主人是沈渊，第29章才在明面上试探。 */
function plotSpoilerRule(trav){
  /* P1: 通用知识边界由剧本包 knowledge 元数据驱动；不再写死《网调》包 id/章节。 */
  try{
    if(!trav || !trav.plotrunId || !trav.worldId) return "";
    if(typeof RP_KNOWLEDGE === "undefined" || !RP_KNOWLEDGE) return "";
    return RP_KNOWLEDGE.promptForTrav(trav);
  }catch(e){ return ""; }
}
function branchPromptFor(trav){
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId){
    return (trav && trav.plotrunId) ? plotSpoilerRule(trav) : "";
  }
  var perspective = plotPerspectiveRule() + plotSpoilerRule(trav);
  if(typeof RP_PLOTBRANCH === "undefined" || !RP_PLOTBRANCH) return perspective;
  var st = syncPlotBranch(trav);
  if(!st || !st.branch) return perspective;
  var active = isBranchStateActive(st.branch);
  var events = plotEventsFor(st);
  var p = "";
  try{
    p = RP_PLOTBRANCH.buildBranchPrompt(st, {maxLen: 1200, events: events, modeHint: !active});
  }catch(e){ p = ""; }
  if(!p) return perspective;
  /* P1-e：断点标注加固为「每轮恰好一个隐藏块」的强制契约，并放到 prompt 最末尾
   * （其他段落与主视角铁律之后）；给出当前节点 id、标题、演员 actor id 示例。 */
  var info = null;
  try{ info = currentPlotNodeFor(st); }catch(e){ info = null; }
  var nodeId = (info && info.id) ? pbPromptSafe(info.id, 80) : "当前节点id";
  var nodeTitle = (info && info.title) ? pbPromptSafe(info.title, 80) : "当前节点标题";
  var actors = (info && info.actors) || [];
  var actorRef = actors.length ? pbPromptSafe(actors[0].id, 80) : "角色actorId";
  var actorName = actors.length ? pbPromptSafe(actors[0].name, 40) : "角色名";
  var actorList = actors.slice(0, 8).map(function(a){
    return pbPromptSafe(a.name, 40) + "(" + pbPromptSafe(a.id, 80) + ")";
  }).join("、") || "（暂无；可用角色 actor id）";
  var exPrevent = { kind: "event_prevented", refId: nodeId, label: pbPromptSafe(nodeTitle + "被阻止", 80), eventIds: [nodeId] };
  var exDead = { kind: "actor_dead", refId: actorRef, label: pbPromptSafe(actorName + "死亡", 80), eventIds: [] };
  var contract = "\n【断点标注·强制契约】原著线·改命档/分支态：每一轮回复都必须在正文最末尾输出恰好一个隐藏块 " +
    "<!-- <plbranch>{\"breaks\":[...]}</plbranch> -->；即使本轮没有任何关键改写，也必须输出 {\"breaks\":[]}；" +
    "正文不得解释、提及该隐藏块。\n" +
    "当前节点：" + nodeId + "「" + nodeTitle + "」；相关演员（actor id）：" + actorList + "。\n" +
    "event_prevented 的 refId 用当前节点 id（" + nodeId + "）；actor_dead/actor_missing 的 refId 用 actor id（" +
    actorRef + "），不要用角色名；kind 仅限 event_prevented/actor_dead/actor_missing/object_destroyed/anchor_broken。\n" +
    "示例（阻止/替代当前节点事件）：<!-- <plbranch>" + JSON.stringify(exPrevent) + "</plbranch> -->\n" +
    "示例（关键角色死亡）：<!-- <plbranch>" + JSON.stringify(exDead) + "</plbranch> -->\n" +
    "示例（本轮无关键改写）：<!-- <plbranch>{\"breaks\":[]}</plbranch> -->";
  return p + "\n" + perspective + contract;
}
/* 主模型 prompt 末尾隐藏块契约：人物知识标注。给出当前节点 actor id 候选；无学习也给空块。 */
function plotKnowPromptFor(trav){
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return "";
  if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN) return "";
  var info = null, st = null;
  try{ st = RP_PLOTRUN.load(trav.plotrunId); info = currentPlotNodeFor(st); }catch(e){ info = null; }
  var nodeId = (info && info.id) ? pbPromptSafe(info.id, 80) : "当前节点id";
  var nodeTitle = (info && info.title) ? pbPromptSafe(info.title, 80) : "当前节点标题";
  var actors = (info && info.actors) || [];
  var actorRef = actors.length ? pbPromptSafe(actors[0].id, 80) : "actor-xxx";
  var actorList = actors.slice(0, 8).map(function(a){
    return pbPromptSafe(a.name, 40) + "(" + pbPromptSafe(a.id, 80) + ")";
  }).join("、") || "（暂无；可用角色 actor id）";
  var exLearn = { learn: [{ actorId: actorRef, factId: "k-xxx", text: "重要新信息", tags: ["hazard", "place:yiling"], source: "traveler" }] };
  var exEmpty = { learn: [] };
  return "\n【人物知识标注·强制契约】当本轮有人物获得重要新信息（旅人告知/目击/传闻）时，必须在正文之后另起一行输出恰好一个隐藏块 " +
    "<!-- <plknow>" + JSON.stringify(exLearn) + "</plknow> -->；" +
    "若本轮没有任何人物获得新信息，也必须输出 <!-- <plknow>" + JSON.stringify(exEmpty) + "</plknow> -->；正文不得解释、提及或复述该隐藏块。\n" +
    "当前节点：" + nodeId + "「" + nodeTitle + "」；actorId 候选（只能写实际获得信息的那个角色，禁止全员广播）：" + actorList + "。\n" +
    "learn 每条字段：actorId、factId（可省，如 k-yiling-tiger）、text（简短事实）、tags（字符串数组，如 hazard、place:yiling、yiling_tiger）、" +
    "source（traveler=旅人告知 / witness=目击 / rumor=传闻 / investigation=推查）。只写获得信息者本人，不要写进旅人知识账。";
}
/* 解析/剥离隐藏知识块：<!-- <plknow>{"learn":[...]}</plknow> --> 或裸 <plknow>...</plknow>。
 * 无块时原样返回；坏 JSON/坏项丢弃不抛；返回白名单清洗后的 learn 数组。 */
function plKnowCleanText(v, max){
  var s = String(v == null ? "" : v);
  s = s.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, " ")
       .replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, " ")
       .replace(/<[^>]*>/g, " ")
       .replace(/[<>]/g, "")
       .replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
       .replace(/\s+/g, " ").trim();
  if(max > 0 && s.length > max) s = s.slice(0, max - 1) + "…";
  return s;
}
function plKnowSafeId(v){
  var s = String(v == null ? "" : v).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/\s+/g, "").trim();
  if(s.length > 120) s = s.slice(0, 120);
  if(!s || s === "__proto__" || s === "constructor" || s === "prototype") return "";
  if(/[<>"']/.test(s)) return "";
  return s;
}
function extractPlotKnowBlock(text){
  var src = (text == null) ? "" : String(text);
  var found = false, learn = [], errors = [];
  var re = /<!--\s*<plknow>([\s\S]*?)<\/plknow>\s*-->|<plknow>([\s\S]*?)<\/plknow>/gi;
  var clean = src.replace(re, function(m, a, b){
    found = true;
    var body = (a != null ? a : (b != null ? b : ""));
    var obj = null;
    try{ obj = JSON.parse(body); }catch(e){ errors.push("bad json"); return ""; }
    var raw = null;
    if(Array.isArray(obj)) raw = obj;
    else if(obj && typeof obj === "object" && Array.isArray(obj.learn)) raw = obj.learn;
    else if(obj && typeof obj === "object" && obj.learn && typeof obj.learn === "object") raw = [obj.learn];
    else errors.push("bad shape");
    if(raw){
      for(var i = 0; i < raw.length && i < 40 && learn.length < 20; i++){
        var item = raw[i];
        if(!item || typeof item !== "object" || Array.isArray(item)) continue;
        var actorId = plKnowSafeId(item.actorId);
        var text = plKnowCleanText(item.text, 300);
        if(!actorId || !text) continue;
        var factId = plKnowSafeId(item.factId || item.id);
        var tags = [], seenTags = Object.create(null);
        if(Array.isArray(item.tags)){
          for(var t = 0; t < item.tags.length && t < 20; t++){
            var tg = plKnowCleanText(item.tags[t], 60);
            if(!tg || seenTags[tg]) continue;
            seenTags[tg] = 1;
            tags.push(tg);
          }
        }
        var source = plKnowCleanText(item.source || "traveler", 40) || "traveler";
        if(["witness", "traveler", "rumor", "investigation"].indexOf(source) < 0) source = "traveler";
        var learnItem = { actorId: actorId, factId: factId, text: text, tags: tags, source: source };
        var confRaw = item.confidence;
        if(confRaw !== undefined && confRaw !== null && confRaw !== ""){
          var confNum = Number(confRaw);
          if(isFinite(confNum) && confNum >= 0 && confNum <= 1) learnItem.confidence = confNum;
        }
        learn.push(learnItem);
      }
    }
    return "";
  });
  if(found){
    clean = clean.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
  } else {
    clean = src;
  }
  return {found: found, clean: clean, text: clean, learn: learn, errors: errors};
}
/* 回复落盘统一入口用：解析/剥离 plknow，写入知识账（只写被告知者）+ tick + 保存。
 * 即使没有 plknow 块，只要世界状态已存在且本轮文本含明确规避语，也按世界规则评估。 */
function applyPlotKnowReply(replyText, travRef, opts){
  var raw = (replyText == null) ? "" : String(replyText);
  var ex = extractPlotKnowBlock(raw);
  var out = { found: ex.found, text: ex.clean, learn: ex.learn, errors: ex.errors,
    applied: 0, added: 0, updated: 0, rejected: 0, world: null, changes: [], report: null,
    invalidation: null, ticked: false };
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return out;
    var wt = _wtApi();
    if(!wt || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN) return out;
    var o = opts || {};
    var avoidParts = [];
    if(typeof o.reply === "string") avoidParts.push(o.reply);
    if(typeof o.playerText === "string") avoidParts.push(o.playerText);
    if(typeof o.text === "string") avoidParts.push(o.text);
    var avoidText = o.avoidText || avoidParts.join("\n");
    if(ex.learn.length){
      var res = addPlotKnowledge(trav, ex.learn, {
        reply: o.reply, playerText: o.playerText, text: o.text, avoidText: avoidText,
        days: 0, forceTick: false
      });
      out.applied = res.applied || 0;
      out.added = res.added || 0;
      out.updated = res.updated || 0;
      out.rejected = res.rejected || 0;
      out.world = res.world || null;
      out.changes = res.changes || [];
      out.report = res.report || null;
      out.invalidation = (res.tick && res.tick.invalidation) || null;
      out.ticked = true;
      out.ok = !!res.ok;
      out.tick = res.tick || null;
      out.mode = (res.tick && res.tick.mode) || "";
      if(res.error) out.error = res.error;
      return out;
    }
    /* 无新知识：只在世界已初始化且本轮有规避文本时评估（不凭空初始化世界） */
    if(avoidText){
      var existing = worldTickFor(trav);
      if(existing){
        var tickRes = runWorldTick(trav, { days: 0, avoidText: avoidText, forceTick: false });
        if(tickRes && tickRes.ok){
          out.world = tickRes.world;
          out.changes = tickRes.changes || [];
          out.report = tickRes.report || null;
          out.invalidation = tickRes.invalidation || null;
          out.ticked = true;
          out.ok = true;
        }
      }
    }
    return out;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return out; }
}

/* ================= 原著线 P1-j：规则行动校验（RP_WORLDRULES 运行时桥） =================
 * plact 隐藏块/自动判定/手动候选 → proposePlotAction 校验（不改状态）；通过后
 * applyPlotAction 才沿因果边限跳（默认 maxDepth=2 / maxInvalidated=8）标 invalidated，
 * 分支只写 direct brokenAnchor + 限跳 invalidatedEventIds，不走旧 recordBranchBreak 全图传播。
 * 知识写入/普通规避关键词路径不再产生 invalidated。 */
function _wrApi(){
  try{ return (typeof RP_WORLDRULES !== "undefined" && RP_WORLDRULES) ? RP_WORLDRULES : null; }catch(e){ return null; }
}
var PLOT_ACT_TYPES = { avoid_event: 1, lodge_below: 1 };
function _plotActBool(v){
  if(v === true || v === false) return v;
  if(v === 1 || v === "1" || v === "true") return true;
  if(v === 0 || v === "0" || v === "false") return false;
  return undefined;
}
function _plotActNum(v, min, max){
  if(v === undefined || v === null || v === "") return undefined;
  var n = Number(v);
  if(!isFinite(n)) return undefined;
  if(typeof min === "number" && n < min) n = min;
  if(typeof max === "number" && n > max) n = max;
  return n;
}
/* 候选行动白名单清洗：只留规则引擎认识的字段，未知/危险字段丢弃不抛。 */
function _plotActNormalize(raw){
  if(!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  var type = plKnowCleanText(raw.type || raw.actionType || "", 40);
  if(!type || !PLOT_ACT_TYPES[type]) return null;
  var actorId = plKnowSafeId(raw.actorId || raw.actor || "");
  var eventId = plKnowSafeId(raw.eventId || raw.event || "");
  var id = plKnowSafeId(raw.id || "");
  var reqRaw = (raw.requires && typeof raw.requires === "object" && !Array.isArray(raw.requires)) ? raw.requires : {};
  var req = {};
  var factId = plKnowSafeId(reqRaw.factId || reqRaw.evidence || "");
  if(!factId && typeof reqRaw.evidence === "string") factId = plKnowSafeId(reqRaw.evidence);
  else if(!factId && reqRaw.evidence && typeof reqRaw.evidence === "object") factId = plKnowSafeId(reqRaw.evidence.factId || reqRaw.evidence.id);
  if(!factId && raw.factId) factId = plKnowSafeId(raw.factId);
  if(!factId && typeof raw.evidence === "string") factId = plKnowSafeId(raw.evidence);
  else if(!factId && raw.evidence && typeof raw.evidence === "object") factId = plKnowSafeId(raw.evidence.factId || raw.evidence.id);
  if(factId) req.factId = factId;
  var minC = reqRaw.minConfidence;
  if(minC === undefined || minC === null || minC === "") minC = raw.minConfidence;
  if(minC === undefined || minC === null || minC === "") minC = raw.confidence;
  var mc = _plotActNum(minC, 0, 1);
  if(mc !== undefined) req.minConfidence = mc;
  var timeOk = _plotActBool(reqRaw.timeOk);
  if(timeOk === undefined) timeOk = _plotActBool(raw.timeOk);
  if(timeOk !== undefined) req.timeOk = timeOk;
  ["ability", "resource", "maxTravelDays"].forEach(function(k){
    var n = _plotActNum(reqRaw[k], -1e6, 1e9);
    if(n !== undefined) req[k] = n;
  });
  ["allowBusy", "requireActorInEvent"].forEach(function(k){
    var b = _plotActBool(reqRaw[k]);
    if(b === undefined) b = _plotActBool(raw[k]);
    if(b !== undefined) req[k] = b;
  });
  var locationId = plKnowSafeId(reqRaw.locationId || raw.locationId || "");
  var out = { type: type, actorId: actorId, eventId: eventId };
  if(id) out.id = id;
  if(locationId) out.locationId = locationId;
  var dayNum = _plotActNum(raw.day, 0, 1e8);
  if(dayNum !== undefined) out.day = Math.floor(dayNum);
  if(Object.keys(req).length) out.requires = req;
  if(timeOk !== undefined) out.timeOk = timeOk;
  if(req.allowBusy !== undefined) out.allowBusy = req.allowBusy;
  if(req.requireActorInEvent !== undefined) out.requireActorInEvent = req.requireActorInEvent;
  return out;
}
/* 解析/剥离隐藏行动块：<!-- <plact>{"actions":[...]}</plact> --> 或裸标签。
 * 无块原样返回；坏 JSON/坏结构丢弃不抛。 */
function extractPlotActBlock(text){
  var src = (text == null) ? "" : String(text);
  var found = false, actions = [], errors = [];
  var re = /<!--\s*<plact>([\s\S]*?)<\/plact>\s*-->|<plact>([\s\S]*?)<\/plact>/gi;
  var clean = src.replace(re, function(m, a, b){
    found = true;
    var body = (a != null ? a : (b != null ? b : ""));
    var obj = null;
    try{ obj = JSON.parse(body); }catch(e){ errors.push("bad json"); return ""; }
    var raw = null;
    if(Array.isArray(obj)) raw = obj;
    else if(obj && typeof obj === "object" && Array.isArray(obj.actions)) raw = obj.actions;
    else if(obj && typeof obj === "object" && obj.actions && typeof obj.actions === "object" && !Array.isArray(obj.actions)) raw = [obj.actions];
    else if(obj && typeof obj === "object" && obj.type) raw = [obj];
    else errors.push("bad shape");
    if(raw){
      for(var i = 0; i < raw.length && actions.length < 20; i++){
        var n = _plotActNormalize(raw[i]);
        if(n) actions.push(n);
        else errors.push("bad action");
      }
    }
    return "";
  });
  if(found){
    clean = clean.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
  } else {
    clean = src;
  }
  return {found: found, clean: clean, text: clean, actions: actions, errors: errors};
}
/* 主模型 prompt 末尾隐藏行动契约：只在角色真的改变原著事件时输出，犹豫/闲聊输出空。 */
function plotActPromptFor(trav){
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return "";
  if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN) return "";
  var info = null;
  try{ info = currentPlotNodeFor(RP_PLOTRUN.load(trav.plotrunId)); }catch(e){ info = null; }
  var nodeId = (info && info.id) ? pbPromptSafe(info.id, 80) : "event-xxx";
  var nodeTitle = (info && info.title) ? pbPromptSafe(info.title, 80) : "当前节点标题";
  var actors = (info && info.actors) || [];
  var actorRef = actors.length ? pbPromptSafe(actors[0].id, 80) : "actor-xxx";
  var actorList = actors.slice(0, 8).map(function(a){
    return pbPromptSafe(a.name, 40) + "(" + pbPromptSafe(a.id, 80) + ")";
  }).join("、") || "（暂无；可用角色 actor id）";
  var exAction = { actions: [{
    type: "avoid_event", actorId: actorRef, eventId: nodeId,
    requires: { factId: "k-yiling-tiger", minConfidence: 0.6 }, timeOk: true
  }] };
  var exEmpty = { actions: [] };
  return "\n【规则行动标注·强制契约】只有角色真的做出改变原著事件的决定/行动，或结果已发生的完成态（如避开/绕路/借宿暂避、进王婆屋中/老母应下借宿/灶前拨火/放下板斧/宿钱已付）时，" +
    "才在正文之后另起一行输出恰好一个隐藏块 <!-- <plact>" + JSON.stringify(exAction) + "</plact> -->；" +
    "仅质疑、犹豫、警告、闲聊、未决（如「先看后住」「天亮再定」）或尚未行动时不得输出行动，必须输出 <!-- <plact>" + JSON.stringify(exEmpty) + "</plact> -->；" +
    "正文不得提及、解释或复述该隐藏块。\n" +
    "当前节点：" + nodeId + "「" + nodeTitle + "」；相关演员（actor id）：" + actorList + "。\n" +
    "actions 每条字段：type（avoid_event=避开事件 / lodge_below=岭下借宿暂避）、actorId（必须写 actor id，不要写角色名）、" +
    "eventId（当前/原著事件 id）、requires.factId（行动者已知事实 id，如 k-yiling-tiger）、requires.minConfidence（0-1 可信阈值）、timeOk（当夜是否有空）。\n" +
    "系统会用规则引擎校验行动：证据不足/低可信、没时间或忙碌、能力资源不足、行动者已死或不是事件角色都会被拒绝，事件不会因此失效。";
}
function _plotActDefaultRules(){
  return [
    { id: "rt_act_avoid_require", kind: "action", priority: 90, when: { type: "avoid_event" },
      require: { factId: "__required_evidence__", minConfidence: 0.6, timeOk: true, ability: 1, resource: 1 } },
    { id: "rt_act_avoid_effect", kind: "action", priority: 60, when: { type: "avoid_event" },
      effect: { eventStatus: "invalidated", plan: ["避开风险事件", "按规则改道"], reason: "规则行动校验通过：避开原著事件" } },
    { id: "rt_act_lodge_require", kind: "action", priority: 90, when: { type: "lodge_below" },
      require: { factId: "__required_evidence__", minConfidence: 0.6, timeOk: true, ability: 1, resource: 1 } },
    { id: "rt_act_lodge_effect", kind: "action", priority: 60, when: { type: "lodge_below" },
      effect: { eventStatus: "invalidated", plan: ["岭下借宿", "暂避风险"], reason: "规则行动校验通过：岭下借宿暂避" } }
  ];
}
function _plotActRules(opts){
  var rules = _plotActDefaultRules();
  if(opts && Array.isArray(opts.rules)) rules = rules.concat(opts.rules);
  return rules;
}
/* ================= 原著线 P1-k/P1-l：自然剧情行动兜底提取（纯函数） =================
 * 判定不可用/失败，或轻判定只给 learn/空 actions 时保守兜底：当前节点存在 +
 * actor 有相关风险/地点知识且 confidence 达阈 + 回复出现明确落地/决定表达，
 * 或已入住/留宿的完成态（场景已到借宿地/人物已完成应下借宿、拨火、端粥等；
 * 排除质疑/疑问/否定/未决/假设）。
 * 返回 {type:"avoid_event",actorId,eventId,factId} 或 null；落地仍由 propose/apply 校验。 */
var PLOT_COMMIT_RE = /(住下|暂住|借宿|过夜|留宿|歇下|歇息|入院|进院|进[^，。！？\s]{0,8}(?:家|门|院)|不进岭|不上岭|不夜过|不再夜过|避开|绕开|绕路|绕道|改道|另寻安顿|另寻去处|另找地方|另觅住处|转向别处|明日再上|明早再上|明天再上|改日再上|后日再上|暂避|安顿|不走了|不往前走了|住一晚|在此住|在[^，。！？\s]{0,8}歇|(?:明日|明早|明天|改日|后日)(?:天亮)?(?:自己)?(?:再|才)?上岭)/;
/* P1-l：结果已发生的完成态（场景已落到借宿地/人物已完成入住动作），
 * 不要求角色嘴上再说“借宿/住下”。仍须结合相关 hazard 知识并过 propose/apply。 */
var PLOT_DONE_RE = /(?:王婆(?:家)?(?:屋中|屋里|院中)|进(?:了|入)?王婆(?:家|屋|院)|柴门外入内|入内|灶前|老母替他应下借宿|替他应下借宿|应下借宿|应下住下|应下这(?:一)?宿|应下住一晚|已在屋中坐下|屋中坐下|端[^，。！？!?；;\n\r]{0,8}(?:粥|汤|碗)|拨(?:着)?[^，。！？!?；;\n\r]{0,4}(?:灶火|火)|放下板斧|解下板斧|宿钱已付|住下了|已住下|已经住下|留宿了|住了一晚|歇这(?:一)?宿|住这(?:一)?宿|歇了一晚|往坡下走|往坡下|坡下[^，。！？!?；;\n\r]{0,6}(?:住|歇)|门槛前[^。！？!?；;\n\r]{0,48}(?:进|入院))/;
var PLOT_NEG_RE = /(?:(?:不|没|未|别|勿|莫|没有|不会|不能|不可|不要|不必|无需|无须|不打算|不准备|不愿|不想|没打算|没准备|并未|并未曾|未曾|还没|尚未)(?:会|去|再|在此|在这里|在岭下|进院|入院|来|能|要|打算|准备|愿|想)?[\u4e00-\u9fa5]{0,4}(?:住下|住|借宿|过夜|留宿|歇下|歇息|入院|进院|避开|绕开|绕路|绕道|改道|暂避|安顿|往坡下|坡下|这(?:一)?宿|宿))|(?:不住|不借|不过夜|不留宿|不歇|未住|没住|不宿|不投宿|连夜赶路|连夜上路|连夜赶|没进屋|未进屋|没有进屋|(?:不|别|勿|莫|不要|不想|不会|不去|不能)(?:要|想|会|去|再|能)?进(?!岭)[^，。！？!?；;\n\r]{0,8}(?:王婆|家|门|院|屋)|(?:没|未|没有|不曾|未曾|尚未)(?:有)?进[^，。！？!?；;\n\r]{0,8}(?:王婆|家|门|院|屋)|(?:没|未|没有|不曾|未曾|尚未)(?:有)?入内|(?:宿钱|房钱|住宿钱)(?:未|没|尚未)付|(?:没|未|没有|不曾|未曾|尚未)(?:有)?(?:放下|解下)(?:板斧|斧)|(?:不|没|未|别|不要|不想)(?:要|想|去|再)?(?:端[^，。！？!?；;\n\r]{0,6}(?:粥|汤|碗)|拨[^，。！？!?；;\n\r]{0,4}火)|门槛前[^。！？!?；;\n\r]{0,48}(?:不|没|未|别|勿|莫|不要|不想|不会|不能|不曾|未曾|尚未)(?:有|要|想|会|去|再|能)?进)/;
var PLOT_UNCERTAIN_RE = /(如果|要是|假如|假设|倘若|若是|或许|也许|可能|大概|说不定|考虑|犹豫|斟酌|再看看|看情况|待定|不一定|是否|能不能|可不可以|要不要|该不该|怎么|哪里|何处|为何|为什么|怎的|莫不是|难道|天亮再定|再作定|先看[，,、\s]*后住|先探[，,、\s]*后住|先看再住)/;
function _plotTextHasCommitment(replyText){
  var raw = String(replyText == null ? "" : replyText);
  raw = raw.replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]*>/g, " ");
  if(!raw.trim()) return false;
  var re = /[^。！？!?；;\n\r]+[。！？!?；;\n\r]*/g;
  var m;
  while((m = re.exec(raw))){
    var clause = String(m[0] || "").trim();
    if(!clause) continue;
    if(/[?？]/.test(clause)) continue;
    if(/(吗|呢|么)\s*[。！!]*$/.test(clause)) continue;
    if(PLOT_UNCERTAIN_RE.test(clause)) continue;
    if(PLOT_NEG_RE.test(clause)) continue;
    if(!PLOT_COMMIT_RE.test(clause) && !PLOT_DONE_RE.test(clause)) continue;
    return true;
  }
  return false;
}
function _plotFactConfidence(f){
  var c = (f && typeof f.confidence === "number" && isFinite(f.confidence)) ? f.confidence : 0.8;
  return Math.max(0, Math.min(1, c));
}
function _plotFactIsHazard(f){
  if(!f) return false;
  var wt = _wtApi();
  if(wt && typeof wt.factHasRiskTag === "function" && wt.factHasRiskTag(f)) return true;
  var tags = Array.isArray(f.tags) ? f.tags : [];
  for(var i = 0; i < tags.length; i++){
    var tg = String(tags[i] == null ? "" : tags[i]).toLowerCase().trim();
    if(tg === "hazard" || tg === "danger" || tg === "risk" || tg.indexOf("place:") === 0) return true;
  }
  return /(虎|危险|险|劫|匪|灾|害|埋伏|杀)/.test(String(f.text || ""));
}
function _plotFactMatchesFallback(f, ev, nodeId){
  if(!f || !ev) return false;
  var wt = _wtApi();
  if(wt && typeof wt.factMatchesEvent === "function"){
    try{
      /* 不带 currentNodeId 调一次：确保「相关」而非任意当前节点风险都触发兜底。 */
      if(wt.factMatchesEvent(f, ev, {})) return true;
    }catch(e){}
  }
  var evText = String((ev.title || "") + " " + (ev.intent || "") + " " + (ev.id || "") + " " + (ev.locationId || ""));
  var txt = String(f.text || "");
  var tags = Array.isArray(f.tags) ? f.tags : [];
  for(var i = 0; i < tags.length; i++){
    var tg = String(tags[i] == null ? "" : tags[i]).toLowerCase().trim();
    if(!tg) continue;
    if(tg === String(ev.id || "").toLowerCase() || tg === ("event:" + String(ev.id || "").toLowerCase())) return true;
    var pm = tg.match(/^place[:\-_](.+)$/);
    if(pm && pm[1] && evText.toLowerCase().indexOf(pm[1]) >= 0) return true;
  }
  var kws = [];
  try{
    if(wt && typeof wt.factKeywords === "function") kws = wt.factKeywords(f) || [];
  }catch(e){ kws = []; }
  for(var k = 0; k < kws.length; k++){
    if(kws[k] && evText.indexOf(kws[k]) >= 0) return true;
  }
  /* 中文单字回退（如「岭上有虎」与「沂岭」共享「岭」），只用于确有风险词的知识。 */
  if(_plotFactIsHazard(f)){
    var chars = txt.match(/[\u4e00-\u9fa5]/g) || [];
    for(var ci = 0; ci < chars.length && ci < 40; ci++){
      if(evText.indexOf(chars[ci]) >= 0) return true;
    }
  }
  return false;
}
function inferPlotActionFromText(replyText, node, world, opts){
  try{
    var o = (opts && typeof opts === "object") ? opts : {};
    var nodeId = plKnowSafeId(node && (node.id || node.refId));
    if(!nodeId) return null;
    var wt = _wtApi();
    var st = null;
    try{ st = (wt && typeof wt.normalizeState === "function") ? wt.normalizeState(world) : world; }catch(e){ st = world; }
    if(!st || typeof st !== "object" || !st.actors || !st.events) return null;
    var ev = st.events[nodeId] || null;
    if(!ev){
      var alt = /^event[-_]/i.test(nodeId) ? nodeId.replace(/^event[-_]/i, "") : ("event-" + nodeId);
      ev = st.events[alt] || null;
      if(ev) nodeId = ev.id;
    }
    if(!ev) return null;
    if(!_plotTextHasCommitment(replyText)) return null;
    var minConf = _plotActNum(o.minConfidence, 0, 1);
    if(minConf === undefined) minConf = 0.6;
    var actorIds = [], seenA = Object.create(null);
    function addA(id){
      id = plKnowSafeId(id);
      if(!id || seenA[id]) return;
      seenA[id] = 1;
      actorIds.push(id);
    }
    if(o.actorId) addA(o.actorId);
    if(Array.isArray(ev.actorIds)) ev.actorIds.forEach(addA);
    if(Array.isArray(node && node.actorIds)) node.actorIds.forEach(addA);
    if(Array.isArray(node && node.actors)){
      node.actors.forEach(function(a){ addA(a && typeof a === "object" ? (a.id || a.refId) : a); });
    }
    for(var ai = 0; ai < actorIds.length && ai < 30; ai++){
      var actor = st.actors[actorIds[ai]];
      if(!actor || actor.alive === false) continue;
      var kmap = (actor.knowledge && typeof actor.knowledge === "object") ? actor.knowledge
        : ((actor.beliefs && typeof actor.beliefs === "object") ? actor.beliefs : {});
      var fids = Object.keys(kmap).sort();
      for(var fi = 0; fi < fids.length && fi < 100; fi++){
        var f = kmap[fids[fi]];
        if(!f || typeof f !== "object") continue;
        if(!_plotFactIsHazard(f)) continue;
        if(_plotFactConfidence(f) < minConf) continue;
        if(!_plotFactMatchesFallback(f, ev, nodeId)) continue;
        return { type: "avoid_event", actorId: actor.id || actorIds[ai],
          eventId: ev.id || nodeId, factId: plKnowSafeId(f.id || fids[fi]) };
      }
    }
    return null;
  }catch(e){ return null; }
}
/* 运行时事件/actor id 兼容别名（如 event-e707 ↔ e707）。 */
function _plotActResolveAction(act, wtState){
  if(!act || typeof act !== "object") return act;
  var out = {}; Object.keys(act).forEach(function(k){ out[k] = act[k]; });
  var actors = (wtState && wtState.actors) || {};
  var events = (wtState && wtState.events) || {};
  var aid = out.actorId || "";
  if(aid && !actors[aid]){
    if(/^actor[-_]/i.test(aid) && actors[aid.replace(/^actor[-_]/i, "")]) out.actorId = aid.replace(/^actor[-_]/i, "");
    else if(actors["actor-" + aid]) out.actorId = "actor-" + aid;
  }
  var eid = out.eventId || "";
  if(eid && !events[eid]){
    if(/^event[-_]/i.test(eid) && events[eid.replace(/^event[-_]/i, "")]) out.eventId = eid.replace(/^event[-_]/i, "");
    else if(events["event-" + eid]) out.eventId = "event-" + eid;
  }
  if(out.requires && typeof out.requires === "object"){
    var r2 = {}; Object.keys(out.requires).forEach(function(k){ r2[k] = out.requires[k]; });
    out.requires = r2;
  }
  return out;
}
/* 把 plotrun.worldTick 适配成 RP_WORLDRULES world（最小字段）：actor 存活/事件角色、
 * 信念 confidence、时间可用（timeOk/busy/busyUntilDay）、能力资源（缺失给安全默认）。 */
function _plotActWtToRulesWorld(wtState, act, opts){
  var wt = _wtApi();
  var w = wt ? wt.ensureWorld(wtState) : (wtState || {});
  var o = (opts && typeof opts === "object") ? opts : {};
  var day = (w.clock && typeof w.clock.day === "number") ? w.clock.day : 0;
  var actors = {}, events = {};
  var overrides = (o.actorAttrs && typeof o.actorAttrs === "object") ? o.actorAttrs : null;
  var targetLoc = (act && (act.locationId || (act.requires && act.requires.locationId))) || "";
  var locations = (o.locations && typeof o.locations === "object") ? o.locations : {};
  if(targetLoc && !o.locations && !locations[targetLoc]){
    locations[targetLoc] = { id: targetLoc, name: targetLoc, travelDays: {} };
  }
  Object.keys(w.actors || {}).forEach(function(id){
    var a = w.actors[id] || {};
    var attrs = {};
    var srcAttrs = (a.attrs && typeof a.attrs === "object" && !Array.isArray(a.attrs)) ? a.attrs : {};
    Object.keys(srcAttrs).forEach(function(k){ attrs[k] = srcAttrs[k]; });
    ["ability", "resource", "busy", "busyUntilDay", "timeOk", "trust", "relay"].forEach(function(k){
      if(attrs[k] === undefined && a[k] !== undefined) attrs[k] = a[k];
    });
    if(overrides && overrides[id] && typeof overrides[id] === "object"){
      Object.keys(overrides[id]).forEach(function(k){ attrs[k] = overrides[id][k]; });
    }
    if(attrs.ability === undefined) attrs.ability = 1;
    if(attrs.resource === undefined) attrs.resource = 1;
    if(attrs.busy === undefined) attrs.busy = false;
    if(attrs.timeOk === undefined) attrs.timeOk = true;
    var beliefs = {};
    var kmap = a.knowledge || {};
    Object.keys(kmap).forEach(function(fid){
      var f = kmap[fid]; if(!f) return;
      var conf = (typeof f.confidence === "number" && isFinite(f.confidence)) ? f.confidence : 0.8;
      beliefs[fid] = {
        id: fid, text: f.text || fid, confidence: Math.max(0, Math.min(1, conf)),
        source: f.source || "", learnedDay: (typeof f.day === "number" ? f.day : day)
      };
    });
    var loc = a.locationId || "";
    if(targetLoc && !o.locations && !loc && locations[targetLoc]) loc = targetLoc;
    actors[id] = {
      id: id, name: a.name || id, alive: a.alive !== false,
      factionId: a.factionId || "", locationId: loc,
      attrs: attrs, beliefs: beliefs,
      goals: Array.isArray(a.goals) ? a.goals : [],
      plan: Array.isArray(a.plan) ? a.plan : []
    };
  });
  Object.keys(w.events || {}).forEach(function(eid){
    var e = w.events[eid] || {};
    events[eid] = {
      id: eid, title: e.title || eid, status: e.status || "canon",
      dependsOn: Array.isArray(e.dependsOn) ? e.dependsOn : [],
      actorIds: Array.isArray(e.actorIds) ? e.actorIds : [],
      stageId: e.stageId || "", locationId: e.locationId || ""
    };
  });
  return {
    v: 1, day: day, locations: locations,
    factions: (o.factions && typeof o.factions === "object") ? o.factions : {},
    actors: actors, events: events,
    relations: { allied: [], enemy: [], informed: [] }, log: []
  };
}
function _plotActViolations(prop){
  var vs = (prop && Array.isArray(prop.violations)) ? prop.violations.slice(0, 40) : [];
  if(!vs.length) vs = [{ code: "rejected", message: "行动未通过规则校验" }];
  return vs;
}
/* P1-o：统一拒绝原因码（旧规则码保留别名，避免破坏既有调用方/测试匹配）。 */
var PLOT_ACT_REASON_ALIAS = {
  actor_not_in_event: "not_event_actor",
  actor_busy: "no_time",
  time_not_ok: "no_time",
  ability_insufficient: "insufficient_ability",
  resource_insufficient: "insufficient_resource"
};
function _plotActCanonViolations(vs){
  var src = Array.isArray(vs) ? vs : [];
  var out = [];
  for(var i = 0; i < src.length && out.length < 40; i++){
    var v = src[i];
    if(!v || typeof v !== "object") continue;
    var oldCode = plKnowCleanText(v.code || "rejected", 60) || "rejected";
    var code = PLOT_ACT_REASON_ALIAS[oldCode] || oldCode;
    var msg = plKnowCleanText(v.message || code, 160) || code;
    if(msg.indexOf(code) < 0) msg += "（" + code + "）";
    out.push({ code: code, message: msg, legacyCode: oldCode !== code ? oldCode : undefined });
    /* 兼容旧匹配：忙碌仍保留 actor_busy 别名码，其余新码已含 ability/resource/time。 */
    if(oldCode === "actor_busy" && out.length < 40){
      out.push({ code: "actor_busy", message: "行动者当前忙碌/没有时间" });
    }
  }
  if(!out.length) out.push({ code: "rejected", message: "行动未通过规则校验（rejected）" });
  return out;
}
function _plotActMessages(violations){
  var out = [];
  for(var i = 0; i < violations.length && i < 40; i++){
    var v = violations[i] || {};
    out.push(String(v.message || v.code || "拒绝"));
  }
  return out;
}
function _plotActReasonCode(violations, fallback){
  if(Array.isArray(violations) && violations.length && violations[0] && violations[0].code)
    return String(violations[0].code);
  return fallback || "";
}
function _plotActFactIdOf(action){
  var a = action || {};
  var req = (a.requires && typeof a.requires === "object") ? a.requires : {};
  var fid = req.factId || a.factId;
  if(!fid && a.evidence && typeof a.evidence === "object") fid = a.evidence.factId || a.evidence.id;
  return plKnowSafeId(fid || "");
}
function _plotActKey(action){
  if(action && action.id) return String(action.id);
  var a = action || {};
  return "auto:" + [a.type, a.actorId, a.eventId || "", _plotActFactIdOf(a)].join("|");
}
/* 校验候选行动：不改状态、不写盘。 */
function proposePlotAction(travRef, action, opts){
  var o = (opts && typeof opts === "object") ? opts : {};
  var out = { ok: false, accepted: false, applied: false, violations: [], messages: [],
    ruleConflicts: [], action: null, world: null, error: "", reasonCode: "" };
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId){
      out.error = "not_plotline";
      out.violations = [{ code: "not_plotline", message: "非原著线会话" }];
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var wr = _wrApi(), wt = _wtApi();
    if(!wr || !wt || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function"){
      out.error = "unavailable";
      out.violations = [{ code: "unavailable", message: "规则引擎或剧情进度模块未就绪" }];
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st){
      out.error = "no_state";
      out.violations = [{ code: "no_state", message: "剧情进度不存在" }];
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var wtState = (st.worldTick !== undefined && st.worldTick !== null)
      ? wt.ensureWorld(st.worldTick) : wt.ensureWorld(_worldTickSeedFor(st));
    var act = _plotActNormalize(action);
    if(!act){
      out.violations = _plotActCanonViolations([{ code: "invalid_action", message: "行动格式无效或类型不受支持（仅 avoid_event/lodge_below）" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      out.world = wtState;
      return out;
    }
    act = _plotActResolveAction(act, wtState);
    out.action = act;
    out.world = wtState;
    if(_worldModeOfTrav(trav, st) === "canon"){
      out.violations = _plotActCanonViolations([{ code: "canon_forbidden", message: "当前为原著档：关键事件受保护；请先显式切换到改命档" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var rules = _plotActRules(o);
    var rw = _plotActWtToRulesWorld(wtState, act, o);
    var prop = wr.proposeAction(rw, act, rules);
    out.ruleConflicts = (prop && prop.ruleConflicts) || [];
    if(!prop || !prop.ok){
      out.ok = false; out.accepted = false;
      out.violations = _plotActCanonViolations(_plotActViolations(prop));
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    out.ok = true;
    out.accepted = true;
    out.violations = [];
    out.messages = [];
    out.reasonCode = "accepted";
    out.requires = prop.requires || null;
    out.actorId = prop.actorId || act.actorId;
    out.type = prop.type || act.type;
    out.action = prop.action || act;
    return out;
  }catch(e){
    out.ok = false; out.accepted = false; out.error = String(e && e.message || e);
    out.violations = [{ code: "error", message: out.error }];
    out.messages = _plotActMessages(out.violations);
    out.reasonCode = "error";
    return out;
  }
}
/* 把规则引擎 apply 结果写回世界推进状态（保留运行时事件标题/意图/日志与额外字段）。 */
function _plotActWriteBack(wtState, wrWorld, wrRes, act, opts){
  var wt = _wtApi();
  var base = wt ? wt.normalizeState(wtState) : wtState;
  var out = null;
  try{ out = JSON.parse(JSON.stringify(base)); }catch(e){ out = base; }
  if(!out || typeof out !== "object") out = base;
  if(!out.events) out.events = {};
  if(!out.actors) out.actors = {};
  var changeByEvent = {};
  var changedAttrs = {}, changedLoc = {};
  (wrRes && Array.isArray(wrRes.changes) ? wrRes.changes : []).forEach(function(ch){
    if(!ch || typeof ch !== "object") return;
    if(ch.kind === "event_status" && ch.eventId) changeByEvent[ch.eventId] = ch;
    if(ch.kind === "actor_attr" && ch.actorId) changedAttrs[ch.actorId] = 1;
    if(ch.kind === "actor_location" && ch.actorId) changedLoc[ch.actorId] = 1;
  });
  var reasonTxt = "";
  try{ reasonTxt = (wrRes && wrRes.logEntry && wrRes.logEntry.reason) || ""; }catch(e){ reasonTxt = ""; }
  Object.keys(out.events).forEach(function(eid){
    var ev = out.events[eid], ne = wrWorld && wrWorld.events ? wrWorld.events[eid] : null;
    if(!ev || !ne) return;
    if(ne.status && ev.status !== ne.status){
      ev.status = ne.status;
      var ch = changeByEvent[eid] || null;
      var rr = "";
      if(ne.status === "invalidated"){
        rr = (ch && ch.depth > 0) ? "因前置事件失效而失效（限跳传播）"
          : (reasonTxt || "规则行动校验通过，事件失效");
      } else if(ne.status === "at_risk"){
        if(ch && ch.capped) rr = "传播达到限跳/失效上限，仅标为生变风险";
        else if(ch && ch.depth > 0) rr = "因前置事件失效而标为生变风险（限跳传播）";
        else rr = reasonTxt || "规则行动校验通过，事件生变风险";
      }
      try{ ev.reason = plKnowCleanText(rr || ev.reason || "", 160); }catch(e){ ev.reason = rr || ev.reason || ""; }
    }
  });
  Object.keys(out.actors).forEach(function(aid){
    var a = out.actors[aid], wa = wrWorld && wrWorld.actors ? wrWorld.actors[aid] : null;
    if(!a || !wa) return;
    if(Array.isArray(wa.plan)){
      var planObjs = [];
      for(var i = 0; i < wa.plan.length && i < 60; i++){
        var it = wa.plan[i];
        if(typeof it === "string"){ if(it) planObjs.push({ id: it, label: it, steps: [] }); }
        else if(it && typeof it === "object"){
          var lbl = plKnowCleanText(it.label || it.text || it.name || it.id || "", 120);
          if(lbl) planObjs.push({ id: plKnowSafeId(it.id) || loneId(lbl), label: lbl, steps: Array.isArray(it.steps) ? it.steps.slice(0, 60) : [] });
        }
      }
      if(JSON.stringify(planObjs) !== JSON.stringify(a.plan || [])){
        a.plan = planObjs;
        a.planId = (planObjs[0] && (planObjs[0].id || planObjs[0].label)) || "";
      }
    }
    if(changedLoc[aid] && wa.locationId) a.locationId = wa.locationId;
    if(changedAttrs[aid] && wa.attrs && typeof wa.attrs === "object") a.attrs = wa.attrs;
  });
  if(out.appliedActionIds && !Array.isArray(out.appliedActionIds)) out.appliedActionIds = [];
  return wt ? wt.normalizeState(out) : out;
}
function loneId(s){
  try{ return String(s == null ? "" : s).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").replace(/\s+/g, "").trim().slice(0, 120); }
  catch(e){ return ""; }
}
/* 限跳/限条更新分支：只写 direct brokenAnchor + 限跳 invalidatedEventIds；
 * 绝不调用 recordBranchBreak / propagateInvalidation 全图传播。 */
function _plotActBranchBounded(trav, st, wrWorld, wrRes, act, opts){
  var out = { branch: st.branch || null, changed: false, anchorsAdded: 0, invalidatedAdded: 0, active: false };
  try{
    var o = opts || {};
    var maxInvalidated = _plotActNum(o.maxInvalidated, 0, 500);
    if(maxInvalidated === undefined) maxInvalidated = 8;
    var changes = (wrRes && Array.isArray(wrRes.changes)) ? wrRes.changes : [];
    var roots = [], invIds = [], seenInv = Object.create(null), seenRoot = Object.create(null);
    for(var i = 0; i < changes.length; i++){
      var ch = changes[i];
      if(!ch || ch.kind !== "event_status" || ch.to !== "invalidated") continue;
      var eid = plKnowSafeId(ch.eventId);
      if(!eid) continue;
      if(ch.depth === 0 && !seenRoot[eid]){ seenRoot[eid] = 1; roots.push(eid); }
      if(!seenInv[eid] && invIds.length < maxInvalidated){ seenInv[eid] = 1; invIds.push(eid); }
    }
    if(!roots.length && act && act.eventId && wrWorld && wrWorld.events && wrWorld.events[act.eventId]
       && wrWorld.events[act.eventId].status === "invalidated" && !seenRoot[act.eventId]){
      roots.push(act.eventId);
      if(!seenInv[act.eventId] && invIds.length < maxInvalidated) invIds.push(act.eventId);
    }
    if(!roots.length && !invIds.length) return out;
    var b0 = null;
    try{ b0 = st.branch ? JSON.parse(JSON.stringify(st.branch)) : null; }catch(e){ b0 = null; }
    if(!b0 || typeof b0 !== "object") b0 = { active: false, mode: "rewrite", brokenAnchors: [], invalidatedEventIds: [], replacements: [], divergedAt: null };
    if(!Array.isArray(b0.brokenAnchors)) b0.brokenAnchors = [];
    if(!Array.isArray(b0.invalidatedEventIds)) b0.invalidatedEventIds = [];
    if(!Array.isArray(b0.replacements)) b0.replacements = [];
    var hadAnchor = Object.create(null);
    for(var ai = 0; ai < b0.brokenAnchors.length; ai++){
      var an = b0.brokenAnchors[ai];
      if(an && an.kind === "event_prevented" && an.refId) hadAnchor[an.refId] = 1;
    }
    var atTs = "";
    try{ atTs = new Date().toISOString(); }catch(e){ atTs = ""; }
    for(var r = 0; r < roots.length && r < 8; r++){
      var rid = roots[r];
      if(hadAnchor[rid]) continue;
      var ev = (wrWorld && wrWorld.events) ? wrWorld.events[rid] : null;
      var title = _wtEventTitle(ev, rid);
      var lbl = plKnowCleanText((title && title !== rid ? title + "被阻止" : "关键事件被阻止"), 80);
      var anchor = {
        kind: "event_prevented", refId: rid, label: lbl,
        nodeId: st.currentNodeId ? String(st.currentNodeId) : "",
        eventIds: [rid], at: atTs
      };
      b0.brokenAnchors.push(anchor);
      hadAnchor[rid] = 1;
      out.anchorsAdded++;
    }
    var hadInv = Object.create(null);
    for(var ii = 0; ii < b0.invalidatedEventIds.length; ii++){
      var xid = plKnowSafeId(b0.invalidatedEventIds[ii]);
      if(xid) hadInv[xid] = 1;
    }
    var added = 0;
    for(var v = 0; v < invIds.length && added < maxInvalidated; v++){
      var vid = invIds[v];
      if(!vid || hadInv[vid]) continue;
      b0.invalidatedEventIds.push(vid);
      hadInv[vid] = 1;
      added++;
      out.invalidatedAdded++;
    }
    if(b0.invalidatedEventIds.length > maxInvalidated){
      b0.invalidatedEventIds = b0.invalidatedEventIds.slice(0, maxInvalidated);
    }
    b0.active = true;
    b0.state = "branch";
    if(!b0.mode || b0.mode === "canon") b0.mode = "rewrite";
    if(!b0.divergedAt) b0.divergedAt = atTs;
    out.branch = b0;
    out.changed = !!(out.anchorsAdded || out.invalidatedAdded);
    out.active = b0.active === true || b0.state === "branch";
    return out;
  }catch(e){
    return out;
  }
}
/* 校验通过后才落地：目标事件及限跳下游 invalidated，分支限跳更新；幂等不改坏输入。 */
function applyPlotAction(travRef, action, opts){
  var o = (opts && typeof opts === "object") ? opts : {};
  var out = { ok: false, accepted: false, applied: false, duplicate: false,
    violations: [], messages: [], changes: [], eventChanges: [], ruleConflicts: [],
    action: null, world: null, state: null, branch: null, branchBecameActive: false,
    logEntry: null, maxDepth: 2, maxInvalidated: 8, error: "", reasonCode: "" };
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId){
      out.error = "not_plotline";
      out.violations = [{ code: "not_plotline", message: "非原著线会话" }];
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var wr = _wrApi(), wt = _wtApi();
    if(!wr || !wt || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function"){
      out.error = "unavailable";
      out.violations = [{ code: "unavailable", message: "规则引擎或剧情进度模块未就绪" }];
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st){
      out.error = "no_state";
      out.violations = [{ code: "no_state", message: "剧情进度不存在" }];
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var wtState = (st.worldTick !== undefined && st.worldTick !== null)
      ? wt.ensureWorld(st.worldTick) : wt.ensureWorld(_worldTickSeedFor(st));
    var act = _plotActNormalize(action);
    if(!act){
      out.violations = _plotActCanonViolations([{ code: "invalid_action", message: "行动格式无效或类型不受支持（仅 avoid_event/lodge_below）" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      out.world = wtState; out.state = st; out.branch = st.branch || null;
      return out;
    }
    act = _plotActResolveAction(act, wtState);
    out.action = act;
    out.world = wtState;
    out.state = st;
    out.branch = st.branch || null;
    if(_worldModeOfTrav(trav, st) === "canon"){
      out.violations = _plotActCanonViolations([{ code: "canon_forbidden", message: "当前为原著档：关键事件受保护；请先显式切换到改命档" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var md = _plotActNum(o.maxDepth, 0, 20);
    if(md === undefined) md = 2;
    var mi = _plotActNum(o.maxInvalidated, 0, 500);
    if(mi === undefined) mi = 8;
    out.maxDepth = Math.floor(md);
    out.maxInvalidated = Math.floor(mi);
    var key = _plotActKey(act);
    var appliedIds = Array.isArray(wtState.appliedActionIds) ? wtState.appliedActionIds : [];
    if(appliedIds.indexOf(key) >= 0){
      var stored = null;
      try{
        var alog = Array.isArray(wtState.actionLog) ? wtState.actionLog : [];
        for(var li = alog.length - 1; li >= 0; li--){
          if(alog[li] && alog[li].actionId === key){ stored = alog[li]; break; }
        }
      }catch(e){ stored = null; }
      out.ok = true; out.accepted = true; out.applied = false; out.duplicate = true;
      out.logEntry = stored; out.world = wtState; out.state = st; out.branch = st.branch || null;
      out.reasonCode = "duplicate";
      out.messages = ["重复候选：该行动已应用过，幂等跳过"];
      return out;
    }
    var rules = _plotActRules(o);
    var rw = _plotActWtToRulesWorld(wtState, act, o);
    var res = wr.applyAction(rw, act, rules, {
      maxDepth: out.maxDepth, maxInvalidated: out.maxInvalidated
    });
    out.ruleConflicts = (res && res.ruleConflicts) || [];
    if(!res || !res.ok || !res.accepted){
      out.ok = false; out.accepted = false; out.applied = false;
      out.violations = _plotActCanonViolations(_plotActViolations(res));
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    if(res.duplicate){
      out.ok = true; out.accepted = true; out.applied = false; out.duplicate = true;
      out.logEntry = res.logEntry || null;
      out.reasonCode = "duplicate";
      out.messages = ["重复候选：该行动已应用过，幂等跳过"];
      return out;
    }
    var newWt = _plotActWriteBack(wtState, res.world, res, act, o);
    try{
      var ids = Array.isArray(newWt.appliedActionIds) ? newWt.appliedActionIds.slice() : [];
      if(ids.indexOf(key) < 0) ids.push(key);
      if(ids.length > 200) ids = ids.slice(ids.length - 200);
      newWt.appliedActionIds = ids;
      var logs = Array.isArray(newWt.actionLog) ? newWt.actionLog.slice() : [];
      var entryClone = null;
      try{ entryClone = res.logEntry ? JSON.parse(JSON.stringify(res.logEntry)) : null; }catch(e){ entryClone = res.logEntry || null; }
      if(entryClone){
        var srcName = plKnowCleanText(o.source || "auto", 20) || "auto";
        if(["model", "judge", "fallback", "manual"].indexOf(srcName) < 0) srcName = "auto";
        entryClone.source = srcName;
        entryClone.reason = plKnowCleanText(entryClone.reason || "", 160);
        logs.push(entryClone);
      }
      if(logs.length > 200) logs = logs.slice(logs.length - 200);
      newWt.actionLog = logs;
    }catch(e){}
    var wasActive = !!(st.branch && (st.branch.active === true || st.branch.state === "branch"
      || (Array.isArray(st.branch.brokenAnchors) && st.branch.brokenAnchors.length)));
    var payload = [];
    var seenRoot = Object.create(null);
    var wrChanges = (res && Array.isArray(res.changes)) ? res.changes : [];
    for(var ci = 0; ci < wrChanges.length && payload.length < 8; ci++){
      var ch = wrChanges[ci];
      if(!ch || ch.kind !== "event_status" || ch.to !== "invalidated" || ch.depth !== 0) continue;
      var rid = plKnowSafeId(ch.eventId);
      if(!rid || seenRoot[rid]) continue;
      seenRoot[rid] = 1;
      var rev = (res.world && res.world.events) ? res.world.events[rid] : null;
      var rtitle = _wtEventTitle(rev, rid);
      payload.push({
        kind: "event_prevented", refId: rid,
        label: plKnowCleanText(rtitle && rtitle !== rid ? rtitle + "被阻止" : "关键事件被阻止", 80),
        nodeId: st.currentNodeId ? String(st.currentNodeId) : "",
        eventIds: [rid]
      });
    }
    if(!payload.length && act && act.eventId && res.world && res.world.events &&
       res.world.events[act.eventId] && !seenRoot[act.eventId]){
      var rid2 = plKnowSafeId(act.eventId);
      if(rid2){
        var rev2 = res.world.events[rid2];
        var rtitle2 = _wtEventTitle(rev2, rid2);
        payload.push({
          kind: "event_prevented", refId: rid2,
          label: plKnowCleanText(rtitle2 && rtitle2 !== rid2 ? rtitle2 + "被阻止" : "关键事件被阻止", 80),
          nodeId: st.currentNodeId ? String(st.currentNodeId) : "",
          eventIds: [rid2]
        });
      }
    }
    st.worldTick = newWt;
    try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
    if(payload.length){
      /* P1-q：行动路径显式走 bounded recordBranchBreak（默认 maxDepth=2 / maxInvalidated=8），
       * 不再触发旧全图传播；重复行动已在上面幂等跳过。 */
      recordBranchBreak(trav, payload, {
        bounded: true, maxDepth: out.maxDepth, maxInvalidated: out.maxInvalidated
      });
      try{
        var finalSt = (typeof RP_PLOTRUN.load === "function") ? RP_PLOTRUN.load(trav.plotrunId) : null;
        if(finalSt) st = finalSt;
      }catch(e){}
    }
    var nowActive = !!(st.branch && (st.branch.active === true || st.branch.state === "branch"
      || (Array.isArray(st.branch.brokenAnchors) && st.branch.brokenAnchors.length)));
    out.ok = true; out.accepted = true; out.applied = true; out.duplicate = false;
    out.reasonCode = "applied";
    out.messages = ["规则校验通过，行动已应用"];
    out.appliedCount = 1;
    out.world = st.worldTick || newWt;
    out.state = st;
    out.branch = st.branch || null;
    out.branchBecameActive = !wasActive && nowActive;
    out.changes = Array.isArray(res.changes) ? res.changes : [];
    out.eventChanges = Array.isArray(res.eventChanges) ? res.eventChanges : [];
    out.logEntry = res.logEntry || null;
    out.action = res.action || act;
    return out;
  }catch(e){
    out.ok = false; out.accepted = false; out.applied = false;
    out.error = String(e && e.message || e);
    out.violations = [{ code: "error", message: out.error }];
    out.messages = _plotActMessages(out.violations);
    out.reasonCode = "error";
    return out;
  }
}
/* P1-o：统一候选行动处理入口。模型 plact / judge actions / 文本兜底 / 手动 UI
 * 四条路径都走这里：normalize → 幂等去重 → proposePlotAction 校验 → 通过才
 * applyPlotAction（限跳失效/分支同步/保存）→ 统一候选日志；返回同一结构。 */
function applyPlotActionCandidate(travRef, candidate, meta, opts){
  var o = (opts && typeof opts === "object") ? opts : {};
  var mo = (meta && typeof meta === "object") ? meta : (typeof meta === "string" ? { source: meta } : {});
  var source = plKnowCleanText(mo.source || o.source || "auto", 20) || "auto";
  if(["model", "judge", "fallback", "manual"].indexOf(source) < 0) source = "auto";
  var out = { ok: false, accepted: false, applied: false, duplicate: false,
    violations: [], messages: [], reasonCode: "", action: null,
    state: null, branch: null, world: null, branchBecameActive: false,
    logEntry: null, changes: [], eventChanges: [], ruleConflicts: [],
    stage: "", source: source, error: "" };
  function attachLatest(st2, world2){
    try{
      if(st2){
        out.state = st2;
        out.branch = st2.branch || out.branch || null;
        if(st2.worldTick) out.world = st2.worldTick;
      }
      if(world2) out.world = world2;
    }catch(e){}
  }
  function logResult(node, action, res){
    try{
      return _plotActionLogRecord(travRef, node, source, [{
        action: action || null,
        accepted: !!res.accepted,
        applied: !!res.applied,
        duplicate: !!res.duplicate,
        stage: res.stage || "apply",
        reasonCode: res.reasonCode || "",
        messages: res.messages || []
      }]);
    }catch(e){ return null; }
  }
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId){
      out.error = "not_plotline";
      out.violations = _plotActCanonViolations([{ code: "not_plotline", message: "非原著线会话" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var wr = _wrApi(), wt = _wtApi();
    if(!wr || !wt || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function"){
      out.error = "unavailable";
      out.violations = _plotActCanonViolations([{ code: "unavailable", message: "规则引擎或剧情进度模块未就绪" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st){
      out.error = "no_state";
      out.violations = _plotActCanonViolations([{ code: "no_state", message: "剧情进度不存在" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations);
      return out;
    }
    var wtState = (st.worldTick !== undefined && st.worldTick !== null)
      ? wt.ensureWorld(st.worldTick) : wt.ensureWorld(_worldTickSeedFor(st));
    attachLatest(st, wtState);
    var node = mo.node || null;
    if(!node){ try{ node = currentPlotNodeFor(st); }catch(e){ node = null; } }
    var norm = _plotActNormalize(candidate);
    if(!norm){
      out.stage = "normalize";
      out.violations = _plotActCanonViolations([{ code: "invalid_action", message: "行动格式无效或类型不受支持（仅 avoid_event/lodge_below）" }]);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations, "invalid_action");
      logResult(node, null, out);
      try{ attachLatest(RP_PLOTRUN.load(trav.plotrunId), null); }catch(e){}
      return out;
    }
    var act = _plotActResolveAction(norm, wtState);
    out.action = act;
    var key = _plotActKey(act);
    var appliedIds = Array.isArray(wtState.appliedActionIds) ? wtState.appliedActionIds : [];
    var dupEntry = null;
    var sig = [act.type, act.actorId, act.eventId || "", _plotActFactIdOf(act)].join("|");
    try{
      var alog = Array.isArray(wtState.actionLog) ? wtState.actionLog : [];
      for(var di = alog.length - 1; di >= 0; di--){
        var de = alog[di];
        if(!de || typeof de !== "object") continue;
        if(de.actionId === key){ dupEntry = de; break; }
        var dsig = [de.actionType || "", de.actorId || "", de.eventId || "", de.factId || ""].join("|");
        if(de.actionType && dsig === sig){ dupEntry = de; break; }
      }
    }catch(e){}
    if(appliedIds.indexOf(key) >= 0 || dupEntry){
      out.ok = true; out.accepted = true; out.applied = false; out.duplicate = true;
      out.stage = "apply"; out.reasonCode = "duplicate";
      out.messages = ["重复候选：该行动已应用过，幂等跳过"];
      if(dupEntry) out.logEntry = dupEntry;
      else if(appliedIds.indexOf(key) >= 0) out.logEntry = { actionId: key };
      attachLatest(st, wtState);
      return out;
    }
    var prop = proposePlotAction(trav, act, o);
    if(!prop || !prop.accepted){
      out.ok = false; out.accepted = false; out.applied = false; out.duplicate = false;
      out.stage = "propose";
      out.violations = _plotActViolations(prop);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations, "rejected");
      logResult(node, act, out);
      try{ attachLatest(RP_PLOTRUN.load(trav.plotrunId), null); }catch(e){}
      return out;
    }
    var appOpts = {};
    Object.keys(o).forEach(function(k){ appOpts[k] = o[k]; });
    appOpts.source = source;
    var app = applyPlotAction(trav, act, appOpts);
    if(app && app.ruleConflicts) out.ruleConflicts = app.ruleConflicts;
    if(!app || !app.accepted){
      out.ok = false; out.accepted = false; out.applied = false;
      out.duplicate = !!(app && app.duplicate);
      out.stage = "apply";
      out.violations = _plotActViolations(app);
      out.messages = _plotActMessages(out.violations);
      out.reasonCode = _plotActReasonCode(out.violations, "rejected");
      out.logEntry = (app && app.logEntry) || null;
      if(!out.duplicate){
        logResult(node, act, out);
        try{ attachLatest(RP_PLOTRUN.load(trav.plotrunId), null); }catch(e){}
      } else {
        out.ok = true; out.accepted = true;
        out.reasonCode = "duplicate";
        out.messages = ["重复候选：该行动已应用过，幂等跳过"];
        attachLatest((app && app.state) || st, (app && app.world) || wtState);
      }
      return out;
    }
    out.stage = "apply";
    if(app.duplicate){
      out.ok = true; out.accepted = true; out.applied = false; out.duplicate = true;
      out.reasonCode = "duplicate";
      out.messages = ["重复候选：该行动已应用过，幂等跳过"];
      out.logEntry = app.logEntry || null;
      attachLatest(app.state || st, app.world || wtState);
      return out;
    }
    out.ok = true; out.accepted = true; out.applied = true; out.duplicate = false;
    out.reasonCode = "applied";
    out.messages = ["规则校验通过，行动已应用"];
    out.changes = Array.isArray(app.changes) ? app.changes : [];
    out.eventChanges = Array.isArray(app.eventChanges) ? app.eventChanges : [];
    out.logEntry = app.logEntry || null;
    out.action = app.action || act;
    out.branchBecameActive = !!app.branchBecameActive;
    attachLatest(app.state || st, app.world || wtState);
    logResult(node, out.action, out);
    try{ attachLatest(RP_PLOTRUN.load(trav.plotrunId), null); }catch(e){}
    return out;
  }catch(e){
    out.ok = false; out.accepted = false; out.applied = false;
    out.error = String(e && e.message || e);
    out.violations = [{ code: "error", message: plKnowCleanText(out.error, 160) || "行动处理异常" }];
    out.messages = _plotActMessages(out.violations);
    out.reasonCode = "error";
    return out;
  }
}
/* 统一入口用：解析/剥离 plact，逐条走 applyPlotActionCandidate，坏项/拒绝不抛。 */
function applyPlotActReply(replyText, travRef, opts){
  var raw = (replyText == null) ? "" : String(replyText);
  var ex = extractPlotActBlock(raw);
  var out = { found: ex.found, text: ex.clean, actions: ex.actions, errors: ex.errors,
    proposed: 0, applied: 0, rejected: 0, duplicates: 0, results: [], violations: [], messages: [],
    world: null, state: null, branch: null, branchBecameActive: false, ok: true };
  try{
    if(!ex.actions.length) return out;
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return out;
    var node = null;
    try{
      if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.load === "function"){
        var st0 = RP_PLOTRUN.load(trav.plotrunId);
        if(st0) node = currentPlotNodeFor(st0);
      }
    }catch(e){ node = null; }
    for(var i = 0; i < ex.actions.length && i < 20; i++){
      var act = ex.actions[i];
      var res = applyPlotActionCandidate(trav, act, { source: "model", node: node }, opts);
      out.proposed++;
      if(!res || !res.accepted){
        out.rejected++;
        var vs = _plotActViolations(res);
        out.violations = out.violations.concat(vs);
        out.messages = out.messages.concat(_plotActMessages(vs));
        out.results.push(res);
        continue;
      }
      if(res.action) out.actions[i] = res.action;
      if(res.applied && !res.duplicate) out.applied++;
      if(res.duplicate) out.duplicates++;
      out.results.push(res);
      if(res.world) out.world = res.world;
      if(res.state) out.state = res.state;
      if(res.branch) out.branch = res.branch;
      if(res.branchBecameActive) out.branchBecameActive = true;
    }
    if(out.applied > 0){
      try{
        var trav2 = resolveTravRef(travRef);
        if(trav2 && trav2.mode === "plotline" && trav2.plotrunId && typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN){
          var st = RP_PLOTRUN.load(trav2.plotrunId);
          if(st){ out.state = st; out.branch = st.branch || out.branch; if(st.worldTick) out.world = st.worldTick; }
        }
      }catch(e){}
    }
    out.ok = out.rejected === 0;
    return out;
  }catch(e){
    out.ok = false;
    out.error = String(e && e.message || e);
    return out;
  }
}

/* 解析/剥离隐藏断点块：<!-- <plbranch>{...}</plbranch> --> 或裸 <plbranch>...</plbranch>
 * 无块时 text 原样返回（零变化）；坏 JSON/未知字段丢弃不抛。 */
function extractPlotBranchBlock(text){
  var src = (text == null) ? "" : String(text);
  var found = false, breaks = [], errors = [];
  var re = /<!--\s*<plbranch>([\s\S]*?)<\/plbranch>\s*-->|<plbranch>([\s\S]*?)<\/plbranch>/gi;
  var clean = src.replace(re, function(m, a, b){
    found = true;
    var body = (a != null ? a : (b != null ? b : ""));
    var obj = null;
    try{ obj = JSON.parse(body); }catch(e){ errors.push("bad json"); return ""; }
    var raw = null;
    if(Array.isArray(obj)) raw = obj;
    else if(obj && typeof obj === "object" && Array.isArray(obj.breaks)) raw = obj.breaks;
    else if(obj && typeof obj === "object" && obj.breaks && typeof obj.breaks === "object" && !Array.isArray(obj.breaks)) raw = [obj.breaks];
    else if(obj && typeof obj === "object" && obj.kind && obj.refId) raw = [obj];
    if(raw){
      for(var i = 0; i < raw.length && i < 100; i++){
        if(raw[i] && typeof raw[i] === "object" && !Array.isArray(raw[i])) breaks.push(raw[i]);
      }
    } else {
      errors.push("bad shape");
    }
    return "";
  });
  if(found){
    clean = clean.replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/^\s+|\s+$/g, "");
  } else {
    clean = src;
  }
  return {found: found, clean: clean, breaks: breaks, errors: errors};
}
function resolveTravRef(travRef){
  if(!travRef) return null;
  if(typeof travRef === "string") return get(travRef);
  if(typeof travRef === "object") return travRef;
  return null;
}
/* P1-q：解析分支限跳参数；坏 opts/原型污染安全回退默认 2/8。 */
function _plotBranchBoundOpts(opts){
  var md = 2, mi = 8;
  if(opts && typeof opts === "object" && !Array.isArray(opts)){
    function own(k){
      try{ return Object.prototype.hasOwnProperty.call(opts, k); }catch(e){ return false; }
    }
    function val(k){
      try{ return opts[k]; }catch(e){ return undefined; }
    }
    if(own("maxDepth")){
      var rawD = val("maxDepth");
      if(rawD === null || rawD === "" || typeof rawD === "boolean") rawD = undefined;
      var n = rawD === undefined ? NaN : Number(rawD);
      if(isFinite(n)){ md = Math.floor(n); if(md < 0) md = 0; if(md > 20) md = 20; }
    }
    if(own("maxInvalidated")){
      var rawI = val("maxInvalidated");
      if(rawI === null || rawI === "" || typeof rawI === "boolean") rawI = undefined;
      var m = rawI === undefined ? NaN : Number(rawI);
      if(isFinite(m)){ mi = Math.floor(m); if(mi < 0) mi = 0; if(mi > 500) mi = 500; }
    }
  }
  return { maxDepth: md, maxInvalidated: mi };
}
/* P1-q：把限跳 BFS 结果同步到 worldTick：
 * 深度内 invalidated（总数≤maxInvalidated），深度 == maxDepth 标 at_risk，更远保持原状态。
 * 不调用 wt.tick/propagateEvents 全图传播。 */
function _syncWorldBoundedFromBranch(st, branch, events, bopts){
  try{
    var wt = _wtApi();
    if(!wt || !st || !branch) return;
    var ensured = _ensureWorldInState(st);
    if(!ensured || !ensured.world) return;
    var world = ensured.world;
    var evs = (world && world.events && typeof world.events === "object") ? world.events : null;
    if(!evs) return;
    var bo = bopts || _plotBranchBoundOpts(null);
    var res = null;
    try{
      if(typeof RP_PLOTBRANCH !== "undefined" && RP_PLOTBRANCH &&
         typeof RP_PLOTBRANCH.computeInvalidatedBounded === "function"){
        res = RP_PLOTBRANCH.computeInvalidatedBounded(events || [], branch.brokenAnchors || [], bo);
      }
    }catch(e){ res = null; }
    var invIds = Array.isArray(branch.invalidatedEventIds) ? branch.invalidatedEventIds : [];
    var invSet = Object.create(null);
    var maxInv = bo.maxInvalidated;
    for(var i = 0; i < invIds.length && i < maxInv; i++){
      var id = plKnowSafeId(invIds[i]);
      if(!id) continue;
      invSet[id] = 1;
      var ev = evs[id];
      if(!ev) continue;
      if(ev.status === "invalidated" || ev.status === "replaced") continue;
      ev.status = "invalidated";
      ev.reason = plKnowCleanText(ev.reason || "分支断点导致原著事件失效（限跳传播）", 160);
    }
    var riskIds = (res && Array.isArray(res.atRisk)) ? res.atRisk : [];
    for(var r = 0; r < riskIds.length && r < 500; r++){
      var rid = plKnowSafeId(riskIds[r]);
      if(!rid || invSet[rid]) continue;
      var rev = evs[rid];
      if(!rev) continue;
      if(rev.status === "canon" || rev.status === "original" || rev.status === "at_risk"){
        if(rev.status !== "at_risk"){
          rev.status = "at_risk";
          rev.reason = "传播达到限跳/失效上限，仅标为生变风险";
        }
      }
    }
    /* 限跳路径下世界失效总数不得超过 branch.invalidatedEventIds：
     * 旧状态遗留的图外 invalidated 降为 at_risk，保证 branch/world 一致。 */
    var allIds = [];
    try{ allIds = Object.keys(evs); }catch(e){ allIds = []; }
    for(var z = 0; z < allIds.length && z < 5000; z++){
      var zid = plKnowSafeId(allIds[z]);
      if(!zid || invSet[zid]) continue;
      var zev = evs[allIds[z]];
      if(!zev || typeof zev !== "object") continue;
      if(zev.status === "invalidated"){
        zev.status = "at_risk";
        zev.reason = "失效传播已受限：深度外/超上限事件仅保留生变风险";
      }
    }
    st.worldTick = world;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 记录断点 + 依赖失效传播 + 持久化。原著档拒绝（不静默改档），需先显式切改命档。 */
function recordBranchBreak(travRef, payload, opts){
  var trav = resolveTravRef(travRef);
  if(!trav || trav.mode !== "plotline" || !trav.plotrunId)
    return {ok:false, reason:"not_plotline", errors:["非原著线会话"], state:null, branch:null, branchBecameActive:false};
  if(typeof RP_PLOTRUN === "undefined" || typeof RP_PLOTBRANCH === "undefined" || !RP_PLOTRUN || !RP_PLOTBRANCH)
    return {ok:false, reason:"unavailable", errors:["分支模块未就绪"], state:null, branch:null, branchBecameActive:false};
  try{
    /* opts 未传：保留旧手动/旧 API 全量传播兼容；显式传 opts（或 bounded:true）走限跳 BFS，
     * 默认 maxDepth=2 / maxInvalidated=8；bounded:false 显式回退旧行为。 */
    var hasOpts = (typeof opts !== "undefined");
    var explicitLegacy = !!(opts && typeof opts === "object" && !Array.isArray(opts) &&
      Object.prototype.hasOwnProperty.call(opts, "bounded") && opts.bounded === false);
    var boundedMode = hasOpts && !explicitLegacy;
    var bopts = boundedMode ? _plotBranchBoundOpts(opts) : null;
    var st = syncPlotBranch(trav);
    if(!st) return {ok:false, reason:"no_state", errors:["剧情进度不存在"], state:null, branch:null, branchBecameActive:false};
    var b0 = st.branch || RP_PLOTBRANCH.ensureState(st).branch;
    var wasActive = isBranchStateActive(b0);
    if(b0 && b0.mode === "canon" && !wasActive){
      return {ok:false, reason:"canon_forbidden",
        message:"当前为原著档：关键锚点受保护；记录改写需先切换到改命档（不会自动改档）。",
        errors:["原著档不允许记录关键断点，请先切换到改命档"],
        state:st, branch:b0, branchBecameActive:false};
    }
    var list = Array.isArray(payload) ? payload : [payload];
    var cur = st, errs = [], applied = 0, dup = 0;
    for(var i = 0; i < list.length; i++){
      var r = RP_PLOTBRANCH.recordBreak(cur, list[i]);
      if(r && r.ok){
        cur = r.state;
        if(r.duplicate) dup++; else applied++;
      } else {
        errs = errs.concat((r && r.errors) || ["无效断点"]);
      }
    }
    if(applied > 0 || dup > 0){
      var events = plotEventsFor(cur);
      if(boundedMode){
        cur = RP_PLOTBRANCH.propagateInvalidation(cur, events, {
          bounded: true, maxDepth: bopts.maxDepth, maxInvalidated: bopts.maxInvalidated
        });
        st.branch = cur.branch;
        /* P1-q：世界状态只按限跳结果同步，不再触发旧全图 tick 传播。 */
        _syncWorldBoundedFromBranch(st, st.branch, events, bopts);
      } else {
        cur = RP_PLOTBRANCH.propagateInvalidation(cur, events);
        st.branch = cur.branch;
        /* P1-g：旧手动路径同步世界状态（事件 invalidated + 全图传播）。 */
        try{ _syncWorldInvalidatedFromBranch(st); }catch(e){}
      }
      try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
      cur = st;
    } else if(!errs.length){
      errs.push("没有可记录的断点");
    }
    var b1 = st.branch;
    var afterActive = isBranchStateActive(b1);
    return {ok: applied > 0 || dup > 0, reason: (applied > 0 || dup > 0) ? "" : "invalid",
      errors: errs, recorded: applied, duplicates: dup,
      bounded: boundedMode, maxDepth: bopts ? bopts.maxDepth : undefined,
      maxInvalidated: bopts ? bopts.maxInvalidated : undefined,
      state: st, branch: b1, branchBecameActive: !wasActive && afterActive};
  }catch(e){
    return {ok:false, reason:"error", errors:[String(e && e.message || e)], state:null, branch:null, branchBecameActive:false};
  }
}
function plotBranchNoticeText(state){
  try{
    if(typeof RP_PLOTBRANCH === "undefined" || !RP_PLOTBRANCH)
      return "原著在此分岔：后续按当前世界状态与人物目标推进。";
    var sum = RP_PLOTBRANCH.branchSummary(state);
    var who = (sum && sum.broken && sum.broken.length) ? sum.broken.join("、") : "关键因果";
    return "原著在此分岔：" + who + "的因果已断，后续按当前世界状态与人物目标推进；原著后续事件不再自动发生。";
  }catch(e){ return "原著在此分岔：后续按当前世界状态与人物目标推进。"; }
}
/* P1-e：模型未输出 <plbranch> 时的独立判定（先同步规则兜底，未命中再异步轻判定）。
 * 同一 node+reply 只判一次；判定调用直连 complete，不派发事件/不触发剧场或再判定。 */
var __pbAutoSeen = Object.create(null);
var __pbAutoSeenCount = 0;
var __pbAutoJudgeInFlight = 0;
function pbAutoHash(s){
  var h = 5381, str = String(s == null ? "" : s);
  for(var i = 0; i < str.length; i++){
    h = ((h << 5) + h + str.charCodeAt(i)) >>> 0;
  }
  return h.toString(36) + ":" + str.length;
}
function pbAutoKey(trav, st, node, reply){
  return String((trav && trav.id) || "") + "|" + String((st && (st.id || st.runId)) || "") +
    "|" + String((node && node.id) || "") + "|" + pbAutoHash(reply);
}
function pbJudgeConfig(opts){
  if(opts && opts.cfg && typeof opts.cfg === "object" && opts.cfg.base) return opts.cfg;
  try{
    if(typeof LLM !== "undefined" && LLM && typeof LLM.resolve === "function"){
      var a = LLM.resolve("assist");
      if(a && a.base && a.key) return a;
      var c = LLM.resolve("chat");
      if(c && c.base && c.key) return c;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof getCfg === "function"){
      var g = getCfg();
      if(g && g.base && g.key) return { base: g.base, key: g.key, model: g.model || "" };
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
function pbJudgeInvoker(opts){
  var call = null, cfg = null;
  if(opts && typeof opts.callChat === "function"){
    call = opts.callChat; cfg = (opts.cfg && typeof opts.cfg === "object") ? opts.cfg : {};
  } else if(opts && typeof opts.complete === "function"){
    call = opts.complete; cfg = (opts.cfg && typeof opts.cfg === "object") ? opts.cfg : {};
  } else if(typeof RP_NET !== "undefined" && RP_NET && typeof RP_NET.complete === "function"){
    cfg = pbJudgeConfig(opts);
    if(cfg){
      call = function(c, ms, t){
        /* 直连轻调用：无流式、无事件派发、无续写；标志位与 _pbJudge 供上游识别并防循环。 */
        return RP_NET.complete(c, ms, t, null, {
          maxTokens: 420, _noContinue: true, tag: "plotbranch-judge",
          _pbJudge: true, noEvents: true, _noTheater: true
        });
      };
    }
  }
  if(!call) return null;
  return { call: call, cfg: cfg || {} };
}
/* P1-j：把自动判定返回的 break 映射为候选行动（不再直推事件 invalidated）。 */
function _plotActFromBreak(travRef, st, node, b, opts){
  try{
    if(!b || typeof b !== "object" || Array.isArray(b)) return null;
    var eventId = plKnowSafeId((Array.isArray(b.eventIds) && b.eventIds[0]) || b.refId);
    if(!eventId) return null;
    var trav = resolveTravRef(travRef);
    var wtState = null;
    try{
      if(trav && trav.mode === "plotline" && trav.plotrunId){
        var stNow = (typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && RP_PLOTRUN.load)
          ? RP_PLOTRUN.load(trav.plotrunId) : null;
        var wt = _wtApi();
        if(stNow && stNow.worldTick !== undefined && stNow.worldTick !== null)
          wtState = wt ? wt.ensureWorld(stNow.worldTick) : stNow.worldTick;
      }
    }catch(e){ wtState = null; }
    if(!wtState && st && st.worldTick !== undefined && st.worldTick !== null){
      var wt2 = _wtApi();
      wtState = wt2 ? wt2.ensureWorld(st.worldTick) : st.worldTick;
    }
    var evMap = wtState && wtState.events ? wtState.events : {};
    if(!evMap[eventId]){
      var variant = /^event[-_]/i.test(eventId) ? eventId.replace(/^event[-_]/i, "") : ("event-" + eventId);
      if(evMap[variant]) eventId = variant;
    }
    var ev = evMap[eventId] || null;
    var actorId = plKnowSafeId(b.actorId || (b.actor && (b.actor.id || b.actor.refId)) || "");
    var actors = (wtState && wtState.actors) || {};
    if(!actorId && ev && Array.isArray(ev.actorIds)){
      for(var ai = 0; ai < ev.actorIds.length; ai++){
        var cid = plKnowSafeId(ev.actorIds[ai]);
        if(cid && actors[cid] && actors[cid].alive !== false){ actorId = cid; break; }
        if(cid && !actorId) actorId = cid;
      }
    }
    if(!actorId && node){
      var list = Array.isArray(node.actors) ? node.actors : [];
      for(var ni = 0; ni < list.length; ni++){
        var na = plKnowSafeId((list[ni] && (list[ni].id || list[ni].refId)) || list[ni]);
        if(na){ actorId = na; break; }
      }
      if(!actorId && Array.isArray(node.actorIds) && node.actorIds.length)
        actorId = plKnowSafeId(node.actorIds[0]);
    }
    if(!actorId) return null;
    if(actors[actorId] === undefined){
      if(/^actor[-_]/i.test(actorId) && actors[actorId.replace(/^actor[-_]/i, "")] !== undefined)
        actorId = actorId.replace(/^actor[-_]/i, "");
      else if(actors["actor-" + actorId] !== undefined) actorId = "actor-" + actorId;
    }
    var reqRaw = (b.requires && typeof b.requires === "object" && !Array.isArray(b.requires)) ? b.requires : {};
    var factId = plKnowSafeId(reqRaw.factId || b.factId || "");
    if(!factId && typeof b.evidence === "string") factId = plKnowSafeId(b.evidence);
    else if(!factId && b.evidence && typeof b.evidence === "object") factId = plKnowSafeId(b.evidence.factId || b.evidence.id);
    var actor = actors[actorId] || null;
    if(!factId && actor && actor.knowledge && typeof actor.knowledge === "object"){
      var fkeys = Object.keys(actor.knowledge).sort();
      if(fkeys.length) factId = plKnowSafeId(fkeys[0]);
    }
    if(!factId) factId = "__missing_evidence__";
    var mcRaw = reqRaw.minConfidence;
    if(mcRaw === undefined || mcRaw === null || mcRaw === "") mcRaw = b.minConfidence;
    var mc = _plotActNum(mcRaw, 0, 1);
    if(mc === undefined) mc = 0.6;
    var type = plKnowCleanText(b.actionType || b.type || "avoid_event", 40);
    if(!PLOT_ACT_TYPES[type]) type = "avoid_event";
    var timeOk = _plotActBool(b.timeOk);
    if(timeOk === undefined) timeOk = _plotActBool(reqRaw.timeOk);
    if(timeOk === undefined) timeOk = true;
    return _plotActNormalize({
      type: type, actorId: actorId, eventId: eventId,
      requires: { factId: factId, minConfidence: mc },
      timeOk: timeOk
    });
  }catch(e){ return null; }
}
/* P1-k：把自动提取/兜底的候选行动写入 plotrun 顶部轻日志（最多 30 条），
 * 供「世界推进/改动记录」展示候选与通过/拒绝原因；同一来源+节点+行动去重覆盖。 */
function _plotActionLogRecord(travRef, node, source, items){
  try{
    if(!Array.isArray(items) || !items.length) return null;
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return null;
    if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function") return null;
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st) return null;
    var log = Array.isArray(st.plotActionLog) ? st.plotActionLog.slice() : [];
    var actions = [], results = [];
    for(var i = 0; i < items.length && i < 20; i++){
      var it = items[i] || {};
      var a = it.action || null;
      var act = null;
      if(a && typeof a === "object"){
        act = { type: plKnowCleanText(a.type || "", 40),
          actorId: plKnowSafeId(a.actorId), eventId: plKnowSafeId(a.eventId),
          factId: plKnowSafeId(a.factId || (a.requires && a.requires.factId) || "") };
      }
      if(act) actions.push(act);
      var msgs = Array.isArray(it.messages) ? it.messages.slice(0, 6).map(function(m){
        return plKnowCleanText(m, 120);
      }).filter(Boolean) : [];
      results.push({
        accepted: !!it.accepted, applied: !!it.applied, duplicate: !!it.duplicate,
        stage: plKnowCleanText(it.stage || "apply", 20),
        reasonCode: plKnowCleanText(it.reasonCode || "", 60), messages: msgs
      });
    }
    if(!actions.length && !results.length) return st;
    var key = String(source || "auto") + "|" + plKnowSafeId(node && (node.id || node.refId)) + "|" +
      actions.map(function(a){ return [a.type, a.actorId, a.eventId, a.factId || ""].join(":"); }).join(";");
    var srcSafe = plKnowCleanText(source || "auto", 20) || "auto";
    var rec = { key: key, at: new Date().toISOString(), source: srcSafe,
      nodeId: plKnowSafeId(node && (node.id || node.refId)),
      actions: actions.slice(0, 10), results: results.slice(0, 10) };
    var idx = -1;
    for(var j = log.length - 1; j >= 0; j--){ if(log[j] && log[j].key === key){ idx = j; break; } }
    if(idx >= 0) log[idx] = rec; else log.push(rec);
    if(log.length > 30) log = log.slice(log.length - 30);
    st.plotActionLog = log;
    try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
    return st;
  }catch(e){ return null; }
}
function _plotAutoRunCandidates(travRef, candidates, opts, out, logItems, latestBox, source){
  if(!Array.isArray(candidates)) return;
  for(var i = 0; i < candidates.length && i < 20; i++){
    var res = applyPlotActionCandidate(travRef, candidates[i], { source: source || "auto" }, opts);
    if(res && res.action) out.actions.push(res.action);
    if(res && !res.accepted){
      var vs = _plotActViolations(res);
      var msgs = _plotActMessages(vs);
      out.violations = out.violations.concat(vs);
      out.messages = out.messages.concat(msgs);
      out.errors = out.errors.concat(msgs);
    }
    if(!res) res = { ok:false, accepted:false, applied:false, duplicate:false,
      violations:[{ code:"error", message:"行动处理异常" }], messages:["行动处理异常"], stage:"normalize" };
    out.actionResults.push(res);
    if(res.applied && !res.duplicate) out.recorded++;
    if(res.duplicate) out.duplicates++;
    logItems.push({ action:res.action || null, accepted:!!res.accepted, applied:!!res.applied,
      duplicate:!!res.duplicate, stage:res.stage || "apply", reasonCode:res.reasonCode || "",
      messages:res.messages || [] });
    if(res.state) latestBox.state = res.state;
    if(res.branch) latestBox.branch = res.branch;
    if(res.branchBecameActive) latestBox.became = true;
  }
}
function _plotAutoFallbackTry(travRef, st, node, replyText, opts, out, logItems, latestBox, source){
  try{
    var trav = resolveTravRef(travRef);
    var stNow = st;
    try{
      if(trav && trav.mode === "plotline" && trav.plotrunId &&
         typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.load === "function"){
        stNow = RP_PLOTRUN.load(trav.plotrunId) || stNow;
      }
    }catch(e){}
    var world = stNow && stNow.worldTick ? stNow.worldTick : null;
    var cand = inferPlotActionFromText(replyText || "", node, world, opts);
    if(!cand) return false;
    _plotAutoRunCandidates(travRef, [cand], opts, out, logItems, latestBox, source || "fallback");
    return true;
  }catch(e){ return false; }
}
/* P1-n：重复候选不再重复写候选日志（apply 结果 duplicate=true 的项跳过）。 */
function _plotLogNonDup(items){
  if(!Array.isArray(items)) return [];
  var out = [];
  for(var i = 0; i < items.length && i < 40; i++){
    var it = items[i];
    if(it && !it.duplicate) out.push(it);
  }
  return out;
}
function _plotAutoOut(st, node, autoName){
  return { ok:true, found:false, auto:autoName || "judge",
    breaks:[], actions:[], actionResults:[], violations:[], messages:[],
    recorded:0, duplicates:0, errors:[],
    state: (st || null), branch: (st && st.branch) || null,
    branchBecameActive:false,
    learn:[], learnApplied: 0, learnAdded: 0, learnUpdated: 0,
    world: null, worldTickChanged: false };
}
function runPlotBranchAutoJudge(travRef, st, node, playerText, replyText, opts){
  opts = opts || {};
  var textFallback = !!(opts && opts.textFallback === true);
  /* P1-n：调用方（applyPlotBranchReply）可能已同步跑过文本兜底；此处只做结果合并，
   * 不再重复 propose/apply/log，避免 judge 返回后重复失效或重复日志。 */
  var syncFb = (opts && opts._syncFallback && typeof opts._syncFallback === "object") ? opts._syncFallback : null;
  var syncHit = !!(syncFb && syncFb.hit && syncFb.out);
  function _mergeSync(out){
    try{
      if(!syncHit || !out) return out;
      var so = syncFb.out;
      if(!Array.isArray(out.actions) || !out.actions.length){
        out.actions = (so.actions || []).map(function(a){
          try{ return a && typeof a === "object" ? JSON.parse(JSON.stringify(a)) : a; }catch(e){ return a; }
        });
        out.actionResults = (so.actionResults || []).slice();
        out.recorded = so.recorded || 0;
        out.duplicates = so.duplicates || 0;
        out.violations = (so.violations || []).slice();
        out.messages = (so.messages || []).slice();
        out.errors = (out.errors || []).concat(so.errors || []);
        out.auto = "fallback";
        out.ok = !!so.ok;
      }
      if(so.state) out.state = so.state;
      else if(!out.state) out.state = null;
      if(so.branch) out.branch = so.branch;
      out.branchBecameActive = !!(out.branchBecameActive || so.branchBecameActive);
      if(!out.world && so.state && so.state.worldTick) out.world = so.state.worldTick;
      if(!out.world && so.world) out.world = so.world;
      return out;
    }catch(e){ return out; }
  }
  var baseOut = _plotAutoOut(st, node, "judge_unavailable");
  try{
    if(typeof RP_PLOTBRANCH === "undefined" || !RP_PLOTBRANCH ||
       typeof RP_PLOTBRANCH.buildBreakJudgeMessages !== "function" ||
       typeof RP_PLOTBRANCH.parseBreakJudgeReply !== "function"){
      if(!textFallback) return Promise.resolve(baseOut);
      var fb0 = _plotAutoOut(st, node, "fallback");
      if(syncFb && syncFb.attempted){
        if(syncHit){
          _mergeSync(fb0);
          try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fb0); }catch(e){}
          return Promise.resolve(fb0);
        }
        fb0.auto = "judge_unavailable";
        return Promise.resolve(fb0);
      }
      var l0 = [], box0 = { state:st || null, branch:(st && st.branch) || null, became:false };
      if(_plotAutoFallbackTry(travRef, st, node, replyText, opts, fb0, l0, box0, "fallback")){
        if(box0.state) fb0.state = box0.state;
        if(box0.branch) fb0.branch = box0.branch;
        fb0.branchBecameActive = !!box0.became;
        try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fb0); }catch(e){}
      }
      return Promise.resolve(fb0);
    }
    var inv = pbJudgeInvoker(opts);
    if(!inv){
      if(!textFallback) return Promise.resolve(baseOut);
      var fb1 = _plotAutoOut(st, node, "fallback");
      if(syncFb && syncFb.attempted){
        if(syncHit){
          _mergeSync(fb1);
          try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fb1); }catch(e){}
          return Promise.resolve(fb1);
        }
        fb1.auto = "judge_unavailable";
        return Promise.resolve(fb1);
      }
      var l1 = [], box1 = { state:st || null, branch:(st && st.branch) || null, became:false };
      if(_plotAutoFallbackTry(travRef, st, node, replyText, opts, fb1, l1, box1, "fallback")){
        if(box1.state) fb1.state = box1.state;
        if(box1.branch) fb1.branch = box1.branch;
        fb1.branchBecameActive = !!box1.became;
        try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fb1); }catch(e){}
      }
      return Promise.resolve(fb1);
    }
    var msgs = RP_PLOTBRANCH.buildBreakJudgeMessages({
      node: node, playerText: playerText || "", reply: replyText || "", events: plotEventsFor(st)
    });
    __pbAutoJudgeInFlight++;
    var dec = false;
    function done(){ if(!dec){ dec = true; __pbAutoJudgeInFlight--; } }
    return Promise.resolve().then(function(){
      return inv.call(inv.cfg, msgs, 0.1);
    }).then(function(raw){
      done();
      var parsed = RP_PLOTBRANCH.parseBreakJudgeReply(raw);
      var breaks = (parsed && Array.isArray(parsed.breaks)) ? parsed.breaks : [];
      var learn = (parsed && Array.isArray(parsed.learn)) ? parsed.learn : [];
      var judgeActions = (parsed && Array.isArray(parsed.actions)) ? parsed.actions : [];
      if(!breaks.length && !learn.length && !judgeActions.length){
        if(!textFallback){ baseOut.auto = "judge_empty"; return baseOut; }
        var fbE = _plotAutoOut(st, node, "fallback");
        fbE.learn = learn;
        if(syncFb && syncFb.attempted){
          if(syncHit){
            _mergeSync(fbE);
            try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fbE); }catch(e){}
            return fbE;
          }
          fbE.auto = "judge_empty";
          try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fbE); }catch(e){}
          return fbE;
        }
        var lE = [], boxE = { state:st || null, branch:(st && st.branch) || null, became:false };
        if(_plotAutoFallbackTry(travRef, st, node, replyText, opts, fbE, lE, boxE, "fallback")){
          if(boxE.state) fbE.state = boxE.state;
          if(boxE.branch) fbE.branch = boxE.branch;
          fbE.branchBecameActive = !!boxE.became;
          try{ if(boxE.state && boxE.state.worldTick) fbE.world = boxE.state.worldTick; }catch(e){}
        } else {
          fbE.auto = "judge_empty";
        }
        try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fbE); }catch(e){}
        return fbE;
      }
      var payload = [], actions = [], actionResults = [];
      for(var i = 0; i < breaks.length && i < 8; i++){
        var b = breaks[i];
        payload.push({ kind: b.kind, refId: b.refId, label: b.label || "",
          nodeId: (node && node.id) || "", eventIds: Array.isArray(b.eventIds) ? b.eventIds : [] });
      }
      var out = _plotAutoOut(st, node, "judge");
      out.breaks = payload;
      out.actions = actions;
      out.actionResults = actionResults;
      out.learn = learn;
      var logItems = [];
      /* 轻判定 learn：先写知识账（只到 at_risk，不产生 invalidated），再校验候选行动。 */
      if(learn.length){
        try{
          var kres = addPlotKnowledge(travRef, learn, {
            reply: replyText || "", playerText: playerText || ""
          });
          if(kres && kres.ok){
            out.learnApplied = kres.applied || 0;
            out.learnAdded = kres.added || 0;
            out.learnUpdated = kres.updated || 0;
            out.world = kres.world || null;
            out.worldReport = kres.report || null;
            out.worldTickChanged = !!(kres.applied || (kres.changes && kres.changes.length));
            out.changes = kres.changes || [];
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }
      /* breaks 映射为候选 action：proposeProfile 不通过不改状态；通过应用才限跳失效。 */
      var latestState = null, latestBranch = null, became = false;
      for(var bi = 0; bi < breaks.length && bi < 8; bi++){
        var mapped = _plotActFromBreak(travRef, st, node, breaks[bi], opts);
        if(!mapped){
          out.errors.push("unmapped_break");
          continue;
        }
        actions.push(mapped);
        var resB = applyPlotActionCandidate(travRef, mapped, { source: "judge", node: node }, opts);
        if(resB && resB.action) actions[actions.length - 1] = resB.action;
        actionResults.push(resB);
        if(resB && resB.applied && !resB.duplicate) out.recorded++;
        if(resB && resB.duplicate) out.duplicates++;
        if(resB && !resB.accepted){
          out.violations = out.violations.concat(resB.violations || []);
          out.messages = out.messages.concat(resB.messages || []);
        }
        logItems.push({ action:resB && resB.action || mapped,
          accepted:!!(resB && resB.accepted),
          applied:!!(resB && resB.applied), duplicate:!!(resB && resB.duplicate),
          stage:(resB && resB.stage) || "apply", reasonCode:(resB && resB.reasonCode) || "",
          messages:(resB && resB.messages) || [] });
        if(resB && resB.state) latestState = resB.state;
        if(resB && resB.branch) latestBranch = resB.branch;
        if(resB && resB.branchBecameActive) became = true;
      }
      /* P1-k：自动判定 actions 逐个 propose → 仅通过者 apply；被拒不写状态只记原因。 */
      if(judgeActions.length){
        var box = { state:latestState, branch:latestBranch, became:false };
        _plotAutoRunCandidates(travRef, judgeActions, opts, out, logItems, box, "judge");
        if(box.state) latestState = box.state;
        if(box.branch) latestBranch = box.branch;
        if(box.became) became = true;
      }
      /* P1-l：judge 只返回 learn（或空 breaks/actions）时，不能因 learn 非空就跳过
       * 文本兜底；完成态提取在知识落账后再跑一次，仍走 propose/apply。 */
      var usedFallback = false;
      if(!breaks.length && !judgeActions.length && textFallback){
        if(syncFb && syncFb.attempted && syncHit){
          _mergeSync(out);
          usedFallback = true;
          if(out.state) latestState = out.state;
          if(out.branch) latestBranch = out.branch;
          if(out.branchBecameActive) became = true;
        } else {
          /* sync 未命中但 judge learn 补进了新知识：落账后再跑一次兜底。 */
          var fbJ = { state:latestState, branch:latestBranch, became:false };
          if(_plotAutoFallbackTry(travRef, st, node, replyText, opts, out, logItems, fbJ, "fallback")){
            usedFallback = true;
            out.auto = "fallback";
            if(fbJ.state) latestState = fbJ.state;
            if(fbJ.branch) latestBranch = fbJ.branch;
            if(fbJ.became) became = true;
          }
        }
      }
      try{
        if(travRef){
          var travNow = resolveTravRef(travRef);
          if(travNow && travNow.mode === "plotline" && travNow.plotrunId &&
             typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.load === "function"){
            var stNow2 = RP_PLOTRUN.load(travNow.plotrunId);
            if(stNow2){ latestState = stNow2; latestBranch = stNow2.branch || latestBranch; }
          }
        }
      }catch(e){}
      if(latestState) out.state = latestState;
      if(latestBranch) out.branch = latestBranch;
      out.branchBecameActive = !!became;
      if(actions.length || !Array.isArray(out.actions)) out.actions = actions;
      if(actionResults.length || !Array.isArray(out.actionResults)) out.actionResults = actionResults;
      if(out.violations.length) out.errors = out.errors.concat(out.messages);
      if(out.recorded || (latestState && latestState.worldTick)) out.world = (latestState && latestState.worldTick) || out.world;
      out.worldTickChanged = !!(out.learnApplied || out.recorded ||
        (out.changes && out.changes.length));
      /* 候选日志已由统一入口按来源写入（model/judge/fallback/manual），此处不重复记录。 */
      if(latestState) out.state = latestState;
      out.ok = !out.violations.length || out.recorded > 0 || out.learnApplied > 0;
      try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(out); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      return out;
    }).catch(function(e){
      done();
      if(!textFallback){
        baseOut.auto = "judge_failed";
        return baseOut;
      }
      var fbF = _plotAutoOut(st, node, "fallback");
      if(syncFb && syncFb.attempted){
        if(syncHit){
          _mergeSync(fbF);
          try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fbF); }catch(e){}
          return fbF;
        }
        fbF.auto = "judge_failed";
        try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fbF); }catch(e){}
        return fbF;
      }
      var lF = [], boxF = { state:st || null, branch:(st && st.branch) || null, became:false };
      if(_plotAutoFallbackTry(travRef, st, node, replyText, opts, fbF, lF, boxF, "fallback")){
        if(boxF.state) fbF.state = boxF.state;
        if(boxF.branch) fbF.branch = boxF.branch;
        fbF.branchBecameActive = !!boxF.became;
      } else {
        fbF.auto = "judge_failed";
      }
      try{ if(typeof opts.onAsyncResult === "function") opts.onAsyncResult(fbF); }catch(e){}
      return fbF;
    });
  }catch(e){
    baseOut.auto = "judge_failed";
    return Promise.resolve(baseOut);
  }
}
function _pbApplyRecord(out, rec){
  out.ok = !!rec.ok;
  if(rec.reason) out.reason = rec.reason;
  out.errors = rec.errors || [];
  out.recorded = rec.recorded || 0;
  out.duplicates = rec.duplicates || 0;
  out.state = rec.state || null;
  out.branch = rec.branch || null;
  out.branchBecameActive = !!rec.branchBecameActive;
  if(rec.message) out.message = rec.message;
}
function applyPlotBranchReply(replyText, travRef, opts){
  var rawAll = (replyText == null ? "" : String(replyText));
  var rawIn = rawAll;
  var actRes = null, actFound = false;
  /* P1-n：直接入口若同时携带 plknow/plact，知识必须先落账，后续行动校验才能看到本轮新知识。
   * chat.js 落盘路径已先调 applyPlotKnowReply 并传 _knowApplied，避免重复写入。 */
  try{
    if(!(opts && opts._knowApplied) && typeof extractPlotKnowBlock === "function" &&
       typeof applyPlotKnowReply === "function"){
      var pkEarly = extractPlotKnowBlock(rawAll);
      if(pkEarly && pkEarly.found && pkEarly.learn && pkEarly.learn.length){
        applyPlotKnowReply(rawAll, travRef, opts || {});
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof extractPlotActBlock === "function"){
      var actEx = extractPlotActBlock(rawAll);
      if(actEx && actEx.found){
        actFound = true;
        rawIn = actEx.clean;
        actRes = applyPlotActReply(rawAll, travRef, opts);
        if(actRes && typeof actRes.text === "string") rawIn = actRes.text;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{
    if(typeof extractPlotKnowBlock === "function"){
      var _pkPre = extractPlotKnowBlock(rawIn);
      if(_pkPre && _pkPre.found) rawIn = _pkPre.clean;
    }
  }catch(e){}
  var ex = extractPlotBranchBlock(rawIn);
  if(ex.found && typeof ex.clean === "string") rawIn = ex.clean;
  /* P1-p：空 <plbranch>{"breaks":[]}</plbranch> 同样不能短路兜底（模型每轮都会按契约输出空块）。 */
  if(!ex.found || (!ex.breaks.length && !(ex.errors && ex.errors.length) && opts && opts.textFallback === true)){
    var noOut = { ok:true, found:false, text:rawIn, breaks:[],
      recorded:0, duplicates:0, errors:[], state:null, branch:null, branchBecameActive:false, auto:"" };
    if(actRes){
      noOut.actions = actRes.actions || [];
      noOut.actionResults = actRes.results || [];
      noOut.recorded = actRes.applied || 0;
      noOut.duplicates = actRes.duplicates || 0;
      noOut.errors = actRes.errors || [];
      noOut.violations = actRes.violations || [];
      noOut.messages = actRes.messages || [];
      noOut.state = actRes.state || null;
      noOut.branch = actRes.branch || null;
      noOut.branchBecameActive = !!actRes.branchBecameActive;
      noOut.ok = !!actRes.ok;
    }
    if(actFound && actRes && Array.isArray(actRes.actions) && actRes.actions.length){
      /* P1-o：模型明确给出了行动才短路；空 <plact>{"actions":[]} 不代表"别再做兜底"，
       * 继续走同步文本兜底/判定，避免模型每轮输出空块时把真实改写全漏掉。 */
      noOut.auto = "model_action";
      return noOut;
    }
    if(actFound) noOut.auto = "model_action_empty";
    if(actFound && !(opts && opts.textFallback === true)) return noOut;
    try{
      var trav = resolveTravRef(travRef);
      var syncInfo = { attempted:false, hit:false, out:null };
      if(trav && trav.mode === "plotline" && trav.plotrunId &&
         typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN &&
         typeof RP_PLOTBRANCH !== "undefined" && RP_PLOTBRANCH){
        var st = syncPlotBranch(trav);
        if(st && st.branch){
          var b = st.branch;
          var active = isBranchStateActive(b);
          var isCanon = (b.mode === "canon" && !active);
          var node = currentPlotNodeFor(st);
          if(!isCanon && node && node.id){
            var cleanText = ex.clean;
            try{
              var ws = parseWsBlock(cleanText);
              if(ws && typeof ws.clean === "string") cleanText = ws.clean;
            }catch(e){}
            /* P1-n：无 plact/无断点时，先同步执行文本兜底（propose→apply/日志/保存），
             * 不等 judge；judge 稍后只做异步补充，重复候选自动去重。 */
            if(opts && opts.textFallback === true){
              try{
                var fbPre = _plotAutoOut(st, node, "fallback");
                var flPre = [], fboxPre = { state:st || null, branch:b || null, became:false };
                var hitPre = _plotAutoFallbackTry(travRef, st, node, cleanText, opts, fbPre, flPre, fboxPre, "fallback");
                syncInfo.attempted = true;
                if(hitPre){
                  syncInfo.hit = true;
                  if(fboxPre.state) fbPre.state = fboxPre.state;
                  if(fboxPre.branch) fbPre.branch = fboxPre.branch;
                  fbPre.branchBecameActive = !!fboxPre.became;
                  try{
                    var stPre = RP_PLOTRUN.load(trav.plotrunId);
                    if(stPre){ fbPre.state = stPre; fbPre.branch = stPre.branch || fbPre.branch; }
                  }catch(e){}
                  fbPre.auto = "fallback";
                  fbPre.ok = !fbPre.violations.length || fbPre.recorded > 0;
                  fbPre.world = (fbPre.state && fbPre.state.worldTick) || fbPre.world || null;
                  syncInfo.out = fbPre;
                  noOut.actions = fbPre.actions || [];
                  noOut.actionResults = fbPre.actionResults || [];
                  noOut.recorded = fbPre.recorded || 0;
                  noOut.duplicates = fbPre.duplicates || 0;
                  noOut.violations = fbPre.violations || [];
                  noOut.messages = fbPre.messages || [];
                  noOut.errors = (noOut.errors || []).concat(fbPre.errors || []);
                  noOut.state = fbPre.state || null;
                  noOut.branch = fbPre.branch || null;
                  noOut.branchBecameActive = !!fbPre.branchBecameActive;
                  noOut.world = fbPre.world || null;
                  noOut.syncFallback = true;
                }
              }catch(e){ console.warn('[fusheng]', e && e.message || e); }
            }
            /* 防循环：判定调用进行中绝不再进入自动判定；同步兜底已完成。 */
            if(__pbAutoJudgeInFlight > 0){ noOut.auto = "judge_busy"; return noOut; }
            var playerText = (opts && typeof opts.playerText === "string") ? opts.playerText : "";
            var key = pbAutoKey(trav, st, node, cleanText);
            if(__pbAutoSeen[key]){
              noOut.auto = "duplicate";
            } else {
              __pbAutoSeen[key] = 1;
              __pbAutoSeenCount++;
              if(__pbAutoSeenCount > 300){
                __pbAutoSeen = Object.create(null);
                __pbAutoSeenCount = 0;
                __pbAutoSeen[key] = 1;
              __pbAutoSeenCount = 1;
            }
              /* P1-j/P1-n：不再用关键词 ruleBreakFallback 直接产生断点/invalidated；
               * judge 异步补充，breaks/actions 映射为候选 action 校验并与同步兜底去重。 */
              var judgeOpts = {};
              var optsSrc = (opts && typeof opts === "object") ? opts : {};
              for(var ok in optsSrc){
                if(Object.prototype.hasOwnProperty.call(optsSrc, ok)) judgeOpts[ok] = optsSrc[ok];
              }
              judgeOpts._syncFallback = syncInfo;
              var judgeP = runPlotBranchAutoJudge(trav, st, node, playerText, cleanText, judgeOpts);
              noOut.auto = "judge_pending";
              noOut.judgePromise = judgeP;
            }
          }
        }
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return noOut;
  }
  var out = { ok:true, found:true, text:ex.clean, breaks:ex.breaks, parseErrors:ex.errors,
    recorded:0, duplicates:0, errors:[], state:null, branch:null, branchBecameActive:false, auto:"model_block" };
  if(actRes){
    out.actions = actRes.actions || [];
    out.actionResults = actRes.results || [];
    out.recorded = actRes.applied || 0;
    out.state = actRes.state || null;
    out.branch = actRes.branch || null;
    out.branchBecameActive = !!actRes.branchBecameActive;
    out.violations = actRes.violations || [];
    out.messages = actRes.messages || [];
  }
  /* 模型显式输出空块视为本轮无改写：尊重主模型判断，不做规则/轻判定补判。 */
  if(!ex.breaks.length) return out;
  /* P1-q：本轮带 plact 行动路径（actFound）时断点记录强制限跳；
   * 纯旧手动 <plbranch> 路径不传 opts，保留旧全量传播兼容既有测试/API。 */
  var rec;
  if(actFound){
    rec = recordBranchBreak(travRef, ex.breaks, {
      bounded: true,
      maxDepth: (opts && typeof opts === "object" && opts.maxDepth !== undefined) ? opts.maxDepth : undefined,
      maxInvalidated: (opts && typeof opts === "object" && opts.maxInvalidated !== undefined) ? opts.maxInvalidated : undefined
    });
  } else {
    rec = recordBranchBreak(travRef, ex.breaks);
  }
  out.ok = !!rec.ok;
  out.reason = rec.reason || "";
  out.errors = rec.errors || [];
  out.recorded = (actRes ? (actRes.applied || 0) : 0) + (rec.recorded || 0);
  out.duplicates = (actRes ? (actRes.duplicates || 0) : 0) + (rec.duplicates || 0);
  out.state = rec.state || null;
  out.branch = rec.branch || null;
  out.branchBecameActive = !!rec.branchBecameActive;
  if(rec.message) out.message = rec.message;
  return out;
}

/* 穿越 ws favor 收编（一二期遗留，2026-12-02）：<ws> 里的 favor 此前是
 * 绝对值直写、绕过裁定层。现与单聊同规：模型给的是提议绝对值，转增量后
 * 过 RP_ADJUDICATE 文本通道（±5 封顶/阶段门/待释放账），裁定值才落账。
 * 待释放账按穿越会话独立存（rp_adjudicate_trav_v1）。 */
var TRAV_LEDGER_PRE = "rp_adjudicate_trav_v1";
function travLedgerLoad(travId){
  var all = {};
  try { all = JSON.parse(localStorage.getItem(TRAV_LEDGER_PRE) || "{}") || {}; } catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var led = RP_ADJUDICATE.createLedger();
  led.restore(all[travId] || {});
  return { all: all, led: led };
}
function adjudicateFavor(travId, st, patch){
  if(!patch || !patch.favor || typeof patch.favor !== "object") return patch;
  if(typeof RP_ADJUDICATE === "undefined" || !RP_ADJUDICATE.createLedger) return patch;
  var cur = (st && st.favor) || {};
  var pack = travLedgerLoad(travId);
  var out = {};
  Object.keys(patch.favor).forEach(function(k){
    var v = parseInt(patch.favor[k], 10);
    if(isNaN(v)) return;
    var c = (typeof cur[k] === "number" && isFinite(cur[k])) ? cur[k] : 0;
    var res = pack.led.propose({ name: k, current: c, delta: v - c, source: "text", milestone: false });
    out[k] = res.value;
  });
  pack.all[travId] = pack.led.snapshot();
  try { localStorage.setItem(TRAV_LEDGER_PRE, JSON.stringify(pack.all)); } catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var p2 = {};
  for(var k2 in patch) p2[k2] = patch[k2];
  p2.favor = out;
  return p2;
}
function mergeState(st, patch){
if(!patch) return st;
["date", "loc", "progress"].forEach(function(k){
if(patch[k]!= null && String(patch[k]).trim()!== "") st[k] = String(patch[k]).trim();
});
if(patch.favor && typeof patch.favor === "object"){
Object.keys(patch.favor).forEach(function(k){
var v = parseInt(patch.favor[k], 10);
if(!isNaN(v)) st.favor[k] = v;
});
}
(patch.addItems || []).forEach(function(it){
it = String(it).trim();
if(it && st.items.indexOf(it) < 0) st.items.push(it);
});
(patch.removeItems || []).forEach(function(it){
st.items = st.items.filter(function(x){ return x!== String(it).trim();});
});
if(patch.flags && typeof patch.flags === "object"){
/* v37: AI 返回的 flags 键空间无界，逐轮累积会撑爆存储。限单轮 20 键、键名 40 字、值 200 字。 */
Object.keys(patch.flags).slice(0, 20).forEach(function(k){
var key = String(k).slice(0, 40);
var v = patch.flags[k];
if(typeof v === "string" && v.length > 200) v = v.slice(0, 200);
st.flags[key] = v;
});
}
return st;
}
function stateLine(st){
var parts = [];
if(st.date) parts.push(st.date);
if(st.loc) parts.push(st.loc);
return parts.join(" · ") || "时间地点未定";
}

/* ================= 剧情锚点 ================= */
function anchorsFor(outlineText){
var out = [{id: "start", title: "从头开始：刚睁开眼"}];
String(outlineText || "").split(/[·•]/).forEach(function(seg){
seg = seg.trim();
if(!seg || /原著剧情脉络|读者可自行编辑|蒸馏管线/.test(seg)) return;
var title = seg.split(/[：:]/)[0].replace(/[　「」『』【】]/g, "").trim();
var hd = title.indexOf("】");
if(hd >= 0) title = title.slice(hd + 1).trim();
title = title.slice(0, 22);
if(title.length >= 4 && out.length < 9 &&
!out.some(function(a){ return a.title === title;})){
out.push({id: "a" + out.length, title: title});
}
});
return out;
}

/* ================= prompt ================= */
function soulCard(trav){
if(trav.worldKind === "card" && typeof RP_CARDIMPORT!== "undefined")
return RP_CARDIMPORT.findById(trav.worldId);
if(typeof RP!== "undefined" && RP.findCard)
return RP.findCard(trav.worldId, trav.charName);
return null;
}
/* 角色卡全字段段 (对标单聊 buildMessages): 魂穿卡片世界时, 卡片不再只取 7 个字段做
 * "人设参考", 而是 system_prompt / 全层人设 / 行为标签 / 文风 / 说话方式 /
 * 对话示例 / 人物背景 全量注入。{{char}}/{{user}} 宏在段内即时替换。 */
function cardFullSegs(card, trav, cutoff, includeBackground){
var includeBg = includeBackground !== false;
var segs = [];
if(!card || typeof RP_PROMPT === "undefined") return segs;
var P = RP_PROMPT, cn = card.name || "";
var un = "";
try{ if(trav && typeof playerNameOf === "function") un = playerNameOf(trav) || ""; }catch(e){}
if(un === "我") un = "";
function sub(t){ return (t && P.subMacros) ? P.subMacros(t, cn, un) : t; }
var sysp = "";
if(card.systemPrompt) sysp += String(card.systemPrompt).trim();
if(card.creatorNotes) sysp += (sysp ? "\n" : "") + "【作者注】\n" + String(card.creatorNotes).trim();
sysp = sealCitationText(sysp, cutoff);
if(sysp) segs.push({text: sub(sysp), pri: 4});
var core = P.renderFields(card, P.LAYERS.identity.concat(P.LAYERS.core), "", cutoff);
if(core) segs.push({text: sub("【核心人设】\n" + core), pri: 5.5});
var tagList = (card.tags || []).map(function(x){ return String(x == null ? "" : x).trim(); })
  .filter(Boolean).slice(0, 12);
if(tagList.length) segs.push({text: "【行为标签】" + tagList.join("、"), pri: 6});
var fl = P.flairInstr(card.flair);
if(fl) segs.push({text: fl, pri: 6.5});
var sp = P.renderFields(card, P.LAYERS.speech, "", cutoff);
if(sp) segs.push({text: sub("【说话方式】\n" + sp), pri: 7});
/* P1-a: 外在从 background 拆出独立层后, 魂穿全量注入也要单独一份,
 * 否则拆层等于把 traverse 路径的外在字段悄悄丢了。优先级贴说话方式之后。 */
var ap = P.renderFields(card, P.LAYERS.appearance, "", cutoff);
if(ap) segs.push({text: sub("【外貌与举止】\n" + ap), pri: 7.5});
var ex = sealCitationText(P.buildExamples(card, cn, 600), cutoff);
if(ex) segs.push({text: sub(ex), pri: 65});
var bgf = includeBg ? P.renderFields(card, P.LAYERS.background, "", cutoff) : "";
if(bgf) segs.push({text: sub("【人物背景】\n" + bgf), pri: 66});
return segs;
}

/* Skill 目录披露试点：魂穿只常驻人设摘要，完整卡/背景/示例留给检索。 */
function cardBriefSegs(card, trav, cutoff){
  var segs = [];
  if(!card || typeof RP_PROMPT === "undefined") return segs;
  var P = RP_PROMPT, cn = card.name || "";
  var un = "";
  try{ if(trav && typeof playerNameOf === "function") un = playerNameOf(trav) || ""; }catch(e){}
  if(un === "我") un = "";
  function sub(t){ return (t && P.subMacros) ? P.subMacros(t, cn, un) : t; }
  var core = P.renderFields(card, ["core_identity", "core_traits", "speech_style", "typical_lines", "action_style"], "", cutoff);
  var look = P.renderFields(card, ["gender", "age_stage", "appearance_feature"], "", cutoff);
  var txt = [core ? "【核心人设摘要】\n" + core : "", look ? "【外貌摘要】\n" + look : ""].filter(Boolean).join("\n");
  if(txt.length > 950) txt = txt.slice(0, 950) + "\n…（完整档案按需检索）";
  if(txt) segs.push({text: sub(txt), pri: 5.5});
  return segs;
}

/* ================= 人生阶段（与单聊同口径接线） =================
 * 此前 traverse 全程用 soulCard 原卡: 阶段 overrides 不解析、知识硬过滤
 * 不生效, 魂穿到少年期的角色也会带出晚年才知道的事。现在组装前先按
 * 当前进度解析阶段卡 (复用 RP_STAGE, 不另造): 手动选段 (nd_stage_sel_v1,
 * 与单聊共用同一选择) > 章节进度自动推导 > 无 (全书综合, 旧行为)。
 * 无 stages 数据的卡返回原卡 + 空段, 行为完全不变。 */
/* 走原著线「当前幕对应章」: 当前节点 (本幕未开/已走完时取本幕首个带出处的
 * 节点) 的 sourceRefs 首个 chunk 落入的 section 序号; 无出处信息返回 -1。 */
function plotlineChapterIdx(trav, sections){
try{
if(!trav.plotrunId || typeof RP_PLOTRUN === "undefined" ||
   typeof RP_STAGE === "undefined" ||
   !Array.isArray(sections) || !sections.length) return -1;
var st = RP_PLOTRUN.load(trav.plotrunId);
if(!st) return -1;
var cand = [];
var cur = RP_PLOTRUN.currentNode(st);
if(cur) cand.push(cur);
(RP_PLOTRUN.allNodes(st.runId) || []).forEach(function(n){
  if(n && n.stageId === st.stageId) cand.push(n);
});
var cn = -1;
for(var i = 0; i < cand.length && cn < 0; i++){
  var refs = cand[i].sourceRefs || [];
  for(var j = 0; j < refs.length; j++){
    var v = RP_STAGE.chunkNum(refs[j]);
    if(v >= 0){ cn = v; break; }
  }
}
if(cn < 0) return -1;
var pick = -1;
for(var k = 0; k < sections.length; k++){
  var cr = sections[k].chunk_range || sections[k].chunkRange || [];
  if(!cr.length) continue;
  var a = RP_STAGE.chunkNum(cr[0]), b = RP_STAGE.chunkNum(cr[cr.length - 1]);
  if(a < 0) continue;
  if(cn >= a && cn <= b) return k;
  if(a <= cn) pick = k;
}
return pick;
}catch(e){ return -1; }
}
/* 章节进度来源: ctx.chapterIdx (sendTraverse 透传) > 会话进入章
 * entryChapter > 走原著线当前幕推导; 都没有为 -1 (只认手动选段)。 */
function travChapterIdx(trav, ctx, sections){
if(ctx && typeof ctx.chapterIdx === "number" && ctx.chapterIdx >= 0)
  return ctx.chapterIdx;
if(typeof trav.entryChapter === "number" && trav.entryChapter >= 0)
  return trav.entryChapter;
return plotlineChapterIdx(trav, sections);
}
/* 阶段提示只保留当前阶段可用的事实；未来事实的名称和摘要不能进入模型上下文。 */
function sealStageText(text){
  return String(text || "").split("\n").map(function(line){
    if(/尚不知道|尚未发生/.test(line)) return "当前阶段的未来事实已封存：不得提及、暗示或表现出知道。";
    return line;
  }).filter(Boolean).join("\n");
}
/* 返回 {card, text}: card 为阶段解析后的卡 (无选段时即原卡),
 * text 为【人生阶段】段 (含知识硬过滤), 无选段时为空串。 */
function travStageFor(trav, ctx){
var out = {card: null, text: ""};
try{
var raw = soulCard(trav);
if(!raw) return out;
out.card = raw;
if(typeof RP_STAGE === "undefined" || !RP_STAGE.stagesOf(raw).length) return out;
var runId = trav.worldId || "", name = raw.name || trav.charName || "";
var autoCtx = null;
if(trav.worldKind === "book"){
  var run = ((window.__DATA__ || {}).runs || {})[runId] || {};
  var sections = Array.isArray(run.sections) ? run.sections : [];
  var ci = travChapterIdx(trav, ctx, sections);
  if(sections.length && ci >= 0) autoCtx = {sections: sections, chapterIdx: ci};
}
var eff = RP_STAGE.effectiveSel(runId, name, raw, autoCtx);
if(eff && eff.stageId){
  out.card = RP_STAGE.resolveCard(raw, eff.stageId) || raw;
  out.text = sealStageText(RP_STAGE.renderStagePrompt(raw, eff.stageId) || "");
}
var __tid = csTravId(trav), __cst = charStateOf(__tid, raw.name);
if(__cst) out.card = applyCharState(out.card, __cst);
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return out;
}

/* P0-1: 穿越版叙事者短指令（ST 路径 charPers 恒注入）。
 * 与单聊 NARRATOR_INSTR 第 6/7 条同口径，只保留穿越最需要的人称约定：
 * 不写主角动作/表情/心理、「我」只在角色台词、旁白第三人称、叙事用「你」。
 * 不整段搬 NARRATOR_INSTR，避免和第三方 ST 预设的文风/篇幅要求打架。 */
var TRAV_NARRATOR_INSTR = "【叙事者人称约定】叙事绝不描写玩家本人的身体动作、表情、心理活动、决定与台词；旁白里在场角色一律用名字或第三人称指代，“我”只准出现在角色台词里，玩家统一用“你”。【挨打例外】NPC 被激怒时可动手（掌掴、推搡、揪拽、敲打、泼酒、赶人），可写玩家被击中后的客观反应（泛红、踉跄、跌坐、疼、嘴角渗血）；还手与否留给下一句。";
function soulNarratorInstr(trav){
var cn = (trav && trav.charName) || "魂穿角色";
return TRAV_NARRATOR_INSTR + "\n【魂穿叙事边界·最高优先级】玩家就是" + cn + "，不是旁观者或另一个来客。" +
"旁白只写环境变化与其他人物的言行/反应；绝不重演、补写或推断玩家（" + cn + "）的动作、表情、心理、决定、感受或台词（唯一例外：NPC 对玩家动手，可写其客观身体后果——见【挨打例外】，玩家还手与否交给他下一句）。" +
"玩家已经在消息里写出的动作只可作为既成事实承接，不要换人称复述；人物台词可用名字标注，说话者的“我”仅限引号内台词。" +
" 全文里「" + cn + "」与「你」是同一个人：不得把" + cn + "写成在场的第三方或第二个角色，也不得让任何 NPC 同时面对「你」和「" + cn + "」两个人；叙事称呼玩家统一用「你」（出现名字时也只指同一个玩家本人）。";
}
/* ST 预设 marker 小工具（与 prompt.js 的 _stMarkerIndex/_stHasMarker 同义，
 * 那边是私有的，穿越分支自己留一份，避免跨模块改导出面）。 */
function stMarkerIndex(list, ids){
for(var i = 0; i < list.length; i++){
  var e = list[i];
  /* 只认启用中的 marker：预设里同名但被关掉的条目不能顶替合成槽位 */
  if(e && e.marker && e.enabled !== false && ids.indexOf(String(e.identifier || "")) >= 0) return i;
}
return -1;
}
function stHasMarker(list, ids){ return stMarkerIndex(list, ids) >= 0; }
function stMarker(name, id){
return {name: name, role: "system", content: "", marker: true,
  identifier: id, enabled: true, group: "定位标记", injection_position: "", injection_depth: null};
}

/* ST 预设组装用 parts: 与 RP_PRESET.assemble 的 parts 形状一致。
 * 魂穿卡片世界 -> 卡片全字段; 书籍/肉身 -> 世界圣经 + 玩家身份。
 * P0-1: 额外接 st(穿越世界状态) 与 ctx(记忆)，把经典路径的
 * 世界状态/长期记忆/在场人物三段折进 parts，由 ST 分支合成 marker 落位。 */
function travParts(trav, bible, loreRes, stg, st, ctx){
var parts = {persona: "", charDesc: "", charPers: "", scenario: "",
  examples: "", loreBefore: "", lore: "", history: [],
  travState: "", travMemory: "", travCast: "",
  charName: trav.charName || bible.name || "角色", userName: "你"};
var __un = "你";
try{ if(typeof playerNameOf === "function"){ var __pn = playerNameOf(trav) || ""; if(__pn && __pn !== "我") __un = __pn; } }catch(e){}
parts.userName = __un;
var P = (typeof RP_PROMPT !== "undefined") ? RP_PROMPT : null;
var cutoff = chapterCutoffFor(trav, ctx);
var card = (stg && stg.card) || soulCard(trav);
if(trav.mode === "soul" && card && P){
var cn = card.name || trav.charName;
parts.charName = cn;
function sub(t){ return (t && P.subMacros) ? P.subMacros(t, cn, __un) : t; }
var brief = soulPlayerBrief(trav);
/* 全局人设留空时，ST 的 persona 槽位为空会让模型靠名字猜性别；用主角卡事实兜底。 */
if(brief) parts.persona = "「玩家本人」" + cn + "：" + brief + "；你（玩家）就是这个人，不得改写其性别/年龄/身份，也不得另设一个女性或其它角色。";
var core = P.renderFields(card, P.LAYERS.identity.concat(P.LAYERS.core), "", cutoff);
var desc = ["「玩家角色」玩家扮演「" + cn + "」；玩家本人，与叙事中的「你」是同一个人，不是另一个出场角色；以下人设均指此一人。",
  brief ? "「玩家本人性别/身份」" + cn + "：" + brief + "；以上为硬设定，不得改写。" : "",
  bible.bg, core ? "【核心人设】\n" + core : ""]
  .filter(Boolean).join("\n\n");
/* 关键事件按当前人生阶段门控：只注入当前阶段的事件，不把前/中/后期混在一起。 */
try{
  var __stageId = card.__stageResolved || "";
  var __ces = (card && Array.isArray(card._charEvents)) ? card._charEvents : [];
  if(__stageId && __ces.length){
    var __cePicked = __ces.filter(function(e){ return e && e.stage === __stageId; }).slice(-8);
    if(__cePicked.length){
      desc += "\n\n【当前阶段关键事件（前情参考，不提前揭底）】\n" + __cePicked.map(function(e){
        return "- " + String(e.event || "").slice(0, 60);
      }).join("\n");
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* P1-a: 外在集群折进 charDesc(与 prompt.js 的 ST 路径同一接法) */
var ap = P.renderFields(card, P.LAYERS.appearance, "", cutoff);
if(ap) desc += "\n\n【外貌与举止】\n" + ap;
/* 人生阶段段折进 charDesc(与 prompt.js 的 ST 路径同一接法: 紧跟角色描述段) */
if(stg && stg.text) desc += "\n\n" + stg.text;
var sysp = card.systemPrompt ? String(card.systemPrompt).trim() : "";
if(card.creatorNotes) sysp += (sysp ? "\n" : "") + "【作者注】\n" + String(card.creatorNotes).trim();
sysp = sealCitationText(sysp, cutoff);
if(sysp) desc += "\n\n" + sysp;
parts.charDesc = sub(desc);
var tagList = (card.tags || []).map(function(x){ return String(x == null ? "" : x).trim(); })
  .filter(Boolean).slice(0, 12);
var pers = [soulNarratorInstr(trav), P.flairInstr(card.flair),
  tagList.length ? "【行为标签】" + tagList.join("、") : "",
  P.renderFields(card, P.LAYERS.speech, "", cutoff) ? "【说话方式】\n" + P.renderFields(card, P.LAYERS.speech, "", cutoff) : ""]
  .filter(Boolean).join("\n\n");
parts.charPers = sub(pers);
parts.scenario = sub(card.scenario ? "【背景】\n世界设定：" + String(card.scenario).trim() : bible.bg);
parts.examples = sub(sealCitationText(P.buildExamples(card, cn, 600), cutoff));
/* cardPilot/skillPilot：ST 分支也走短卡，避免只改经典路径却让预设路径继续全量注入。 */
if(ctx && ctx.skillPilot){
  var __briefSegs = cardBriefSegs(card, trav, cutoff).map(function(x){ return String((x && x.text) || ""); }).filter(Boolean).join("\n\n");
  parts.charDesc = sub(["「玩家角色」玩家扮演「" + cn + "」；玩家本人，与叙事中的「你」是同一个人，不是另一个出场角色；以下人设均指此一人。",
    parts.persona, bible.bg, __briefSegs].filter(Boolean).join("\n\n"));
  parts.charPers = sub([soulNarratorInstr(trav)].filter(Boolean).join("\n\n"));
  parts.scenario = "";
  parts.examples = "";
}
}else{
parts.charDesc = [bible.bg, identityBlock(trav)].filter(Boolean).join("\n\n");
parts.scenario = bible.bg;
/* 魂穿明确切换叙事焦点：玩家即被附身角色；肉身/路人仍用通用玩家边界。 */
parts.charPers = trav.mode === "soul" ? soulNarratorInstr(trav) : TRAV_NARRATOR_INSTR;
}
parts.lore = (loreRes && loreRes.text) || "";
/* P0-1: 经典路径由 segs 注入的三段（世界状态 pri 8 / 在场 pri 10 / 记忆 pri 20），
 * ST 分支此前完全绕过 segs，切预设即当轮失忆。这里折进 parts，由 assemble 前
 * 合成的 travState/travCast/travMemory marker 落位，位置与经典序一致。 */
if(st){
  parts.travState = "「当前世界状态」" + stateLine(st) +
    (st.progress ? "\n剧情进度：" + st.progress : "") +
    ((st.items && st.items.length) ? "\n随身物品：" + st.items.join("、") : "");
}
parts.travMemory = (ctx && ctx.memory) ? "「长期记忆」\n" + ctx.memory : "";
var castQuery = (ctx && ctx.history || []).slice(-6).map(function(m){ return m.content || ""; }).join(" ");
var castText = castBriefs(trav, castQuery);
try{ applyStageStateEffects(trav); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
var __rtText = runtimeStateText(csTravId(trav));
parts.travCast = castText ? "「在场人物」\\n「本场人物事实包（核心常驻，细节按场景召回）」\\n" + castText : "";
if(__rtText) parts.travCast += (parts.travCast ? "\\n\\n" : "") + __rtText;
if(ctx && ctx.skillCatalog) parts.travCast += (parts.travCast ? "\n\n" : "") + String(ctx.skillCatalog);
return parts;
}

/* ================= P1 事实包/边界辅助 ================= */
function fieldText(v){
  if(v == null) return "";
  if(typeof v === "string") return v.replace(/\s+/g, " ").trim();
  if(Array.isArray(v)) return v.map(fieldText).filter(Boolean).join("；");
  if(typeof v === "object"){
    if(Array.isArray(v.items)) return v.items.map(fieldText).filter(Boolean).join("；");
    if(typeof v.v === "string") return v.v.trim();
  }
  return "";
}
/* 异世界来源角色卡：优先 RP.findCard，其次 __DATA__.rp_cards，再卡片导入 */
function srcCard(trav){
  try{
    if(!trav) return null;
    var name = trav.srcName || trav.charName || "";
    if(trav.srcKind === "char" && trav.srcId){
      if(typeof RP !== "undefined" && RP.findCard){
        var c = RP.findCard(trav.srcId, name);
        if(c) return c;
      }
      var cards = ((window.__DATA__ || {}).rp_cards || {})[trav.srcId] || [];
      for(var i = 0; i < cards.length; i++) if(cards[i] && cards[i].name === name) return cards[i];
      if(typeof RP_CARDIMPORT !== "undefined" && RP_CARDIMPORT.findById){
        var cc = RP_CARDIMPORT.findById(trav.srcId);
        if(cc) return cc;
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
/* 来源角色事实包（IS-1）：身份/能力/记忆/时间点/标志物/关系。
 * 刻意不取 life_timeline/arc_*（含终局剧透与 chunk id）。 */
function sourceFactPack(trav){
  var card = srcCard(trav);
  if(!card) return "";
  var f = card.fields || {};
  var name = card.name || trav.srcName || trav.charName || "";
  var lines = ["来源角色：" + name + "（原世界人物卡事实包）"];
  function add(label, key, max){
    var t = fieldText(f[key]);
    if(!t) return;
    if(max && t.length > max) t = t.slice(0, max) + "…";
    lines.push(label + "：" + t);
  }
  add("身份", "core_identity", 160);
  add("定位", "story_role", 160);
  add("出身/归属", "faction_position", 120);
  add("性格", "core_traits", 160);
  add("能力/特长", "strengths", 160);
  add("弱项", "weaknesses", 120);
  add("说话方式", "speech_style", 120);
  add("原世界记忆与经历", "life_experience", 300);
  add("原世界时间点", "timeline_stage", 120);
  if(!fieldText(f.timeline_stage)) add("原世界时间点", "age_stage", 120);
  add("随身/标志物", "signature_items", 200);
  add("关键关系", "key_bonds", 200);
  return lines.join("\n");
}
function worldcardFor(worldId){
  try{
    if(!worldId) return null;
    if(typeof getWorldcard === "function"){
      var w = getWorldcard(worldId);
      if(w) return w;
    }
    if(window && window["__WORLDCARD_" + worldId]) return window["__WORLDCARD_" + worldId];
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
}
/* 目标世界阶段锚（IS-3）：只注入当前阶段与跨阶段硬约束，后续阶段资料封存。
 * 未显式选幕时以第一幕为默认时间锚，防止把早期在世人物与后期事件拼合。 */
function worldPhaseBlock(trav){
  if(!trav) return "";
  var wid = trav.worldId || trav.dstId || "";
  var wc = worldcardFor(wid);
  var dd = (wc && wc.directorDefinitions && wc.directorDefinitions[0]) || null;
  var stages = (dd && dd.stages) || [];
  var lines = ["「目标世界阶段」"];
  if(stages.length){
    lines.push("时间锚：以第一幕《" + (stages[0].title || stages[0].id || "") + "》为默认阶段（玩家未明确指定时代时，所有人物与事件都停在该阶段）；同一段叙事只能处于一个阶段，不得把不同阶段的人物状态与事件拼合。");
    if(stages[0].description) lines.push("第一幕背景：" + String(stages[0].description).slice(0, 180));
  } else {
    lines.push("同一段叙事只能处于一个前后一致的阶段；不得把早期人物状态与后期事件并置，不得把不同阶段的人物状态与事件拼合。");
  }
  /* 目标世界人物卡的时间点属于全书资料，不能以“仅供校验”的文字形式送入模型。 */
  lines.push("目标世界人物的阶段资料已封存；除当前场景明确提供的事实外，不得预知其后续状态。");
  lines.push("阶段硬约束：已故人物不得复活或继续任职；不得把不同阶段的人物状态与事件拼合。具体后续阶段与身故信息已封存，正文只能依据当前阶段与玩家输入推进。");
  return lines.join("\n");
}
/* 确定性「替玩家行动/说话」检测（供开场/回复兜底；与 RP_OOC 同口径） */
var PLAYER_ACTION_RE = /你(?:(?:轻轻|慢慢|缓缓|微微|默默|悄然|连忙|急忙|赶紧|顺手|随手|忽然|突然|不禁|忍不住|方才|刚才|刚|正欲|想要|欲|便|就|也|又|却|正|已|早|才|仍|还|先|忙|终于){0,3}|在[^，。！？\n]{0,6})?(?:把[^，。！？\n]{0,10}(?:放下|搁下|放在|拿起|端起|收好|搁|放)|站(?:在|着|立|起)?|坐(?:在|着|下)?|立(?:在|着)?|起身|起来|走(?:到|进|出|向|开|过|去)?|来(?:到)?|去|行至|随|跟着|陪|领|带|抬|伸|推|拉|转|回|点|摇|皱|叹|笑|说|道|问|答|喊|叫|望|看(?!见|清)|听(?!见)|闻(?!到)|摸|拿|放|搁|收|抽|缩|迈|进|退|跪|拜|拱|作揖|掏|取|裹|披|穿|脱|拢|拂|拍|敲|叩|刮|铺|蹲|躺|趴|靠|倚|扶|握|攥|扯|拽|关|合|翻|读|写|吃|喝|咽|咬|尝|睡|醒|睁|闭|脸色|面色|神色|心里|心中|想|觉得|只觉|感到|知道|明白|记得|决定|打算|吩咐|命|目送|打量|端详|察觉|沉默|开口|盯|回答|答应|拒绝|应|撑|提|端|捧|举|递|接|捡|拾|解|系|挥|打|杀|拔|砍|掷|冲|挡|拦|抱|牵|捏|按|压|探|藏|躲|闪|迎|送|追|逃|停|候|等|被)/;
function hasPlayerAction(text, opts){
  var t = String(text || "");
  try{
    if(typeof RP_OOC !== "undefined" && RP_OOC.check){
      var h = RP_OOC.check(t, "", null);
      if(h && h.id === "user-action") return true;
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var nar = t.replace(/“[^”]*”/g, "").replace(/‘[^’]*’/g, "").replace(/「[^」]*」/g, "")
    .replace(/『[^』]*』/g, "").replace(/《[^》]*》/g, "").replace(/"[^"]*"/g, "")
    .replace(/'[^']*'/g, "").replace(/[“「『][^”」』\n]*$/g, "");
  /* 开场白的站位/感官描述（“你身在卧室/你听见厨房的水声/你面前是走廊”）
   * 不该触发“替玩家行动”重写；动作/决定/台词仍由下面的 PLAYER_ACTION_RE 拦。 */
  if(opts && opts.opening){
    /* 开场白只拦“明确的玩家动作/决定/台词”，位置/感官/环境描写放行，
     * 避免生成正常开场后又被重写一遍（15 秒变 6 秒）。 */
    var OPENING_ACTION_RE = /你[^，。！？\n]{0,8}(?:起身|站起|站了|走进|走出|走回|走向|走到|推开|拉开|关上|打开|拿起|放下|搁下|端起|收好|掏出|取出|摸|摸出|摸了摸|递过|接过|伸手|握住|攥住|扯住|转身|回头|抬头|低头|点头|摇头|皱眉|叹气|开口|说道|问道|回答|答应|拒绝|决定|打算|坐下|躺下|躺在床上|靠在|倚在|迈步|移动|跪下|喊|叫|笑|哭)/;
    return OPENING_ACTION_RE.test(nar);
  }
  return PLAYER_ACTION_RE.test(nar);
}
/* 预写分幕开场若以第二人称代写某个原著角色，改成第三人称场景背景 + 旅人处境 */
function stripSceneMeta(t){
  var s = String(t || "");
  s = s.replace(/<scene_notes>[\s\S]*?(?:<\/scene_notes>|\n\s*\n|$)/gi, "");
  s = s.replace(/<\/?scene_notes>/gi, "");
  /* 开场只要正文：剥掉模型照抄协议输出的隐藏块/注释（plbranch/plknow/plact） */
  s = s.replace(/<!--[\s\S]*?-->/g, "");
  s = s.replace(/<pl(?:branch|know|act)>[\s\S]*?<\/pl(?:branch|know|act)>/gi, "");
  s = s.replace(/^\s*(?:>\s*)?\[quick\][^\n]*\n?/gm, "");
  return s.replace(/^\s+/, "").replace(/\s+$/, "");
}
function sanitizePlotlineOpening(trav, op, brief){
  var raw = stripSceneMeta((op && op.text) || "");
  if(!raw) return raw;
  if(!hasPlayerAction(raw)) return raw;
  var actor = "";
  try{
    if(op && op.actor) actor = String(op.actor);
    else if(brief && brief.actors && brief.actors.length === 1) actor = brief.actors[0];
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  var who = actor || "那位书中人";
  var converted = raw.replace(/你们/g, "他们").replace(/你/g, who);
  var plIdt = trav && trav.identityId ? getIdentity(trav.identityId) : null;
  var plWho = (plIdt && plIdt.name) ? String(plIdt.name).trim() : "";
  var idTxt = plWho ? ("「" + plWho + "」（旅人）") : "「旅人」";
  return "【本幕开场（原著既有场景，作为背景）】\n" + converted +
    "\n【玩家身份】玩家是初入此世的" + idTxt + "，不是上述场景中的" + who +
    "，也不是书中任何既有角色；玩家可以身处其中旁观、介入或离开。旁白只写环境与他人，绝不替玩家行动、说话或做决定。";
}
/* 魂穿主角的硬身份摘要：给「身份块」和 ST persona 槽位各一份，
 * 避免全局人设留空时模型只能靠名字猜性别（男主被当成女的）。 */
function soulPlayerBrief(trav){
  try{
    var c = soulCard(trav);
    if(!c) return "";
    var f = c.fields || {};
    var bits = [];
    var g = fieldText(f.gender); if(g) bits.push("性别：" + g);
    var age = fieldText(f.age_stage) || fieldText(f.age); if(age) bits.push("年龄：" + age);
    var id = fieldText(f.core_identity); if(id) bits.push("身份：" + id);
    var look = fieldText(f.appearance_feature); if(look) bits.push("外貌：" + look);
    return bits.join("；");
  }catch(e){ return ""; }
}
function identityBlock(trav){
if(trav.mode === "soul"){
/* 魂穿: 人设字段由 cardFullSegs 全量注入, 这里只保留身份/守则/处境框架, 不再重复渲染字段 */
var situation = trav.anchorTitle || "故事开端";
/* 时间线/地点/事件三选：拼入开局设定 */
var entryParts = [];
if(typeof trav.entryChapter === "number" && trav.entryChapter >= 0){
  try{
    var run = ((window.__DATA__||{}).runs||{})[trav.worldId] || {};
    var secs = run.sections || [];
    var st = (secs[trav.entryChapter] && secs[trav.entryChapter].title) || "";
    entryParts.push("时间：第" + (trav.entryChapter+1) + "章" + (st ? "《"+st+"》" : "") + "（你只知道该章及之前的事）");
  }catch(e){ entryParts.push("时间：第" + (trav.entryChapter+1) + "章"); }
}
if(trav.entryPlace) entryParts.push("地点：" + trav.entryPlace);
if(trav.entryEvent) entryParts.push("事件：" + trav.entryEvent);
if(entryParts.length) situation += "\n【开局设定】" + entryParts.join("；");
var __sb = soulPlayerBrief(trav);
return "「玩家扮演的角色」玩家扮演的是「" + trav.charName + "」——玩家本人就是 TA，不是旁观者或另一个来客；下文关于" + trav.charName + "的一切人设描述都指玩家本人这一个角色。\n" +
(__sb ? "「玩家本人性别/身份」" + trav.charName + "：" + __sb + "；以上性别、年龄、身份是硬设定，不得改写，也不得把玩家另写成女性或其他角色。\n" : "") +
"守则：玩家能做的只有" + trav.charName + "能做的，能知道的只有" + trav.charName +
"知道的；言行举止必须符合 TA 的性格、身份与时代，绝不跳出角色；不得把" + trav.charName + "写成与「你」并存的另一个角色/第三方。\n" +
"「当前处境」" + situation;
}
if(trav.mode === "plotline"){
var plSit = trav.anchorTitle || "故事开端";
var plIdt = trav.identityId ? getIdentity(trav.identityId) : null;
if(plIdt){
var plWho = plIdt.name || "旅人";
var plLines = [];
if(plIdt.modern) plLines.push("（现代人直穿：带着现代知识与记忆，身体是自己）");
[["姓名", plWho], ["性别", plIdt.gender], ["年龄", plIdt.age], ["相貌", plIdt.looks],
["出身", plIdt.origin], ["性格", plIdt.traits], ["特长", plIdt.talent]
].forEach(function(p){ if(p[1]) plLines.push(p[0] + "：" + p[1]);});
plLines.push("当前处境：" + (plIdt.situation || plSit));
var plItems = (Array.isArray(plIdt.items) ? plIdt.items : []).map(function(it){
  if(typeof it === "string") return it.trim();
  return (it && typeof it === "object") ? String(it.name || "").trim() : "";
}).filter(Boolean);
if(plItems.length) plLines.push("携带物：" + plItems.join("、"));
var plHooks = Array.isArray(plIdt.hooks) ? plIdt.hooks : (plIdt.hooks ? [plIdt.hooks] : []);
plHooks = plHooks.map(function(h){ return String(h == null ? "" : h).trim(); }).filter(Boolean);
if(plHooks.length) plLines.push("关系钩子：" + plHooks.join("；"));
return "「你的身份」你是玩家本人，以「" + plWho + "」的旅人身份活在书中世界：\n" +
plLines.join("\n") + "\n" +
"身份边界：你不是原著既有角色，不得被当成或写成任何原著角色；书中人物各有其名与人生，他们不是“你”。\n" +
"守则：你的言行举止必须符合这个旅人身份的见识与能力；" +
(plIdt.modern ? "现代知识是你的秘密，谨慎使用，别轻易暴露。" : "不要带入现代知识。") +
"你的动作、言语、选择与内心完全由玩家输入决定。\n" + plotPerspectiveRule();
}
return "「你的身份」你是玩家本人，以「旅人」的身份活在书中世界：\n" +
"身份：旅人——你是初入此世的玩家本人，不是书中任何既有角色；书中人物各有其名与人生，他们不是“你”，不得把玩家当成或写成任何原著角色。\n" +
"当前处境：" + plSit + "\n" +
"守则：你的言行举止必须符合一个旅人的见识与能力；不要带入现代知识。你的动作、言语、选择与内心完全由玩家输入决定。\n" + plotPerspectiveRule();
}
if(trav.mode === "isekai"){
var srcName = trav.srcName || trav.charName || "原角色";
var pack = sourceFactPack(trav);
var phase = worldPhaseBlock(trav);
var fusionLine = trav.fusion === "reborn"
  ? "转生：AI 在目标世界为你安排一个合理的新身份（出身、年龄、处境自洽），你保留原世界的性格与记忆；言行举止必须符合新身份的见识与能力。"
  : "异乡人：你完整保留原来的身份、记忆与能力；目标世界的人视你为来历不明的异人，按该世界的逻辑对你做出真实反应。";
return "「你的身份」你是玩家本人，正在扮演穿越到异世界的「" + srcName + "」。\n" +
"融合方式：" + fusionLine + "\n" +
(pack ? pack + "\n" : "（未找到来源人物卡：以玩家输入与常识为准，不得编造原角色专属记忆或物品）\n") +
(phase ? phase + "\n" : "") +
"守则：你的动作、言语、选择与内心完全由玩家输入决定；能力与记忆以来源人物卡为限，不得凭空拥有未列出的物品或能力；不要带入现代知识。";
}
var idt = getIdentity(trav.identityId) || {};
var lines = [];
[["姓名", idt.name], ["性别", idt.gender], ["年龄", idt.age], ["容貌", idt.looks],
["出身", idt.origin], ["性格", idt.traits], ["特长", idt.talent]
].forEach(function(p){ if(p[1]) lines.push(p[0] + "：" + p[1]);});
if(idt.modern) lines.unshift("（现代人直穿：带着现代知识与记忆，身体是自己）");
var idHooks = Array.isArray(idt.hooks) ? idt.hooks : (idt.hooks ? [idt.hooks] : []);
if(idHooks.length) lines.push("关系钩子：" + idHooks.join("；"));
if(idt.situation) lines.push("当前处境：" + idt.situation);
return "「你的身份」你是玩家本人，以以下身份活在书中世界：\n" + lines.join("\n") +
"\n守则：你的言行举止必须符合这个身份的见识与能力；" +
(idt.modern? "现代知识是你的秘密，谨慎使用，别轻易暴露。": "不要带入现代知识。");
}
/* 2026-12-15 魂穿归属守卫 (所有剧本通用): 旁白把玩家充当的角色当成第三人称角色/
 * 第三方来写 (引号外套外出现角色本名) → 视为「玩家 + 角色」被读成两个人, 触发重写。
 * 台词(引号内)/选项卡/卡片 html 不算。 */
function soulSplitCheck(text, charName){
  if(!charName) return null;
  var t = String(text || "");
  t = t.replace(/请选择你的下一步行动[\s\S]*$/i, "").replace(/<small>[\s\S]*$/i, "")
       .replace(/\n<ws>[\s\S]*$/i, "");
  var narration = t;
  try{
    if(typeof RP_OOC !== "undefined" && RP_OOC.stripQuoted){
      narration = RP_OOC.stripSpeech ? RP_OOC.stripSpeech(RP_OOC.stripQuoted(t)) : RP_OOC.stripQuoted(t);
    }else{
      narration = t.replace(/[“「『《][\s\S]*?[”」』》]/g, "");
    }
  }catch(e){}
  if(narration.indexOf(charName) >= 0) return {id: "soul-split", reason: "旁白把角色写成第三人称（疑似玩家与角色被拆成两人）"};
  return null;
}
function castBriefs(trav, query){
var out = [], include = null, sceneQuery = String(query || "");
if(trav.plotrunId && typeof RP_PLOTRUN !== "undefined"){
try{
var st = RP_PLOTRUN.load(trav.plotrunId), node = st && RP_PLOTRUN.currentNode(st);
if(node){
  include = RP_PLOTRUN.actorsOf(st.runId, node.id) || [];
  sceneQuery += " " + [node.title, node.intent, (node.conditions || []).map(function(c){return c.description || c;}).join(" ")].join(" ");
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
if(trav.worldKind === "book" && typeof RP!== "undefined" && RP.findCard &&
typeof RP_GROUP!== "undefined"){
var cards = (window.__DATA__ && window.__DATA__.rp_cards || {})[trav.worldId] || [];
function mentioned(c){
  if(include) return include.indexOf(c.name) >= 0;
  if(!sceneQuery) return false;
  var names = [c.name].concat(c.aliases || []);
  return names.some(function(nm){
    nm = String(nm || "");
    return nm && (sceneQuery.indexOf(nm) >= 0 || (nm.length > 2 && sceneQuery.indexOf(nm.slice(1)) >= 0));
  });
}
cards.forEach(function(c){
if(trav.mode === "soul" && c.name === trav.charName) return;
if(!mentioned(c)) return;
var __cs = charStateOf(csTravId(trav), c.name);
if(__cs) c = applyCharState(c, __cs);
out.push(RP_GROUP.factPackage ? RP_GROUP.factPackage(c, sceneQuery, {maxDetails: 5}) : RP_GROUP.memberBrief(c));
});
} else if(trav.worldKind === "card" && typeof RP_CARDIMPORT!== "undefined"){
var card = RP_CARDIMPORT.findById(trav.worldId);
if(card && !(trav.mode === "soul")){
out.push(typeof RP_GROUP !== "undefined" && RP_GROUP.factPackage ? RP_GROUP.factPackage(card, sceneQuery, {maxDetails: 5})
  : card.name + "：" + String((card.fields || {}).core_identity || "").slice(0, 42));
}
}
return out.slice(0, 8).join("\n");
}
/* 场景连续性：从上一轮（当前 user 消息之前最近的 assistant）提取终场
 * 地点/在场人物/结尾动作，供下一轮 prompt 注入 + 生成后硬校验共用。 */
function _sceneOfMessage(m){
  if(!m || typeof m !== "object") return null;
  if(m.scene && typeof m.scene === "object") return m.scene;
  try{
    if(typeof parseSceneTail === "function"){
      var r = parseSceneTail(String(m.content || ""));
      if(r && r.card) return r.card;
    }
  }catch(e){}
  return null;
}
function _continuityPrevFromHistory(history){
  try{
    if(!Array.isArray(history) || !history.length) return null;
    var end = history.length;
    /* 若末尾是当前玩家的新输入，上一轮终场应看它之前 */
    for(var u = history.length - 1; u >= 0; u--){
      if(history[u] && history[u].role === "user"){ end = u; break; }
    }
    var lastA = null, place = "", present = [];
    for(var i = end - 1; i >= 0; i--){
      var m = history[i];
      if(!m || m.role !== "assistant") continue;
      if(!lastA) lastA = m;
      var sc = _sceneOfMessage(m);
      if(sc){
        if(!present.length && Array.isArray(sc.present) && sc.present.length) present = sc.present.map(function(x){ return String(x || "").trim(); }).filter(Boolean);
        if(!place && sc.place) place = String(sc.place || "").trim();
      }
      if(present.length && place) break;
    }
    if(!lastA) return null;
    var text = String(lastA.content || "");
    text = text.replace(/<small>[\s\S]*$/i, "").replace(/<ws>[\s\S]*$/i, "")
      .replace(/<scene>[\s\S]*?<\/scene>/gi, " ").replace(/<diary>[\s\S]*?<\/diary>/gi, " ")
      .replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]*>/g, " ")
      .replace(/\s+/g, " ").trim();
    var tail = text.slice(-220);
    if(!present.length && !place && !tail) return null;
    return {place: place, present: present, tail: tail};
  }catch(e){ return null; }
}
function continuityBriefForHistory(history){
  var c = _continuityPrevFromHistory(history);
  if(!c) return "";
  var lines = ["【上一轮终场状态（连续性硬核对）】"];
  if(c.place) lines.push("- 地点：" + c.place);
  if(c.present.length) lines.push("- 已在场：" + c.present.join("、"));
  if(c.tail) lines.push("- 上一轮结尾：" + c.tail);
  lines.push("- 同一角色上一轮已经在该地点/在场时，本轮不得再写成刚进门、刚从外面回来或再次入场；人物位置与时间只能从上一轮结尾向前推进。除非上一轮结尾明确写了 TA 离开，或本轮明确写出时间跳跃/换场，否则不得让已在场角色重复登场。");
  return lines.join("\n");
}
/* 生成后硬校验：上轮已在场的角色，本轮正文若又写「提桶进门/刚回来/再次入场」、
 * 且没有时间跳跃或上一轮离开的明确依据，返回命中项（供 sendTraverse 重写一次）。 */
function sceneContinuityCheck(prev, reply){
  try{
    if(!prev || !Array.isArray(prev.present) || !prev.present.length) return null;
    var text = String(reply || "");
    text = text.replace(/<small>[\s\S]*$/i, "").replace(/<ws>[\s\S]*$/i, "")
      .replace(/<!--[\s\S]*?-->/g, " ").replace(/<[^>]*>/g, " ");
    /* 引号内是台词，允许回忆/转述；只看旁白 */
    var narr = text.replace(/[“「『][^”」』]*[”」』]/g, " ");
    if(/(?:第二天|次日|翌日|几天后|数日后|一周后|半个月后|一个月后|过了[一二两三四五六七八九十数几]{0,3}(?:天|日|周|个月|年)|时间一晃|时光飞逝)/.test(narr)) return null;
    var reentry = /(?:提(?:着|桶|筐|篮)?[^。！？]{0,6}(?:进|回)|拎[^。！？]{0,6}(?:进|回)|推门|推开了?门|开门|拉开.{0,4}门|走进|走了进来|跨进|踏入|迈进|进了?家门?|进门|回到家|回到家里|回来了?|刚回来|刚从外面|从外面.{0,6}(?:进|回))/;
    var leaveRe = /(?:离开|出门|出去|走了|不在家|不在屋|下楼去|回单位|下地|外出|送出门|送到门外)/;
    for(var i = 0; i < prev.present.length; i++){
      var nm = String(prev.present[i] || "").trim();
      if(!nm) continue;
      var nmPat = nm.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      var nearRe = new RegExp(nmPat + "[^。！？]{0,10}" + reentry.source + "|" + reentry.source + "[^。！？]{0,12}" + nmPat);
      if(!nearRe.test(narr)) continue;
      /* 上一轮结尾若明确写 TA 离开，本轮回来不算穿帮 */
      var tail = String(prev.tail || "");
      var leftRe = new RegExp(nmPat + "[^。！？]{0,12}" + leaveRe.source + "|" + leaveRe.source + "[^。！？]{0,10}" + nmPat);
      if(tail && leftRe.test(tail)) continue;
      return {id:"scene-reentry", name:nm, reason:"上一轮已在场/在家的「" + nm + "」本轮又被写成刚进门/刚回来/再次入场"};
    }
    return null;
  }catch(e){ return null; }
}
function postInstructions(trav){
var except = trav.mode === "soul"? "（除玩家扮演的" + trav.charName + "之外）": "";
var s = "「穿越规则」\n" +
"1. 你是世界引擎：扮演旁白、环境与 NPC" + except + "，推动剧情向前。\n" +
"2. 玩家行动铁律：不写玩家的身体动作（如点头、伸手、转身、抬手、抽回、拱手、摸钱、裹衣、接过东西）、心理活动、想法与感受；不替玩家做决定或回答 NPC 的问题；玩家没说的话一个字都不补。【挨打例外｜覆盖以上禁令】NPC 被激怒时可动手（掌掴、推搡、揪拽、敲打、泼酒、关门赶人），可写玩家被击中后的客观身体反应（脸颊泛红、踉跄、跌坐、疼、嘴角渗血），但不替玩家还手或回嘴。玩家只说出打算/意愿时，不得替玩家执行成既成动作、消费、移动或决定；玩家没声明的购买、吃喝、花费不得写成已发生；不写“你便…”“你于是…”“你顺手…”式代演。\n" +
(trav.mode === "soul" ? "魂穿边界：玩家就是" + trav.charName + "；旁白只写环境和其他人物，绝不复述/代写该角色的动作、心理、决定或台词。\n" : "\n") +
"3. 世界按原著/卡片设定的逻辑对玩家的身份做出真实反应；NPC 不知道自己是 NPC。\n" +
"4. 状态变化时，在回复末尾另起一行输出 <ws>JSON</ws>，形如 <ws>{\"date\":\"<承接当前日期>\",\"loc\":\"<承接当前地点>\",\"favor\":{\"<人物名>\":5},\"addItems\":[\"<本轮实际获得的物品>\"],\"progress\":\"<一句话进度>\"}</ws>；无变化不输出，不写进正文。时间、地点、季节、年号以「当前世界状态」和本幕时空锚为准，不得照抄示例，不得自造时空。favor 写 0-100 绝对值，系统按裁定限幅，不用它宣称关系突变。\n" +
"5. 库存与资源铁律：不凭空给玩家生成银钱、元宝、财物、诗稿、药物、食物、住处等物品或资源；玩家物品只以「当前世界状态」的随身物品（及身份卡携带物）为限；不得把他人信物/标志物写成玩家所有；只有本轮明确发生递赠、拾取等事件才可声称获得，并同时写进 <ws> addItems。\n";
if(trav.oocRemind){
s += "6. 若玩家的言行明显不符合其身份/时代（如古人谈论手机），在回复末尾另起一行输出「OOC提醒」+一句话轻轻点醒，不要说教；若无则不输出。\n";
}
s += (trav.oocRemind ? "7." : "6.") + " 回复像小说一样简洁自然，保持剧情张力。";
if(trav.mode === "plotline"){
var plPostIdt = trav.identityId ? getIdentity(trav.identityId) : null;
if(plPostIdt){
var plPostName = plPostIdt.name ? "「" + plPostIdt.name + "」的" : "";
s += "\n【走原著线身份约束】玩家是外来的" + plPostName + "旅人，不是原著中任何既有角色；不得把玩家当成/写成原著角色（如把玩家当成王熙凤等），不得替玩家行动、说话或做决定。";
}else{
s += "\n【走原著线身份约束】玩家是「旅人」，不是原著中任何既有角色；不得把玩家当成/写成原著角色（如把玩家当成王熙凤等），不得替玩家行动、说话或做决定。";
}
s += "\n" + plotPerspectiveRule();
}
if(trav.mode === "isekai"){
s += "\n【异世界阶段约束】严格遵守「你的身份」中的「目标世界阶段」与来源人物卡：同一段叙事只处在一个阶段，已故人物不得复活或任职，不得把早期人物状态与后期事件（排座次、招安等）并置。";
}
s += "\n【场景连续性铁律】接着上一轮最后动作、人物位置与时间往下写；已在家/在屋内/已进门者不得再写成刚进门或再次入场（除非上轮明确离开，或本轮明确换场）；不能回跳或让同一角色重复登场。";
s += "\n【专名不漂移铁律】只用当前作品、当前场景、当前人物卡已有的专名；预设、模板、格式示例、状态块示例、前文测试残留里的其他作品专名都只是格式占位，绝不写进正文或状态块；不确定就当沿用上轮地点或省略，不照抄示例。";
return s;
}
/* 主入口：返回 {messages, stats, preview}。ctx: {history, memory, worldbook, persona(忽略)} */
function buildMessages(trav, ctx, budget){
ctx = ctx || {}; budget = budget || {};
var P = (typeof RP_PROMPT!== "undefined")? RP_PROMPT: null;
var est = P? P.estTokens: function(s){ return String(s || "").length;};
var maxCtx = budget.maxContext || 8192;
var avail = Math.max(1024, maxCtx - (budget.response || 512) - (budget.priming || 200));
/* ST 预设: budget.stPreset 为解析后的预设对象时走预设顺序组装 (与单聊同一套) */
var stP = (budget && budget.stPreset && Array.isArray(budget.stPreset.prompts) &&
  typeof RP_PRESET!== "undefined") ? budget.stPreset : null;

/* 用户自由行动可能已经跑到当前节点后面：发送前按最后一句用户输入同步本幕节点，
 * 防止 prompt 仍用旧节点的标题/动机/在场人物。 */
try{
  var __lastU = "";
  var __h = ctx.history || [];
  for(var __i = __h.length - 1; __i >= 0; __i--){
    if(__h[__i] && __h[__i].role === "user"){ __lastU = String(__h[__i].content || "").trim(); break; }
  }
  if(__lastU && trav && trav.plotrunId && typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && RP_PLOTRUN.syncNodeToText){
    var __pst = RP_PLOTRUN.load(trav.plotrunId);
    if(__pst) RP_PLOTRUN.syncNodeToText(__pst, __lastU);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
var cutoff = chapterCutoffFor(trav, ctx);
var bible = buildWorldBible(trav.worldKind, trav.worldId, cutoff, trav);
  /* P1: 剧本包知识元数据（如《网调》身份揭示）统一按当前幕过滤 prompt 素材。 */
  var __kg = null;
  try{ if(typeof RP_KNOWLEDGE !== "undefined" && RP_KNOWLEDGE) __kg = RP_KNOWLEDGE.contextForTrav(trav); }catch(e){ __kg = null; }
var st = getState(trav.id);
var recentText = (ctx.history || []).slice(-4).map(function(m){ return m.content;}).join("\n");

/* 预设按需召回（实验，默认关）：与单聊同口径，按本轮文本/成人场景选择预设块。 */
try{
var __ppOn = (budget && typeof budget.presetPilot === "boolean") ? budget.presetPilot
  : (typeof getRpCfg === "function" && getRpCfg().presetPilot === true);
if(__ppOn && stP && typeof RP_PRESET.pilotPreset === "function")
  stP = RP_PRESET.pilotPreset(stP, {text: recentText, adult: !!(ctx.adultCore || budget.adultCore)});
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

var segs = []; // {text, pri}
function add(text, pri){ if(text) segs.push({text: text, pri: pri});}
add("「世界」" + bible.name + "\n" + bible.bg, 5);
add(identityBlock(trav), 6);
add(trav.mode === "soul" ? soulNarratorInstr(trav) : TRAV_NARRATOR_INSTR, 6.5);
var castQuery = (ctx.history || []).slice(-6).map(function(m){ return m.content || ""; }).join(" ") +
  " " + [trav.anchorTitle, trav.entryPlace, trav.entryEvent].filter(Boolean).join(" ");
var cast = castBriefs(trav, castQuery);
  if(__kg){ try{ cast = __kg.mask(cast || ""); }catch(e){} }
add(cast? "「在场人物」\n「本场人物事实包（核心常驻，细节按场景召回）」\n" + cast: "", 10);
  var __mem = ctx.memory || "";
  if(__kg && __mem){ try{ __mem = __kg.mask(__mem); }catch(e){} }
add(__mem? "「长期记忆」\n" + __mem: "", 20);
var wb = (bible.loreEntries || []).concat(sealLoreEntries(ctx.worldbook || [], cutoff));
  if(ctx.lazyWorldbook) wb = []; /* 成人续写工具模式：世界书改由 search_worldbook 按需取 */
  if(__kg){ try{ wb = __kg.filter(wb); }catch(e){} }
// 去重: 同一 title+content 只保留一条 (防调用方把 run.worldbook 又传一遍)
var seen = {}, wb2 = [];
wb.forEach(function(e){
var k = (e && (e.title || "") + "￨" + (e.content || e.rules || "")).slice(0, 200);
if(!seen[k]){ seen[k] = 1; wb2.push(e); }
});
wb = wb2;
/* 成人核心已注入时，跳过与 PURGE_CORE 重复的成人节奏世界书，避免双份规则占上下文。 */
if(ctx.adultCore){
  wb = wb.filter(function(e){
    var t = String((e && (e.title || e.comment || e.name)) || "");
    return !/成年向节奏|拉扯与亲密/.test(t);
  });
}
var loreRes = (P && wb.length) ? P.buildLore((P.loreForKnower ? P.loreForKnower(wb, trav.charName) : wb), recentText, Math.min(2200, Math.floor(avail * 0.15))) : null;
if(loreRes && loreRes.text) add("「世界书」\n" + loreRes.text, 70);
if(ctx.distill) add("「蒸馏资料 · 按需检索」\n" + String(ctx.distill), 72);
var stTxt = "「当前世界状态」" + stateLine(st) +
(st.progress? "\n剧情进度：" + st.progress: "") +
(st.items.length? "\n随身物品：" + st.items.join("、"): "");
add(stTxt, 8);
/* 角色卡全字段: 魂穿卡片世界时全量注入 (system_prompt/人设/标签/文风/示例/背景)。
 * 卡先经人生阶段解析 (overrides 已覆盖 fields); 阶段段 pri 6.8 贴在说话方式
 * 之前, 与单聊经典序 stage→speech 的相对位置一致。 */
var stg = travStageFor(trav, ctx);
var tcard = stg.card;
  if(__kg && tcard){ try{ tcard = __kg.filter(tcard); }catch(e){} }
if(trav.mode === "soul") add("「玩家角色」以下【核心人设】【外貌与举止】【人物背景】等第三人称描述，全都指玩家本人扮演的「" + (trav.charName || "") + "」，与叙事中的「你」是同一个人；不是另一个出场人物，不得与「你」并存成两个主体。", 3.8);
if(ctx.skillCatalog) add(String(ctx.skillCatalog), 3.9);
if(ctx.skillPilot) cardBriefSegs(tcard, trav, cutoff).forEach(function(sg){ segs.push(sg); });
else cardFullSegs(tcard, trav, cutoff, ctx.includeBackground !== false).forEach(function(sg){ segs.push(sg); });
if(stg.text) add(stg.text, 6.8);

/* 历史截取 (经典与预设两条路径共用) */
function takeHistory(src, left){
var hist = [], hUsed = 0, hDropped = 0;
for(var j = src.length - 1; j >= 0; j--){
var m = src[j], mt = est(m.content) + 6;
if(hUsed + mt > left){ hDropped = j + 1; break;}
hist.unshift({role: m.role, content: m.content});
hUsed += mt;
}
return {hist: hist, hUsed: hUsed, hDropped: hDropped};
}
function travPost(extra){
var post = postInstructions(trav);
var __cont = continuityBriefForHistory(ctx && ctx.history);
if(__cont) post += "\n\n" + __cont;
/* P0 卡兼容: 卡片 post_history_instructions 拼到 post-history 位置 (ST 语义) */
if(tcard && tcard.postHistoryInstructions) post += "\n" + String(tcard.postHistoryInstructions).trim();
if(extra) post += "\n\n" + extra;
return post;
}
var branchTxt = branchPromptFor(trav);
try{
  var __knowTxt = plotKnowPromptFor(trav);
  if(__knowTxt) branchTxt = (branchTxt ? branchTxt + "\n" : "") + __knowTxt;
  var __actTxt = plotActPromptFor(trav);
  if(__actTxt) branchTxt = (branchTxt ? branchTxt + "\n" : "") + __actTxt;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }

if(stP){
/* ---- ST 预设组装 ---- */
var parts = travParts(trav, bible, loreRes, stg, st, Object.assign({}, ctx, {memory: __mem}));
var pList = (typeof RP_PRESET!== "undefined" && RP_PRESET.effectivePrompts)
  ? RP_PRESET.effectivePrompts(stP) : stP.prompts.slice();
/* P0-1: 合成 marker 补回三段（与 prompt.js 对 sysprompt/flair 的合成同法）。
 * 标准 ST 预设没有世界状态/长期记忆/在场人物槽位；按经典序 pri 8→10→20
 * 的顺序挂在 charDescription/charPersonality 之后。charPersonality 缺失时
 * 也合成一个，保证叙事者人称约定不因第三方预设缺段而丢。 */
if(parts.charPers && !stHasMarker(pList, ["charPersonality"])){
  var _cpAt = stMarkerIndex(pList, ["charDescription"]);
  pList.splice(_cpAt >= 0 ? _cpAt + 1 : 0, 0, stMarker("叙事者人称约定", "charPersonality"));
}
var _synAt = stMarkerIndex(pList, ["charPersonality"]);
if(_synAt < 0) _synAt = stMarkerIndex(pList, ["charDescription"]);
_synAt = _synAt >= 0 ? _synAt + 1 : 0;
[["世界状态", "travState", parts.travState],
 ["在场人物", "travCast", parts.travCast],
 ["长期记忆", "travMemory", parts.travMemory]].forEach(function(x){
  if(x[2] && !stHasMarker(pList, [x[1]])) pList.splice(_synAt++, 0, stMarker(x[0], x[1]));
});
/* 2026-12-12 P0: worldInfoBefore 接线（与 prompt.js 单聊 ST 分支同口径）。
 * travParts 此前把世界书默认段只放进 parts.lore（worldInfoAfter），
 * parts.loreBefore 恒空——预设里的 worldInfoBefore marker 永远注入不到东西。
 * 有 before 槽就落 before；只有 after 时回落 after（向后兼容）；两个都没有
 * 时合成 worldInfoBefore，世界书不得静默丢失。只注入一次，避免重复。 */
if(parts.lore){
  if(stHasMarker(pList, ["worldInfoBefore"])){
    parts.loreBefore = parts.lore; parts.lore = "";
  }else if(!stHasMarker(pList, ["worldInfoAfter"])){
    var _wbAt = stMarkerIndex(pList, ["charPersonality"]);
    if(_wbAt < 0) _wbAt = stMarkerIndex(pList, ["charDescription"]);
    if(_wbAt >= 0) _wbAt += 1;
    else {
      _wbAt = stMarkerIndex(pList, ["chatHistory"]);
      if(_wbAt < 0) _wbAt = pList.length;
    }
    pList.splice(_wbAt, 0, stMarker("世界书(前)", "worldInfoBefore"));
    parts.loreBefore = parts.lore; parts.lore = "";
  }
}
var pUsed = RP_PRESET.sysTokens({prompts: pList}, parts);
var guard = 0;
while(pUsed > avail && guard++ < 200){
var di = -1;
for(var qi = 0; qi < pList.length; qi++)
if(!pList[qi].marker && pList[qi].role === "system" && pList[qi].injection_position !== "chat"){ di = qi; break; }
if(di < 0) break;
pList.splice(di, 1);
pUsed = RP_PRESET.sysTokens({prompts: pList}, parts);
}
/* ST 预设条目删完仍超预算时，继续裁剪 App parts；保留身份/核心段在前，
 * 先缩世界书、长期记忆和在场人物，避免 ST parts 绕过预算直接整段超发。 */
if(pUsed > avail && P && typeof P.clipTokens === "function"){
var trimParts = ["lore", "travMemory", "travCast", "travState", "scenario", "examples", "charPers", "charDesc"];
for(var tpi = 0; tpi < trimParts.length && pUsed > avail; tpi++){
var tpk = trimParts[tpi], tpv = parts[tpk];
if(typeof tpv !== "string" || !tpv) continue;
var excess = pUsed - avail;
var target = Math.max(0, est(tpv) - excess - 8);
parts[tpk] = P.clipTokens(tpv, target);
pUsed = RP_PRESET.sysTokens({prompts: pList}, parts);
}
}
var hr = takeHistory(ctx.history || [], Math.max(0, avail - pUsed));
parts.history = hr.hist;
var pmsgs = RP_PRESET.assemble({prompts: pList}, parts);
pmsgs.push({role: "system", content: travPost(branchTxt)});
return {
messages: pmsgs,
stats: {maxCtx: maxCtx, avail: avail, sysTokens: pUsed, histTokens: hr.hUsed,
histKept: hr.hist.length, histDropped: hr.hDropped, preset: "穿越", stPreset: stP.name},
preview: pmsgs.map(function(mm){ return "[" + mm.role + "]\n" + mm.content; }).join("\n\n"),
};
}

segs.sort(function(a, b){ return a.pri - b.pri;});
var sysParts = [], used = 0;
segs.forEach(function(sg){
var t = est(sg.text);
if(used + t > avail) return;
sysParts.push(sg.text); used += t;
});
var hr2 = takeHistory(ctx.history || [], avail - used);
var post2 = travPost(branchTxt);
var messages = [{role: "system", content: sysParts.join("\n\n")}];
for(var k = 0; k < hr2.hist.length; k++) messages.push(hr2.hist[k]);
messages.push({role: "system", content: post2});
/* 飞轮纠偏回注（2026-12-02）：与单聊同口径，诊断未闭环问题的纠正指令压尾 */
try{
  var _dirBlk2 = (typeof RP_AILOG !== "undefined" && RP_AILOG.directiveBlock) ? RP_AILOG.directiveBlock() : "";
  if(_dirBlk2){ messages.push({role: "system", content: _dirBlk2}); post2 += "\n\n" + _dirBlk2; }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {
messages: messages,
stats: {maxCtx: maxCtx, avail: avail, sysTokens: used, histTokens: hr2.hUsed,
histKept: hr2.hist.length, histDropped: hr2.hDropped, preset: "穿越"},
preview: sysParts.join("\n\n") + "\n\n" + post2,
};
}

/* ================= 开场 ================= */
function identityOneLiner(trav){
if(trav.mode === "soul") return "扮演" + trav.charName;
/* P2: 异世界会话直接用源角色名 */
if(trav.mode === "isekai") return "扮演" + (trav.charName || "穿越者") + "（异世界穿越）";
var idt = getIdentity(trav.identityId) || {};
return (idt.modern? "现代人": "") + (idt.name || "无名氏") +
(idt.origin? "（" + idt.origin + "）": "");
}
function plotlineStage(trav){
/* 是否绑定剧情进度只看 plotrunId (mode 不再另判): 一键魂穿(soul+plotrunId) 与
 * 走原著线(plotline) 都靠它, 其它 mode 不会设这个字段。 */
if(!trav || !trav.plotrunId) return null;
try{
if(typeof RP_PLOTRUN === "undefined") return null;
var st = RP_PLOTRUN.load(trav.plotrunId);
if(!st) return null;
return { state: st, opening: RP_PLOTRUN.stageOpening(st), brief: RP_PLOTRUN.stageBrief(st) };
}catch(e){ return null; }
}
function soulOpening(trav, bible, pls){
var title = (pls && pls.brief && pls.brief.title) || trav.anchorTitle || "故事开端";
var state = {date:"", loc:"", progress:title};
if(pls && pls.opening){ state.date=pls.opening.date||""; state.loc=pls.opening.loc||""; }
var __sop = pls && pls.opening;
var pre = (__sop && (__sop.fromSummary || __sop.prewritten) && __sop.text) ? String(__sop.text).trim() : "";
/* 魂穿开场直接给场景正文（预生成/摘要），不把「你正在扮演 XXX」这种系统说明打进正文；沉浸感优先。 */
if(pre) return pre + "\n<ws>" + JSON.stringify(state) + "</ws>";
return "「" + bible.name + " · " + title + "」\n故事从这里展开，周围环境与人物已在你面前。" +
  "\n<ws>" + JSON.stringify(state) + "</ws>";
}
function leanOpeningPreset(preset){
  try{
    if(!preset || !Array.isArray(preset.prompts)) return preset;
    var keep = ["🔴MainPrompt", "🔘文风|当代", "🔘抗翻译腔八股"];
    var prompts = preset.prompts.filter(function(x){ return x && keep.indexOf(x.name) >= 0; });
    if(!prompts.length) return preset;
    return Object.assign({}, preset, { prompts: prompts });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); return preset; }
}
async function genOpening(trav, cfg, callChat, opts){
var bible = buildWorldBible(trav.worldKind, trav.worldId, null, trav);
var pls = plotlineStage(trav);
var forceAI = !!(opts && (opts.regen || opts.force));
var hasPre = !!(pls && pls.opening && !pls.opening.fromSummary);
/* 魂穿：内置/预写开场走零 LLM 安全开场；剧本包裸摘要或用户点“换”时交给生成器。 */
if(trav.mode === "soul" && (!forceAI || !cfg || !cfg.key)) return soulOpening(trav, bible, pls);
/* 走原著线: 内置书/预生成的本幕开场优先，运行时零生成；regen 强制重新生成。 */
if(hasPre && !forceAI && !(pls.opening.fallbackOnly && cfg && cfg.key)){
var op = pls.opening;
var ws = {date: op.date || "", loc: op.loc || "", progress: op.progress || ""};
return sanitizePlotlineOpening(trav, op, pls.brief) + "\n<ws>" + JSON.stringify(ws) + "</ws>";
}
if(cfg && cfg.key){
try {
var prompt = "你是穿越剧的开场旁白。\n世界：" + bible.name + "\n" +
String(bible.bg).slice(0, 400) + "\n玩家身份：" + identityOneLiner(trav) + "\n" +
(trav.mode === "soul" ? "【魂穿视角硬边界】玩家就是" + trav.charName + "。只写环境与其他人物，不描写/复述该角色的动作、表情、心理、决定或台词；不得把玩家写成旁观者/来客。\n" : "") +
"【开场边界】只写环境氛围、他人言行与玩家此刻所处境地（位置与所见所闻）；绝不描写玩家的动作、表情、心理、决定或台词；不得替玩家把打算执行成既成动作或消费（如摸钱、拱手、转身、裹衣、买吃食）；不得凭空给玩家物品、钱财或资源；不得写玩家未声明拥有的东西。\n" +
"开场锚点：" + (trav.anchorTitle || "故事开端") + "\n" +
(pls && pls.brief ? ("本幕：《" + pls.brief.title + "》\n本幕梗概：" + String(pls.brief.description).slice(0, 300) + (pls.brief.goal ? "\n本幕目标：" + String(pls.brief.goal).slice(0, 160) : "") + (pls.brief.entry ? "\n进入条件：" + String(pls.brief.entry).slice(0, 120) : "") + "\n本幕第一个事件：" + pls.brief.firstTitle + (pls.brief.firstIntent ? "（" + String(pls.brief.firstIntent).slice(0, 120) + "）" : "") + (pls.brief.actors.length ? "\n开场在场人物：" + pls.brief.actors.join("、") : "") + "\n开场必须落在本幕第一个事件即将发生的当口，不许写出它的结果，不许提及后续事件。\n") : "") +
/* 卡片世界: 把卡片原开场白给模型做情境参考, 开场更贴原卡 */
(trav.openingHint && trav.mode !== "soul" ? "已选开场（仅作情境参考）：\n" + String(trav.openingHint).slice(0, 400) + "\n" : "") +
(bible.greeting && trav.mode !== "soul" ? "角色原开场白（仅作情境参考，可化用其氛围与处境，不要照搬原文）：\n" + String(bible.greeting).slice(0, 300) + "\n" : "") +
(trav.mode === "soul"
  ? "写一段 150 字内的开场：环境氛围 + 其他人物的反应 + 一个钩子；不写玩家的动作与内心，不用第二人称替玩家代演。"
  : "写一段 150 字内的开场：环境氛围 + 玩家此刻的处境（位置与所见所闻）+ 一个钩子。可用第二人称“你”指代玩家，但只限位置与感官，不写玩家动作、心理、台词或决定。") +
"然后另起一行输出 <ws>{\"date\":\"…\",\"loc\":\"…\",\"progress\":\"…\"}</ws> 给出初始时间地点。" +
"只输出开场正文和 ws 块，不要解释；不要输出 <scene_notes>、<now>、<character> 等任何元信息标签或小标题，直接写场景正文。";
var scfg = {base: cfg.base, key: cfg.key, model: cfg.model};
/* 开场与正聊同一套 prompt 组装：带当前 ST 预设（用户破甲/风格条目）与穿越世界状态/规则。
 * 未传预算时回退 resolveStPreset()，与 send/sendTraverse 同口径；开场指令放进 history，
 * 让预设的 chatHistory 槽位定位它，预设尾部条目（jailbreak/prefill）仍排在其后。 */
var budget = (opts && opts.budget) ? opts.budget : {};
if(!budget.maxContext && cfg && cfg.maxContext) budget.maxContext = cfg.maxContext;
if(!budget.response && cfg && (cfg.respTokens || cfg.response)) budget.response = cfg.respTokens || cfg.response;
try{ if(!budget.stPreset && typeof resolveStPreset === "function") budget.stPreset = resolveStPreset(); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 开场白用轻量预设（1）：只保留 MainPrompt/文风/抗翻译腔，避免 35K 预设拖慢 6 秒+。 */
try{ if(budget.stPreset) budget.stPreset = leanOpeningPreset(budget.stPreset); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
var msgs;
if(typeof RP_PROMPT !== "undefined" && RP_PROMPT){
var b = buildMessages(trav, {history: [{role: "user", content: prompt}], memory: "", worldbook: []}, budget);
msgs = b.messages;
/* 预设没有 chatHistory marker 时 buildMessages 不会展开 history，开场指令兜底补回 */
var hasInstr = false;
for(var mi = 0; mi < msgs.length; mi++)
if(msgs[mi] && msgs[mi].role === "user" && msgs[mi].content === prompt){ hasInstr = true; break; }
if(!hasInstr) msgs.push({role: "user", content: prompt});
}else{
msgs = [{role: "user", content: prompt}];
}
var t = stripSceneMeta(await callChat(scfg, msgs, 0.9, opts && opts.onToken));
if(t && t.trim()){
  var cleanOp = parseWsBlock(t).clean || t;
  if(hasPlayerAction(cleanOp, {opening:true})){
    try{
      var retryMsgs = msgs.concat([
        {role: "assistant", content: t},
        {role: "user", content: "（刚才的开场替玩家行动/说话/做决定了。请重写：只写环境、他人言行与玩家所处处境；绝不描写玩家动作、表情、心理、决定或台词；不替玩家执行打算或消费；不凭空给玩家物品钱财；仍输出开场正文与 <ws>。）"}
      ]);
      var t2 = stripSceneMeta(await callChat(scfg, retryMsgs, 0.9, opts && opts.onToken));
      if(t2 && t2.trim() && !hasPlayerAction(parseWsBlock(t2).clean || t2, {opening:true})) return t2.trim();
    }catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
    return offlineOpening(trav);
  }
  return t.trim();
}
} catch(e){ console.warn('[fusheng]', e && e.message || e);  /* 回退模板 */
  if(opts && opts.throwOnError) throw e;
  }
}
return offlineOpening(trav);
}
function offlineOpening(trav){
var bible = buildWorldBible(trav.worldKind, trav.worldId, null, trav);
if(trav.mode === "soul") return soulOpening(trav, bible, plotlineStage(trav));
var who = "你以" + identityOneLiner(trav) + "的身份";
/* 卡片世界: 离线模板也带上卡片的世界设定, 不再是纯套话 */
var scen = "";
if(trav.worldKind === "card"){
var m = String(bible.bg || "").match(/^世界设定：(.+)$/m);
if(m && m[1] && m[1].indexOf("未写明") < 0) scen = "\n" + m[1].slice(0, 120);
}
var pls2 = (typeof plotlineStage === "function") ? plotlineStage(trav) : null;
if(pls2 && pls2.opening && pls2.opening.text){
  var op2 = pls2.opening;
  var ws2 = {date: op2.date || "", loc: op2.loc || "", progress: op2.progress || ""};
  return sanitizePlotlineOpening(trav, op2, pls2.brief) + "\n<ws>" + JSON.stringify(ws2) + "</ws>";
}
if(pls2 && pls2.brief){
var b = pls2.brief;
return "「" + bible.name + " · " + b.title + "」\n" +
String(b.description || "").slice(0, 200) + "\n" +
"此刻，第一件事正在发生：" + b.firstTitle + "。" +
(b.actors.length ? "在场：" + b.actors.join("、") + "。" : "") + "\n" +
"（本幕开场白尚未生成：去「我的 · 设置」设置好模型后重开本幕，或等管线补齐开场数据）";
}
return "「" + bible.name + " · " + (trav.anchorTitle || "故事开端") + "」\n" +
who + "，此刻正身处其中，周围的一切既陌生又真实。" + scen + "\n" +
"（开场由 AI 生成会更精彩：去「我的 · 设置」设置好模型后重开即可）";
}

/* ================= 原著线 P2-c：运行时势力/关系推导导出 =================
 * deriveWorldRelations(trav) 重算并持久化 st.worldTick.relations（不调 LLM/不广播知识）；
 * 其余为纯查询/显式传播入口，直接委托 RP_WORLDTICK 固定点实现。 */
function deriveWorldRelations(travRef){
  try{
    var trav = resolveTravRef(travRef);
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId) return null;
    if(typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.load !== "function") return null;
    var wt = _wtApi();
    if(!wt || typeof wt.deriveRelations !== "function") return null;
    var st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st) return null;
    var ensured = _ensureWorldInState(st);
    if(!ensured || !ensured.world) return null;
    var beforeJ = "";
    try{ beforeJ = JSON.stringify(st.worldTick || ensured.world); }catch(e){ beforeJ = ""; }
    var relWorld = _deriveRelationsInWorld(ensured.world, {});
    var afterJ = "";
    try{ afterJ = JSON.stringify(relWorld); }catch(e){ afterJ = ""; }
    var changed = !!(ensured.changed || beforeJ !== afterJ);
    if(changed){
      st.worldTick = relWorld;
      try{ if(typeof RP_PLOTRUN.save === "function") RP_PLOTRUN.save(st); }catch(e){}
    }
    try{
      Object.defineProperty(relWorld, "ok", { value: true, enumerable: false, configurable: true });
      Object.defineProperty(relWorld, "changed", { value: changed, enumerable: false, configurable: true });
      Object.defineProperty(relWorld, "state", { value: relWorld, enumerable: false, configurable: true });
      Object.defineProperty(relWorld, "world", { value: relWorld, enumerable: false, configurable: true });
    }catch(e){}
    return relWorld;
  }catch(e){
    try{ console.warn('[fusheng]', e && e.message || e); }catch(_e){}
    return null;
  }
}
function relationAllied(world, actorA, actorB){
  var wt = _wtApi();
  if(!wt || typeof wt.relationAllied !== "function") return false;
  try{ return !!wt.relationAllied(world, actorA, actorB); }catch(e){ return false; }
}
function relationEnemy(world, actorA, actorB){
  var wt = _wtApi();
  if(!wt || typeof wt.relationEnemy !== "function") return false;
  try{ return !!wt.relationEnemy(world, actorA, actorB); }catch(e){ return false; }
}
function informedOf(world, factId){
  var wt = _wtApi();
  if(!wt || typeof wt.informedOf !== "function") return [];
  try{ return wt.informedOf(world, factId) || []; }catch(e){ return []; }
}
function spreadInformed(world, opts){
  var wt = _wtApi();
  if(!wt || typeof wt.spreadInformed !== "function")
    return { ok:false, state:world || null, world:world || null, relations:null, informed:[], added:[],
      newPairs:[], iterations:0, converged:true, capped:false, conflicts:[], changed:false,
      errors:[{ code:"unavailable", message:"RP_WORLDTICK 未就绪" }] };
  try{ return wt.spreadInformed(world, opts); }
  catch(e){
    return { ok:false, state:world || null, world:world || null, relations:null, informed:[], added:[],
      newPairs:[], iterations:0, converged:true, capped:false, conflicts:[], changed:false,
      errors:[{ code:"internal_error", message:String(e && e.message || e) }] };
  }
}

try{
  if(typeof window !== "undefined" && window)
    window.__plotBranchApplyFromReply = function(replyText, travId, opts){
      var o = opts;
      if(!o){
        try{
          o = window.__pbApplyPendingOpts || null;
          window.__pbApplyPendingOpts = null;
        }catch(e){}
      }
      return applyPlotBranchReply(replyText, travId, o);
    };
}catch(e){}

return {
MODES: MODES, VALID_MODES: VALID_MODES, playerNameOf: playerNameOf, modeLabel: modeLabel,
charStateOf: charStateOf, setCharState: setCharState, runtimeStateText: runtimeStateText, applyStageStateEffects: applyStageStateEffects,
newSession: newSession, get: get, save: save, del: del, recent: recent, recentIds: recentIds,
saveIdentity: saveIdentity, getIdentity: getIdentity, genIdentity: genIdentity,
worldDisplayName: worldDisplayName, buildWorldBible: buildWorldBible,
defaultState: defaultState, getState: getState, saveState: saveState,
parseWsBlock: parseWsBlock, mergeState: mergeState, adjudicateFavor: adjudicateFavor, stateLine: stateLine,
anchorsFor: anchorsFor,
identityBlock: identityBlock, castBriefs: castBriefs, postInstructions: postInstructions,
continuityFromHistory: _continuityPrevFromHistory, continuityBriefForHistory: continuityBriefForHistory,
sceneContinuityCheck: sceneContinuityCheck,
buildMessages: buildMessages, identityOneLiner: identityOneLiner,
travCard: function(trav){ return soulCard(trav); },
genOpening: genOpening, offlineOpening: offlineOpening, stripSceneMeta: stripSceneMeta,
sourceFactPack: sourceFactPack, worldPhaseBlock: worldPhaseBlock,
hasPlayerAction: hasPlayerAction, soulSplitCheck: soulSplitCheck, sanitizePlotlineOpening: sanitizePlotlineOpening,
/* P1-c 分支接线 */
travDirectorMode: travDirectorMode, syncPlotBranch: syncPlotBranch, plotEventsFor: plotEventsFor,
branchPromptFor: branchPromptFor, extractPlotBranchBlock: extractPlotBranchBlock,
recordBranchBreak: recordBranchBreak, applyPlotBranchReply: applyPlotBranchReply,
plotBranchNoticeText: plotBranchNoticeText, plotPerspectiveRule: plotPerspectiveRule,
currentPlotNodeFor: currentPlotNodeFor,
/* P1-g 世界推进接线 */
syncWorldTick: syncWorldTick, worldTickFor: worldTickFor, worldEventsForPlot: worldEventsForPlot,
plotKnowPromptFor: plotKnowPromptFor, extractPlotKnowBlock: extractPlotKnowBlock,
applyPlotKnowReply: applyPlotKnowReply, addPlotKnowledge: addPlotKnowledge,
runWorldTick: runWorldTick, advanceWorldTick: advanceWorldTick, defaultWorldTickRules: defaultWorldTickRules,
/* P2-a 时间推进自动触发 */ runBackgroundTick: runBackgroundTick, advanceWorldDay: advanceWorldDay,
/* P2-c 势力/关系固定点推理 */
deriveWorldRelations: deriveWorldRelations,
relationAllied: relationAllied, relationEnemy: relationEnemy,
informedOf: informedOf, spreadInformed: spreadInformed,
travForPlotrun: travForPlotrun,
/* P1-j 规则行动校验桥 */
plotActPromptFor: plotActPromptFor, extractPlotActBlock: extractPlotActBlock,
proposePlotAction: proposePlotAction, applyPlotAction: applyPlotAction,
applyPlotActionCandidate: applyPlotActionCandidate,
applyPlotActReply: applyPlotActReply,
inferPlotActionFromText: inferPlotActionFromText,
/* P1-h 隐式因果边 */
enrichEventGraph: enrichEventGraph,
};
})();
