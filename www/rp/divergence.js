/* 原著线 · 剧情偏离报告纯模块（RP_DIVERGENCE / P2-b）
 *
 * 只读状态推导：从分支状态（brokenAnchors / invalidatedEventIds）、世界推进状态
 * （worldTick 的事件状态、人物知识/计划、clock.day）与事件图生成结构化「剧情偏离报告」。
 * 纯函数：无浏览器接口、无存储、无模型调用、无网络；不修改入参、不抛异常；
 * 所有输出文本均按纯文本清洗（去标签/控制字符），由调用方负责 HTML 转义。
 */
(function(root){
"use strict";

var VERSION = 1;
var DANGEROUS = { "__proto__": 1, "constructor": 1, "prototype": 1 };
var MAX_SCAN = 5000;
var MAX_PER_KIND_DEFAULT = 6;
var MAX_PER_KIND_HARD = 8;
var MAX_ACTORS_DEFAULT = 6;
var MAX_LEARNED_DEFAULT = 5;
var MAX_NEXT_DEFAULT = 3;
var MAX_TEXT = 140;
var MAX_TITLE = 100;
var MAX_REASON = 180;
var MAX_PLAN = 180;
var MAX_FACT = 160;
var MAX_FORMAT = 500;
var STATUS_ORDER = { invalidated: 0, at_risk: 1, replaced: 2, canon: 3, original: 4 };
var VALID_STATUS = { canon: 1, at_risk: 1, invalidated: 1, replaced: 1, original: 1 };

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
function clampLen(s, max){
  s = String(s == null ? "" : s);
  if(!(max > 0) || s.length <= max) return s;
  return max > 1 ? s.slice(0, max - 1) + "…" : s.slice(0, max);
}
/* 纯文本清洗：去标签但保留标签内文字（脚本内容也只作为纯文本保留），去尖括号与危险协议。 */
function safeText(v, max){
  var s = cleanStr(v);
  if(!s) return "";
  s = s.replace(/<\s*script\b[^>]*>/gi, "")
       .replace(/<\s*\/\s*script\s*>/gi, "")
       .replace(/<\s*style\b[^>]*>/gi, "")
       .replace(/<\s*\/\s*style\s*>/gi, "")
       .replace(/<[^>]*>/g, "")
       .replace(/[<>]/g, "")
       .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)/gi, " ")
       .replace(/javascript\s*:/gi, "");
  s = cleanStr(s);
  return clampLen(s, max);
}
function safeId(v){
  var s = cleanStr(v);
  if(s.length > 120) s = s.slice(0, 120);
  if(!s || DANGEROUS[s]) return "";
  return s;
}
function safeInt(v, def, min, max){
  var n;
  try {
    if(typeof v === "number") n = v;
    else if(typeof v === "string" && v.trim()) n = Number(v);
    else return def;
  } catch(e){ return def; }
  if(!isFinite(n)) return def;
  n = Math.floor(n);
  if(n < min) n = min;
  if(n > max) n = max;
  return n;
}
function limitOpt(opts, keys, def, hard){
  var v;
  for(var i = 0; i < keys.length; i++){
    try {
      if(isObj(opts) && hasOwn(opts, keys[i])){ v = opts[keys[i]]; break; }
    } catch(e){ v = undefined; }
  }
  if(v === undefined || v === null || v === "" || typeof v === "boolean") return def;
  return safeInt(v, def, 1, hard);
}
function normalizeOpts(opts){
  return {
    maxPerKind: limitOpt(opts, ["maxPerKind", "maxPerType", "limit", "max"], MAX_PER_KIND_DEFAULT, MAX_PER_KIND_HARD),
    maxActors: limitOpt(opts, ["maxActors"], MAX_ACTORS_DEFAULT, MAX_PER_KIND_HARD),
    maxLearned: limitOpt(opts, ["maxLearned"], MAX_LEARNED_DEFAULT, MAX_PER_KIND_HARD),
    maxNext: limitOpt(opts, ["maxNext", "maxNextLikely"], MAX_NEXT_DEFAULT, 3)
  };
}
function listIds(v, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  var lim = Math.min(v.length, max || 100);
  for(var i = 0; i < lim; i++){
    var id = safeId(ownGet(v, String(i)));
    if(!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}
function compareStr(a, b){
  a = String(a == null ? "" : a);
  b = String(b == null ? "" : b);
  return a < b ? -1 : (a > b ? 1 : 0);
}

/* ================= 事件图归一化 ================= */
function makeEventRecord(id, raw, fallbackId){
  var title = safeText(ownGet(raw, "title") || ownGet(raw, "label") || ownGet(raw, "name"), MAX_TITLE);
  return {
    id: id,
    title: title || id,
    status: cleanStr(ownGet(raw, "status")),
    reason: safeText(ownGet(raw, "reason") || ownGet(raw, "note"), MAX_REASON),
    dependsOn: listIds(ownGet(raw, "dependsOn") || ownGet(raw, "deps"), 100),
    actorIds: listIds(ownGet(raw, "actorIds") || ownGet(raw, "actors"), 100),
    stageId: safeId(ownGet(raw, "stageId")),
    order: 0
  };
}
function mergeEventMeta(map, ev, orderRef){
  if(!ev || !ev.id) return;
  var cur = hasOwn(map, ev.id) ? map[ev.id] : null;
  if(!cur){
    ev.order = orderRef.n++;
    map[ev.id] = ev;
    return;
  }
  if((!cur.title || cur.title === cur.id) && ev.title && ev.title !== ev.id) cur.title = ev.title;
  if(!cur.reason && ev.reason) cur.reason = ev.reason;
  if(!cur.stageId && ev.stageId) cur.stageId = ev.stageId;
  if(!cur.status && ev.status) cur.status = ev.status;
  if(ev.dependsOn && ev.dependsOn.length){
    for(var i = 0; i < ev.dependsOn.length && cur.dependsOn.length < 100; i++){
      var d = ev.dependsOn[i];
      if(cur.dependsOn.indexOf(d) < 0) cur.dependsOn.push(d);
    }
  }
  if(ev.actorIds && ev.actorIds.length){
    for(var j = 0; j < ev.actorIds.length && cur.actorIds.length < 100; j++){
      var a = ev.actorIds[j];
      if(cur.actorIds.indexOf(a) < 0) cur.actorIds.push(a);
    }
  }
}
function scanEventSource(src, map, orderRef){
  if(Array.isArray(src)){
    var lim = Math.min(src.length, MAX_SCAN);
    for(var i = 0; i < lim; i++){
      var raw = ownGet(src, String(i));
      if(typeof raw === "string" || typeof raw === "number"){
        var sid = safeId(raw);
        if(sid) mergeEventMeta(map, makeEventRecord(sid, null, sid), orderRef);
        continue;
      }
      if(!isObj(raw)) continue;
      var id = safeId(ownGet(raw, "id") || ownGet(raw, "refId"));
      if(!id) continue;
      mergeEventMeta(map, makeEventRecord(id, raw, id), orderRef);
    }
    return;
  }
  if(!isObj(src)) return;
  var keys;
  try { keys = Object.keys(src); } catch(e){ keys = []; }
  var klim = Math.min(keys.length, MAX_SCAN);
  for(var j = 0; j < klim; j++){
    var k = keys[j];
    if(DANGEROUS[k]) continue;
    var val = ownGet(src, k);
    var kid = safeId(k);
    if(typeof val === "string" || typeof val === "number"){
      if(kid) mergeEventMeta(map, makeEventRecord(kid, { title: val }, kid), orderRef);
      continue;
    }
    if(!isObj(val)) continue;
    var vid = safeId(ownGet(val, "id")) || kid;
    if(!vid) continue;
    mergeEventMeta(map, makeEventRecord(vid, val, kid), orderRef);
  }
}
function collectEvents(st, events){
  var map = Object.create(null), orderRef = { n: 0 };
  var wtRaw = isObj(st) ? ownGet(st, "worldTick") : undefined;
  if(isObj(wtRaw)) scanEventSource(ownGet(wtRaw, "events"), map, orderRef);
  if(isObj(st)){
    scanEventSource(ownGet(st, "events"), map, orderRef);
    scanEventSource(ownGet(st, "nodes"), map, orderRef);
    var b = ownGet(st, "branch");
    if(isObj(b)){
      scanEventSource(ownGet(b, "events"), map, orderRef);
      scanEventSource(ownGet(b, "nodes"), map, orderRef);
    }
    var w = ownGet(st, "world");
    if(isObj(w)) scanEventSource(ownGet(w, "events"), map, orderRef);
  }
  if(events !== undefined && events !== null) scanEventSource(events, map, orderRef);
  return map;
}

/* ================= 分支/世界状态提取 ================= */
function extractBranch(st){
  var b = isObj(st) ? ownGet(st, "branch") : null;
  if(!isObj(b)) b = isObj(st) ? st : null;
  var anchorsRaw = isObj(b) ? ownGet(b, "brokenAnchors") : null;
  var anchors = [];
  var directEvents = Object.create(null);
  var directActors = Object.create(null);
  if(Array.isArray(anchorsRaw)){
    var alim = Math.min(anchorsRaw.length, 200);
    for(var i = 0; i < alim; i++){
      var a = ownGet(anchorsRaw, String(i));
      if(!isObj(a)) continue;
      var kind = cleanStr(ownGet(a, "kind"));
      var refId = safeId(ownGet(a, "refId"));
      var eventIds = listIds(ownGet(a, "eventIds"), 100);
      var label = safeText(ownGet(a, "label"), 80);
      anchors.push({ kind: kind, refId: refId, label: label, eventIds: eventIds });
      if(refId){
        if(kind === "event_prevented" || kind === "object_destroyed" || kind === "anchor_broken") directEvents[refId] = 1;
        if(kind === "actor_dead" || kind === "actor_missing") directActors[refId] = 1;
      }
      for(var j = 0; j < eventIds.length; j++) directEvents[eventIds[j]] = 1;
    }
  }
  var invRaw = isObj(b) ? (ownGet(b, "invalidatedEventIds") || ownGet(b, "eventsInvalidated")) : null;
  var invIds = listIds(invRaw, 500);
  var rawState = isObj(b) ? cleanStr(ownGet(b, "state")) : "";
  var active = false;
  if(isObj(b)){
    active = ownGet(b, "active") === true || rawState === "branch" ||
      anchors.length > 0 || invIds.length > 0;
  }
  return { anchors: anchors, invIds: invIds, active: active, directEvents: directEvents, directActors: directActors };
}
function extractWorld(st){
  if(!isObj(st)) return { clockDay: 0, actorsRaw: null, eventsRaw: null };
  var wt = ownGet(st, "worldTick");
  if(!isObj(wt)) wt = ownGet(st, "world");
  if(!isObj(wt)) wt = st;
  var clock = ownGet(wt, "clock");
  var day = 0;
  if(isObj(clock)) day = safeInt(ownGet(clock, "day"), 0, 0, 100000000);
  else day = safeInt(ownGet(wt, "day"), 0, 0, 100000000);
  var actorsRaw = ownGet(wt, "actors");
  if(actorsRaw === undefined && wt !== st) actorsRaw = ownGet(st, "actors");
  var eventsRaw = ownGet(wt, "events");
  return { clockDay: day, actorsRaw: actorsRaw, eventsRaw: eventsRaw };
}
function deriveDepth(eventsMap, branch, invSet){
  var depth = Object.create(null);
  var adj = Object.create(null);
  var ids = Object.keys(eventsMap);
  for(var i = 0; i < ids.length; i++){
    var ev = eventsMap[ids[i]];
    for(var d = 0; d < ev.dependsOn.length; d++){
      var dep = ev.dependsOn[d];
      if(!hasOwn(eventsMap, dep)) continue;
      if(!adj[dep]) adj[dep] = [];
      if(adj[dep].indexOf(ev.id) < 0) adj[dep].push(ev.id);
    }
  }
  var queue = [], seen = Object.create(null);
  function seed(id, dep){
    id = safeId(id);
    if(!id || !hasOwn(eventsMap, id)) return;
    if(!(id in depth) || dep < depth[id]){
      depth[id] = dep;
      queue.push(id);
    }
  }
  for(var ai = 0; ai < branch.anchors.length; ai++){
    var an = branch.anchors[ai];
    seed(an.refId, 0);
    for(var ae = 0; ae < an.eventIds.length; ae++) seed(an.eventIds[ae], 0);
  }
  if(branch.invIds.length){
    for(var ii = 0; ii < branch.invIds.length; ii++){
      var id0 = branch.invIds[ii];
      if(!hasOwn(eventsMap, id0)) continue;
      var ev0 = eventsMap[id0];
      var hasInvDep = false;
      for(var dd = 0; dd < ev0.dependsOn.length; dd++){
        if(hasOwn(invSet, ev0.dependsOn[dd])){ hasInvDep = true; break; }
      }
      if(!hasInvDep) seed(id0, 0);
    }
  }
  if(!queue.length){
    var invKeys = Object.keys(invSet).sort();
    for(var ik = 0; ik < invKeys.length; ik++) seed(invKeys[ik], 0);
  }
  var head = 0, guard = 0;
  while(head < queue.length && guard < MAX_SCAN * 4){
    guard++;
    var cur = queue[head++];
    var nexts = hasOwn(adj, cur) ? adj[cur] : null;
    if(!nexts) continue;
    var nd = (depth[cur] || 0) + 1;
    for(var n = 0; n < nexts.length; n++){
      var nid = nexts[n];
      if(!(nid in depth) || nd < depth[nid]){
        depth[nid] = nd;
        queue.push(nid);
      }
    }
  }
  return depth;
}

/* ================= 人物提取 ================= */
function planLabelOf(rawPlan, rawPlanId){
  var parts = [], seen = Object.create(null);
  function add(v){
    var s = safeText(v, 120);
    if(!s || seen[s]) return;
    seen[s] = 1;
    parts.push(s);
  }
  if(Array.isArray(rawPlan)){
    for(var i = 0; i < rawPlan.length && i < 60; i++){
      var item = ownGet(rawPlan, String(i));
      if(typeof item === "string" || typeof item === "number"){
        add(item);
        continue;
      }
      if(!isObj(item)) continue;
      add(ownGet(item, "label") || ownGet(item, "title") || ownGet(item, "text") || ownGet(item, "id"));
      var steps = ownGet(item, "steps");
      if(Array.isArray(steps)){
        for(var j = 0; j < steps.length && j < 30; j++){
          var st = ownGet(steps, String(j));
          if(isObj(st)) add(ownGet(st, "label") || ownGet(st, "title") || ownGet(st, "id"));
          else add(st);
        }
      }
    }
  } else if(isObj(rawPlan)){
    var keys;
    try { keys = Object.keys(rawPlan).sort(); } catch(e){ keys = []; }
    for(var k = 0; k < keys.length && k < 30; k++) add(ownGet(rawPlan, keys[k]));
  } else if(typeof rawPlan === "string" || typeof rawPlan === "number"){
    add(rawPlan);
  }
  var pid = safeText(rawPlanId, 80);
  if(!parts.length && pid) parts.push(pid);
  return clampLen(parts.join("/"), MAX_PLAN);
}
function extractLearned(rawKnowledge, maxLearned, trunc){
  var out = [], seen = Object.create(null);
  var items = [];
  if(Array.isArray(rawKnowledge)){
    var lim = Math.min(rawKnowledge.length, 1000);
    for(var i = 0; i < lim; i++){
      var raw = ownGet(rawKnowledge, String(i));
      if(raw == null) continue;
      items.push({ raw: raw, fallback: "" });
    }
  } else if(isObj(rawKnowledge)){
    var keys;
    try { keys = Object.keys(rawKnowledge).sort(); } catch(e){ keys = []; }
    var klim = Math.min(keys.length, 1000);
    for(var j = 0; j < klim; j++){
      var k = keys[j];
      if(DANGEROUS[k]) continue;
      items.push({ raw: ownGet(rawKnowledge, k), fallback: k });
    }
  }
  items.sort(function(a, b){
    var ia = isObj(a.raw) ? safeId(ownGet(a.raw, "id") || ownGet(a.raw, "factId")) : "";
    var ib = isObj(b.raw) ? safeId(ownGet(b.raw, "id") || ownGet(b.raw, "factId")) : "";
    if(!ia) ia = safeId(a.fallback);
    if(!ib) ib = safeId(b.fallback);
    return compareStr(ia, ib);
  });
  for(var n = 0; n < items.length; n++){
    var it = items[n], factId = "", text = "";
    if(typeof it.raw === "string" || typeof it.raw === "number"){
      factId = safeId(it.raw);
      text = safeText(it.raw, MAX_FACT);
    } else if(isObj(it.raw)){
      factId = safeId(ownGet(it.raw, "id") || ownGet(it.raw, "factId") || ownGet(it.raw, "key")) || safeId(it.fallback);
      text = safeText(ownGet(it.raw, "text") || ownGet(it.raw, "label") || ownGet(it.raw, "name") || factId, MAX_FACT);
    }
    if(!factId && text) factId = safeId(text.slice(0, 80));
    if(!factId && !text) continue;
    if(!text) text = factId;
    if(seen[factId]) continue;
    seen[factId] = 1;
    if(out.length >= maxLearned){ trunc.value = true; continue; }
    out.push({ factId: factId || text.slice(0, 80), text: text });
  }
  return out;
}
function extractActors(st, branch, changedEventActorIds, opts, trunc){
  var world = extractWorld(st);
  var src = world.actorsRaw;
  var rawActors = [];
  if(Array.isArray(src)){
    var lim = Math.min(src.length, 1000);
    for(var i = 0; i < lim; i++){
      var a = ownGet(src, String(i));
      if(isObj(a)) rawActors.push({ raw: a, fallback: "" });
    }
  } else if(isObj(src)){
    var keys;
    try { keys = Object.keys(src); } catch(e){ keys = []; }
    var klim = Math.min(keys.length, 1000);
    for(var j = 0; j < klim; j++){
      var k = keys[j];
      if(DANGEROUS[k]) continue;
      var val = ownGet(src, k);
      if(isObj(val)) rawActors.push({ raw: val, fallback: k });
    }
  }
  var out = [];
  for(var n = 0; n < rawActors.length; n++){
    var item = rawActors[n];
    var actor = item.raw;
    var id = safeId(ownGet(actor, "id")) || safeId(item.fallback);
    if(!id) continue;
    var knowledgeRaw = ownGet(actor, "knowledge");
    var plan = planLabelOf(ownGet(actor, "plan"), ownGet(actor, "planId"));
    var aliveRaw = ownGet(actor, "alive");
    var alive = !(aliveRaw === false || aliveRaw === 0 || aliveRaw === "false");
    var learned = extractLearned(knowledgeRaw, opts.maxLearned, trunc);
    var hasKnowledge = false;
    if(Array.isArray(knowledgeRaw)) hasKnowledge = knowledgeRaw.length > 0;
    else if(isObj(knowledgeRaw)){
      try { hasKnowledge = Object.keys(knowledgeRaw).length > 0; } catch(e){ hasKnowledge = false; }
    }
    var affected = hasKnowledge || !!plan || !alive || changedEventActorIds[id] === 1 || branch.directActors[id] === 1;
    if(!affected) continue;
    out.push({
      id: id,
      name: safeText(ownGet(actor, "name") || ownGet(actor, "label") || id, 60) || id,
      plan: plan,
      learned: learned
    });
  }
  out.sort(function(a, b){ return compareStr(a.id, b.id); });
  if(out.length > opts.maxActors){
    trunc.value = true;
    out = out.slice(0, opts.maxActors);
  }
  return out;
}

/* ================= 报告构造 ================= */
function emptyReport(day){
  return {
    version: VERSION,
    day: day || 0,
    active: false,
    diverged: false,
    summary: { text: "尚无偏离", changedEvents: 0, atRiskEvents: 0, invalidatedEvents: 0, actors: 0 },
    changedActors: [],
    invalidatedEvents: [],
    atRiskEvents: [],
    replacedEvents: [],
    originalEvents: [],
    nextLikely: [],
    totals: {
      events: 0, changedEvents: 0, invalidatedEvents: 0, atRiskEvents: 0,
      replacedEvents: 0, originalEvents: 0, actors: 0, nextLikely: 0, truncated: false
    },
    truncated: false
  };
}
function sortEventItems(a, b){
  var da = (typeof a.depth === "number" && isFinite(a.depth)) ? a.depth : 9999;
  var db = (typeof b.depth === "number" && isFinite(b.depth)) ? b.depth : 9999;
  if(da !== db) return da - db;
  var so = (STATUS_ORDER[a._status] || 0) - (STATUS_ORDER[b._status] || 0);
  if(so !== 0) return so;
  var tc = compareStr(a.title, b.title);
  if(tc !== 0) return tc;
  return compareStr(a.id, b.id);
}
function buildDivergenceReport(st, events, opts){
  try {
    var o = normalizeOpts(opts);
    var branch = extractBranch(st);
    var world = extractWorld(st);
    var day = world.clockDay;
    var eventsMap = collectEvents(st, events);
    var ids = Object.keys(eventsMap);

    /* 状态合并：worldTick 状态 > events 参数状态 > canon；分支失效列表与断点直接事件强制 invalidated。 */
    var statusOf = Object.create(null);
    var invSet = Object.create(null);
    var worldEventsRaw = world.eventsRaw;
    var worldStatus = Object.create(null);
    function scanStatus(src){
      if(Array.isArray(src)){
        for(var i = 0; i < src.length && i < MAX_SCAN; i++){
          var it = ownGet(src, String(i));
          if(!isObj(it)) continue;
          var sid = safeId(ownGet(it, "id") || ownGet(it, "refId"));
          var stt = cleanStr(ownGet(it, "status"));
          if(sid && VALID_STATUS[stt]) worldStatus[sid] = stt;
        }
      } else if(isObj(src)){
        var keys;
        try { keys = Object.keys(src); } catch(e){ keys = []; }
        for(var k = 0; k < keys.length && k < MAX_SCAN; k++){
          if(DANGEROUS[keys[k]]) continue;
          var val = ownGet(src, keys[k]);
          if(!isObj(val)) continue;
          var id2 = safeId(ownGet(val, "id")) || safeId(keys[k]);
          var st2 = cleanStr(ownGet(val, "status"));
          if(id2 && VALID_STATUS[st2]) worldStatus[id2] = st2;
        }
      }
    }
    scanStatus(worldEventsRaw);
    var fsMap = Object.create(null);
    if(isObj(st)){
      for(var i = 0; i < ids.length; i++){
        var id0 = ids[i];
        var ev0 = eventsMap[id0];
        var stt0 = VALID_STATUS[ev0.status] ? ev0.status : "canon";
        statusOf[id0] = stt0;
      }
      var b2 = ownGet(st, "branch");
      if(isObj(b2)) scanStatus(ownGet(b2, "events"));
    }
    for(var ws in worldStatus){
      if(!hasOwn(worldStatus, ws)) continue;
      if(hasOwn(eventsMap, ws)) statusOf[ws] = worldStatus[ws];
    }
    for(var mi = 0; mi < ids.length; mi++){
      var mid = ids[mi];
      if(statusOf[mid] === "invalidated") invSet[mid] = 1;
    }
    for(var ii = 0; ii < branch.invIds.length; ii++) invSet[branch.invIds[ii]] = 1;
    for(var de in branch.directEvents){
      if(hasOwn(branch.directEvents, de)) invSet[de] = 1;
    }
    for(var aid in branch.directActors){
      if(!hasOwn(branch.directActors, aid)) continue;
      for(var ai2 = 0; ai2 < ids.length; ai2++){
        var eid = ids[ai2];
        if(eventsMap[eid].actorIds.indexOf(aid) >= 0) invSet[eid] = 1;
      }
    }
    for(var eid2 in invSet){
      if(!hasOwn(invSet, eid2)) continue;
      if(!hasOwn(eventsMap, eid2)){
        /* 分支失效清单里存在但事件图未给出定义：仍保留为最小事件记录，title 用 id。 */
        eventsMap[eid2] = makeEventRecord(eid2, null, eid2);
        eventsMap[eid2].order = 100000 + Object.keys(eventsMap).length;
        ids.push(eid2);
      }
      statusOf[eid2] = "invalidated";
    }
    for(var si = 0; si < ids.length; si++){
      var sid2 = ids[si];
      if(!validStatus(statusOf[sid2])) statusOf[sid2] = "canon";
    }

    var depth = deriveDepth(eventsMap, branch, invSet);
    var invalidatedAll = [], atRiskAll = [], replacedAll = [], originalAll = [];
    for(var ei = 0; ei < ids.length; ei++){
      var id3 = ids[ei];
      var ev3 = eventsMap[id3];
      var stt3 = statusOf[id3];
      var dep3 = hasOwn(depth, id3) ? depth[id3] : 9999;
      var base = { id: id3, title: ev3.title || id3, _status: stt3, depth: dep3 };
      if(stt3 === "invalidated"){
        base.reason = eventReason(ev3, branch, id3);
        invalidatedAll.push({ id: base.id, title: base.title, reason: base.reason, depth: dep3, _status: stt3 });
      } else if(stt3 === "at_risk"){
        base.reason = ev3.reason || "受改写波及，原著事件出现动摇";
        atRiskAll.push({ id: base.id, title: base.title, reason: base.reason, _status: stt3 });
      } else if(stt3 === "replaced"){
        base.reason = ev3.reason || "原著事件已被替代";
        replacedAll.push({ id: base.id, title: base.title, reason: base.reason, _status: stt3 });
      } else if(stt3 === "original"){
        base.reason = ev3.reason || "分支后的原创事件";
        originalAll.push({ id: base.id, title: base.title, reason: base.reason, _status: stt3 });
      }
    }
    invalidatedAll.sort(sortEventItems);
    atRiskAll.sort(function(a, b){
      var da = (typeof a.depth === "number" && isFinite(a.depth)) ? a.depth : 9999;
      var db = (typeof b.depth === "number" && isFinite(b.depth)) ? b.depth : 9999;
      if(da !== db) return da - db;
      return compareStr(a.title, b.title) || compareStr(a.id, b.id);
    });
    replacedAll.sort(function(a, b){ return compareStr(a.title, b.title) || compareStr(a.id, b.id); });
    originalAll.sort(function(a, b){ return compareStr(a.title, b.title) || compareStr(a.id, b.id); });

    var changedEventActorIds = Object.create(null);
    for(var ci = 0; ci < invalidatedAll.length; ci++){
      var cev = hasOwn(eventsMap, invalidatedAll[ci].id) ? eventsMap[invalidatedAll[ci].id] : null;
      if(cev) for(var ca = 0; ca < cev.actorIds.length; ca++) changedEventActorIds[cev.actorIds[ca]] = 1;
    }
    for(var ri = 0; ri < atRiskAll.length; ri++){
      var rev = hasOwn(eventsMap, atRiskAll[ri].id) ? eventsMap[atRiskAll[ri].id] : null;
      if(rev) for(var ra = 0; ra < rev.actorIds.length; ra++) changedEventActorIds[rev.actorIds[ra]] = 1;
    }
    var trunc = { value: false };
    var allChangedActors = extractActors(st, branch, changedEventActorIds, {
      maxActors: 1000000, maxLearned: o.maxLearned
    }, trunc);
    var totalActors = allChangedActors.length;
    if(allChangedActors.length > o.maxActors){
      trunc.value = true;
      allChangedActors = allChangedActors.slice(0, o.maxActors);
    }

    /* 接下来可能发生：沿断点/失效下游可达、且未失效的 at_risk / canon / original 事件。 */
    var nextCandidates = [];
    for(var ni = 0; ni < ids.length; ni++){
      var nid = ids[ni];
      var nst = statusOf[nid];
      if(nst !== "at_risk" && nst !== "canon" && nst !== "original") continue;
      if(!hasOwn(depth, nid)) continue;
      if(depth[nid] <= 0) continue;
      var nev = eventsMap[nid];
      nextCandidates.push({
        id: nid,
        title: nev.title || nid,
        status: nst,
        reason: nev.reason || (nst === "at_risk" ? "受改写波及，事件可能生变" : "原著后续可能改道发生"),
        depth: depth[nid]
      });
    }
    nextCandidates.sort(function(a, b){
      if(a.depth !== b.depth) return a.depth - b.depth;
      var sa = a.status === "at_risk" ? 0 : 1;
      var sb = b.status === "at_risk" ? 0 : 1;
      if(sa !== sb) return sa - sb;
      return compareStr(a.title, b.title) || compareStr(a.id, b.id);
    });
    var nextLikelyAll = [], nextSeen = Object.create(null);
    for(var nc = 0; nc < nextCandidates.length; nc++){
      var cand = nextCandidates[nc];
      if(nextSeen[cand.id]) continue;
      nextSeen[cand.id] = 1;
      nextLikelyAll.push({
        id: cand.id, title: cand.title, status: cand.status, reason: cand.reason
      });
    }

    var diverged = branch.active || invalidatedAll.length > 0 || atRiskAll.length > 0 ||
      replacedAll.length > 0 || originalAll.length > 0;
    if(!diverged){
      var er = emptyReport(day);
      er.active = branch.active;
      return er;
    }

    var maxKind = o.maxPerKind;
    var invShown = invalidatedAll.slice(0, maxKind);
    var riskShown = atRiskAll.slice(0, maxKind);
    var replShown = replacedAll.slice(0, maxKind);
    var origShown = originalAll.slice(0, maxKind);
    var nextShown = nextLikelyAll.slice(0, o.maxNext);
    if(invalidatedAll.length > invShown.length) trunc.value = true;
    if(atRiskAll.length > riskShown.length) trunc.value = true;
    if(replacedAll.length > replShown.length) trunc.value = true;
    if(originalAll.length > origShown.length) trunc.value = true;
    if(nextLikelyAll.length > nextShown.length) trunc.value = true;

    var invalidatedEvents = invShown.map(function(x){
      return { id: x.id, title: x.title, reason: x.reason, depth: x.depth };
    });
    var atRiskEvents = riskShown.map(function(x){
      return { id: x.id, title: x.title, reason: x.reason };
    });
    var replacedEvents = replShown.map(function(x){
      return { id: x.id, title: x.title, reason: x.reason };
    });
    var originalEvents = origShown.map(function(x){
      return { id: x.id, title: x.title, reason: x.reason };
    });
    var invCount = invalidatedAll.length;
    var riskCount = atRiskAll.length;
    var replCount = replacedAll.length;
    var origCount = originalAll.length;
    var changedCount = invCount + riskCount + replCount;
    var summaryText = (branch.active || branch.invIds.length > 0 ? "原著在此分岔" : "原著出现偏离") +
      "：失效 " + invCount + " 件，动摇 " + riskCount + " 件，受影响人物 " + totalActors + " 人";
    if(day > 0) summaryText = "第 " + day + " 天 · " + summaryText;
    summaryText += "。";
    return {
      version: VERSION,
      day: day,
      active: branch.active,
      diverged: true,
      summary: {
        text: summaryText,
        changedEvents: changedCount,
        atRiskEvents: riskCount,
        invalidatedEvents: invCount,
        actors: totalActors
      },
      changedActors: allChangedActors,
      invalidatedEvents: invalidatedEvents,
      atRiskEvents: atRiskEvents,
      replacedEvents: replacedEvents,
      originalEvents: originalEvents,
      nextLikely: nextShown,
      totals: {
        events: ids.length,
        changedEvents: changedCount,
        invalidatedEvents: invCount,
        atRiskEvents: riskCount,
        replacedEvents: replCount,
        originalEvents: origCount,
        actors: totalActors,
        nextLikely: nextLikelyAll.length,
        truncated: trunc.value
      },
      truncated: trunc.value
    };
  } catch(e){
    return emptyReport(0);
  }
}
function validStatus(s){
  return !!(s && VALID_STATUS[s]);
}
function eventReason(ev, branch, id){
  if(ev && ev.reason) return safeText(ev.reason, MAX_REASON);
  try {
    for(var i = 0; i < branch.anchors.length; i++){
      var a = branch.anchors[i];
      if(a.refId === id || a.eventIds.indexOf(id) >= 0){
        var who = a.label || a.refId || id;
        return safeText("因改写「" + who + "」，原著事件已失效", MAX_REASON);
      }
    }
  } catch(e){}
  return "该原著事件因分支改写而失效";
}
function reportFromState(st, events, opts){
  return buildDivergenceReport(st, events, opts);
}

/* ================= 报告归一化 / 纯文本摘要 ================= */
function normalizeReport(raw){
  try {
    if(!isObj(raw)) return emptyReport(0);
    var day = safeInt(raw.day, 0, 0, 100000000);
    var list = function(v, mapper){
      var out = [];
      if(!Array.isArray(v)) return out;
      var seen = Object.create(null);
      for(var i = 0; i < v.length && i < 500; i++){
        var item = mapper(ownGet(v, String(i)));
        if(!item) continue;
        var key = item.id || item.title || "";
        if(key && seen[key]) continue;
        if(key) seen[key] = 1;
        out.push(item);
      }
      return out;
    };
    var changedActors = list(raw.changedActors, function(a){
      if(!isObj(a)) return null;
      var id = safeId(ownGet(a, "id"));
      var name = safeText(ownGet(a, "name") || id, 60);
      if(!id && !name) return null;
      var learned = [];
      var rawL = ownGet(a, "learned");
      if(Array.isArray(rawL)){
        for(var i = 0; i < rawL.length && i < 20; i++){
          var f = ownGet(rawL, String(i));
          if(!isObj(f)) continue;
          var fid = safeId(ownGet(f, "factId"));
          var text = safeText(ownGet(f, "text") || fid, MAX_FACT);
          if(!fid && !text) continue;
          learned.push({ factId: fid || text.slice(0, 80), text: text || fid });
        }
      }
      return { id: id, name: name || id, plan: safeText(ownGet(a, "plan"), MAX_PLAN), learned: learned };
    });
    var eventMapper = function(x){
      if(typeof x === "string" || typeof x === "number"){
        var sid = safeId(x);
        return sid ? { id: sid, title: sid, reason: "" } : null;
      }
      if(!isObj(x)) return null;
      var id = safeId(ownGet(x, "id"));
      var title = safeText(ownGet(x, "title") || id, MAX_TITLE);
      if(!id && !title) return null;
      var out = { id: id || title, title: title || id, reason: safeText(ownGet(x, "reason"), MAX_REASON) };
      var dp = safeInt(ownGet(x, "depth"), 0, 0, 1000000);
      if(ownGet(x, "depth") !== undefined) out.depth = dp;
      return out;
    };
    var invalidatedEvents = list(raw.invalidatedEvents, eventMapper);
    var atRiskEvents = list(raw.atRiskEvents, eventMapper).map(function(x){
      return { id: x.id, title: x.title, reason: x.reason };
    });
    var replacedEvents = list(raw.replacedEvents, eventMapper).map(function(x){
      return { id: x.id, title: x.title, reason: x.reason };
    });
    var originalEvents = list(raw.originalEvents, eventMapper).map(function(x){
      return { id: x.id, title: x.title, reason: x.reason };
    });
    var nextLikely = list(raw.nextLikely, function(x){
      if(typeof x === "string" || typeof x === "number"){
        var s = safeText(x, MAX_TITLE);
        return s ? { id: safeId(x) || s, title: s, status: "", reason: "" } : null;
      }
      if(!isObj(x)) return null;
      var id = safeId(ownGet(x, "id"));
      var title = safeText(ownGet(x, "title") || id, MAX_TITLE);
      if(!id && !title) return null;
      var stt = cleanStr(ownGet(x, "status"));
      return {
        id: id || title,
        title: title || id,
        status: VALID_STATUS[stt] ? stt : "",
        reason: safeText(ownGet(x, "reason"), MAX_REASON)
      };
    });
    var sumRaw = isObj(raw.summary) ? raw.summary : {};
    var maxLen = { inv: invalidatedEvents.length, risk: atRiskEvents.length, actors: changedActors.length };
    var totalsRaw = isObj(raw.totals) ? raw.totals : {};
    function countVal(v, fallback){
      var n = safeInt(v, NaN, 0, 1000000);
      return (typeof n === "number" && isFinite(n)) ? n : fallback;
    }
    var changedEvents = countVal(ownGet(sumRaw, "changedEvents"),
      countVal(ownGet(totalsRaw, "changedEvents"), maxLen.inv + maxLen.risk + replacedEvents.length));
    var invCount = countVal(ownGet(sumRaw, "invalidatedEvents"),
      countVal(ownGet(totalsRaw, "invalidatedEvents"), maxLen.inv));
    var riskCount = countVal(ownGet(sumRaw, "atRiskEvents"),
      countVal(ownGet(totalsRaw, "atRiskEvents"), maxLen.risk));
    var actorCount = countVal(ownGet(sumRaw, "actors"),
      countVal(ownGet(totalsRaw, "actors"), maxLen.actors));
    var sumText = safeText(ownGet(sumRaw, "text"), 240);
    var trunc = false;
    var rawTrunc = ownGet(raw, "truncated");
    if(rawTrunc === undefined) rawTrunc = ownGet(totalsRaw, "truncated");
    trunc = rawTrunc === true;
    var diverged = raw.diverged === true || raw.active === true || changedEvents > 0 ||
      invalidatedEvents.length > 0 || atRiskEvents.length > 0 || replacedEvents.length > 0 ||
      originalEvents.length > 0 || actorCount > 0;
    if(!diverged){
      var er = emptyReport(day);
      er.truncated = trunc;
      er.totals.truncated = trunc;
      return er;
    }
    if(!sumText) sumText = "原著出现偏离：失效 " + invCount + " 件，动摇 " + riskCount + " 件，受影响人物 " + actorCount + " 人。";
    return {
      version: VERSION,
      day: day,
      active: raw.active === true,
      diverged: true,
      summary: {
        text: sumText,
        changedEvents: changedEvents,
        atRiskEvents: riskCount,
        invalidatedEvents: invCount,
        actors: actorCount
      },
      changedActors: changedActors,
      invalidatedEvents: invalidatedEvents,
      atRiskEvents: atRiskEvents,
      replacedEvents: replacedEvents,
      originalEvents: originalEvents,
      nextLikely: nextLikely,
      totals: {
        events: countVal(ownGet(totalsRaw, "events"), changedEvents),
        changedEvents: changedEvents,
        invalidatedEvents: invCount,
        atRiskEvents: riskCount,
        replacedEvents: countVal(ownGet(totalsRaw, "replacedEvents"), replacedEvents.length),
        originalEvents: countVal(ownGet(totalsRaw, "originalEvents"), originalEvents.length),
        actors: actorCount,
        nextLikely: countVal(ownGet(totalsRaw, "nextLikely"), nextLikely.length),
        truncated: trunc
      },
      truncated: trunc
    };
  } catch(e){
    return emptyReport(0);
  }
}
function formatDivergenceText(report){
  try {
    var r = normalizeReport(report);
    if(!r.diverged) return "尚无偏离";
    var parts = [];
    if(r.summary && r.summary.text) parts.push(safeText(r.summary.text, 180));
    if(r.changedActors.length){
      var actors = [];
      for(var i = 0; i < r.changedActors.length && i < 4; i++){
        var a = r.changedActors[i];
        var t = a.name || a.id;
        if(a.plan) t += "（计划：" + a.plan + "）";
        actors.push(t);
      }
      parts.push("受影响人物：" + actors.join("、"));
    }
    if(r.invalidatedEvents.length){
      var inv = [];
      for(var j = 0; j < r.invalidatedEvents.length && j < 5; j++) inv.push(r.invalidatedEvents[j].title || r.invalidatedEvents[j].id);
      parts.push("被取消的原著事件：" + inv.join("、"));
    }
    if(r.atRiskEvents.length){
      var risk = [];
      for(var k = 0; k < r.atRiskEvents.length && k < 5; k++) risk.push(r.atRiskEvents[k].title || r.atRiskEvents[k].id);
      parts.push("正在动摇的原著事件：" + risk.join("、"));
    }
    if(r.nextLikely.length){
      var next = [];
      for(var n = 0; n < r.nextLikely.length && n < 3; n++) next.push(r.nextLikely[n].title || r.nextLikely[n].id);
      parts.push("接下来可能发生：" + next.join("、"));
    }
    if(r.truncated) parts.push("（已截断显示）");
    var text = safeText(parts.join(" "), 100000);
    return clampLen(text, MAX_FORMAT);
  } catch(e){
    return "尚无偏离";
  }
}

var api = {
  VERSION: VERSION,
  buildDivergenceReport: buildDivergenceReport,
  reportFromState: reportFromState,
  normalizeReport: normalizeReport,
  formatDivergenceText: formatDivergenceText
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(root) root.RP_DIVERGENCE = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
