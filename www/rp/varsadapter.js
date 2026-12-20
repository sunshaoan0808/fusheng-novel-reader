/* RP_VARSADAPTER — 单F：酒馆 MVU 状态映射、变量变更事件、快照/重放一致性与越界写入拒绝。
 * 复用 RP_VARS 的变量规范化、JSON Patch 与 replay 语义，不复制变量引擎。
 * 命名空间：fusheng.vars/1；同时可作为 RP_SCRIPTAPI.createRuntime 的 varsAdapter。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_VARSADAPTER = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var NAMESPACE = "fusheng.vars/1";
  var SCHEMA_VERSION = 1;
  var MAX_DEPTH = 32, MAX_PATH_LEN = 200, MAX_SEG_LEN = 64;
  var MAX_VALUE_BYTES = 65536;

  function V(){ return root && root.RP_VARS; }
  function isPlainObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
  function isUnsafeKey(k){
    k = String(k == null ? "" : k);
    return k === "__proto__" || k === "constructor" || k === "prototype";
  }
  function clone(v){
    if(v === undefined) return undefined;
    try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return v; }
  }
  function hasUnsafeDeep(v, depth){
    if(depth > MAX_DEPTH) return true;
    if(!v || typeof v !== "object") return false;
    if(Array.isArray(v)){
      for(var i = 0; i < v.length; i++){ if(hasUnsafeDeep(v[i], depth + 1)) return true; }
      return false;
    }
    var proto = Object.getPrototypeOf(v);
    if(proto && proto !== Object.prototype && Object.getOwnPropertyNames(proto).length > 0) return true;
    var keys = Object.keys(v);
    for(var j = 0; j < keys.length; j++){
      if(isUnsafeKey(keys[j])) return true;
      if(hasUnsafeDeep(v[keys[j]], depth + 1)) return true;
    }
    return false;
  }
  function checkValue(v, depth, rejectUnsafe){
    if(depth > MAX_DEPTH) return "LIMIT_ARGS";
    if(typeof v === "string") return v.length > 20000 ? "LIMIT_ARGS" : null;
    if(v === null || typeof v === "boolean") return null;
    if(typeof v === "number") return isFinite(v) ? null : "BAD_ARGS";
    if(v === undefined || typeof v === "function" || typeof v === "symbol") return "BAD_ARGS";
    if(Array.isArray(v)){
      if(v.length > 2000) return "LIMIT_ARGS";
      for(var i = 0; i < v.length; i++){
        var ae = checkValue(v[i], depth + 1, rejectUnsafe);
        if(ae) return ae;
      }
      return null;
    }
    if(typeof v === "object"){
      var keys = Object.keys(v);
      if(keys.length > 500) return "LIMIT_ARGS";
      for(var j = 0; j < keys.length; j++){
        if(rejectUnsafe && isUnsafeKey(keys[j])) return "PERMISSION_DENIED";
        if(keys[j].length > 128) return "LIMIT_ARGS";
        var oe = checkValue(v[keys[j]], depth + 1, rejectUnsafe);
        if(oe) return oe;
      }
      return null;
    }
    return "BAD_ARGS";
  }
  function parsePath(path, opts){
    opts = opts || {};
    if(typeof path !== "string" || !path || path.length > MAX_PATH_LEN) return { ok: false, code: "BAD_ARGS" };
    if(path.indexOf("/") >= 0) return { ok: false, code: "BAD_ARGS" };
    var segs = path.split(".");
    for(var i = 0; i < segs.length; i++){
      if(!segs[i] || segs[i].length > MAX_SEG_LEN) return { ok: false, code: "BAD_ARGS" };
      if(isUnsafeKey(segs[i])) return { ok: false, code: "PERMISSION_DENIED" };
    }
    if(segs.length > MAX_DEPTH) return { ok: false, code: "LIMIT_ARGS" };
    if(segs[0] === "stat_data") segs = segs.slice(1);
    if(!segs.length) return { ok: false, code: "BAD_ARGS" };
    return { ok: true, segs: segs, norm: segs.join(".") };
  }
  function parsePointer(path){
    if(typeof path !== "string" || !path || path.length > MAX_PATH_LEN) return { ok: false, code: "BAD_ARGS" };
    var raw;
    if(path.charAt(0) === "/" || path.indexOf("/") >= 0){
      raw = path.replace(/^\//, "").split("/").map(function(x){ return x.replace(/~1/g, "/").replace(/~0/g, "~"); });
    } else {
      raw = path.split(".");
    }
    var segs = [];
    for(var i = 0; i < raw.length; i++){
      var s = raw[i];
      if(s === "" && raw.length > 1) continue;
      if(!s || s.length > MAX_SEG_LEN) return { ok: false, code: "BAD_ARGS" };
      if(isUnsafeKey(s)) return { ok: false, code: "PERMISSION_DENIED" };
      segs.push(s);
    }
    if(!segs.length) return { ok: false, code: "BAD_ARGS" };
    if(segs.length > MAX_DEPTH) return { ok: false, code: "LIMIT_ARGS" };
    if(segs[0] === "stat_data") segs = segs.slice(1);
    if(!segs.length) return { ok: false, code: "BAD_ARGS" };
    return { ok: true, segs: segs, norm: segs.join(".") };
  }
  function pointerOf(segs){
    return "/" + segs.map(function(s){ return String(s).replace(/~/g, "~0").replace(/\//g, "~1"); }).join("/");
  }
  function stripStat(key){ return String(key).replace(/^stat_data\./, ""); }
  function normalizeSchema(schema){
    var out = { bounds: {}, enums: {} };
    schema = isPlainObj(schema) ? schema : {};
    if(isPlainObj(schema.bounds)){
      Object.keys(schema.bounds).forEach(function(k){
        var p = parsePath(stripStat(k));
        if(!p.ok) return;
        var b = schema.bounds[k] || {};
        var lo = Number(b.min), hi = Number(b.max);
        if(!isFinite(lo) && !isFinite(hi)) return;
        out.bounds[p.norm] = {
          min: isFinite(lo) ? lo : -Infinity,
          max: isFinite(hi) ? hi : Infinity
        };
      });
    }
    if(isPlainObj(schema.enums)){
      Object.keys(schema.enums).forEach(function(k){
        var p = parsePath(stripStat(k));
        if(!p.ok || !Array.isArray(schema.enums[k]) || !schema.enums[k].length) return;
        out.enums[p.norm] = schema.enums[k].map(function(x){ return String(x); });
      });
    }
    return out;
  }
  function getAt(doc, normPath){
    var v = V();
    if(v && typeof v.getPath === "function") return v.getPath(doc, normPath);
    var segs = String(normPath).split("."), cur = doc;
    for(var i = 0; i < segs.length; i++){
      if(cur == null || typeof cur !== "object" || !Object.prototype.hasOwnProperty.call(cur, segs[i])) return undefined;
      cur = cur[segs[i]];
    }
    return cur;
  }
  function setAt(doc, segs, value){
    var cur = doc;
    for(var i = 0; i < segs.length - 1; i++){
      if(!isPlainObj(cur[segs[i]])) cur[segs[i]] = {};
      cur = cur[segs[i]];
    }
    cur[segs[segs.length - 1]] = value;
  }
  function sanitizeDeep(v, path, report, depth){
    if(depth > MAX_DEPTH){ report.rejected.push({ path: path, reason: "depth-limit" }); return undefined; }
    if(v == null || typeof v === "boolean") return v;
    if(typeof v === "number"){
      if(!isFinite(v)){ report.rejected.push({ path: path, reason: "non-finite-number" }); return undefined; }
      return v;
    }
    if(typeof v === "string") return v;
    if(Array.isArray(v)){
      var arr = [];
      for(var i = 0; i < v.length; i++){
        var av = sanitizeDeep(v[i], path + "[" + i + "]", report, depth + 1);
        if(av !== undefined) arr.push(av);
      }
      return arr;
    }
    if(typeof v === "object"){
      var out = {};
      Object.keys(v).forEach(function(k){
        var p = path ? path + "." + k : k;
        if(isUnsafeKey(k)){ report.stripped.push({ path: p, reason: "unsafe-key" }); return; }
        if(k.length > 128){ report.rejected.push({ path: p, reason: "key-too-long" }); return; }
        var sv = sanitizeDeep(v[k], p, report, depth + 1);
        if(sv !== undefined) out[k] = sv;
      });
      return out;
    }
    report.rejected.push({ path: path, reason: "unsupported-type" });
    return undefined;
  }
  function mapMvuState(input, schema){
    var v = V();
    var sch = normalizeSchema(schema);
    var report = { normalized: [], clamped: [], coerced: [], stripped: [], conflicts: [], rejected: [] };
    var src = input;
    if(typeof src === "string"){
      try{ src = v && v.parseInitYaml ? v.parseInitYaml(src) : {}; }catch(e){ src = {}; }
    }
    if(!isPlainObj(src)) src = {};
    if(isPlainObj(src.initial) && Object.keys(src).every(function(k){ return k === "initial" || k === "updateRules" || k === "schema"; })){
      src = src.initial;
    }
    var entries = [], statEntries = [];
    Object.keys(src).forEach(function(k){
      if(k === "stat_data" && isPlainObj(src[k])) statEntries = Object.keys(src[k]).map(function(sk){ return [sk, src[k][sk]]; });
      else if(k !== "stat_data") entries.push([k, src[k]]);
    });
    /* stat_data 是 MVU 标准包装：并入根命名空间；同键冲突时 stat_data 为准并记录冲突。 */
    statEntries.forEach(function(pair){
      var exists = entries.some(function(e){ return e[0] === pair[0]; });
      if(exists) report.conflicts.push({ path: pair[0], reason: "stat_data-overrides-root" });
      entries.push(pair);
    });
    var nested = [], flat = [];
    entries.forEach(function(pair){
      var k = String(pair[0]);
      if(isUnsafeKey(k)){ report.stripped.push({ path: k, reason: "unsafe-key" }); return; }
      if(k.indexOf(".") >= 0) flat.push(pair);
      else nested.push(pair);
    });
    var result = {};
    function put(key, val, path){
      var sv = sanitizeDeep(val, path || key, report, 0);
      if(sv === undefined) return;
      result[key] = sv;
    }
    /* 显式嵌套对象优先，随后展开扁平点路径；冲突时保留显式嵌套并报告。 */
    nested.forEach(function(pair){
      var k = String(pair[0]);
      if(Object.prototype.hasOwnProperty.call(result, k)){ report.conflicts.push({ path: k, reason: "duplicate-key" }); return; }
      put(k, pair[1], k);
    });
    flat.forEach(function(pair){
      var rawKey = String(pair[0]);
      var p = parsePath(stripStat(rawKey));
      if(!p.ok){ report.stripped.push({ path: rawKey, reason: p.code === "PERMISSION_DENIED" ? "unsafe-key" : "bad-path" }); return; }
      var cur = result, conflict = false;
      for(var i = 0; i < p.segs.length - 1; i++){
        var seg = p.segs[i];
        if(!Object.prototype.hasOwnProperty.call(cur, seg)) cur[seg] = {};
        else if(!isPlainObj(cur[seg])){ conflict = true; break; }
        cur = cur[seg];
      }
      var leaf = p.segs[p.segs.length - 1];
      if(conflict || Object.prototype.hasOwnProperty.call(cur, leaf)){
        report.conflicts.push({ path: p.norm, reason: "flat-nested-conflict" });
        return;
      }
      var sv = sanitizeDeep(pair[1], p.norm, report, 0);
      if(sv !== undefined) cur[leaf] = sv;
    });
    /* 有界数值路径做类型归一化（数字字符串 -> number），再 clamp/enum。 */
    Object.keys(sch.bounds).forEach(function(path){
      var val = getAt(result, path), segs = path.split(".");
      if(typeof val === "string" && /^-?\d+(?:\.\d+)?$/.test(val.trim())){
        var num = Number(val.trim());
        setAt(result, segs, num);
        report.normalized.push({ path: path, from: val, to: num, reason: "number" });
      }
    });
    var before = clone(result);
    if(v && typeof v.clampVars === "function") v.clampVars(result, sch);
    if(v && typeof v.coerceEnums === "function") v.coerceEnums(result, sch);
    Object.keys(sch.bounds).forEach(function(path){
      var a = getAt(before, path), b = getAt(result, path);
      if(a !== undefined && b !== undefined && JSON.stringify(a) !== JSON.stringify(b)){
        report.clamped.push({ path: path, from: a, to: b, min: sch.bounds[path].min, max: sch.bounds[path].max });
      }
    });
    Object.keys(sch.enums).forEach(function(path){
      var a = getAt(before, path), b = getAt(result, path);
      if(a !== undefined && b !== undefined && JSON.stringify(a) !== JSON.stringify(b)){
        report.coerced.push({ path: path, from: a, to: b, allowed: sch.enums[path] });
      }
    });
    return {
      ok: true, namespace: NAMESPACE,
      vars: clone(result), initial: clone(result),
      schema: clone(sch), report: report
    };
  }
  function mapCardVars(card){
    var v = V();
    card = isPlainObj(card) ? card : {};
    var vars = isPlainObj(card.vars) ? card.vars : {};
    var schema = vars.schema || card.mvuSchema || card.schema || {};
    var initial = isPlainObj(vars.initial) ? vars.initial : null;
    if(!initial || !Object.keys(initial).length){
      var wb = card.worldbook || (card.character_book && card.character_book.entries) || [];
      initial = v && typeof v.initFromWorldbook === "function" ? v.initFromWorldbook(wb) : {};
    }
    var out = mapMvuState(initial || {}, schema);
    out.schema = clone(normalizeSchema(schema));
    out.updateRules = clone(Array.isArray(vars.updateRules) ? vars.updateRules : []);
    out.source = isPlainObj(vars.initial) && Object.keys(vars.initial).length ? "vars.initial" : "worldbook";
    return out;
  }
  function violationsOf(doc, schema){
    var out = [];
    Object.keys(schema.bounds).forEach(function(path){
      var val = getAt(doc, path);
      if(val === undefined || val === null) return;
      var b = schema.bounds[path];
      var n = Number(val);
      if(typeof val !== "number" || !isFinite(n)){
        out.push({ path: path, code: "TYPE_MISMATCH", value: val });
        return;
      }
      if(n < b.min || n > b.max){
        out.push({ path: path, code: "OUT_OF_BOUNDS", value: n, min: b.min, max: b.max });
      }
    });
    Object.keys(schema.enums).forEach(function(path){
      var val = getAt(doc, path);
      if(val === undefined || val === null) return;
      if(schema.enums[path].indexOf(String(val)) < 0){
        out.push({ path: path, code: "INVALID_ENUM", value: val, allowed: schema.enums[path] });
      }
    });
    return out;
  }
  function vKey(v){ return v.path + "|" + v.code + "|" + String(v.value); }
  function createAdapter(opts){
    opts = opts || {};
    var v = V();
    if(!v || typeof v.load !== "function" || typeof v.save !== "function" || typeof v.applyPatch !== "function"){
      throw new Error("RP_VARS required by RP_VARSADAPTER");
    }
    var runId = String(opts.runId != null ? opts.runId : "imported");
    var cardName = String(opts.cardName != null ? opts.cardName : (opts.name != null ? opts.name : (opts.cardId != null ? opts.cardId : "")));
    var scope = opts.scope || (typeof v.scopeKey === "function" ? v.scopeKey(runId, cardName) : "nd_rp_vars_v1::" + runId + "::" + cardName);
    var schema = normalizeSchema(opts.schema || {});
    var allowedPaths = null;
    if(Array.isArray(opts.allowedPaths)){
      allowedPaths = [];
      opts.allowedPaths.forEach(function(p){
        var pp = parsePath(stripStat(String(p)));
        if(pp.ok) allowedPaths.push(pp.norm);
      });
    }
    var _seq = Number(opts.seq) || 0;
    var _events = [], _rejections = [], _listeners = [];

    function loadDoc(){ try{ return v.load(scope) || {}; }catch(e){ return {}; } }
    function saveDoc(doc){ v.save(scope, doc); }
    function allowed(norm){
      if(!allowedPaths) return true;
      return allowedPaths.some(function(q){ return norm === q || norm.indexOf(q + ".") === 0; });
    }
    function pickAllowed(doc){
      if(!allowedPaths) return clone(doc);
      var out = {};
      allowedPaths.forEach(function(q){
        var val = getAt(doc, q);
        if(val !== undefined) setAt(out, q.split("."), clone(val));
      });
      return out;
    }
    function emit(ev){
      _listeners.slice().forEach(function(fn){ try{ fn(clone(ev)); }catch(e){} });
    }
    function recordRejection(code, path, message){
      var r = { code: code || "WRITE_REJECTED", path: path || "", message: String(message || code || "rejected").slice(0, 240) };
      _rejections.push(r);
      if(_rejections.length > 500) _rejections.shift();
      return r;
    }
    function rejectResult(code, path, message, sep){
      var r = recordRejection(code, path, message);
      var res = { ok: false, applied: 0, rejected: true, code: r.code, errors: [r], vars: clone(loadDoc()) };
      if(sep === "ops") res.rejected = 1;
      return res;
    }
    function applyOne(doc, op){
      if(!isPlainObj(op)) return { ok: false, code: "BAD_ARGS", message: "op not object" };
      var kind = String(op.op || "").toLowerCase();
      if(["replace", "add", "delta", "remove", "move", "copy", "test"].indexOf(kind) < 0){
        return { ok: false, code: "BAD_OP", message: "unsupported op: " + kind };
      }
      var pp = parsePointer(op.path);
      if(!pp.ok) return { ok: false, code: pp.code, message: "invalid op path" };
      if(!allowed(pp.norm)) return { ok: false, code: "PERMISSION_DENIED", message: "path not allowed" };
      if(kind === "move" || kind === "copy"){
        var fp = parsePointer(op.from);
        if(!fp.ok) return { ok: false, code: fp.code, message: "invalid from path" };
        if(!allowed(fp.norm)) return { ok: false, code: "PERMISSION_DENIED", message: "from path not allowed" };
      }
      var temp;
      try{ temp = clone(doc); }catch(e){ temp = doc; }
      var beforeViol = {};
      violationsOf(temp, schema).forEach(function(x){ beforeViol[vKey(x)] = true; });
      var oldVal = getAt(temp, pp.norm);
      var r = v.applyPatch(temp, [op]);
      if(!r || !r.applied){
        var err = (r && r.errors && r.errors[0]) || "not-applied";
        var code = /unsafe|proto/i.test(err) ? "PERMISSION_DENIED"
          : /test-failed/.test(err) ? "TEST_FAILED"
          : /unsupported/.test(err) ? "BAD_OP" : "BAD_OP";
        return { ok: false, code: code, message: err };
      }
      var afterViol = violationsOf(temp, schema);
      for(var i = 0; i < afterViol.length; i++){
        if(!beforeViol[vKey(afterViol[i])]){
          return { ok: false, code: afterViol[i].code, message: afterViol[i].path + " " + afterViol[i].code, violation: afterViol[i] };
        }
      }
      var newVal = getAt(temp, pp.norm);
      return {
        ok: true, changed: true, doc: temp,
        eventData: {
          op: kind, path: pp.norm, oldValue: clone(oldVal), value: clone(newVal),
          patch: clone(op)
        }
      };
    }
    function commitEvents(doc, evs, source){
      if(!evs.length) return;
      saveDoc(doc);
      _seq += evs.length;
      evs.forEach(function(e){ _events.push(clone(e)); });
      if(_events.length > 2000) _events = _events.slice(-2000);
      evs.forEach(function(e){ emit(e); });
    }

    var seed = opts.initial !== undefined ? opts.initial : (opts.vars !== undefined ? opts.vars : null);
    if(seed !== null){
      var existing = loadDoc();
      if(!Object.keys(existing).length || opts.overwriteInitial === true){
        var mappedSeed = mapMvuState(seed, schema);
        saveDoc(mappedSeed.vars);
      }
    }

    var adapter = {
      namespace: NAMESPACE,
      schemaVersion: SCHEMA_VERSION,
      runId: runId, name: cardName, scope: scope,
      schema: clone(schema),
      mapMvuState: function(input, sch){ return mapMvuState(input, sch || schema); },
      mapCardVars: mapCardVars,
      read: function(){
        var doc = loadDoc();
        return allowedPaths ? pickAllowed(doc) : clone(doc);
      },
      write: function(path, value, wopts){
        wopts = wopts || {};
        var pp = parsePath(path);
        if(!pp.ok) return rejectResult(pp.code, String(path || ""), "invalid path");
        if(!allowed(pp.norm)) return rejectResult("PERMISSION_DENIED", pp.norm, "path not allowed");
        var verr = checkValue(value, 0, true);
        if(verr) return rejectResult(verr, pp.norm, "invalid value");
        try{
          if(JSON.stringify(value).length > MAX_VALUE_BYTES) return rejectResult("LIMIT_ARGS", pp.norm, "value too large");
        }catch(e){ return rejectResult("BAD_ARGS", pp.norm, "value not serializable"); }
        var doc = loadDoc();
        var op = { op: "replace", path: pointerOf(pp.segs), value: clone(value) };
        var r = applyOne(doc, op);
        if(!r.ok) return rejectResult(r.code, pp.norm, r.message);
        var ev = Object.assign({
          seq: _seq + 1, type: "change", source: wopts.source || "write",
          runId: runId, name: cardName
        }, r.eventData);
        commitEvents(r.doc, [ev], ev.source);
        return { ok: true, applied: 1, rejected: false, errors: [], event: clone(ev), seq: ev.seq, vars: clone(r.doc) };
      },
      applyOps: function(ops, aopts){
        aopts = aopts || {};
        if(!Array.isArray(ops)) return { ok: false, applied: 0, rejected: 1, code: "BAD_ARGS", errors: [{ code: "BAD_ARGS", message: "ops not array" }], vars: clone(loadDoc()) };
        var doc = loadDoc(), applied = 0, rejectedCount = 0, errors = [], evs = [], firstCode = "";
        var nextSeq = _seq;
        for(var i = 0; i < ops.length; i++){
          var op = ops[i];
          var r = applyOne(doc, op);
          if(!r.ok){
            var rej = recordRejection(r.code, op && op.path ? String(op.path) : "", r.message);
            errors.push(Object.assign({ opIndex: i }, rej));
            rejectedCount++; firstCode = firstCode || rej.code;
            continue;
          }
          if(op && String(op.op || "").toLowerCase() === "test") continue;
          doc = r.doc;
          applied++; nextSeq++;
          evs.push(Object.assign({
            seq: nextSeq, type: "change", source: aopts.source || "ops",
            runId: runId, name: cardName
          }, r.eventData));
        }
        if(applied) commitEvents(doc, evs, aopts.source || "ops");
        var out = { ok: rejectedCount === 0 || applied > 0, applied: applied, rejected: rejectedCount, errors: errors, events: clone(evs), vars: clone(doc) };
        if(!applied && rejectedCount){ out.ok = false; out.code = firstCode; }
        return out;
      },
      snapshot: function(){
        return {
          namespace: NAMESPACE, schemaVersion: SCHEMA_VERSION,
          runId: runId, name: cardName, scope: scope,
          seq: _seq, schema: clone(schema), vars: clone(loadDoc())
        };
      },
      restore: function(snap, ropts){
        ropts = ropts || {};
        var errs = [];
        if(!isPlainObj(snap)) errs.push("snapshot-not-object");
        else {
          if(snap.namespace !== NAMESPACE) errs.push("bad-namespace");
          if(snap.schemaVersion !== SCHEMA_VERSION) errs.push("bad-schema-version");
          if(!isPlainObj(snap.vars)) errs.push("bad-vars");
          if(isPlainObj(snap.vars) && hasUnsafeDeep(snap.vars, 0)) errs.push("unsafe-key");
        }
        if(!errs.length){
          var viol = violationsOf(snap.vars, schema);
          if(viol.length) errs.push("schema-violation:" + viol[0].code);
        }
        if(errs.length) return { ok: false, rejected: true, code: errs[0].split(":")[0], errors: errs, vars: clone(loadDoc()) };
        var doc = clone(snap.vars);
        if(ropts.persist !== false){ saveDoc(doc); _seq = Number(snap.seq) || 0; }
        return { ok: true, vars: clone(doc), seq: _seq };
      },
      applyEvents: function(base, eventsList, eopts){
        eopts = eopts || {};
        var doc = isPlainObj(base) ? clone(base) : {};
        if(hasUnsafeDeep(doc, 0)) return { ok: false, vars: clone(loadDoc()), applied: 0, rejected: 1, errors: ["unsafe-base"], events: [] };
        var list = Array.isArray(eventsList) ? eventsList : [];
        var applied = 0, rejected = 0, errors = [], appliedEvents = [];
        for(var i = 0; i < list.length; i++){
          var ev = list[i];
          if(!isPlainObj(ev)){ rejected++; errors.push({ seq: null, code: "BAD_EVENT" }); continue; }
          var op;
          if(isPlainObj(ev.patch)) op = clone(ev.patch);
          else {
            var kind = String(ev.op || "replace").toLowerCase();
            if(kind === "set") kind = "replace";
            var pstr = String(ev.path || "").indexOf("/") === 0 ? ev.path : "";
            if(!pstr){
              var pp = parsePath(String(ev.path || ""));
              if(!pp.ok){ rejected++; errors.push({ seq: ev.seq, code: pp.code }); continue; }
              pstr = pointerOf(pp.segs);
            }
            op = { op: kind, path: pstr };
            if(ev.value !== undefined) op.value = clone(ev.value);
            if(ev.from !== undefined) op.from = ev.from;
          }
          var r = applyOne(doc, op);
          if(!r.ok){ rejected++; errors.push({ seq: ev.seq == null ? null : ev.seq, code: r.code, path: r.path || op.path }); continue; }
          doc = r.doc; applied++;
          appliedEvents.push(Object.assign({}, clone(ev), { patch: clone(op) }));
        }
        return { ok: errors.length === 0, vars: clone(doc), applied: applied, rejected: rejected, errors: errors, events: appliedEvents };
      },
      replay: function(messages, ropts){
        ropts = ropts || {};
        var list = Array.isArray(messages) ? messages : [];
        var baseMapped = mapMvuState(ropts.initial !== undefined ? ropts.initial : {}, schema);
        var base = baseMapped.vars;
        var baseline = v.replay(runId, cardName, list, base);
        var byIndex = {};
        (baseline.steps || []).forEach(function(s){ byIndex[s.index] = s; });
        var startSeq = ropts.startSeq != null ? Number(ropts.startSeq) || 0 : 0;
        var nextSeq = startSeq, cur = clone(base), initial = clone(base);
        var steps = [], events = [], skippedOps = [], errors = [];
        var applied = 0, skipped = 0, rejected = 0;
        function msgText(m){
          if(typeof m.content === "string") return m.content;
          if(Array.isArray(m.candidates) && m.candidates.length){
            var ci = Number(m.ci) || 0;
            return String(m.candidates[Math.max(0, Math.min(m.candidates.length - 1, ci))] || "");
          }
          return "";
        }
        function rootOfOp(op){
          var pp = parsePointer(op && op.path);
          return pp.ok ? pp.segs[0] : "";
        }
        function isUnknownField(doc, op){
          if(!isPlainObj(doc) || !Object.keys(doc).length) return false;
          var root = rootOfOp(op);
          if(!root) return false;
          return !Object.prototype.hasOwnProperty.call(doc, root);
        }
        for(var i = 0; i < list.length; i++){
          var m = list[i];
          if(!isPlainObj(m)) continue;
          var bs = byIndex[i];
          if(!bs) continue;
          var mid = m.mid == null ? null : String(m.mid);
          if(bs.paused){
            var pstep = { index: i, mid: mid, paused: true, applied: 0, skipped: bs.skipped || 0, rejected: 0,
              errors: clone(bs.errors || []), ops: bs.ops || 0, skippedOps: clone(bs.skippedOps || []),
              snapshot: clone(cur), vars: clone(cur) };
            skipped += pstep.skipped; steps.push(pstep); continue;
          }
          var text = msgText(m);
          var parsed = v.parseUpdatePatch(text);
          var ops = parsed.ops || [], parseErrs = parsed.errors || [];
          var step = { index: i, mid: mid, paused: false, applied: 0, skipped: 0, rejected: 0, errors: [], ops: ops.length, skippedOps: [] };
          parseErrs.forEach(function(er){
            var item = { index: i, mid: mid, reason: "bad-json", error: er };
            step.errors.push(er); step.skippedOps.push(item); skippedOps.push(item);
            errors.push({ index: i, mid: mid, error: er });
            step.skipped++; skipped++;
          });
          for(var oi = 0; oi < ops.length; oi++){
            var op = ops[oi] || {};
            var kind = String(op.op || "").toLowerCase();
            if(kind === "pause"){
              var pi = { index: i, mid: mid, opIndex: oi, reason: "pause", path: op.path };
              step.paused = true; step.skippedOps.push(pi); skippedOps.push(pi);
              step.skipped++; skipped++; continue;
            }
            if(isUnknownField(cur, op)){
              var ui = { index: i, mid: mid, opIndex: oi, reason: "unknown-field", path: op.path };
              step.skippedOps.push(ui); skippedOps.push(ui);
              step.errors.push("unknown-field:" + String(op.path == null ? "" : op.path));
              errors.push({ index: i, mid: mid, error: "unknown-field:" + String(op.path == null ? "" : op.path) });
              step.skipped++; skipped++; continue;
            }
            var r = applyOne(cur, op);
            if(r.ok && r.changed){
              cur = r.doc;
              var ev = Object.assign({
                seq: ++nextSeq, type: "change", source: "replay",
                runId: runId, name: cardName, stepIndex: i, opIndex: oi
              }, r.eventData);
              events.push(ev);
              step.applied++; applied++;
            } else {
              var code = r.ok ? "NOT_APPLIED" : (r.code || "REJECTED");
              var si = { index: i, mid: mid, opIndex: oi, reason: code, path: op.path };
              step.skippedOps.push(si); skippedOps.push(si);
              step.errors.push(code); errors.push({ index: i, mid: mid, error: code, path: op.path });
              if(!r.ok) step.rejected++;
              if(!r.ok) rejected++;
              step.skipped++; skipped++;
            }
          }
          step.snapshot = clone(cur); step.vars = clone(cur);
          steps.push(step);
        }
        if(ropts.persist === true){
          saveDoc(cur);
          _seq = nextSeq;
          events.forEach(function(e){ _events.push(clone(e)); });
          if(_events.length > 2000) _events = _events.slice(-2000);
          events.forEach(function(e){ emit(e); });
        }
        return {
          ok: true, namespace: NAMESPACE, schemaVersion: SCHEMA_VERSION,
          runId: runId, name: cardName, scope: scope,
          initial: clone(initial), vars: clone(cur), final: clone(cur),
          steps: steps, events: clone(events),
          applied: applied, skipped: skipped, rejected: rejected,
          errors: errors, skippedOps: skippedOps, ignored: clone(baseline.ignored || [])
        };
      },
      verifySnapshotReplay: function(snapshot, messages, vopts){
        vopts = vopts || {};
        var base = vopts.initial !== undefined ? vopts.initial : (isPlainObj(snapshot) ? snapshot.vars : {});
        var startSeq = isPlainObj(snapshot) ? (Number(snapshot.seq) || 0) : 0;
        var opts1 = Object.assign({}, vopts, { initial: base, startSeq: startSeq, persist: false });
        var r1 = adapter.replay(messages, opts1);
        var r2 = adapter.replay(messages, opts1);
        var ea = adapter.applyEvents(base, r1.events);
        var errs = [];
        if(JSON.stringify(r1.vars) !== JSON.stringify(r2.vars)) errs.push("replay-state-drift");
        if(JSON.stringify(r1.events) !== JSON.stringify(r2.events)) errs.push("replay-events-drift");
        if(JSON.stringify(ea.vars) !== JSON.stringify(r1.vars)) errs.push("event-replay-mismatch");
        if(!ea.ok) errs = errs.concat(ea.errors.map(function(e){ return "event:" + (e.code || "error"); }));
        return {
          ok: errs.length === 0, consistent: errs.length === 0,
          replay1: r1, replay2: r2, eventVars: clone(ea.vars), errors: errs
        };
      },
      subscribe: function(fn){
        if(typeof fn !== "function") return function(){};
        _listeners.push(fn);
        return function(){
          var idx = _listeners.indexOf(fn);
          if(idx >= 0) _listeners.splice(idx, 1);
        };
      },
      events: function(){ return clone(_events); },
      rejections: function(){ return clone(_rejections); },
      clearEvents: function(){ _events = []; _rejections = []; }
    };
    return adapter;
  }
  return {
    NAMESPACE: NAMESPACE,
    SCHEMA_VERSION: SCHEMA_VERSION,
    createAdapter: createAdapter,
    mapMvuState: function(input, schema){ return mapMvuState(input, schema); },
    mapCardVars: function(card){ return mapCardVars(card); }
  };
});
