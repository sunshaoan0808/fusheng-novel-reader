/* 原著线 · 改命分支纯模块（P1-b）：断点记录 + 依赖失效传播 + 分支 prompt 素材。
 * 零依赖、无浏览器接口、无本地存储直接读写；纯函数为主，接收/返回 state 副本。
 *
 * 分支状态（plotrun.branch）：
 *   { active:false, mode:"canon"|"rewrite", brokenAnchors:[],
 *     invalidatedEventIds:[], replacements:[], divergedAt:null }
 * 断点后额外带 state:"branch"。
 * 语义：canon=原著档（原著因果完整）；rewrite=改命档（默认，允许锚点断裂）；
 *       branch=分支态（已记录关键锚断裂，下游事件失效，不再承诺原著结局）。
 */
(function(root){
"use strict";

var MODES = { canon: "原著档", rewrite: "改命档" };
var STATES = { canon: "原著", rewrite: "改命档", branch: "分支" };
var BREAK_KINDS = ["actor_dead", "actor_missing", "event_prevented", "object_destroyed", "anchor_broken"];
var DANGEROUS = { "__proto__": 1, "constructor": 1, "prototype": 1 };
var ADULT_RE = /(?:做爱|性交|阴茎|阴道|裸体|强奸|肉棒|淫水)/g;
var DEFAULT_PROMPT_MAX = 1200;

function hasOwn(o, k){
  try { return Object.prototype.hasOwnProperty.call(o, k); } catch(e){ return false; }
}
function ownGet(o, k){
  return (o && typeof o === "object" && hasOwn(o, k)) ? o[k] : undefined;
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
  if(DANGEROUS[s]) return "";
  return s;
}
function safeLabel(v, max){
  var s = safeStr(v, max || 60);
  s = s.replace(/[<>]/g, "").replace(ADULT_RE, "…").trim();
  return s;
}
function listIds(v, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  var lim = Math.min(v.length, max || 200);
  for(var i = 0; i < lim; i++){
    var id = safeId(v[i]);
    if(!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}
function safeClone(v, depth){
  if(v == null) return null;
  if(typeof v === "string") return safeStr(v, 200);
  if(typeof v === "number") return isFinite(v) ? v : 0;
  if(typeof v === "boolean") return v;
  if(depth <= 0) return "";
  if(Array.isArray(v)){
    var arr = [];
    for(var i = 0; i < v.length && i < 50; i++) arr.push(safeClone(v[i], depth - 1));
    return arr;
  }
  if(isObj(v)){
    var o = {}, keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    for(var j = 0; j < keys.length && j < 50; j++){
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
function normalizeReplacements(v){
  if(!Array.isArray(v)) return [];
  var out = [];
  for(var i = 0; i < v.length && i < 50; i++){
    if(typeof v[i] === "string") out.push(safeStr(v[i], 120));
    else if(isObj(v[i]) || Array.isArray(v[i])) out.push(safeClone(v[i], 3));
  }
  return out;
}
function normalizeAnchor(raw){
  if(!isObj(raw)) return null;
  var kind = cleanStr(ownGet(raw, "kind"));
  if(BREAK_KINDS.indexOf(kind) < 0) return null;
  var refId = safeId(ownGet(raw, "refId"));
  if(!refId) return null;
  return {
    kind: kind,
    refId: refId,
    label: safeLabel(ownGet(raw, "label"), 80),
    nodeId: safeId(ownGet(raw, "nodeId")),
    eventIds: listIds(ownGet(raw, "eventIds"), 100),
    at: safeStr(ownGet(raw, "at"), 40)
  };
}
function normalizeBranch(raw, fallbackMode){
  raw = isObj(raw) ? raw : null;
  var fm = cleanStr(fallbackMode);
  var mode = (fm === "canon") ? "canon" : (fm === "rewrite" ? "rewrite" : "rewrite");
  if(raw){
    var rm = cleanStr(ownGet(raw, "mode"));
    if(rm === "canon") mode = "canon";
    else if(rm === "rewrite" || rm === "branch") mode = "rewrite";
  }
  var anchors = [];
  var rawAnchors = raw ? ownGet(raw, "brokenAnchors") : null;
  if(Array.isArray(rawAnchors)){
    var lim = Math.min(rawAnchors.length, 200);
    for(var i = 0; i < lim; i++){
      var a = normalizeAnchor(rawAnchors[i]);
      if(a) anchors.push(a);
    }
  }
  var rawInv = raw ? ownGet(raw, "invalidatedEventIds") : null;
  if(!Array.isArray(rawInv) && raw) rawInv = ownGet(raw, "eventsInvalidated");
  var inv = listIds(rawInv, 500);
  var repl = normalizeReplacements(raw ? ownGet(raw, "replacements") : null);
  var rawAt = raw ? ownGet(raw, "divergedAt") : null;
  var divergedAt = rawAt == null ? null : (safeStr(rawAt, 40) || null);
  var rawState = raw ? cleanStr(ownGet(raw, "state")) : "";
  var rawActive = raw ? ownGet(raw, "active") : false;
  var active = (rawActive === true) || (rawState === "branch") || anchors.length > 0;
  var b = {
    active: active,
    mode: mode,
    brokenAnchors: anchors,
    invalidatedEventIds: inv,
    replacements: repl,
    divergedAt: divergedAt
  };
  if(active) b.state = "branch";
  else if(rawState === "canon" || rawState === "rewrite") b.state = rawState;
  return b;
}
function copyState(plotrun){
  var out = {}, keys;
  if(isObj(plotrun)){
    try { keys = Object.keys(plotrun); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k] || k === "branch") continue;
      var val;
      try { val = plotrun[k]; } catch(e){ continue; }
      out[k] = val;
    }
  }
  var rawBranch = null, fallbackMode = null;
  if(isObj(plotrun)){
    fallbackMode = cleanStr(ownGet(plotrun, "mode"));
    var b0 = ownGet(plotrun, "branch");
    if(isObj(b0)) rawBranch = b0;
    else if(hasOwn(plotrun, "active") || hasOwn(plotrun, "brokenAnchors") ||
            hasOwn(plotrun, "invalidatedEventIds") || hasOwn(plotrun, "eventsInvalidated")) rawBranch = plotrun;
  }
  out.branch = normalizeBranch(rawBranch, fallbackMode);
  return out;
}
function emptyBranch(mode){
  return normalizeBranch(null, mode);
}

function ensureState(plotrun){
  try { return copyState(plotrun); }
  catch(e){ return { branch: emptyBranch("rewrite") }; }
}

function setMode(state, mode){
  try {
    var st = copyState(state);
    var m = cleanStr(mode);
    if(m !== "canon" && m !== "rewrite") return st;
    var b = st.branch;
    var isBranch = b.active === true || b.state === "branch" ||
      (b.brokenAnchors && b.brokenAnchors.length > 0);
    if(isBranch){
      if(m === "canon") return st; /* 已分岔不伪装回原著 */
      b.mode = "rewrite";
      return st;
    }
    b.mode = m;
    if(hasOwn(b, "state")) b.state = (m === "canon" ? "canon" : "rewrite");
    return st;
  } catch(e){ return { branch: emptyBranch("rewrite") }; }
}

function recordBreak(state, payload){
  try {
    var st = copyState(state);
    var b = st.branch;
    var errors = [];
    if(!isObj(payload)){
      return { ok: false, errors: ["payload 必须是对象"], state: st, branch: b };
    }
    var kind = cleanStr(ownGet(payload, "kind"));
    if(BREAK_KINDS.indexOf(kind) < 0) errors.push("kind 必须是 " + BREAK_KINDS.join("/") + " 之一");
    var refId = safeId(ownGet(payload, "refId"));
    if(!refId) errors.push("refId 必填");
    if(errors.length){
      return { ok: false, errors: errors, state: st, branch: b };
    }
    var label = safeLabel(ownGet(payload, "label"), 80);
    var nodeId = safeId(ownGet(payload, "nodeId"));
    var eventIds = listIds(ownGet(payload, "eventIds"), 100);
    var at = safeStr(ownGet(payload, "at"), 40);
    if(!at) at = new Date().toISOString();

    var anchors = b.brokenAnchors.map(function(a){
      return {
        kind: a.kind, refId: a.refId, label: a.label, nodeId: a.nodeId,
        eventIds: a.eventIds.slice(), at: a.at
      };
    });
    var idx = -1;
    for(var i = 0; i < anchors.length; i++){
      if(anchors[i].kind === kind && anchors[i].refId === refId){ idx = i; break; }
    }
    var duplicate = false;
    if(idx >= 0){
      var cur = anchors[idx];
      if(eventIds.length){
        var added = [];
        for(var j = 0; j < eventIds.length; j++){
          if(cur.eventIds.indexOf(eventIds[j]) < 0){
            cur.eventIds.push(eventIds[j]);
            added.push(eventIds[j]);
          }
        }
        if(!added.length) duplicate = true;
        else {
          if(!cur.label && label) cur.label = label;
          if(!cur.nodeId && nodeId) cur.nodeId = nodeId;
        }
      } else {
        duplicate = true;
      }
    } else {
      anchors.push({ kind: kind, refId: refId, label: label, nodeId: nodeId, eventIds: eventIds, at: at });
    }
    if(!duplicate){
      b.brokenAnchors = anchors;
      b.active = true;
      b.state = "branch";
      if(!b.divergedAt) b.divergedAt = at;
    }
    st.branch = b;
    return { ok: true, state: st, branch: b, duplicate: duplicate };
  } catch(e){
    return { ok: false, errors: ["内部错误"], state: ensureState(state), branch: ensureState(state).branch };
  }
}

function normalizeEvents(events){
  var map = Object.create(null), order = [];
  if(!Array.isArray(events)) return { map: map, order: order };
  var lim = Math.min(events.length, 5000);
  for(var i = 0; i < lim; i++){
    var ev = events[i];
    if(!isObj(ev)) continue;
    var id = safeId(ownGet(ev, "id"));
    if(!id || map[id]) continue;
    map[id] = {
      id: id,
      dependsOn: listIds(ownGet(ev, "dependsOn"), 100),
      actorIds: listIds(ownGet(ev, "actorIds"), 100),
      stageId: safeId(ownGet(ev, "stageId")),
      label: safeRippleText(ownGet(ev, "label") || ownGet(ev, "title") || ownGet(ev, "name"), 60),
      title: safeRippleText(ownGet(ev, "title") || ownGet(ev, "label") || ownGet(ev, "name"), 80),
      intent: safeRippleText(ownGet(ev, "intent") || ownGet(ev, "description"), 220),
      reason: safeRippleText(ownGet(ev, "reason") || ownGet(ev, "note"), 180)
    };
    order.push(id);
  }
  return { map: map, order: order };
}
function breaksArray(breaks){
  var raw = [];
  if(Array.isArray(breaks)) raw = breaks;
  else if(isObj(breaks)){
    if(Array.isArray(ownGet(breaks, "brokenAnchors"))) raw = ownGet(breaks, "brokenAnchors");
    else if(Array.isArray(ownGet(breaks, "branch"))){
      raw = ownGet(breaks, "branch");
    } else {
      var b = ownGet(breaks, "branch");
      if(isObj(b) && Array.isArray(ownGet(b, "brokenAnchors"))) raw = ownGet(b, "brokenAnchors");
    }
  }
  var out = [];
  for(var i = 0; i < raw.length && i < 200; i++){
    var a = normalizeAnchor(raw[i]);
    if(a) out.push(a);
  }
  return out;
}
function computeInvalidated(events, breaks){
  try {
    var NE = normalizeEvents(events);
    var map = NE.map, order = NE.order;
    var bs = breaksArray(breaks);
    var invalid = new Set();
    function addId(id){ if(id && map[id]) invalid.add(id); }
    for(var i = 0; i < bs.length; i++){
      var b = bs[i];
      for(var j = 0; j < b.eventIds.length; j++) addId(b.eventIds[j]);
      if(b.kind === "actor_dead" || b.kind === "actor_missing"){
        for(var k = 0; k < order.length; k++){
          var eid = order[k];
          if(map[eid].actorIds.indexOf(b.refId) >= 0) invalid.add(eid);
        }
      }
    }
    var changed = true;
    while(changed){
      changed = false;
      for(var m = 0; m < order.length; m++){
        var id = order[m];
        if(invalid.has(id)) continue;
        var deps = map[id].dependsOn;
        for(var n = 0; n < deps.length; n++){
          if(invalid.has(deps[n])){ invalid.add(id); changed = true; break; }
        }
      }
    }
    var out = [];
    invalid.forEach(function(x){ out.push(x); });
    out.sort();
    return out;
  } catch(e){ return []; }
}

/* ================= 原著线 P1-q：分支失效限跳（BFS） =================
 * 只从直接断点（refId/eventIds；actor_dead/missing 取该角色的全部事件）出发，
 * 沿显式 dependsOn + 同幕同角色隐式因果边做 BFS：
 *   深度 0..maxDepth-1 → invalidated；深度 == maxDepth → at_risk；更远不动。
 * 总 invalidated 不超过 maxInvalidated；环/重复/坏 opts 安全幂等。 */
var DEFAULT_MAX_DEPTH = 2;
var DEFAULT_MAX_INVALIDATED = 8;
var BOUNDED_INVALIDATED_CAP = 500;
function _boundNum(o, key, def, min, max){
  var v;
  try{
    if(isObj(o) && hasOwn(o, key)) v = o[key];
  }catch(e){ v = undefined; }
  if(v === undefined || v === null || v === "" || typeof v === "boolean") return def;
  var n = Number(v);
  if(!isFinite(n)) return def;
  n = Math.floor(n);
  if(n < min) n = min;
  if(n > max) n = max;
  return n;
}
function normalizeBoundOpts(opts){
  var o = isObj(opts) ? opts : null;
  return {
    maxDepth: _boundNum(o, "maxDepth", DEFAULT_MAX_DEPTH, 0, 20),
    maxInvalidated: _boundNum(o, "maxInvalidated", DEFAULT_MAX_INVALIDATED, 0, BOUNDED_INVALIDATED_CAP)
  };
}
function _depReachLocal(startId, targetId, depsMap){
  if(!startId || !targetId) return false;
  var stack = [startId], seen = Object.create(null), guard = 0;
  var lim = 5000;
  while(stack.length && guard < lim){
    guard++;
    var cur = stack.pop();
    if(cur === targetId) return true;
    if(seen[cur]) continue;
    seen[cur] = 1;
    var deps = depsMap[cur];
    if(!Array.isArray(deps)) continue;
    for(var i = 0; i < deps.length; i++){
      if(deps[i] && !seen[deps[i]]) stack.push(deps[i]);
    }
  }
  return false;
}
function _downstreamAdjacency(NE){
  var map = NE.map, order = NE.order;
  var adj = Object.create(null);
  var depsMap = Object.create(null);
  for(var i = 0; i < order.length; i++){
    var eid = order[i];
    if(!map[eid]) continue;
    depsMap[eid] = map[eid].dependsOn.slice();
  }
  function addEdge(from, to){
    if(!from || !to || from === to || !map[from] || !map[to]) return;
    if(!adj[from]) adj[from] = [];
    if(adj[from].indexOf(to) < 0) adj[from].push(to);
  }
  for(var j = 0; j < order.length; j++){
    var id = order[j];
    var deps = map[id].dependsOn || [];
    for(var d = 0; d < deps.length; d++){
      var dep = safeId(deps[d]);
      if(dep && map[dep]) addEdge(dep, id);
    }
  }
  /* 隐式边：同幕同角色，若后事件没有同幕显式依赖，则补最近的前置同角色事件。 */
  var lastByStage = Object.create(null);
  for(var k = 0; k < order.length; k++){
    var bid = order[k];
    var ev = map[bid];
    if(!ev) continue;
    var stageId = ev.stageId || "";
    if(!hasOwn(lastByStage, stageId)) lastByStage[stageId] = Object.create(null);
    var prev = lastByStage[stageId];
    var actors = ev.actorIds || [];
    if(actors.length){
      var skip = false;
      for(var dd = 0; dd < ev.dependsOn.length; dd++){
        var depId = ev.dependsOn[dd];
        if(depId && map[depId] && (map[depId].stageId || "") === stageId){ skip = true; break; }
      }
      if(!skip){
        var bestIdx = -1, bestId = "";
        for(var ai = 0; ai < actors.length; ai++){
          var rec = prev[actors[ai]];
          if(rec && rec.idx > bestIdx){ bestIdx = rec.idx; bestId = rec.id; }
        }
        if(bestId && bestId !== bid && ev.dependsOn.indexOf(bestId) < 0
           && !_depReachLocal(bestId, bid, depsMap)){
          depsMap[bid].push(bestId);
          addEdge(bestId, bid);
        }
      }
    }
    for(var ua = 0; ua < actors.length; ua++) prev[actors[ua]] = { idx: k, id: bid };
  }
  return adj;
}
function computeInvalidatedBounded(events, breaks, opts){
  try{
    var bo = normalizeBoundOpts(opts);
    var NE = normalizeEvents(events);
    var map = NE.map, order = NE.order;
    var adj = _downstreamAdjacency(NE);
    var bs = breaksArray(breaks);
    var seedSet = Object.create(null), seeds = [];
    function addSeed(id){
      id = safeId(id);
      if(!id || !map[id] || seedSet[id]) return;
      seedSet[id] = 1;
      seeds.push(id);
    }
    for(var i = 0; i < bs.length; i++){
      var b = bs[i];
      for(var j = 0; j < b.eventIds.length; j++) addSeed(b.eventIds[j]);
      if(map[b.refId]) addSeed(b.refId);
      if(b.kind === "actor_dead" || b.kind === "actor_missing"){
        for(var a = 0; a < order.length; a++){
          if(map[order[a]].actorIds.indexOf(b.refId) >= 0) addSeed(order[a]);
        }
      }
    }
    var invalidated = [], invalidSet = Object.create(null);
    var atRisk = [], atRiskSet = Object.create(null);
    function addInv(id){
      if(invalidSet[id]) return true;
      if(invalidated.length >= bo.maxInvalidated) return false;
      invalidSet[id] = 1;
      invalidated.push(id);
      return true;
    }
    function addRisk(id){
      if(!id || !map[id] || invalidSet[id] || atRiskSet[id]) return;
      atRiskSet[id] = 1;
      atRisk.push(id);
    }
    var visited = Object.create(null);
    var bestDepth = Object.create(null);
    var queue = [];
    for(var s = 0; s < seeds.length; s++){
      bestDepth[seeds[s]] = 0;
      queue.push({ id: seeds[s], depth: 0 });
    }
    function cmpNode(a, b){
      if(a.depth !== b.depth) return a.depth - b.depth;
      return a.id < b.id ? -1 : (a.id > b.id ? 1 : 0);
    }
    while(queue.length){
      queue.sort(cmpNode);
      var cur = queue.shift();
      if(visited[cur.id]) continue;
      if(!(cur.id in bestDepth) || cur.depth !== bestDepth[cur.id]) continue;
      visited[cur.id] = 1;
      if(cur.depth > bo.maxDepth) continue;
      if(cur.depth === 0){
        if(!addInv(cur.id)) addRisk(cur.id);
      } else if(cur.depth < bo.maxDepth){
        if(!addInv(cur.id)) addRisk(cur.id);
      } else {
        addRisk(cur.id);
      }
      if(cur.depth >= bo.maxDepth) continue;
      var nexts = adj[cur.id] || [];
      for(var n = 0; n < nexts.length; n++){
        var nid = nexts[n];
        if(visited[nid]) continue;
        var nd = cur.depth + 1;
        if(!(nid in bestDepth) || nd < bestDepth[nid]){
          bestDepth[nid] = nd;
          queue.push({ id: nid, depth: nd });
        }
      }
    }
    return {
      invalidated: invalidated,
      atRisk: atRisk,
      maxDepth: bo.maxDepth,
      maxInvalidated: bo.maxInvalidated
    };
  } catch(e){
    return { invalidated: [], atRisk: [], maxDepth: DEFAULT_MAX_DEPTH, maxInvalidated: DEFAULT_MAX_INVALIDATED };
  }
}
function _boundedFromState(st, events, opts){
  var b = st.branch;
  var bo = normalizeBoundOpts(opts);
  var res = computeInvalidatedBounded(events, b.brokenAnchors || [], bo);
  var merged = [], seen = Object.create(null);
  function push(id){
    id = safeId(id);
    if(!id || seen[id]) return;
    seen[id] = 1;
    merged.push(id);
  }
  for(var i = 0; i < b.invalidatedEventIds.length && merged.length < bo.maxInvalidated; i++){
    push(b.invalidatedEventIds[i]);
  }
  for(var j = 0; j < res.invalidated.length && merged.length < bo.maxInvalidated; j++){
    push(res.invalidated[j]);
  }
  merged.sort();
  b.invalidatedEventIds = merged;
  st.branch = b;
  return st;
}
function propagateInvalidation(state, events, opts){
  try {
    var st = copyState(state);
    var b = st.branch;
    if(isObj(opts) && (opts.bounded === true ||
       hasOwn(opts, "maxDepth") || hasOwn(opts, "maxInvalidated"))){
      return _boundedFromState(st, events, opts);
    }
    var seeds = b.brokenAnchors.slice();
    for(var p = 0; p < b.invalidatedEventIds.length; p++){
      seeds.push({
        kind: "event_prevented", refId: "__prev_" + p, label: "", nodeId: "",
        eventIds: [b.invalidatedEventIds[p]], at: ""
      });
    }
    var computed = computeInvalidated(events, seeds);
    var merged = [], seen = Object.create(null);
    function push(id){
      id = safeId(id);
      if(!id || seen[id]) return;
      seen[id] = 1;
      merged.push(id);
    }
    for(var i = 0; i < b.invalidatedEventIds.length; i++) push(b.invalidatedEventIds[i]);
    for(var j = 0; j < computed.length; j++) push(computed[j]);
    merged.sort();
    b.invalidatedEventIds = merged;
    st.branch = b;
    return st;
  } catch(e){
    return ensureState(state);
  }
}

function eventIdOf(eventId){
  if(isObj(eventId)) return safeId(ownGet(eventId, "id"));
  return safeId(eventId);
}
function eventStatus(state, eventId, events){
  try {
    var st = copyState(state);
    var b = st.branch;
    var id = eventIdOf(eventId);
    if(!id) return "invalid";
    var branchActive = b.active === true || b.state === "branch" ||
      (b.invalidatedEventIds && b.invalidatedEventIds.length > 0);
    if(!branchActive) return "canon";
    if(b.invalidatedEventIds.indexOf(id) >= 0) return "invalidated";
    if(Array.isArray(events)){
      var NE = normalizeEvents(events);
      if(NE.map[id]) return "active";
      return "original";
    }
    /* 分支态下未列入失效清单的 id：不阻断推进（含原著图外原创事件） */
    return "original";
  } catch(e){ return "original"; }
}
function canAdvanceEvent(state, eventId, events){
  try {
    var s = eventStatus(state, eventId, events);
    return s !== "invalidated" && s !== "invalid";
  } catch(e){ return false; }
}

function clampLen(s, n){
  if(!(n > 0)) return s;
  if(s.length <= n) return s;
  return n > 1 ? s.slice(0, n - 1) + "…" : s.slice(0, n);
}
function buildBranchPrompt(state, opts){
  try {
    var st = copyState(state);
    var b = st.branch;
    opts = isObj(opts) ? opts : {};
    var maxLen = ownGet(opts, "maxLen");
    maxLen = (typeof maxLen === "number" && isFinite(maxLen) && maxLen > 0) ? Math.floor(maxLen) : DEFAULT_PROMPT_MAX;
    if(maxLen > 8000) maxLen = 8000;
    var branchActive = b.active === true || b.state === "branch" ||
      (b.invalidatedEventIds && b.invalidatedEventIds.length > 0);
    if(!branchActive){
      if(b.mode === "canon") return "";
      var wantHint = ownGet(opts, "modeHint") === true || ownGet(opts, "includeModeHint") === true;
      if(!wantHint) return "";
      var hint = "【改命档】当前为改命档：关键锚尚未断裂；若关键角色死亡、关键事件被阻止或关键物被毁，原著线将进入分支，后续按世界状态推进。";
      return clampLen(hint, maxLen);
    }
    var evOpts = Array.isArray(ownGet(opts, "events")) ? ownGet(opts, "events") : null;
    var optMap = Object.create(null);
    if(evOpts){
      for(var i = 0; i < evOpts.length && i < 5000; i++){
        var ev = evOpts[i];
        if(!isObj(ev)) continue;
        var eid = safeId(ownGet(ev, "id"));
        if(!eid || optMap[eid]) continue;
        optMap[eid] = safeLabel(ownGet(ev, "label") || ownGet(ev, "title") || ownGet(ev, "name"), 60);
      }
    }
    function labelOfEvent(id){
      if(optMap[id]) return optMap[id];
      for(var i = 0; i < b.brokenAnchors.length; i++){
        var a = b.brokenAnchors[i];
        if(a.eventIds.indexOf(id) >= 0 && a.label) return a.label;
      }
      return safeStr(id, 60);
    }
    var invLabels = [], seenInv = Object.create(null);
    for(var x = 0; x < b.invalidatedEventIds.length; x++){
      var id2 = b.invalidatedEventIds[x];
      if(seenInv[id2]) continue;
      seenInv[id2] = 1;
      var lb = safeLabel(labelOfEvent(id2), 60);
      if(lb) invLabels.push(lb);
      if(invLabels.length >= 12) break;
    }
    var invText = invLabels.length ? invLabels.join("、") : "（无）";
    var brokenLabels = [], seenB = Object.create(null);
    for(var k = 0; k < b.brokenAnchors.length; k++){
      var an = b.brokenAnchors[k];
      var bl = safeLabel(an.label || an.refId, 60);
      if(!bl || seenB[bl]) continue;
      seenB[bl] = 1;
      brokenLabels.push(bl);
      if(brokenLabels.length >= 12) break;
    }
    var brokenText = brokenLabels.length ? brokenLabels.join("、") : "（无）";
    var prompt = "原著在此分岔：已失效/被改写的事件：" + invText +
      "；已断因果：" + brokenText +
      "；后续按当前世界状态与人物目标推进，原著后续事件不再自动发生，不得复活/假装没发生已死角色；玩家不是原著既有角色。";
    return clampLen(prompt, maxLen);
  } catch(e){ return ""; }
}

function branchSummary(state){
  try {
    var st = copyState(state);
    var b = st.branch;
    var active = b.active === true || b.state === "branch";
    var derived = active ? "branch" : (b.mode === "canon" ? "canon" : "rewrite");
    var broken = [];
    for(var i = 0; i < b.brokenAnchors.length; i++){
      var a = b.brokenAnchors[i];
      var lb = safeLabel(a.label || a.refId, 60);
      if(lb) broken.push(lb);
    }
    return {
      active: active,
      stateLabel: STATES[derived] || STATES.rewrite,
      modeLabel: MODES[b.mode] || MODES.rewrite,
      broken: broken,
      invalidated: b.invalidatedEventIds.slice(),
      divergedAt: b.divergedAt || null
    };
  } catch(e){
    return { active: false, stateLabel: STATES.rewrite, modeLabel: MODES.rewrite, broken: [], invalidated: [], divergedAt: null };
  }
}
function toBadge(state){
  try {
    var st = copyState(state);
    var b = st.branch;
    if(b.active === true || b.state === "branch" || b.brokenAnchors.length > 0) return STATES.branch || "分支";
    return b.mode === "canon" ? MODES.canon : MODES.rewrite;
  } catch(e){ return "改命档"; }
}

/* ================= 原著线 P1-d：主视角铁律 & 命运扰动 · 幕间 ================= */
var MAX_RIPPLE_CUES = 3;
var MAX_RIPPLE_BEATS = 4;
var MAX_RIPPLE_TITLE = 80;
var MAX_RIPPLE_SPEAKER = 40;
var MAX_RIPPLE_TEXT = 240;
var MAX_RIPPLE_CLOSING = 200;

function normalizeCue(cue){
  if(!isObj(cue)) return {eventId:"", title:"", intent:"", reason:"", label:"", brokenBy:"", stageId:""};
  return {
    eventId: safeId(ownGet(cue, "eventId")),
    title: safeRippleText(ownGet(cue, "title"), MAX_RIPPLE_TITLE),
    intent: safeRippleText(ownGet(cue, "intent"), 220),
    reason: safeRippleText(ownGet(cue, "reason"), 180),
    label: safeRippleText(ownGet(cue, "label"), 80),
    brokenBy: safeRippleText(ownGet(cue, "brokenBy"), 80),
    stageId: safeId(ownGet(cue, "stageId"))
  };
}
/* 幕间文本净化：去脚本/样式/标签，去露骨词与事件属性，保留纯文本并截断。 */
function safeRippleText(v, max){
  if(v == null) return "";
  var s;
  try{ s = String(v); }catch(e){ return ""; }
  s = s.replace(/<\s*script\b[^>]*>[\s\S]*?<\s*\/\s*script\s*>/gi, " ")
       .replace(/<\s*style\b[^>]*>[\s\S]*?<\s*\/\s*style\s*>/gi, " ")
       .replace(/<\s*script\b[\s\S]*$/i, " ")
       .replace(/<[^>]*>/g, " ")
       .replace(/<\s*\/?\s*[a-z][^>]*>/gi, " ")
       .replace(/[<>]/g, "");
  s = cleanStr(s)
       .replace(ADULT_RE, "…")
       .replace(/\bon[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s]+)/gi, " ")
       .replace(/javascript\s*:/gi, "")
       .replace(/\s+/g, " ").trim();
  return clampLen(s, max);
}
function eventTitleOf(map, id){
  if(!id) return "";
  var ev = map && map[id];
  if(ev && (ev.title || ev.label)) return ev.title || ev.label;
  return safeLabel(id, 60);
}
function rippleReasonFor(tier, anchor, upstreamTitle, map, id){
  if(tier === 1){
    if(anchor){
      var who = safeLabel(anchor.label || anchor.refId, 60);
      if(who) return "因改写「" + who + "」，原著原本会发生的这一幕已失效；此刻后续被迫改道。";
    }
    return "该事件的因果已被改写，原著原本会发生的剧情不再成立；此刻余波另行扩散。";
  }
  if(tier === 2 && upstreamTitle){
    return "受上游失效事件「" + upstreamTitle + "」波及（一跳依赖），原著原本的后续已不再成立；此刻余波另行扩散。";
  }
  return "受改写的连锁余波波及，原著原本的推进已失效（" + eventTitleOf(map, id) + "）；此刻余波另行扩散。";
}
/* P1-h：无显式事件图时，从 state.worldTick.events 合成事件列表（只取稳定字段），
 * 供 buildRippleBrief 在仅传 state 时也能按 worldTick invalidated 出 cue。 */
function syntheticEventsFromWorldTick(st){
  var out = [];
  try{
    var wt = ownGet(st, "worldTick");
    if(!isObj(wt) || !isObj(wt.events)) return out;
    var keys = [];
    try{ keys = Object.keys(wt.events).sort(); }catch(e){ keys = []; }
    for(var i = 0; i < keys.length && i < 5000; i++){
      var raw = wt.events[keys[i]];
      if(!isObj(raw)) continue;
      var id = safeId(ownGet(raw, "id") || keys[i]);
      if(!id) continue;
      out.push({
        id: id,
        title: safeRippleText(ownGet(raw, "title") || ownGet(raw, "label") || ownGet(raw, "name") || id, MAX_RIPPLE_TITLE),
        intent: safeRippleText(ownGet(raw, "intent") || ownGet(raw, "description") || ownGet(raw, "reason"), 220),
        dependsOn: listIds(ownGet(raw, "dependsOn"), 100),
        actorIds: listIds(ownGet(raw, "actorIds"), 100),
        stageId: safeId(ownGet(raw, "stageId")),
        reason: safeRippleText(ownGet(raw, "reason"), 180)
      });
    }
  }catch(e){}
  return out;
}
/* 从分支状态与事件图选最多 1–3 个最相关失效/被改写事件，直接失效优先，再次一跳依赖。
 * 纯函数：不修改入参、不抛异常。 */
function buildRippleBrief(state, events, opts){
  try{
    var st = ensureState(state);
    var b = st.branch;
    var inv = b.invalidatedEventIds.slice();
    /* P1-g：合并 worldTick 里被世界规则判 invalidated 的事件（去重），不要求分支已激活。 */
    try{
      var wt = ownGet(st, "worldTick");
      if(isObj(wt) && isObj(wt.events)){
        var wtKeys = Object.keys(wt.events).sort();
        for(var wi = 0; wi < wtKeys.length && wi < 5000; wi++){
          var wev = wt.events[wtKeys[wi]];
          if(wev && wev.status === "invalidated" && inv.indexOf(wev.id) < 0) inv.push(wev.id);
        }
      }
    }catch(e){}
    var total = inv.length;
    var active = b.active === true || b.state === "branch" || b.brokenAnchors.length > 0 || inv.length > 0;
    if(!active) return {active:false, cues:[], totalInvalidated:0, note:""};
    var limit = MAX_RIPPLE_CUES;
    if(isObj(opts)){
      var rawMax = ownGet(opts, "maxCues");
      if(typeof rawMax !== "number") rawMax = ownGet(opts, "max");
      if(typeof rawMax !== "number") rawMax = ownGet(opts, "limit");
      if(typeof rawMax === "number" && isFinite(rawMax) && rawMax > 0){
        limit = Math.floor(rawMax);
        if(limit < 1) limit = 1;
        if(limit > MAX_RIPPLE_CUES) limit = MAX_RIPPLE_CUES;
      }
    }
    var NE = normalizeEvents(events);
    if(!NE.order.length){
      var synth = syntheticEventsFromWorldTick(st);
      if(synth.length) NE = normalizeEvents(synth);
    }
    var map = NE.map, order = NE.order;
    if(!order.length) return {active:false, cues:[], totalInvalidated: total, note:""};
    var invSet = Object.create(null);
    for(var i = 0; i < inv.length; i++){ if(map[inv[i]]) invSet[inv[i]] = 1; }
    var anchors = b.brokenAnchors || [];
    var directOrder = [], directSeen = Object.create(null);
    var infoByEvent = Object.create(null);
    function pushDirect(id, anchor){
      if(!id || !map[id] || directSeen[id]) return;
      directSeen[id] = 1;
      directOrder.push(id);
      if(!infoByEvent[id]) infoByEvent[id] = {anchor: anchor || null, upstream: ""};
      else if(!infoByEvent[id].anchor && anchor) infoByEvent[id].anchor = anchor;
    }
    for(var a = 0; a < anchors.length; a++){
      var an = anchors[a];
      var refId = safeId(an.refId);
      if(refId && map[refId]) pushDirect(refId, an);
      for(var ae = 0; ae < an.eventIds.length; ae++) pushDirect(an.eventIds[ae], an);
    }
    for(var a2 = 0; a2 < anchors.length; a2++){
      var an2 = anchors[a2];
      if(an2.kind !== "actor_dead" && an2.kind !== "actor_missing") continue;
      for(var oi = 0; oi < order.length; oi++){
        var evId = order[oi];
        if(map[evId].actorIds.indexOf(an2.refId) >= 0) pushDirect(evId, an2);
      }
    }
    /* 无显式锚点事件时，失效集合中没有失效依赖的根事件视为直接失效。 */
    for(var ii = 0; ii < inv.length; ii++){
      var rootId = inv[ii];
      if(!map[rootId] || directSeen[rootId]) continue;
      var deps0 = map[rootId].dependsOn;
      var hasInvDep = false;
      for(var d0 = 0; d0 < deps0.length; d0++){
        if(invSet[deps0[d0]] || directSeen[deps0[d0]]){ hasInvDep = true; break; }
      }
      if(!hasInvDep) pushDirect(rootId, null);
    }
    var tier2Order = [], tier2Seen = Object.create(null);
    for(var t2 = 0; t2 < order.length; t2++){
      var id2 = order[t2];
      if(directSeen[id2]) continue;
      var deps2 = map[id2].dependsOn;
      for(var dd = 0; dd < deps2.length; dd++){
        var up = deps2[dd];
        if(directSeen[up]){
          tier2Seen[id2] = 1;
          tier2Order.push(id2);
          infoByEvent[id2] = {anchor:null, upstream:up};
          break;
        }
      }
    }
    var tier3Order = [];
    for(var t3 = 0; t3 < inv.length; t3++){
      var id3 = inv[t3];
      if(!map[id3] || directSeen[id3] || tier2Seen[id3]) continue;
      tier3SeenAdd(tier3Order, id3);
    }
    function tier3SeenAdd(arr, id){
      for(var z = 0; z < arr.length; z++){ if(arr[z] === id) return; }
      arr.push(id);
    }
    var picked = [], pickedSeen = Object.create(null);
    function pickTier(arr, tier){
      for(var p = 0; p < arr.length && picked.length < limit; p++){
        var id = arr[p];
        if(!id || !map[id] || pickedSeen[id]) continue;
        pickedSeen[id] = 1;
        picked.push({id:id, tier:tier});
      }
    }
    pickTier(directOrder, 1);
    pickTier(tier2Order, 2);
    pickTier(tier3Order, 3);
    var cues = [];
    for(var c = 0; c < picked.length; c++){
      var item = picked[c];
      var ev = map[item.id];
      var inf = infoByEvent[item.id] || {anchor:null, upstream:""};
      var anchorObj = inf.anchor;
      var upTitle = inf.upstream ? eventTitleOf(map, inf.upstream) : "";
      var labelTxt = anchorObj
        ? safeRippleText(anchorObj.label || anchorObj.refId, 60)
        : safeRippleText(ev.label || ev.title || item.id, 60);
      var brokenBy = anchorObj
        ? (safeId(anchorObj.refId) || safeLabel(anchorObj.label, 80) || "branch")
        : (safeId(inf.upstream) || "branch");
      var titleTxt = safeRippleText(ev.title || ev.label || item.id, MAX_RIPPLE_TITLE);
      var reasonTxt = rippleReasonFor(item.tier, anchorObj, upTitle, map, item.id);
      if(item.tier === 1 && ev.reason){
        var evReason = safeRippleText(ev.reason, 180);
        if(evReason && reasonTxt.indexOf(evReason) < 0) reasonTxt = evReason + "；" + reasonTxt;
      }
      cuePush(cues, {
        eventId: item.id,
        title: titleTxt || item.id,
        intent: safeRippleText(ev.intent, 220),
        reason: safeRippleText(reasonTxt, 180),
        label: safeRippleText(labelTxt || item.id, 60),
        brokenBy: safeRippleText(brokenBy, 80),
        stageId: safeId(ev.stageId)
      });
    }
    function cuePush(arr, c){
      for(var q = 0; q < arr.length; q++){ if(arr[q].eventId === c.eventId) return; }
      arr.push(c);
    }
    if(!cues.length) return {active:false, cues:[], totalInvalidated: total, note:""};
    var note = "仅呈最相关的 " + cues.length + " 段幕间（共 " + total +
      " 个失效/被改写事件）；其余可在「我改变了什么」回看。";
    return {active:true, cues:cues, totalInvalidated: total, note:note};
  }catch(e){
    return {active:false, cues:[], totalInvalidated:0, note:""};
  }
}

/* 生成幕间素材：只输出受控 JSON，要求 2–4 个短 beat 的「命数余波」，旅人不在场。 */
function buildRippleMessages(cue, opts){
  try{
    var c = normalizeCue(cue);
    var o = isObj(opts) ? opts : {};
    var maxB = 4;
    var rawMaxB = ownGet(o, "maxBeats");
    if(typeof rawMaxB === "number" && isFinite(rawMaxB) && rawMaxB > 0){
      maxB = Math.floor(rawMaxB);
      if(maxB < 2) maxB = 2;
      if(maxB > MAX_RIPPLE_BEATS) maxB = MAX_RIPPLE_BEATS;
    }
    var title = c.title || c.label || c.eventId || "未名余波";
    var system = [
      "你是「命运扰动 · 幕间小剧场」的旁白编剧：只写旅人不在场时，书中人物与势力因旅人的改写而发生的命数余波。",
      "固定标记：旅人此刻不在场 · 幕间旁观。旅人是被展示的扰动源，不是幕间角色：不出现旅人在现场的实时行动、对话或决定，不替旅人做决定，也不让旅人凭空知道幕间内容。",
      "每段写 2–" + maxB + " 个短 beat（2-" + maxB + " 个），每个 beat 都要表现「原著原本会…… → 因为旅人的改写，此刻……」的余波：如谁在等一个不会来的人、关系/权力真空、谁被追查、谁因此改变选择。",
      "不写露骨成人内容；不写与因果余波无关的猎奇内容；不宣布主线结算。",
      '只输出一个受控 JSON 对象，不要输出解释、Markdown 围栏或 HTML：{"title":"幕间标题","beats":[{"speaker":"说话者或旁白","text":"短句","expression":"calm|sad|angry|happy|shy|surprised"}],"closing":"一句收束旁白"}',
      "字段白名单：顶层只允许 title、beats、closing；beats 中每条只允许 speaker、text、expression；所有内容都是纯文本，不写脚本、样式、链接或尖括号。"
    ].join("\n");
    var lines = [
      "【幕间线索】",
      "事件标题：" + title,
      "事件 ID：" + (c.eventId || "未知"),
      "原著意图：" + (c.intent || "（未提供）"),
      "失效原因：" + (c.reason || "（未提供）"),
      "改写来源：" + (c.brokenBy || "（未提供）"),
      "所属幕：" + (c.stageId || "（未提供）")
    ];
    var user = lines.join("\n") + "\n请据此写出 " + (maxB >= 4 ? "2–4" : ("2–" + maxB)) +
      " 个短 beat 的幕间 JSON，明确标注旅人此刻不在场。";
    var msgs = [
      {role: "system", content: system},
      {role: "user", content: user}
    ];
    try{
      msgs.messages = msgs.slice();
      msgs.system = system;
      msgs.user = user;
      msgs.maxTokens = 900;
    }catch(e){}
    return msgs;
  }catch(e){
    return [
      {role: "system", content: "只输出受控 JSON 幕间；旅人此刻不在场。"},
      {role: "user", content: "写 2–4 个短 beat 的命数余波幕间。"}
    ];
  }
}

function extractJsonObject(raw){
  if(typeof raw !== "string") return null;
  var s = raw.trim();
  if(!s) return null;
  try{
    var direct = JSON.parse(s);
    if(isObj(direct)) return direct;
  }catch(e){}
  for(var i = 0; i < s.length; i++){
    if(s.charAt(i) !== "{") continue;
    var depth = 0, inStr = false, escaped = false;
    for(var j = i; j < s.length; j++){
      var ch = s.charAt(j);
      if(inStr){
        if(escaped) escaped = false;
        else if(ch === "\\") escaped = true;
        else if(ch === '"') inStr = false;
        continue;
      }
      if(ch === '"'){ inStr = true; continue; }
      if(ch === "{"){ depth++; continue; }
      if(ch === "}"){
        depth--;
        if(depth === 0){
          try{
            var obj = JSON.parse(s.slice(i, j + 1));
            if(isObj(obj)) return obj;
          }catch(e2){}
          break;
        }
      }
    }
  }
  return null;
}
/* 解析模型幕间回复：接受纯 JSON / 围栏 / 夹带杂字；白名单字段、截断超长、去 HTML/脚本；坏输入 null。 */
function parseRippleReply(raw){
  try{
    if(typeof raw !== "string") return null;
    var obj = extractJsonObject(raw);
    if(!obj) return null;
    var rawBeats = ownGet(obj, "beats");
    if(!Array.isArray(rawBeats)) return null;
    var beats = [];
    var scanLen = Math.min(rawBeats.length, 60);
    for(var i = 0; i < scanLen && beats.length < MAX_RIPPLE_BEATS; i++){
      var b = rawBeats[i];
      if(!isObj(b)) continue;
      var text = safeRippleText(ownGet(b, "text"), MAX_RIPPLE_TEXT);
      if(!text) continue;
      var speaker = safeRippleText(ownGet(b, "speaker"), MAX_RIPPLE_SPEAKER);
      var expression = safeRippleText(ownGet(b, "expression"), 24);
      var beat = {speaker: speaker || "旁白", text: text};
      if(expression) beat.expression = expression;
      beats.push(beat);
    }
    if(!beats.length) return null;
    var title = safeRippleText(ownGet(obj, "title"), MAX_RIPPLE_TITLE) || "命运扰动 · 幕间";
    var closing = safeRippleText(ownGet(obj, "closing"), MAX_RIPPLE_CLOSING);
    return {title: title, beats: beats, closing: closing};
  }catch(e){ return null; }
}

/* 确定性兜底幕间：不调用模型，固定 2–4 beat，只写「原本…；此刻…」余波，不编排旅人行动。 */
function fallbackRipple(cue, opts){
  try{
    var c = normalizeCue(cue);
    var o = isObj(opts) ? opts : {};
    var maxB = 3;
    var rawMaxB = ownGet(o, "maxBeats");
    if(typeof rawMaxB === "number" && isFinite(rawMaxB) && rawMaxB > 0){
      maxB = Math.floor(rawMaxB);
      if(maxB < 2) maxB = 2;
      if(maxB > MAX_RIPPLE_BEATS) maxB = MAX_RIPPLE_BEATS;
    }
    var titleTxt = safeLabel(c.title || c.label || c.eventId || "未名余波", 60) || "未名余波";
    var intentTxt = safeLabel(c.intent, 180);
    var reasonTxt = safeLabel(c.reason, 140);
    var sourceTxt = safeLabel(c.brokenBy, 60);
    var title = clampLen("命运扰动 · " + titleTxt, MAX_RIPPLE_TITLE);
    var beat1 = "原著原本会沿着「" + titleTxt + "」的旧轨推进" +
      (intentTxt ? "：" + intentTxt : "，让相关的人等到他们以为会来的结局") +
      "；此刻，因为改写，这条因果已经断裂。";
    var beat2 = "原本等在旧路上的人，此刻等不到那个不会来的人" +
      (reasonTxt ? "——" + reasonTxt : "，只能面对关系与权力的空缺") +
      "；有人开始追查风向的突变，也有人被迫改变选择。";
    var beat3 = "原本由「" + (sourceTxt || "原著因果") +
      "」支撑的秩序，此刻出现一道无人填补的裂缝；余波仍在暗处扩散。";
    var beat4 = "原著原本安排好的下一幕，此刻已被改写挪开；相关的人仍在旧位置继续各自的生活与算计。";
    var beats = [
      {speaker: "旁白", text: safeRippleText(beat1, MAX_RIPPLE_TEXT), expression: "calm"},
      {speaker: "旁白", text: safeRippleText(beat2, MAX_RIPPLE_TEXT), expression: "sad"},
      {speaker: "旁白", text: safeRippleText(beat3, MAX_RIPPLE_TEXT), expression: "calm"}
    ];
    if(maxB >= 4) beats.push({speaker: "旁白", text: safeRippleText(beat4, MAX_RIPPLE_TEXT), expression: "calm"});
    if(maxB === 2) beats = beats.slice(0, 2);
    var closing = "幕间旁观：以上余波发生在别处，并非正文亲历，也不会自动进入记忆或知识。";
    return {title: title, beats: beats, closing: closing};
  }catch(e){
    return {
      title: "命运扰动 · 幕间",
      beats: [
        {speaker: "旁白", text: "原著原本的因果已经偏移；此刻余波在别处扩散。"},
        {speaker: "旁白", text: "原本等在旧路上的人，此刻不得不面对空缺与追查。"}
      ],
      closing: "幕间旁观：以上余波并非正文亲历。"
    };
  }
}

/* ================= 原著线 P1-e：关键改写自动判定 =================
 * 轻判定 prompt / 回复解析 / 保守规则兜底，全部为纯函数（不读写 DOM/存储/网络）。
 * 主模型未输出 <plbranch> 时由 traverse/chat 的落盘入口调用，结果仍走 recordBreak。 */
var MAX_JUDGE_BREAKS = 8;
var MAX_JUDGE_LABEL = 80;
var MAX_JUDGE_EVENT_IDS = 20;

function safeJudgeId(v){
  var s = safeId(v);
  if(!s) return "";
  if(/[<>"']/.test(s)) return "";
  return s;
}
function safeJudgeIds(v, max){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  var lim = Math.min(v.length, max || MAX_JUDGE_EVENT_IDS);
  for(var i = 0; i < lim; i++){
    var id = safeJudgeId(v[i]);
    if(!id || seen[id]) continue;
    seen[id] = 1;
    out.push(id);
  }
  return out;
}
function normalizeNodeActors(node){
  var out = [], byId = Object.create(null);
  function add(id, name){
    id = safeJudgeId(id);
    if(!id) return;
    var nm = safeRippleText(name || id, 40) || id;
    if(byId[id]){
      if(byId[id].name === id && nm !== id) byId[id].name = nm;
      return;
    }
    var a = { id: id, name: nm };
    byId[id] = a;
    out.push(a);
  }
  if(!isObj(node)) return out;
  var arr = ownGet(node, "actors");
  var rawIds = ownGet(node, "actorIds");
  if(Array.isArray(arr)){
    for(var i = 0; i < arr.length && i < 30; i++){
      var a = arr[i];
      if(isObj(a)) add(ownGet(a, "id") || ownGet(a, "refId"), ownGet(a, "name") || ownGet(a, "label"));
      else if(typeof a === "string"){
        var pairedId = (Array.isArray(rawIds) && rawIds[i]) ? rawIds[i] : a;
        add(pairedId, a);
      }
    }
  } else if(isObj(arr)){
    var arrKeys = [];
    try{ arrKeys = Object.keys(arr); }catch(e){ arrKeys = []; }
    for(var ai = 0; ai < arrKeys.length && ai < 30; ai++){
      add(arrKeys[ai], ownGet(arr, arrKeys[ai]));
    }
  }
  var ids = rawIds;
  if(Array.isArray(ids)){
    var names = ownGet(node, "actorNames");
    var map = ownGet(node, "actorMap");
    if(!isObj(map)) map = ownGet(node, "characters");
    for(var j = 0; j < ids.length && j < 30; j++){
      var id = ids[j];
      var nm = (Array.isArray(names) && names[j]) ? names[j] : "";
      if(!nm && isObj(map)) nm = ownGet(map, id);
      if(!nm) nm = id;
      add(id, nm);
    }
  }
  return out;
}
function nodeKeywordsForJudge(node, actors){
  var out = [], seen = Object.create(null);
  function add(v){
    var s = safeRippleText(v, 60);
    if(!s || seen[s]) return;
    seen[s] = 1;
    out.push(s);
  }
  function splitAdd(text){
    var parts = String(text == null ? "" : text).split(/[，。；、：:,\s;·—\-（）()"“”]/);
    for(var i = 0; i < parts.length && i < 30; i++){
      var seg = parts[i].trim();
      if(seg.length >= 2) add(seg);
    }
  }
  function bigrams(text){
    var s = String(text == null ? "" : text).replace(/\s+/g, "");
    for(var i = 0; i + 1 < s.length && i < 60; i++){
      var g = s.slice(i, i + 2);
      if(/^[\u4e00-\u9fa5]{2}$/.test(g)) add(g);
    }
  }
  if(!isObj(node)) return out;
  ["id", "refId", "title", "label", "name", "place", "location"].forEach(function(k){
    add(ownGet(node, k));
  });
  ["keywords", "tags", "places", "locations", "regions"].forEach(function(k){
    var arr = ownGet(node, k);
    if(!Array.isArray(arr)) return;
    for(var i = 0; i < arr.length && i < 30; i++) add(arr[i]);
  });
  splitAdd(ownGet(node, "title"));
  splitAdd(ownGet(node, "intent"));
  bigrams(ownGet(node, "title"));
  bigrams(ownGet(node, "intent"));
  for(var a = 0; a < actors.length; a++){
    add(actors[a].name);
    add(actors[a].id);
  }
  return out;
}

/* 轻判定小 prompt：只让模型输出受控 JSON，明确给出当前节点 id 与 actor id 候选。 */
function buildBreakJudgeMessages(input){
  try{
    var inp = isObj(input) ? input : {};
    var node = isObj(ownGet(inp, "node")) ? ownGet(inp, "node") : {};
    var nodeId = safeJudgeId(ownGet(node, "id")) || safeJudgeId(ownGet(node, "refId"));
    var nodeTitle = safeRippleText(ownGet(node, "title") || ownGet(node, "label") || ownGet(node, "name"), 80);
    var nodeIntent = safeRippleText(ownGet(node, "intent") || ownGet(node, "description"), 220);
    var stageId = safeJudgeId(ownGet(node, "stageId"));
    var actors = normalizeNodeActors(node);
    var actorLines = actors.slice(0, 12).map(function(a){
      return a.name + "（actor id: " + a.id + "）";
    }).join("、");
    var playerText = safeRippleText(ownGet(inp, "playerText"), 600);
    var reply = safeRippleText(ownGet(inp, "reply"), 1800);
    var rawEvents = ownGet(inp, "events");
    var evLines = [], evSeen = Object.create(null);
    function addEvent(ev, maxLen){
      if(!isObj(ev) || evLines.length >= 10) return;
      var id = safeJudgeId(ownGet(ev, "id"));
      if(!id || evSeen[id]) return;
      evSeen[id] = 1;
      var title = safeRippleText(ownGet(ev, "title") || ownGet(ev, "label") || ownGet(ev, "name"), 60);
      var intent = safeRippleText(ownGet(ev, "intent") || ownGet(ev, "description"), 90);
      evLines.push("- " + id + "「" + (title || id) + "」" + (intent ? "：" + intent : ""));
    }
    if(Array.isArray(rawEvents)){
      for(var e = 0; e < rawEvents.length && e < 500; e++){
        var ev0 = rawEvents[e];
        if(isObj(ev0) && safeJudgeId(ownGet(ev0, "id")) === nodeId) addEvent(ev0, 120);
      }
      var actorIds = actors.map(function(a){ return a.id; });
      for(var e2 = 0; e2 < rawEvents.length && e2 < 500 && evLines.length < 10; e2++){
        var ev1 = rawEvents[e2];
        if(!isObj(ev1)) continue;
        var ids1 = ownGet(ev1, "actorIds");
        if(!Array.isArray(ids1)) continue;
        for(var ai = 0; ai < ids1.length; ai++){
          if(actorIds.indexOf(safeJudgeId(ids1[ai])) >= 0){ addEvent(ev1, 120); break; }
        }
      }
      for(var e3 = 0; e3 < rawEvents.length && e3 < 500 && evLines.length < 10; e3++){
        addEvent(rawEvents[e3], 120);
      }
    }
    var system = [
      "你是「原著线改命判定器」：只判断当前节点代表的原著事件是否已经被玩家本轮/近期行动明确阻止、替代，或当前节点关键角色死亡/失踪、关键物被毁。",
      "判定标准：只有明确发生的结果才算；只是警告、劝阻、尚未行动、担心、计划或假设都不算。不确定就输出空数组，宁可漏判也不要误判。",
      "kind 只允许 event_prevented（关键事件被阻止/替代）、actor_dead（关键角色死亡）、actor_missing（关键角色失踪）、object_destroyed（关键物被毁）、anchor_broken（其他关键锚断裂）。",
      "event_prevented 的 refId 用当前节点 id；actor_dead/actor_missing 的 refId 用 actor id（不是角色名）；object_destroyed 可用事件/物体 id。eventIds 填相关事件 id，通常包含当前节点 id。",
      '只输出一个纯 JSON 对象，不要解释、不要 Markdown 围栏、不要 HTML：{"breaks":[{"kind":"event_prevented|actor_dead|actor_missing|object_destroyed|anchor_broken","refId":"...","label":"...","eventIds":["..."]}]}',
      "字段白名单：顶层只允许 breaks、learn、actions；breaks 每条只允许 kind、refId、label、eventIds；label 为简短纯文本，最多 " + MAX_JUDGE_LABEL + " 字，不含标签或尖括号。",
      "扩展（人物知识）：本轮若明确有人物从旅人告知/目击/传闻获得重要新信息，可在同一顶层对象额外包含 learn 数组：{\"breaks\":[...],\"learn\":[{\"actorId\":\"...\",\"factId\":\"...\",\"text\":\"...\",\"tags\":[\"...\"],\"source\":\"traveler\"}]}；没有新知识可省略或输出 learn:[]。",
      "learn 每条只允许 actorId、factId、text、tags、source；actorId 必须是下方当前节点相关演员里实际获得信息的角色（只写被告知者，不写全员）；text 为简短事实；tags 为字符串数组（如 hazard、place:yiling）；source 只允许 traveler/witness/rumor/investigation；不得输出 HTML/尖括号。",
      "扩展（候选行动 actions）：判定只看结果是否已经发生（角色已答应/已进入住处/已留宿/已答应改走/已放弃原事件/已应下这一宿/已往坡下走/门槛前已进院/已撂话明日天亮自己上岭）；只有角色真正做出改变原著事件的决定/行动，或结果已发生的完成态（如进入王婆家/某处住下、老母替他应下借宿、已在屋中坐下、灶前拨火、端粥、放下/解下板斧、宿钱已付、进院放下、明日再上山、绕开/不进岭、借宿过夜）才写入 actions；仅质疑、追问、犹豫、警告、劝阻、猜测、假设、尚未行动、否定，或未决「先看后住」「天亮再定」都不算；不确定就输出 actions:[]，宁可漏判不要误判。",
      "actions 每条只允许 type、actorId、eventId、factId、confidence、timeOk、evidence：type 只允许 avoid_event（避开事件）或 lodge_below（岭下借宿暂避）；actorId/eventId/factId 必须是 id 而不是角色名；confidence 为 0-1 数字；timeOk 为布尔；evidence 为简短文本或 {\"factId\":\"...\"}。不得输出 HTML/尖括号或未知字段；坏字段直接丢弃。",
      "actions 示例：{\"actions\":[{\"type\":\"avoid_event\",\"actorId\":\"actor-xxx\",\"eventId\":\"event-xxx\",\"factId\":\"k-...\",\"confidence\":0.8,\"timeOk\":true,\"evidence\":\"应下这一宿，一行人往坡下走\"}]}。",
      "完整输出形如：{\"breaks\":[...],\"learn\":[...],\"actions\":[{\"type\":\"avoid_event\",\"actorId\":\"actor-xxx\",\"eventId\":\"event-xxx\",\"factId\":\"k-...\",\"confidence\":0.8,\"timeOk\":true,\"evidence\":\"...\"}]}；没有对应项时数组输出 []（如 {\"breaks\":[],\"learn\":[],\"actions\":[]}）。"
    ].join("\n");
    var lines = [
      "【当前原著节点】",
      "node id（event_prevented 的 refId 候选）: " + (nodeId || "（未知）"),
      "节点标题: " + (nodeTitle || "（未提供）"),
      "原著事件: " + (nodeIntent || "（未提供）"),
      "所属幕: " + (stageId || "（未提供）"),
      "相关演员（actor_dead/actor_missing 的 refId 示例用 actor id）: " + (actorLines || "（无）")
    ];
    if(nodeId){
      lines.push("当前节点 event_prevented 示例: " + JSON.stringify({
        kind: "event_prevented", refId: nodeId,
        label: safeLabel((nodeTitle || "当前事件") + "被阻止", MAX_JUDGE_LABEL),
        eventIds: [nodeId]
      }));
    }
    if(actors.length){
      lines.push("角色死亡示例: " + JSON.stringify({
        kind: "actor_dead", refId: actors[0].id,
        label: safeLabel(actors[0].name + "死亡", MAX_JUDGE_LABEL),
        eventIds: []
      }));
      lines.push("learn 可用 actorId 候选（只写实际获得信息的角色）: " + actorLines);
      lines.push("learn 示例: " + JSON.stringify({ actorId: actors[0].id, factId: "k-info-1", text: "重要新信息", tags: ["hazard"], source: "traveler" }));
    }
    if(evLines.length) lines.push("【可用事件 id】\n" + evLines.join("\n"));
    lines.push("【玩家本轮/近期行动】\n" + (playerText || "（未提供）"));
    lines.push("【本轮正文回复】\n" + (reply || "（未提供）"));
    if(nodeId && actors.length){
      lines.push("actions 示例（只有明确落地行动才填）：" + JSON.stringify({
        actions: [{ type: "avoid_event", actorId: actors[0].id, eventId: nodeId,
          factId: "k-fact-id", confidence: 0.8, timeOk: true, evidence: "今晚在岭下借宿，明日再上山" }]
      }));
    }
    lines.push('请只输出 JSON；若没有明确关键改写或不确定，breaks 输出 []；若没有人物新知识，learn 输出 []；若没有明确改变原著事件的行动或不确定，actions 输出 []。形如 {"breaks":[],"learn":[],"actions":[]}。');
    var user = lines.join("\n");
    var msgs = [
      { role: "system", content: system },
      { role: "user", content: user }
    ];
    try{
      msgs.messages = msgs.slice();
      msgs.system = system;
      msgs.user = user;
      msgs.maxTokens = 420;
      msgs.temperature = 0.1;
    }catch(e){}
    return msgs;
  }catch(e){
    return [
      { role: "system", content: '只输出 JSON：{"breaks":[]}。' },
      { role: "user", content: '判断是否有明确关键改写；不确定则 {"breaks":[]}。' }
    ];
  }
}

/* 严格解析轻判定回复：只接受纯 JSON 对象，白名单字段、去重、截断、防原型污染。
 * 同时解析可选的 learn（人物新知识）并逐条校验；非法 learn 项丢弃，不抛异常。
 * 任何坏输入（非字符串/坏 JSON/HTML/非对象）返回 {breaks:[],learn:[]}。 */
var MAX_JUDGE_LEARN = 8;
var MAX_JUDGE_ACTIONS = 8;
var JUDGE_ACTION_TYPES = { avoid_event: 1, lodge_below: 1 };
var LEARN_SOURCES = { witness: 1, traveler: 1, rumor: 1, investigation: 1 };
function safeLearnTags(v){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(v)) return out;
  for(var i = 0; i < v.length && i < 20; i++){
    var s = safeRippleText(v[i], 60);
    if(!s || seen[s]) continue;
    seen[s] = 1;
    out.push(s);
  }
  return out;
}
function parseJudgeLearn(raw){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(raw)) return out;
  for(var i = 0; i < raw.length && i < 40 && out.length < MAX_JUDGE_LEARN; i++){
    var item = raw[i];
    if(!isObj(item)) continue;
    var actorId = safeJudgeId(ownGet(item, "actorId"));
    if(!actorId) continue;
    var text = safeRippleText(ownGet(item, "text"), 300);
    if(!text) continue;
    var factId = safeJudgeId(ownGet(item, "factId"));
    var tags = safeLearnTags(ownGet(item, "tags"));
    var rawSource = cleanStr(ownGet(item, "source"));
    var source = rawSource || "traveler";
    if(!LEARN_SOURCES[source]) continue;
    if(/[<>]/.test(text) || /[<>]/.test(actorId) || (factId && /[<>]/.test(factId))) continue;
    var key = actorId + "\u0000" + (factId || text);
    if(seen[key]) continue;
    seen[key] = 1;
    var learnItem = { actorId: actorId, factId: factId, text: text, tags: tags, source: source };
    var confRaw = ownGet(item, "confidence");
    if(confRaw !== undefined && confRaw !== null && confRaw !== ""){
      var confNum = Number(confRaw);
      if(isFinite(confNum) && confNum >= 0 && confNum <= 1) learnItem.confidence = confNum;
    }
    out.push(learnItem);
  }
  return out;
}
/* 解析可选的候选行动 actions：只接受白名单字段，坏字段/坏类型丢弃，不抛。 */
function parseJudgeActions(raw){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(raw)) return out;
  for(var i = 0; i < raw.length && i < 40 && out.length < MAX_JUDGE_ACTIONS; i++){
    var item = raw[i];
    if(!isObj(item)) continue;
    var type = cleanStr(ownGet(item, "type"));
    if(!JUDGE_ACTION_TYPES[type]) continue;
    var actorId = safeJudgeId(ownGet(item, "actorId"));
    if(!actorId) continue;
    var eventId = safeJudgeId(ownGet(item, "eventId"));
    if(!eventId) continue;
    var factId = safeJudgeId(ownGet(item, "factId"));
    if(!factId && ownGet(item, "evidence") !== undefined){
      var ev = ownGet(item, "evidence");
      if(typeof ev === "string") factId = safeJudgeId(ev);
      else if(isObj(ev)) factId = safeJudgeId(ownGet(ev, "factId") || ownGet(ev, "id"));
    }
    var act = { type: type, actorId: actorId, eventId: eventId };
    if(factId) act.factId = factId;
    var rc = ownGet(item, "confidence");
    if(rc !== undefined && rc !== null && rc !== ""){
      var n = Number(rc);
      if(isFinite(n) && n >= 0 && n <= 1) act.confidence = n;
    }
    var to = ownGet(item, "timeOk");
    if(typeof to === "boolean") act.timeOk = to;
    else if(to === 1 || to === "1" || to === "true") act.timeOk = true;
    else if(to === 0 || to === "0" || to === "false") act.timeOk = false;
    var evidence = ownGet(item, "evidence");
    if(typeof evidence === "string"){
      var et = safeRippleText(evidence, 160);
      if(et && !/[<>]/.test(et)) act.evidence = et;
    } else if(isObj(evidence)){
      var ef = safeJudgeId(ownGet(evidence, "factId") || ownGet(evidence, "id"));
      var etx = safeRippleText(ownGet(evidence, "text") || ownGet(evidence, "label"), 160);
      if(ef || (etx && !/[<>]/.test(etx))){
        act.evidence = {};
        if(ef) act.evidence.factId = ef;
        if(etx && !/[<>]/.test(etx)) act.evidence.text = etx;
      }
    }
    var key = type + "\u0000" + actorId + "\u0000" + eventId + "\u0000" + (factId || "");
    if(seen[key]) continue;
    seen[key] = 1;
    out.push(act);
  }
  return out;
}
function parseBreakJudgeReply(raw){
  try{
    if(typeof raw !== "string") return { breaks: [], learn: [], actions: [] };
    var s = raw.trim();
    if(!s) return { breaks: [], learn: [], actions: [] };
    var obj = JSON.parse(s);
    if(!isObj(obj)) return { breaks: [], learn: [], actions: [] };
    var out = [], seen = Object.create(null);
    var rawBreaks = ownGet(obj, "breaks");
    if(Array.isArray(rawBreaks)){
      var lim = Math.min(rawBreaks.length, 40);
      for(var i = 0; i < lim && out.length < MAX_JUDGE_BREAKS; i++){
        var item = rawBreaks[i];
        if(!isObj(item)) continue;
        var kind = cleanStr(ownGet(item, "kind"));
        if(BREAK_KINDS.indexOf(kind) < 0) continue;
        var refId = safeJudgeId(ownGet(item, "refId"));
        if(!refId) continue;
        var key = kind + "\u0000" + refId;
        if(seen[key]) continue;
        seen[key] = 1;
        var label = safeLabel(ownGet(item, "label"), MAX_JUDGE_LABEL);
        var eventIds = safeJudgeIds(ownGet(item, "eventIds"), MAX_JUDGE_EVENT_IDS);
        out.push({ kind: kind, refId: refId, label: label, eventIds: eventIds });
      }
    }
    var learn = parseJudgeLearn(ownGet(obj, "learn"));
    var actions = parseJudgeActions(ownGet(obj, "actions"));
    return { breaks: out, learn: learn, actions: actions };
  }catch(e){
    return { breaks: [], learn: [], actions: [] };
  }
}

/* 保守规则兜底：只在回复明确出现「已经避开/阻止/逃过/安然/没死/活着」等结果词，
 * 且命中当前节点关键词或演员/actor id 时才产出；死亡必须有明确死亡结果词。
 * 纯警告/劝阻/计划（无结果词）不触发；无节点或空回复返回 []。 */
function ruleBreakFallback(input){
  try{
    var inp = isObj(input) ? input : {};
    var node = isObj(ownGet(inp, "node")) ? ownGet(inp, "node") : null;
    if(!node) return [];
    var reply = safeRippleText(ownGet(inp, "reply"), 4000);
    if(!reply) return [];
    var nodeId = safeJudgeId(ownGet(node, "id")) || safeJudgeId(ownGet(node, "refId"));
    if(!nodeId) return [];
    var actors = normalizeNodeActors(node);
    var matchedActors = [];
    for(var i = 0; i < actors.length; i++){
      var a = actors[i];
      if(reply.indexOf(a.name) >= 0 || (a.id && reply.indexOf(a.id) >= 0)) matchedActors.push(a);
    }
    var keywords = nodeKeywordsForJudge(node, actors);
    var keywordHit = false;
    for(var k = 0; k < keywords.length; k++){
      if(keywords[k] && reply.indexOf(keywords[k]) >= 0){ keywordHit = true; break; }
    }
    if(!matchedActors.length && !keywordHit) return [];

    /* 明确死亡结果：排除「没死/活着/安然无恙」等否定与幸免表述。 */
    var deathRe = /(被杀|杀死|杀掉|杀了|遇害|身亡|死亡|断气|咽气|丧命|毙命|阵亡|死了)/;
    var aliveRe = /(没死|未死|死不了|活着|生还|安然无恙|平安无事|逃过一劫)/;
    if(deathRe.test(reply) && !aliveRe.test(reply) && matchedActors.length){
      var actor = matchedActors[0];
      return [{
        kind: "actor_dead",
        refId: actor.id,
        label: safeLabel(actor.name + "死亡", MAX_JUDGE_LABEL) || "关键角色死亡",
        eventIds: [nodeId]
      }];
    }

    var avoidRe = /(避开|绕开|绕道|绕路|改道|不走|没去|没上|没进|未去|未上|未进|另寻安顿|另寻去处|另找地方|另觅住处|转向别处|逃过|躲过|幸免|逃过一劫|平安无事|安然无事|安然无恙|无事|无恙|没死|活着)/;
    if(!avoidRe.test(reply)) return [];
    /* 只是警告/劝阻/尚未行动：出现劝告词且没有完成/结果词时不触发。 */
    var adviceRe = /(小心|当心|提防|警告|提醒|最好|应该|应当|务必|建议|千万|别去|不要去|不可去)/;
    var resultRe = /(已|已经|果然|最终|结果|另寻|另找|另觅|安然|无恙|活着|没死|无事|逃过|幸免|躲过|平安|转向)/;
    if(adviceRe.test(reply) && !resultRe.test(reply)) return [];
    var title = safeRippleText(ownGet(node, "title") || ownGet(node, "label") || ownGet(node, "name"), 60);
    return [{
      kind: "event_prevented",
      refId: nodeId,
      label: safeLabel((title ? title + "被阻止" : "关键事件被阻止"), MAX_JUDGE_LABEL),
      eventIds: [nodeId]
    }];
  }catch(e){
    return [];
  }
}

var api = {
  MODES: MODES,
  STATES: STATES,
  BREAK_KINDS: BREAK_KINDS,
  ensureState: ensureState,
  setMode: setMode,
  recordBreak: recordBreak,
  propagateInvalidation: propagateInvalidation,
  computeInvalidated: computeInvalidated,
  computeInvalidatedBounded: computeInvalidatedBounded,
  normalizeBoundOpts: normalizeBoundOpts,
  DEFAULT_MAX_DEPTH: DEFAULT_MAX_DEPTH,
  DEFAULT_MAX_INVALIDATED: DEFAULT_MAX_INVALIDATED,
  canAdvanceEvent: canAdvanceEvent,
  eventStatus: eventStatus,
  buildBranchPrompt: buildBranchPrompt,
  branchSummary: branchSummary,
  toBadge: toBadge,
  buildRippleBrief: buildRippleBrief,
  buildRippleMessages: buildRippleMessages,
  parseRippleReply: parseRippleReply,
  fallbackRipple: fallbackRipple,
  buildBreakJudgeMessages: buildBreakJudgeMessages,
  parseBreakJudgeReply: parseBreakJudgeReply,
  parseJudgeActions: parseJudgeActions,
  ruleBreakFallback: ruleBreakFallback
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(root) root.RP_PLOTBRANCH = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
