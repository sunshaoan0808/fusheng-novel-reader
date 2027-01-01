/* 导演系统：幕后剧情规划（沉浸式 RP）
* 设计借鉴（只抄思路，不抄代码）：
* - luisbrandao/SillyTavern-Director: two-model pass——扮演回复前另一次 LLM 调用出剧情大纲，
* 注入扮演 prompt；多套导演风格 prompt；previous outlines 保持决策连贯
* - brucestarkallen/sillytavern-chat-assistant: 主权铁律——导演只编排世界/NPC 那一半，
* 永远不替玩家做决定，剧情规划停在玩家决策点之前
* - charlesnty612/NovelOS director-v1: 导演 prompt 契约 + 停滞强制升级规则
* （连续日常循环必须引入外部变量打破）
* - mattjaybe/SillyTavern-Pathweaver: Surprise Me——延迟事件卡，秘密登记 N 轮后引爆
* - Valve L4D AI Director（GDC 2009）: 峰谷节奏——持续高强度=疲劳，长期平淡=无聊
*
* 核心铁律：导演只规划剧情（回答"接下来发生什么、为什么"），永远不写正文；
* 正文仍由扮演 AI 写。导演也永远不替玩家做决定，只编排世界那一半。
*
* 状态键：nd_director_<chatId>（localStorage，小 JSON，不走 IDB）
* 注入约定：输出小 JSON，解析后只把 compact briefing 以块注入扮演 prompt，
* 从不进入用户可见正文。
*/
var RP_DIRECTOR = (function(){
"use strict";

/* ---------- 5 套导演风格（多风格 prompt 思想） ---------- */
var STYLES = {
slowburn: {name: "慢热",
desc: "让每个时刻充分呼吸；节奏变化要挣来（earned），少用升温，多用日常细节埋小钩子"},
plotdriver: {name: "推剧情",
desc: "每拍必须改变点什么：揭露信息、加码冲突、逼出选择、回收伏笔；多用升温与转场"},
wildcard: {name: "整活",
desc: "每轮埋一个合理但意外的 complication；意外必须合乎世界观逻辑，不能为反而反"},
mystery: {name: "悬疑",
desc: "经营信息差与未解之谜；真相一点点漏，不一次倒完；多用伏笔推进"},
warm: {name: "温馨日常",
desc: "治愈优先；节奏以喘息为主，升温只留给温情的高潮时刻"},
};

var PACING_CN = {continue: "保持", escalate: "升温", breathe: "喘息", transition: "转场"};
function pacingOk(p){ return p === "continue" || p === "escalate" || p === "breathe" || p === "transition";}

/* ---------- 存储 ---------- */
function keyOf(chatId){ return "nd_director_" + chatId;}
function warnStorage(e){ if(typeof RP_WARN!=='undefined') RP_WARN.saveFail('导演排程读写失败',e); else console.warn('[director]',e.message); }
function lsGet(k){
  try{
    var raw=localStorage.getItem(k);
    if(raw==null) return null;
    var v=JSON.parse(raw);
    if(!v || v.v!==1 || !Array.isArray(v.delayed)) throw Error('导演排程损坏');
    return v;
  }catch(e){ warnStorage(e); return false; }
}
function lsSet(k,v){ try{localStorage.setItem(k,JSON.stringify(v));return true;}catch(e){warnStorage(e);return false;} }

/* 全局配置（读 app.js 的 getRpCfg，测试环境无则用默认） */
function gcfg(){
var d = {director: true, directorTier: "sentinel", directorStyle: "slowburn",
directorEvery: 5, directorStale: 8, directorModel: "", npcCast: true};
try{ if(typeof getRpCfg!== "undefined"){ var c = getRpCfg() || {}; for(var k in d){ if(c[k]!== undefined) d[k] = c[k];}}}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return d;
}
function enabled(){ return!!gcfg().director;}
function directorModel(cfg){
var m = String(gcfg().directorModel || "").trim();
return m || (cfg && cfg.model) || "";
}

function ensure(chatId){
var st = lsGet(keyOf(chatId));
if(st!==null) return st;
st = {v: 1, msgCount: 0, roundsSinceEvent: 0, lastBeat: "", lastPacing: "", delayed: []};
return lsSet(keyOf(chatId),st) ? st : false;
}
function save(chatId, st){ return lsSet(keyOf(chatId), st);}
function get(chatId){ return lsGet(keyOf(chatId));}
/* 本轮导演点名的配角 (供 chat.js 注入 NPC 卡); 无则空数组 */
function getNpc(chatId){
var st = get(chatId);
return (st && Array.isArray(st.lastNpc)) ? st.lastNpc : [];
}
function reset(chatId){ try{ localStorage.removeItem(keyOf(chatId));}catch(e){ console.warn('[fusheng]', e && e.message || e); }}

/* ---------- 主权检查：导演永远不替玩家做决定 ----------
* beat 里不许让"你/玩家"当行动句的主语（决定/选择/说/做/走/去/想…），
* 只许编排世界与 NPC 那一半。命中则丢弃该 beat。 */
var SOV_RE = /让玩家|(你|玩家)(决定|选择|说|做|回答|走|去|拿|想|觉得|必须|应该|将会|要|打算)/;
function sovereignOk(beat){ return!SOV_RE.test(String(beat || ""));}

/* ---------- 导演输出解析 ----------
 * allowedNpcs: 可调度的配角名单 (cast.members 里非 thin 的名字)。只有传了名单
 * 才接受 npc 字段, 且名字必须在名单内, 否则丢弃 (同 sovereignOk 的丢弃范式)。
 * 没传名单时一律丢弃 —— 没有 cast 数据就不许凭空点名新人物。 */
function parseOutput(text, allowedNpcs){
if(!text) return null;
var m = String(text).match(/\{[\s\S]*\}/);
if(!m) return null;
var o;
try{ o = JSON.parse(m[0]);}catch(e){ return null;}
var pacing = pacingOk(o.pacing)? o.pacing: "continue";
var beat = String(o.beat || "").trim();
var delayed = null;
if(o.delayed && o.delayed.beat){
var delayedBeat = String(o.delayed.beat).trim().slice(0, 160);
if(sovereignOk(delayedBeat)){
var after = Math.max(1, Math.min(20, parseInt(o.delayed.after, 10) || 3));
delayed = {after: after, beat: delayedBeat};
}
}
var ban = Array.isArray(o.ban)? o.ban.map(String).filter(Boolean).slice(0, 3): [];
var npc = [];
if(Array.isArray(o.npc) && Array.isArray(allowedNpcs)){
o.npc.forEach(function(it){
if(npc.length >= 2) return;
var nm = String((it && it.name) || "").trim();
if(!nm || allowedNpcs.indexOf(nm) < 0) return;
if(npc.some(function(x){ return x.name === nm; })) return;
npc.push({name: nm, intent: String((it && it.intent) || "").trim().slice(0, 60)});
});
}
if(!beat &&!delayed &&!ban.length &&!npc.length) return null;
return {pacing: pacing, beat: beat, delayed: delayed, ban: ban, npc: npc};
}

/* ---------- 剧情节点判幕 ----------
 * 每个前台节点都单独请求导演裁定。裁定只能引用本轮玩家输入或扮演回复中的
 * 原文；调用方还会再次校验引文，任何模型臆造的证据都按未达成处理。 */
function judgeTranscript(history){
var rows = Array.isArray(history) ? history : [], userAt = -1, i, m, text;
/* 只取本轮：历史末尾可能还有旧回复、卡片或系统记录，不能混入证据。 */
for(i = rows.length - 1; i >= 0; i--){
if(rows[i] && rows[i].role === "user" && String(rows[i].content || "").trim()){
userAt = i;
break;
}
}
var entries = [];
if(userAt >= 0){
text = String(rows[userAt].content || "").trim();
if(text) entries.push({role:"user", text:text});
for(i = userAt + 1; i < rows.length; i++){
 m = rows[i];
 if(m && m.role === "assistant" && String(m.content || "").trim())
   entries.push({role:"assistant", text:String(m.content).trim()});
}
}else{
/* 没有玩家输入时保留最后一条扮演回复，仍然按失败关闭。 */
for(i = rows.length - 1; i >= 0; i--){
 m = rows[i];
 if(m && m.role === "assistant" && String(m.content || "").trim()){
   entries.push({role:"assistant", text:String(m.content).trim()});
   break;
 }
}
}
var user = [], assistant = [];
entries.forEach(function(e){ (e.role === "user" ? user : assistant).push(e.text); });
return {user:user.join("\n"), assistant:assistant.join("\n"),
 text:entries.map(function(e){ return e.text; }).join("\n"), entries:entries};
}
function _refText(node, opts){
opts = opts || {};
var conds = (node && node.conditions || []).map(function(c){ return String(c && c.description != null ? c.description : c || "").trim(); }).filter(Boolean).slice(0, 6);
var commitments = [].concat(node && node.commitments || [], node && node.promises || [], opts.commitments || []).map(function(c){ return String(c && (c.text || c.description) || c || "").trim(); }).filter(Boolean).slice(0, 8);
return "参考节点：" + String(node && node.id || "") + " / " + String(node && node.title || "") + "\n" +
"节点目标：" + String(node && (node.goal || node.intent) || "").slice(0, 240) + "\n" +
(conds.length ? "节点条件：" + conds.join("；") + "\n" : "") +
(commitments.length ? "已知承诺：" + commitments.join("；") + "\n" : "");
}
function judgePrompt(node, transcript, opts){
return "你是剧情节点语义抽取器，只分析本轮证据，不推进状态、不写正文。\n" + _refText(node, opts) +
"本轮玩家输入：\n" + (transcript.user || "（无）") + "\n本轮扮演回复：\n" + (transcript.assistant || "（无）") + "\n" +
"阶段一只抽取固定 schema。status=achieved|not_yet|deviated；conflict_type=none|fact|commitment|player_input|evidence_missing|intentional_rewrite|character_refusal；" +
"player_action_type=unknown|dialogue|request|action|meta_confirmation|uncertain；player_intent=unknown|continue|intentional_rewrite|branch_confirmed；" +
"target_id 必须是参考节点 id；evidence 是本轮逐字原句。没有证据、证据不足或只是在等待时 status=not_yet/conflict_type=evidence_missing，严禁确认偏离。" +
"明确改命应为 intentional_rewrite，角色合理拒绝不得记为偏离。只输出 JSON：{\"status\":\"not_yet\",\"conflict_type\":\"evidence_missing\",\"player_action_type\":\"unknown\",\"player_intent\":\"unknown\",\"target_id\":\"节点id\",\"evidence\":\"\",\"reason\":\"简述\"}";
}
function verifyJudgePrompt(node, transcript, first){
return "你是第二位独立剧情裁定者。复核阶段一结论是否被原文语义支持；不能补造事实。\n" + _refText(node) +
"本轮原文：\n" + transcript.text + "\n阶段一结构化结果：" + JSON.stringify(first) + "\n" +
"若状态或冲突类型不被原文明确支持，必须输出 supported=false，并给出你认为成立的 status。无证据不能确认偏离。只输出 JSON：{\"supported\":true,\"status\":\"achieved|not_yet|deviated\",\"evidence\":\"原文引文\",\"reason\":\"简述\"}";
}
function _judgeStatus(o){
var s = String(o && o.status || "").toLowerCase();
if(s === "achieved") return s;
if(s === "deviated" || s === "diverged") return "diverged";
if(s === "not_yet" || s === "not_achieved") return "not_achieved";
if(typeof (o && o.achieved) === "boolean") return o.achieved ? "achieved" : "not_achieved";
return "";
}
function parseJudgeOutput(text, transcript){
if(!text) return null;
var m = String(text).match(/\{[\s\S]*\}/);
if(!m) return null;
var o;
try{ o = JSON.parse(m[0]); }catch(e){ return null; }
var status = _judgeStatus(o);
if(!status) return null;
var rawEvidence = String(o.evidence == null ? "" : o.evidence).trim();
var calibration = typeof RP_CALIBRATION !== 'undefined' ? RP_CALIBRATION :
  (typeof module !== 'undefined' && module.exports ? require('./calibration.js') : null);
var evidence = rawEvidence.slice(0, 240);
if(evidence && calibration && rawEvidence.length < calibration.current.directorMinQuote)
  return {status:'not_achieved', guard:true};
var reason = String(o.reason == null ? "" : o.reason).trim().slice(0, 200);
var entries = transcript && Array.isArray(transcript.entries) ? transcript.entries : [];
var source = "none", hit = null;
if(evidence){
  entries.some(function(e){
    if(e && e.text.indexOf(rawEvidence) >= 0){ hit = e; return true; }
    return false;
  });
  if(!hit) return {status:"not_achieved", achieved:false, diverged:false, evidence:evidence, reason:"evidence_guard", guard:true};
  source = hit.role === "user" ? "player" : "assistant";
}
if((status === "achieved" || status === "diverged") && !evidence)
return {status:"not_achieved", achieved:false, diverged:false, evidence:"", reason:"evidence_guard", guard:true};
return {status:status, achieved:status === "achieved", diverged:status === "diverged",
  aside:!!o.aside, branchIntent:!!o.branchIntent, evidence:evidence,
  reason:reason || status, source:source, conflictType:String(o.conflict_type || "none"),
  playerActionType:String(o.player_action_type || "unknown"), playerIntent:String(o.player_intent || "unknown"),
  targetId:String(o.target_id || "")};
}
function parseSecondJudge(text, transcript, first){
var m = String(text || "").match(/\{[\s\S]*\}/); if(!m) return null;
var o; try{ o=JSON.parse(m[0]); }catch(e){ return null; }
var status=_judgeStatus(o), evidence=String(o.evidence == null ? "" : o.evidence).trim();
/* Legacy-shaped test/stub responses still count as an independent pass only when identical. */
var legacy=typeof o.achieved === "boolean" && !o.status && status;
var supported=legacy ? (status === first.status && evidence === first.evidence) : o.supported === true && status === first.status;
/* The second pass must validate the exact quote carried into the verdict and ledger. */
if(first && first.evidence && evidence !== first.evidence) supported=false;
if(evidence && !parseJudgeOutput(JSON.stringify({status:status,evidence:evidence,reason:o.reason}),transcript)) supported=false;
return {supported:supported, status:status || "not_achieved", evidence:evidence, reason:String(o.reason || "").slice(0,200)};
}
function _intentText(text){ return String(text == null ? "" : text).replace(/[\s\u3000]+/g, "").slice(0, 1000); }
function classifyIntent(text, node){
var s = _intentText(text), title = _intentText(node && node.title);
if(!s) return {kind:"none", counted:false, evidence:""};
var branchSignal = /改命|分岔|分支|另走一条线|另走一条路|不按原著|改变命运|确认分岔|走自己的线|不走主线/.test(s);
/* Keywords in a negation or a question are discussion about branching, not a
 * request to break the current anchor. Keep the explicit rewrite phrase as a
 * positive signal so "不按原著走" remains intentional. */
var branchNegated = /不想|不愿|不要|不打算|暂不|先别|别|不改命|不分岔|不分支|不走主线/.test(s);
var branchQuestion = /(?:改命|分岔|分支|另走一条线|另走一条路|改变命运|主线)[^。！？!?]*[什么为何吗？?]/.test(s) ||
  /[什么为何][^。！？!?]*(?:改命|分岔|分支|另走一条线|另走一条路|改变命运)/.test(s);
var branch = branchSignal && !branchNegated && !branchQuestion;
var branchConfirmed = branch && (/确认分岔|决定改命|我要改命|选择分岔|^改命$/.test(s));
if(branch) return {kind:"branch", confirmed:branchConfirmed, counted:false, evidence:String(text).trim().slice(0, 240), reason:"explicit_branch_intent"};
var ret = /^回主线[。！!]?$/ .test(s) || /回归主线|回到主线|继续主线|拉回主线|回归当前剧情/.test(s);
if(ret) return {kind:"return_main", counted:false, evidence:String(text).trim().slice(0, 240), reason:"explicit_return_main"};
var aside = /暂离主线|离开主线|闲逛|支线探索|先做别的|先不推进|不推进主线/.test(s);
if(aside) return {kind:"aside", counted:false, evidence:String(text).trim().slice(0, 240), reason:"explicit_aside"};
return {kind:"scene", counted:true, evidence:"", title:title};
}
function _optionNorm(s){ return String(s == null ? "" : s).toLowerCase().replace(/[\s\u3000，。！？、：:；;,.!?“”‘’「」『』（）()【】\[\]{}]/g, ""); }
function _optionSimilarity(a, b){
var x=_optionNorm(a), y=_optionNorm(b); if(!x || !y) return 0;
if(x === y) return 1;
if(x.indexOf(y)>=0 || y.indexOf(x)>=0){
  var longer = x.length >= y.length ? x : y;
  if(/代价|后果|关系|信任|受伤|风险|揭示|信息|承诺|拒绝|离开|承担|改命|分岔|秘密|线索/.test(longer)) return 0.35;
  return 1;
}
var hit=0, seen={}; for(var i=0;i<x.length;i++){ var g=x.slice(i,i+2); if(g.length===2) seen[g]=1; }
var total=0; for(var j=0;j<y.length;j++){ var h=y.slice(j,j+2); if(h.length===2){ total++; if(seen[h]) hit++; } }
return total ? hit / Math.max(total, Object.keys(seen).length) : 0;
}
function validateOptions(options, opts){
opts=opts||{}; var min=Math.max(2, Number(opts.min)||2), out=[], removed=[];
(Array.isArray(options)?options:[]).forEach(function(v){
  var text=String(v==null?"":v).trim(); if(!text) return;
  var dup=-1; for(var i=0;i<out.length;i++) if(_optionSimilarity(text,out[i])>=0.82){dup=i;break;}
  if(dup>=0){ removed.push({option:text, kept:out[dup], reasonCode:"duplicate_option"}); return; }
  out.push(text);
});
return {ok:out.length>=min, options:out, removed:removed, reasonCodes:removed.map(function(x){return x.reasonCode;})};
}
function validateCandidate(candidate, context){
var c=candidate||{}, x=context||{}, codes=[];
if(c.factConsistent===false || (Array.isArray(c.factIds) && c.factIds.some(function(id){return !(x.facts&&x.facts[id]);}))) codes.push("fact_inconsistent");
if(c.knowledgeAllowed===false || (Array.isArray(c.knowledgeIds) && c.knowledgeIds.some(function(id){return !(x.knowledge&&x.knowledge[id]);}))) codes.push("knowledge_forbidden");
if(c.relationAllowed===false || (c.relation && x.relations && Number(x.relations.trust||0)<Number(c.relation.minTrust||0))) codes.push("relation_forbidden");
if(c.memoryApplicable===false || (Array.isArray(c.memoryIds) && c.memoryIds.some(function(id){return !(x.memory&&x.memory[id]);}))) codes.push("memory_inapplicable");
return {ok:codes.length===0, reasonCodes:codes, candidate:c};
}
function anchorFor(node, info){
info=info||{}; var hooks=info.unfulfilledHooks || node && (node.unfulfilledHooks || node.hooks || node.foreshadowing) || [];
return {stageId:String(info.stageId || node && node.stageId || ""), stageTitle:String(info.stageTitle||""), nodeId:String(node&&node.id||""), nodeTitle:String(node&&node.title||""), goal:String(info.stageGoal || node&& (node.goal||node.mainGoal) || node&&node.intent || "").slice(0,160), actors:(node&& (node.actorNames||node.actorIds) || []).slice(0,8).map(String), unfulfilledHooks:(Array.isArray(hooks)?hooks:[]).slice(0,8).map(String)};
}
function renderAnchor(a){ a=a||{}; return "【主线锚点】幕："+(a.stageTitle||a.stageId||"未知")+"；节点："+(a.nodeTitle||a.nodeId||"未知")+"；目标："+(a.goal||"未记录")+"；在场人物："+((a.actors||[]).join("、")||"未记录")+"；未兑现钩子："+((a.unfulfilledHooks||[]).join("、")||"无"); }
async function judgeNode(node, history, opts){
opts = opts || {};
var transcript = judgeTranscript(history);
var intent = classifyIntent(transcript.user, node);
if(intent.kind === "aside") return {ok:false, achieved:false, status:"aside", aside:true, evidence:intent.evidence, reason:intent.reason, source:"player"};
if(intent.kind === "return_main") return {ok:false, achieved:false, status:"return_main", returnMain:true, evidence:intent.evidence, reason:intent.reason, source:"player"};
if(intent.kind === "branch") return {ok:!!intent.confirmed, achieved:false, status:"branch", branchIntent:true,
  needsConfirmation:!intent.confirmed, evidence:intent.evidence, reason:intent.reason, source:"player"};
var cfg = opts.cfg || {};
if(!cfg.base || !cfg.key)
return {ok:false, achieved:false, status:"not_achieved", evidence:"", reason:"director_unavailable", error:true};
try{
var raw = await callLLM(cfg, [{role:"system", content:judgePrompt(node, transcript, opts)}]);
var d = parseJudgeOutput(raw, transcript);
if(!d) return {ok:false, achieved:false, status:"not_yet", conflictType:"evidence_missing", evidence:"", reason:"director_invalid", error:true};
var allowedConflicts = ["none","fact","commitment","player_input","evidence_missing","intentional_rewrite","character_refusal"];
var allowedActions = ["unknown","dialogue","request","action","meta_confirmation","uncertain"];
var allowedIntents = ["unknown","continue","intentional_rewrite","branch_confirmed"];
if(allowedConflicts.indexOf(d.conflictType) < 0 || allowedActions.indexOf(d.playerActionType) < 0 || allowedIntents.indexOf(d.playerIntent) < 0 || (d.targetId && d.targetId !== String(node && node.id || "")))
  return {ok:false, achieved:false, status:"not_yet", conflictType:"evidence_missing", evidence:"", reason:"director_schema_invalid", guard:true};
if(d.guard) return {ok:false, achieved:false, diverged:false, status:"not_yet", conflictType:"evidence_missing", evidence:"", reason:"evidence_guard", guard:true};
if(d.status === "deviated" && (!d.evidence || d.conflictType === "evidence_missing"))
  return {ok:false, achieved:false, diverged:false, status:"not_yet", conflictType:"evidence_missing", evidence:"", reason:"evidence_missing", guard:true};
if(d.status === "achieved" && !d.evidence)
  return {ok:false, achieved:false, diverged:false, status:"not_yet", conflictType:"evidence_missing", evidence:"", reason:"evidence_missing", guard:true};
var secondRaw = await callLLM(cfg, [{role:"system", content:verifyJudgePrompt(node, transcript, d)}]);
var second = parseSecondJudge(secondRaw, transcript, d);
if(!second || !second.supported){
  return {ok:false, achieved:false, diverged:false, status:"pending_confirmation", needsConfirmation:true,
    conflictType:d.conflictType || "evidence_missing", evidence:d.evidence, source:d.source || "none", reason:"second_judge_disagreed",
    firstStatus:d.status, secondStatus:second && second.status || "unknown", targetId:String(node && node.id || "")};
}
return {ok:d.status === "achieved", achieved:d.status === "achieved", diverged:d.status === "deviated", status:d.status,
source:d.source || "none", evidence:d.evidence, reason:d.reason, guard:!!d.guard, aside:!!d.aside, branchIntent:!!d.branchIntent,
conflictType:d.conflictType, playerActionType:d.playerActionType, playerIntent:d.playerIntent, targetId:d.targetId || String(node && node.id || "")};
}catch(e){
return {ok:false, achieved:false, status:"not_achieved", evidence:"", reason:"director_error", error:true};
}
}

/* ---------- 延迟事件卡（Pathweaver Surprise Me 思路） ---------- */
function scheduleDelayed(st, dl){
if(!dl ||!dl.beat) return;
st.delayed.push({id: "e" + Date.now().toString(36) + Math.floor(Math.random()*999),
beat: dl.beat, fireAt: st.msgCount + dl.after});
}
function fireDue(st){
var fired = [];
st.delayed = (st.delayed || []).filter(function(e){
if(st.msgCount >= e.fireAt){ if(sovereignOk(e.beat)) fired.push(e.beat); return false;}
return true;
});
return fired;
}

/* ---------- prompt 组装 ---------- */
/* P2-11: 收敛到 escutil.js 的 escH()；独立加载（测试 vm）无 escH 时回退同款实现 */
var esc = (typeof escH === "function") ? escH : function(s){ return String(s==null?"":s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;").replace(/"/g,"&quot;").replace(/'/g,"&#39;");}
function recentText(h, k){
var src = (h || []).slice(-(k || 8));
return src.map(function(m){
var who = m.role === "user"? "玩家": (m.speaker || "角色");
var c = String(m.content || "").replace(/\s+/g, " ").slice(0, 200);
return who + "：" + c;
}).join("\n");
}
function simLine(chatId, hint){
try{
if(hint && typeof hint.simLine === "string" && hint.simLine.trim()) return hint.simLine.trim();
if(typeof RP_WORLDSIM!== "undefined"){
var ws = RP_WORLDSIM.get(chatId) || RP_WORLDSIM.ensure(chatId, hint);
return RP_WORLDSIM.fmtTime(ws) + " / " + RP_WORLDSIM.weatherName(ws.wx) +
" / " + RP_WORLDSIM.curPlace(ws).name;
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return "未知";
}
/* ---------- 原著因果蓝图（蒸馏管线 worldcard.json，供导演作编排灵感） ----------
 * 世界卡由 App 在聊天开始时预加载；buildPrompt 是同步的，只读缓存，
 * 未加载完成时静默跳过（不阻塞导演）。铁律：只可改编化用，绝不剧透原文。 */
function worldcardBrief(runId){
try{
if(!runId || typeof getWorldcard !== "function") return "";
var wc = getWorldcard(runId);
if(!wc || !wc.directorDefinitions || !wc.directorDefinitions.length) return "";
var dd = wc.directorDefinitions[0];
var lines = [];
if(dd.coreConflict) lines.push("核心冲突：" + String(dd.coreConflict).slice(0, 120));
if(dd.anchors && dd.anchors.length) lines.push("世界锚点：" + dd.anchors.slice(0, 4).join("、"));
if(!lines.length) return "";
return "【原著因果蓝图】以下来自原著蒸馏，可作编排灵感：\n" + lines.join("\n") + "\n";
}catch(e){ return ""; }
}

/* 可调度配角名单: 只列与当前场景重点角色有 bonds 的 (调用方已按 bonds 过滤),
 * 最多 10 条, 只带 brief/voice, 控 token。 */
function castRosterText(list){
if(!Array.isArray(list) ||!list.length) return "";
var rows = list.slice(0, 10).map(function(m){
var s = "- " + String(m.name || "");
var brief = String(m.brief || "").trim();
if(brief) s += "：" + brief.slice(0, 40);
var voice = String(m.voice || "").trim();
if(voice) s += "；说话：" + voice.slice(0, 30);
return s;
});
return "可调度配角名单（只能从这里点名，名单外不许新人物登场）：\n" + rows.join("\n") + "\n";
}

function buildPrompt(chatId, st, o, forceStale){
var c = gcfg();
var style = STYLES[c.directorStyle] || STYLES.slowburn;
var staleWarn = forceStale?
"【停滞警告】剧情已连续多轮没有波澜（日常闲聊循环），本轮必须引入一个外部变量 / 意外事件 / 时间跳跃来打破循环，但仍不许替玩家做决定、不许写正文。\n": "";
return "你是这场角色扮演聊天的幕后导演（Director），不是演员，不写正文。\n" +
"你的任务：判断剧情节奏，规划下一步世界 / NPC 发生什么，防止剧情拖沓或跑偏。\n" +
"铁律（违反则输出被直接丢弃）：\n" +
"1. 只输出下方 JSON，绝不写正文、对话、旁白、心理描写；\n" +
"2. 永远不替玩家做决定：beat 里不许出现「你/玩家 + 决定/选择/说/做/走/去/想」这类替玩家行动的表述，只编排世界与 NPC 那一半；\n" +
"3. 剧情规划停在玩家决策点之前，把选择权留给玩家；\n" +
"4. 不许剧透玩家不应知道的隐藏信息；\n" +
"5. 只许从下方「可调度配角名单」里点名配角，名单外不许让新人物突然登场。\n" +
"导演风格：" + style.name + "——" + style.desc + "\n" +
"当前世界状态（时间 / 天气 / 地点）：" + simLine(chatId, o.hint) + "\n" +
worldcardBrief(o.runId) +
castRosterText(o.castList) +
"角色：" + (o.cardBrief || "未知") + "\n" +
(st.lastBeat? "上次导演指令：" + st.lastBeat + "（" + (PACING_CN[st.lastPacing] || "保持") + "）\n": "") +
"最近对话：\n" + (recentText(o.history, 8) || "（开场）") + "\n" +
staleWarn +
"只输出 JSON（无其他文字），字段说明：\n" +
"pacing=continue(保持)|escalate(升温)|breathe(喘息)|transition(转场)；\n" +
"beat=一句话剧情走向，只写世界/NPC 发生什么；\n" +
"delayed=延迟事件卡 {after:N轮后, beat:事件}，想埋雷几轮后引爆时用，否则 null；\n" +
"npc=本轮可短暂开口的配角数组 [{name,intent}]，最多 2 人，name 必须来自上面的可调度名单，没有就 []；\n" +
"ban=本轮禁令数组，如「不许让新人物突然登场」。\n" +
'{"pacing":"continue","beat":"…","delayed":null,"npc":[],"ban":[]}';
}

/* ---------- LLM 调用（可被测试 stub：RP_DIRECTOR._complete） ---------- */
function defaultComplete(cfg, messages){
if(typeof RP_NET=== "undefined" ||!RP_NET.complete) return Promise.reject(new Error("RP_NET missing"));
if(typeof LLM !== "undefined") cfg=LLM.resolve("director");
var model = typeof LLM !== "undefined" ? cfg.model : directorModel(cfg);
return RP_NET.complete({base: cfg.base, key: cfg.key}, messages, 0.7, model, {maxTokens: 400});
}
var api = null; /* 后面赋值，供内部调用可 stub 的 _complete */
function callLLM(cfg, messages){
var f = (api && api._complete) || defaultComplete;
return f(cfg, messages);
}

async function runDirector(chatId, st, o, forceStale){
var prompt = buildPrompt(chatId, st, o, forceStale);
var raw = await callLLM(o.cfg, [{role: "system", content: prompt}]);
var d = parseOutput(raw, o.castNames);
if(!d) return null;
if(d.beat &&!sovereignOk(d.beat)) d.beat = ""; /* 主权过滤：越界 beat 直接丢弃 */
if(d.beat && d.beat.length > 160) d.beat = d.beat.slice(0, 160) + "…";
/* 配角调度开关默认开: 关着就当导演没点名, 不注入 NPC */
if(!gcfg().npcCast) d.npc = [];
return d;
}

/* ---------- 注入文本渲染（compact briefing，几十 token） ---------- */
function renderBrief(d){
var lines = ["【导演】", "节奏：" + (PACING_CN[d.pacing] || "保持")];
if(d.beat) lines.push("剧情走向：" + d.beat);
if(d.npc && d.npc.length) lines.push("可出场配角：" + d.npc.map(function(n){ return n.name; }).join("、"));
if(d.ban && d.ban.length) lines.push("禁令：" + d.ban.join("；"));
lines.push("（以上为幕后剧情规划，只调度世界与 NPC，绝不替玩家做决定；本块不对用户可见）");
return lines.join("\n");
}
function renderEventBlock(beats){
return "【导演·事件】此前埋下的事件现在发生了，请自然地写入叙事（不要生硬转折）：\n" +
beats.map(function(b, i){ return (i+1) + ". " + b;}).join("\n");
}

/* ---------- 主入口：每轮用户消息后调用，返回本轮要注入扮演 prompt 的文本 ---------- */
async function onUserMessage(chatId, o){
o = o || {};
if(!enabled()) return "";
var cfg = o.cfg || {};
if(!cfg.base ||!cfg.key) return ""; /* 未配 API：静默跳过 */
var st = ensure(chatId);
if(!st) return '';
st.msgCount++;
st.lastNpc = []; /* 每轮清空: 只有本轮导演真点名才留下 */
var out = [];
/* 1. 延迟事件卡引爆 */
var fired = fireDue(st);
if(fired.length){
out.push(renderEventBlock(fired));
st.roundsSinceEvent = 0;
}
/* 2. 是否触发导演调用 */
var c = gcfg();
var tier = c.directorTier || "sentinel";
var every = Math.max(1, c.directorEvery|0 || 5);
var staleN = Math.max(3, c.directorStale|0 || 8);
var forceStale = st.roundsSinceEvent >= staleN; /* 停滞强制升级（NovelOS Rule 13 思路） */
var due = (tier === "full") || (st.msgCount % every === 0);
if(due || forceStale){
try{
var d = await runDirector(chatId, st, o, forceStale);
if(d){
if(d.delayed) scheduleDelayed(st, d.delayed);
if(d.npc && d.npc.length) st.lastNpc = d.npc;
/* 停滞强制调用必须把导演的 beat 变成当轮事件，推动正文离开日常循环；
 * 普通定时调用仍只给幕后 brief，避免每次导演检查都强行改写场景。 */
if(forceStale && d.beat) out.push(renderEventBlock([d.beat]));
if(d.beat || (d.ban && d.ban.length)) out.push(renderBrief(d));
st.lastBeat = d.beat || st.lastBeat;
st.lastPacing = d.pacing;
if(d.pacing === "escalate" || d.pacing === "transition" || fired.length) st.roundsSinceEvent = 0;
else st.roundsSinceEvent++;
}else{
if(!fired.length) st.roundsSinceEvent++;
}
}catch(e){
if(!fired.length) st.roundsSinceEvent++;
}
}else if(!fired.length){
st.roundsSinceEvent++;
}
if(!save(chatId, st)) return '';
return out.join("\n\n");
}

/* ---------- HUD：只显示风格，不剧透具体指令 ---------- */
function briefHTML(chatId){
if(!enabled()) return "";
var c = gcfg();
var st = STYLES[c.directorStyle] || STYLES.slowburn;
var ic = (typeof icon!== "undefined")? icon: function(){ return "";};
return '<span class="simchip dirchip simact" title="导演系统运行中（' + esc(st.name) +
'风格）：只规划剧情节奏，不写正文、不替你做决定">' +
ic("clapperboard", 12) + " 导演·" + esc(st.name) + "</span>";
}

api = {
STYLES: STYLES, PACING_CN: PACING_CN,
keyOf: keyOf, get: get, save: save, ensure: ensure, reset: reset,
getNpc: getNpc,
enabled: enabled, gcfg: gcfg, directorModel: directorModel,
sovereignOk: sovereignOk, parseOutput: parseOutput,
judgeTranscript: judgeTranscript, judgePrompt: judgePrompt, verifyJudgePrompt: verifyJudgePrompt, parseJudgeOutput: parseJudgeOutput, classifyIntent: classifyIntent,
validateOptions: validateOptions, validateCandidate: validateCandidate, anchorFor: anchorFor, renderAnchor: renderAnchor,
judgeNode: judgeNode,
scheduleDelayed: scheduleDelayed, fireDue: fireDue,
buildPrompt: buildPrompt, recentText: recentText, simLine: simLine, castRosterText: castRosterText,
renderBrief: renderBrief, renderEventBlock: renderEventBlock,
onUserMessage: onUserMessage, briefHTML: briefHTML,
_complete: null /* 测试可 stub：D._complete = async (cfg, msgs)=> "..." */,
};
return api;
})();
