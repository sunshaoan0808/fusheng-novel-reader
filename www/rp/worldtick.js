/* 原著线 · 世界推进纯模块（P1-f / RP_WORLDTICK）
 *
 * 纯数据/规则状态机：人物目标、私有知识账、计划重算、事件状态机（canon/at_risk/
 * invalidated/replaced/original）与 tick 时间推进。无 DOM、无本地存储、无 LLM、无网络，
 * 不直接调用分支/存储模块，也不写聊天历史/主线。
 *
 * 状态形状：
 *   { v:1, clock:{day:0,label:""}, actors:{ [id]:actor }, events:{ [id]:event }, log:[] }
 *   actor: { id,name,alive,goals:[goal],knowledge:{ [factId]:fact },plan:[planItem],planId:"" }
 *   goal/planItem: { id,label,steps:[] }（字符串输入归一化为同形对象）
 *   fact: { id,text,tags:[],source,day }
 *   event: { id,title,intent,status:"canon",dependsOn:[],actorIds:[],stageId:"",tags:[],reason:"" }
 *   log 条目: { day, changes:[] }，最多保留最近 50 条。
 *
 * 兼容口径：
 *   - normalizeState / ensureWorld 接受旧/坏数据、events 数组或 map、actors 数组或 map；
 *     缺失字段补默认，不修改入参。未知字段安全丢弃（不保留任意扩展字段）。
 *   - 危险键 __proto__ / constructor / prototype 一律丢弃，且不能作为 actor/event/fact id。
 *   - 所有变更函数返回新 state 或 {ok,state,...}，不修改入参。
 *   - addKnowledge 对缺失 actor 自动建档案；同 actor 同 fact id 去重，内容变化时更新。
 *   - recomputePlans/applyRules 按 rules 数组顺序逐 actor 匹配：同一 actor 首条命中规则生效
 *     （更具体规则请排在前面），不同 actor 独立；不匹配/无规则保持内容不变。
 *   - tick 沿 dependsOn 传播：依赖 invalidated 事件的下游变 invalidated；依赖 at_risk 不自动失效；
 *     依赖 replaced 的下游不被判失效（待后续重排）。
 */
(function(root){
"use strict";

var VERSION = 1;
var EVENT_STATUS = {
  canon: "canon",
  at_risk: "at_risk",
  invalidated: "invalidated",
  replaced: "replaced",
  original: "original"
};
var KNOW_SOURCE = {
  witness: "witness",
  traveler: "traveler",
  rumor: "rumor",
  investigation: "investigation"
};
var DANGEROUS = { "__proto__": 1, "constructor": 1, "prototype": 1 };
var MAX_LOG = 50;
var MAX_ACTORS = 500;
var MAX_EVENTS = 5000;
var MAX_KNOWLEDGE = 1000;
var MAX_LIST = 200;

function hasOwn(o, k){
  try { return Object.prototype.hasOwnProperty.call(o, k); } catch(e){ return false; }
}
function ownGet(o, k){
  try { return (o && typeof o === "object" && hasOwn(o, k)) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function cleanStr(v){
  if(v == null) return "";
  var s;
  try { s = String(v); } catch(e){ return ""; }
  s = s.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ")
       .replace(/[\u200b-\u200f\u202a-\u202e\ufeff]/g, "")
       .replace(/\s+/g, " ").trim();
  return s;
}
function safeStr(v, max){
  var s = cleanStr(v);
  if(max > 0 && s.length > max) s = max > 1 ? s.slice(0, max - 1) + "…" : s.slice(0, max);
  return s;
}
function safeId(v){
  var s = cleanStr(v);
  if(s.length > 120) s = s.slice(0, 120);
  if(!s || DANGEROUS[s]) return "";
  return s;
}
function safeNum(v, fallback){
  if(typeof v === "number" && isFinite(v)) return v;
  if(typeof v === "string" && v.trim()){
    var n = Number(v);
    if(isFinite(n)) return n;
  }
  return fallback;
}
function safeClone(v, depth){
  if(v == null) return null;
  if(typeof v === "string") return safeStr(v, 240);
  if(typeof v === "number") return isFinite(v) ? v : 0;
  if(typeof v === "boolean") return v;
  if(depth <= 0) return "";
  if(Array.isArray(v)){
    var arr = [];
    for(var i = 0; i < v.length && i < 80; i++) arr.push(safeClone(v[i], depth - 1));
    return arr;
  }
  if(isObj(v)){
    var o = {}, keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    for(var j = 0; j < keys.length && j < 60; j++){
      var k = keys[j];
      if(DANGEROUS[k]) continue;
      var val;
      try { val = v[k]; } catch(e){ continue; }
      o[cleanStr(k).slice(0, 60)] = safeClone(val, depth - 1);
    }
    return o;
  }
  return "";
}
function listStrs(v, max){
  var out = [], seen = Object.create(null);
  if(v == null) return out;
  var arr = Array.isArray(v) ? v : [v];
  var lim = Math.min(arr.length, max || MAX_LIST);
  for(var i = 0; i < lim; i++){
    var val;
    try { val = arr[i]; } catch(e){ continue; }
    var s = safeStr(val, 120);
    if(!s || seen[s]) continue;
    seen[s] = 1;
    out.push(s);
  }
  return out;
}
function listIds(v, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  var lim = Math.min(v.length, max || MAX_LIST);
  for(var i = 0; i < lim; i++){
    var val;
    try { val = v[i]; } catch(e){ continue; }
    var id = safeId(val);
    if(!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}

function normalizeClock(raw){
  var day = 0, label = "";
  if(typeof raw === "number" || typeof raw === "string"){
    var n = safeNum(raw, 0);
    if(n > 0) day = Math.floor(n);
  } else if(isObj(raw)){
    var rd = ownGet(raw, "day");
    var dn = safeNum(rd, 0);
    if(dn > 0) day = Math.floor(dn);
    label = safeStr(ownGet(raw, "label"), 80);
  }
  if(day > 100000000) day = 100000000;
  return { day: day, label: label };
}

function normalizeSteps(raw){
  var out = [], seen = Object.create(null);
  if(raw == null) return out;
  var arr = Array.isArray(raw) ? raw : [raw];
  for(var i = 0; i < arr.length && i < 60; i++){
    var item = arr[i];
    var s = "";
    if(typeof item === "string" || typeof item === "number"){
      s = safeStr(item, 120);
    } else if(isObj(item)){
      s = safeStr(ownGet(item, "label") || ownGet(item, "title") || ownGet(item, "text") || ownGet(item, "id"), 120);
    }
    if(!s || seen[s]) continue;
    seen[s] = 1;
    out.push(s);
  }
  return out;
}

function normalizeGoalItem(raw, prefix, index){
  var id = "", label = "", steps = [];
  var fallback = prefix + "-" + (index + 1);
  if(typeof raw === "string" || typeof raw === "number"){
    label = safeStr(raw, 120);
    if(!label) return null;
    id = safeId(label) || fallback;
  } else if(isObj(raw)){
    label = safeStr(ownGet(raw, "label") || ownGet(raw, "text") || ownGet(raw, "name") || ownGet(raw, "id"), 120);
    id = safeId(ownGet(raw, "id")) || safeId(label) || fallback;
    steps = normalizeSteps(ownGet(raw, "steps"));
    if(!label) label = id;
  } else {
    return null;
  }
  if(!id || DANGEROUS[id]) id = fallback;
  return { id: id, label: label || id, steps: steps };
}
function normalizeItemList(raw, prefix, max){
  var out = [], seen = Object.create(null);
  if(raw == null) return out;
  var arr = Array.isArray(raw) ? raw : [raw];
  var lim = Math.min(arr.length, max || 60);
  for(var i = 0; i < lim; i++){
    var item;
    try { item = normalizeGoalItem(arr[i], prefix, i); } catch(e){ continue; }
    if(!item) continue;
    var key = item.id + "\u0001" + item.label;
    if(seen[key]) continue;
    seen[key] = 1;
    out.push(item);
  }
  return out;
}
function derivePlanId(plan){
  if(!Array.isArray(plan) || !plan.length) return "";
  var first = plan[0];
  if(!isObj(first)) return "";
  return safeId(first.id) || safeId(first.label) || "";
}

function normalizeFact(raw, fallbackId, meta, defaultDay){
  var id = "", text = "", tags = [], source = "", day = defaultDay, confidence = 0.8;
  if(typeof raw === "string" || typeof raw === "number"){
    text = safeStr(raw, 500);
    if(!text) return null;
    id = safeId(text.slice(0, 120));
  } else if(isObj(raw)){
    id = safeId(ownGet(raw, "id")) || safeId(ownGet(raw, "factId")) || safeId(fallbackId);
    text = safeStr(ownGet(raw, "text") || ownGet(raw, "label") || ownGet(raw, "name") || ownGet(raw, "id"), 500);
    if(!id && text) id = safeId(text.slice(0, 120));
    if(!text && id) text = id;
    tags = listStrs(ownGet(raw, "tags"), 50);
    source = safeStr(ownGet(raw, "source"), 40);
    var d = safeNum(ownGet(raw, "day"), NaN);
    if(isFinite(d)) day = Math.max(0, Math.floor(d));
    var rc = ownGet(raw, "confidence");
    if(rc !== undefined && rc !== null && rc !== ""){
      var rcn = safeNum(rc, NaN);
      if(isFinite(rcn)) confidence = Math.max(0, Math.min(1, rcn));
    }
  } else {
    return null;
  }
  if(isObj(meta)){
    var mt = ownGet(meta, "tags");
    if(mt != null){
      var extra = listStrs(mt, 50);
      for(var i = 0; i < extra.length; i++){
        if(tags.indexOf(extra[i]) < 0) tags.push(extra[i]);
      }
    }
    var ms = ownGet(meta, "source");
    if(ms != null && cleanStr(ms)) source = safeStr(ms, 40);
    var md = safeNum(ownGet(meta, "day"), NaN);
    if(isFinite(md)) day = Math.max(0, Math.floor(md));
    var mc = ownGet(meta, "confidence");
    if(mc !== undefined && mc !== null && mc !== ""){
      var mcn = safeNum(mc, NaN);
      if(isFinite(mcn)) confidence = Math.max(0, Math.min(1, mcn));
    }
  }
  if(!id) return null;
  if(!source) source = KNOW_SOURCE.witness;
  var dn = safeNum(day, 0);
  if(!isFinite(dn) || dn < 0) dn = 0;
  return {
    id: id,
    text: text || id,
    tags: tags,
    source: source,
    day: Math.floor(dn),
    confidence: confidence
  };
}
function normalizeKnowledgeMap(raw, defaultDay){
  var out = {};
  if(raw == null) return out;
  if(Array.isArray(raw)){
    for(var i = 0; i < raw.length && i < MAX_KNOWLEDGE; i++){
      var f = normalizeFact(raw[i], "", null, defaultDay);
      if(f && !hasOwn(out, f.id)) out[f.id] = f;
    }
    return out;
  }
  if(!isObj(raw)) return out;
  var keys;
  try { keys = Object.keys(raw); } catch(e){ keys = []; }
  for(var j = 0; j < keys.length && j < MAX_KNOWLEDGE; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var val = ownGet(raw, k);
    var fact = normalizeFact(val, k, null, defaultDay);
    if(!fact) continue;
    if(hasOwn(out, fact.id)) continue;
    out[fact.id] = fact;
  }
  return out;
}

function normalizeActor(raw, fallbackId, defaultDay){
  if(!isObj(raw)) return null;
  var id = safeId(ownGet(raw, "id")) || safeId(fallbackId);
  if(!id) return null;
  var name = safeStr(ownGet(raw, "name") || ownGet(raw, "label") || id, 80) || id;
  var aliveRaw = ownGet(raw, "alive");
  var alive = !(aliveRaw === false || aliveRaw === 0 || aliveRaw === "false");
  var goals = normalizeItemList(ownGet(raw, "goals"), "goal", 50);
  var knowledge = normalizeKnowledgeMap(ownGet(raw, "knowledge"), defaultDay);
  var plan = normalizeItemList(ownGet(raw, "plan"), "plan", 60);
  var planId = safeId(ownGet(raw, "planId")) || derivePlanId(plan);
  var out = {
    id: id,
    name: name,
    alive: alive,
    goals: goals,
    knowledge: knowledge,
    plan: plan,
    planId: planId
  };
  var tags = listStrs(ownGet(raw, "tags"), 50);
  if(tags.length) out.tags = tags;
  /* P1-j：运行时行动桥需要的可选能力/资源/时间/位置字段；仅显式存在时保留，
   * 不改变旧状态形状，坏字段安全裁剪。 */
  var rawAttrs = ownGet(raw, "attrs");
  if(isObj(rawAttrs)){
    var attrsClone = safeClone(rawAttrs, 4);
    if(isObj(attrsClone) && Object.keys(attrsClone).length) out.attrs = attrsClone;
  }
  ["ability", "resource", "busy", "busyUntilDay", "timeOk", "locationId", "factionId", "trust", "relay"].forEach(function(k){
    if(!hasOwn(raw, k)) return;
    var v = ownGet(raw, k);
    if(v === undefined || v === null) return;
    if(k === "ability" || k === "resource"){
      var n = safeNum(v, NaN);
      if(isFinite(n)) out[k] = n;
    } else if(k === "busyUntilDay"){
      var bd = safeNum(v, NaN);
      if(isFinite(bd) && bd >= 0) out[k] = Math.floor(bd);
    } else if(k === "busy") out[k] = (v === true || v === 1 || v === "true" || v === "1") ? true : false;
    else if(k === "timeOk") out[k] = !(v === false || v === 0 || v === "false" || v === "0");
    else if(k === "locationId" || k === "factionId"){ var sid = safeId(v); if(sid) out[k] = sid; }
    else out[k] = safeClone(v, 3);
  });
  return out;
}
function normalizeActorsMap(raw, defaultDay){
  var out = {};
  if(raw == null) return out;
  if(Array.isArray(raw)){
    for(var i = 0; i < raw.length && i < MAX_ACTORS; i++){
      var a = normalizeActor(raw[i], "", defaultDay);
      if(a && !hasOwn(out, a.id)) out[a.id] = a;
    }
    return out;
  }
  if(!isObj(raw)) return out;
  var keys;
  try { keys = Object.keys(raw); } catch(e){ keys = []; }
  for(var j = 0; j < keys.length && j < MAX_ACTORS; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var actor = normalizeActor(ownGet(raw, k), k, defaultDay);
    if(!actor) continue;
    if(hasOwn(out, actor.id)) continue;
    out[actor.id] = actor;
  }
  return out;
}

function normalizeEvent(raw, fallbackId){
  if(!isObj(raw)) return null;
  var id = safeId(ownGet(raw, "id")) || safeId(fallbackId);
  if(!id) return null;
  var title = safeStr(ownGet(raw, "title") || ownGet(raw, "label") || ownGet(raw, "name") || id, 120) || id;
  var intent = safeStr(ownGet(raw, "intent") || ownGet(raw, "description") || ownGet(raw, "summary"), 240);
  var status = cleanStr(ownGet(raw, "status"));
  if(!EVENT_STATUS[status]) status = EVENT_STATUS.canon;
  var dependsOn = listIds(ownGet(raw, "dependsOn"), 100);
  var actorIds = listIds(ownGet(raw, "actorIds"), 100);
  var stageId = safeId(ownGet(raw, "stageId"));
  var tags = listStrs(ownGet(raw, "tags"), 50);
  var reason = safeStr(ownGet(raw, "reason") || ownGet(raw, "note"), 160);
  var evOut = {
    id: id,
    title: title,
    intent: intent,
    status: status,
    dependsOn: dependsOn,
    actorIds: actorIds,
    stageId: stageId,
    tags: tags,
    reason: reason
  };
  var locId = safeId(ownGet(raw, "locationId"));
  if(locId) evOut.locationId = locId;
  return evOut;
}
function normalizeEventsMap(raw){
  var out = {};
  if(raw == null) return out;
  if(Array.isArray(raw)){
    for(var i = 0; i < raw.length && i < MAX_EVENTS; i++){
      var ev = normalizeEvent(raw[i], "");
      if(ev && !hasOwn(out, ev.id)) out[ev.id] = ev;
    }
    return out;
  }
  if(!isObj(raw)) return out;
  var keys;
  try { keys = Object.keys(raw); } catch(e){ keys = []; }
  for(var j = 0; j < keys.length && j < MAX_EVENTS; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var event = normalizeEvent(ownGet(raw, k), k);
    if(!event) continue;
    if(hasOwn(out, event.id)) continue;
    out[event.id] = event;
  }
  return out;
}

/* ================= P1-h：隐含因果边（纯函数） =================
 * 同一 stageId 内按原始数组顺序，若事件 B 与前面事件 A 共享 actorId，且 B 的
 * 现有 dependsOn 尚无同幕任何事件（opts.strict=true 时要求 dependsOn 完全为空），
 * 则把最近的同 actor 前置事件 A.id 补进 B.dependsOn。
 * 保留原始依赖顺序；去重、防环（加入前检查 A 沿 dependsOn 可否到达 B）；
 * 不修改入参数组/对象，返回新的浅拷贝事件数组。坏输入安全返回 []。 */
function _cloneEventShallow(src){
  var out = {};
  var keys;
  try{ keys = Object.keys(src); }catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k]) continue;
    var val;
    try{ val = src[k]; }catch(e){ continue; }
    if(Array.isArray(val)) out[k] = val.slice();
    else out[k] = val;
  }
  return out;
}
function _depsReach(startId, targetId, depsMap, maxNodes){
  if(!startId || !targetId) return false;
  var stack = [startId], seen = Object.create(null), guard = 0;
  var lim = (maxNodes > 0) ? maxNodes : 5000;
  while(stack.length && guard < lim){
    guard++;
    var cur = stack.pop();
    if(cur === targetId) return true;
    if(seen[cur]) continue;
    seen[cur] = 1;
    var deps = hasOwn(depsMap, cur) ? depsMap[cur] : null;
    if(!Array.isArray(deps)) continue;
    for(var i = 0; i < deps.length; i++){
      var dep = safeId(deps[i]);
      if(dep && !seen[dep]) stack.push(dep);
    }
  }
  return false;
}
function enrichEventGraph(events, opts){
  try{
    if(!Array.isArray(events)) return [];
    var o = isObj(opts) ? opts : {};
    var strict = ownGet(o, "strict") === true;
    var out = [], seen = Object.create(null), stageOf = Object.create(null), depsMap = Object.create(null);
    var lim = Math.min(events.length, MAX_EVENTS);
    for(var i = 0; i < lim; i++){
      var raw = events[i];
      if(!isObj(raw)) continue;
      var id = safeId(ownGet(raw, "id"));
      if(!id || seen[id]) continue;
      var ev = _cloneEventShallow(raw);
      ev.id = id;
      ev.dependsOn = listIds(ownGet(raw, "dependsOn"), 100);
      ev.actorIds = listIds(ownGet(raw, "actorIds"), 100);
      seen[id] = 1;
      stageOf[id] = safeId(ownGet(raw, "stageId"));
      depsMap[id] = ev.dependsOn;
      out.push(ev);
    }
    var lastByStage = Object.create(null);
    for(var idx = 0; idx < out.length; idx++){
      var B = out[idx];
      var stageId = stageOf[B.id] || "";
      if(!hasOwn(lastByStage, stageId)) lastByStage[stageId] = Object.create(null);
      var prevActors = lastByStage[stageId];
      var actors = B.actorIds || [];
      var deps = B.dependsOn || [];
      if(actors.length){
        var skip = false;
        if(strict){
          if(deps.length) skip = true;
        } else {
          for(var d = 0; d < deps.length; d++){
            var depId = safeId(deps[d]);
            if(depId && hasOwn(stageOf, depId) && stageOf[depId] === stageId){
              skip = true;
              break;
            }
          }
        }
        if(!skip){
          var bestIdx = -1, bestId = "";
          for(var ai = 0; ai < actors.length; ai++){
            var rec = prevActors[actors[ai]];
            if(rec && rec.idx > bestIdx){
              bestIdx = rec.idx;
              bestId = rec.id;
            }
          }
          if(bestId && bestId !== B.id && deps.indexOf(bestId) < 0){
            /* 新增边 B -> A；若 A 沿现有 dependsOn 可达 B 则成环，保守跳过。 */
            if(!_depsReach(bestId, B.id, depsMap, out.length + 2)){
              deps.push(bestId);
            }
          }
        }
      }
      for(var ua = 0; ua < actors.length; ua++){
        prevActors[actors[ua]] = { idx: idx, id: B.id };
      }
    }
    return out;
  }catch(e){
    return [];
  }
}

function normalizeChange(raw){
  if(!isObj(raw)) return null;
  var out = {};
  var type = safeStr(ownGet(raw, "type") || ownGet(raw, "kind"), 40);
  if(type) out.type = type;
  var actorId = safeId(ownGet(raw, "actorId"));
  if(actorId) out.actorId = actorId;
  var eventId = safeId(ownGet(raw, "eventId"));
  if(eventId) out.eventId = eventId;
  var ruleId = safeId(ownGet(raw, "ruleId"));
  if(ruleId) out.ruleId = ruleId;
  var cause = safeId(ownGet(raw, "cause"));
  if(cause) out.cause = cause;
  var reason = safeStr(ownGet(raw, "reason"), 160);
  if(reason) out.reason = reason;
  if(hasOwn(raw, "before")) out.before = safeClone(ownGet(raw, "before"), 3);
  if(hasOwn(raw, "after")) out.after = safeClone(ownGet(raw, "after"), 3);
  if(!type && !actorId && !eventId && !reason) return null;
  return out;
}
function normalizeLog(raw){
  var out = [];
  if(!Array.isArray(raw)) return out;
  var start = Math.max(0, raw.length - MAX_LOG);
  for(var i = start; i < raw.length; i++){
    var rec = raw[i];
    if(!isObj(rec)) continue;
    var dayNum = safeNum(ownGet(rec, "day"), 0);
    var day = isFinite(dayNum) && dayNum > 0 ? Math.floor(dayNum) : 0;
    var changes = [];
    var rawChanges = ownGet(rec, "changes");
    if(Array.isArray(rawChanges)){
      for(var j = 0; j < rawChanges.length && j < 200; j++){
        var c = normalizeChange(rawChanges[j]);
        if(c) changes.push(c);
      }
    }
    var item = { day: day, changes: changes };
    var recReason = safeStr(ownGet(rec, "reason"), 60);
    if(recReason) item.reason = recReason;
    out.push(item);
  }
  if(out.length > MAX_LOG) out = out.slice(out.length - MAX_LOG);
  return out;
}

function coerceStateObject(raw){
  var src = raw;
  if(typeof src === "string"){
    var s = src.trim();
    if(s && s.charAt(0) === "{"){
      try { src = JSON.parse(s); } catch(e){ src = null; }
    } else {
      src = null;
    }
  }
  return isObj(src) ? src : null;
}

function normalizeStateRaw(raw, opts){
  var src = coerceStateObject(raw);
  var o = isObj(opts) ? opts : null;
  var clockRaw = null, actorsRaw = null, eventsRaw = null, logRaw = null;
  if(src){
    clockRaw = ownGet(src, "clock");
    if(clockRaw === undefined){
      var oldDay = ownGet(src, "day");
      var oldLabel = ownGet(src, "label");
      if(oldDay !== undefined || oldLabel !== undefined) clockRaw = { day: oldDay, label: oldLabel };
    }
    actorsRaw = ownGet(src, "actors");
    eventsRaw = ownGet(src, "events");
    logRaw = ownGet(src, "log");
  }
  if(clockRaw === undefined && o) clockRaw = ownGet(o, "clock");
  if(clockRaw === undefined && o){
    var od = ownGet(o, "day");
    var ol = ownGet(o, "label");
    if(od !== undefined || ol !== undefined) clockRaw = { day: od, label: ol };
  }
  if(actorsRaw === undefined && o) actorsRaw = ownGet(o, "actors");
  if(eventsRaw === undefined && o) eventsRaw = ownGet(o, "events");
  if(logRaw === undefined && o) logRaw = ownGet(o, "log");
  var clock = normalizeClock(clockRaw);
  var out = {
    v: VERSION,
    clock: clock,
    actors: normalizeActorsMap(actorsRaw, clock.day),
    events: normalizeEventsMap(eventsRaw),
    log: normalizeLog(logRaw)
  };
  if(src){
    var aai = ownGet(src, "appliedActionIds");
    if(Array.isArray(aai)){
      var ids = listIds(aai, 200);
      if(ids.length) out.appliedActionIds = ids;
    }
    var alog = ownGet(src, "actionLog");
    if(Array.isArray(alog)){
      var entries = [];
      for(var ai = Math.max(0, alog.length - 200); ai < alog.length && entries.length < 200; ai++){
        if(isObj(alog[ai])) entries.push(safeClone(alog[ai], 4));
      }
      if(entries.length) out.actionLog = entries;
    }
    var ltk = ownGet(src, "lastTickKey");
    if(typeof ltk === "string" && ltk.trim()) out.lastTickKey = safeStr(ltk, 160);
    var ltr = ownGet(src, "lastTickReason");
    if(typeof ltr === "string" && ltr.trim()) out.lastTickReason = safeStr(ltr, 60);
  }
  return out;
}
function normalizeState(raw, opts){
  try {
    return normalizeStateRaw(raw, opts);
  } catch(e){
    return { v: VERSION, clock: { day: 0, label: "" }, actors: {}, events: {}, log: [] };
  }
}

function ensureWorld(plotrunOrState, opts){
  try {
    var src = coerceStateObject(plotrunOrState);
    if(src){
      var w = ownGet(src, "world");
      if(isObj(w) && (hasOwn(w, "clock") || hasOwn(w, "actors") || hasOwn(w, "events") || hasOwn(w, "log") || hasOwn(w, "v"))){
        return normalizeState(w, opts);
      }
    }
    return normalizeState(src, opts);
  } catch(e){
    return normalizeState(null, opts);
  }
}

function sameFact(a, b){
  if(!a || !b) return false;
  if(a.id !== b.id || a.text !== b.text || a.source !== b.source || a.day !== b.day) return false;
  var ac = (typeof a.confidence === "number" && isFinite(a.confidence)) ? a.confidence : 0.8;
  var bc = (typeof b.confidence === "number" && isFinite(b.confidence)) ? b.confidence : 0.8;
  if(ac !== bc) return false;
  if(a.tags.length !== b.tags.length) return false;
  for(var i = 0; i < a.tags.length; i++){
    if(a.tags[i] !== b.tags[i]) return false;
  }
  return true;
}
function addKnowledge(state, actorId, fact, meta){
  var base = normalizeState(state);
  var aid = safeId(actorId);
  if(!aid){
    return { ok: false, state: base, added: false, updated: false, error: "invalid actorId" };
  }
  var f = null;
  try { f = normalizeFact(fact, "", meta, base.clock.day); } catch(e){ f = null; }
  if(!f){
    return { ok: false, state: base, added: false, updated: false, error: "invalid fact" };
  }
  var actor = hasOwn(base.actors, aid) ? base.actors[aid] : null;
  if(!actor){
    actor = { id: aid, name: aid, alive: true, goals: [], knowledge: {}, plan: [], planId: "" };
    base.actors[aid] = actor;
  }
  var prev = hasOwn(actor.knowledge, f.id) ? actor.knowledge[f.id] : null;
  if(prev){
    var rawFactObj = isObj(fact);
    var metaObj = isObj(meta);
    var hasSource = (rawFactObj && hasOwn(fact, "source")) || (metaObj && hasOwn(meta, "source"));
    var hasDay = (rawFactObj && hasOwn(fact, "day")) || (metaObj && hasOwn(meta, "day"));
    var hasTags = (rawFactObj && hasOwn(fact, "tags")) || (metaObj && hasOwn(meta, "tags"));
    var hasConf = (rawFactObj && hasOwn(fact, "confidence")) || (metaObj && hasOwn(meta, "confidence"));
    if(!hasSource && prev.source) f.source = prev.source;
    if(!hasDay && typeof prev.day === "number") f.day = prev.day;
    if(!hasTags && prev.tags) f.tags = prev.tags.slice();
    if(!hasConf && typeof prev.confidence === "number") f.confidence = prev.confidence;
  }
  if(prev && sameFact(prev, f)){
    return { ok: true, state: base, added: false, updated: false, fact: prev };
  }
  actor.knowledge[f.id] = f;
  return {
    ok: true,
    state: base,
    added: !prev,
    updated: !!prev,
    fact: f
  };
}

function factMatches(fact, query){
  if(!fact || !query) return false;
  if(fact.id === query) return true;
  if(fact.tags && fact.tags.indexOf(query) >= 0) return true;
  if(fact.text && fact.text === query) return true;
  return false;
}
function actorHasKnowledge(actor, query){
  if(!actor || !query) return false;
  var ids = Object.keys(actor.knowledge);
  for(var i = 0; i < ids.length; i++){
    if(factMatches(actor.knowledge[ids[i]], query)) return true;
  }
  return false;
}
function actorHasTag(actor, tag){
  if(!actor || !tag) return false;
  var ids = Object.keys(actor.knowledge);
  for(var i = 0; i < ids.length; i++){
    var f = actor.knowledge[ids[i]];
    if(f && f.tags && f.tags.indexOf(tag) >= 0) return true;
  }
  return false;
}
function whoKnows(state, factIdOrTag){
  var st = normalizeState(state);
  var q = safeStr(factIdOrTag, 160);
  if(!q) return [];
  var ids = Object.keys(st.actors).sort();
  var out = [];
  for(var i = 0; i < ids.length; i++){
    var actor = st.actors[ids[i]];
    if(actor && actorHasKnowledge(actor, q)) out.push(actor.id);
  }
  return out;
}

function setGoal(state, actorId, goal){
  var st = normalizeState(state);
  var aid = safeId(actorId);
  if(!aid){
    return { ok: false, state: st, goals: [], error: "invalid actorId" };
  }
  var actor = hasOwn(st.actors, aid) ? st.actors[aid] : null;
  if(!actor){
    actor = { id: aid, name: aid, alive: true, goals: [], knowledge: {}, plan: [], planId: "" };
    st.actors[aid] = actor;
  }
  actor.goals = normalizeItemList(goal, "goal", 50);
  return { ok: true, state: st, goals: actor.goals };
}

function setPlan(state, actorId, plan, meta){
  var st = normalizeState(state);
  var aid = safeId(actorId);
  if(!aid){
    return { ok: false, state: st, plan: [], planId: "", error: "invalid actorId" };
  }
  var actor = hasOwn(st.actors, aid) ? st.actors[aid] : null;
  if(!actor){
    actor = { id: aid, name: aid, alive: true, goals: [], knowledge: {}, plan: [], planId: "" };
    st.actors[aid] = actor;
  }
  var nextPlan = normalizeItemList(plan, "plan", 60);
  var nextId = "";
  if(isObj(meta)){
    nextId = safeId(ownGet(meta, "planId")) || safeId(ownGet(meta, "id"));
  }
  if(!nextId) nextId = derivePlanId(nextPlan);
  if(isObj(meta)){
    var ml = ownGet(meta, "label");
    if(ml != null && cleanStr(ml) && nextPlan.length === 1 && !nextPlan[0].label){
      nextPlan[0].label = safeStr(ml, 120);
    }
  }
  actor.plan = nextPlan;
  actor.planId = nextId;
  return { ok: true, state: st, plan: actor.plan, planId: actor.planId };
}

function planLabelOf(actor){
  if(!actor || !Array.isArray(actor.plan) || !actor.plan.length) return "";
  var parts = [], seen = Object.create(null);
  function pushPart(s){
    s = safeStr(s, 120);
    if(!s || seen[s]) return;
    seen[s] = 1;
    parts.push(s);
  }
  for(var i = 0; i < actor.plan.length; i++){
    var item = actor.plan[i];
    if(!isObj(item)) continue;
    pushPart(item.label || item.id);
    if(Array.isArray(item.steps)){
      for(var j = 0; j < item.steps.length; j++){
        if(isObj(item.steps[j])) pushPart(item.steps[j].label || item.steps[j].id);
        else pushPart(item.steps[j]);
      }
    }
  }
  return parts.join("/");
}

function normalizeRule(raw, index){
  if(!isObj(raw)) return null;
  var id = safeId(ownGet(raw, "id")) || ("rule-" + (index + 1));
  var actorId = safeId(ownGet(raw, "actorId"));
  var actorTag = safeStr(ownGet(raw, "actorTag"), 80);
  var requiresKnowledge = listStrs(ownGet(raw, "requiresKnowledge"), 100);
  var requiresTags = listStrs(ownGet(raw, "requiresTags"), 100);
  var requiresGoals = listStrs(ownGet(raw, "requiresGoals"), 100);
  var forbidKnowledge = listStrs(ownGet(raw, "forbidKnowledge"), 100);
  var fromPlanId = safeId(ownGet(raw, "fromPlanId"));
  var hasPlan = false, planSpec = null;
  var sp = undefined;
  if(hasOwn(raw, "setPlan")) sp = ownGet(raw, "setPlan");
  if(sp !== undefined && sp !== null){
    hasPlan = true;
    planSpec = sp;
  } else {
    var pf = ownGet(raw, "plan");
    if(pf !== undefined && pf !== null){
      hasPlan = true;
      planSpec = pf;
    }
  }
  var planIdOverride = safeId(ownGet(raw, "planId")) || safeId(ownGet(raw, "setPlanId"));
  if(isObj(planSpec)){
    planIdOverride = safeId(ownGet(planSpec, "id")) || planIdOverride;
  }
  var effects = [];
  var rawEffects = ownGet(raw, "eventEffects");
  if(Array.isArray(rawEffects)){
    for(var i = 0; i < rawEffects.length && i < 100; i++){
      var eff = rawEffects[i];
      if(!isObj(eff)) continue;
      var eventId = safeId(ownGet(eff, "eventId") || ownGet(eff, "id"));
      var status = cleanStr(ownGet(eff, "status"));
      if(!eventId) continue;
      if(status !== "at_risk" && status !== "invalidated") continue;
      effects.push({
        eventId: eventId,
        status: status,
        reason: safeStr(ownGet(eff, "reason"), 160)
      });
    }
  }
  return {
    id: id,
    actorId: actorId,
    actorTag: actorTag,
    requiresKnowledge: requiresKnowledge,
    requiresTags: requiresTags,
    requiresGoals: requiresGoals,
    forbidKnowledge: forbidKnowledge,
    fromPlanId: fromPlanId,
    hasPlan: hasPlan,
    planSpec: planSpec,
    planIdOverride: planIdOverride,
    eventEffects: effects,
    reason: safeStr(ownGet(raw, "reason"), 160)
  };
}

function actorMatchesRule(actor, rule){
  if(rule.actorId && actor.id !== rule.actorId) return false;
  if(rule.actorTag && !(actor.id === rule.actorTag || actor.name === rule.actorTag ||
      (actor.tags && actor.tags.indexOf(rule.actorTag) >= 0) || actorHasTag(actor, rule.actorTag))){
    return false;
  }
  for(var i = 0; i < rule.requiresKnowledge.length; i++){
    if(!actorHasKnowledge(actor, rule.requiresKnowledge[i])) return false;
  }
  for(var j = 0; j < rule.requiresTags.length; j++){
    if(!actorHasTag(actor, rule.requiresTags[j])) return false;
  }
  for(var k = 0; k < rule.requiresGoals.length; k++){
    var req = rule.requiresGoals[k];
    var found = false;
    for(var g = 0; g < actor.goals.length; g++){
      var goal = actor.goals[g];
      if(!goal) continue;
      if(goal.id === req || goal.label === req || (goal.steps && goal.steps.indexOf(req) >= 0)){
        found = true;
        break;
      }
    }
    if(!found) return false;
  }
  for(var f = 0; f < rule.forbidKnowledge.length; f++){
    if(actorHasKnowledge(actor, rule.forbidKnowledge[f])) return false;
  }
  if(rule.fromPlanId){
    var curId = actor.planId || derivePlanId(actor.plan);
    if(curId !== rule.fromPlanId) return false;
  }
  return true;
}

function applyEventStatus(current, target){
  current = EVENT_STATUS[current] ? current : EVENT_STATUS.canon;
  if(target !== "at_risk" && target !== "invalidated") return current;
  if(current === "invalidated" || current === "replaced") return current;
  if(target === "invalidated") return "invalidated";
  if(target === "at_risk"){
    if(current === "canon" || current === "original" || current === "at_risk") return "at_risk";
  }
  return current;
}

function recomputePlans(state, rules){
  var st = normalizeState(state);
  var changes = [];
  var rawRules = Array.isArray(rules) ? rules : [];
  var list = [];
  for(var i = 0; i < rawRules.length && i < 500; i++){
    var nr = null;
    try { nr = normalizeRule(rawRules[i], i); } catch(e){ nr = null; }
    if(nr) list.push(nr);
  }
  var actorIds = Object.keys(st.actors).sort();
  for(var a = 0; a < actorIds.length; a++){
    var actor = st.actors[actorIds[a]];
    if(!actor) continue;
    var matched = null;
    for(var r = 0; r < list.length; r++){
      if(actorMatchesRule(actor, list[r])){
        matched = list[r];
        break;
      }
    }
    if(!matched) continue;
    if(matched.hasPlan){
      var oldPlanId = actor.planId || derivePlanId(actor.plan);
      var oldPlanLabel = planLabelOf(actor);
      var nextPlan = normalizeItemList(matched.planSpec, "plan", 60);
      var nextPlanId = matched.planIdOverride || derivePlanId(nextPlan);
      var oldKey = JSON.stringify({ id: oldPlanId, plan: actor.plan });
      var newKey = JSON.stringify({ id: nextPlanId, plan: nextPlan });
      if(oldKey !== newKey){
        actor.plan = nextPlan;
        actor.planId = nextPlanId;
        changes.push({
          type: "plan",
          actorId: actor.id,
          before: { planId: oldPlanId, planLabel: oldPlanLabel },
          after: { planId: nextPlanId, planLabel: planLabelOf(actor) },
          reason: matched.reason || ("规则 " + matched.id + " 重算计划"),
          ruleId: matched.id
        });
      }
    }
    for(var e = 0; e < matched.eventEffects.length; e++){
      var eff = matched.eventEffects[e];
      var ev = hasOwn(st.events, eff.eventId) ? st.events[eff.eventId] : null;
      if(!ev) continue;
      var before = ev.status;
      var after = applyEventStatus(before, eff.status);
      if(after !== before){
        ev.status = after;
        ev.reason = eff.reason || matched.reason || ("规则 " + matched.id + " 触发");
        changes.push({
          type: "event_status",
          eventId: ev.id,
          before: before,
          after: after,
          reason: ev.reason,
          ruleId: matched.id,
          actorId: actor.id
        });
      }
    }
  }
  return { ok: true, state: st, changes: changes };
}
var applyRules = recomputePlans;

function propagateEvents(st, changes){
  var ids = Object.keys(st.events).sort();
  var changed = true;
  var guard = 0;
  var maxIter = ids.length * 2 + 3;
  while(changed && guard < maxIter){
    changed = false;
    guard++;
    for(var i = 0; i < ids.length; i++){
      var ev = st.events[ids[i]];
      if(!ev) continue;
      if(ev.status === "invalidated" || ev.status === "replaced") continue;
      var badDep = "";
      for(var d = 0; d < ev.dependsOn.length; d++){
        var up = st.events[ev.dependsOn[d]];
        if(up && up.status === "invalidated"){
          badDep = up.id;
          break;
        }
      }
      if(!badDep) continue;
      var before = ev.status;
      ev.status = "invalidated";
      ev.reason = "依赖事件 " + badDep + " 已失效";
      changes.push({
        type: "event_status",
        eventId: ev.id,
        before: before,
        after: "invalidated",
        reason: ev.reason,
        cause: badDep
      });
      changed = true;
    }
  }
}

function tick(state, opts){
  try {
    var st = normalizeState(state);
    var o = isObj(opts) ? opts : {};
    var rawDays = ownGet(o, "days");
    var days;
    if(rawDays === undefined || rawDays === null) days = 1;
    else {
      var dn = safeNum(rawDays, 0);
      days = dn > 0 ? Math.floor(dn) : 0;
    }
    if(days > 100000) days = 100000;
    var oldLabel = st.clock.label;
    var oldDay = st.clock.day;
    var newDay = oldDay + days;
    if(!isFinite(newDay) || newDay < 0) newDay = oldDay;
    if(newDay > 100000000) newDay = 100000000;
    st.clock.day = newDay;
    var rawLabel = ownGet(o, "label");
    if(rawLabel != null){
      var lb = safeStr(rawLabel, 80);
      if(lb) st.clock.label = lb;
    }
    var rules = ownGet(o, "rules");
    var rr = recomputePlans(st, Array.isArray(rules) ? rules : []);
    st = rr.state;
    var changes = rr.changes.slice();
    propagateEvents(st, changes);
    var labelChanged = st.clock.label !== oldLabel;
    if(days !== 0 || changes.length > 0 || labelChanged){
      var logRec = { day: st.clock.day, changes: safeClone(changes, 4) };
      var tickReason = safeStr(ownGet(o, "reason"), 60);
      if(tickReason) logRec.reason = tickReason;
      st.log.push(logRec);
      if(st.log.length > MAX_LOG) st.log = st.log.slice(st.log.length - MAX_LOG);
    }
    return { ok: true, state: st, changes: changes };
  } catch(e){
    var safeState = normalizeState(null);
    try { safeState = normalizeState(state); } catch(err){}
    return { ok: false, state: safeState, changes: [], error: "internal error" };
  }
}

function defaultReasonFor(status){
  if(status === "invalidated") return "事件已失效";
  if(status === "at_risk") return "事件存在风险";
  if(status === "replaced") return "事件已被替代";
  return "";
}
function reportState(state){
  var st;
  try { st = normalizeState(state); } catch(e){ st = normalizeState(null); }
  var eventsByStatus = {
    canon: 0,
    at_risk: 0,
    invalidated: 0,
    replaced: 0,
    original: 0
  };
  var changedEvents = [];
  var eventIds = Object.keys(st.events).sort();
  for(var i = 0; i < eventIds.length; i++){
    var ev = st.events[eventIds[i]];
    if(!ev) continue;
    if(hasOwn(eventsByStatus, ev.status)) eventsByStatus[ev.status]++;
    if(ev.status === "at_risk" || ev.status === "invalidated" || ev.status === "replaced"){
      changedEvents.push({
        id: ev.id,
        title: ev.title,
        status: ev.status,
        reason: ev.reason || defaultReasonFor(ev.status)
      });
    }
  }
  var actorPlans = [];
  var actorIds = Object.keys(st.actors).sort();
  for(var j = 0; j < actorIds.length; j++){
    var actor = st.actors[actorIds[j]];
    if(!actor) continue;
    actorPlans.push({
      id: actor.id,
      name: actor.name,
      planId: actor.planId || derivePlanId(actor.plan),
      planLabel: planLabelOf(actor),
      knowledgeCount: Object.keys(actor.knowledge).length
    });
  }
  return {
    day: st.clock.day,
    eventsByStatus: eventsByStatus,
    changedEvents: changedEvents,
    actorPlans: actorPlans
  };
}


/* ================= P1-g：通用保守规则来源（知识→计划/事件；规避→失效） =================
 * 不写死任何人物/事件名：只依赖 event.actorIds / event.title / event.intent 与 actor 私有知识。
 * 规则可完全由调用方通过 rules 传入；这里提供 traverse 默认使用的确定性规则生成器。 */
var STOP_KEYWORDS = {
  "事件": 1, "剧情": 1, "任务": 1, "目标": 1, "危险": 1, "风险": 1, "小心": 1, "注意": 1,
  "问题": 1, "事情": 1, "计划": 1, "行动": 1, "人物": 1, "角色": 1, "地点": 1, "地方": 1,
  "时候": 1, "今天": 1, "明天": 1, "昨天": 1, "消息": 1, "传闻": 1, "听说": 1, "获得": 1,
  "知道": 1, "得知": 1, "信息": 1, "情况": 1, "一定": 1, "可能": 1, "已经": 1, "必须": 1,
  "hazard": 1, "danger": 1, "risk": 1, "place": 1, "event": 1, "actor": 1, "canon": 1,
  "story": 1, "plot": 1, "task": 1, "goal": 1, "info": 1, "news": 1
};
function factKeywords(fact){
  var out = [], seen = Object.create(null);
  function add(k){
    k = String(k == null ? "" : k).toLowerCase().replace(/\s+/g, "");
    if(!k || k.length < 2 || STOP_KEYWORDS[k]) return;
    if(seen[k]) return;
    seen[k] = 1;
    out.push(k);
  }
  var text = "";
  try { text = String((fact && fact.text) || ""); } catch(e){ text = ""; }
  var runs = text.match(/[\u4e00-\u9fa5]+/g) || [];
  for(var r = 0; r < runs.length && r < 20; r++){
    var run = runs[r];
    if(run.length >= 2 && run.length <= 12) add(run);
    for(var i = 0; i + 1 < run.length && i < 40; i++) add(run.slice(i, i + 2));
  }
  var ascii = text.toLowerCase().match(/[a-z0-9]{3,}/g) || [];
  for(var a = 0; a < ascii.length && a < 20; a++) add(ascii[a]);
  var tags = (fact && Array.isArray(fact.tags)) ? fact.tags : [];
  for(var t = 0; t < tags.length && t < 30; t++){
    var tag = String(tags[t] == null ? "" : tags[t]).toLowerCase();
    add(tag);
    var parts = tag.split(/[_:/.\-\s]+/);
    for(var p = 0; p < parts.length && p < 10; p++){
      if(parts[p].length >= 3) add(parts[p]);
    }
  }
  return out;
}
/* 风险/地点标签：hazard|danger|risk 或 place:<地名>。用于在文本未直接出现
 * 中文地名时，仍能把「当前节点/事件地点」的私有风险知识归到相关事件。 */
function factHasRiskTag(fact){
  var tags = (fact && Array.isArray(fact.tags)) ? fact.tags : [];
  for(var i = 0; i < tags.length && i < 50; i++){
    var tg = String(tags[i] == null ? "" : tags[i]).toLowerCase().trim();
    if(!tg) continue;
    if(tg === "hazard" || tg === "danger" || tg === "risk") return true;
    if(tg.indexOf("place:") === 0 || tg.indexOf("place_") === 0 || tg.indexOf("place-") === 0) return true;
  }
  return false;
}
function factMatchesEvent(fact, ev, opts){
  if(!fact || !ev) return false;
  var evId = String(ev.id || "").toLowerCase();
  var tags = Array.isArray(fact.tags) ? fact.tags : [];
  var placeParts = [];
  for(var i = 0; i < tags.length; i++){
    var tg = String(tags[i] == null ? "" : tags[i]).toLowerCase().trim();
    if(!tg) continue;
    if(tg === evId || tg === ("event:" + evId) || tg === ("event-" + evId)) return true;
    var stripped = tg.replace(/^(?:event|eventid|evt)[:\-_]/, "");
    if(stripped === evId) return true;
    var pm = tg.match(/^place[:\-_](.+)$/);
    if(pm && pm[1]) placeParts.push(pm[1]);
  }
  var evLoc = String(ev.locationId || ev.place || "").toLowerCase().trim();
  for(var pi = 0; pi < placeParts.length; pi++){
    if(evLoc && evLoc.indexOf(placeParts[pi]) >= 0) return true;
  }
  var evText = ((String(ev.title || "") + " " + String(ev.intent || "") + " " + String(ev.id || "") + " " + evLoc)).toLowerCase();
  if(!evText.trim()) return false;
  var kws = factKeywords(fact);
  for(var k = 0; k < kws.length; k++){
    if(evText.indexOf(kws[k]) >= 0) return true;
  }
  for(var p2 = 0; p2 < placeParts.length; p2++){
    if(evText.indexOf(placeParts[p2]) >= 0) return true;
  }
  /* 当前节点 + 带风险/地点标签的知识：即使正文地名是中文而标签是拼音，
   * 也保守地把 actor 当前节点事件标 at_risk（只影响当前节点，不泛化下游）。 */
  var o = opts && typeof opts === "object" ? opts : {};
  var curNode = safeId(o.currentNodeId || o.nodeId);
  if(curNode && String(ev.id) === curNode && factHasRiskTag(fact)) return true;
  return false;
}
/* 生成确定性规则：对每个 actor 的私有知识逐条比对「该 actor 参与的事件」标题/意图，
 * 命中则事件 canon→at_risk、计划改为规避/另寻安顿（已有相同计划则幂等不重复变）。
 * 只评估 actor 是该事件 actorIds 之一的近邻事件（同 stage 或当前节点）；不含知识不产出规则。 */
function defaultRules(state, opts){
  var st;
  try { st = normalizeState(state); } catch(e){ return []; }
  var o = isObj(opts) ? opts : {};
  var nodeId = safeId(o.nodeId || o.currentNodeId);
  var stageId = safeId(o.stageId);
  var filterActors = Array.isArray(o.actorIds) ? listIds(o.actorIds, MAX_ACTORS) : null;
  var out = [];
  var actorIds = Object.keys(st.actors).sort();
  var eventIds = Object.keys(st.events).sort();
  for(var a = 0; a < actorIds.length; a++){
    var actor = st.actors[actorIds[a]];
    if(!actor || actor.alive === false) continue;
    if(filterActors && filterActors.indexOf(actor.id) < 0) continue;
    var factIds = Object.keys(actor.knowledge).sort();
    if(!factIds.length) continue;
    var matchedEvents = [];
    var matchedFacts = [];
    for(var e = 0; e < eventIds.length; e++){
      var ev = st.events[eventIds[e]];
      if(!ev || ev.status === "invalidated" || ev.status === "replaced") continue;
      if(!Array.isArray(ev.actorIds) || ev.actorIds.indexOf(actor.id) < 0) continue;
      if(ev.stageId && stageId && ev.stageId !== stageId && ev.id !== nodeId) continue;
      if(stageId && !ev.stageId && nodeId && ev.id !== nodeId) continue;
      var hitFactId = "";
      for(var f = 0; f < factIds.length; f++){
        var fact = actor.knowledge[factIds[f]];
        if(fact && factMatchesEvent(fact, ev, { currentNodeId: nodeId })){ hitFactId = factIds[f]; break; }
      }
      if(!hitFactId) continue;
      matchedEvents.push(ev);
      matchedFacts.push(hitFactId);
    }
    if(!matchedEvents.length) continue;
    var firstEv = matchedEvents[0];
    var firstFact = actor.knowledge[matchedFacts[0]] || {};
    var firstText = safeStr(firstFact.text || firstEv.title, 40);
    var firstTitle = safeStr(firstEv.title || firstEv.id, 40);
    var planLabel = "另寻安顿（规避风险）";
    var plan = {
      id: "plan-evade-" + safeId(firstEv.id),
      label: planLabel,
      steps: ["规避风险", "另寻安顿"]
    };
    var effects = [];
    for(var m = 0; m < matchedEvents.length; m++){
      effects.push({
        eventId: matchedEvents[m].id,
        status: "at_risk",
        reason: safeStr("得知「" + firstText + "」，与「" + safeStr(matchedEvents[m].title || matchedEvents[m].id, 30) + "」相关，计划改道规避", 160)
      });
    }
    out.push({
      id: "default-hazard-" + actor.id,
      actorId: actor.id,
      requiresKnowledge: [matchedFacts[0]],
      setPlan: plan,
      planId: plan.id,
      eventEffects: effects,
      reason: safeStr("得知「" + firstText + "」后规避风险（原事件「" + firstTitle + "」）", 160)
    });
  }
  return out;
}
/* 规避语 → 只把「已 at_risk」且与当前节点/演员相关的原著事件标为 invalidated；
 * 不直接失效 canon 事件（知识未入账/普通聊天不触发），传播由调用方 tick 完成。 */
var AVOID_RE = /(避开|绕开|绕道|绕路|改道|不走|没去|没上|没进|未去|未上|未进|另寻安顿|另寻去处|另找地方|另觅住处|转向别处|逃过|躲过|幸免|逃过一劫|平安无事|安然无事|安然无恙|无事|无恙|没死|活着|借宿|别去|不要去|不去)/;
function applyAvoidance(state, text, opts){
  var st;
  try { st = normalizeState(state); } catch(e){ st = normalizeState(null); }
  var s = "";
  try { s = cleanStr(text); } catch(e){ s = ""; }
  if(!s) return { ok: true, state: st, invalidated: [], matchedActors: [] };
  var o = isObj(opts) ? opts : {};
  if(!AVOID_RE.test(s)) return { ok: true, state: st, invalidated: [], matchedActors: [] };
  var node = isObj(o.node) ? o.node : null;
  var nodeId = safeId(o.nodeId || (node && (node.id || node.refId)));
  var targetActorIds = [];
  function addActorId(v){
    v = safeId(v);
    if(v && targetActorIds.indexOf(v) < 0) targetActorIds.push(v);
  }
  if(Array.isArray(o.actorIds)) o.actorIds.forEach(addActorId);
  if(node){
    if(Array.isArray(node.actorIds)) node.actorIds.forEach(addActorId);
    if(Array.isArray(node.actors)){
      node.actors.forEach(function(x){
        if(isObj(x)){ addActorId(x.id || x.refId); }
        else if(typeof x === "string") addActorId(x);
      });
    }
  }
  if(Array.isArray(o.eventIds)) o.eventIds.forEach(function(id){
    var eid = safeId(id);
    var ev = eid && hasOwn(st.events, eid) ? st.events[eid] : null;
    if(ev && Array.isArray(ev.actorIds)) ev.actorIds.forEach(addActorId);
  });
  if(nodeId && hasOwn(st.events, nodeId) && Array.isArray(st.events[nodeId].actorIds)){
    st.events[nodeId].actorIds.forEach(addActorId);
  }
  if(!targetActorIds.length){
    var allActorIds = Object.keys(st.actors).sort();
    for(var ta = 0; ta < allActorIds.length; ta++){
      var taActor = st.actors[allActorIds[ta]];
      if(!taActor) continue;
      if((taActor.name && s.indexOf(taActor.name) >= 0) || s.indexOf(taActor.id) >= 0) addActorId(taActor.id);
    }
  }
  var matchedActors = [];
  for(var a = 0; a < targetActorIds.length; a++){
    var aid = targetActorIds[a];
    var actor = hasOwn(st.actors, aid) ? st.actors[aid] : null;
    var name = actor ? actor.name : "";
    if((aid && s.indexOf(aid) >= 0) || (name && name !== aid && s.indexOf(name) >= 0)) matchedActors.push(aid);
  }
  /* 若节点 actors 没带全，再从候选事件 actorIds 反查 actor 名字参与匹配 */
  if(Array.isArray(o.eventIds) || nodeId){
    var checkIds = (Array.isArray(o.eventIds) ? o.eventIds.slice() : []).map(safeId);
    if(nodeId) checkIds.push(nodeId);
    for(var ci = 0; ci < checkIds.length; ci++){
      var cev = checkIds[ci] && hasOwn(st.events, checkIds[ci]) ? st.events[checkIds[ci]] : null;
      if(!cev || !Array.isArray(cev.actorIds)) continue;
      for(var ca = 0; ca < cev.actorIds.length; ca++){
        var cid = cev.actorIds[ca];
        if(matchedActors.indexOf(cid) >= 0) continue;
        var cactor = hasOwn(st.actors, cid) ? st.actors[cid] : null;
        if(cactor && cactor.name && s.indexOf(cactor.name) >= 0) matchedActors.push(cid);
      }
    }
  }
  var candidateIds = [];
  function addCand(id){
    id = safeId(id);
    if(id && hasOwn(st.events, id) && candidateIds.indexOf(id) < 0) candidateIds.push(id);
  }
  if(Array.isArray(o.eventIds)) o.eventIds.forEach(addCand);
  if(nodeId) addCand(nodeId);
  var eventIds = Object.keys(st.events).sort();
  for(var e = 0; e < eventIds.length && candidateIds.length < 200; e++){
    var ev = st.events[eventIds[e]];
    if(!ev || ev.status !== "at_risk") continue;
    if(Array.isArray(ev.actorIds) && ev.actorIds.some(function(id){ return matchedActors.indexOf(id) >= 0; })){
      if(factMatchesEvent({ text: s, tags: [] }, ev) || s.indexOf(ev.id) >= 0) addCand(ev.id);
    }
  }
  var invalidated = [];
  for(var c = 0; c < candidateIds.length; c++){
    var cid2 = candidateIds[c];
    var cev2 = st.events[cid2];
    if(!cev2 || cev2.status !== "at_risk") continue;
    var involved = false;
    if(matchedActors.length && Array.isArray(cev2.actorIds)){
      for(var ai = 0; ai < cev2.actorIds.length; ai++){
        if(matchedActors.indexOf(cev2.actorIds[ai]) >= 0){ involved = true; break; }
      }
    }
    if(!involved){
      var kws2 = factKeywords({ text: (cev2.title || "") + " " + (cev2.intent || ""), tags: [] });
      for(var k = 0; k < kws2.length; k++){
        if(s.toLowerCase().indexOf(kws2[k]) >= 0){ involved = true; break; }
      }
    }
    if(!involved) continue;
    cev2.status = "invalidated";
    cev2.reason = safeStr("因人物获知风险并规避，事件失效（" + (cev2.title || cev2.id) + "）", 160);
    invalidated.push(cev2.id);
  }
  return { ok: true, state: st, invalidated: invalidated, matchedActors: matchedActors };
}

var api = {
  VERSION: VERSION,
  EVENT_STATUS: EVENT_STATUS,
  KNOW_SOURCE: KNOW_SOURCE,
  normalizeState: normalizeState,
  ensureWorld: ensureWorld,
  addKnowledge: addKnowledge,
  whoKnows: whoKnows,
  setGoal: setGoal,
  setPlan: setPlan,
  recomputePlans: recomputePlans,
  applyRules: applyRules,
  tick: tick,
  reportState: reportState,
  defaultRules: defaultRules,
  applyAvoidance: applyAvoidance,
  factKeywords: factKeywords,
  factMatchesEvent: factMatchesEvent,
  factHasRiskTag: factHasRiskTag,
  enrichEventGraph: enrichEventGraph
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(root) root.RP_WORLDTICK = api;
if(typeof globalThis !== "undefined") globalThis.RP_WORLDTICK = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
