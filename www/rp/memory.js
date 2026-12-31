/* RP 引擎 v2 记忆管理 (v2: 借鉴 RUBY Step7-10 的三层记忆设计)
* 状态: {mood:{state,filter}, short:[{id,time,fact,view}], long:"", up_to, updatedAt}
* - 心境 mood: 每周期从最新剧情定性, 注入 prompt 并给记忆"染色"
* - 短期 short: 最多 30 条, 每条 {时间, 主观事实, 此刻看法}; 心情变化时可改写"此刻看法"(反刍)
* - 长远 long: 队列挤出的旧记忆压成的模糊印象, 保留人脑式失真感
* 闭环: 读取上次输出 -> 更新 -> 输出完整新状态 (输出即下次输入)
* 分析失败绝不打断聊天, 下次周期重试。
*/
const RP_MEM = (function(){
"use strict";
var memKey = function(r, n){ return "nd_mem2_" + r + "_" + n;};
var SHORT_MAX = 30;

function get(runId, name){
/* v37 性能: 解析缓存（挂在函数对象上，兼容按段抽取的测试）。
 * 同一轮消息里 maybeAnalyze / renderBudgeted / retrieveApex 会各读一次，
 * 原先每次都 JSON.parse 整份记忆；现在按原始串命中缓存。 */
var key = memKey(runId, name), raw = null;
try {
raw = localStorage.getItem(key);
if(raw == null){ get.__key = key; get.__raw = null; get.__data = null; return null; }
if(get.__key === key && get.__raw === raw) return get.__data;
var v = JSON.parse(raw) || null;
get.__key = key; get.__raw = raw; get.__data = v;
return v;
}
catch(e){
/* 损坏的原始串不能清掉本角色最后一份成功解析的内存副本；缓存按角色键隔离。 */
var cached = get.__key === key && get.__data != null ? get.__data : null;
if(cached) get.__raw = raw;
typeof RP_WARN!=="undefined"&&RP_WARN.saveFail(cached ? "长期记忆读取失败，已回退到上次成功的内存副本" : "长期记忆读取失败", e);
return cached;
}
}
/* Mutation reads never use the display fallback and never expose the cached object. */
function readForUpdate(runId, name){
var raw = localStorage.getItem(memKey(runId, name));
if(raw == null) return null;
var st = JSON.parse(raw);
if(!st || typeof st !== "object" || Array.isArray(st)) throw new Error("invalid memory snapshot");
return st;
}
function mutableState(runId, name){
try { return readForUpdate(runId, name); } catch(e){ return null; }
}
/* 配额异常路径：三库各裁一个最旧逻辑条目，永久事件仍按 pruneEvents 保留；
 * long 最旧内容在前，裁掉前半。只在原写失败后构造瘦身副本，不改调用方对象。 */
function slimForRetry(m){
var src = m && typeof m === "object" ? m : {}, slim = {}, k;
for(k in src) slim[k] = src[k];
var apex = _apexW();
["profile3", "record3"].forEach(function(key){
var arr = Array.isArray(src[key]) ? src[key] : null;
if(!arr || !arr.length) return;
if(!apex){ slim[key] = arr.slice(1); return; }
var keep = RP_APEX.latestOf(arr).length - 1;
slim[key] = keep > 0 ? RP_APEX.capLogical(arr, keep) : [];
});
var events = Array.isArray(src.event3) ? src.event3 : null;
if(events && events.length){
var latest = apex ? RP_APEX.latestOf(events) : events;
var keep = latest.length - 1;
slim.event3 = keep > 0 ? pruneEvents(events, keep) : ((latest[0] && latest[0].perm) ? events : []);
}
var long = String(src.long || "");
if(long) slim.long = long.slice(Math.ceil(long.length / 2));
return slim;
}
function save(runId, name, m, strict){
if(m && m.migrated3) m = isolatePending(m);
var key = memKey(runId, name);
try {
var s = JSON.stringify(m);
localStorage.setItem(key, s);
get.__key = key; get.__raw = s; get.__data = m;   /* 同步刷新缓存 */
return true;
}
catch(e){
if(strict) return false;
try {
var slim = slimForRetry(m), retryRaw = JSON.stringify(slim);
localStorage.setItem(key, retryRaw);
get.__key = key; get.__raw = retryRaw; get.__data = slim;
return true;
} catch(e2){
typeof RP_WARN!=="undefined"&&RP_WARN.saveFail("长期记忆保存失败（瘦身重试后仍失败）", e2);
return false;
}
}
}
function clear(runId, name){
try {
  var key = memKey(runId, name);
  localStorage.removeItem(key);
  if(localStorage.getItem(key) != null) return false;
  if(get.__key === key){ get.__key = null; get.__raw = null; get.__data = null; }
  return true;
} catch(e){ console.warn('[fusheng]', e && e.message || e); return false; }
}
function cycle(){
try {
var rc = JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "{}");
return Math.max(5, parseInt(rc.memCycle) || 10);
} catch(e){ return 10;}
}

/* 单条记忆格式化 */
function fmtItem(m){
var s = "- " + (m.time? m.time + " ": "") + (m.fact || "");
if(m.view) s += "【此刻看法: " + m.view + "】";
return s;
}

/* AIRP D2: citation text is only trusted after it is anchored in the analyzed source. */
function normalizeCitationText(text){
  return String(text == null ? "" : text).replace(/[\s\u200b\ufeff]+/g, "");
}
function citationSources(evidence){
  if(Array.isArray(evidence)) return evidence;
  if(!evidence || typeof evidence !== "object") return [];
  return evidence.sources || evidence.messages || evidence.history || evidence.chunks || [];
}
function citationSourceId(src){
  if(!src || typeof src !== "object") return null;
  var id = src.sourceId != null ? src.sourceId : (src.id != null ? src.id : (src.mid != null ? src.mid : src.revisionId));
  return id == null || id === "" ? null : String(id);
}
function citationSourceText(src){
  if(src == null) return "";
  if(typeof src === "string") return src;
  return src.content != null ? String(src.content) : (src.text != null ? String(src.text) : (src.body != null ? String(src.body) : ""));
}
function verifyCitation(quote, evidence){
  var text = quote && typeof quote === "object" ? quote.text : quote;
  text = String(text == null ? "" : text);
  if(!text.trim()) return {status: "unverifiable", reason: "empty-quote"};
  var sources = citationSources(evidence);
  if(!sources.length) return {status: "unverifiable", reason: "no-source"};
  var wanted = quote && typeof quote === "object" && quote.sourceId != null ? String(quote.sourceId) : null;
  var needle = normalizeCitationText(text), matched = null, sourceMatched = false;
  for(var i = 0; i < sources.length; i++){
    var src = sources[i], sid = citationSourceId(src);
    if(wanted != null && sid !== wanted) continue;
    sourceMatched = true;
    if(needle && normalizeCitationText(citationSourceText(src)).indexOf(needle) >= 0){ matched = {sourceId: sid}; break; }
  }
  if(!matched) return {status: "rejected", reason: sourceMatched ? "quote-not-found" : "source-not-found"};
  return {status: "verified", sourceId: matched.sourceId, text: text};
}
function inheritCitation(dst, src){
  if(!dst || !src || src.quote == null) return dst;
  dst.quote = typeof src.quote === "object" ? JSON.parse(JSON.stringify(src.quote)) : String(src.quote);
  if(src.quoteStatus) dst.quoteStatus = src.quoteStatus;
  if(src.quoteSourceId != null) dst.quoteSourceId = src.quoteSourceId;
  return dst;
}
function applyCitation(dst, src, evidence, audit){
  if(!dst || !src || src.quote == null) return dst;
  var result = verifyCitation(src.quote, evidence);
  audit.checked++;
  if(result.status === "verified"){
    dst.quote = typeof src.quote === "object" ? JSON.parse(JSON.stringify(src.quote)) : String(src.quote);
    dst.quoteStatus = "verified";
    if(result.sourceId != null) dst.quoteSourceId = result.sourceId;
    audit.verified++;
  }else{
    if(result.status === "unverifiable"){
      /* 无证据时保留原始引文，但明确标为未核验；有证据的伪造引文仍会被丢弃。 */
      dst.quote = typeof src.quote === "object" ? JSON.parse(JSON.stringify(src.quote)) : String(src.quote);
      dst.quoteStatus = "unverifiable";
    }else{
      delete dst.quote;
      dst.quoteStatus = "rejected";
    }
    dst.quoteReason = result.reason;
    audit[result.status === "unverifiable" ? "unverifiable" : "rejected"]++;
  }
  return dst;
}

/* AIRP D1: 记忆证据元数据只保留可序列化副本，老条目没有这些字段时不补空对象。 */
function cloneEvidence(v){
try { return v == null ? v : JSON.parse(JSON.stringify(v)); }
catch(e){ return typeof v === "string" ? v : null; }
}
function copyEvidence(dst, src){
if(!dst || !src) return dst;
["knowledge", "quote", "citations"].forEach(function(k){
if(src[k] != null) dst[k] = cloneEvidence(src[k]);
});
return dst;
}
function perspectiveIds(p){
if(!p) return [];
var ids = p.characterIds || p.characters || p.names || p.name;
if(!Array.isArray(ids)) ids = ids == null || ids === "" ? [] : [ids];
return ids.map(function(x){ return String(x); }).filter(Boolean);
}
function perspectiveWorlds(p){
if(!p) return [];
var vals = [p.worldId, p.runId, p.world];
return vals.filter(function(x){ return x != null && x !== ""; }).map(function(x){ return String(x); });
}
var KNOWLEDGE_LAYERS = ["direct", "heard", "rumor", "director"];
var KNOWLEDGE_LAYER_LABELS = {direct: "亲历", heard: "听闻", rumor: "传闻", director: "导演全知"};
var RUMOR_SRC_RE = /传闻|谣言|风声|坊间|道听途说|未经证实|流言|rumor|rumour|gossip|hearsay/i;
var HEARD_SRC_RE = /听闻|听说|告知|转述|旅人|旁人|别人说|据说|推查|heard|told|traveler|secondhand|investigation/i;
var DIRECT_SRC_RE = /亲历|目击|亲眼|当场|亲身|witness|direct|firsthand|experienced/i;
var PRIVATE_WORLD_WORDS = ["private", "secret", "角色", "私密", "personal"];
var SHARED_WORLD_WORDS = ["shared", "public", "world", "global", "共享", "公开"];

function normalizeLayerName(raw){
var s = String(raw == null ? "" : raw).trim().toLowerCase();
if(!s) return "";
if(["direct", "witness", "experienced", "firsthand", "亲历", "目击", "亲眼"].indexOf(s) >= 0) return "direct";
if(["heard", "told", "traveler", "secondhand", "investigation", "听闻", "告知", "转述", "听说", "推查"].indexOf(s) >= 0) return "heard";
if(["rumor", "rumour", "gossip", "hearsay", "suspect", "传闻", "谣言", "风声", "坊间", "道听途说"].indexOf(s) >= 0) return "rumor";
if(["director", "omniscient", "gm", "sealed", "secret_blueprint", "导演", "导演全知", "全知", "封存", "底牌"].indexOf(s) >= 0) return "director";
return "";
}
function knowledgeLayerLabel(layer){
return KNOWLEDGE_LAYER_LABELS[normalizeLayerName(layer) || "direct"] || "亲历";
}
function normalizeKnowledge(entryOrK){
var isEntry = entryOrK && typeof entryOrK === "object" && (
  Object.prototype.hasOwnProperty.call(entryOrK, "knowledge") ||
  Object.prototype.hasOwnProperty.call(entryOrK, "text") ||
  Object.prototype.hasOwnProperty.call(entryOrK, "topic") ||
  Object.prototype.hasOwnProperty.call(entryOrK, "gist") ||
  Object.prototype.hasOwnProperty.call(entryOrK, "content")
);
var k = isEntry ? entryOrK.knowledge : entryOrK;
if(typeof k === "string" || typeof k === "boolean") k = {world: k};
var obj = (k && typeof k === "object") ? k : {};
var rawLayer = obj.layer != null ? obj.layer : (obj.level != null ? obj.level : (isEntry && entryOrK.layer != null ? entryOrK.layer : ""));
var source = String(obj.source != null ? obj.source : (isEntry && entryOrK.knowledgeSource != null ? entryOrK.knowledgeSource : "")).trim();
var sealed = !!(obj.sealed === true || (isEntry && entryOrK.sealed === true));
var secretCard = !!(obj.secretCard === true || (isEntry && entryOrK.secretCard === true) ||
  ["secret_card", "trump_card", "hidden_agenda", "底牌"].indexOf(String(obj.kind || "").toLowerCase()) >= 0);
var stageIdx = typeof obj.stageIdx === "number" && isFinite(obj.stageIdx) ? obj.stageIdx
  : (isEntry && typeof entryOrK.stageIdx === "number" && isFinite(entryOrK.stageIdx) ? entryOrK.stageIdx
  : (typeof obj.unlockStageIdx === "number" && isFinite(obj.unlockStageIdx) ? obj.unlockStageIdx
  : (isEntry && typeof entryOrK.unlockStageIdx === "number" && isFinite(entryOrK.unlockStageIdx) ? entryOrK.unlockStageIdx : null)));
var layer = normalizeLayerName(rawLayer);
if(sealed || layer === "director"){
  layer = "director";
}else if(!layer){
  if(source && RUMOR_SRC_RE.test(source)) layer = "rumor";
  else if(source && HEARD_SRC_RE.test(source)) layer = "heard";
  else layer = "direct";
}else if(layer === "direct" && source && RUMOR_SRC_RE.test(source) && !DIRECT_SRC_RE.test(source)){
  layer = "rumor";
}
var world = obj.world;
var isPrivate = !!(obj.private === true || obj.secret === true || world === false ||
  (world != null && PRIVATE_WORLD_WORDS.indexOf(String(world).toLowerCase()) >= 0));
var owner = String(obj.owner || obj.subject || (isEntry && (entryOrK.owner || entryOrK.subject)) || "").trim();
var characterIds = Array.isArray(obj.characterIds)
  ? obj.characterIds.map(function(x){ return String(x); }).filter(Boolean)
  : [];
if(!characterIds.length && owner && (isPrivate || secretCard)) characterIds = [owner];
return {
  layer: layer,
  world: world,
  characterIds: characterIds,
  owner: owner,
  source: source,
  sealed: sealed,
  stageIdx: stageIdx,
  secretCard: secretCard,
  isPrivate: isPrivate,
  explicit: !!(k != null || sealed || secretCard || stageIdx != null || rawLayer)
};
}
function isDirectorPerspective(p){
if(!p || typeof p !== "object") return false;
return p.omniscient === true || p.role === "director" || p.mode === "director";
}
function perspectiveStageIdx(p){
if(!p || typeof p !== "object") return null;
if(typeof p.stageIdx === "number" && isFinite(p.stageIdx)) return p.stageIdx;
if(typeof p.currentStageIdx === "number" && isFinite(p.currentStageIdx)) return p.currentStageIdx;
return null;
}
function knowledgeAccess(entry, perspective){
var nk = normalizeKnowledge(entry);
if(!nk.explicit) return {ok: true, reason: "selected", layer: nk.layer, source: nk.source};
var dirView = isDirectorPerspective(perspective);
if(dirView) return {ok: true, reason: "selected", layer: nk.layer, source: nk.source};
/* 1. 封存后续幕：sealed 或 stageIdx 超过当前幕，绝不进入非导演视角 */
var curStage = perspectiveStageIdx(perspective);
if(nk.sealed || (nk.stageIdx != null && curStage != null && nk.stageIdx > curStage)){
  return {ok: false, reason: "sealed-future", layer: "director", source: nk.source};
}
/* 2. 导演全知层：绝不进入角色上下文（即使未传 perspective 也拦截，防止裸调用漏给角色） */
if(nk.layer === "director"){
  return {ok: false, reason: "director-only", layer: "director", source: nk.source};
}
/* 3. 角色底牌：仅所属本人可见，他人/配角/无 perspective 一律拦截 */
if(nk.secretCard){
  var scIds = perspectiveIds(perspective);
  if(!nk.characterIds.length || !scIds.some(function(id){ return nk.characterIds.indexOf(id) >= 0; })){
    return {ok: false, reason: "secret-card", layer: nk.layer, source: nk.source};
  }
}
if(!perspective) return {ok: true, reason: "selected", layer: nk.layer, source: nk.source};
var ids = perspectiveIds(perspective), worlds = perspectiveWorlds(perspective);
/* 4. 私密记忆隔离：无明确授权名单时一律不可见，修补旧代码 privateWorld+空characterIds 漏给配角的漏洞 */
if(nk.isPrivate){
  if(!ids.length || !nk.characterIds.length) return {ok: false, reason: "perspective-filtered", layer: nk.layer, source: nk.source};
  if(!ids.some(function(id){ return nk.characterIds.indexOf(id) >= 0; }))
    return {ok: false, reason: "perspective-filtered", layer: nk.layer, source: nk.source};
}else if(nk.characterIds.length){
  if(!ids.some(function(id){ return nk.characterIds.indexOf(id) >= 0; }))
    return {ok: false, reason: "perspective-filtered", layer: nk.layer, source: nk.source};
}
/* 5. 世界边界：非共享世界 ID 与当前视角不符时拦截 */
if(nk.world != null && !nk.isPrivate && typeof nk.world !== "boolean"){
  var ws = String(nk.world), shared = SHARED_WORLD_WORDS.indexOf(ws.toLowerCase()) >= 0;
  if(!shared && worlds.length && worlds.indexOf(ws) < 0)
    return {ok: false, reason: "perspective-filtered", layer: nk.layer, source: nk.source};
}
return {ok: true, reason: "selected", layer: nk.layer, source: nk.source};
}
function knowledgeVisible(entry, perspective){
return knowledgeAccess(entry, perspective).ok;
}
function annotateByKnowledge(text, entry){
var s = String(text == null ? "" : text);
if(!s) return s;
var nk = normalizeKnowledge(entry);
if(nk.layer === "heard"){
  if(s.indexOf("【听闻") >= 0) return s;
  return s + " 【听闻" + (nk.source ? "·来源：" + nk.source : "") + "；非亲历，勿当作亲历事实】";
}
if(nk.layer === "rumor"){
  if(s.indexOf("【传闻") >= 0) return s;
  return s + " 【传闻" + (nk.source ? "·来源：" + nk.source : "") + "；未经证实，勿当作亲历事实】";
}
return s;
}
/* 听闻/传闻防误升级为亲历：旧条目为 heard/rumor 时，除非新写入显式声明 direct 且来源非传闻/转述词，否则保持原分层。 */
function mergeKnowledgeLayer(prevK, nextK){
if(prevK == null && nextK == null) return null;
if(prevK == null) return cloneEvidence(nextK);
var p = normalizeKnowledge(prevK);
if(nextK == null) return cloneEvidence(prevK);
var nextObj = (typeof nextK === "object" && !Array.isArray(nextK)) ? nextK : {world: nextK};
var n = normalizeKnowledge(nextObj);
var explicitNextLayer = normalizeLayerName(nextObj.layer != null ? nextObj.layer : nextObj.level);
var out = cloneEvidence(typeof prevK === "object" && !Array.isArray(prevK) ? prevK : {}) || {};
for(var k in nextObj) if(Object.prototype.hasOwnProperty.call(nextObj, k)) out[k] = cloneEvidence(nextObj[k]);
if(p.layer === "director" || n.layer === "director"){
  out.layer = "director";
}else if(p.layer === "rumor" || p.layer === "heard"){
  var nextSrc = String(nextObj.source || "").trim();
  var srcIsRumor = !!(nextSrc && RUMOR_SRC_RE.test(nextSrc) && !DIRECT_SRC_RE.test(nextSrc));
  var srcIsHeard = !!(nextSrc && HEARD_SRC_RE.test(nextSrc) && !DIRECT_SRC_RE.test(nextSrc));
  var allowDirect = explicitNextLayer === "direct" && !srcIsRumor && !srcIsHeard && (!!nextSrc ? !RUMOR_SRC_RE.test(nextSrc) : false);
  if(allowDirect){
    out.layer = "direct";
    out.upgradedFrom = p.layer;
  }else if(p.layer === "rumor" && explicitNextLayer === "heard" && !srcIsRumor){
    out.layer = "heard";
    out.upgradedFrom = "rumor";
  }else{
    out.layer = p.layer;
    if(!out.source && p.source) out.source = p.source;
    else if(p.source && (!nextSrc || !explicitNextLayer)) out.source = p.source;
  }
}else{
  out.layer = explicitNextLayer || n.layer || p.layer;
}
if(p.sealed) out.sealed = true;
if(p.secretCard) out.secretCard = true;
if(!out.source && p.source) out.source = p.source;
return out;
}
function memoryVisibility(entry, perspective){
if(!entry || entry.deleted || entry.void || entry.status === "deleted") return {ok: false, reason: "deleted"};
if(entry && entry.supersededBy != null && entry.supersededBy !== "") return {ok: false, reason: "superseded"};
if(entry.pending || entry.status === "pending") return {ok: false, reason: "pending"};
var acc = knowledgeAccess(entry, perspective);
if(!acc.ok) return {ok: false, reason: acc.reason, layer: acc.layer};
return {ok: true, reason: "selected", layer: acc.layer, source: acc.source};
}

/* scout3: 记忆进入 prompt 前的适用性闸。
 * 记忆仍保存在三库/版本链中；本函数只决定本轮是否使用，并返回可审阅原因码。 */
var MEMORY_GATE_OPEN = /(?:open|ongoing|unresolved|unfinished|pending|active|未了|未完|进行中|待办|承诺|目标|约定|尚未|未解决)/i;
var MEMORY_GATE_RESOLVED = /^(?:resolved|completed|closed|done|已解决|已完成|已关闭|结束)$/i;
function memoryEntryText(entry){
if(!entry || typeof entry !== "object") return String(entry == null ? "" : entry);
return [entry.text, entry.fact, entry.topic, entry.state, entry.gist, entry.subject,
  entry.location, entry.participants, entry.agreements, entry.goal && entry.goal.text].filter(function(x){ return x != null; }).join(" ");
}
function memoryContextText(opts){
opts = opts || {};
return [opts.query, opts.scene, opts.topic, opts.currentTask, opts.task, opts.line,
  Array.isArray(opts.presentCharacters) ? opts.presentCharacters.join(" ") : opts.presentCharacters].filter(function(x){ return x != null && String(x).trim(); }).join(" ");
}
function memoryTerms(text){
var s = String(text || "").toLowerCase(), out = [], seen = {};
var words = s.match(/[a-z0-9_]{2,}|[\u4e00-\u9fff\u3400-\u4dbf]{2}/g) || [];
words.forEach(function(w){ if(!seen[w]){ seen[w] = 1; out.push(w); } });
return out;
}
function memoryRelevance(entry, opts){
opts = opts || {};
/* 相关性硬闸只认显式适用性上下文（场景/话题/当前任务/在场人物）。
 * 裸 query 是用户本轮原话，只作排序/表达信号：拿它硬淘汰会把与本句无共同
 * bigram 的连续性记忆（人名关系/旧约/细节）整批误杀（清安录 Q1/Q8 回归）。 */
var explicitCtx = [opts.scene, opts.topic, opts.currentTask, opts.task,
  Array.isArray(opts.presentCharacters) ? opts.presentCharacters.join(" ") : opts.presentCharacters]
  .filter(function(x){ return x != null && String(x).trim(); }).join(" ");
var ctx = memoryContextText(opts);
/* 纯时间/疑问套话不构成主题，不能借适用性闸淘汰三库的通用连续性记忆。
 * 具体场景词仍保留，用于拦截真正无关的旧事。 */
var query = String(ctx || "").replace(/之前|以前|那次|那天|当时|后来|然后|发生|什么|怎么|哪里|哪个|是否|已经|现在|上次|昨天|前天|经过|事情|告诉|知道|记得|时间/g, " ");
var terms = memoryTerms(query), text = String(memoryEntryText(entry)).toLowerCase(), hits = 0;
terms.forEach(function(t){ if(text.indexOf(t) >= 0) hits++; });
return {hasContext: memoryTerms(explicitCtx).length > 0 && terms.length > 0, hits: hits, terms: terms};
}
function memoryContinuity(entry){
if(!entry || typeof entry !== "object") return false;
if(entry.unfinished === true || entry.unresolved === true || entry.open === true || entry.active === true) return true;
if(entry.goal && typeof entry.goal === "object" && String(entry.goal.status || "").toLowerCase() === "open") return true;
if(MEMORY_GATE_OPEN.test(String(entry.status || ""))) return true;
return false;
}
function assessApplicability(entry, opts){
opts = opts || {};
var vis = memoryVisibility(entry, opts.perspective), now = opts.now != null ? Number(opts.now) : Date.now();
if(!vis.ok) return {ok: false, reason: vis.reason, expression: "暂不提", layer: vis.layer || "direct", relevance: 0};
var sourceHistory = Array.isArray(opts.history) ? opts.history : null;
if(entry && entry.src && sourceHistory && sourceStatus(entry, sourceHistory) === "invalid")
  return {ok: false, reason: "source-invalid", expression: "暂不提", layer: vis.layer || "direct", relevance: 0};
if(entry && ((entry.supersededBy != null && entry.supersededBy !== "") || entry.replacedBy != null || entry.invalidated === true || entry.obsolete === true))
  return {ok: false, reason: "superseded", expression: "暂不提", layer: vis.layer || "direct", relevance: 0};
var status = String(entry && entry.status || "").trim();
if(entry && (entry.validUntil != null || entry.expiresAt != null)){
  var expiry = Date.parse(entry.validUntil || entry.expiresAt);
  if(isFinite(expiry) && expiry < now && !memoryContinuity(entry))
    return {ok: false, reason: "expired", expression: "暂不提", layer: vis.layer || "direct", relevance: 0};
}
if(entry && MEMORY_GATE_RESOLVED.test(status) && !memoryContinuity(entry))
  return {ok: false, reason: "resolved-stale", expression: "暂不提", layer: vis.layer || "direct", relevance: 0};
var rel = memoryRelevance(entry, opts), continuity = memoryContinuity(entry);
if(rel.hasContext && rel.hits === 0 && !continuity && !entry.alwaysRelevant && !entry.perm && !entry.pin)
  return {ok: false, reason: "irrelevant", expression: "暂不提", layer: vis.layer || "direct", relevance: 0};
var expression = continuity && rel.hits === 0 ? "侧面带出" : (rel.hits > 0 ? "直述" : "侧面带出");
return {ok: true, reason: "selected", expression: expression, continuity: continuity,
  layer: vis.layer || "direct", source: vis.source || "", relevance: rel.hits};
}

/* token 估算 (与 RP_PROMPT.estTokens 同公式: 1 汉字 ≈ 1.6 token) */
function estTokens(s){
s = String(s || "");
var zh = (s.match(/[\u4e00-\u9fff\u3400-\u4dbf]/g) || []).length;
var en = (s.match(/[A-Za-z]+/g) || []).length;
var rest = Math.max(0, s.length - zh - en * 4);
return Math.ceil(zh * 1.6 + en * 1.3 + rest * 0.5);
}

/* P0-1: 三池预算比例 (近期/长远/重要), 设置页 nd_rp_cfg_v1.memPoolRatio 可调, 默认 "50/30/20" */
function memPoolRatio(){
try {
var rc = JSON.parse(localStorage.getItem("nd_rp_cfg_v1") || "{}");
var s = String(rc.memPoolRatio || "50/30/20");
var p = s.split("/").map(function(x){ return parseInt(x, 10); });
if(p.length === 3 && p.every(function(x){ return x >= 0 && isFinite(x); }) && (p[0] + p[1] + p[2]) > 0)
return {recent: p[0], similar: p[1], important: p[2]};
} catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {recent: 50, similar: 30, important: 20};
}

/* ============ LeanMem 三库记忆 (arXiv:2608.03463): 按可压缩性/时间动态/保真要求分流 ============
 * profile3: 稳定事实 [{id, text, updatedAt, fromPin}] 上限 20, 只追加/覆盖, 极少变更
 * event3: 带时间锚事件 [{id, topic, t_anchor, state, merged, updatedAt}] 上限 40,
 *         唯一允许跨周期"演化合并"的库 (同类 topic 合并成 temporal state)
 * record3: 轻量 gist + 原文指针 [{id, gist, msg_from, msg_to, legacy}] 上限 60, 只追加不改写
 * 开关: 设置页 leanmem (默认开); getRpCfg 不存在时(老测试上下文)走旧三池路径。 */
var PROFILE3_MAX = 20, EVENT3_MAX = 40, RECORD3_MAX = 60;
/* 第 3 项 (Talkie memory_profile_*): event3 可选结构化字段; profile3 relationship 段 */
var EVENT_STRUCT_FIELDS = ["location", "participants", "agreements", "type", "status",
  "emotionalTone", "attitudeToUser", "relationshipImpact"];
var REL_FIELDS = ["stage", "boundaries", "type", "communicationPreferences", "currentLocation"];
/* 第 4 项 (C.AI Facts): 自动事实分类 + 总量上限(字) */
var FACT_CATS = ["外貌", "怪癖", "关系", "偏好", "其他"];
var FACTS_MAX_CHARS = 2000;
function pickStructFields(src, fields, maxLen){
  var r = null;
  (fields || []).forEach(function(k){
    var v = String((src && src[k]) || "").trim().slice(0, maxLen || 80);
    if(v){ (r = r || {})[k] = v; }
  });
  return r;
}
/* 合并结构化字段: 事件演化时新值覆盖旧值; 新事件没提到的字段保留旧值。
 * (旧行为只填空位, 已兑现/已取消的 status/agreements 永远停在旧状态) */
function mergeStructFields(dst, src, fields){
  if(!src) return;
  (fields || []).forEach(function(k){
    if(src[k] != null && String(src[k]).trim()) dst[k] = src[k];
  });
}
/* profile3 条目是否为 Facts (自动/手动事实), 区别于稳定事实 */
function isFactEntry(p){ return !!(p && p.fact); }
function factsOf(st, history){
  var p3 = (st && st.profile3) || [];
  /* APEX 开时必须先收最新版再筛（2026-11-24 实测缺陷：editFact 追加 v2 后，
   * getFacts 把新旧两版都当事实返回、factsChars 翻倍，相册事实区新旧并列）；
   * 作废（void）条目不算事实。 */
  if(_apexW()) p3 = RP_APEX.latestOf(p3);
  return p3.filter(function(p){ return isFactEntry(p) && !(p && p.void) &&
    (!Array.isArray(history) || sourceStatus(p, history) !== "invalid"); });
}
function factsChars(st, history){
  var n = 0;
  factsOf(st, history).forEach(function(p){ n += String(p.text || "").length; });
  return n;
}
function getFacts(st, history){
  var fs = factsOf(st, history);
  return {auto: fs.filter(function(f){ return f.auto; }),
          manual: fs.filter(function(f){ return !f.auto; })};
}
function leanmemOn(){
try{
if(typeof getRpCfg !== "function") return false; // 老测试上下文: 保持旧行为
var c = getRpCfg();
return !c || c.leanmem !== false;
}catch(e){ return false; }
}
/* LeanMem Adaptive Evidence Composition: 按用户问题类型自适应调三池权重 (纯关键词启发式)。
 * 问人设/偏好 -> important 加权; 问过去/时间线 -> recent 加权; 问细节/原话 -> similar 加权。 */
function leanRatio(query, base){
var wI = 1, wR = 1, wS = 1;
var q = String(query || "");
if(q){
if(/你是谁|你的名字|你叫什么|你的性格|性格|你喜欢|喜欢|讨厌|喜好|偏好|人设|我是谁|我的名字|记住我|了解你/.test(q)) wI = 2.2;
else if(/之前|以前|那次|那天|当时|后来|然后|发生|记得|什么时候|时间线|经过|昨天|前天|上次/.test(q)) wR = 2.2;
else if(/原话|怎么说|具体|详细|复述|哪一句|原文|一字|细节|说过什么/.test(q)) wS = 2.2;
}
return {important: base.important * wI, recent: base.recent * wR, similar: base.similar * wS};
}
function nextStoreId(arr){
var m = 0;
(arr || []).forEach(function(x){ if(x && x.id > m) m = x.id; });
return m + 1;
}
/* 纯函数: 从旧 short/long 种子化三库 (不写盘)。pinned -> profile3(fromPin 标记, 展示仍在置顶区);
 * 未置顶 short -> event3; long -> record3 (legacy 标记, similar 池仍走旧"占位"渲染)。 */
function seedStores(st){
st = st || {};
var profile3 = [], event3 = [], record3 = [];
var shorts = Array.isArray(st.short) ? st.short : [];
shorts.forEach(function(m){
if(!m) return;
if(m.pin){
profile3.push({id: nextStoreId(profile3), fromPin: true,
text: String(m.fact || m.view || "").slice(0, 120), updatedAt: Date.now()});
}else{
event3.push({id: nextStoreId(event3), topic: String(m.fact || "").slice(0, 40),
t_anchor: String(m.time || ""), state: String(m.view || m.fact || "").slice(0, 120),
updatedAt: Date.now()});
}
});
var lg = String(st.long || "");
if(lg) record3.push({id: 1, gist: lg.slice(0, 120), msg_from: null, msg_to: null, legacy: true});
st.profile3 = profile3; st.event3 = event3; st.record3 = record3;
st.migrated3 = true;
return st;
}
/* 一次性迁移 (幂等): seedStores + 落盘。不碰 up_to / up_to_msg_id 水位。 */
function migrate3(runId, name, st){
/* Display fallback must never become a newly persisted database. */
try { st = readForUpdate(runId, name) || {}; } catch(e){ return st || {}; }
if(st.migrated3) return st;
seedStores(st);
save(runId, name, st, true);
return st;
}
/* 事件同类判定: topic 共有 bigram >= 3 才合并；两个共有 bigram 仅是共同场景，不足以判同事件。 */
function eventSimilar(a, topicB){
var ba = {}, i, ta = String((a && a.topic) || "");
for(i = 0; i < ta.length - 1; i++) ba[ta.substr(i, 2)] = 1;
var tb = String(topicB || ""), hit = 0;
for(i = 0; i < tb.length - 1; i++) if(ba[tb.substr(i, 2)]) hit++;
return hit >= 3;
}
/* 参与者集合归一: "凌清寒、苏清婉" 与 "苏清婉, 凌清寒" 视为同一组。 */
function peopleSet(s){
var seen = {}, out = [];
String(s || "").split(/[、,，;；\/\s]+/).forEach(function(n){
n = String(n || "").trim();
if(n && !seen[n]){ seen[n] = 1; out.push(n); }
});
out.sort();
return out;
}
/* 事件身份: topic 相似之外, 双方都写了 participants 时必须同一组人。
 * 只是共享"北桥交付钥匙"这类场景串不足以判同事件 (Q5 串记忆)。 */
function eventSame(a, ev){
var topic = (ev && typeof ev === "object") ? ev.topic : ev;
if(!eventSimilar(a, topic)) return false;
var pa = peopleSet(a && a.participants), pb = peopleSet(ev && ev.participants);
if(!pa.length || !pb.length) return true; /* 缺字段时退回 topic 判定, 老数据不误拆 */
if(pa.length !== pb.length) return false;
for(var i = 0; i < pa.length; i++) if(pa[i] !== pb[i]) return false;
return true;
}
/* LeanMem Controlled Writing: 分流输出 profile/event/record; 低信息量周期直接 drop。 */
function buildAnalysisPrompt3(name, cardHint, st, newMsgs, history){
st = st || {};
function valid(arr){
var view = _apexW() ? RP_APEX.latestOf(arr || []) : (arr || []);
return view.filter(function(e){ return e && !e.pending && e.status !== 'pending' && !e.void && (e.supersededBy == null || e.supersededBy === "") && sourceStatus(e, history) !== "invalid"; });
}
var prev = {profile: valid(st.profile3), event: valid(st.event3), record: valid(st.record3)};
return "你是" + name + "的记忆整理者(LeanMem 分流整理)。" + (cardHint ? "人物速写: " + cardHint + "\n" : "") +
"上次整理后的三库状态(JSON, 已截断):\n" + JSON.stringify(prev).slice(0, 4000) + "\n\n" +
"自上次整理以来的新对话:\n" + newMsgs + "\n\n" +
"【第一阶段·内部思考, 禁止输出】\n" +
"1. 过滤: 寒暄(你好/在吗/嗯嗯)、重复、纯表情、无实质信息的轮次直接丢弃, 不记。\n" +
"2. 分流: 剩下的内容按三库归类——\n" +
"   profile 库: 稳定事实(喜好/习惯/身份/与\"我\"的关系进展等), 极少变化, 只写新增或变化的;\n" +
"   facts 自动事实: 本周期新出现的、值得长期记住的细节事实(外貌/怪癖/关系/偏好), 每条带 cat 分类(外貌|怪癖|关系|偏好|其他), 只写新增, 不要重复已有的;\n" +
"   event 库: 发生的事, 写成 topic(10-20字)+t_anchor(相对时间如\"今晚\")+state(30-60字当时状态/结果), 另有可选结构化字段 location/participants/agreements/type/status/emotionalTone/attitudeToUser/relationshipImpact; 可选 knowledge:{world:\"shared|private\",characterIds:[\"可见角色\"]} 与 quote:\"原文出处\"，没有证据时不要编造;\n" +
"   每条 event 再打类型标签 kind, 四选一: 事件/心情/关系/初见(初次见面或第一印象→初见, 情绪状态→心情, 与某人关系变化→关系, 其他→事件);\n" +
"   record 库: 值得回溯原文的细节, 一句话 gist(如关键原话、数字、承诺)。\n" +
"3. 心境: 定性" + name + "此刻的心境(1-2个词)+50-100字此刻看世界的滤镜。\n" +
"【第二阶段·唯一输出】: 只输出一个 JSON, 无其他文字:\n" +
'{"drop":false,"mood":{"state":"1-2个词","filter":"50-100字"},' +
'"profile":["新增稳定事实, 或 {text,knowledge?,quote?}; 无则[]"],' +
'"facts":[{"text":"…","cat":"外貌|怪癖|关系|偏好|其他","knowledge":{"world":"shared|private","characterIds":[]},"quote":"…"}],' +
'"event":[{"topic":"…","t_anchor":"…","state":"…","kind":"事件/心情/关系/初见","location":"…","participants":"…","agreements":"…","type":"…","status":"…","emotionalTone":"…","attitudeToUser":"…","relationshipImpact":"…","knowledge":{"world":"shared|private","characterIds":[]},"quote":"…"}],' +
'"record":["…gist…"]}。' +
"\nprofile 里关系类事实可写成对象: {\"text\":\"…\",\"relationship\":{\"stage\":\"关系阶段\",\"boundaries\":\"关系边界\",\"type\":\"关系类型\",\"communicationPreferences\":\"沟通偏好\",\"currentLocation\":\"当前位置\"}}。" +
"\n每条 profile/facts/event/record 可带 sourceMsgId，必须使用新对话给出的消息 id；record 可为 {gist,sourceMsgId} 对象。" +
"\nevent 结构化字段、facts、relationship 缺失留空字符串或缺省, 不要编造; 无新增则对应数组为 []。" +
"\n若本周期全是低信息量内容(寒暄/重复/无实质), 只输出 {\"drop\":true}。";
}
/* LeanMem 解析: drop -> 三库不动(水位照常推进); 新格式 -> 分流写入;
 * 旧格式(short/long) -> 走旧 parseState 再种子化 (兼容)。msgRange={from,to} 回填 record 指针。 */
/* Keep candidates out of every raw-store reader (including PPA). The parser still
 * returns typed rows for previews. Quarantine before saving or chaining analyses. */
function isolatePending(st){
  var out = st;
  ['profile3','event3','record3'].forEach(function(store){
    var rows = st[store];
    if(!Array.isArray(rows) || !rows.some(function(e){ return e && e.pending === true; })) return;
    if(out === st) out = Object.assign({}, st, {pending:(st.pending || []).slice()});
    out[store] = rows.filter(function(e){
      if(!e || e.pending !== true) return true;
      var key = JSON.stringify([store,e.text,e.relationship,e.topic,e.state,e.gist,e.src && e.src.stamp]);
      if(!out.pending.some(function(x){return x.key === key;}) && (st.reviewed || []).indexOf(key) < 0){
        out.reviewSeq = (out.reviewSeq || 0) + 1;
        out.pending.push({id:out.reviewSeq, key:key, store:store, entry:e, status:'pending'});
      }
      return false;
    });
  });
  return out;
}
function capReviewedRows(rows,store,limit,apex){
  var active=rows.filter(function(e){return !e || !e.pending;});
  if(store === 'event3') active=pruneEvents(active,limit);
  if(apex) active=RP_APEX.capLogical(active,limit);
  else if(store !== 'event3') active=active.slice(-limit);
  var keep=new Set(active);
  return rows.filter(function(e){return (e && e.pending) || keep.has(e);});
}
function review(runId, name, ids, decision){
  var old = mutableState(runId,name);
  if(!old || !Array.isArray(old.pending) || !Array.isArray(ids) || !ids.length ||
      (decision !== 'confirmed' && decision !== 'ignored')) return false;
  var st = JSON.parse(JSON.stringify(old));
  var chosen = st.pending.filter(function(x){ return ids.indexOf(x.id) >= 0; });
  if(chosen.length !== ids.length) return false;
  st.pending = st.pending.filter(function(x){ return ids.indexOf(x.id) < 0; });
  st.reviewed = (st.reviewed || []).concat(chosen.map(function(x){return x.key;})).slice(-100);
  if(decision === 'confirmed'){
    for(var i=0;i<chosen.length;i++){
      var x=chosen[i], store=x.store;
      if(!Object.prototype.hasOwnProperty.call(STORE_PREFIX,store)) return false;
      var rows=st[store], entry=_carryPayload(x.entry), id=nextStoreId(rows);
      delete entry.pending;
      entry.id=id;
      entry.reviewStatus='confirmed';
      rows.push(_apexW() ? RP_APEX.appendVersion(rows,STORE_PREFIX[store],id,entry,true) : entry);
      var limit=store === 'event3' ? EVENT3_MAX : store === 'profile3' ? PROFILE3_MAX : RECORD3_MAX;
      st[store]=capReviewedRows(rows,store,limit,_apexW());
    }
  }
  return save(runId,name,st,true);
}
function completionClaim(text,item,evidence){
  if(!/(?:已(?:经)?(?:完成|修复|解决|修好|做完)|(?:完成|修复|解决|修好|做完)了)/.test(text)) return false;
  if(/助手|助理|我已|我(?:完成|修复)了|assistant/i.test(text)) return true;
  var sources=citationSources(evidence);
  return sources.some(function(m){ return m && m.role === 'assistant' &&
    (item.sourceMsgId != null ? String(msgIdOf(m)) === String(item.sourceMsgId) :
      sources.length === 1 || /(?:已(?:经)?完成|已(?:经)?修复|修复了|完成了)/.test(citationSourceText(m))); });
}
function parseState3(raw, prev, msgRange, citationEvidence){
prev = isolatePending(prev || {});
prev = prev || {};
if(!prev.migrated3) prev = seedStores(prev);
var t = String(raw || "").replace(/```json|```/g, "");
var a = t.indexOf("{"), b = t.lastIndexOf("}");
if(a < 0 || b <= a) return null;
var o;
try { o = JSON.parse(t.slice(a, b + 1)); } catch(e){ return null; }
if(!o || typeof o !== "object") return null;
var isOld = Array.isArray(o.short) && !o.profile && !o.event && !o.record && !("drop" in o);
if(isOld){
var base = parseState(raw, prev); // 旧格式兼容 (short/long/mood)
if(base) return seedStores(base);
return null;
}
var citationAudit = {checked: 0, verified: 0, rejected: 0, unverifiable: 0};
var p3 = (prev.profile3 || []).slice(), e3 = (prev.event3 || []).slice(), r3 = (prev.record3 || []).slice();
var apexW = (typeof RP_APEX !== "undefined") && RP_APEX.on(); // APEX-MEM: 开则只追加版本, 关则覆盖式旧行为
/* 用户作废过的条目（最新版带 void）分析合并时跳过，不许模型下一轮又给救活 */
function _voidIds(arr){ var s = {}; if(apexW) RP_APEX.latestOf(arr).forEach(function(e){ if(e && e.void) s[e.id] = 1; }); return s; }
var p3Void = _voidIds(p3), e3Void = _voidIds(e3);
/* appendVersion 会把 payload 的字段盖到版本对象上, id 必须走 logicalId 参数, 故剥掉 */
function p3payload(rec){ var o = {}; for(var k in rec) if(k !== "id") o[k] = rec[k]; return o; }
if(!o.drop){
/* profile: 只追加/覆盖 (精确文本匹配 -> 替换, 扩展/收缩文本均作为新条目, 避免子串吞并);
 * 条目可为字符串或 {text, relationship} 对象 (第 3 项: relationship 段 stage/boundaries/type/communicationPreferences/currentLocation) */
(o.profile || []).forEach(function(it){
var tx, rel = null;
if(it && typeof it === "object"){ tx = String(it.text || "").slice(0, 120); rel = pickStructFields(it.relationship, REL_FIELDS, 60); }
else tx = String(it || "").slice(0, 120);
if(!tx) return;
var found = -1, foundVoid = false;
var risky = !!rel || /(?:恋人|情侣|夫妻|订婚|结婚|分手|确立关系|恋爱关系|男女朋友|关系(?:升温|破裂|确定))/.test(tx) || completionClaim(tx,it,citationEvidence);
var requestedRevision = it && typeof it === "object" ? (it.revisionOf || it.revisesId || it.supersedesId) : null;
for(var i = 0; i < p3.length; i++){
var e = String(p3[i].text || "");
if(p3[i].pending || risky){
  if(e === tx && JSON.stringify(p3[i].relationship || null) === JSON.stringify(rel || null)) return;
  continue;
}
if((requestedRevision != null && String(p3[i].id) === String(requestedRevision)) || e === tx){
if(p3Void[p3[i].id]) foundVoid = true; else { found = i; break; }
}
}
if(found < 0 && foundVoid) return; /* 命中作废条目：用户已删，模型重报也不收 */
function p3rec(base, isNew){
var rec = {id: base.id, fromPin: !!base.fromPin, text: tx, updatedAt: Date.now()};
if(risky) rec.pending = true;
copyEvidence(rec, base);
copyEvidence(rec, it);
inheritCitation(rec, base);
applyCitation(rec, it, citationEvidence, citationAudit);
rec.src = sourceRefForEntry(it, citationEvidence, msgRange) || undefined;
if(found >= 0 && String(base.text || "") !== tx){
  rec.revisionOf = base.id;
  rec.revisionAt = Date.now();
  rec.revisionHistory = Array.isArray(base.revisionHistory) ? base.revisionHistory.slice() : [];
  rec.revisionHistory.push({at: rec.revisionAt, from: String(base.text || ""), to: tx,
    sourceMsgId: rec.src && rec.src.msgId != null ? rec.src.msgId : (it && it.sourceMsgId != null ? it.sourceMsgId : null)});
  if(rec.revisionHistory.length > 12) rec.revisionHistory = rec.revisionHistory.slice(-12);
}
var oldRel = pickStructFields(base.relationship, REL_FIELDS, 60);
var nr = oldRel || rel ? {} : null;
if(nr){ if(oldRel) for(var k in oldRel) nr[k] = oldRel[k];
if(rel) for(var k2 in rel) nr[k2] = rel[k2];
rec.relationship = nr; }
return rec;
}
if(apexW){
if(found >= 0){ var _nr = p3rec(p3[found], false);
p3.push(RP_APEX.appendVersion(p3, "p3", _nr.id, p3payload(_nr), false)); }
else { var _nid = nextStoreId(p3), _nr2 = p3rec({id: _nid}, true);
p3.push(RP_APEX.appendVersion(p3, "p3", _nid, p3payload(_nr2), true)); }
}else{
if(found >= 0){ var keepId = p3[found].id, keepPin = p3[found].fromPin; p3[found] = p3rec(p3[found], false); p3[found].id = keepId; p3[found].fromPin = keepPin; }
else p3.push(p3rec({id: nextStoreId(p3)}, true));
}
});
/* facts 自动区 (第 4 项): maybeAnalyze 抽取的细节事实, 带 cat 分类; 老 profile3 条目无 fact 标记, 读取容错 */
var _fc = factsChars({profile3: p3});
(o.facts || []).forEach(function(f){
if(!f) return;
var tx = String(f.text || "").trim().slice(0, 120);
if(!tx) return;
var cat = FACT_CATS.indexOf(f.cat) >= 0 ? f.cat : "其他";
var dup = false;
for(var i = 0; i < p3.length; i++){
var e = String(p3[i].text || "");
if(e === tx){ dup = true; break; }
}
if(dup) return;
if(_fc + tx.length > FACTS_MAX_CHARS) return; /* 自动抽取超限静默跳过, 不挤掉已有 */
_fc += tx.length;
var nid = nextStoreId(p3);
var rec = {id: nid, text: tx, cat: cat, fact: true, auto: true, updatedAt: Date.now()};
if(cat === '关系' || completionClaim(tx,f,citationEvidence)) rec.pending = true;
copyEvidence(rec, f);
applyCitation(rec, f, citationEvidence, citationAudit);
rec.src = sourceRefForEntry(f, citationEvidence, msgRange) || undefined;
if(apexW) p3.push(RP_APEX.appendVersion(p3, "p3", nid, p3payload(rec), true));
else p3.push(rec);
});
p3 = capReviewedRows(p3,'profile3',PROFILE3_MAX,apexW);
/* event: 演化合并 —— 只有 event 库允许跨周期合并, profile/record 不动;
 * 第 3 项: 可选结构化字段 location/participants/agreements/type/status/emotionalTone/attitudeToUser/relationshipImpact,
 * 老数据缺字段为 undefined, 读取容错, 不迁移 */
(o.event || []).forEach(function(ev){
if(!ev) return;
var topic = String(ev.topic || "").slice(0, 40), ta = String(ev.t_anchor || "").slice(0, 20);
var state = String(ev.state || "").slice(0, 120);
var occurredAt = String(ev.occurredAt || ev.timestamp || ev.time || ta || "").slice(0, 80);
var kind = normKind(ev.kind); /* #14 分型标签 */
var sf = pickStructFields(ev, EVENT_STRUCT_FIELDS, 80);
if(!topic && !state) return;
var eventRisk = completionClaim([topic,state,ev.status,ev.agreements].join(' '),ev,citationEvidence);
var m = null, mVoid = false;
/* APEX: 版本链里同一逻辑 id 有多个版本, 必须从最新版视图匹配;
 * 否则同批第二、三次演化都从最早版本合并, 中间阶段永远丢失 (Q6)。 */
var e3view = apexW ? RP_APEX.latestOf(e3) : e3;
for(var i = 0; i < e3view.length; i++){ if(e3view[i] && e3view[i].supersededBy != null && e3view[i].supersededBy !== "") continue;
if(eventRisk || e3view[i].pending) continue;
if(!eventSame(e3view[i], {topic: topic, participants: sf && sf.participants})) continue;
if(e3Void[e3view[i].id]) mVoid = true; else if(!m) m = e3view[i]; }
if(!m && mVoid) return; /* 命中作废事件：用户已删，模型重报也不收 */
if(m){
var ns = ((m.state ? m.state + "；" : "") + state).slice(0, 200);
var mg = {topic: m.topic, t_anchor: m.t_anchor || ta, state: ns, merged: (m.merged || 1) + 1, kind: kind || m.kind || ""};
copyEvidence(mg, m);
copyEvidence(mg, ev);
if(m.knowledge != null || (ev && ev.knowledge != null)){
  mg.knowledge = mergeKnowledgeLayer(m.knowledge, ev && ev.knowledge);
}
inheritCitation(mg, m);
applyCitation(mg, ev, citationEvidence, citationAudit);
mg.src = sourceRefForEntry(ev, citationEvidence, msgRange) || undefined;
mg.occurredAt = occurredAt || m.occurredAt || m.t_anchor || "";
if(mg.quote != null) mg.quoteAnchor = cloneEvidence(mg.quote);
mergeStructFields(mg, pickStructFields(m, EVENT_STRUCT_FIELDS, 80), EVENT_STRUCT_FIELDS);
mergeStructFields(mg, sf, EVENT_STRUCT_FIELDS);
if(apexW) e3.push(RP_APEX.appendVersion(e3, "e3", m.id, mg, false));
else { for(var k in mg) m[k] = mg[k]; m.updatedAt = Date.now(); }
}else{
var nid = nextStoreId(e3);
var ne = {topic: topic, t_anchor: ta, state: state, kind: kind, occurredAt: occurredAt, updatedAt: Date.now()};
if(eventRisk) ne.pending = true;
copyEvidence(ne, ev);
applyCitation(ne, ev, citationEvidence, citationAudit);
ne.src = sourceRefForEntry(ev, citationEvidence, msgRange) || undefined;
if(ne.quote != null) ne.quoteAnchor = cloneEvidence(ne.quote);
if(sf) for(var k2 in sf) ne[k2] = sf[k2];
if(apexW) e3.push(RP_APEX.appendVersion(e3, "e3", nid, ne, true));
else { ne.id = nid; e3.push(ne); }
}
});
e3 = capReviewedRows(e3,'event3',EVENT3_MAX,apexW);
/* record: 只追加不改写 */
(o.record || []).forEach(function(item){
var g = String(item && typeof item === "object" ? item.gist || "" : item || "").slice(0, 120);
if(!g) return;
var view = apexW ? RP_APEX.latestOf(r3) : r3;
if(view.some(function(r){ return r && String(r.gist || "").trim() === g.trim(); })) return;
var gr = {gist: g, msg_from: (msgRange && msgRange.from) || null, msg_to: (msgRange && msgRange.to) || null};
if(completionClaim(g,item,citationEvidence)) gr.pending = true;
gr.src = sourceRefForEntry(item, citationEvidence, msgRange) || undefined;
if(apexW) r3.push(RP_APEX.appendVersion(r3, "r3", nextStoreId(r3), gr, true));
else { gr.id = nextStoreId(r3); r3.push(gr); }
});
r3 = capReviewedRows(r3,'record3',RECORD3_MAX,apexW);
}
var mood = (o.mood && o.mood.state) ? {state: String(o.mood.state).slice(0, 30),
filter: String(o.mood.filter || "").slice(0, 150)} : (prev.mood || null);
if(apexW){ // 保证返回状态的每条目都有版本戳 (种子条目无写入时也补 v1)
var _e3 = RP_APEX.ensure({profile3: p3, event3: e3, record3: r3});
p3 = _e3.st.profile3; e3 = _e3.st.event3; r3 = _e3.st.record3;
}
return {mood: mood, short: prev.short || [], long: prev.long || "",
pending:prev.pending || [], reviewSeq:prev.reviewSeq || 0, reviewed:prev.reviewed || [],
profile3: p3, event3: e3, record3: r3, migrated3: true, updatedAt: Date.now(), citationAudit: citationAudit};
}

/* P0-2: 铁律记忆 (S-8: 400 -> 2000 字常驻框, 对标 Nomi Shared Notes): 按角色卡维度 nd_ironlaw_<cardId>, cardId 取不到则 runId_name */
var IRONLAW_MAX = 2000;
function ironKey(runId, name, cardId){
return "nd_ironlaw_" + (cardId || ((runId || "") + "_" + (name || "")));
}
function getIronLaw(runId, name, cardId){
try { return String(localStorage.getItem(ironKey(runId, name, cardId)) || ""); }
catch(e){ return ""; }
}
function saveIronLaw(runId, name, cardId, text){
var raw = String(text || "");
var truncated = raw.length > IRONLAW_MAX;
var t = truncated ? raw.slice(0, IRONLAW_MAX) : raw;
try { localStorage.setItem(ironKey(runId, name, cardId), t); }
catch(e){ return {ok:false, saved:null, truncated:false, len:0}; }
return {ok:true, saved: t, truncated: truncated, len: t.length};
}

/* 借鉴清单 Tier2 #11: 本聊摘要手写框 (Janitor "Enter a summary for your chat. This will be
 * included into the prompt as long-term memory."): 按聊天存, important 池最高优先级 (排在铁律之前)。 */
var CHATSUM_MAX = 1000;
function sumKey(runId, name){ return "nd_chatsum_" + (runId || "") + "_" + (name || ""); }
function getChatSummary(runId, name){
try { return String(localStorage.getItem(sumKey(runId, name)) || ""); }
catch(e){ return ""; }
}
function saveChatSummary(runId, name, text){
var raw = String(text || "");
var truncated = raw.length > CHATSUM_MAX;
var t = truncated ? raw.slice(0, CHATSUM_MAX) : raw;
try { localStorage.setItem(sumKey(runId, name), t); }
catch(e){ return {ok:false, saved:null, truncated:false, len:0}; }
return {ok:true, saved: t, truncated: truncated, len: t.length};
}

/* 借鉴清单 Tier2 #10: 永久记忆 (Talkie permanent memory)。event3 条目 perm 标记:
 * important 池置顶、不参与剪枝; 上限 PERM_MAX, 达上限用 Talkie 原文 toast。 */
var PERM_MAX = 20;
function permLimitMsg(){ return "The selected events have reached the upper limit"; }
function eventPermCount(runId, name){
var st = get(runId, name);
var ids = {}, n = 0;
((st && st.event3) || []).forEach(function(e){
if(e && e.perm && !ids[e.id]){ ids[e.id] = 1; n++; }
});
return n;
}
function setEventPerm(runId, name, id, perm){
var st = mutableState(runId, name);
if(!st || !st.event3) return false;
var apexW = leanmemOn() && (typeof RP_APEX !== "undefined") && RP_APEX.on();
var latest = apexW ? RP_APEX.latestOf(st.event3) : st.event3;
var hit = null;
latest.forEach(function(e){ if(e && e.id == id) hit = e; });
if(!hit) return false;
if(!!hit.perm === !!perm) return true;
/* v37: 上限判定直接用本次已解析的 st 统计，不再走 eventPermCount() 二次全量解析+遍历 */
if(perm){
var ids = {}, cnt = 0;
(st.event3 || []).forEach(function(e){
if(e && e.perm && !ids[e.id]){ ids[e.id] = 1; cnt++; }
});
if(cnt >= PERM_MAX) return "limit";
}
if(apexW){
var base = {};
for(var k in hit) base[k] = hit[k];
base.perm = !!perm;
st.event3.push(RP_APEX.appendVersion(st.event3, "e3", hit.id, base, false));
}else{
hit.perm = !!perm; hit.updatedAt = Date.now();
}
return save(runId, name, st, true);
}
/* 置顶事实 (2026-11-25 借鉴 Tipsy pinned memory): profile3 的 fact 条目
 * 此前只有事件能设永久、短期能置顶, 事实缺抓手。置顶事实在 renderBudgeted
 * 里单列【置顶事实】段 (important 池, 紧随永久记忆), 不参与画像段排序竞争;
 * 上限 FACT_PIN_MAX, 切换走 APEX 版本链追加 (与 editFact/setEventPerm 同制)。 */
var FACT_PIN_MAX = 12;
function factPinLimitMsg(){ return "置顶事实已达上限（" + FACT_PIN_MAX + " 条），先取消一条再置顶"; }
function setFactPin(runId, name, id, pin){
var st = mutableState(runId, name);
if(!st || !st.profile3) return false;
var cur = _latestEntry(st, "profile3", id);
if(!cur || cur.void || !cur.fact) return false;
if(!!cur.pin === !!pin) return true;
if(pin){
var latest = _apexW() ? RP_APEX.latestOf(st.profile3) : st.profile3;
var cnt = 0;
latest.forEach(function(e){ if(e && e.fact && e.pin && !e.void) cnt++; });
if(cnt >= FACT_PIN_MAX) return "limit";
}
var arr = st.profile3.slice();
if(_apexW()){
var payload = _carryPayload(cur);
payload.pin = !!pin; payload.updatedAt = Date.now();
arr.push(RP_APEX.appendVersion(arr, "p3", cur.id, payload, false));
}else{
for(var i = 0; i < arr.length; i++) if(arr[i] && arr[i].id == id){ arr[i].pin = !!pin; arr[i].updatedAt = Date.now(); break; }
}
st.profile3 = arr;
return save(runId, name, st, true);
}
/* 事件剪枝: 永久条目优先保留, 其余按新→旧填满 EVENT3_MAX (apex 路径保留被选 id 的全部版本) */
function pruneEvents(arr, max){
arr = arr || [];
max = max || EVENT3_MAX;
var apexW = leanmemOn() && (typeof RP_APEX !== "undefined") && RP_APEX.on();
var latest = apexW ? RP_APEX.latestOf(arr) : arr.slice();
var perms = latest.filter(function(e){ return e && e.perm; });
var rest = latest.filter(function(e){ return e && !e.perm; });
var keepN = Math.min(max, perms.length + rest.length);
var keepRest = keepN > perms.length ? rest.slice(-(keepN - perms.length)) : [];
var keepIds = {};
perms.concat(keepRest).forEach(function(e){ keepIds[e.id] = 1; });
return arr.filter(function(e){ return e && keepIds[e.id]; });
}

/* 借鉴清单 Tier2 #12: 新聊天记忆窗口 (Janitor "Set New Chat Memory window. Lower if you get errors.")。
 * 控制单次 prompt 注入的记忆总条数; 老测试上下文 (无 getRpCfg) 走默认不收紧。 */
var MEMWIN_DEFAULT = 60;
function memWindowN(){
try{
if(typeof getRpCfg !== "function") return MEMWIN_DEFAULT;
var c = getRpCfg();
var n = parseInt(c && c.memWindowN, 10);
if(isFinite(n) && n > 0) return n;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return MEMWIN_DEFAULT;
}
/* 记忆窗口裁剪: 总条数超限时按 important > recent > similar 优先级, 从末段整段裁掉 */
function applyMemWindow(pools, secLists){
var winN = memWindowN();
var total = secLists.important.n + secLists.recent.n + secLists.similar.n;
pools.windowN = winN;
pools.windowDropped = 0;
if(winN <= 0 || total <= winN) return;
var over = total - winN;
var order = ["similar", "recent", "important"];
for(var oi = 0; oi < order.length && over > 0; oi++){
var key = order[oi], sl = secLists[key];
while(over > 0 && sl.secs.length){
var last = sl.secs[sl.secs.length - 1];
if(!last.items || last.items > over) break; /* 粒度到整段, 不切半段 */
sl.secs.pop();
sl.n -= last.items; over -= last.items;
pools[key].items -= last.items;
pools[key].tokens = Math.max(0, pools[key].tokens - estTokens(last.text));
pools[key].windowDropped = (pools[key].windowDropped || 0) + last.items;
pools.windowDropped += last.items;
}
}
}

/* 借鉴清单 Tier2 #14: 事件分型标签 (对标星野记忆 card kind: 日记/羁绊/心情/MBTI/第一印象) */
var EVENT_KINDS = ["事件", "心情", "关系", "初见"];
function normKind(k){
k = String(k || "").trim();
return EVENT_KINDS.indexOf(k) >= 0 ? k : "";
}
function kindLabel(e){
return (e && e.kind && EVENT_KINDS.indexOf(e.kind) >= 0) ? e.kind : "事件";
}

/* 借鉴清单 Tier2 #13: 消息是否已进入记忆 (摘要水位内 / record 原文指针区间 / 版本链) */
function msgInMemory(runId, name, msg, history){
var st = get(runId, name) || {};
history = history || [];
var mid = msg && (msg.mid || msg.id);
var inSummary = false, inChain = false;
if(mid && history.length){
var water = -1, mi = -1, i;
for(i = 0; i < history.length; i++){
var hmid = history[i] && (history[i].mid || history[i].id);
if(st.up_to_msg_id && hmid === st.up_to_msg_id) water = i;
if(hmid === mid) mi = i;
}
inSummary = mi >= 0 && water >= 0 && mi <= water;
var recs = (st.record3 || []).filter(function(r){ return r && !r.legacy; });
for(var j = 0; j < recs.length && !inChain; j++){
var r = recs[j], fi = -1, ti = -1;
for(var k = 0; k < history.length; k++){
var km = history[k] && (history[k].mid || history[k].id);
if(r.msg_from && km === r.msg_from) fi = k;
if(r.msg_to && km === r.msg_to) ti = k;
}
if(fi >= 0 && ti >= 0 && mi >= fi && mi <= ti) inChain = true;
}
}
return {inMemory: inSummary || inChain, inSummary: inSummary, inChain: inChain};
}
function delAskText(){
return "这条消息已进入聊天记忆(摘要/版本链)。删掉它也会影响记忆——要一起清除记忆，还是只删消息？";
}

/* 借鉴清单 Tier2 #19: 记忆快照状态机 (对标猫箱 BotMemorySnapshot{GeneratePlan,RetryGenerate,SyncGenerate}) */
function memStatusKey(runId, name){ return "nd_memstatus_" + (runId || "") + "_" + (name || ""); }
/* 全局暂停收集（2026-12-02 缺口 #5 补件）：暂停后自动记忆分析直接跳过，
 * 已有记忆照常召回注入，只是不再写入新记忆；事件簿里的手动重试不受影响。 */
var MEM_PAUSE_KEY = "nd_mem_pause";
function collectPaused(){ try{ return localStorage.getItem(MEM_PAUSE_KEY) === "1"; }catch(e){ return false; } }
function setCollectPaused(on){ try{ if(on) localStorage.setItem(MEM_PAUSE_KEY, "1"); else localStorage.removeItem(MEM_PAUSE_KEY); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
function getMemStatus(runId, name){
try{
var v = JSON.parse(localStorage.getItem(memStatusKey(runId, name)) || "null");
if(v && (v.state === "running" || v.state === "done" || v.state === "fail")) return v;
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
return {state: "idle", at: 0};
}
function setMemStatus(runId, name, state){
try{ localStorage.setItem(memStatusKey(runId, name), JSON.stringify({state: state, at: Date.now()})); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function memStatusLine(runId, name){
var s = getMemStatus(runId, name);
if(s.state === "running") return {state: "running", text: "记忆生成中…"};
if(s.state === "fail") return {state: "fail", text: "记忆生成失败，点我重试"};
if(s.state === "done" && s.at){
var d = new Date(s.at);
var hh = String(d.getHours()).padStart(2, "0"), mm = String(d.getMinutes()).padStart(2, "0");
return {state: "done", text: "记忆已更新 " + hh + ":" + mm};
}
return {state: "idle", text: ""};
}

/* 按 token 预算截断一段文本 */
function truncText(s, maxTokens){
s = String(s || "");
if(estTokens(s) <= maxTokens) return s;
var approx = Math.max(1, Math.floor(maxTokens / 1.6));
return s.slice(0, approx) + "…";
}

/* ---- Q8: 事件查询相关性 (零 LLM) ----
 * 预算只装得下一部分事件时, 明确追问的早期事件必须能压过"最近但无关"的记录。
 * 仅做中文 bigram + 英文词匹配; 查询里的时间/疑问套话不进权重, 避免所有事件同分。 */
var QUERY_STOP_BIGRAMS = (function(){
var list = ["之前","以前","那次","那天","当时","后来","然后","记得","时候","时间",
"发生","什么","怎么","哪里","哪个","是否","已经","现在","上次","昨天","前天","经过","事情","告诉","知道"];
var o = {};
list.forEach(function(x){ o[x] = 1; });
return o;
})();
function queryBigrams(q){
var s = String(q || ""), seen = {}, out = [];
for(var i = 0; i < s.length - 1; i++){
var bg = s.substr(i, 2);
if(/\s/.test(bg) || QUERY_STOP_BIGRAMS[bg] || seen[bg]) continue;
seen[bg] = 1; out.push(bg);
}
return out;
}
function eventText(e){
e = e || {};
return [e.topic, e.t_anchor, e.occurredAt, e.state, e.location, e.participants, e.agreements,
e.type, e.status, e.emotionalTone, e.attitudeToUser, e.relationshipImpact]
.map(function(x){ return String(x == null ? "" : x); }).join(" ");
}
function eventQuoteText(e){
var q = e && (e.quoteAnchor != null ? e.quoteAnchor : e.quote);
if(q == null) return "";
return typeof q === "object" ? String(q.text || q.content || "") : String(q);
}
function eventPromptLine(e){
var time = e && (e.occurredAt || e.timestamp || e.t_anchor) || "";
var line = "- " + (time ? time + " " : "") + String(e && e.topic || "") +
  (e && e.state ? "——" + e.state : "");
var quote = eventQuoteText(e);
if(quote) line += "（原话锚点：" + quote + "）";
return line;
}
function entryConflictKey(e){
if(!e || typeof e !== "object") return "";
return String(e.conflictKey || e.subjectKey || e.factKey || "").trim();
}
function eventRelevance(e, bigrams){
var t = eventText(e), n = 0;
for(var i = 0; i < bigrams.length; i++) if(t.indexOf(bigrams[i]) >= 0) n++;
return n;
}

/* P0-1: 三池记忆预算渲染 (RisuAI 三池思想)。
 * 分池: important = 铁律+置顶+心境 (永不整段丢弃, 超预算按优先级 铁律>置顶新→旧>心境 截断);
 *       recent = 未置顶短期 (新→旧, 按条丢弃); similar = 长远印象 (占位, 超预算截断/整段丢弃)。
 * 返回 {text, pools:{important:{tokens,items,dropped}, recent:{...}, similar:{...}}} */
function renderBudgeted(runId, name, budgetTokens, opts){
opts = opts || {};
budgetTokens = Math.max(0, Math.floor(budgetTokens || 0));
var st = get(runId, name) || {};
var lean = leanmemOn();
if(lean) st = migrate3(runId, name, st); // 幂等迁移: 老 short/long 进三库, 不丢水位
var apex = lean && (typeof RP_APEX !== "undefined") && RP_APEX.on();
if(apex){ var _ae = RP_APEX.ensure(st); st = _ae.st; }
/* APEX-MEM: 展示默认只看最新版 (旧版本保留在版本链里, 事件簿可展开查看) */
var P3 = apex ? RP_APEX.latestOf(st.profile3) : (st.profile3 || []);
var E3 = apex ? RP_APEX.latestOf(st.event3) : (st.event3 || []);
var R3 = apex ? RP_APEX.latestOf(st.record3) : (st.record3 || []);
var perspective = opts.perspective || null;
if(apex){ /* 作废条目不进 prompt（2026-11-24 三库可编辑配套） */
P3 = P3.filter(function(e){ return !(e && e.void); });
E3 = E3.filter(function(e){ return !(e && e.void); });
R3 = R3.filter(function(e){ return !(e && e.void); });
}
var iron = getIronLaw(runId, name, opts.cardId);
var short = (st.short || []).slice();
var pinned = short.filter(function(m){ return m.pin; }).reverse();  // 新→旧
var rest = short.filter(function(m){ return !m.pin; }).reverse();    // 新→旧
var mood = (st.mood && st.mood.state) ? st.mood : null;
var long = String(st.long || "");

var ratio = lean ? leanRatio(opts.query, memPoolRatio()) : memPoolRatio(); // LeanMem 自适应组装
var sum = ratio.recent + ratio.similar + ratio.important;
var bImp = Math.floor(budgetTokens * ratio.important / sum);
var bRec = Math.floor(budgetTokens * ratio.recent / sum);
var bSim = budgetTokens - bImp - bRec;

var pools = {
important: {tokens: 0, items: 0, dropped: 0},
recent: {tokens: 0, items: 0, dropped: 0},
similar: {tokens: 0, items: 0, dropped: 0},
};

/* ---- 分池段收集 (#12 记忆窗口按 important > recent > similar 优先级裁条数) ---- */
var secLists = {important: {secs: [], n: 0}, recent: {secs: [], n: 0}, similar: {secs: [], n: 0}};
var memoryRows = [];
var evidenceHistory = sourceHistory(runId, name, opts.history);
var gateOpts = {};
Object.keys(opts).forEach(function(k){ gateOpts[k] = opts[k]; });
gateOpts.perspective = perspective;
gateOpts.history = evidenceHistory;
function validSourceRows(arr, pool, kind){

  return arr.filter(function(e, i){
    if(sourceStatus(e, evidenceHistory) !== "invalid") return true;
    var row = addMemoryRow(e, pool, kind, String(e.text || e.state || e.gist || e.topic || ""), false, "source-invalid", i,
      {ok: false, reason: "source-invalid", expression: "暂不提"});
    row.sourceStatus = "invalid";
    return false;
  });
}
P3 = validSourceRows(P3, "important", "profile3");
E3 = validSourceRows(E3, "recent", "event3");
R3 = validSourceRows(R3, "similar", "record3");
var episodicConflictKeys = {};
E3.forEach(function(e){ var key = entryConflictKey(e); if(key) episodicConflictKeys[key] = 1; });
function addMemoryRow(entry, pool, kind, text, selected, reason, ix, gate){
var id = entry && entry.id != null ? entry.id : (kind + "#" + ix);
var nk = normalizeKnowledge(entry);
var track = (kind === "profile3" || kind === "short" || kind === "long") ? "summary" :
  ((kind === "event3" || kind === "record3") ? "episodic" : "other");
var row = {id: id, pool: pool, sourcePath: "memory#" + kind + ":" + id,
  text: text, tokens: estTokens(text), selected: !!selected, reason: reason || (selected ? "selected" : "budget-exceeded"),
  knowledgeLayer: nk.layer, knowledgeSource: nk.source || "", track: track};
if(entry && entry.conflictKey != null) row.conflictKey = String(entry.conflictKey);
if(entry && entry.occurredAt != null) row.occurredAt = String(entry.occurredAt);
if(entry && (entry.quoteAnchor != null || entry.quote != null)) row.quoteAnchor = cloneEvidence(entry.quoteAnchor != null ? entry.quoteAnchor : entry.quote);
if(gate){
  row.gate = {ok: !!gate.ok, reason: gate.reason || row.reason, expression: gate.expression || (selected ? "直述" : "暂不提"),
    relevance: gate.relevance || 0, continuity: !!gate.continuity};
  row.expression = row.gate.expression;
}
if(entry && entry.knowledge != null) row.knowledge = cloneEvidence(entry.knowledge);
if(entry && entry.quote != null) row.quote = cloneEvidence(entry.quote);
memoryRows.push(row);
return row;
}
function addFilteredRow(entry, pool, kind, text, ix, reason, gate){
return addMemoryRow(entry, pool, kind, text, false, reason || "perspective-filtered", ix, gate);
}
function gateMemory(entry){
return assessApplicability(entry, gateOpts);
}
/* S-4 召回指示器: 记录每段命中的标签(取【】标题), 供气泡 🧠 角标展示"这次想起了什么" */
var hitLabels = [];
function pushSec(pool, text, items){
if(!text) return;
secLists[pool].secs.push({text: text, items: items || 0});
secLists[pool].n += (items || 0);
var hm = String(text).match(/【([^】]{1,12})】/);
if(hm) hitLabels.push({pool: pool, label: hm[1], items: items || 0});
}

/* ---- important 池: 本聊摘要 > 铁律 > 永久记忆 > 置顶(新→旧) > 画像库 > 心境; 永不整段丢弃 ---- */
var sumSec = "", ironSec = "", pinLines = [], moodSec = "", profLines = [], permLines = [], factPinLines = [];
var chatSum = getChatSummary(runId, name);
var impLeft = bImp;
if(budgetTokens > 0 && (chatSum || iron || pinned.length || mood || (lean && (P3.length || E3.length)))){
if(impLeft <= 0) impLeft = Math.min(budgetTokens, 200); // 再小也要保住铁律
var addImp = function(kind, text, mustKeep){
var need = estTokens(text);
if(need <= impLeft){
impLeft -= need; pools.important.tokens += need; pools.important.items++;
return text;
}
if(mustKeep || impLeft > 8){
/* 铁律永不丢: 预算再小也截断塞入, 上限放宽到整段预算 */
var cap = mustKeep ? Math.max(impLeft, Math.min(budgetTokens, 200)) : impLeft;
var cut = truncText(text, cap);
impLeft = 0; pools.important.tokens += estTokens(cut); pools.important.items++;
return cut;
}
pools.important.dropped++;
return "";
};
if(iron) ironSec = addImp("iron", "【铁律记忆】\n" + iron, true);
/* #11 本聊摘要: 最高优先级, 永不丢 (排在铁律之前) */
if(chatSum) sumSec = addImp("chatsum", "【本聊摘要】\n" + chatSum, true);
/* #10 永久记忆: important 池置顶、不参与剪枝 */
if(lean){
var eperm = E3.filter(function(e){ return e && e.perm; }).reverse(); /* 新→旧 */
for(var ei = 0; ei < eperm.length; ei++){
var ex = eperm[ei];
var pt = eventPromptLine(ex) + " 【永久】";
var exAcc = gateMemory(ex);
if(!exAcc.ok){ addFilteredRow(ex, "important", "event3", pt, ei, exAcc.reason, exAcc); continue; }
pt = annotateByKnowledge(pt, ex);
var pl2 = addImp("perm", pt, false);
addMemoryRow(ex, "important", "event3", pt, !!pl2, pl2 ? "selected" : "budget-exceeded", ei, exAcc);
if(pl2) permLines.push(pl2);
}
}
for(var pi = 0; pi < pinned.length; pi++){
var pm = pinned[pi], ptxt = fmtItem(pm);
var pmAcc = gateMemory(pm);
if(!pmAcc.ok){ addFilteredRow(pm, "important", "short", ptxt, pi, pmAcc.reason, pmAcc); continue; }
ptxt = annotateByKnowledge(ptxt, pm);
var pl = addImp("pin", ptxt, false);
addMemoryRow(pm, "important", "short", ptxt, !!pl, pl ? "selected" : "budget-exceeded", pi, pmAcc);
if(pl) pinLines.push(pl);
}
/* 置顶事实: 紧随永久记忆收集, 画像段里跳过 (下方 profLines 循环按 pin 排除) */
if(lean){
var fpin = P3.filter(function(e){ return e && e.fact && e.pin; });
for(var fi2 = 0; fi2 < fpin.length; fi2++){
var fe = fpin[fi2], fline = "- " + String(fe.text || "");
var feAcc = gateMemory(fe);
if(!feAcc.ok){ addFilteredRow(fe, "important", "profile3", fline, fi2, feAcc.reason, feAcc); continue; }
fline = annotateByKnowledge(fline, fe);
var fl2 = addImp("factpin", fline, false);
addMemoryRow(fe, "important", "profile3", fline, !!fl2, fl2 ? "selected" : "budget-exceeded", fi2, feAcc);
if(fl2) factPinLines.push(fl2);
}
}
/* LeanMem: profile 库 (稳定事实) 进 important 池; fromPin 的已在置顶区展示, 跳过 */
if(lean){
var p3arr = P3;
for(var qi = 0; qi < p3arr.length; qi++){
var qe = p3arr[qi];
if(qe.fromPin) continue;
if(qe.pin) continue; /* 置顶条目已在【置顶事实】段单列 */
var qline = "- " + String(qe.text || "");
var qeAcc = gateMemory(qe);
if(!qeAcc.ok){ addFilteredRow(qe, "important", "profile3", qline, qi, qeAcc.reason, qeAcc); continue; }
if(entryConflictKey(qe) && episodicConflictKeys[entryConflictKey(qe)] && !qeAcc.continuity){
  addFilteredRow(qe, "important", "profile3", qline, qi, "episodic-conflict",
    {ok: false, reason: "episodic-conflict", expression: "暂不提", relevance: qeAcc.relevance});
  continue;
}
qline = annotateByKnowledge(qline, qe);
var ql = addImp("profile", qline, false);
addMemoryRow(qe, "important", "profile3", qline, !!ql, ql ? "selected" : "budget-exceeded", qi, qeAcc);
if(ql) profLines.push(ql);
}
}
if(mood){
var mt = "【当前心境】" + mood.state + (mood.filter ? "——" + mood.filter : "");
moodSec = addImp("mood", mt, false);
}
}
if(sumSec) pushSec("important", sumSec, 1); /* #11 本聊摘要最高优先级 */
if(ironSec) pushSec("important", ironSec, 1);
if(permLines.length) /* #10 永久记忆置顶 */
pushSec("important", "【永久记忆】(手动挑选，不参与剪枝)\n" + permLines.join("\n"), permLines.length);
if(factPinLines.length)
pushSec("important", "【置顶事实】(用户手动置顶，永不遗忘)\n" + factPinLines.join("\n"), factPinLines.length);
if(pinLines.length)
pushSec("important", "【置顶记忆】(永不遗忘, 回答时优先参考)\n" + pinLines.join("\n"), pinLines.length);
if(profLines.length){
pushSec("important", "【画像记忆】(稳定事实)\n" + profLines.join("\n"), profLines.length);
pools.important.store = "profile库";
}
if(moodSec) pushSec("important", moodSec, 1);

/* ---- recent 池: LeanMem 开 -> event 库 (新→旧, 按条丢弃); 关 -> 未置顶短期 ---- */
var recLines = [], recLeft = bRec;
if(lean && E3.length){
pools.recent.store = "event库";
var evSrc = E3.slice(); // 默认新→旧; 有命中查询词的事件时相关优先
var qbs = queryBigrams(opts.query), relHit = false;
if(qbs.length){
var scored = E3.map(function(e, idx){ return {e: e, idx: idx, score: eventRelevance(e, qbs)}; });
var rel = scored.filter(function(x){ return x.score > 0; })
.sort(function(a, b){ return (b.score - a.score) || (b.idx - a.idx); });
var restEv = scored.filter(function(x){ return x.score <= 0; })
.sort(function(a, b){ return b.idx - a.idx; });
evSrc = rel.map(function(x){ return x.e; });
if(evSrc.length) relHit = true;
evSrc = evSrc.concat(restEv.map(function(x){ return x.e; }));
}else evSrc.reverse();
for(var rei = 0; rei < evSrc.length; rei++){
var evx = evSrc[rei];
var et = eventPromptLine(evx);
var evAcc = gateMemory(evx);
if(!evAcc.ok){ addFilteredRow(evx, "recent", "event3", et, rei, evAcc.reason, evAcc); continue; }
et = annotateByKnowledge(et, evx);
var en = estTokens(et), evSelected = en <= recLeft;
if(evSelected){ recLines.push(et); recLeft -= en;
pools.recent.tokens += en; pools.recent.items++; }
else pools.recent.dropped++;
var evRow = addMemoryRow(evx, "recent", "event3", et, evSelected, evSelected ? "selected" : "budget-exceeded", rei, evAcc);
if(entryConflictKey(evx) && episodicConflictKeys[entryConflictKey(evx)]) evRow.conflict = "episodic-wins";
}
if(recLines.length) pushSec("recent", (relHit ? "【事件】(相关优先)\n" : "【事件】(新→旧)\n") + recLines.join("\n"), recLines.length);
}else{
for(var ri = 0; ri < rest.length; ri++){
var rm = rest[ri], rt = fmtItem(rm);
var rmAcc = gateMemory(rm);
if(!rmAcc.ok){ addFilteredRow(rm, "recent", "short", rt, ri, rmAcc.reason, rmAcc); continue; }
rt = annotateByKnowledge(rt, rm);
var rn = estTokens(rt), rSelected = rn <= recLeft;
if(rSelected){ recLines.push(rt); recLeft -= rn;
pools.recent.tokens += rn; pools.recent.items++; }
else pools.recent.dropped++;
addMemoryRow(rm, "recent", "short", rt, rSelected, rSelected ? "selected" : "budget-exceeded", ri, rmAcc);
}
if(recLines.length) pushSec("recent", "【近期记忆】(新→旧)\n" + recLines.join("\n"), recLines.length);
}

/* ---- similar 池: 时序感知检索（Chronos 思路）优先，退化为长远印象占位 ---- */
var simLeft = bSim;
var tInfo = (opts.temporal && opts.temporal.text) ? opts.temporal : null;
if(tInfo){
pools.similar.source = "时序切片";
var tt = tInfo.text, tn = estTokens(tt);
if(tn <= simLeft){ pushSec("similar", tt, tInfo.items || 0); pools.similar.tokens = tn; pools.similar.items = tInfo.items || 0; }
else if(simLeft >= 20){
var tc = truncText(tt, simLeft);
pushSec("similar", tc, tInfo.items || 0); pools.similar.tokens = estTokens(tc); pools.similar.items = tInfo.items || 0;
}
else pools.similar.dropped = 1;
}
else if(long){
pools.similar.source = "占位";
var lt = "【长远印象】" + long;
var ln = estTokens(lt);
if(ln <= simLeft){ pushSec("similar", lt, 1); pools.similar.tokens = ln; pools.similar.items = 1; addMemoryRow({id: "long"}, "similar", "long", lt, true, "selected", 0); }
else if(simLeft >= 20){
var st2 = truncText(lt, simLeft);
pushSec("similar", st2, 1); pools.similar.tokens = estTokens(st2); pools.similar.items = 1; addMemoryRow({id: "long"}, "similar", "long", lt, true, "selected", 0);
}
else { pools.similar.dropped = 1; addMemoryRow({id: "long"}, "similar", "long", lt, false, "budget-exceeded", 0); }
}

/* LeanMem: record 库 (gist + 原文指针) 补进 similar 池剩余预算, 只追加不改写;
 * legacy 种子(由旧 long 迁移)不单独渲染, 仍走上面的"占位"路径。
 * APEX-MEM: chat.js 的 apexFor 已做人物收窄 + 检索时冲突消解, 这里直接渲染干净版本。 */
var apexBlock = (apex && opts.apex && opts.apex.text) ? opts.apex : null;
/* Pre-rendered APEX text is opaque. If any current record is stale, filtered by perspective,
 * or needs heard/rumor source annotation, fall back to the validated R3 path. */
if(apexBlock && (st.record3 || []).some(function(r){
  var acc = gateMemory(r);
  if(!acc.ok) return true;
  if(acc.layer === "heard" || acc.layer === "rumor") return true;
  return false;
})) apexBlock = null;
if(apexBlock){
pools.similar.source = (tInfo ? "时序切片+" : "") + "记录库·版本链";
var abn = estTokens(apexBlock.text);
if(abn <= simLeft){
pushSec("similar", apexBlock.text, apexBlock.items || 0); pools.similar.tokens += abn; pools.similar.items += (apexBlock.items || 0);
}else if(simLeft >= 20){
var abc = truncText(apexBlock.text, simLeft);
pushSec("similar", abc, apexBlock.items || 0); pools.similar.tokens += estTokens(abc); pools.similar.items += (apexBlock.items || 0);
}else pools.similar.dropped++;
if(apexBlock.adjudicated){ pools.similar.adjudicated = true; pools.similar.adjudReason = apexBlock.reason || ""; }
}
if(lean && !apexBlock){
var rec3src = R3.filter(function(r){ return r && !r.legacy; }).reverse(); // 新→旧
if(rec3src.length){
var gLeft = bSim - pools.similar.tokens;
var gLines = [];
for(var gi = 0; gi < rec3src.length; gi++){
var gr = rec3src[gi];
var gt = "- " + String(gr.gist || "") +
((gr.msg_from || gr.msg_to) ? "（原文 " + (gr.msg_from || "?") + "→" + (gr.msg_to || "?") + "）" : "");
var grAcc = gateMemory(gr);
if(!grAcc.ok){ addFilteredRow(gr, "similar", "record3", gt, gi, grAcc.reason, grAcc); continue; }
gt = annotateByKnowledge(gt, gr);
var gn = estTokens(gt), gSelected = gn <= gLeft;
if(gSelected){ gLines.push(gt); gLeft -= gn;
pools.similar.tokens += gn; pools.similar.items++; }
else pools.similar.dropped++;
addMemoryRow(gr, "similar", "record3", gt, gSelected, gSelected ? "selected" : "budget-exceeded", gi, grAcc);
}
if(gLines.length){
pushSec("similar", (tInfo ? "" : "【记录】(细节可回溯原文)\n") + gLines.join("\n"), gLines.length);
pools.similar.source = tInfo ? "时序切片+record库" : "record库";
}
}
}

pools.ratio = {important: bImp, recent: bRec, similar: bSim}; // 自适应后的实际预算, 供 Inspector/测试
applyMemWindow(pools, secLists); /* #12 新聊天记忆窗口裁剪 */
var secs = [];
["important", "recent", "similar"].forEach(function(pk){
secLists[pk].secs.forEach(function(s){ secs.push(s.text); });
});
var memoryText = secs.join("\n");
/* 窗口裁剪可能在选中后再移除整段，诊断以最终正文为准。 */
memoryRows.forEach(function(row){
if(row.selected && memoryText.indexOf(String(row.text || "").slice(0, 8)) < 0){
row.selected = false;
row.reason = "budget-exceeded";
}
});
var trackStats = {summary: 0, episodic: 0};
memoryRows.forEach(function(row){ if(row && row.selected && trackStats[row.track] != null) trackStats[row.track]++; });
return {text: memoryText, pools: pools, hits: hitLabels, memoryRows: memoryRows,
  tracks: trackStats, memoryApplicability: {tracks: trackStats, blocked: memoryRows.filter(function(row){ return row && !row.selected && row.gate; }).length}};
}

/* 状态渲染成 prompt 段 (置顶记忆优先, 永不遗忘) [遗留路径: prompt.js 无 RP_MEM.renderBudgeted 时的兜底] */
function renderPrompt(st, opts){
if(!st) return "";
var persp = (opts && opts.perspective) || null;
var out = "";
if(st.mood && st.mood.state){
out += "【当前心境】" + st.mood.state;
if(st.mood.filter) out += "——" + st.mood.filter;
out += "\n";
}
if(st.short && st.short.length){
var vis = st.short.filter(function(m){ return knowledgeAccess(m, persp).ok; });
var fmt = function(m){ return annotateByKnowledge(fmtItem(m), m); };
var pinned = vis.filter(function(m){ return m.pin; });
var rest = vis.filter(function(m){ return !m.pin; });
if(pinned.length)
out += "【置顶记忆】(永不遗忘, 回答时优先参考)\n" + pinned.map(fmt).join("\n") + "\n";
if(rest.length)
out += "【近期记忆】(旧→新)\n" + rest.map(fmt).join("\n") + "\n";
}
if(st.long) out += "【长远印象】" + st.long + "\n";
return out;
}

/* 分析 prompt: 两阶段 (思考链禁输出 + 唯一 JSON 输出) */
function buildAnalysisPrompt(name, cardHint, st, newMsgs){
var prev = st? JSON.stringify({mood: st.mood, short: st.short, long: st.long}): "无(第一次整理)";
return "你是" + name + "的记忆整理者。" + (cardHint? "人物速写: " + cardHint + "\n": "") +
"上次整理后的记忆状态(JSON):\n" + prev + "\n\n" +
"自上次整理以来的新对话:\n" + newMsgs + "\n\n" +
"请按两阶段工作。\n" +
"第一阶段【内部思考, 禁止输出】:\n" +
"1. 定性" + name + "此刻的心境: 核心情绪是什么? 这种情绪让 TA 戴上什么颜色的眼镜看世界?\n" +
"2. 新事件: 对话里有什么值得记的事? 即使没有大事, 微小的心理波动也要记。用" + name + "的主观口吻写事实。\n" +
"3. 反刍: 结合此刻心境, 旧记忆的\"此刻看法\"有没有该改写的? (如之前觉得是冷淡, 现在觉得是害羞)\n" +
"4. 挤压: short 加上新事件若超过 " + SHORT_MAX + " 条, 最旧的几条核心情感是什么? 压成一段模糊的、感性的长印象。\n" +
"第二阶段【唯一输出内容】: 只输出一个 JSON, 无其他文字:\n" +
'{"mood":{"state":"1-2 个词, 如 隐秘的甜蜜","filter":"50-100 字, 此刻 TA 怎么看世界"},' +
'"short":[{"id":1,"time":"相对时间如 那次雨天","fact":"30-50 字主观事实","view":"30-50 字此刻看法，可空"}],' +
'"long":"200-300 字长远模糊印象, 允许失真感, 如记不清具体哪天"}' +
"\nshort 最多 " + SHORT_MAX + " 条, 按时间从旧到新, id 递增延续。";
}

function parseState(raw, prev){
if(!raw) return null;
var t = raw.replace(/```json|```/g, "");
var a = t.indexOf("{"), b = t.lastIndexOf("}");
if(a < 0 || b <= a) return null;
var o;
try { o = JSON.parse(t.slice(a, b + 1));} catch(e){ return null;}
if(!o || typeof o!== "object") return null;
var short = Array.isArray(o.short)? o.short.filter(function(m){
return m && (m.fact || m.view);
}).map(function(m, i){
return {id: m.id || (i + 1), time: m.time || "", ts: Date.now(), fact: String(m.fact || "").slice(0, 120),
view: String(m.view || "").slice(0, 120)};
}): [];
var long = String(o.long || "").slice(0, 800);
// 保留上一轮的 pin: 按 id 回填 (LLM 输出的 id 递增延续)
var pinById = {};
if(prev && prev.short) prev.short.forEach(function(m){ if(m && m.pin) pinById[m.id] = true; });
short = short.map(function(m){ if(pinById[m.id]) m.pin = true; return m; });
// 防御: 超过上限时把最旧的挤进 long
if(short.length > SHORT_MAX){
var drop = short.slice(0, short.length - SHORT_MAX);
short = short.slice(-SHORT_MAX);
var squeeze = drop.map(function(m){ return m.fact;}).join(";");
long = (long? long + "\n": "") + "[更早] " + squeeze.slice(0, 400);
}
var mood = (o.mood && o.mood.state)? {state: String(o.mood.state).slice(0, 30),
filter: String(o.mood.filter || "").slice(0, 150)}: ((prev && prev.mood) || null);
return {mood: mood, short: short, long: long, updatedAt: Date.now()};
}

/* 每周期跑一次分析。返回 {analyzed}。
 * P0-4: 水位改 msg_id 制 (up_to_msg_id): 新消息 = 该 id 之后的消息;
 * 老 up_to(索引) 做一次性迁移; delMsg/历史裁剪后水位不错位。 */
var inFlight = new Map();
async function maybeAnalyze(runId, name, history, cfg, callChat, cardHint, force){
var key = String(runId) + "\n" + String(name);
/* 同角色后到者直接跳过：避免重复 LLM 调用和无界排队；下一周期会按已提交水位继续。 */
if(inFlight.has(key)) return {analyzed: false, skipped: "inFlight"};
inFlight.set(key, true);
try { return await maybeAnalyzeOnce(runId, name, history, cfg, callChat, cardHint, force); }
finally { inFlight.delete(key); }
}
/* NPC 引语段 (【NPC 名字】…) 不进记忆分析: 配角的话不能写进发言人的记忆 (S6)。
 * 只剥整行以【NPC…】开头的段, 发言人的正常叙事原样保留。 */
function stripNpcSegments(text){
return String(text == null ? "" : text).split("\n").filter(function(ln){
return !/^\s*【NPC[^】]*】/.test(ln);
}).join("\n");
}
/* 分析输入上限 (字)。水位只推进到真正装进请求且完整读到的最后一条消息:
 * 旧实现先按条截 300 字、再整段截 8000 字, 却把水位提交到全文末尾,
 * 尾部承诺/伏笔从此永久跳过 (Q3)。 */
var ANALYSIS_INPUT_MAX = 8000;
/* LeanMem source fingerprint: short, deterministic hash of the source message fields.
 * Keep the input explicit so edits to id/role/content (and optional seq/thinking) invalidate it. */
function sourceStamp(m){
  m = m || {};
  var raw = JSON.stringify([
    m.conversationId != null ? m.conversationId : (m.conversation_id != null ? m.conversation_id : ""),
    m.mid != null ? m.mid : (m.id != null ? m.id : ""),
    m.seq != null ? m.seq : "",
    m.role || "",
    m.content == null ? "" : String(m.content),
    m.thinking == null ? "" : String(m.thinking)
  ]);
  var h = 0x811c9dc5;
  for(var i = 0; i < raw.length; i++){
    h ^= raw.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return ("00000000" + h.toString(16)).slice(-8);
}
function makeSourceRef(msg, msgRange){
  msg = msg || {};
  var id = msgIdOf(msg);
  if(id == null) return null;
  return {msgId: id, msgFrom: msgRange && msgRange.from != null ? msgRange.from : id,
    msgTo: msgRange && msgRange.to != null ? msgRange.to : id, stamp: sourceStamp(msg)};
}
function sourceHistory(runId, name, history){
  if(Array.isArray(history)) return history;
  var key = runId === "trav" ? "nd_travchat_" + name : "nd_chat_" + runId + "_" + name;
  try {
    if(typeof getHist === "function") return getHist(key);
    var raw;
    if(typeof RP_STORE !== "undefined"){
      if(typeof RP_STORE.getSyncStrict === "function") raw = RP_STORE.getSyncStrict(key);
      else if(typeof RP_STORE.getSync === "function") raw = RP_STORE.getSync(key);
    }
    if(raw == null) raw = localStorage.getItem(key);
    var h = raw == null ? [] : JSON.parse(raw);
    return Array.isArray(h) ? h : [];
  } catch(e){ return []; } // unavailable evidence is not proof of validity; never write here
}
function sourceStatus(entry, history){
  if(!entry || !entry.src) return "unverified";
  var ref = entry.src, list = Array.isArray(history) ? history : [];
  for(var i = 0; i < list.length; i++){
    if(String(msgIdOf(list[i])) === String(ref.msgId))
      return ref.stamp && sourceStamp(list[i]) === ref.stamp ? "verified" : "invalid";
  }
  return "invalid";
}
function sourceBadge(entry, history){
  var status = sourceStatus(entry, history);
  return status === "invalid" ? '<span class="badge warn">出处已失效</span>' :
    (status === "unverified" ? '<span class="badge">出处未验证</span>' : '');
}
function sourceRefForEntry(entry, evidence, msgRange){
  var sources = citationSources(evidence), wanted = entry && entry.sourceMsgId != null ? String(entry.sourceMsgId) : null;
  var source = null;
  for(var i = 0; i < sources.length; i++){
    if(wanted == null || String(msgIdOf(sources[i])) === wanted){ source = sources[i]; break; }
  }
  return source ? makeSourceRef(source, msgRange) : null;
}
function msgIdOf(m){ return m && (m.mid || m.id) ? (m.mid || m.id) : null; }
function findMsgIdx(history, id){
if(!id) return -1;
for(var i = 0; i < history.length; i++) if(msgIdOf(history[i]) === id) return i;
return -1;
}
/* 水位消息被删/被裁剪后, 不能拿旧数组索引直接当位置 (会让新分支首条漏掉, Q4)。
 * 优先用 record 库的原文指针定位上次真正读到的位置; 都找不到时保守从 0 重读,
 * 宁可重复整理一轮, 也不漏事实。 */
function watermarkFallbackIdx(st, history){
var recs = ((st && st.record3) || []).filter(function(r){ return r && !r.legacy; });
if(recs.length && typeof RP_APEX !== "undefined" && RP_APEX.on()) recs = RP_APEX.latestOf(recs);
var i, at;
for(i = recs.length - 1; i >= 0; i--){
at = findMsgIdx(history, recs[i].msg_to);
if(at >= 0) return at + 1;
}
for(i = recs.length - 1; i >= 0; i--){
at = findMsgIdx(history, recs[i].msg_from);
if(at >= 0) return at;
}
return 0;
}
function analysisLine(m, name){
var content = stripNpcSegments(String(m && m.content == null ? "" : m.content));
return (msgIdOf(m) != null ? "[msgId=" + msgIdOf(m) + "] " : "") + (m && m.role === "user" ? "我" : ((m && m.speaker) || name)) + ": " + content;
}
/* 逐条完整装入, 直到下一个整条会超上限; 返回实际读完的最后一条下标。 */
function buildAnalysisInput(history, idx, name){
var lines = [], used = 0, last = -1;
for(var i = idx; i < history.length; i++){
var line = analysisLine(history[i], name), sep = lines.length ? 1 : 0;
if(used + line.length + sep > ANALYSIS_INPUT_MAX){
/* 单条就超上限: 只能截断这一条, 但仍记为已读, 否则永远卡在同一轮。 */
if(!lines.length){ lines.push(line.slice(0, ANALYSIS_INPUT_MAX)); last = i; }
break;
}
lines.push(line); used += line.length + sep; last = i;
}
return {text: lines.join("\n"), lastIncluded: last};
}

async function maybeAnalyzeOnce(runId, name, history, cfg, callChat, cardHint, force){
if(collectPaused() && !force) return {analyzed: false, paused: true};
var st, baseline;
try {
baseline = localStorage.getItem(memKey(runId, name));
st = readForUpdate(runId, name);
} catch(e){ return {analyzed:false, readFailed:true}; }
var lean = leanmemOn();
if(lean && (!st || !st.migrated3)) st = seedStores(st || {});
if(lean && (typeof RP_APEX !== "undefined") && RP_APEX.on()){
var _ae2 = RP_APEX.ensure(st); st = _ae2.st;
}
var upId = (st && st.up_to_msg_id) || null;
var idx = 0;
if(upId){
idx = findMsgIdx(history, upId);
if(idx >= 0) idx += 1;
else idx = watermarkFallbackIdx(st, history); // 水位消息被删: 按 record 指针/保守重读定位
} else {
idx = Math.min((st && st.up_to) || 0, history.length); // 老状态一次性迁移
}
if(history.length - idx < cycle()) return {analyzed: false};
var input = buildAnalysisInput(history, idx, name);
var lastIncluded = input.lastIncluded;
if(lastIncluded < 0) return {analyzed: false};
var newMsgs = input.text;
if(!newMsgs.trim()) return {analyzed: false};
var sumCfg = typeof LLM !== "undefined" ? LLM.resolve("summary") : {base: cfg.base, key: cfg.key, model: cfg.summaryModel || cfg.model};
/* LeanMem: record 指针 = 本次真正送入分析的消息区间 (不是全文) */
var msgRange = null;
if(lean && history.length){
var _f = history[idx], _l = history[lastIncluded];
msgRange = {from: msgIdOf(_f), to: msgIdOf(_l)};
}
var raw = "";
setMemStatus(runId, name, "running"); /* #19 记忆快照状态机: 开始生成 */
try {
raw = await callChat(sumCfg, [
{role: "user", content: lean ? buildAnalysisPrompt3(name, cardHint, st, newMsgs, history) : buildAnalysisPrompt(name, cardHint, st, newMsgs)},
], 0.3);
} catch(e){ setMemStatus(runId, name, "fail"); return {analyzed: false};} // 失败: 不打断, 下次重试
/* A review or manual edit owns the newer snapshot. Retry on the next cycle,
 * without advancing the old watermark or publishing stale candidates. */
try {
readForUpdate(runId, name);
if(localStorage.getItem(memKey(runId, name)) !== baseline){
setMemStatus(runId, name, "fail");
return {analyzed:false, stale:true};
}
} catch(e){ setMemStatus(runId, name, "fail"); return {analyzed:false, readFailed:true}; }
var citationEvidence = {sources: history.slice(idx, lastIncluded + 1)};
var next = lean ? parseState3(raw, st, msgRange, citationEvidence) : parseState(raw, st);
if(!next){ setMemStatus(runId, name, "fail"); return {analyzed: false}; }
/* 水位只到实际读完的最后一条; 剩余消息下次周期继续, 不会漏读也不会谎报已读。 */
next.up_to = lastIncluded + 1;
next.up_to_msg_id = msgIdOf(history[lastIncluded]) || upId || null;
if(!save(runId, name, next, true)){
setMemStatus(runId, name, "fail");
return {analyzed: false, saveFailed: true};
}
setMemStatus(runId, name, "done");
return {analyzed: true};
}

/* 置顶/取消置顶一条记忆 (按 id, 宽松比较) */
function togglePin(runId, name, id){
var st = mutableState(runId, name);
if(!st || !st.short) return null;
var cur = null;
st.short.forEach(function(m){ if(m.id == id){ m.pin = !m.pin; cur = !!m.pin; } });
if(cur !== null && !save(runId, name, st, true)) return null;
return cur;
}
/* 删除一条记忆 */
function delItem(runId, name, id){
var st = mutableState(runId, name);
if(!st || !st.short) return false;
var n0 = st.short.length;
st.short = st.short.filter(function(m){ return m.id != id; });
if(st.short.length === n0) return false;
return save(runId, name, st, true);
}
/* v36: 编辑一条自动记忆（事实/看法/时间）。P0 要求事件簿条目可编辑，之前只有删除。 */
function editItem(runId, name, id, opt){
var st = mutableState(runId, name);
if(!st || !st.short) return {ok: false, err: "none"};
var cur = null;
st.short.forEach(function(m){ if(m && m.id == id) cur = m; });
if(!cur) return {ok: false, err: "none"};
var fact = String((opt && opt.fact) || "").trim().slice(0, 500);
if(!fact) return {ok: false, err: "empty"};
cur.fact = fact;
if(opt && opt.view !== undefined) cur.view = String(opt.view).trim().slice(0, 200);
if(opt && opt.time !== undefined) cur.time = String(opt.time).trim().slice(0, 40);
cur.updatedAt = Date.now();
if(!save(runId, name, st, true)) return {ok:false, err:"save"};
return {ok: true};
}

/* 第 4 项 Facts 手动区: 增/改/删 (自动区由 maybeAnalyze 写入)。总量 FACTS_MAX_CHARS 字, 超限返回 over。 */
function _apexW(){ return (typeof RP_APEX !== "undefined") && RP_APEX.on(); }
function addFact(runId, name, opt){
var st;
try { st = readForUpdate(runId, name); } catch(e){ return {ok:false, err:"read"}; }
st = st || {};
if(leanmemOn() && !st.migrated3) seedStores(st);
var text = String((opt && opt.text) || "").trim().slice(0, 120);
if(!text) return {ok: false, err: "empty"};
var cat = FACT_CATS.indexOf(opt && opt.cat) >= 0 ? opt.cat : "其他";
if(factsChars(st) + text.length > FACTS_MAX_CHARS) return {ok: false, err: "over"};
var p3 = (st.profile3 || []).slice();
var nid = nextStoreId(p3);
if(_apexW()) p3.push(RP_APEX.appendVersion(p3, "p3", nid,
{text: text, cat: cat, fact: true, auto: false, updatedAt: Date.now()}, true));
else p3.push({id: nid, text: text, cat: cat, fact: true, auto: false, updatedAt: Date.now()});
p3 = _apexW() ? RP_APEX.capLogical(p3, PROFILE3_MAX) : p3.slice(-PROFILE3_MAX);
st.profile3 = p3;
if(!save(runId, name, st, true)) return {ok:false, err:"save"};
return {ok: true, id: nid};
}
function editFact(runId, name, id, opt){
var st = mutableState(runId, name);
if(!st || !st.profile3) return {ok: false, err: "none"};
var list = _apexW() ? RP_APEX.latestOf(st.profile3) : st.profile3;
var cur = null, i;
for(i = 0; i < list.length; i++) if(list[i] && list[i].id == id && list[i].fact){ cur = list[i]; break; }
if(!cur) return {ok: false, err: "none"};
var text = String((opt && opt.text) || "").trim().slice(0, 120);
if(!text) return {ok: false, err: "empty"};
var cat = FACT_CATS.indexOf(opt && opt.cat) >= 0 ? opt.cat : "其他";
if(factsChars(st) - String(cur.text || "").length + text.length > FACTS_MAX_CHARS)
return {ok: false, err: "over"};
var p3 = st.profile3.slice();
if(_apexW()) p3.push(RP_APEX.appendVersion(p3, "p3", cur.id,
{text: text, cat: cat, fact: true, auto: !!cur.auto, fromPin: !!cur.fromPin}, false));
else for(i = 0; i < p3.length; i++) if(p3[i] && p3[i].id == id){
p3[i].text = text; p3[i].cat = cat; p3[i].updatedAt = Date.now(); break; }
st.profile3 = p3;
if(!save(runId, name, st, true)) return {ok:false, err:"save"};
return {ok: true};
}
function delFact(runId, name, id){
var st = mutableState(runId, name);
if(!st || !st.profile3) return false;
if(_apexW()){
/* 口径统一（2026-11-24）：APEX 开时删除 = 追加作废版本，历史留痕，
 * 不再像旧版这样把全部版本一并抹掉（与 editFact 的追加语义对齐）。 */
var cur = _latestEntry(st, "profile3", id);
if(!cur || !cur.fact || cur.void) return false;
return voidStoreEntry(runId, name, "profile3", id);
}
var n0 = st.profile3.length;
st.profile3 = st.profile3.filter(function(p){ return !(p && p.id == id && p.fact); });
if(st.profile3.length === n0) return false;
return save(runId, name, st, true);
}

/* 三库条目编辑/作废（2026-11-24 用户拍板补齐）：画像库稳定事实 / 事件库 / 记录库。
 * 编辑与作废都走 APEX 版本链追加（旧版留痕、相册可翻历史）；APEX 关时退回
 * 原地改/直接移除的旧行为。记录库按设计只追加，它的删除就是作废（void 版本），
 * 检索、prompt 组装、相册展示都跳过作废条目（见 factsOf/renderBudgeted/retrieveApex）。 */
var STORE_PREFIX = {profile3: "p3", event3: "e3", record3: "r3"};
function _latestEntry(st, store, id){
var arr = (st && st[store]) || [];
var list = _apexW() ? RP_APEX.latestOf(arr) : arr;
for(var i = 0; i < list.length; i++) if(list[i] && list[i].id == id) return list[i];
return null;
}
function _carryPayload(cur){
var o = {}, k;
for(k in cur) if(["vid", "v", "ts", "supersedes", "void"].indexOf(k) < 0) o[k] = cur[k];
return o;
}
/* 显式替代只写逻辑 id；复制状态，持久化失败不能污染内存缓存。 */
function supersedeEvent(runId, name, id, replacementId){
return _setEventReplacement(runId, name, id, replacementId, false);
}
function restoreEvent(runId, name, id){
return _setEventReplacement(runId, name, id, null, true);
}
function _setEventReplacement(runId, name, id, replacementId, restoring){
var current = mutableState(runId, name);
if(!current || !current.event3) return {ok: false, err: "none"};
var st = JSON.parse(JSON.stringify(current)), cur = _latestEntry(st, "event3", id);
if(!cur || cur.void) return {ok: false, err: "none"};
var target = null;
if(!restoring){
target = _latestEntry(st, "event3", replacementId);
if(!target || target.void || (target.supersededBy != null && target.supersededBy !== "")) return {ok: false, err: "target"};
if(String(cur.id) === String(target.id)) return {ok: false, err: "self"};
}
var payload = _carryPayload(cur);
payload.supersededBy = restoring ? null : target.id;
payload.updatedAt = Date.now();
if(_apexW()) st.event3.push(RP_APEX.appendVersion(st.event3, "e3", cur.id, payload, false));
else Object.keys(payload).forEach(function(k){ cur[k] = payload[k]; });
if(!save(runId, name, st, true)) return {ok: false, err: "save"};
return {ok: true};
}
function editStoreEntry(runId, name, store, id, opt){
if(!STORE_PREFIX[store]) return {ok: false, err: "store"};
var st = mutableState(runId, name);
if(!st || !st[store]) return {ok: false, err: "none"};
var cur = _latestEntry(st, store, id);
if(!cur || cur.void) return {ok: false, err: "none"};
var payload = _carryPayload(cur);
if(store === "profile3"){
if(cur.fact) return {ok: false, err: "fact"}; /* Facts 走 editFact（带字数上限） */
var text = String((opt && opt.text) || "").trim().slice(0, 120);
if(!text) return {ok: false, err: "empty"};
payload.text = text;
} else if(store === "event3"){
var topic = String(opt && opt.topic !== undefined ? opt.topic : (cur.topic || "")).trim().slice(0, 40);
var state = String(opt && opt.state !== undefined ? opt.state : (cur.state || "")).trim().slice(0, 120);
if(!topic && !state) return {ok: false, err: "empty"};
payload.topic = topic; payload.state = state;
if(opt && opt.t_anchor !== undefined) payload.t_anchor = String(opt.t_anchor).trim().slice(0, 40);
} else {
var gist = String((opt && opt.gist) || "").trim().slice(0, 120);
if(!gist) return {ok: false, err: "empty"};
payload.gist = gist;
}
payload.updatedAt = Date.now();
var arr = st[store].slice();
if(_apexW()) arr.push(RP_APEX.appendVersion(arr, STORE_PREFIX[store], cur.id, payload, false));
else for(var i = 0; i < arr.length; i++) if(arr[i] && arr[i].id == id){ for(var k2 in payload) arr[i][k2] = payload[k2]; break; }
st[store] = arr;
if(!save(runId, name, st, true)) return {ok:false, err:"save"};
return {ok: true};
}
function voidStoreEntry(runId, name, store, id){
if(!STORE_PREFIX[store]) return false;
var st = mutableState(runId, name);
if(!st || !st[store]) return false;
var cur = _latestEntry(st, store, id);
if(!cur || cur.void) return false;
var arr = st[store].slice();
if(_apexW()){
var payload = _carryPayload(cur);
payload.void = true; payload.updatedAt = Date.now();
arr.push(RP_APEX.appendVersion(arr, STORE_PREFIX[store], cur.id, payload, false));
} else {
arr = arr.filter(function(e){ return !(e && e.id == id); });
}
st[store] = arr;
return save(runId, name, st, true);
}

/* P1-8: 长期记忆库用量统计 {events, pinned, shortN, longN, shortMax, pinMax} */
var PIN_MAX = 30;
/* 借鉴清单 Tier2 #5: 聊天消息 Pin 上限 5 条 (C.AI "Pin up to 5 messages"); 首次长按弹一次教育气泡 */
var MSG_PIN_MAX = 5;
var PIN_EDU_KEY = "nd_pin_edu_v1";
function msgPinLimitMsg(){ return "Pin up to 5 messages"; }
/* C.AI 教育文案中文化: "To pin a memory, press and hold any chat message. This way, {{name}} will always remember that message in this chat." */
function pinEduText(name){
return "长按任意聊天消息即可 Pin 为记忆。这样一来，" + (name || "TA") +
"在这次聊天中会永远记住这条消息。";
}
function pinEduSeen(){
try{ return localStorage.getItem(PIN_EDU_KEY) === "1"; }catch(e){ return false; }
}
function pinEduMark(){
try{ localStorage.setItem(PIN_EDU_KEY, "1"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* 聊天消息 Pin 计数 (short 里 pin 的条目) */
function chatPinCount(runId, name){
var st = get(runId, name), n = 0;
((st && st.short) || []).forEach(function(m){ if(m && m.pin) n++; });
return n;
}
function canPinChatMsg(runId, name){ return chatPinCount(runId, name) < MSG_PIN_MAX; }
function memStats(runId, name){
var st = get(runId, name);
var short = (st && st.short) || [];
var pinned = 0;
short.forEach(function(m){ if(m.pin) pinned++; });
var apexS = leanmemOn() && (typeof RP_APEX !== "undefined") && RP_APEX.on();
var cntP = 0, cntE = 0, cntR = 0;
if(st){
if(apexS){ cntP = RP_APEX.latestOf(st.profile3).filter(function(e){ return !(e && e.void); }).length;
cntE = RP_APEX.latestOf(st.event3).filter(function(e){ return !(e && e.void); }).length; cntR = RP_APEX.latestOf(st.record3).filter(function(e){ return !(e && e.void); }).length; }
else { cntP = (st.profile3 || []).length; cntE = (st.event3 || []).length; cntR = (st.record3 || []).length; }
}
return {events: short.length, pinned: pinned, shortN: short.length,
longN: (st && st.long) ? 1 : 0, shortMax: SHORT_MAX, pinMax: PIN_MAX,
profileN: cntP, event3N: cntE, recordN: cntR,
lean: leanmemOn() && !!(st && st.migrated3), apex: apexS && !!(st && st.apexMigrated)};
}

return {get: get, readForUpdate: readForUpdate, save: save, clear: clear, renderPrompt: renderPrompt,
renderBudgeted: renderBudgeted, memPoolRatio: memPoolRatio,
ironKey: ironKey, getIronLaw: getIronLaw, saveIronLaw: saveIronLaw,
IRONLAW_MAX: IRONLAW_MAX, estTokens: estTokens,
maybeAnalyze: maybeAnalyze, stripNpcSegments: stripNpcSegments, togglePin: togglePin, delItem: delItem, editItem: editItem,
memStats: memStats, SHORT_MAX: SHORT_MAX, PIN_MAX: PIN_MAX,
leanmemOn: leanmemOn, leanRatio: leanRatio, migrate3: migrate3, seedStores: seedStores,
verifyCitation: verifyCitation, normalizeCitationText: normalizeCitationText,
sourceStamp: sourceStamp, makeSourceRef: makeSourceRef, sourceRefForEntry: sourceRefForEntry,
sourceHistory: sourceHistory, sourceStatus: sourceStatus, sourceBadge: sourceBadge,
buildAnalysisPrompt3: buildAnalysisPrompt3, parseState3: parseState3, eventSimilar: eventSimilar,
PROFILE3_MAX: PROFILE3_MAX, EVENT3_MAX: EVENT3_MAX, RECORD3_MAX: RECORD3_MAX,
FACT_CATS: FACT_CATS, FACTS_MAX_CHARS: FACTS_MAX_CHARS,
EVENT_STRUCT_FIELDS: EVENT_STRUCT_FIELDS, REL_FIELDS: REL_FIELDS,
isFactEntry: isFactEntry, factsOf: factsOf, factsChars: factsChars, getFacts: getFacts,
addFact: addFact, editFact: editFact, delFact: delFact,
review: review, supersedeEvent: supersedeEvent, restoreEvent: restoreEvent,
editStoreEntry: editStoreEntry, voidStoreEntry: voidStoreEntry,
/* 借鉴清单 Tier2 S 级小项 */
MSG_PIN_MAX: MSG_PIN_MAX, msgPinLimitMsg: msgPinLimitMsg, pinEduText: pinEduText,
pinEduSeen: pinEduSeen, pinEduMark: pinEduMark, chatPinCount: chatPinCount,
canPinChatMsg: canPinChatMsg,
PERM_MAX: PERM_MAX, permLimitMsg: permLimitMsg, setEventPerm: setEventPerm,
FACT_PIN_MAX: FACT_PIN_MAX, factPinLimitMsg: factPinLimitMsg, setFactPin: setFactPin,
eventPermCount: eventPermCount, pruneEvents: pruneEvents,
CHATSUM_MAX: CHATSUM_MAX, sumKey: sumKey, getChatSummary: getChatSummary,
saveChatSummary: saveChatSummary,
MEMWIN_DEFAULT: MEMWIN_DEFAULT, memWindowN: memWindowN, applyMemWindow: applyMemWindow,
EVENT_KINDS: EVENT_KINDS, normKind: normKind, kindLabel: kindLabel,
msgInMemory: msgInMemory, delAskText: delAskText,
collectPaused: collectPaused, setCollectPaused: setCollectPaused,
memStatusKey: memStatusKey, getMemStatus: getMemStatus, setMemStatus: setMemStatus,
memStatusLine: memStatusLine,
/* Crossline archive reuses the same AIRP D1 visibility decisions as prompt rendering. */
KNOWLEDGE_LAYERS: KNOWLEDGE_LAYERS, KNOWLEDGE_LAYER_LABELS: KNOWLEDGE_LAYER_LABELS,
knowledgeLayerLabel: knowledgeLayerLabel, normalizeKnowledge: normalizeKnowledge,
knowledgeAccess: knowledgeAccess, knowledgeVisible: knowledgeVisible,
annotateByKnowledge: annotateByKnowledge, mergeKnowledgeLayer: mergeKnowledgeLayer,
memoryVisibility: memoryVisibility, assessApplicability: assessApplicability,
memoryEntryText: memoryEntryText, eventPromptLine: eventPromptLine};
})();
