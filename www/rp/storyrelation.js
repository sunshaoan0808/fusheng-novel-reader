/* RP_STORYRELATION — Story 关系阶段规则纯模块（P1-11）
 *
 * 职责：
 *   1. STAGES / stageIndex / stageName：固定六阶段及索引解析；
 *   2. normalizeRecord / validateRecord：关系记录归一与校验（去危险键、不修改入参）；
 *   3. get / records：从 state.relationships 只读取得规范化记录；
 *   4. canTransition：默认仅允许前进一阶；跳级需 opts.allowSkip，后退需
 *      opts.allowRollback；前进与后退都必须带非空 evidence；
 *   5. transition：纯函数生成新记录，不修改原 record；
 *   6. applyToState：深拷贝 state 后写入新记录，不修改原 state；
 *   7. stageAtLeast / summary：只读阶段比较与摘要。
 *
 * 约定：
 *   - STAGES 顺序为 陌生人 → 普通同学 → 朋友 → 暧昧 → 确认心意 → 交往；
 *   - 未知阶段归一为空字符串（非法），stageIndex 返回 -1；
 *   - evidence 接受字符串或字符串数组，去空、去重、按出现顺序最多保留 20 条；
 *   - 同阶段返回 { ok:false, code:"no_change" }；
 *   - 跳级默认返回 { ok:false, code:"skip_not_allowed" }；
 *   - 后退默认返回 { ok:false, code:"rollback_not_allowed" }；
 *   - 未知 characterId 的 applyToState 从「陌生人」起步，仍受一阶/证据规则约束；
 *   - updated_at 仅在提供合法非负有限数字时保留，不隐式读取当前时间。
 *
 * 约束：零 DOM、零模型调用、零网络、零外部依赖、不执行动态代码；
 * 不写死具体作品/人物；不修改任何入参。
 */
(function(root){
"use strict";

var VERSION = 1;
var MAX_EVIDENCE = 20;
var MAX_DEPTH = 40;

var STAGES = ["陌生人", "普通同学", "朋友", "暧昧", "确认心意", "交往"];
if(Object.freeze) Object.freeze(STAGES);

var STAGE_INDEX = Object.create(null);
for(var si = 0; si < STAGES.length; si++) STAGE_INDEX[STAGES[si]] = si;

var DANGEROUS = Object.create(null);
DANGEROUS["__proto__"] = 1;
DANGEROUS["constructor"] = 1;
DANGEROUS["prototype"] = 1;

/* ---------- 通用安全工具 ---------- */
function hasOwn(o, k){
  try { return !!o && Object.prototype.hasOwnProperty.call(o, k); }
  catch(e){ return false; }
}
function getOwn(o, k){
  try { return hasOwn(o, k) ? o[k] : undefined; }
  catch(e){ return undefined; }
}
function isObj(v){
  try { return !!v && typeof v === "object" && !Array.isArray(v); }
  catch(e){ return false; }
}
function isNonNegNum(v){
  return typeof v === "number" && isFinite(v) && v >= 0;
}
function safeSet(o, k, v){
  if(typeof k !== "string" || !k || DANGEROUS[k]) return false;
  try { o[k] = v; return true; }
  catch(e){ return false; }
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
function mkError(code, path, message){
  return { code: code, path: path, message: message };
}

/* 深拷贝：剔除危险键、不支持类型与环；用于 applyToState 生成独立新 state。 */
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

function scanDangerous(v, path, errors, stack, depth){
  if(!v || typeof v !== "object") return;
  if(depth > MAX_DEPTH){
    errors.push(mkError("invalid_record", path || "record", "value nesting too deep"));
    return;
  }
  if(stack.indexOf(v) >= 0){
    errors.push(mkError("invalid_record", path || "record", "cyclic value is not allowed"));
    return;
  }
  stack.push(v);
  var keys;
  try { keys = Object.keys(v); } catch(e){ keys = []; }
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    var p = path ? path + "." + k : k;
    if(DANGEROUS[k]){
      errors.push(mkError("dangerous_key", p, "dangerous key is not allowed"));
      continue;
    }
    var val;
    try { val = v[k]; } catch(e){
      errors.push(mkError("invalid_record", p, "cannot read value"));
      continue;
    }
    scanDangerous(val, p, errors, stack, depth + 1);
  }
  stack.pop();
}

/* ---------- 阶段解析 ---------- */
function stageIndex(nameOrIndex){
  if(typeof nameOrIndex === "number"){
    if(isFinite(nameOrIndex) && Math.floor(nameOrIndex) === nameOrIndex
      && nameOrIndex >= 0 && nameOrIndex < STAGES.length){
      return nameOrIndex;
    }
    return -1;
  }
  if(typeof nameOrIndex === "string"){
    var s = nameOrIndex.trim();
    if(s && hasOwn(STAGE_INDEX, s)) return STAGE_INDEX[s];
  }
  return -1;
}

function stageName(i){
  var idx = stageIndex(i);
  return idx >= 0 ? STAGES[idx] : "";
}

/* ---------- evidence / record 归一与校验 ---------- */
function normalizeEvidence(v, max){
  var limit = (typeof max === "number" && isFinite(max) && max >= 0)
    ? Math.floor(max) : MAX_EVIDENCE;
  var out = [];
  if(limit <= 0) return out;
  var input;
  if(typeof v === "string"){
    input = [v];
  } else if(Array.isArray(v)){
    input = v;
  } else {
    return out;
  }
  var seen = Object.create(null);
  var len = 0;
  try { len = input.length; } catch(e){ return out; }
  for(var i = 0; i < len && out.length < limit; i++){
    var x;
    try { x = input[i]; } catch(e){ continue; }
    if(typeof x !== "string") continue;
    var s = x.trim();
    if(!s) continue;
    if(seen[s]) continue;
    seen[s] = 1;
    out.push(s);
  }
  return out;
}

function normalizeRecord(raw){
  var out = { stage: "", evidence: [] };
  if(!isObj(raw)) return out;
  var stageRaw = readField(raw, ["stage"]);
  var idx = stageIndex(stageRaw.value);
  if(idx >= 0) out.stage = STAGES[idx];
  out.evidence = normalizeEvidence(readField(raw, ["evidence"]).value, MAX_EVIDENCE);
  var up = readField(raw, ["updated_at", "updatedAt"]);
  if(isNonNegNum(up.value)) out.updated_at = up.value;
  return out;
}

function validateRecord(raw){
  var errors = [];
  try {
    if(!isObj(raw)){
      errors.push(mkError("invalid_record", "record", "record must be an object"));
      return { ok: false, errors: errors };
    }
    scanDangerous(raw, "", errors, [], 0);

    var idx = stageIndex(readField(raw, ["stage"]).value);
    if(idx < 0){
      errors.push(mkError("invalid_stage", "stage", "stage must be one of STAGES or index 0-5"));
    }

    var ev = readField(raw, ["evidence"]);
    if(!ev.present){
      errors.push(mkError("invalid_evidence", "evidence", "evidence is required"));
    } else if(!Array.isArray(ev.value)){
      errors.push(mkError("invalid_evidence", "evidence", "evidence must be an array of strings"));
    } else {
      var len = 0;
      try { len = ev.value.length; } catch(e){ len = 0; }
      var seen = Object.create(null);
      for(var i = 0; i < len; i++){
        var x;
        try { x = ev.value[i]; } catch(e){ x = undefined; }
        if(typeof x !== "string" || !x.trim()){
          errors.push(mkError("invalid_evidence", "evidence[" + i + "]",
            "evidence item must be a non-empty string"));
          continue;
        }
        var s = x.trim();
        if(seen[s]){
          errors.push(mkError("duplicate_evidence", "evidence[" + i + "]",
            "duplicate evidence"));
          continue;
        }
        seen[s] = 1;
      }
      if(len > MAX_EVIDENCE){
        errors.push(mkError("too_many_evidence", "evidence",
          "evidence exceeds max " + MAX_EVIDENCE));
      }
    }

    var up = readField(raw, ["updated_at", "updatedAt"]);
    if(up.present && !isNonNegNum(up.value)){
      errors.push(mkError("invalid_updated_at", "updated_at",
        "updated_at must be a non-negative finite number"));
    }
  } catch(e){
    errors.push(mkError("invalid_record", "record", "record cannot be read"));
  }
  return { ok: errors.length === 0, errors: errors };
}

/* ---------- state 读取 ---------- */
function relationshipsOf(state){
  if(!isObj(state)) return { key: "", value: null };
  var keys = ["relationships", "character_relationships", "characterRelationships"];
  for(var i = 0; i < keys.length; i++){
    var k = keys[i];
    if(hasOwn(state, k)){
      var v = getOwn(state, k);
      if(isObj(v)) return { key: k, value: v };
      if(v === undefined || v === null) continue;
      return { key: k, value: null };
    }
  }
  return { key: "relationships", value: null };
}

function get(state, characterId){
  try {
    if(!isObj(state)) return null;
    if(typeof characterId !== "string" || !characterId.trim()) return null;
    if(DANGEROUS[characterId]) return null;
    var rel = relationshipsOf(state).value;
    if(!rel || !hasOwn(rel, characterId)) return null;
    var raw = getOwn(rel, characterId);
    if(!isObj(raw)) return null;
    var rec = normalizeRecord(raw);
    if(stageIndex(rec.stage) < 0) return null;
    return rec;
  } catch(e){
    return null;
  }
}

function records(state){
  var out = {};
  try {
    var rel = relationshipsOf(state).value;
    if(!rel) return out;
    var keys;
    try { keys = Object.keys(rel); } catch(e){ keys = []; }
    for(var i = 0; i < keys.length; i++){
      var id = keys[i];
      if(typeof id !== "string" || !id || DANGEROUS[id]) continue;
      var rec = get(state, id);
      if(rec) safeSet(out, id, rec);
    }
  } catch(e){
    return out;
  }
  return out;
}

function stageAtLeast(state, characterId, stage){
  try {
    var target = stageIndex(stage);
    if(target < 0) return false;
    var rec = get(state, characterId);
    if(!rec) return false;
    var cur = stageIndex(rec.stage);
    return cur >= 0 && cur >= target;
  } catch(e){
    return false;
  }
}

/* ---------- 阶段迁移规则 ---------- */
function canTransition(from, to, evidence, opts){
  var fi = stageIndex(from);
  var ti = stageIndex(to);
  if(fi < 0 || ti < 0) return { ok: false, code: "unknown_stage" };
  var fromName = STAGES[fi];
  var toName = STAGES[ti];
  if(fi === ti){
    return { ok: false, code: "no_change", changed: false, from: fromName, to: toName };
  }
  var ev = normalizeEvidence(evidence, MAX_EVIDENCE);
  if(!ev.length) return { ok: false, code: "evidence_required" };

  var o = isObj(opts) ? opts : {};
  var diff = ti - fi;
  if(diff > 0){
    if(diff > 1 && o.allowSkip !== true){
      return { ok: false, code: "skip_not_allowed", from: fromName, to: toName };
    }
  } else {
    if(o.allowRollback !== true){
      return { ok: false, code: "rollback_not_allowed", from: fromName, to: toName };
    }
  }
  return { ok: true, from: fromName, to: toName, changed: true, evidence: ev };
}

function readUpdatedAt(opts){
  if(!isObj(opts)) return undefined;
  var up = readField(opts, ["updated_at", "updatedAt"]);
  return isNonNegNum(up.value) ? up.value : undefined;
}

function transition(record, to, evidence, opts){
  try {
    var rec = normalizeRecord(record);
    var check = canTransition(rec.stage, to, evidence, opts);
    if(!check.ok){
      return {
        ok: false,
        code: check.code,
        changed: false,
        from: check.from,
        to: check.to
      };
    }
    var merged = normalizeEvidence(rec.evidence.concat(check.evidence), MAX_EVIDENCE);
    var newRec = { stage: check.to, evidence: merged };
    var up = readUpdatedAt(opts);
    if(up !== undefined) newRec.updated_at = up;
    else if(typeof rec.updated_at === "number") newRec.updated_at = rec.updated_at;
    return {
      ok: true,
      from: check.from,
      to: check.to,
      changed: true,
      evidence: check.evidence,
      record: newRec
    };
  } catch(e){
    return { ok: false, code: "internal_error" };
  }
}

function applyToState(state, characterId, to, evidence, opts){
  if(!isObj(state)) return { ok: false, code: "invalid_state", state: state };
  if(typeof characterId !== "string" || !characterId.trim() || DANGEROUS[characterId]){
    return { ok: false, code: "invalid_character_id", state: state };
  }
  try {
    var relInfo = relationshipsOf(state);
    var baseRec;
    if(relInfo.value && hasOwn(relInfo.value, characterId)){
      var existing = get(state, characterId);
      if(!existing){
        return { ok: false, code: "invalid_record", state: state };
      }
      baseRec = existing;
    } else {
      baseRec = { stage: STAGES[0], evidence: [] };
    }

    var r = transition(baseRec, to, evidence, opts);
    if(!r.ok){
      return { ok: false, code: r.code, state: state };
    }

    var next = cloneData(state, 0, []);
    if(!isObj(next)) next = {};
    var relKey = relInfo.key || "relationships";
    var nextRel = {};
    var existingNext = hasOwn(next, relKey) ? getOwn(next, relKey) : null;
    if(isObj(existingNext)){
      var keys;
      try { keys = Object.keys(existingNext); } catch(e){ keys = []; }
      for(var i = 0; i < keys.length; i++){
        var k = keys[i];
        if(DANGEROUS[k] || typeof k !== "string") continue;
        safeSet(nextRel, k, existingNext[k]);
      }
    }
    safeSet(nextRel, characterId, r.record);
    safeSet(next, relKey, nextRel);

    return {
      ok: true,
      state: next,
      record: r.record,
      from: r.from,
      to: r.to,
      changed: true,
      evidence: r.evidence
    };
  } catch(e){
    return { ok: false, code: "internal_error", state: state };
  }
}

function summary(state){
  var out = { total: 0, records: {} };
  try {
    var recs = records(state);
    var ids;
    try { ids = Object.keys(recs); } catch(e){ ids = []; }
    for(var i = 0; i < ids.length; i++){
      var id = ids[i];
      if(DANGEROUS[id]) continue;
      var rec = recs[id];
      var idx = stageIndex(rec.stage);
      if(idx < 0) continue;
      var item = {
        character_id: id,
        stage: STAGES[idx],
        order: idx,
        evidence_count: rec.evidence.length
      };
      if(safeSet(out.records, id, item)) out.total++;
    }
  } catch(e){
    out = { total: 0, records: {} };
  }
  return out;
}

var api = {
  VERSION: VERSION,
  MAX_EVIDENCE: MAX_EVIDENCE,
  STAGES: STAGES,
  stageIndex: stageIndex,
  stageName: stageName,
  normalizeRecord: normalizeRecord,
  validateRecord: validateRecord,
  get: get,
  records: records,
  canTransition: canTransition,
  transition: transition,
  applyToState: applyToState,
  stageAtLeast: stageAtLeast,
  summary: summary
};

if(typeof module !== "undefined" && module.exports) module.exports = api;
if(typeof globalThis !== "undefined") globalThis.RP_STORYRELATION = api;
if(root) root.RP_STORYRELATION = api;
})(typeof globalThis !== "undefined" ? globalThis : null);
