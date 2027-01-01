/* RP_VARS — 酒馆卡自定义变量仓 + JSON Patch + EJS-lite 世界书条件求值（纯函数，无依赖）。
 * 2026-12-17: 支持 stat_data/角色状态/母亲/亲密度 等多指标（不带模型调用），
 * 从卡世界书 [InitVar]初始化 读取初值；<UpdateVariable><JSONPatch> 落盘；
 * 世界书里的 <%_ if (getvar('...') < N) { _%> ... <%_ } _%> 在注入 prompt 前求值。
 * 存储：localStorage nd_rp_vars_v1::<runId>::<name>（每聊一份；不写历史消息）。 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_VARS = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var PREFIX = "nd_rp_vars_v1::";
  function _unsafeKey(k){
    k = String(k == null ? "" : k);
    return k === "__proto__" || k === "constructor" || k === "prototype";
  }
  function _hasUnsafeSegs(segs){
    for(var i = 0; i < segs.length; i++){ if(_unsafeKey(segs[i])) return true; }
    return false;
  }

  function scopeKey(runId, name){
    return PREFIX + String(runId == null ? "" : runId) + "::" + String(name == null ? "" : name);
  }
  function _ls(){
    try{ return (root && root.localStorage) || null; }catch(e){ return null; }
  }
  function load(scope){
    try{
      var ls = _ls(); var raw = ls ? ls.getItem(scope) : null;
      var v = raw ? JSON.parse(raw) : null;
      return (v && typeof v === "object" && !Array.isArray(v)) ? v : {};
    }catch(e){ return {}; }
  }
  function save(scope, vars){
    try{ var ls = _ls(); if(ls) ls.setItem(scope, JSON.stringify(vars || {})); }catch(e){ console.warn("[fusheng]", e && e.message || e); }
  }

  /* ---------- YAML-lite（仅 [InitVar] 的缩进键值） ---------- */
  function _scalar(v){
    var s = String(v == null ? "" : v).trim();
    if(/^-?\d+(?:\.\d+)?$/.test(s)) return Number(s);
    if(s === "true") return true;
    if(s === "false") return false;
    if((s.charAt(0) === "'" && s.charAt(s.length - 1) === "'") || (s.charAt(0) === '"' && s.charAt(s.length - 1) === '"')) s = s.slice(1, -1);
    return s;
  }
  function parseInitYaml(text){
    var rootObj = {}, lines = String(text == null ? "" : text).split(/\r?\n/);
    var stack = [{indent: -1, obj: rootObj}];
    for(var i = 0; i < lines.length; i++){
      var line = lines[i];
      if(!line.trim() || /^\s*#/.test(line)) continue;
      var m = line.match(/^(\s*)([^:：\n]+?)\s*[:：]\s*(.*)$/);
      if(!m) continue;
      var indent = m[1].length, key = m[2].trim(), val = m[3].trim();
      if(!key) continue;
      while(stack.length > 1 && indent <= stack[stack.length - 1].indent) stack.pop();
      if(_unsafeKey(key)){
        if(val === "") stack.push({indent: indent, obj: {}});
        continue;
      }
      var par = stack[stack.length - 1].obj;
      if(val === ""){
        var child = {}; par[key] = child; stack.push({indent: indent, obj: child});
      } else {
        par[key] = _scalar(val);
      }
    }
    return rootObj;
  }
  /* 从卡世界书找初始化条目（标题 [InitVar]/初始化 或正文以 角色状态: 开头） */
  function initFromWorldbook(worldbook){
    try{
      var wb = Array.isArray(worldbook) ? worldbook : [];
      for(var i = 0; i < wb.length; i++){
        var e = wb[i] || {};
        var title = String(e.title || e.name || e.comment || "");
        var c = String(e.content || "");
        if(/(^|\[|【)InitVar|初始化/i.test(title) || (/^\s*角色状态\s*[:：]/.test(c) && /:\s*\n/.test(c + "\n"))){
          var v = parseInitYaml(c);
          if(v && Object.keys(v).length) return v;
        }
      }
    }catch(e){}
    return {};
  }
  function ensure(scope, worldbook){
    var v = load(scope);
    if(!v || !Object.keys(v).length){
      var init = initFromWorldbook(worldbook);
      if(init && Object.keys(init).length){ v = init; save(scope, v); }
    }
    return v || {};
  }

  /* ---------- 路径 / JSON Patch ---------- */
  function _segs(path){
    return String(path == null ? "" : path).replace(/^\//, "").split("/").filter(function(x){ return x !== ""; })
      .map(function(x){ return x.replace(/~1/g, "/").replace(/~0/g, "~"); });
  }
  function _normSegs(path){
    var s = _segs(path);
    if(s[0] === "stat_data") s = s.slice(1);
    return s;
  }
  function getPath(obj, path){
    var s = String(path == null ? "" : path).split(".").filter(Boolean), cur = obj;
    if(_hasUnsafeSegs(s)) return undefined;
    for(var i = 0; i < s.length; i++){
      if(cur == null || typeof cur !== "object") return undefined;
      if(!Object.prototype.hasOwnProperty.call(cur, s[i])) return undefined;
      cur = cur[s[i]];
    }
    return cur;
  }
  function getVar(vars, path){
    var p = String(path == null ? "" : path);
    var v = getPath(vars, p);
    if(v === undefined && p.indexOf("stat_data.") === 0) v = getPath(vars, p.slice(10));
    if(v === undefined && p.indexOf("stat_data.") !== 0) v = getPath(vars, "stat_data." + p);
    return v;
  }
  function _parent(obj, segs, create){
    var cur = obj;
    for(var i = 0; i < segs.length - 1; i++){
      if(!cur || typeof cur !== "object") return null;
      var k = segs[i];
      if(_unsafeKey(k)) throw new Error("unsafe-path");
      var own = Object.prototype.hasOwnProperty.call(cur, k);
      if(!own || cur[k] == null || typeof cur[k] !== "object"){
        if(!create) return null;
        cur[k] = {};
      }
      cur = cur[k];
    }
    return cur;
  }
  function applyPatch(doc, ops){
    var result = doc || {}, applied = 0, errors = [];
    if(!Array.isArray(ops)) return {doc: result, applied: 0, errors: ["not-an-array"]};
    for(var i = 0; i < ops.length; i++){
      var op = ops[i] || {}, kind = String(op.op || "").toLowerCase();
      try{
        var segs = _normSegs(op.path);
        if(!segs.length) throw new Error("empty-path");
        if(_hasUnsafeSegs(segs)) throw new Error("unsafe-path");
        var last = segs[segs.length - 1], par = _parent(result, segs, true);
        if(!par) throw new Error("missing-parent");
        if(kind === "replace" || kind === "add"){
          if(last === "-" && Array.isArray(par)){ par.push(op.value); }
          else { par[last] = op.value; }
          applied++;
        } else if(kind === "delta"){
          var dd = Number(op.value != null ? op.value : op.delta);
          if(!isFinite(dd)) throw new Error("bad-delta");
          var base = Number(par[last]);
          if(par[last] == null || par[last] === "" || !isFinite(base)) base = 0;
          par[last] = base + dd;
          applied++;
        } else if(kind === "remove"){
          if(par && Object.prototype.hasOwnProperty.call(par, last)){ if(Array.isArray(par)) par.splice(Number(last), 1); else delete par[last]; applied++; }
        } else if(kind === "move" || kind === "copy"){
          var fromSegs = _normSegs(op.from);
          if(!fromSegs.length) throw new Error("missing-from");
          if(_hasUnsafeSegs(fromSegs)) throw new Error("unsafe-path");
          var fp = _parent(result, fromSegs, false);
          if(!fp) throw new Error("missing-from");
          var fk = fromSegs[fromSegs.length - 1], val = fp[fk];
          if(kind === "move" && fp){ if(Array.isArray(fp)) fp.splice(Number(fk), 1); else delete fp[fk]; }
          if(last === "-" && Array.isArray(par)) par.push(val); else par[last] = val;
          applied++;
        } else if(kind === "test"){
          if(JSON.stringify(_parent(result, segs, false) && _parent(result, segs, false)[last]) !== JSON.stringify(op.value)) throw new Error("test-failed");
        } else {
          errors.push("unsupported:" + kind);
        }
      }catch(e){ errors.push(e && e.message || String(e)); }
    }
    return {doc: result, applied: applied, errors: errors};
  }
  function parseUpdatePatch(text){
    var s = String(text == null ? "" : text), out = [], errors = [];
    function parseRaw(raw){
      try{
        var arr = JSON.parse(raw);
        if(Array.isArray(arr)) out = out.concat(arr);
        else errors.push("not-array");
      }catch(e){
        /* 容错：尾逗号 */
        try{ var arr2 = JSON.parse(raw.replace(/,\s*([}\]])/g, "$1")); if(Array.isArray(arr2)) out = out.concat(arr2); else errors.push("not-array"); }
        catch(e2){ errors.push("json:" + (e2 && e2.message || e2)); }
      }
    }
    var blocks = s.match(/<(?:updatevariable|update)\b[^>]*>[\s\S]*?<\/(?:updatevariable|update)>/gi) || [];
    for(var i = 0; i < blocks.length; i++){
      var b = blocks[i], jpRe = /<JSONPatch\b[^>]*>([\s\S]*?)<\/JSONPatch>/gi, jm, found = false;
      while((jm = jpRe.exec(b))){
        found = true;
        parseRaw(jm[1].trim());
      }
      if(!found){
        var fence = b.match(/```(?:json)?\s*([\s\S]*?)```/i);
        if(fence && /^\s*\[/.test(fence[1])) parseRaw(fence[1].trim());
      }
    }
    return {ops: out, errors: errors};
  }
  /* replays state patches from confirmed assistant messages; pure, no storage writes */
  function replay(runId, name, messages, initVars){
    function clone(v){
      if(v == null || typeof v !== "object") return v;
      try{ return JSON.parse(JSON.stringify(v)); }catch(e){ return v; }
    }
    function isDeleted(m){
      return m.deleted === true || m.removed === true || m.isDeleted === true || m.revoked === true
        || m.status === "deleted" || m.status === "removed" || m.status === "revoked";
    }
    function isConfirmed(m){
      if(m.ghost === true || m.streaming === true || m.draft === true) return false;
      if(m.confirmed === false || m.confirmed === 0 || m.isConfirmed === false) return false;
      if(m.pending === true || m.unconfirmed === true) return false;
      var st = String(m.status == null ? "" : m.status).toLowerCase();
      if(st === "pending" || st === "draft" || st === "unconfirmed" || st === "streaming" || st === "generating") return false;
      return true;
    }
    function isPaused(m, text){
      if(m && (m.writingScope === "pause" || m.writingScope === "paused" || m.scope === "pause" || m.pause === true || m.paused === true || m.statePaused === true)) return true;
      return /<(?:writingScope|writing_scope)\b[^>]*>\s*pause\s*<\/(?:writingScope|writing_scope)>/i.test(String(text || ""));
    }
    function msgText(m){
      if(typeof m.content === "string") return m.content;
      if(Array.isArray(m.candidates) && m.candidates.length){
        var ci = Number(m.ci) || 0;
        return String(m.candidates[Math.max(0, Math.min(m.candidates.length - 1, ci))] || "");
      }
      return "";
    }
    function rootOf(op){
      try{ var segs = _normSegs(op && op.path); return segs.length ? segs[0] : ""; }catch(e){ return ""; }
    }
    function isUnknownField(doc, op){
      if(!doc || typeof doc !== "object" || !Object.keys(doc).length) return false;
      var root = rootOf(op);
      if(!root) return false;
      return !Object.prototype.hasOwnProperty.call(doc, root);
    }

    var cur = clone(initVars && typeof initVars === "object" && !Array.isArray(initVars) ? initVars : {});
    var initial = clone(cur);
    var list = Array.isArray(messages) ? messages : [];
    var steps = [], ignored = [], skippedOps = [], allErrors = [];
    var totalApplied = 0, totalSkipped = 0;

    for(var i = 0; i < list.length; i++){
      var m = list[i];
      if(!m || typeof m !== "object") continue;
      var role = String(m.role || "").toLowerCase();
      if(role !== "assistant"){
        ignored.push({index: i, mid: m.mid == null ? null : String(m.mid), reason: "not-assistant"});
        continue;
      }
      var text = msgText(m);
      if(isDeleted(m)){
        ignored.push({index: i, mid: m.mid == null ? null : String(m.mid), reason: "deleted"});
        if(/<(?:updatevariable|update)\b/i.test(text) || /<JSONPatch\b/i.test(text)){ totalSkipped++; }
        continue;
      }
      if(!isConfirmed(m)){
        ignored.push({index: i, mid: m.mid == null ? null : String(m.mid), reason: "unconfirmed"});
        if(/<(?:updatevariable|update)\b/i.test(text) || /<JSONPatch\b/i.test(text)){ totalSkipped++; }
        continue;
      }
      var p = parseUpdatePatch(text);
      var ops = p.ops || [];
      var errs = (p.errors || []).slice();
      var step = {index: i, mid: m.mid == null ? null : String(m.mid), paused: false,
        applied: 0, skipped: 0, errors: [], ops: ops.length, skippedOps: []};
      var paused = isPaused(m, text);
      if(paused){
        step.paused = true;
        step.skipped = ops.length + errs.length;
        if(!step.skipped) step.skipped = 1;
        step.errors = errs.slice();
        step.skippedOps = ops.map(function(op, oi){ return {opIndex: oi, op: op, reason: "pause"}; });
        errs.forEach(function(er){ step.errors.push(er); });
        totalSkipped += step.skipped;
        step.snapshot = clone(cur);
        step.vars = clone(cur);
        steps.push(step);
        continue;
      }
      for(var ei = 0; ei < errs.length; ei++){
        var eItem = {index: i, mid: step.mid, reason: "bad-json", error: errs[ei]};
        step.errors.push(errs[ei]);
        step.skippedOps.push(eItem);
        skippedOps.push(eItem);
        allErrors.push({index: i, mid: step.mid, error: errs[ei]});
        step.skipped++;
        totalSkipped++;
      }
      for(var oi = 0; oi < ops.length; oi++){
        var op = ops[oi] || {};
        if(isUnknownField(cur, op)){
          var uReason = "unknown-field:" + String(op.path == null ? "" : op.path);
          var uItem = {index: i, mid: step.mid, opIndex: oi, reason: "unknown-field", path: op.path};
          step.skippedOps.push(uItem);
          skippedOps.push(uItem);
          step.errors.push(uReason);
          allErrors.push({index: i, mid: step.mid, error: uReason});
          step.skipped++;
          totalSkipped++;
          continue;
        }
        if(String(op.op || "").toLowerCase() === "pause"){
          var pItem = {index: i, mid: step.mid, opIndex: oi, reason: "pause", path: op.path};
          step.paused = true;
          step.skippedOps.push(pItem);
          skippedOps.push(pItem);
          step.skipped++;
          totalSkipped++;
          continue;
        }
        var r = applyPatch(cur, [op]);
        if(r.applied > 0){
          step.applied++;
          totalApplied++;
        } else {
          var reason = (r.errors && r.errors[0]) || "not-applied";
          var sItem = {index: i, mid: step.mid, opIndex: oi, reason: reason, path: op.path};
          step.skippedOps.push(sItem);
          skippedOps.push(sItem);
          step.errors.push(reason);
          allErrors.push({index: i, mid: step.mid, error: reason});
          step.skipped++;
          totalSkipped++;
        }
      }
      step.snapshot = clone(cur);
      step.vars = clone(cur);
      steps.push(step);
    }
    var finalVars = clone(cur);
    return {runId: runId, name: name, scope: scopeKey(runId, name),
      initial: initial, vars: clone(finalVars), final: clone(finalVars),
      steps: steps, applied: totalApplied, skipped: totalSkipped,
      skippedOps: skippedOps, errors: allErrors, ignored: ignored};
  }
  /* ---------- AIRP B2: 任意轮状态对比 / 重放落盘 ---------- */
  function _isPlainObj(v){ return !!v && typeof v === "object" && !Array.isArray(v); }
  function _flattenLeaf(obj, prefix, out){
    if(!_isPlainObj(obj)){
      if(prefix) out[prefix] = obj;
      return out;
    }
    var keys = Object.keys(obj);
    if(!keys.length && prefix){ out[prefix] = {}; return out; }
    for(var i = 0; i < keys.length; i++){
      var k = keys[i];
      if(_unsafeKey(k)) continue;
      var v = obj[k], path = prefix ? (prefix + "." + k) : k;
      if(_isPlainObj(v)) _flattenLeaf(v, path, out);
      else out[path] = v;
    }
    return out;
  }
  /* 对比两份变量快照：按叶子路径给出 added / removed / changed 及前后值。 */
  function diffVars(from, to){
    var a = _flattenLeaf(from || {}, "", {});
    var b = _flattenLeaf(to || {}, "", {});
    var seen = {}, paths = [];
    Object.keys(a).concat(Object.keys(b)).forEach(function(p){
      if(!seen[p]){ seen[p] = 1; paths.push(p); }
    });
    paths.sort();
    var changes = [];
    for(var i = 0; i < paths.length; i++){
      var p = paths[i], ha = Object.prototype.hasOwnProperty.call(a, p), hb = Object.prototype.hasOwnProperty.call(b, p);
      if(ha && hb){
        var sa, sb;
        try{ sa = JSON.stringify(a[p]); sb = JSON.stringify(b[p]); }catch(e){ sa = String(a[p]); sb = String(b[p]); }
        if(sa !== sb) changes.push({path: p, before: a[p], after: b[p], kind: "changed"});
      } else if(ha){
        changes.push({path: p, before: a[p], after: undefined, kind: "removed"});
      } else {
        changes.push({path: p, before: undefined, after: b[p], kind: "added"});
      }
    }
    return {changes: changes, changed: changes.length,
      added: changes.filter(function(c){ return c.kind === "added"; }).length,
      removed: changes.filter(function(c){ return c.kind === "removed"; }).length,
      modified: changes.filter(function(c){ return c.kind === "changed"; }).length};
  }
  /* 用 replay 的结果覆盖落盘变量仓（编辑/回溯/重生后重算，零 LLM）。
     与 applyReply 不同：从初始快照顺序重放，不依赖当前存量值；返回前后对比。 */
  function syncReplay(runId, name, messages, initVars, opts){
    opts = opts || {};
    var scope = opts.scope || scopeKey(runId, name);
    var res = replay(runId, name, messages, initVars);
    var out = res.final && typeof res.final === "object" ? res.final : {};
    if(opts.schema){
      try{ clampVars(out, opts.schema); coerceEnums(out, opts.schema); }catch(e){}
    }
    var before = load(scope);
    var diff = diffVars(before, out);
    var changed = diff.changed > 0;
    if(changed || opts.force) save(scope, out);
    return {result: res, scope: scope, vars: out, before: before, changed: changed, diff: diff};
  }
  function _adj(){
    try{ return (root && root.RP_ADJUDICATE) || (typeof RP_ADJUDICATE !== "undefined" ? RP_ADJUDICATE : null); }catch(e){ return null; }
  }
  var _FALLBACK_NONE_RE = /(?:封存|后续幕|未来蓝图|蓝图|底牌|隐藏真相|反派意图|未解锁伏笔|导演私密|sealed|future_act|blueprint|secret_card|trump_card|hidden_truth|villain_intent|unrevealed|director_only|gm_secret)/i;
  var _FALLBACK_READ_RE = /(?:当前幕|剧情阶段|关系阶段|角色身份|已揭晓|只读|act_title|relation_stage|story_stage|readonly|locked)/i;
  function filterForPrompt(vars, opts){
    opts = opts || {};
    var adj = _adj();
    if(adj && typeof adj.filterStateForPrompt === "function"){
      return adj.filterStateForPrompt(vars || {}, opts);
    }
    var hidden = [], readOnly = [], restricted = [];
    function walk(node, prefix){
      if(!node || typeof node !== "object" || Array.isArray(node)) return node;
      var out = {};
      Object.keys(node).forEach(function(k){
        if(_unsafeKey(k)) return;
        var p = prefix ? (prefix + "." + k) : k;
        if(_FALLBACK_NONE_RE.test(p)){ hidden.push({path: p, reason: "permission-none"}); return; }
        var v = node[k];
        if(v && typeof v === "object" && !Array.isArray(v)){
          var sub = walk(v, p);
          if(sub && Object.keys(sub).length) out[k] = sub;
        }else{
          out[k] = v;
          if(_FALLBACK_READ_RE.test(p)) readOnly.push(p);
        }
      });
      return out;
    }
    return {visible: walk(vars || {}, ""), hidden: hidden, readOnly: readOnly, restricted: restricted};
  }
  function formatPromptBlock(vars, opts){
    var res = filterForPrompt(vars || {}, opts);
    var lines = flatVars(res.visible, "", []);
    if(!lines.length) return "";
    var roSet = {};
    (res.readOnly || []).forEach(function(p){ roSet[p] = 1; });
    var rwMap = {};
    (res.restricted || []).forEach(function(r){ if(r && r.path) rwMap[r.path] = r; });
    var out = lines.map(function(line){
      var idx = line.indexOf("：");
      var path = idx >= 0 ? line.slice(0, idx) : line;
      if(roSet[path]) return "- " + line + "（只读，禁止模型修改）";
      if(rwMap[path]){
        var r = rwMap[path];
        var hint = "受限可写";
        if(r.min != null && r.max != null) hint += " " + r.min + ".." + r.max;
        if(r.maxDelta != null) hint += "，单轮≤±" + r.maxDelta;
        if(r.requireEvidence) hint += "，须附本轮原文证据";
        return "- " + line + "（" + hint + "）";
      }
      return "- " + line;
    });
    return "【当前状态变量】\n" + out.join("\n");
  }
  function _stripUpdateBlocks(text){
    return String(text == null ? "" : text).replace(/<(?:updatevariable|update)\b[^>]*>[\s\S]*?<\/(?:updatevariable|update)>/gi, "").trim();
  }
  function applyReply(text, opts){
    opts = opts || {};
    var scope = opts.scope || scopeKey(opts.runId || "", opts.name || "");
    var p = parseUpdatePatch(text);
    if(!p.ops.length) return {changed: false, applied: 0, rejected: [], audit: [], errors: p.errors, scope: scope};
    var cur = load(scope);
    var adj = _adj();
    var policies = opts.permissions || opts.policies || (opts.schema && opts.schema.permissions) || null;
    var enforce = !!(opts.enforcePermissions || opts.strict || policies ||
      (adj && opts.enforcePermissions !== false && opts.runId && _isDistillRun(opts.runId)));
    var transcript = opts.transcript != null ? String(opts.transcript) : _stripUpdateBlocks(text);
    var allowedOps = [], rejected = [], audit = [], errors = p.errors.slice();
    for(var i = 0; i < p.ops.length; i++){
      var op = p.ops[i] || {};
      var segs = _normSegs(op.path);
      var dotPath = segs.join(".");
      var curVal = dotPath ? getVar(cur, dotPath) : undefined;
      if(adj && typeof adj.validateFieldWrite === "function"){
        if(enforce){
          var vr = adj.validateFieldWrite({
            path: dotPath, op: op.op, value: op.value, delta: op.delta,
            current: curVal, evidence: op.evidence || op.reason || "", channel: "vars"
          }, {
            policies: policies, schema: opts.schema, transcript: transcript,
            scope: scope, defaultAccess: opts.defaultAccess || "read",
            clampOnExceed: !!opts.clampOnExceed
          });
          if(vr.auditEntry) audit.push(vr.auditEntry);
          if(!vr.ok){
            rejected.push({opIndex: i, path: dotPath, access: vr.access, reason: vr.reason, detail: vr.detail, proposed: vr.proposed, current: curVal});
            errors.push(vr.reason + ":" + dotPath);
            continue;
          }
          if(vr.clamped){
            var cop = {};
            Object.keys(op).forEach(function(k){ cop[k] = op[k]; });
            cop.op = "replace"; cop.value = vr.acceptedValue;
            allowedOps.push(cop);
          } else {
            allowedOps.push(op);
          }
          continue;
        } else {
          /* 非严格模式（兼容旧导入 ST 卡）仍硬拦截 none 字段，绝不放行封存/底牌改写 */
          var pol0 = adj.resolveFieldPolicy(dotPath, policies, null);
          if(pol0 && pol0.access === "none"){
            var vr0 = adj.validateFieldWrite({
              path: dotPath, op: op.op, value: op.value, current: curVal, evidence: op.evidence || "", channel: "vars"
            }, { policies: policies, scope: scope });
            if(vr0.auditEntry) audit.push(vr0.auditEntry);
            rejected.push({opIndex: i, path: dotPath, access: "none", reason: "permission-none", detail: vr0.detail, proposed: op.value, current: curVal});
            errors.push("permission-none:" + dotPath);
            continue;
          }
        }
      } else if(dotPath && _FALLBACK_NONE_RE.test(dotPath)){
        rejected.push({opIndex: i, path: dotPath, access: "none", reason: "permission-none", detail: "字段权限为 none", proposed: op.value, current: curVal});
        errors.push("permission-none:" + dotPath);
        continue;
      }
      allowedOps.push(op);
    }
    if(!allowedOps.length){
      return {changed: false, applied: 0, rejected: rejected, audit: audit, errors: errors, scope: scope, vars: cur};
    }
    var r = applyPatch(cur, allowedOps);
    if(r.applied && opts.schema){ clampVars(r.doc, opts.schema); coerceEnums(r.doc, opts.schema); }
    if(r.applied) save(scope, r.doc);
    return {changed: r.applied > 0, applied: r.applied, rejected: rejected, audit: audit, errors: errors.concat(r.errors), scope: scope, vars: r.doc};
  }

  /* ---------- EJS-lite（if/else if/else + getvar 表达式） ---------- */
  function _tokensExpr(s){
    var t = [], re = /'([^']*)'|"([^"]*)"|(\d+(?:\.\d+)?)|(===|!==|==|!=|>=|<=|&&|\|\||[<>!()])|([A-Za-z_$][\w$]*)/g, m;
    while((m = re.exec(String(s || "")))){ t.push(m[1] != null ? {t:"str", v:m[1]} : m[2] != null ? {t:"str", v:m[2]} : m[3] != null ? {t:"num", v:Number(m[3])} : m[4] != null ? {t:"op", v:m[4]} : {t:"id", v:m[5]}); }
    return t;
  }
  function evalExpr(expr, vars){
    var toks = _tokensExpr(expr), i = 0;
    function peek(){ return toks[i]; }
    function eat(v){ if(toks[i] && (v == null || toks[i].v === v)){ return toks[i++]; } return null; }
    function prim(){
      var tk = peek();
      if(!tk) return undefined;
      if(tk.t === "num" || tk.t === "str"){ i++; return tk.v; }
      if(tk.t === "op" && tk.v === "("){ i++; var v = orExpr(); eat(")"); return v; }
      if(tk.t === "id"){
        i++;
        if(tk.v === "undefined") return undefined;
        if(tk.v === "true") return true;
        if(tk.v === "false") return false;
        if(tk.v === "null") return null;
        if(peek() && peek().v === "("){
          i++;
          var args = [];
          if(peek() && peek().v !== ")"){ while(true){ args.push(orExpr()); if(!eat(",")) break; } }
          eat(")");
          if(tk.v === "getvar") return getVar(vars, args[0]);
          if(tk.v === "String") return String(args[0] == null ? "" : args[0]);
          if(tk.v === "Number") return Number(args[0]);
          return undefined;
        }
        return undefined;
      }
      i++; return undefined;
    }
    function unary(){ if(peek() && peek().v === "!"){ i++; return !unary(); } return prim(); }
    function rel(){ var l = unary(), tk = peek(); while(tk && tk.t === "op" && /^(>=|<=|>|<)$/.test(tk.v)){ i++; var r = unary(); l = tk.v === ">" ? l > r : tk.v === "<" ? l < r : tk.v === ">=" ? l >= r : l <= r; tk = peek(); } return l; }
    function eq(){ var l = rel(), tk = peek(); while(tk && tk.t === "op" && /^(===|!==|==|!=)$/.test(tk.v)){ i++; var r = rel(); var v = tk.v; l = v === "===" || v === "==" ? l === r : l !== r; tk = peek(); } return l; }
    function andExpr(){ var l = eq(), tk = peek(); while(tk && tk.t === "op" && tk.v === "&&"){ i++; var r = eq(); l = !!l && !!r; tk = peek(); } return l; }
    function orExpr(){ var l = andExpr(), tk = peek(); while(tk && tk.t === "op" && tk.v === "||"){ i++; var r = andExpr(); l = !!l || !!r; tk = peek(); } return l; }
    return orExpr();
  }
  function _ejsTokens(tpl){
    var s = String(tpl == null ? "" : tpl), out = [], re = /<%(=?|_?)([\s\S]*?)%>/g, last = 0, m;
    while((m = re.exec(s))){
      if(m.index > last) out.push({type:"text", v:s.slice(last, m.index)});
      out.push({type:"tag", kind:m[1], code:m[2]});
      last = m.index + m[0].length;
    }
    if(last < s.length) out.push({type:"text", v:s.slice(last)});
    return out;
  }
  function _normCode(tk){
    var c = String(tk.code || "").trim();
    if(tk.kind === "=") return "=" + c;
    c = c.replace(/^_+/, "").replace(/_+$/, "").trim();
    return c;
  }
  function renderEjs(tpl, vars){
    var toks = _ejsTokens(tpl), i = 0;
    function parse(stopOnBrace){
      var out = "";
      while(i < toks.length){
        var tk = toks[i];
        if(tk.type === "text"){ out += tk.v; i++; continue; }
        var code = _normCode(tk);
        if(code.charAt(0) === "="){
          var v = evalExpr(code.slice(1), vars || {});
          i++;
          out += (v == null ? "" : String(v));
          continue;
        }
        if(/^}/.test(code)){
          if(stopOnBrace) return {out: out, stop: code};
          i++; continue;
        }
        if(/^if\s*\(/.test(code)){
          var m = code.match(/^if\s*\((.*)\)\s*\{?\s*$/);
          var cond = m ? m[1] : "false";
          i++;
          var branches = [];
          while(true){
            var r = parse(true);
            branches.push({cond: cond, out: r.out});
            if(r.stop && /^}\s*else\s+if\s*\(/.test(r.stop)){
              var mm = r.stop.match(/^}\s*else\s+if\s*\((.*)\)\s*\{?\s*$/);
              cond = mm ? mm[1] : "false";
              i++; /* consume stop token */
              continue;
            }
            if(r.stop && /^}\s*else\b/.test(r.stop)){
              i++;
              var er = parse(true);
              branches.push({cond: "true", out: er.out});
              if(er.stop && /^}/.test(er.stop)) i++;
              break;
            }
            if(r.stop && /^}/.test(r.stop)){ i++; break; }
            break;
          }
          for(var bi = 0; bi < branches.length; bi++){
            if(evalExpr(branches[bi].cond, vars || {})){ out += branches[bi].out; break; }
          }
          continue;
        }
        i++;
      }
      return {out: out, stop: null};
    }
    var res = parse(false).out;
    /* 去掉未识别的 EJS 标签，避免原文 <% ... %> 进 prompt */
    return res.replace(/<%.*?%>/g, "").replace(/<%_?|_?%>/g, "");
  }
  function renderWorldbook(wb, vars, opts){
    if(!Array.isArray(wb)) return wb;
    var promptVars = null;
    return wb.map(function(e){
      if(!e || typeof e !== "object" || typeof e.content !== "string") return e;
      if(e.content.indexOf("<%") < 0 && e.content.indexOf("format_message_variable") < 0) return e;
      var c = {};
      Object.keys(e).forEach(function(k){ c[k] = e[k]; });
      c.content = renderEjs(e.content, vars || {});
      /* ST 变量宏：只展开过滤掉 none 权限字段后的可见 stat_data，绝不向模型泄封存蓝图/底牌 */
      try{
        if(c.content.indexOf("format_message_variable") >= 0){
          if(!promptVars) promptVars = filterForPrompt(vars || {}, opts).visible;
          c.content = c.content.replace(/\{\{\s*format_message_variable::stat_data\s*\}\}/g, JSON.stringify(promptVars, null, 2));
        }
      }catch(_e){}
      return c;
    });
  }
  /* ---------- 变量规则解析 + 阶段/路线判定（多结局路由的第一层） ---------- */
  function clampVars(doc, schema){
    try{
      var b = schema && schema.bounds;
      if(!b || !doc) return doc;
      Object.keys(b).forEach(function(path){
        var segs = path.split("."), cur = doc;
        if(_hasUnsafeSegs(segs)) return;
        for(var i = 0; i < segs.length - 1; i++){
          if(!cur || typeof cur !== "object") return;
          if(!Object.prototype.hasOwnProperty.call(cur, segs[i])) return;
          cur = cur[segs[i]];
        }
        if(!cur || typeof cur !== "object") return;
        var k = segs[segs.length - 1];
        if(!Object.prototype.hasOwnProperty.call(cur, k) || cur[k] == null) return;
        var n = Number(cur[k]);
        if(isFinite(n)){
          var lo = Number(b[path].min), hi = Number(b[path].max);
          if(isFinite(lo) && n < lo) cur[k] = lo;
          if(isFinite(hi) && n > hi) cur[k] = hi;
        }
      });
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    return doc;
  }

  function coerceEnums(doc, schema){
    try{
      var en = schema && schema.enums;
      if(!en || !doc) return doc;
      Object.keys(en).forEach(function(path){
        var allowed = Array.isArray(en[path]) ? en[path] : [];
        if(!allowed.length) return;
        var segs = path.split("."), cur = doc;
        if(_hasUnsafeSegs(segs)) return;
        for(var i = 0; i < segs.length - 1; i++){
          if(!cur || typeof cur !== "object") return;
          if(!Object.prototype.hasOwnProperty.call(cur, segs[i])) return;
          cur = cur[segs[i]];
        }
        if(!cur || typeof cur !== "object") return;
        var k = segs[segs.length - 1];
        if(!Object.prototype.hasOwnProperty.call(cur, k) || cur[k] == null) return;
        var sval = String(cur[k]).trim();
        if(allowed.indexOf(sval) >= 0) return;
        var hit = "";
        for(var j = 0; j < allowed.length; j++){
          var a = String(allowed[j]);
          if(a && (sval.indexOf(a) >= 0 || a.indexOf(sval) >= 0)){ hit = a; break; }
        }
        if(hit) cur[k] = hit;
      });
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    return doc;
  }

  function parseVarRules(worldbook){
    var out = [];
    try{
      var wb = Array.isArray(worldbook) ? worldbook : [];
      var entry = null;
      for(var i = 0; i < wb.length; i++){
        var e = wb[i] || {}, t = String(e.title || e.name || e.comment || ""), c = String(e.content || "");
        if(/变量(?:更新)?规则/.test(t) || c.indexOf("<变量更新规则>") >= 0){ entry = c; break; }
      }
      if(!entry) return out;
      entry = entry.replace(/<\/?变量更新规则>/g, "").trim();
      var root = parseInitYaml(entry);
      if(root.变量更新规则) root = root.变量更新规则;
      function walk(node, path){
        if(!node || typeof node !== "object" || Array.isArray(node)) return;
        if(node.category && typeof node.category === "object" && !Array.isArray(node.category)){
          var stages = [];
          Object.keys(node.category).forEach(function(k){
            var label = String(node.category[k] || "").split(/[，,。]/)[0].trim();
            var m = String(k).match(/(\d+(?:\.\d+)?)\s*[~～\-]\s*(\d+(?:\.\d+)?)/);
            if(m) stages.push({min:Number(m[1]), max:Number(m[2]), label:label});
            else if(/^>=?|^大于/.test(String(k).trim())){ var n=Number(String(k).replace(/[^\d.]/g,"")); if(isFinite(n)) stages.push({min:n, max:1e12, label:label}); }
            else if(/^<=?|^小于/.test(String(k).trim())){ var n2=Number(String(k).replace(/[^\d.]/g,"")); if(isFinite(n2)) stages.push({min:-1e12, max:n2, label:label}); }
          });
          if(stages.length) out.push({path: path, stages: stages});
          return;
        }
        Object.keys(node).forEach(function(k){ walk(node[k], path ? path + "." + k : k); });
      }
      walk(root, "");
    }catch(e){ console.warn("[fusheng]", e && e.message || e); }
    return out;
  }
  function stageOf(path, value, rules){
    var rl = rules || [];
    for(var i = 0; i < rl.length; i++){
      if(rl[i].path === path || rl[i].path.slice(-path.length - 1) === "." + path){
        var v = Number(value);
        if(!isFinite(v)) return "";
        for(var j = 0; j < rl[i].stages.length; j++){
          var s = rl[i].stages[j];
          if(v >= s.min && v <= s.max) return s.label;
        }
      }
    }
    return "";
  }
  function _maxFor(path, rules, schema){
    try{
      if(schema && schema.bounds && schema.bounds[path] && isFinite(Number(schema.bounds[path].max))) return Number(schema.bounds[path].max);
      var rl = rules || [];
      for(var i = 0; i < rl.length; i++){
        if(rl[i].path === path){
          var m = 0;
          rl[i].stages.forEach(function(s){ if(isFinite(Number(s.max))) m = Math.max(m, Number(s.max)); });
          if(m > 0) return m;
        }
      }
    }catch(e){}
    return 100;
  }
  function inferRoute(vars, rules, schema){
    var rl = rules || [];
    var has = function(suffix){ return rl.some(function(r){ return r.path.slice(-suffix.length) === suffix; }); };
    if(!has("母亲.亲密度") || !has("继父.怀疑度")) return null;
    var close = Number(getVar(vars, "角色状态.母亲.亲密度"));
    var favor = Number(getVar(vars, "角色状态.继父.好感度"));
    var susp = Number(getVar(vars, "角色状态.继父.怀疑度"));
    if(!isFinite(close) || !isFinite(favor) || !isFinite(susp)) return null;
    var mf = _maxFor("角色状态.继父.好感度", rl, schema);
    var ms = _maxFor("角色状态.继父.怀疑度", rl, schema);
    var note = "按卡世界书变量阶段推断，非作者官方结局";
    if(susp >= ms * 0.75 && favor < mf * 0.3) return {name: "家庭破裂线", final: true, note: note, reason: "继父怀疑 ≥" + Math.round(ms * 0.75) + " 且好感 <" + Math.round(mf * 0.3)};
    if(close >= 161 && susp >= ms * 0.75) return {name: "越界暴露线", final: true, note: note, reason: "亲密度 ≥161 且继父怀疑 ≥" + Math.round(ms * 0.75)};
    if(close >= 121 && favor >= mf * 0.6 && susp <= ms * 0.5) return {name: "沉默的特殊家庭", final: true, note: note, reason: "亲密度 ≥121、继父好感 ≥" + Math.round(mf * 0.6) + "、怀疑 ≤" + Math.round(ms * 0.5)};
    if(close >= 81 && susp >= ms * 0.5) return {name: "秘密边缘线", final: false, note: note, reason: "亲密度 ≥81 且继父怀疑 ≥" + Math.round(ms * 0.5)};
    return {name: "日常修复线", final: false, note: note, reason: "尚未跨过关键阈值"};
  }
  var ROUTE_PREFIX = "nd_rp_route_v1::";
  function routeNotice(vars, worldbook, scope, runId, schema){
    try{
      var an = analyze(vars, worldbook, runId, schema);
      if(!an || !an.route) return null;
      var sig = an.route.name + (an.route.final ? "!" : "");
      var key = ROUTE_PREFIX + String(scope || "");
      var ls = _ls();
      var last = ls ? (ls.getItem(key) || "") : "";
      if(sig === last) return null;
      if(ls) ls.setItem(key, sig);
      return {kind: "ending", text: (an.route.final ? "结局路线：" : "结局走向：") + an.route.name, route: an.route};
    }catch(e){ return null; }
  }

  function analyze(vars, worldbook, runId, schema){
    var rules = parseVarRules(worldbook);
    var stages = [];
    rules.forEach(function(r){
      var v = getVar(vars, r.path), st = stageOf(r.path, v, rules);
      if(st) stages.push({path: r.path, value: v, stage: st});
    });
    var route = inferRoute(vars, rules, schema);
    if(!route && runId) route = plotRoute(runId);
    return {rules: rules, stages: stages, route: route};
  }

  function flatVars(vars, prefix, out){
    out = out || [];
    prefix = prefix || "";
    if(!vars || typeof vars !== "object") return out;
    Object.keys(vars).forEach(function(k){
      var v = vars[k], p = prefix ? prefix + "." + k : k;
      if(v && typeof v === "object") flatVars(v, p, out);
      else out.push(p + "：" + (v == null ? "" : v));
    });
    return out;
  }
  /* ---------- 蒸馏剧本打通：好感镜像 + 剧情阶段路线 ---------- */
  function _isDistillRun(runId){
    return !!runId && runId !== "imported" && runId !== "custom";
  }
  function plotRoute(runId){
    try{
      if(!runId || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN || typeof RP_PLOTRUN.listStages !== "function") return null;
      var list = RP_PLOTRUN.listStages(runId) || [];
      if(!list.length) return null;
      var cur = null;
      for(var i = 0; i < list.length; i++){ if(!list[i].finished){ cur = list[i]; break; } }
      var ending = false;
      try{ if(typeof RP_PLOTRUN.bookEnding === "function" && RP_PLOTRUN.bookEnding(runId)) ending = true; }catch(e){}
      if(!cur) cur = list[list.length - 1];
      var idx = list.indexOf(cur);
      return {name: "第" + (idx + 1) + "幕" + (cur.title ? "：" + cur.title : "") + "（" + (cur.done || 0) + "/" + (cur.total || 0) + "）",
        final: ending, note: "蒸馏剧情线阶段（RP_PLOTRUN）", reason: "当前剧情幕进度"};
    }catch(e){ return null; }
  }
  function bootstrapForRun(runId, card){
    var out = {角色状态: {}, 世界状态: {}};
    try{
      var nm = (card && card.name) || "";
      if(nm){
        var f = 0;
        try{ if(typeof RP_WIRING !== "undefined" && RP_WIRING && typeof RP_WIRING.favorOf === "function") f = Number(RP_WIRING.favorOf(runId, nm)) || 0; }catch(e){}
        if(!_unsafeKey(nm)) out.角色状态[nm] = {好感: f};
      }
      try{
        if(typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN && typeof RP_PLOTRUN.listStages === "function"){
          var list = RP_PLOTRUN.listStages(runId) || [], cur = null;
          for(var i = 0; i < list.length; i++){ if(!list[i].finished){ cur = list[i]; break; } }
          if(!cur && list.length) cur = list[list.length - 1];
          if(cur) out.世界状态.剧情阶段 = {当前幕: cur.title || "", 进度: (cur.done || 0) + "/" + (cur.total || 0)};
        }
      }catch(e){}
    }catch(e){}
    return out;
  }
  function mirrorFavor(scope, changes){
    if(!scope || !Array.isArray(changes) || !changes.length) return;
    var v = load(scope);
    if(!v.角色状态 || typeof v.角色状态 !== "object") v.角色状态 = {};
    var changed = false;
    changes.forEach(function(ch){
      if(!ch || !ch.name) return;
      var nm = String(ch.name);
      if(_unsafeKey(nm)) return;
      if(!Object.prototype.hasOwnProperty.call(v.角色状态, nm) || !v.角色状态[nm] || typeof v.角色状态[nm] !== "object") v.角色状态[nm] = {};
      if(ch.total != null && Number(ch.total) !== Number(v.角色状态[nm].好感)){ v.角色状态[nm].好感 = Number(ch.total); changed = true; }
    });
    if(changed) save(scope, v);
  }
  function _runIdOf(card, ctx){
    ctx = ctx || {};
    if(ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId))
      return ctx.runId || ctx.memBudgeted.runId;
    try{ if(typeof CHAT !== "undefined" && CHAT && CHAT.runId) return CHAT.runId; }catch(e){}
    return "";
  }

  function scopeFor(card, ctx){
    ctx = ctx || {};
    if(ctx.varScope) return String(ctx.varScope);
    /* 调用方显式传入的维度优先于全局 CHAT：群聊异步生成期间 CHAT 可能已换会话，
       读(prompt)与写(settleReply)必须用同一份发送期上下文。 */
    var explicit = !!(ctx.chatMode || ctx.mode || ctx.runId || ctx.name || ctx.charName ||
      ctx.members || ctx.travId || ctx.memBudgeted);
    var chat = null;
    if(!explicit){
      try{ if(typeof CHAT !== "undefined" && CHAT) chat = CHAT; }catch(e){}
    }
    var mode = ctx.chatMode || ctx.mode || (chat && chat.mode) || "";
    var runId = ctx.runId || (ctx.memBudgeted && ctx.memBudgeted.runId) || (chat && chat.runId) || "";
    var name = ctx.name || ctx.charName || (ctx.memBudgeted && ctx.memBudgeted.name) ||
      (card && card.name) || (chat && chat.name) || "";
    var members = Array.isArray(ctx.members) ? ctx.members
      : (chat && Array.isArray(chat.members) ? chat.members : null);
    var travId = ctx.travId || (chat && chat.travId) || "";
    if(mode === "group" && Array.isArray(members))
      return scopeKey("group:" + runId, members.map(function(x){ return encodeURIComponent(String(x)); }).sort().join("|"));
    if(mode === "traverse") return scopeKey("trav:" + travId, "");
    if(!explicit && chat) return scopeKey(chat.runId || "imported", chat.name || "");
    return scopeKey(runId, name);
  }
  function ensureForChat(card, ctx){
    var wb = (ctx && ctx.worldbook) || (card && card.worldbook) || [];
    var scope = scopeFor(card, ctx);
    var v = load(scope);
    if(v && Object.keys(v).length) return v;
    var init = initFromWorldbook(wb);
    var rid = _runIdOf(card, ctx);
    if((!init || !Object.keys(init).length) && _isDistillRun(rid)) init = bootstrapForRun(rid, card);
    if(init && Object.keys(init).length){ save(scope, init); return init; }
    return {};
  }


  /* ---------- P2: MVU varSchema -> 实时状态栏模型 ----------
   * 返回可见条目：数值带上下限、枚举显示当前值、阶段标签与结局路线。
   * 纯读，不写盘；无变量设置/无数据时 visible=false，UI 不出现空条。 */
  function _shortVarLabel(path){
    var x = String(path == null ? "" : path).replace(/^stat_data\./, "");
    x = x.replace(/^(?:角色状态|世界状态|关系状态)\./, "");
    x = x.replace(/\./g, "·");
    return x.length > 22 ? x.slice(0, 21) + "…" : x;
  }
  function _varDisplay(v){
    if(typeof v === "number" && isFinite(v)) return String(Math.round(v * 100) / 100);
    if(typeof v === "boolean") return v ? "是" : "否";
    var s = String(v == null ? "" : v).replace(/\s+/g, " ").trim();
    return s.length > 18 ? s.slice(0, 17) + "…" : s;
  }
  function statusBarModel(card, scope, opts){
    try{
      card = card || {}; opts = opts || {};
      var vars = load(scope);
      var wb = Array.isArray(card.worldbook) ? card.worldbook : [];
      var schema = (card.tavernStructure && card.tavernStructure.varSchema) || null;
      var rules = parseVarRules(wb);
      var bounds = (schema && schema.bounds && typeof schema.bounds === "object") ? schema.bounds : {};
      var enums = (schema && schema.enums && typeof schema.enums === "object") ? schema.enums : {};
      var hasBounds = Object.keys(bounds).length > 0, hasEnums = Object.keys(enums).length > 0;
      var hasInit = false;
      if(card.vars && card.vars.initial && Object.keys(card.vars.initial).length) hasInit = true;
      if(!hasInit){
        for(var wi = 0; wi < wb.length; wi++){
          var we = wb[wi] || {}, wt = String(we.title || we.name || we.comment || ""), wc = String(we.content || "");
          if(/(^|\[|【)InitVar|初始化/i.test(wt) || (/^\s*角色状态\s*[:：]/.test(wc) && /:\s*\n/.test(wc + "\n"))){ hasInit = true; break; }
        }
      }
      if(!Object.keys(vars).length) return {visible:false, items:[], route:null};
      if(!rules.length && !hasBounds && !hasEnums && !hasInit) return {visible:false, items:[], route:null};
      var an = analyze(vars, wb, opts.runId || "", schema);
      var items = [], seen = {};
      function addItem(path, kind, stage){
        path = String(path || "");
        if(!path || seen[path]) return;
        var val = getVar(vars, path);
        if(val === undefined || val === null || val === "") return;
        if(val && typeof val === "object") return;
        var mx = null;
        try{ if(bounds[path] && bounds[path].max != null && isFinite(Number(bounds[path].max))) mx = Number(bounds[path].max); }catch(e){}
        if(mx == null && kind === "num") mx = _maxFor(path, rules, schema);
        seen[path] = 1;
        items.push({ path:path, label:_shortVarLabel(path), value:val, valueText:_varDisplay(val),
          kind:kind || "num", max:mx, stage:String(stage || ""),
          enumValues: Array.isArray(enums[path]) ? enums[path].slice(0, 20) : null });
      }
      (an.stages || []).forEach(function(st2){ addItem(st2.path, "num", st2.stage); });
      rules.forEach(function(r){ if(!seen[r.path]) addItem(r.path, "num", stageOf(r.path, getVar(vars, r.path), rules)); });
      Object.keys(bounds).forEach(function(path){ if(!seen[path]) addItem(path, "num", ""); });
      Object.keys(enums).forEach(function(path){ if(!seen[path]) addItem(path, "enum", ""); });
      if(!items.length){
        flatVars(vars).slice(0, 6).forEach(function(line){
          var i = line.indexOf("："); if(i > 0) addItem(line.slice(0, i), "num", "");
        });
      }
      items = items.slice(0, 6);
      if(!items.length) return {visible:false, items:[], route:null};
      return { visible:true, items:items, route:(an && an.route) || null,
        hasRules: rules.length > 0, hasSchema: !!(hasBounds || hasEnums) };
    }catch(e){ console.warn("[fusheng]", e && e.message || e); return {visible:false, items:[], route:null}; }
  }

  return {
    scopeKey: scopeKey, load: load, save: save, parseInitYaml: parseInitYaml, initFromWorldbook: initFromWorldbook,
    ensure: ensure, ensureForChat: ensureForChat, scopeFor: scopeFor,
    applyPatch: applyPatch, parseUpdatePatch: parseUpdatePatch, replay: replay, applyReply: applyReply,
    diffVars: diffVars, syncReplay: syncReplay,
    getVar: getVar, evalExpr: evalExpr, renderEjs: renderEjs, renderWorldbook: renderWorldbook,
    flatVars: flatVars, filterForPrompt: filterForPrompt, formatPromptBlock: formatPromptBlock,
    parseVarRules: parseVarRules, stageOf: stageOf, inferRoute: inferRoute, analyze: analyze,
    routeNotice: routeNotice, bootstrapForRun: bootstrapForRun, mirrorFavor: mirrorFavor, plotRoute: plotRoute,
    clampVars: clampVars, coerceEnums: coerceEnums, statusBarModel: statusBarModel
  };
});
