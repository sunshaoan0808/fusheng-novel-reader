/* RP_SCRIPTAPI — fusheng.* 受控脚本运行时（单E）。
 * - manifest 校验与能力白名单：card.read / vars.read / vars.write /
 *   message.compose / ui.toast / replay.mark。
 * - 默认拒绝授权；按 manifest ∩ grants/authorize 逐能力放行。
 * - 执行隔离：每次运行在独立 vm 上下文，关闭 eval/Function/WASM，
 *   仅注入 JSON 消息桥（宿主函数不暴露、返回值经沙箱 JSON.parse 重建）。
 * - 限额/熔断：脚本大小/超时/调用次数/参数与返回体积/深度/字符串长度；
 *   越权或配额/异常触发熔断，后续运行直接 CIRCUIT_OPEN。
 * - 宿主适配：默认接 RP_VARS（当前 runId+cardName 作用域）与当前卡片
 *   localStorage 的 replay mark 命名空间；不接触真实导入入口（G 单接线）。
 */
(function(root, factory){
  var api = factory(root);
  if(typeof module !== "undefined" && module.exports) module.exports = api;
  if(root) root.RP_SCRIPTAPI = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function(root){
  "use strict";
  var CAPABILITIES = ["card.read", "vars.read", "vars.write", "message.compose", "ui.toast", "replay.mark"];
  var CAP_METHODS = {
    "card.read": { read: 1 },
    "vars.read": { read: 1 },
    "vars.write": { write: 1 },
    "message.compose": { compose: 1 },
    "ui.toast": { toast: 1 },
    "replay.mark": { mark: 1, list: 1 },
  };
  var HARD_LIMITS = {
    timeoutMs: 1000,
    maxApiCalls: 500,
    maxScriptBytes: 262144,
    maxArgsBytes: 32768,
    maxResultBytes: 32768,
    maxStringLength: 8000,
    maxDepth: 20,
    maxMarkers: 200,
    maxMarkerBytes: 4096,
  };
  var DEFAULT_LIMITS = {
    timeoutMs: 200,
    maxApiCalls: 64,
    maxScriptBytes: 131072,
    maxArgsBytes: 16384,
    maxResultBytes: 16384,
    maxStringLength: 4000,
    maxDepth: 16,
    maxMarkers: 100,
    maxMarkerBytes: 2048,
  };
  var LIMIT_KEYS = Object.keys(HARD_LIMITS);
  var MARK_PREFIX = "nd_rp_replay_marks_v1::";

  var vmMod = null;
  try { if(typeof require === "function") vmMod = require("vm"); } catch(e) { vmMod = null; }
  function getVm(){
    if(vmMod) return vmMod;
    if(root && root.__RP_SCRIPTAPI_VM__) return root.__RP_SCRIPTAPI_VM__;
    return null;
  }

  function isPlainObj(x){
    return !!x && typeof x === "object" && !Array.isArray(x);
  }
  function isUnsafeKey(k){
    k = String(k == null ? "" : k);
    return k === "__proto__" || k === "constructor" || k === "prototype";
  }
  function hasOwn(o, k){ return Object.prototype.hasOwnProperty.call(o, k); }
  function isPosInt(n){ return typeof n === "number" && isFinite(n) && n > 0 && Math.floor(n) === n; }

  function validateManifest(raw){
    var errors = [];
    if(!isPlainObj(raw)) return { ok: false, errors: ["manifest:not-object"] };
    var m = {};
    if(typeof raw.id !== "string" || !raw.id.trim() || raw.id.length > 80) errors.push("manifest.id");
    else m.id = raw.id.trim();
    if(typeof raw.name !== "string" || !raw.name.trim() || raw.name.length > 120) errors.push("manifest.name");
    else m.name = raw.name.trim();
    if(typeof raw.version !== "string" || !/^[0-9A-Za-z][0-9A-Za-z._+-]{0,39}$/.test(raw.version)) errors.push("manifest.version");
    else m.version = raw.version;
    if(raw.apiVersion !== undefined && raw.apiVersion !== 1) errors.push("manifest.apiVersion");
    m.apiVersion = 1;
    if(!Array.isArray(raw.capabilities)) errors.push("manifest.capabilities");
    else {
      if(raw.capabilities.length > CAPABILITIES.length) errors.push("manifest.capabilities.too-many");
      var seen = {};
      m.capabilities = [];
      raw.capabilities.forEach(function(c){
        if(typeof c !== "string" || CAPABILITIES.indexOf(c) < 0) errors.push("manifest.capability.unknown:" + String(c));
        else if(seen[c]) errors.push("manifest.capability.duplicate:" + c);
        else { seen[c] = 1; m.capabilities.push(c); }
      });
    }
    m.limits = {};
    if(raw.limits !== undefined){
      if(!isPlainObj(raw.limits)) errors.push("manifest.limits");
      else {
        Object.keys(raw.limits).forEach(function(k){
          if(LIMIT_KEYS.indexOf(k) < 0) errors.push("manifest.limits.unknown:" + k);
          else if(!isPosInt(raw.limits[k])) errors.push("manifest.limits." + k);
          else m.limits[k] = raw.limits[k];
        });
      }
    }
    m.resources = [];
    if(raw.resources !== undefined){
      if(!Array.isArray(raw.resources)) errors.push("manifest.resources");
      else if(raw.resources.length > 64) errors.push("manifest.resources.too-many");
      else {
        raw.resources.forEach(function(r, i){
          if(typeof r === "string"){
            if(r.length > 256) errors.push("manifest.resources[" + i + "]");
            else m.resources.push(r);
          } else if(isPlainObj(r) && typeof r.path === "string" && r.path.length <= 255){
            if(r.size !== undefined && !(typeof r.size === "number" && isFinite(r.size) && r.size >= 0 && r.size <= 2 * 1024 * 1024)) errors.push("manifest.resources[" + i + "].size");
            else m.resources.push({ path: r.path, type: typeof r.type === "string" ? r.type.slice(0, 40) : "", size: r.size });
          } else errors.push("manifest.resources[" + i + "]");
        });
      }
    }
    if(errors.length) return { ok: false, errors: errors };
    return { ok: true, manifest: m, errors: [] };
  }

  function resolveLimits(manifestLimits){
    var out = {};
    LIMIT_KEYS.forEach(function(k){
      var hard = HARD_LIMITS[k], def = DEFAULT_LIMITS[k];
      var req = manifestLimits && manifestLimits[k];
      out[k] = (isPosInt(req) && req < hard) ? req : Math.min(def, hard);
      if(isPosInt(req) && req >= hard) out[k] = hard;
    });
    return out;
  }

  function setPathSafe(obj, segs, value){
    var cur = obj;
    for(var i = 0; i < segs.length - 1; i++){
      var k = segs[i];
      if(!hasOwn(cur, k) || !isPlainObj(cur[k])) cur[k] = {};
      cur = cur[k];
    }
    cur[segs[segs.length - 1]] = value;
  }
  function getPathSafe(obj, segs){
    var cur = obj;
    for(var i = 0; i < segs.length; i++){
      if(!cur || typeof cur !== "object" || !hasOwn(cur, segs[i])) return undefined;
      cur = cur[segs[i]];
    }
    return cur;
  }
  function pickAllowed(rootDoc, allowedPaths){
    var out = {};
    (allowedPaths || []).forEach(function(p){
      var segs = String(p).split(".").filter(Boolean);
      if(!segs.length) return;
      var v = getPathSafe(rootDoc, segs);
      if(v !== undefined) setPathSafe(out, segs, v);
    });
    return out;
  }

  function createRuntime(opts){
    opts = opts || {};
    var vr = validateManifest(opts.manifest);
    if(!vr.ok) {
      var me = new Error("invalid manifest: " + vr.errors.join(","));
      me.code = "MANIFEST_INVALID";
      throw me;
    }
    var manifest = vr.manifest;
    Object.freeze(manifest.capabilities);
    Object.freeze(manifest.resources);
    Object.freeze(manifest);
    var limits = resolveLimits(manifest.limits);
    Object.freeze(limits);
    var grants = Array.isArray(opts.grants) ? opts.grants.slice() : null;
    var authorizeFn = typeof opts.authorize === "function" ? opts.authorize : null;
    var cardId = String(opts.cardId || (opts.card && opts.card.id) || "");
    var cardName = String(opts.cardName || (opts.card && opts.card.name) || cardId || "");
    var runId = String(opts.runId || "imported");
    var allowedVarPaths = Array.isArray(opts.allowedVarPaths) ? opts.allowedVarPaths.map(String) : null;
    var card = opts.card || {};
    var V = root && root.RP_VARS;
    var scope = V && typeof V.scopeKey === "function" ? V.scopeKey(runId, cardName) : (runId + "::" + cardName);
    var rt = {
      manifest: manifest,
      limits: limits,
      state: { tripped: false, reason: null, tripCode: null, runs: 0, calls: 0, denials: 0, errors: 0 },
      audit: [],
      toasts: [],
      composed: [],
      marks: [],
    };
    var memVars = null;
    var memMarks = [];

    function trip(code){
      rt.state.tripped = true;
      rt.state.tripCode = code || "TRIPPED";
      rt.state.reason = code || "TRIPPED";
    }
    function errEnv(code, message){
      return JSON.stringify({ ok: false, error: { code: code, message: String(message || code).slice(0, 240) } });
    }
    function okEnv(value){
      var out;
      try { out = JSON.stringify({ ok: true, value: value === undefined ? null : value }); }
      catch(e){ trip("LIMIT_OUTPUT"); return errEnv("LIMIT_OUTPUT", "result not serializable"); }
      if(out.length > limits.maxResultBytes * 2 + 64){ trip("LIMIT_OUTPUT"); return errEnv("LIMIT_OUTPUT", "result too large"); }
      return out;
    }
    function checkJsonValue(v, depth, rejectUnsafe){
      if(depth > limits.maxDepth) return "LIMIT_ARGS";
      if(typeof v === "string"){
        if(v.length > limits.maxStringLength) return "LIMIT_ARGS";
        return null;
      }
      if(v === null || typeof v === "boolean" || typeof v === "number"){
        if(typeof v === "number" && !isFinite(v)) return "BAD_ARGS";
        return null;
      }
      if(Array.isArray(v)){
        if(v.length > limits.maxStringLength) return "LIMIT_ARGS";
        for(var i = 0; i < v.length; i++){
          var er = checkJsonValue(v[i], depth + 1, rejectUnsafe);
          if(er) return er;
        }
        return null;
      }
      if(typeof v === "object"){
        var keys = Object.keys(v);
        if(keys.length > limits.maxStringLength) return "LIMIT_ARGS";
        for(var j = 0; j < keys.length; j++){
          if(rejectUnsafe && isUnsafeKey(keys[j])) return "PERMISSION_DENIED";
          if(keys[j].length > 128) return "LIMIT_ARGS";
          var e2 = checkJsonValue(v[keys[j]], depth + 1, rejectUnsafe);
          if(e2) return e2;
        }
        return null;
      }
      return "BAD_ARGS";
    }
    function parseVarPath(path){
      if(typeof path !== "string" || !path || path.length > 200) return { code: "BAD_ARGS" };
      var segs = path.split(".");
      if(!segs.length) return { code: "BAD_ARGS" };
      for(var i = 0; i < segs.length; i++){
        if(!segs[i] || segs[i].length > 64 || isUnsafeKey(segs[i])) return { code: (segs[i] && isUnsafeKey(segs[i])) ? "PERMISSION_DENIED" : "BAD_ARGS" };
      }
      if(segs.length > limits.maxDepth) return { code: "LIMIT_ARGS" };
      if(segs[0] === "stat_data") segs = segs.slice(1);
      if(!segs.length) return { code: "BAD_ARGS" };
      var norm = segs.join(".");
      if(allowedVarPaths){
        var allowed = allowedVarPaths.some(function(p){
          var q = String(p).replace(/^stat_data\./, "");
          return norm === q || norm.indexOf(q + ".") === 0;
        });
        if(!allowed) return { code: "PERMISSION_DENIED" };
      }
      return { ok: true, segs: segs, norm: norm };
    }
    function loadVarsDoc(){
      if(opts.varsAdapter && typeof opts.varsAdapter.read === "function"){
        try { return opts.varsAdapter.read({ runId: runId, cardId: cardId, cardName: cardName }) || {}; } catch(e) { return {}; }
      }
      if(V && typeof V.load === "function"){
        try { return V.load(scope) || {}; } catch(e) { return {}; }
      }
      return memVars || (memVars = {});
    }
    function writeVar(normPath, segs, value){
      if(opts.varsAdapter && typeof opts.varsAdapter.write === "function"){
        var wr = opts.varsAdapter.write(normPath, value, { runId: runId, cardId: cardId, cardName: cardName });
        if(!isPlainObj(wr)) return { applied: 1, errors: [] };
        if(wr.rejected === true || wr.ok === false){
          return { applied: 0, rejected: true, code: String(wr.code || "WRITE_REJECTED"), errors: wr.errors || [wr.code || "WRITE_REJECTED"] };
        }
        return { applied: Number(wr.applied) || 0, errors: wr.errors || [], rejected: false };
      }
      if(V && typeof V.applyPatch === "function" && typeof V.save === "function"){
        var doc = loadVarsDoc();
        var r = V.applyPatch(doc, [{ op: "replace", path: "/" + segs.join("/"), value: value }]);
        if(r.applied > 0) V.save(scope, r.doc);
        return { applied: r.applied, errors: r.errors || [] };
      }
      if(!memVars) memVars = {};
      setPathSafe(memVars, segs, value);
      return { applied: 1, errors: [] };
    }
    function markKey(){
      return MARK_PREFIX + encodeURIComponent(runId) + "::" + encodeURIComponent(cardName || cardId);
    }
    function loadMarks(){
      if(opts.marksAdapter && typeof opts.marksAdapter.read === "function"){
        try { var a = opts.marksAdapter.read({ runId: runId, cardId: cardId, cardName: cardName }); return Array.isArray(a) ? a : []; } catch(e) { return []; }
      }
      var ls = null;
      try { ls = root && root.localStorage; } catch(e) {}
      if(ls && typeof ls.getItem === "function"){
        try {
          var raw = ls.getItem(markKey());
          var arr = raw ? JSON.parse(raw) : [];
          return Array.isArray(arr) ? arr : [];
        } catch(e) { return []; }
      }
      return memMarks;
    }
    function saveMarks(arr){
      if(opts.marksAdapter && typeof opts.marksAdapter.write === "function"){
        try { opts.marksAdapter.write(arr, { runId: runId, cardId: cardId, cardName: cardName }); } catch(e) {}
        return;
      }
      var ls = null;
      try { ls = root && root.localStorage; } catch(e) {}
      if(ls && typeof ls.setItem === "function"){
        try { ls.setItem(markKey(), JSON.stringify(arr)); return; } catch(e) {}
      }
      memMarks = arr;
    }
    function isGranted(cap){
      if(CAPABILITIES.indexOf(cap) < 0) return false;
      if(manifest.capabilities.indexOf(cap) < 0) return false;
      var allowed = false;
      if(grants) allowed = grants.indexOf(cap) >= 0;
      if(authorizeFn){
        try {
          var a = authorizeFn(cap, { id: manifest.id, name: manifest.name, version: manifest.version });
          if(a) allowed = true;
        } catch(e){ allowed = false; }
      }
      return allowed;
    }
    function publicCard(){
      var c = card || {};
      var f = isPlainObj(c.fields) ? c.fields : {};
      function s(v, max){ return String(v == null ? "" : v).slice(0, max || limits.maxStringLength); }
      return {
        id: s(c.id != null ? c.id : cardId, 128),
        name: s(c.name != null ? c.name : cardName, 200),
        scenario: s(c.scenario, limits.maxStringLength),
        description: s(c.description != null ? c.description : f.core_identity, limits.maxStringLength),
        personality: s(f.core_traits, limits.maxStringLength),
        creator: s(c.creator, 200),
        version: s(c.characterVersion != null ? c.characterVersion : c.version, 80),
      };
    }

    function dispatch(payload){
      if(rt.state.tripped) return errEnv("CIRCUIT_OPEN", "runtime circuit open");
      if(typeof payload !== "string" || payload.length > limits.maxArgsBytes){
        trip("LIMIT_ARGS");
        return errEnv("LIMIT_ARGS", "arguments too large");
      }
      rt.state.calls++;
      if(rt.state.calls > limits.maxApiCalls){
        trip("QUOTA_CALLS");
        return errEnv("QUOTA_CALLS", "api call quota exceeded");
      }
      var req;
      try { req = JSON.parse(payload); } catch(e){ trip("BAD_ARGS"); return errEnv("BAD_ARGS", "malformed request"); }
      if(!isPlainObj(req) || typeof req.cap !== "string" || typeof req.method !== "string" || !Array.isArray(req.args)){
        trip("BAD_ARGS");
        return errEnv("BAD_ARGS", "malformed request");
      }
      var cap = req.cap, method = req.method, args = req.args;
      if(!CAP_METHODS[cap] || !CAP_METHODS[cap][method]) return errEnv("BAD_ARGS", "unknown method");
      if(!isGranted(cap)){
        rt.state.denials++;
        rt.audit.push({ at: Date.now(), cap: cap, method: method, denied: true });
        return errEnv("PERMISSION_DENIED", "capability not granted: " + cap);
      }
      var argErr = checkJsonValue(args, 0, false);
      if(argErr){
        if(argErr === "LIMIT_ARGS") trip("LIMIT_ARGS");
        return errEnv(argErr, "bad arguments");
      }
      rt.audit.push({ at: Date.now(), cap: cap, method: method });
      try {
        if(cap === "card.read"){
          if(args.length > 1) return errEnv("BAD_ARGS", "too many arguments");
          if(args.length === 1 && args[0] != null && String(args[0]) !== cardId) return errEnv("CARD_SCOPE", "cross-card read denied");
          return okEnv(publicCard());
        }
        if(cap === "vars.read"){
          if(args.length > 1) return errEnv("BAD_ARGS", "too many arguments");
          var doc = loadVarsDoc();
          if(args.length === 0 || args[0] == null){
            var full = allowedVarPaths ? pickAllowed(doc, allowedVarPaths) : doc;
            return okEnv(full);
          }
          var pr = parseVarPath(args[0]);
          if(!pr.ok) return errEnv(pr.code, "invalid or forbidden var path");
          var val = getPathSafe(doc, pr.segs);
          return okEnv(val === undefined ? null : val);
        }
        if(cap === "vars.write"){
          if(args.length !== 2) return errEnv("BAD_ARGS", "vars.write(path,value) requires 2 args");
          var pw = parseVarPath(args[0]);
          if(!pw.ok) return errEnv(pw.code, "invalid or forbidden var path");
          var verr = checkJsonValue(args[1], 0, true);
          if(verr){
            if(verr === "LIMIT_ARGS") trip("LIMIT_ARGS");
            return errEnv(verr, "invalid var value");
          }
          var wr = writeVar(pw.norm, pw.segs, args[1]);
          rt.audit[rt.audit.length - 1].path = pw.norm;
          rt.audit[rt.audit.length - 1].bytes = JSON.stringify(args[1]).length;
          if(wr && wr.rejected){
            rt.audit[rt.audit.length - 1].rejected = true;
            rt.audit[rt.audit.length - 1].code = wr.code || "WRITE_REJECTED";
            return errEnv(wr.code || "WRITE_REJECTED", "var write rejected");
          }
          return okEnv({ applied: wr.applied, errors: wr.errors || [] });
        }
        if(cap === "message.compose"){
          if(args.length < 1 || args.length > 2) return errEnv("BAD_ARGS", "message.compose(text)");
          if(typeof args[0] !== "string" || !args[0].trim()) return errEnv("BAD_ARGS", "empty message");
          var draft = { role: "assistant", content: args[0], confirmRequired: true };
          rt.composed.push(draft);
          var comp = opts.onCompose || (opts.host && opts.host.compose);
          if(typeof comp === "function") comp(draft);
          return okEnv(draft);
        }
        if(cap === "ui.toast"){
          if(args.length !== 1 || typeof args[0] !== "string" || !args[0].trim()) return errEnv("BAD_ARGS", "toast text");
          rt.toasts.push(args[0]);
          var toastFn = opts.onToast || (opts.host && opts.host.toast);
          if(typeof toastFn === "function") toastFn(args[0]);
          return okEnv(true);
        }
        if(cap === "replay.mark"){
          var marks = loadMarks();
          if(method === "list"){
            if(args.length !== 0) return errEnv("BAD_ARGS", "list takes no arguments");
            return okEnv(marks.slice(0, limits.maxMarkers));
          }
          if(args.length !== 2) return errEnv("BAD_ARGS", "replay.mark(key,value)");
          var key = args[0];
          if(typeof key !== "string" || !key || key.length > 128 || isUnsafeKey(key)) return errEnv("PERMISSION_DENIED", "invalid mark key");
          var mb = 0;
          try { mb = JSON.stringify(args[1]).length; } catch(e) { return errEnv("BAD_ARGS", "bad mark value"); }
          if(mb > limits.maxMarkerBytes){ trip("LIMIT_ARGS"); return errEnv("LIMIT_ARGS", "mark value too large"); }
          if(marks.length >= limits.maxMarkers){ trip("QUOTA_MARKERS"); return errEnv("QUOTA_MARKERS", "too many replay marks"); }
          var seq = marks.reduce(function(mx, x){ return Math.max(mx, Number(x && x.seq) || 0); }, 0) + 1;
          var rec = { seq: seq, key: key, value: args[1], at: Date.now() };
          marks.push(rec);
          saveMarks(marks);
          rt.marks.push(rec);
          return okEnv({ seq: seq, key: key });
        }
        return errEnv("BAD_ARGS", "unknown operation");
      } catch(e){
        rt.state.errors++;
        return errEnv("HOST_ERROR", e && e.message || "host error");
      }
    }

    function run(source){
      if(rt.state.tripped){
        return { ok: false, error: { code: "CIRCUIT_OPEN", message: "runtime circuit open" }, tripped: true, state: rt.state };
      }
      if(typeof source === "function") source = "return (" + String(source) + ")();";
      if(typeof source !== "string" || !source.length){
        trip("BAD_SCRIPT");
        return { ok: false, error: { code: "BAD_SCRIPT", message: "empty script" }, tripped: true, state: rt.state };
      }
      if(source.length > limits.maxScriptBytes){
        trip("LIMIT_SCRIPT");
        return { ok: false, error: { code: "LIMIT_SCRIPT", message: "script too large" }, tripped: true, state: rt.state };
      }
      var vm = getVm();
      if(!vm || typeof vm.createContext !== "function"){
        trip("ISOLATION_UNAVAILABLE");
        return { ok: false, error: { code: "ISOLATION_UNAVAILABLE", message: "vm isolation unavailable" }, tripped: true, state: rt.state };
      }
      rt.state.runs++;
      var started = Date.now();
      var sandboxGlobal = Object.create(null);
      var ctx;
      try {
        ctx = vm.createContext(sandboxGlobal, { codeGeneration: { strings: false, wasm: false } });
      } catch(e) {
        trip("ISOLATION_UNAVAILABLE");
        return { ok: false, error: { code: "ISOLATION_UNAVAILABLE", message: "context creation failed" }, tripped: true, state: rt.state };
      }
      var bootstrap = "(function(dispatch, manifestJson){\n" +
        "'use strict';\n" +
        "function call(cap, method, args){\n" +
        "  var req;\n" +
        "  try { req = JSON.stringify({ cap: cap, method: method, args: args }); }\n" +
        "  catch(e) { var be = new Error('bad arguments'); be.code = 'BAD_ARGS'; throw be; }\n" +
        "  var raw;\n" +
        "  try { raw = dispatch(req); }\n" +
        "  catch(e) { var he = new Error('host call failed'); he.code = 'HOST_ERROR'; throw he; }\n" +
        "  if(typeof raw !== 'string'){ var re = new Error('bad host response'); re.code = 'HOST_ERROR'; throw re; }\n" +
        "  var res = JSON.parse(raw);\n" +
        "  if(!res || !res.ok){\n" +
        "    var err = new Error((res && res.error && res.error.message) || 'denied');\n" +
        "    err.code = (res && res.error && res.error.code) || 'ERROR';\n" +
        "    throw err;\n" +
        "  }\n" +
        "  return res.value;\n" +
        "}\n" +
        "function group(defs){\n" +
        "  var o = {};\n" +
        "  Object.keys(defs).forEach(function(name){\n" +
        "    var d = defs[name];\n" +
        "    o[name] = function(){ var a = []; for(var i = 0; i < arguments.length; i++) a.push(arguments[i]); return call(d[0], d[1], a); };\n" +
        "  });\n" +
        "  return Object.freeze(o);\n" +
        "}\n" +
        "var m = JSON.parse(manifestJson);\n" +
        "var api = Object.freeze({\n" +
        "  version: 'fusheng-scriptapi/1',\n" +
        "  manifest: Object.freeze(m),\n" +
        "  card: group({ read: ['card.read', 'read'] }),\n" +
        "  vars: group({ read: ['vars.read', 'read'], write: ['vars.write', 'write'] }),\n" +
        "  message: group({ compose: ['message.compose', 'compose'] }),\n" +
        "  ui: group({ toast: ['ui.toast', 'toast'] }),\n" +
        "  replay: group({ mark: ['replay.mark', 'mark'], list: ['replay.mark', 'list'] })\n" +
        "});\n" +
        "return api;\n" +
        "})";
      var apiObj;
      try {
        ctx.__sapi_dispatch = dispatch;
        var factory = vm.runInContext(bootstrap, ctx, { filename: "fusheng-bootstrap.js" });
        apiObj = factory(ctx.__sapi_dispatch, JSON.stringify(manifest));
        try { delete ctx.__sapi_dispatch; } catch(e) { ctx.__sapi_dispatch = undefined; }
        Object.defineProperty(ctx, "fusheng", { value: apiObj, writable: false, enumerable: true, configurable: false });
      } catch(e) {
        trip("ISOLATION_ERROR");
        return { ok: false, error: { code: "ISOLATION_ERROR", message: "bootstrap failed" }, tripped: true, state: rt.state };
      }
      var wrapped = "(function(){\n'use strict';\nvar __fn = function(fusheng){\n'use strict';\n" +
        source + "\n};\nvar __r = __fn(fusheng);\nif(__r === undefined) __r = null;\nreturn JSON.stringify(__r);\n})()";
      var raw;
      try {
        raw = vm.runInContext(wrapped, ctx, { timeout: limits.timeoutMs, filename: "fusheng-script.js" });
      } catch(e) {
        var isTimeout = !!(e && (e.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out|timeout/i.test(String(e.message || ""))));
        var code = isTimeout ? "TIMEOUT" : "EXECUTION_ERROR";
        if(!isTimeout && rt.state.tripped && rt.state.tripCode) code = rt.state.tripCode;
        else if(!isTimeout && e && typeof e.code === "string" && /^[A-Z][A-Z0-9_]{1,48}$/.test(e.code)) code = e.code;
        rt.state.errors++;
        trip(code);
        return {
          ok: false,
          error: { code: code, message: isTimeout ? "script execution timed out" : String(e && e.message || "execution error").slice(0, 200) },
          tripped: true, elapsedMs: Date.now() - started, state: rt.state,
        };
      }
      if(rt.state.tripped){
        var tc = rt.state.tripCode || "TRIPPED";
        return { ok: false, error: { code: tc, message: "quota/violation tripped runtime" }, tripped: true, elapsedMs: Date.now() - started, state: rt.state };
      }
      if(typeof raw !== "string"){
        trip("EXECUTION_ERROR");
        return { ok: false, error: { code: "EXECUTION_ERROR", message: "result must be JSON-serializable" }, tripped: true, elapsedMs: Date.now() - started, state: rt.state };
      }
      if(raw.length > limits.maxResultBytes){
        trip("LIMIT_OUTPUT");
        return { ok: false, error: { code: "LIMIT_OUTPUT", message: "result too large" }, tripped: true, elapsedMs: Date.now() - started, state: rt.state };
      }
      var value;
      try { value = JSON.parse(raw); }
      catch(e){
        trip("EXECUTION_ERROR");
        return { ok: false, error: { code: "EXECUTION_ERROR", message: "result parse failed" }, tripped: true, elapsedMs: Date.now() - started, state: rt.state };
      }
      return {
        ok: true, value: value, elapsedMs: Date.now() - started,
        calls: rt.state.calls, tripped: false, state: rt.state,
        toasts: rt.toasts.slice(), composed: rt.composed.slice(), marks: rt.marks.slice(),
      };
    }

    rt.run = run;
    rt.isGranted = isGranted;
    rt.card = Object.freeze(publicCard());
    return rt;
  }

  return {
    CAPABILITIES: CAPABILITIES.slice(),
    HARD_LIMITS: HARD_LIMITS,
    DEFAULT_LIMITS: DEFAULT_LIMITS,
    validateManifest: validateManifest,
    createRuntime: createRuntime,
  };
});
