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
      label: safeLabel(ownGet(ev, "label") || ownGet(ev, "title") || ownGet(ev, "name"), 60)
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

function propagateInvalidation(state, events){
  try {
    var st = copyState(state);
    var b = st.branch;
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

var api = {
  MODES: MODES,
  STATES: STATES,
  BREAK_KINDS: BREAK_KINDS,
  ensureState: ensureState,
  setMode: setMode,
  recordBreak: recordBreak,
  propagateInvalidation: propagateInvalidation,
  computeInvalidated: computeInvalidated,
  canAdvanceEvent: canAdvanceEvent,
  eventStatus: eventStatus,
  buildBranchPrompt: buildBranchPrompt,
  branchSummary: branchSummary,
  toBadge: toBadge
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(root) root.RP_PLOTBRANCH = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
