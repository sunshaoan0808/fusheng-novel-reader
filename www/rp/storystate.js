/* RP_STORYSTATE — WorldState / 幂等提交 / 乐观锁纯模块（P1-2）
 *
 * 职责：
 *   1. create / normalizeState / validateState：最小 WorldState 模型（snake_case 输出，
 *      读取兼容 snake/camel），深拷贝、去危险键、不修改入参；
 *   2. commitProposal：纯函数，按 turn_id 幂等、state_version 乐观锁校验 delta 白名单并合并；
 *   3. snapshot / restore：可恢复独立快照；
 *   4. load / save / keyOf / storageKey：localStorage 会话隔离存取（全部 try/catch）。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；不写死具体作品/人物。
 * 判定顺序（commitProposal）：state 校验 → proposal 基础格式（turnId/baseVersion）→
 *   turn_id 幂等命中 → baseVersion 乐观锁 → proposedDelta 白名单与类型校验 →
 *   eventEvidence 格式校验 → 合并提交。重复提交先于版本冲突返回 duplicate。
 */
(function(root){
"use strict";

var VERSION = 1;
var STORAGE_PREFIX = "nd_storystate_";
var MODEL_VERSION = 1;
var APPLIED_MAX = 100;
var TURN_LOG_MAX = 50;
var TEXT_MAX = 2000;
var MAX_DEPTH = 40;

var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

var STATE_ALIASES = {
  v: ["v"],
  story_id: ["story_id", "storyId"],
  story_version: ["story_version", "storyVersion"],
  session_id: ["session_id", "sessionId"],
  state_version: ["state_version", "stateVersion"],
  chapter_id: ["chapter_id", "chapterId"],
  scene_id: ["scene_id", "sceneId"],
  time: ["time"],
  location: ["location"],
  inventory: ["inventory"],
  character_states: ["character_states", "characterStates"],
  completed_events: ["completed_events", "completedEvents"],
  established_facts: ["established_facts", "establishedFacts"],
  anchors_completed: ["anchors_completed", "anchorsCompleted"],
  player_contributions: ["player_contributions", "playerContributions"],
  relationships: ["relationships"],
  flags: ["flags"],
  applied_turn_ids: ["applied_turn_ids", "appliedTurnIds"],
  turn_log: ["turn_log", "turnLog"],
  checkpoint_id: ["checkpoint_id", "checkpointId"],
  updated_at: ["updated_at", "updatedAt"]
};

var DELTA_ALIASES = {
  chapterId: "chapter_id",
  chapter_id: "chapter_id",
  sceneId: "scene_id",
  scene_id: "scene_id",
  time: "time",
  location: "location",
  addItems: "add_items",
  add_items: "add_items",
  completedEvents: "completed_events",
  completed_events: "completed_events",
  establishedFacts: "established_facts",
  established_facts: "established_facts",
  anchorsCompleted: "anchors_completed",
  anchors_completed: "anchors_completed",
  playerContributions: "player_contributions",
  player_contributions: "player_contributions",
  relationships: "relationships",
  characterStates: "character_states",
  character_states: "character_states",
  flags: "flags",
  checkpointId: "checkpoint_id",
  checkpoint_id: "checkpoint_id"
};

var DELTA_STRING_FIELDS = {
  chapter_id: 1,
  scene_id: 1,
  time: 1,
  location: 1,
  checkpoint_id: 1
};

var DELTA_LIST_FIELDS = {
  add_items: 1,
  completed_events: 1,
  established_facts: 1,
  anchors_completed: 1,
  player_contributions: 1
};

var DELTA_MAP_FIELDS = {
  relationships: 1,
  character_states: 1,
  flags: 1
};

var KNOWN_STATE_KEYS = (function(){
  var m = Object.create(null);
  var names = Object.keys(STATE_ALIASES);
  for(var i = 0; i < names.length; i++){
    var arr = STATE_ALIASES[names[i]];
    for(var j = 0; j < arr.length; j++) m[arr[j]] = 1;
  }
  return m;
})();

/* ---------- 通用工具 ---------- */
function hasOwn(o, k){
  try { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  catch(e){ return false; }
}
function getOwn(o, k){
  try { return hasOwn(o, k) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  return !!v && typeof v === "object" && !Array.isArray(v);
}
function protoOf(v){
  try { return Object.getPrototypeOf(v); }
  catch(e){ return null; }
}
function isPlain(v){
  if(!isObj(v)) return false;
  var p = protoOf(v);
  if(p === null) return true;
  try { return protoOf(p) === null; }
  catch(e){ return false; }
}
function safeSet(o, k, v){
  if(typeof k !== "string" || !k || DANGEROUS[k]) return false;
  try { o[k] = v; return true; }
  catch(e){ return false; }
}
function textOf(v){
  if(v === null || v === undefined) return "";
  if(typeof v === "string") return v;
  if(typeof v === "number") return isFinite(v) ? String(v) : "";
  if(typeof v === "boolean") return v ? "true" : "false";
  return "";
}
function isNonNegInt(v){
  return typeof v === "number" && isFinite(v) && Math.floor(v) === v && v >= 0;
}
function intOr(v, def){
  return isNonNegInt(v) ? v : def;
}
function nonNegNumOr(v, def){
  return (typeof v === "number" && isFinite(v) && v >= 0) ? v : def;
}
function mkError(code, path, message){
  return { code: code, path: path, message: message };
}
function readField(obj, keys){
  if(!isObj(obj)) return { present: false, value: undefined };
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(hasOwn(obj, k)){
      var v = getOwn(obj, k);
      if(v !== undefined) return { present: true, value: v };
    }
  }
  return { present: false, value: undefined };
}
function pick(obj, keys){
  return readField(obj, keys).value;
}

/* 深拷贝：剔除危险键、不支持类型与环；返回 undefined 表示该值不可用。 */
function cloneData(v, depth, stack){
  if(v === null) return null;
  var t = typeof v;
  if(t === "string" || t === "boolean") return v;
  if(t === "number") return isFinite(v) ? v : undefined;
  if(t === "undefined" || t === "function" || t === "symbol" || t === "bigint") return undefined;
  var d = depth || 0;
  if(d > MAX_DEPTH) return undefined;
  var st = stack || [];
  if(st.indexOf(v) >= 0) return undefined;
  st.push(v);
  var out;
  if(Array.isArray(v)){
    out = [];
    var len = 0;
    try { len = v.length; } catch(e){ len = 0; }
    for(var i = 0; i < len; i++){
      if(!hasOwn(v, i)) continue;
      var av;
      try { av = v[i]; } catch(e){ continue; }
      var cv = cloneData(av, d + 1, st);
      if(cv !== undefined) out.push(cv);
    }
  } else if(isObj(v)){
    out = {};
    var keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    for(var j = 0; j < keys.length; j++){
      var k = keys[j];
      if(DANGEROUS[k]) continue;
      var val;
      try { val = v[k]; } catch(e){ continue; }
      var cval = cloneData(val, d + 1, st);
      if(cval !== undefined) safeSet(out, k, cval);
    }
  } else {
    st.pop();
    return undefined;
  }
  st.pop();
  return out;
}
function cloneState(state){
  var c = cloneData(state);
  return isObj(c) ? c : {};
}
function isSparseArray(arr){
  if(!Array.isArray(arr)) return false;
  var len;
  try { len = arr.length; } catch(e){ return true; }
  for(var i = 0; i < len; i++){
    if(!hasOwn(arr, i)) return true;
  }
  return false;
}

/* 稳定值键：用于去重（对象键排序，不依赖原键序）。 */
function valueKey(v, depth, stack){
  if(v === null) return "null";
  var t = typeof v;
  if(t === "string") return "s:" + v;
  if(t === "number") return "n:" + (isFinite(v) ? String(v) : "NaN");
  if(t === "boolean") return "b:" + (v ? "1" : "0");
  if(t === "undefined") return "u";
  var d = depth || 0;
  if(d > MAX_DEPTH) return "deep";
  var st = stack || [];
  if(st.indexOf(v) >= 0) return "cycle";
  st.push(v);
  var out;
  if(Array.isArray(v)){
    var parts = [];
    for(var i = 0; i < v.length; i++) parts.push(valueKey(v[i], d + 1, st));
    out = "a:[" + parts.join(",") + "]";
  } else if(isObj(v)){
    var keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    var safeKeys = [];
    for(var j = 0; j < keys.length; j++){
      if(!DANGEROUS[keys[j]]) safeKeys.push(keys[j]);
    }
    safeKeys.sort();
    var bits = [];
    for(var m = 0; m < safeKeys.length; m++){
      var k = safeKeys[m];
      bits.push(JSON.stringify(k) + ":" + valueKey(getOwn(v, k), d + 1, st));
    }
    out = "o:{" + bits.join(",") + "}";
  } else {
    out = "?";
  }
  st.pop();
  return out;
}
function mergeUnique(existing, incoming){
  var out = [], seen = Object.create(null);
  function add(v){
    if(v === undefined) return;
    var c = cloneData(v, 0, []);
    if(c === undefined) return;
    var key = valueKey(c, 0, []);
    if(hasOwn(seen, key)) return;
    seen[key] = 1;
    out.push(c);
  }
  if(Array.isArray(existing)){
    for(var i = 0; i < existing.length; i++){
      if(hasOwn(existing, i)) add(existing[i]);
    }
  }
  if(Array.isArray(incoming)){
    for(var j = 0; j < incoming.length; j++){
      if(hasOwn(incoming, j)) add(incoming[j]);
    }
  }
  return out;
}
function cloneMap(raw){
  var out = {};
  if(!isObj(raw)) return out;
  var keys;
  try { keys = Object.keys(raw); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k] || !k) continue;
    var v;
    try { v = raw[k]; } catch(e){ continue; }
    var cv = cloneData(v, 0, []);
    if(cv !== undefined) safeSet(out, k, cv);
  }
  return out;
}
function normalizeTurnIds(raw){
  var out = [], seen = Object.create(null);
  if(!Array.isArray(raw)) return out;
  for(var i = 0; i < raw.length; i++){
    if(!hasOwn(raw, i)) continue;
    var v;
    try { v = raw[i]; } catch(e){ continue; }
    var s = textOf(v).trim();
    if(!s || hasOwn(seen, s)) continue;
    seen[s] = 1;
    out.push(s);
  }
  if(out.length > APPLIED_MAX) out = out.slice(-APPLIED_MAX);
  return out;
}
function normalizeTurnLog(raw){
  var out = [];
  if(!Array.isArray(raw)) return out;
  for(var i = 0; i < raw.length; i++){
    if(!hasOwn(raw, i)) continue;
    var it;
    try { it = raw[i]; } catch(e){ continue; }
    if(!isObj(it)) continue;
    var tid = textOf(pick(it, ["turn_id", "turnId"])).trim();
    var version = intOr(pick(it, ["version"]), 0);
    var text = textOf(pick(it, ["text"]));
    if(text.length > TEXT_MAX) text = text.slice(0, TEXT_MAX);
    var evRaw = pick(it, ["event_evidence", "eventEvidence"]);
    var ev = Array.isArray(evRaw) ? cloneData(evRaw, 0, []) : [];
    if(!Array.isArray(ev)) ev = [];
    var dkRaw = pick(it, ["delta_keys", "deltaKeys"]);
    var dk = [];
    if(Array.isArray(dkRaw)){
      var dkSeen = Object.create(null);
      for(var d = 0; d < dkRaw.length; d++){
        if(!hasOwn(dkRaw, d)) continue;
        var ks = textOf(dkRaw[d]);
        if(!ks || hasOwn(dkSeen, ks)) continue;
        dkSeen[ks] = 1;
        dk.push(ks);
      }
    }
    out.push({
      turn_id: tid,
      version: version,
      text: text,
      event_evidence: ev,
      delta_keys: dk
    });
  }
  if(out.length > TURN_LOG_MAX) out = out.slice(-TURN_LOG_MAX);
  return out;
}

/* ---------- normalize / validate ---------- */
function normalizeState(raw){
  var src = isObj(raw) ? raw : {};
  var out = {};
  out.v = MODEL_VERSION;
  out.story_id = textOf(pick(src, STATE_ALIASES.story_id));
  out.story_version = intOr(pick(src, STATE_ALIASES.story_version), 1);
  out.session_id = textOf(pick(src, STATE_ALIASES.session_id));
  out.state_version = intOr(pick(src, STATE_ALIASES.state_version), 0);
  out.chapter_id = textOf(pick(src, STATE_ALIASES.chapter_id));
  out.scene_id = textOf(pick(src, STATE_ALIASES.scene_id));
  out.time = textOf(pick(src, STATE_ALIASES.time));
  out.location = textOf(pick(src, STATE_ALIASES.location));
  var inv = pick(src, STATE_ALIASES.inventory);
  out.inventory = mergeUnique([], Array.isArray(inv) ? inv : []);
  out.character_states = cloneMap(pick(src, STATE_ALIASES.character_states));
  var ce = pick(src, STATE_ALIASES.completed_events);
  out.completed_events = mergeUnique([], Array.isArray(ce) ? ce : []);
  var ef = pick(src, STATE_ALIASES.established_facts);
  out.established_facts = mergeUnique([], Array.isArray(ef) ? ef : []);
  var ac = pick(src, STATE_ALIASES.anchors_completed);
  out.anchors_completed = mergeUnique([], Array.isArray(ac) ? ac : []);
  var pc = pick(src, STATE_ALIASES.player_contributions);
  out.player_contributions = mergeUnique([], Array.isArray(pc) ? pc : []);
  out.relationships = cloneMap(pick(src, STATE_ALIASES.relationships));
  out.flags = cloneMap(pick(src, STATE_ALIASES.flags));
  out.applied_turn_ids = normalizeTurnIds(pick(src, STATE_ALIASES.applied_turn_ids));
  out.turn_log = normalizeTurnLog(pick(src, STATE_ALIASES.turn_log));
  out.checkpoint_id = textOf(pick(src, STATE_ALIASES.checkpoint_id));
  out.updated_at = nonNegNumOr(pick(src, STATE_ALIASES.updated_at), 0);

  var keys;
  try { keys = Object.keys(src); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k] || KNOWN_STATE_KEYS[k] || hasOwn(out, k)) continue;
    var v;
    try { v = src[k]; } catch(e){ continue; }
    var cv = cloneData(v, 0, []);
    if(cv !== undefined) safeSet(out, k, cv);
  }
  return out;
}

function scanDangerous(v, path, errors, stack, depth){
  if(!v || typeof v !== "object" || depth > MAX_DEPTH) return;
  if(stack.indexOf(v) >= 0){
    errors.push(mkError("invalid_value", path, "cyclic value is not allowed"));
    return;
  }
  stack.push(v);
  if(Array.isArray(v)){
    var len = 0;
    try { len = v.length; } catch(e){ len = 0; }
    for(var i = 0; i < len; i++){
      if(!hasOwn(v, i)) continue;
      scanDangerous(getOwn(v, i), path + "[" + i + "]", errors, stack, depth + 1);
    }
  } else {
    var keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    for(var j = 0; j < keys.length; j++){
      var k = keys[j];
      if(DANGEROUS[k]){
        errors.push(mkError("dangerous_key", path ? path + "." + k : k,
          "dangerous key is not allowed"));
        continue;
      }
      scanDangerous(getOwn(v, k), path ? path + "." + k : k, errors, stack, depth + 1);
    }
  }
  stack.pop();
}

function validateState(state){
  var errors = [];
  try {
    if(!isObj(state)){
      return { ok: false, errors: [mkError("invalid_type", "", "state must be an object")] };
    }
    scanDangerous(state, "", errors, [], 0);

    function checkString(canon){
      var r = readField(state, STATE_ALIASES[canon]);
      if(!r.present){
        errors.push(mkError("missing_field", canon, canon + " is required"));
        return;
      }
      if(typeof r.value !== "string"){
        errors.push(mkError("invalid_type", canon, canon + " must be a string"));
      }
    }
    function checkNonNegInt(canon, required){
      var r = readField(state, STATE_ALIASES[canon]);
      if(!r.present){
        if(required) errors.push(mkError("missing_field", canon, canon + " is required"));
        return;
      }
      if(!isNonNegInt(r.value)){
        errors.push(mkError("invalid_type", canon, canon + " must be a non-negative integer"));
      }
    }
    function checkNonNegNum(canon){
      var r = readField(state, STATE_ALIASES[canon]);
      if(!r.present){
        errors.push(mkError("missing_field", canon, canon + " is required"));
        return;
      }
      if(!(typeof r.value === "number" && isFinite(r.value) && r.value >= 0)){
        errors.push(mkError("invalid_type", canon, canon + " must be a non-negative number"));
      }
    }
    function checkArray(canon){
      var r = readField(state, STATE_ALIASES[canon]);
      if(!r.present){
        errors.push(mkError("missing_field", canon, canon + " is required"));
        return null;
      }
      if(!Array.isArray(r.value)){
        errors.push(mkError("invalid_type", canon, canon + " must be an array"));
        return null;
      }
      if(isSparseArray(r.value)){
        errors.push(mkError("invalid_value", canon, canon + " must not contain holes"));
      }
      return r.value;
    }
    function checkMap(canon){
      var r = readField(state, STATE_ALIASES[canon]);
      if(!r.present){
        errors.push(mkError("missing_field", canon, canon + " is required"));
        return;
      }
      if(!isPlain(r.value)){
        errors.push(mkError("invalid_type", canon, canon + " must be an object"));
      }
    }

    var vr = readField(state, STATE_ALIASES.v);
    if(!vr.present) errors.push(mkError("missing_field", "v", "v is required"));
    else if(vr.value !== MODEL_VERSION){
      errors.push(mkError("invalid_value", "v", "v must be " + MODEL_VERSION));
    }
    checkString("story_id");
    checkNonNegInt("story_version", true);
    checkString("session_id");
    checkNonNegInt("state_version", true);
    checkString("chapter_id");
    checkString("scene_id");
    checkString("time");
    checkString("location");
    checkArray("inventory");
    checkMap("character_states");
    checkArray("completed_events");
    checkArray("established_facts");
    checkArray("anchors_completed");
    checkArray("player_contributions");
    checkMap("relationships");
    checkMap("flags");

    var applied = checkArray("applied_turn_ids");
    if(applied){
      for(var a = 0; a < applied.length; a++){
        if(!hasOwn(applied, a)) continue;
        var id = getOwn(applied, a);
        if(typeof id !== "string" || !id.trim()){
          errors.push(mkError("invalid_type", "applied_turn_ids[" + a + "]",
            "turn id must be a non-empty string"));
        }
      }
    }

    var log = checkArray("turn_log");
    if(log){
      for(var l = 0; l < log.length; l++){
        if(!hasOwn(log, l)) continue;
        var entry = getOwn(log, l);
        var ep = "turn_log[" + l + "]";
        if(!isPlain(entry)){
          errors.push(mkError("invalid_type", ep, "turn_log entry must be an object"));
          continue;
        }
        var tid = readField(entry, ["turn_id", "turnId"]);
        if(!tid.present || typeof tid.value !== "string" || !tid.value.trim()){
          errors.push(mkError("invalid_type", ep + ".turn_id", "turn_id must be a non-empty string"));
        }
        var ever = readField(entry, ["version"]);
        if(!ever.present || !isNonNegInt(ever.value)){
          errors.push(mkError("invalid_type", ep + ".version", "version must be a non-negative integer"));
        }
        var etxt = readField(entry, ["text"]);
        if(!etxt.present || typeof etxt.value !== "string" || etxt.value.length > TEXT_MAX){
          errors.push(mkError("invalid_type", ep + ".text", "text must be a string up to " + TEXT_MAX + " chars"));
        }
        var eev = readField(entry, ["event_evidence", "eventEvidence"]);
        if(!eev.present || !Array.isArray(eev.value)){
          errors.push(mkError("invalid_type", ep + ".event_evidence", "event_evidence must be an array"));
        }
        var edk = readField(entry, ["delta_keys", "deltaKeys"]);
        if(!edk.present || !Array.isArray(edk.value)){
          errors.push(mkError("invalid_type", ep + ".delta_keys", "delta_keys must be an array"));
        }
      }
    }

    checkString("checkpoint_id");
    checkNonNegNum("updated_at");
  } catch(e){
    errors.push(mkError("internal_error", "", "state validation failed"));
  }
  return { ok: errors.length === 0, errors: errors };
}

/* ---------- 提交：delta / evidence 校验 ---------- */
function checkSafeValue(v, path, errors, stack, depth){
  if(v === null || typeof v === "string" || typeof v === "boolean") return true;
  if(typeof v === "number"){
    if(!isFinite(v)){
      errors.push(mkError("invalid_value", path, "number must be finite"));
      return false;
    }
    return true;
  }
  if(v === undefined || typeof v === "function" || typeof v === "symbol" || typeof v === "bigint"){
    errors.push(mkError("invalid_type", path, "unsupported value type"));
    return false;
  }
  var d = depth || 0;
  if(d > MAX_DEPTH){
    errors.push(mkError("invalid_value", path, "value nesting too deep"));
    return false;
  }
  var st = stack || [];
  if(st.indexOf(v) >= 0){
    errors.push(mkError("invalid_value", path, "cyclic value is not allowed"));
    return false;
  }
  st.push(v);
  var ok = true;
  if(Array.isArray(v)){
    if(isSparseArray(v)){
      errors.push(mkError("invalid_value", path, "array must not contain holes"));
      ok = false;
    }
    var len = 0;
    try { len = v.length; } catch(e){ len = 0; }
    for(var i = 0; i < len; i++){
      if(!hasOwn(v, i)) continue;
      if(!checkSafeValue(getOwn(v, i), path + "[" + i + "]", errors, st, d + 1)) ok = false;
    }
  } else if(isPlain(v)){
    var keys;
    try { keys = Object.keys(v); } catch(e){ keys = []; }
    if(!keys.length){
      errors.push(mkError("invalid_value", path, "object must not be empty"));
      ok = false;
    }
    for(var j = 0; j < keys.length; j++){
      var k = keys[j];
      if(DANGEROUS[k]){
        errors.push(mkError("invalid_value", path + "." + k, "dangerous key is not allowed"));
        ok = false;
        continue;
      }
      if(!checkSafeValue(getOwn(v, k), path + "." + k, errors, st, d + 1)) ok = false;
    }
  } else {
    errors.push(mkError("invalid_type", path, "unsupported value type"));
    ok = false;
  }
  st.pop();
  return ok;
}

function checkListValue(v, path, errors, stack, depth){
  if(typeof v === "string"){
    if(!v.trim()){
      errors.push(mkError("invalid_value", path, "string value must not be empty"));
      return false;
    }
    return true;
  }
  if(isPlain(v)) return checkSafeValue(v, path, errors, stack, depth);
  errors.push(mkError("invalid_type", path, "list value must be a non-empty string or object"));
  return false;
}

function validateDelta(raw){
  var errors = [];
  if(!isPlain(raw)){
    return {
      ok: false,
      errors: [mkError("invalid_delta", "proposedDelta", "proposedDelta must be an object")]
    };
  }
  var canonical = {};
  var keysOut = [];
  var seenCanon = Object.create(null);
  var rawKeys;
  try { rawKeys = Object.keys(raw); } catch(e){ rawKeys = []; }
  for(var i = 0; i < rawKeys.length; i++){
    var key = rawKeys[i];
    if(DANGEROUS[key]){
      errors.push(mkError("invalid_delta", key, "dangerous key is not allowed"));
      continue;
    }
    if(!hasOwn(DELTA_ALIASES, key)){
      errors.push(mkError("invalid_delta", key, "unknown delta field"));
      continue;
    }
    var canon = DELTA_ALIASES[key];
    if(hasOwn(seenCanon, canon)){
      errors.push(mkError("invalid_delta", key, "duplicate delta field alias"));
      continue;
    }
    seenCanon[canon] = 1;
    var val;
    try { val = raw[key]; } catch(e){
      errors.push(mkError("invalid_delta", key, "cannot read delta field"));
      continue;
    }
    var before = errors.length;
    if(hasOwn(DELTA_STRING_FIELDS, canon)){
      if(typeof val !== "string"){
        errors.push(mkError("invalid_delta", key, canon + " must be a string"));
      } else {
        safeSet(canonical, canon, val);
      }
    } else if(hasOwn(DELTA_LIST_FIELDS, canon)){
      if(!Array.isArray(val)){
        errors.push(mkError("invalid_delta", key, canon + " must be an array"));
      } else if(isSparseArray(val)){
        errors.push(mkError("invalid_delta", key, canon + " must not contain holes"));
      } else {
        var listOk = true;
        for(var li = 0; li < val.length; li++){
          if(!hasOwn(val, li)){ listOk = false; continue; }
          if(!checkListValue(getOwn(val, li), key + "[" + li + "]", errors, [], 0)){
            listOk = false;
          }
        }
        if(listOk && errors.length === before){
          safeSet(canonical, canon, cloneData(val, 0, []));
        }
      }
    } else if(hasOwn(DELTA_MAP_FIELDS, canon)){
      if(!isPlain(val)){
        errors.push(mkError("invalid_delta", key, canon + " must be an object"));
      } else {
        var mapOut = {};
        var mapKeys;
        try { mapKeys = Object.keys(val); } catch(e){ mapKeys = []; }
        var mapOk = true;
        for(var mi = 0; mi < mapKeys.length; mi++){
          var mk = mapKeys[mi];
          if(DANGEROUS[mk]){
            errors.push(mkError("invalid_delta", key + "." + mk, "dangerous key is not allowed"));
            mapOk = false;
            continue;
          }
          if(typeof mk !== "string" || !mk.trim()){
            errors.push(mkError("invalid_delta", key, "map key must be a non-empty string"));
            mapOk = false;
            continue;
          }
          var mv;
          try { mv = val[mk]; } catch(e){
            errors.push(mkError("invalid_delta", key + "." + mk, "cannot read map value"));
            mapOk = false;
            continue;
          }
          if(!checkSafeValue(mv, key + "." + mk, errors, [], 0)){
            mapOk = false;
            continue;
          }
          var cmv = cloneData(mv, 0, []);
          if(cmv === undefined){
            errors.push(mkError("invalid_delta", key + "." + mk, "invalid map value"));
            mapOk = false;
            continue;
          }
          safeSet(mapOut, mk, cmv);
        }
        if(mapOk && errors.length === before){
          safeSet(canonical, canon, mapOut);
        }
      }
    }
    if(errors.length === before) keysOut.push(canon);
  }
  if(errors.length){
    return { ok: false, errors: errors };
  }
  return { ok: true, delta: canonical, keys: keysOut };
}

function validateEvidence(raw){
  var evidence = [];
  var errors = [];
  if(raw === undefined || raw === null) return { ok: true, evidence: evidence };
  if(!Array.isArray(raw)){
    return {
      ok: false,
      errors: [mkError("invalid_proposal", "eventEvidence", "eventEvidence must be an array")]
    };
  }
  if(isSparseArray(raw)){
    return {
      ok: false,
      errors: [mkError("invalid_proposal", "eventEvidence", "eventEvidence must not contain holes")]
    };
  }
  for(var i = 0; i < raw.length; i++){
    if(!hasOwn(raw, i)) continue;
    var it;
    try { it = raw[i]; } catch(e){
      errors.push(mkError("invalid_proposal", "eventEvidence[" + i + "]", "cannot read evidence"));
      continue;
    }
    if(typeof it === "string"){
      if(!it.trim()){
        errors.push(mkError("invalid_proposal", "eventEvidence[" + i + "]", "evidence string must not be empty"));
        continue;
      }
      evidence.push(it);
    } else if(isPlain(it)){
      if(!checkSafeValue(it, "eventEvidence[" + i + "]", errors, [], 0)) continue;
      var ci = cloneData(it, 0, []);
      if(ci === undefined){
        errors.push(mkError("invalid_proposal", "eventEvidence[" + i + "]", "invalid evidence object"));
        continue;
      }
      evidence.push(ci);
    } else {
      errors.push(mkError("invalid_proposal", "eventEvidence[" + i + "]", "evidence entry must be a string or object"));
    }
  }
  if(errors.length) return { ok: false, errors: errors };
  return { ok: true, evidence: evidence };
}

/* ---------- 合并与提交 ---------- */
function deepMergeObj(base, patch){
  var out = cloneMap(base);
  if(!isPlain(patch)) return out;
  var keys;
  try { keys = Object.keys(patch); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k] || !k) continue;
    var pv = getOwn(patch, k);
    if(isPlain(getOwn(out, k)) && isPlain(pv)){
      safeSet(out, k, deepMergeObj(getOwn(out, k), pv));
    } else {
      var cv = cloneData(pv, 0, []);
      if(cv !== undefined) safeSet(out, k, cv);
    }
  }
  return out;
}
function mergeDeepMap(base, incoming){
  var out = cloneMap(base);
  if(!isPlain(incoming)) return out;
  var keys;
  try { keys = Object.keys(incoming); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k] || !k) continue;
    var iv = getOwn(incoming, k);
    if(isPlain(getOwn(out, k)) && isPlain(iv)){
      safeSet(out, k, deepMergeObj(getOwn(out, k), iv));
    } else {
      var cv = cloneData(iv, 0, []);
      if(cv !== undefined) safeSet(out, k, cv);
    }
  }
  return out;
}
function overwriteMap(base, incoming){
  var out = cloneMap(base);
  if(!isPlain(incoming)) return out;
  var keys;
  try { keys = Object.keys(incoming); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(DANGEROUS[k] || !k) continue;
    var cv = cloneData(getOwn(incoming, k), 0, []);
    if(cv !== undefined) safeSet(out, k, cv);
  }
  return out;
}
function applyDeltaToState(state, delta){
  if(hasOwn(delta, "chapter_id")) state.chapter_id = delta.chapter_id;
  if(hasOwn(delta, "scene_id")) state.scene_id = delta.scene_id;
  if(hasOwn(delta, "time")) state.time = delta.time;
  if(hasOwn(delta, "location")) state.location = delta.location;
  if(hasOwn(delta, "checkpoint_id")) state.checkpoint_id = delta.checkpoint_id;
  if(hasOwn(delta, "add_items")) state.inventory = mergeUnique(state.inventory, delta.add_items);
  if(hasOwn(delta, "completed_events")) state.completed_events = mergeUnique(state.completed_events, delta.completed_events);
  if(hasOwn(delta, "established_facts")) state.established_facts = mergeUnique(state.established_facts, delta.established_facts);
  if(hasOwn(delta, "anchors_completed")) state.anchors_completed = mergeUnique(state.anchors_completed, delta.anchors_completed);
  if(hasOwn(delta, "player_contributions")) state.player_contributions = mergeUnique(state.player_contributions, delta.player_contributions);
  if(hasOwn(delta, "relationships")) state.relationships = mergeDeepMap(state.relationships, delta.relationships);
  if(hasOwn(delta, "character_states")) state.character_states = mergeDeepMap(state.character_states, delta.character_states);
  if(hasOwn(delta, "flags")) state.flags = overwriteMap(state.flags, delta.flags);
}
function nextTimestamp(old){
  var now = Date.now();
  var prev = (typeof old === "number" && isFinite(old) && old >= 0) ? old : 0;
  return now > prev ? now : prev + 1;
}
function makeFailure(code, base, extra){
  var res = {
    ok: false,
    duplicate: false,
    code: code,
    state: cloneState(base),
    version: base.state_version
  };
  if(isObj(extra)){
    var keys = Object.keys(extra);
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(DANGEROUS[k]) continue;
      safeSet(res, k, extra[k]);
    }
  }
  return res;
}

function commitProposal(state, proposal){
  var validation;
  try {
    validation = validateState(state);
  } catch(e){
    validation = { ok: false, errors: [mkError("internal_error", "", "state validation failed")] };
  }
  if(!validation.ok){
    var invalidState = normalizeState(state);
    return {
      ok: false,
      duplicate: false,
      code: "invalid_state",
      state: invalidState,
      version: invalidState.state_version,
      errors: validation.errors
    };
  }
  var base = normalizeState(state);

  if(!isPlain(proposal)){
    return makeFailure("invalid_proposal", base, {
      errors: [mkError("invalid_proposal", "proposal", "proposal must be an object")]
    });
  }
  var turnField = readField(proposal, ["turnId", "turn_id"]);
  if(!turnField.present || typeof turnField.value !== "string" || !turnField.value.trim()){
    return makeFailure("invalid_proposal", base, {
      errors: [mkError("invalid_proposal", "turnId", "turnId must be a non-empty string")]
    });
  }
  var turnId = turnField.value.trim();
  var baseField = readField(proposal, ["baseVersion", "base_version"]);
  if(!baseField.present || typeof baseField.value !== "number"
    || !isFinite(baseField.value) || Math.floor(baseField.value) !== baseField.value){
    return makeFailure("invalid_proposal", base, {
      errors: [mkError("invalid_proposal", "baseVersion", "baseVersion must be an integer")]
    });
  }
  var baseVersion = baseField.value;
  var currentVersion = base.state_version;

  /* 幂等先于乐观锁：已提交过的 turn 重放（哪怕带旧 baseVersion）返回 duplicate。 */
  if(base.applied_turn_ids.indexOf(turnId) >= 0){
    var existingTurn = null;
    for(var ti = base.turn_log.length - 1; ti >= 0; ti--){
      var logged = base.turn_log[ti];
      if(logged && logged.turn_id === turnId){
        existingTurn = cloneData(logged, 0, []);
        break;
      }
    }
    var dup = {
      ok: true,
      duplicate: true,
      state: cloneState(base),
      version: currentVersion
    };
    if(existingTurn) dup.turn = existingTurn;
    return dup;
  }

  /* 乐观锁：baseVersion 必须是当前 state_version。 */
  if(baseVersion !== currentVersion){
    return makeFailure("version_conflict", base, { currentVersion: currentVersion });
  }

  var deltaField = readField(proposal, ["proposedDelta", "proposed_delta"]);
  var deltaCheck;
  try {
    deltaCheck = validateDelta(deltaField.present ? deltaField.value : undefined);
  } catch(e){
    deltaCheck = { ok: false, errors: [mkError("invalid_delta", "proposedDelta", "delta validation failed")] };
  }
  if(!deltaCheck.ok){
    return makeFailure("invalid_delta", base, { errors: deltaCheck.errors });
  }

  var textRaw = pick(proposal, ["text"]);
  var text = "";
  if(textRaw !== undefined && textRaw !== null){
    if(typeof textRaw !== "string"){
      return makeFailure("invalid_proposal", base, {
        errors: [mkError("invalid_proposal", "text", "text must be a string")]
      });
    }
    text = textRaw;
  }
  if(text.length > TEXT_MAX) text = text.slice(0, TEXT_MAX);

  var evidenceCheck;
  try {
    evidenceCheck = validateEvidence(pick(proposal, ["eventEvidence", "event_evidence"]));
  } catch(e){
    evidenceCheck = { ok: false, errors: [mkError("invalid_proposal", "eventEvidence", "evidence validation failed")] };
  }
  if(!evidenceCheck.ok){
    return makeFailure("invalid_proposal", base, { errors: evidenceCheck.errors });
  }

  var next = cloneState(base);
  applyDeltaToState(next, deltaCheck.delta);

  var newVersion = currentVersion + 1;
  next.state_version = newVersion;
  next.applied_turn_ids = normalizeTurnIds(next.applied_turn_ids);
  next.applied_turn_ids.push(turnId);
  if(next.applied_turn_ids.length > APPLIED_MAX){
    next.applied_turn_ids = next.applied_turn_ids.slice(-APPLIED_MAX);
  }

  var entry = {
    turn_id: turnId,
    version: newVersion,
    text: text,
    event_evidence: evidenceCheck.evidence,
    delta_keys: deltaCheck.keys.slice()
  };
  next.turn_log = next.turn_log.concat([entry]);
  if(next.turn_log.length > TURN_LOG_MAX){
    next.turn_log = next.turn_log.slice(-TURN_LOG_MAX);
  }
  next.updated_at = nextTimestamp(next.updated_at);

  return {
    ok: true,
    duplicate: false,
    state: next,
    version: newVersion,
    turn: cloneData(entry, 0, [])
  };
}

/* ---------- 快照 / 恢复 ---------- */
function snapshot(state){
  try {
    var vr = validateState(state);
    if(!vr.ok) return null;
    return normalizeState(state);
  } catch(e){ return null; }
}

function restore(snap){
  try {
    var src = snap;
    if(typeof src === "string"){
      try { src = JSON.parse(src); } catch(e){ return null; }
    }
    var vr = validateState(src);
    if(!vr.ok) return null;
    return normalizeState(src);
  } catch(e){ return null; }
}

/* ---------- localStorage 存取（全部 try/catch） ---------- */
function getLS(){
  try {
    if(typeof localStorage !== "undefined" && localStorage) return localStorage;
  } catch(e){}
  try {
    if(root && root.localStorage) return root.localStorage;
  } catch(e){}
  return null;
}
function keyOf(sessionId){
  return STORAGE_PREFIX + textOf(sessionId);
}
function storageKey(sessionId){
  return keyOf(sessionId);
}
function load(sessionId){
  try {
    var id = textOf(sessionId);
    if(!id.trim()) return null;
    var ls = getLS();
    if(!ls || typeof ls.getItem !== "function") return null;
    var raw = ls.getItem(keyOf(id));
    if(typeof raw !== "string" || !raw) return null;
    var parsed;
    try { parsed = JSON.parse(raw); } catch(e){ return null; }
    var vr = validateState(parsed);
    if(!vr.ok) return null;
    return normalizeState(parsed);
  } catch(e){ return null; }
}
function save(state){
  try {
    var vr = validateState(state);
    if(!vr.ok) return null;
    var norm = normalizeState(state);
    var sid = textOf(norm.session_id);
    if(!sid.trim()) return null;
    var ls = getLS();
    if(!ls || typeof ls.setItem !== "function") return null;
    ls.setItem(keyOf(sid), JSON.stringify(norm));
    return norm;
  } catch(e){ return null; }
}

var api = {
  VERSION: VERSION,
  STORAGE_PREFIX: STORAGE_PREFIX,
  APPLIED_TURN_IDS_MAX: APPLIED_MAX,
  TURN_LOG_MAX: TURN_LOG_MAX,
  TEXT_MAX: TEXT_MAX,
  create: create,
  normalizeState: normalizeState,
  validateState: validateState,
  commitProposal: commitProposal,
  snapshot: snapshot,
  restore: restore,
  load: load,
  save: save,
  keyOf: keyOf,
  storageKey: storageKey
};

function create(opts){
  var src = isObj(opts) ? opts : {};
  var storyId = textOf(readField(src, ["storyId", "story_id"]).value);
  var svRaw = readField(src, ["storyVersion", "story_version"]).value;
  var sessionId = textOf(readField(src, ["sessionId", "session_id"]).value);
  var chapterId = textOf(readField(src, ["chapterId", "chapter_id"]).value);
  var sceneId = textOf(readField(src, ["sceneId", "scene_id"]).value);
  var checkpointId = textOf(readField(src, ["checkpointId", "checkpoint_id"]).value);
  return {
    v: MODEL_VERSION,
    story_id: storyId,
    story_version: intOr(svRaw, 1),
    session_id: sessionId,
    state_version: 0,
    chapter_id: chapterId,
    scene_id: sceneId,
    time: tField(src, "time"),
    location: tField(src, "location"),
    inventory: [],
    character_states: {},
    completed_events: [],
    established_facts: [],
    anchors_completed: [],
    player_contributions: [],
    relationships: {},
    flags: {},
    applied_turn_ids: [],
    turn_log: [],
    checkpoint_id: checkpointId,
    updated_at: 0
  };
}
function tField(src, key){
  var r = readField(src, [key]);
  return r.present ? textOf(r.value) : "";
}

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYSTATE = api;
if(root) root.RP_STORYSTATE = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
