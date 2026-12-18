/* RP_RULES：写作规则库 / 资料方案 / 快捷指令（纯函数，无 DOM、无网络、零依赖）。
 * 同时保留旧有的 Horon P0 合同（统一事件 / 门禁结果 / 规则审计 / 通知队列），
 * 供 plotrun / assistant / study / wiring 等现有调用方继续使用；两套接口互不冲突。
 *
 * 写作规则库：
 *   - 规则：{id,name,groupId,type,content,enabled,scope,characterKey,position,depth,role,
 *           addToCheck,autoQuestion}
 *   - 类型默认：style→prompt/system/0，restriction→chat/system/0，other→before/system/0
 *   - 方案解析：角色绑定方案 > 默认方案 > 总库（无方案时）；命中空方案不回退总库
 *   - 快捷指令：off / once / always；once 通过 pendingInstructionIds 在下一轮消费
 *   - 存储前缀：nd_rp_rules_v1::（状态）与 nd_rp_rules_plans_v1::（资料方案）
 *   - 导入导出：exportFormat + formatVersion:1；非法 type/position/role 统一规范化
 *     （type 非法→other，position 非法→该类型默认位置，role 非法→system）
 *   - 未知字段一律忽略；pending 指令与任何额外密钥字段不会进入导出/导入结果。
 *
 * 旧有 Horon P0 合同（保留）：
 *   统一事件 / 门禁结果 / 规则审计 / 通知队列（2026-12-14，Horon P0 借鉴）。
 * 纯 JS、零 DOM、零网络；不引入 Horon 的 SQLite 图数据库。
 *
 * 四层边界：
 *   1) 事件输入：emit(type, payload, scope)  —— 只记录事实，不推导状态；
 *   2) 门禁结果：result(ruleId, ok, {reason, missing, evidence, retry, status})
 *      —— 所有规则/门禁统一返回结构，禁止只给布尔值；
 *   3) 规则审计：note(ruleId, outcome, detail) / auditReport()
 *      —— 命中(hit)、拦截(blocked)、用户解锁绕过(bypass)、执行失败(error)，
 *         并按 30 天沉默 / 从未触发 / 高频噪声 / 失败 分类；
 *   4) 通知队列：enqueue / pending / drain / ack / fail + capture/isCurrent
 *      —— 每个会话独立队列与代次，消费失败保留重试，迟到回调由代次校验拦下。
 *
 * 存储：localStorage 三个小键（nd_rule_audit_v1 / nd_rule_events_v1 / nd_rule_queue_v1），
 * 任何异常都静默降级为内存副本，不阻塞主流程。派生状态（门禁结论）每次现算，不落盘。 */
;(function (root) {
var legacy = (function () {
  "use strict";

  var AUDIT_KEY = "nd_rule_audit_v1";
  var EVENT_KEY = "nd_rule_events_v1";
  var QUEUE_KEY = "nd_rule_queue_v1";
  var MAX_EVENTS = 200;
  var MAX_QUEUE = 100;
  var STALE_MS = 30 * 24 * 3600 * 1000;
  var NOISY_HITS = 50;

  var mem = { events: null, audit: null, queue: null };
  var memSeq = {};
  var memGen = {};
  var idSeq = 0;

  function now() { return Date.now(); }
  function clone(v) { try { return v == null ? v : JSON.parse(JSON.stringify(v)); } catch (e) { return v; } }
  function warn(e) { try { console.warn('[fusheng]', e && e.message || e); } catch (e2) { /* noop */ } }
  function lsGet(key) {
    try {
      if (typeof localStorage === "undefined") return null;
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : null;
    } catch (e) { warn(e); return null; }
  }
  function lsSet(key, val) {
    try {
      if (typeof localStorage === "undefined") return;
      localStorage.setItem(key, JSON.stringify(val));
    } catch (e) { warn(e); }
  }
  function scopeKey(scope) {
    var s = String(scope == null ? "" : scope).trim();
    return s || "global";
  }
  function newId(prefix) {
    idSeq += 1;
    return prefix + now().toString(36) + idSeq.toString(36);
  }

  /* ---------- 1) 统一门禁结果 ---------- */
  function result(ruleId, ok, opts) {
    opts = opts || {};
    return {
      ok: !!ok,
      ruleId: String(ruleId || ""),
      status: opts.status || (ok ? "allowed" : "blocked"),
      reason: String(opts.reason == null ? "" : opts.reason),
      missing: Array.isArray(opts.missing) ? opts.missing.slice() : [],
      evidence: (opts.evidence && typeof opts.evidence === "object") ? clone(opts.evidence) : {},
      retry: String(opts.retry == null ? "" : opts.retry),
      at: opts.at != null ? opts.at : now()
    };
  }
  function isResult(r) {
    return !!(r && typeof r === "object" &&
      typeof r.ruleId === "string" && typeof r.ok === "boolean" && typeof r.status === "string");
  }

  /* ---------- 2) 事件总线（只记事实，不持久化派生状态） ---------- */
  function loadEvents() {
    if (!mem.events) {
      var v = lsGet(EVENT_KEY);
      mem.events = Array.isArray(v) ? v : [];
    }
    return mem.events;
  }
  function saveEvents() {
    if (mem.events && mem.events.length > MAX_EVENTS) mem.events.splice(0, mem.events.length - MAX_EVENTS);
    lsSet(EVENT_KEY, mem.events || []);
  }
  function nextSeq(scope) {
    var k = scopeKey(scope);
    memSeq[k] = (memSeq[k] || 0) + 1;
    return memSeq[k];
  }
  function emit(type, payload, scope) {
    if (!type) return null;
    var sc = scopeKey(scope);
    var ev = {
      id: newId("ev"),
      type: String(type),
      seq: nextSeq(sc),
      scope: sc,
      at: now(),
      payload: (payload && typeof payload === "object") ? clone(payload) : {}
    };
    var list = loadEvents();
    list.push(ev);
    if (list.length > MAX_EVENTS) list.splice(0, list.length - MAX_EVENTS);
    saveEvents();
    return clone(ev);
  }
  function events(scope, limit) {
    var list = loadEvents();
    if (scope != null && scope !== "*") {
      var sc = scopeKey(scope);
      list = list.filter(function (e) { return e && e.scope === sc; });
    }
    var n = parseInt(limit, 10) || 0;
    if (n > 0) list = list.slice(-n);
    return clone(list);
  }
  function clearEvents() {
    mem.events = [];
    lsSet(EVENT_KEY, []);
  }

  /* ---------- 3) 规则命中 / 拦截 / 绕过 / 失败审计 ---------- */
  function loadAudit() {
    if (!mem.audit) {
      var v = lsGet(AUDIT_KEY);
      mem.audit = (v && typeof v === "object" && v.rules && typeof v.rules === "object") ? v : { v: 1, rules: {} };
    }
    return mem.audit;
  }
  function saveAudit() { lsSet(AUDIT_KEY, mem.audit || { v: 1, rules: {} }); }
  function touch(ruleId, meta) {
    if (!ruleId) return null;
    var a = loadAudit();
    var id = String(ruleId);
    var r = a.rules[id];
    if (!r) {
      r = a.rules[id] = {
        ruleId: id, createdAt: now(), updatedAt: now(),
        hits: 0, blocked: 0, bypassed: 0, errors: 0,
        firstHitAt: 0, lastHitAt: 0, lastBlockedAt: 0, lastBypassAt: 0,
        lastErrorAt: 0, lastError: "", lastOutcome: "", lastDetail: null
      };
    }
    if (meta && typeof meta === "object") {
      if (meta.title != null) r.title = String(meta.title);
      if (meta.description != null) r.description = String(meta.description);
      r.updatedAt = now();
    }
    saveAudit();
    return r;
  }
  function note(ruleId, outcome, detail) {
    if (!ruleId) return null;
    var r = touch(ruleId);
    if (!r) return null;
    var oc = String(outcome || "hit");
    var t = now();
    if (oc === "hit" || oc === "allowed") {
      r.hits += 1;
      if (!r.firstHitAt) r.firstHitAt = t;
      r.lastHitAt = t;
    } else if (oc === "blocked") {
      r.hits += 1;
      r.blocked += 1;
      if (!r.firstHitAt) r.firstHitAt = t;
      r.lastHitAt = t;
      r.lastBlockedAt = t;
    } else if (oc === "bypass") {
      r.bypassed += 1;
      r.lastBypassAt = t;
    } else if (oc === "error") {
      r.errors += 1;
      r.lastErrorAt = t;
      r.lastError = String((detail && detail.error) || detail || "").slice(0, 200);
    }
    r.lastOutcome = oc;
    r.lastDetail = detail && typeof detail === "object" ? clone(detail) : (detail == null ? null : String(detail));
    r.updatedAt = t;
    saveAudit();
    return clone(r);
  }
  function auditOf(ruleId) {
    var a = loadAudit();
    return a.rules[String(ruleId)] ? clone(a.rules[String(ruleId)]) : null;
  }
  function auditReport(at, opts) {
    opts = opts || {};
    var t = at != null ? at : now();
    var staleMs = opts.staleDays != null ? Math.max(0, Number(opts.staleDays) || 0) * 86400000 : STALE_MS;
    var noisyHits = opts.noisyHits != null ? Math.max(1, parseInt(opts.noisyHits, 10) || NOISY_HITS) : NOISY_HITS;
    var a = loadAudit();
    var ids = Object.keys(a.rules || {});
    var out = { generatedAt: t, rules: [], quiet: [], neverFired: [], noisy: [], failing: [] };
    ids.forEach(function (id) {
      var r = clone(a.rules[id]);
      var fired = (r.hits || 0) + (r.bypassed || 0) > 0;
      var status = "active";
      if ((r.errors || 0) > 0) status = "failing";
      else if (!fired) status = "never";
      else if (r.lastHitAt && (t - r.lastHitAt) > staleMs) status = "quiet";
      else if ((r.hits || 0) >= noisyHits) status = "noisy";
      r.status = status;
      out.rules.push(r);
      if (status === "never") out.neverFired.push(id);
      else if (status === "quiet") out.quiet.push(id);
      else if (status === "noisy") out.noisy.push(id);
      else if (status === "failing") out.failing.push(id);
    });
    return out;
  }
  function resetAudit() {
    mem.audit = { v: 1, rules: {} };
    saveAudit();
  }

  /* ---------- 4) 通知队列生命周期合同 ---------- */
  function loadQueue() {
    if (!mem.queue) {
      var v = lsGet(QUEUE_KEY);
      mem.queue = Array.isArray(v) ? v : [];
    }
    return mem.queue;
  }
  function saveQueue() {
    if (mem.queue && mem.queue.length > MAX_QUEUE) {
      /* 先丢最老的已消费项；仍超限才丢最老的 pending，保证队列有界。 */
      while (mem.queue.length > MAX_QUEUE) {
        var ci = -1;
        for (var i = 0; i < mem.queue.length; i++) {
          if (mem.queue[i] && mem.queue[i].status === "consumed") { ci = i; break; }
        }
        if (ci >= 0) mem.queue.splice(ci, 1);
        else mem.queue.shift();
      }
    }
    lsSet(QUEUE_KEY, mem.queue || []);
  }
  function findEntry(scope, id) {
    var q = loadQueue();
    for (var i = 0; i < q.length; i++) {
      if (q[i] && q[i].scope === scope && q[i].id === id) return q[i];
    }
    return null;
  }
  function enqueue(scope, item) {
    if (!item || typeof item !== "object") return null;
    var sc = scopeKey(scope);
    if (scope == null || String(scope).trim() === "") return null; /* 必须显式会话键，禁止无主通知 */
    var text = item.text == null ? "" : String(item.text);
    if (!text.trim()) return null;
    var q = loadQueue();
    if (item.dedupeKey) {
      for (var i = 0; i < q.length; i++) {
        var ex = q[i];
        if (ex && ex.scope === sc && ex.status === "pending" && ex.dedupeKey === item.dedupeKey) {
          var copy = clone(ex); copy.deduped = true; return copy;
        }
      }
    }
    var entry = {
      id: newId("ntf"),
      scope: sc,
      source: String(item.source || ""),
      ruleId: String(item.ruleId || ""),
      text: text,
      payload: (item.payload && typeof item.payload === "object") ? clone(item.payload) : {},
      dedupeKey: item.dedupeKey ? String(item.dedupeKey) : "",
      status: "pending",
      createdAt: now(),
      consumedAt: 0,
      attempts: 0,
      lastError: ""
    };
    q.push(entry);
    saveQueue();
    return clone(entry);
  }
  function pending(scope) {
    var sc = scopeKey(scope);
    var q = loadQueue();
    var out = [];
    for (var i = 0; i < q.length; i++) {
      var e = q[i];
      if (e && e.scope === sc && e.status === "pending") out.push(clone(e));
    }
    return out;
  }
  function markConsumed(scope, id, at) {
    var e = findEntry(scopeKey(scope), String(id || ""));
    if (!e) return null;
    e.status = "consumed";
    e.consumedAt = at || now();
    e.attempts += 1;
    e.lastError = "";
    saveQueue();
    return clone(e);
  }
  function ack(scope, id) { return markConsumed(scope, id); }
  function fail(scope, id, err) {
    var e = findEntry(scopeKey(scope), String(id || ""));
    if (!e) return null;
    e.attempts += 1;
    e.lastError = String(err && err.message || err || "consume_failed").slice(0, 200);
    e.status = "pending";
    saveQueue();
    return clone(e);
  }
  function drain(scope, consumer) {
    var sc = scopeKey(scope);
    var list = pending(sc);
    if (typeof consumer !== "function") return list;
    var idx = 0, consumed = 0, failed = 0, lastError = "";
    function step() {
      while (idx < list.length) {
        var item = list[idx++];
        var res;
        try { res = consumer(clone(item)); }
        catch (e) { failed += 1; lastError = String(e && e.message || e); fail(sc, item.id, lastError); break; }
        if (res && typeof res.then === "function") {
          return res.then(function (val) {
            if (val === false || (val && val.ok === false)) {
              failed += 1; lastError = String((val && val.error) || "consume_failed");
              fail(sc, item.id, lastError);
              return { ok: false, consumed: consumed, failed: failed, remaining: pending(sc).length, error: lastError };
            }
            consumed += 1; markConsumed(sc, item.id);
            return step();
          }, function (e) {
            failed += 1; lastError = String(e && e.message || e);
            fail(sc, item.id, lastError);
            return { ok: false, consumed: consumed, failed: failed, remaining: pending(sc).length, error: lastError };
          });
        }
        if (res === false || (res && res.ok === false)) {
          failed += 1; lastError = String((res && res.error) || "consume_failed");
          fail(sc, item.id, lastError);
          break;
        }
        consumed += 1;
        markConsumed(sc, item.id);
      }
      return { ok: failed === 0, consumed: consumed, failed: failed, remaining: pending(sc).length, error: lastError };
    }
    return step();
  }
  function clearQueue(scope) {
    var q = loadQueue();
    if (scope == null) { mem.queue = []; saveQueue(); return; }
    var sc = scopeKey(scope);
    mem.queue = q.filter(function (e) { return !e || e.scope !== sc; });
    saveQueue();
  }

  /* ---------- 5) 会话代次 / 迟到回调保护 ---------- */
  function generation(scope) {
    var k = scopeKey(scope);
    return memGen[k] || 0;
  }
  function bumpGeneration(scope) {
    var k = scopeKey(scope);
    memGen[k] = (memGen[k] || 0) + 1;
    return memGen[k];
  }
  function capture(scope) {
    var sc = scopeKey(scope);
    return { scope: sc, gen: generation(sc), seq: nextSeq(sc), at: now() };
  }
  function isCurrent(token) {
    if (!token || !token.scope) return false;
    return generation(token.scope) === (parseInt(token.gen, 10) || 0);
  }

  function resetAll() {
    mem = { events: null, audit: null, queue: null };
    memSeq = {}; memGen = {}; idSeq = 0;
    lsSet(AUDIT_KEY, { v: 1, rules: {} });
    lsSet(EVENT_KEY, []);
    lsSet(QUEUE_KEY, []);
  }

  return {
    KEYS: { audit: AUDIT_KEY, events: EVENT_KEY, queue: QUEUE_KEY },
    LIMITS: { maxEvents: MAX_EVENTS, maxQueue: MAX_QUEUE, staleDays: 30, noisyHits: NOISY_HITS },
    EVENT_TYPES: {
      user_message: "user_message", model_message: "model_message",
      tool_call: "tool_call", tool_result: "tool_result",
      state_commit: "state_commit", plot_advance_attempt: "plot_advance_attempt",
      study_submit: "study_submit"
    },
    result: result, isResult: isResult,
    emit: emit, events: events, clearEvents: clearEvents,
    touch: touch, note: note, auditOf: auditOf, auditReport: auditReport, resetAudit: resetAudit,
    enqueue: enqueue, pending: pending, drain: drain, ack: ack, fail: fail, clearQueue: clearQueue,
    generation: generation, bumpGeneration: bumpGeneration, capture: capture, isCurrent: isCurrent,
    resetAll: resetAll
  };
})();

/* ======================================================================
 * 写作规则库 / 资料方案 / 快捷指令（新接口）
 * ====================================================================== */
var rulesApi = (function () {
  "use strict";

  var PREFIX = "nd_rp_rules_v1::";
  var PLANS_PREFIX = "nd_rp_rules_plans_v1::";
  var GLOBAL_SCOPE = "global";
  var EXPORT_FORMAT = "fusheng.rp.rules";
  var FORMAT_VERSION = 1;
  var MAX_DEPTH = 999;
  var idSeq = 0;

  var RULE_TYPES = ["style", "restriction", "other"];
  var RULE_POSITIONS = ["before", "prompt", "chat"];
  var RULE_ROLES = ["system", "user", "assistant"];
  var INSTRUCTION_MODES = ["off", "once", "always"];

  var RULE_TYPE_DEFAULTS = {
    style: {
      position: "prompt",
      depth: 0,
      role: "system",
      autoQuestion: "请说明本轮如何通过语言、节奏与描写体现【{{name}}】的文风要求："
    },
    restriction: {
      position: "chat",
      depth: 0,
      role: "system",
      autoQuestion: "请说明本轮如何具体执行【{{name}}】并避免违反："
    },
    other: {
      position: "before",
      depth: 0,
      role: "system",
      autoQuestion: "请说明本轮如何体现【{{name}}】的要求："
    }
  };

  function isObj(v) {
    return !!v && typeof v === "object" && !Array.isArray(v);
  }
  function str(v) {
    return v == null ? "" : String(v);
  }
  function newId(prefix) {
    idSeq += 1;
    var stamp = (typeof Date !== "undefined" && Date.now) ? Date.now().toString(36) : "0";
    return String(prefix || "id") + "_" + stamp + "_" + idSeq.toString(36);
  }
  function _ls() {
    try { return (root && root.localStorage) || null; } catch (e) { return null; }
  }
  function _scopePart(scope) {
    var s = str(scope);
    if (!s || s === GLOBAL_SCOPE) return GLOBAL_SCOPE;
    if (s.indexOf(PREFIX) === 0) return s.slice(PREFIX.length);
    if (s.indexOf(PLANS_PREFIX) === 0) return s.slice(PLANS_PREFIX.length);
    return s;
  }
  function _stateKey(scope) {
    return PREFIX + _scopePart(scope);
  }
  function _plansKey(scope) {
    return PLANS_PREFIX + _scopePart(scope);
  }
  function scopeKey(runId, name) {
    return PREFIX + str(runId) + "::" + str(name);
  }

  function _normType(type) {
    return RULE_TYPES.indexOf(type) >= 0 ? type : "other";
  }
  function _toBool(v, def) {
    if (v === undefined || v === null) return def;
    if (typeof v === "boolean") return v;
    if (typeof v === "number") return v !== 0 && !isNaN(v);
    if (typeof v === "string") {
      var s = v.trim().toLowerCase();
      if (s === "" || s === "false" || s === "0" || s === "no" || s === "off") return false;
      if (s === "true" || s === "1" || s === "yes" || s === "on") return true;
      return def;
    }
    return !!v;
  }
  function _clampDepth(v) {
    var n = Number(v);
    if (!isFinite(n)) return 0;
    n = Math.floor(n);
    if (n < 0) return 0;
    if (n > MAX_DEPTH) return MAX_DEPTH;
    return n;
  }
  function _renderTpl(tpl, name) {
    return str(tpl).replace(/\{\{\s*name\s*\}\}/g, str(name));
  }
  function _normIdList(list) {
    if (!Array.isArray(list)) return [];
    var out = [], seen = {};
    for (var i = 0; i < list.length; i++) {
      var s = str(list[i]);
      if (!s || seen[s]) continue;
      seen[s] = true;
      out.push(s);
    }
    return out;
  }

  /* ---------- 规则与类型默认 ---------- */
  function ruleDefaults(type) {
    var d = RULE_TYPE_DEFAULTS[_normType(type)];
    return { position: d.position, depth: d.depth, role: d.role, autoQuestion: d.autoQuestion };
  }
  function createRule(name, type, opts) {
    var t = _normType(type);
    var d = RULE_TYPE_DEFAULTS[t];
    var base = {
      id: newId("rule"),
      name: str(name),
      groupId: "",
      type: t,
      content: "",
      enabled: true,
      scope: "global",
      characterKey: "",
      position: d.position,
      depth: d.depth,
      role: d.role,
      addToCheck: false,
      autoQuestion: d.autoQuestion
    };
    if (isObj(opts)) {
      Object.keys(base).forEach(function (k) {
        if (opts[k] !== undefined) base[k] = opts[k];
      });
    }
    return normalizeRule(base);
  }
  function normalizeRule(rule) {
    var src = isObj(rule) ? rule : {};
    var type = _normType(src.type);
    var def = RULE_TYPE_DEFAULTS[type];
    var id = str(src.id);
    if (!id) id = newId("rule");
    var autoQuestion = (src.autoQuestion === undefined || src.autoQuestion === null)
      ? def.autoQuestion
      : str(src.autoQuestion);
    return {
      id: id,
      name: str(src.name),
      groupId: str(src.groupId),
      type: type,
      content: str(src.content),
      enabled: _toBool(src.enabled, true),
      scope: src.scope === "card" ? "card" : "global",
      characterKey: str(src.characterKey),
      position: RULE_POSITIONS.indexOf(src.position) >= 0 ? src.position : def.position,
      depth: _clampDepth(src.depth),
      role: RULE_ROLES.indexOf(src.role) >= 0 ? src.role : def.role,
      addToCheck: _toBool(src.addToCheck, false),
      autoQuestion: autoQuestion
    };
  }
  function renderAutoQuestion(rule) {
    if (!isObj(rule)) return "";
    var tpl = rule.autoQuestion;
    if (tpl === undefined || tpl === null) tpl = ruleDefaults(rule.type).autoQuestion;
    return _renderTpl(tpl, rule.name);
  }
  function applyTypeDefaults(rule, type) {
    var src = isObj(rule) ? rule : {};
    var oldType = _normType(src.type);
    var newType = _normType(type);
    var oldDef = RULE_TYPE_DEFAULTS[oldType];
    var newDef = RULE_TYPE_DEFAULTS[newType];
    var name = str(src.name);
    var aq = (src.autoQuestion === undefined || src.autoQuestion === null)
      ? oldDef.autoQuestion
      : str(src.autoQuestion);
    var isDefault = (aq === "" || aq === oldDef.autoQuestion || aq === _renderTpl(oldDef.autoQuestion, name));
    if (!isDefault) {
      for (var i = 0; i < RULE_TYPES.length; i++) {
        var cand = RULE_TYPE_DEFAULTS[RULE_TYPES[i]].autoQuestion;
        if (aq === cand || aq === _renderTpl(cand, name)) { isDefault = true; break; }
      }
    }
    var out = normalizeRule(src);
    out.type = newType;
    out.position = newDef.position;
    out.depth = newDef.depth;
    out.role = newDef.role;
    out.autoQuestion = isDefault ? newDef.autoQuestion : aq;
    return out;
  }

  /* ---------- 内置规则包（纯数据，冻结不可变；导入时生成新 id） ---------- */
  function _deepFreeze(obj) {
    if (!obj || typeof obj !== "object" || Object.isFrozen(obj)) return obj;
    Object.keys(obj).forEach(function (k) { _deepFreeze(obj[k]); });
    return Object.freeze(obj);
  }
  function _makeBuiltinRule(name, type, content) {
    var r = createRule(name, type);
    r.content = str(content);
    r.enabled = true;
    r.autoQuestion = renderAutoQuestion(r);
    return normalizeRule(r);
  }
  var BUILTIN_RULE_PACKS = _deepFreeze({
    "gm-narrative": {
      id: "gm-narrative",
      name: "GM 叙事协议",
      description: "反超游双层认知、NPC 自主边界、晚进早出切景、事件落地/不注销、暗线蓄水与细节规范。",
      rules: [
        _makeBuiltinRule("GM·反超游双层认知", "restriction",
          "严格区分知识与视角：GM/玩家掌握的设定不等于角色已知；每个 NPC/PC 只能依据自己亲历、听闻或接触过的信息行动与判断，不得读取未接触的设定、他人内心或场外信息。角色可因立场与认知偏差误判，但不得全知。"),
        _makeBuiltinRule("GM·NPC 自主边界", "restriction",
          "NPC 不是围绕 PC 运转的功能位：除非关系、利益或当下情境给出合理动机，否则可沉默、拒绝、回避、离开或继续做自己的事。让 NPC 保留自己的日程、立场与底线，不因 PC 出现就无条件配合或交代全部信息。"),
        _makeBuiltinRule("GM·叙事节奏晚进早出", "style",
          "切景遵循 Enter Late, Leave Early：进入场景从冲突或变化已开始的时刻切入，结束在情绪/信息落点后立刻收束。每轮先判断是同一场景的增量推进，还是可以切到下一景；只在重要关系与脆弱瞬间放慢笔速，日常过渡用一两句带过。"),
        _makeBuiltinRule("GM·事件不注销", "restriction",
          "正文发生过的事必须留在角色记忆与关系账上：可被提起、追问、误解或记岔，但不能无理由否认、抹除或当没发生。允许因立场、情绪与时间产生记忆偏差，但偏差要有来源；重大承诺、伤害与秘密不得凭空重置。"),
        _makeBuiltinRule("GM·事件落地", "other",
          "每次推进先比较事件种子与当前剧情的差值，再决定直落、变形或铺垫：能自然发生就直接落地，条件不合就变形或先埋因，不硬塞也不无意义拖延。每轮明确事件状态四档之一：无事件 / 落地中 / 已落地 / 受阻未落，并据状态安排后续。"),
        _makeBuiltinRule("GM·暗线蓄水", "style",
          "在册暗线最多保留 3 条，每条标注四档之一：潜伏 / 留痕 / 裂缝 / 临界。平时静默蓄水，只在场景出现合适契机时留下可回味的线头；不提前揭开真相、不借旁白解释谜底，让线索随人物行动与细节自然显影。"),
        _makeBuiltinRule("GM·细节与生活常识", "style",
          "关系高点处放慢，写充分的表情、动作与潜台词。作息、餐点与日常细节服从世界设定；无明确设定时按所处时段常识处理，非饭点改零嘴、茶酒或夜宵，不强行摆正餐。细节服务于氛围与人物，不为堆砌而堆砌。"),
        _makeBuiltinRule("GM·用户核心需求留白", "restriction",
          "尊重玩家已表达的边界、偏好与设定，也尊重玩家尚未表态的选择：不替玩家或 PC 做出关键决定、不代写内心结论、不推进只属于玩家的关系节点。需要玩家抉择时停在可回应的位置，给选项或留白，等玩家表态后再继续。")
      ]
    }
  });
  function listBuiltinPacks() {
    return Object.keys(BUILTIN_RULE_PACKS).map(function (id) { return BUILTIN_RULE_PACKS[id]; });
  }
  function getBuiltinPack(id) {
    var key = str(id);
    return Object.prototype.hasOwnProperty.call(BUILTIN_RULE_PACKS, key)
      ? BUILTIN_RULE_PACKS[key] : null;
  }
  function _ruleFromBuiltin(packRule) {
    var r = createRule(packRule.name, packRule.type, {
      groupId: packRule.groupId,
      content: packRule.content,
      enabled: true,
      position: packRule.position,
      depth: packRule.depth,
      role: packRule.role,
      addToCheck: packRule.addToCheck
    });
    r.autoQuestion = renderAutoQuestion(r);
    return normalizeRule(r);
  }
  function importBuiltinPack(state, packId) {
    var base = normalizeState(state);
    var pack = getBuiltinPack(packId);
    var added = [], skipped = [];
    if (!pack) return { state: base, added: added, skipped: skipped };
    var existingNames = {};
    base.rules.forEach(function (r) {
      if (r && r.name) existingNames[r.name] = true;
    });
    var nextRules = base.rules.slice();
    pack.rules.forEach(function (pr) {
      var name = str(pr && pr.name);
      if (!name) return;
      if (existingNames[name]) {
        skipped.push(name);
        return;
      }
      var nr = _ruleFromBuiltin(pr);
      existingNames[name] = true;
      nextRules.push(nr);
      added.push(name);
    });
    var nextState = normalizeState({
      version: base.version,
      rules: nextRules,
      groups: base.groups,
      quickInstructions: base.quickInstructions,
      pendingInstructionIds: base.pendingInstructionIds,
      persistentInstructionIds: base.persistentInstructionIds,
      updatedAt: base.updatedAt
    });
    return { state: nextState, added: added, skipped: skipped };
  }

  /* ---------- 状态 ---------- */
  function normalizeState(state) {
    var src = isObj(state) ? state : {};
    var rules = Array.isArray(src.rules)
      ? src.rules.filter(isObj).map(normalizeRule)
      : [];
    var groups = Array.isArray(src.groups)
      ? src.groups.filter(isObj).map(function (g) {
          return { id: str(g.id) || newId("group"), name: str(g.name) };
        })
      : [];
    var quickInstructions = Array.isArray(src.quickInstructions)
      ? src.quickInstructions.filter(isObj).map(function (q) {
          return { id: str(q.id) || newId("qi"), name: str(q.name), content: str(q.content) };
        })
      : [];
    return {
      version: 1,
      rules: rules,
      groups: groups,
      quickInstructions: quickInstructions,
      pendingInstructionIds: _normIdList(src.pendingInstructionIds),
      persistentInstructionIds: _normIdList(src.persistentInstructionIds),
      updatedAt: str(src.updatedAt)
    };
  }
  function emptyState() {
    return {
      version: 1,
      rules: [],
      groups: [],
      quickInstructions: [],
      pendingInstructionIds: [],
      persistentInstructionIds: [],
      updatedAt: ""
    };
  }

  /* ---------- 资料方案 ---------- */
  function normalizePlan(plan) {
    var src = isObj(plan) ? plan : {};
    return {
      id: str(src.id) || newId("plan"),
      name: str(src.name),
      ruleIds: _normIdList(src.ruleIds),
      enabledByDefault: _toBool(src.enabledByDefault, false),
      boundCharacterKeys: _normIdList(src.boundCharacterKeys),
      updatedAt: str(src.updatedAt)
    };
  }
  function createPlan(name, opts) {
    var base = {
      id: newId("plan"),
      name: str(name),
      ruleIds: [],
      enabledByDefault: false,
      boundCharacterKeys: [],
      updatedAt: ""
    };
    if (isObj(opts)) {
      Object.keys(base).forEach(function (k) {
        if (opts[k] !== undefined) base[k] = opts[k];
      });
    }
    return normalizePlan(base);
  }

  /* ---------- 存储 ---------- */
  function load(scope) {
    try {
      var ls = _ls();
      var raw = ls ? ls.getItem(_stateKey(scope)) : null;
      if (!raw) return emptyState();
      var v = JSON.parse(raw);
      if (!isObj(v)) return emptyState();
      return normalizeState(v);
    } catch (e) {
      return emptyState();
    }
  }
  function save(scope, state, plans) {
    var st = normalizeState(state);
    try {
      var ls = _ls();
      if (ls) ls.setItem(_stateKey(scope), JSON.stringify(st));
    } catch (e) { try { console.warn("[fusheng]", e && e.message || e); } catch (e2) {} }
    if (plans !== undefined) savePlans(scope, plans);
    return st;
  }
  function loadPlans(scope) {
    try {
      var ls = _ls();
      var raw = ls ? ls.getItem(_plansKey(scope)) : null;
      if (!raw) return [];
      var v = JSON.parse(raw);
      if (!Array.isArray(v)) return [];
      return v.filter(isObj).map(normalizePlan);
    } catch (e) {
      return [];
    }
  }
  function savePlans(scope, plans) {
    var list = Array.isArray(plans) ? plans.filter(isObj).map(normalizePlan) : [];
    try {
      var ls = _ls();
      if (ls) ls.setItem(_plansKey(scope), JSON.stringify(list));
    } catch (e) { try { console.warn("[fusheng]", e && e.message || e); } catch (e2) {} }
    return list;
  }
  function clear(scope) {
    try {
      var ls = _ls();
      if (!ls) return false;
      var keys = [_stateKey(scope), _plansKey(scope)];
      for (var i = 0; i < keys.length; i++) {
        if (typeof ls.removeItem === "function") ls.removeItem(keys[i]);
        else if (typeof ls.setItem === "function") ls.setItem(keys[i], "");
      }
      return true;
    } catch (e) {
      return false;
    }
  }

  /* ---------- 解析规则 ---------- */
  function _ruleIncluded(rule, characterKey) {
    if (!rule || !rule.enabled) return false;
    if (!str(rule.content).trim()) return false;
    if (rule.scope === "card") {
      return !!rule.characterKey && rule.characterKey === characterKey;
    }
    return true;
  }
  function resolveRules(state, plans, characterKey) {
    var st = normalizeState(state);
    var ps = Array.isArray(plans) ? plans.filter(isObj).map(normalizePlan) : [];
    var ck = str(characterKey);
    var chosen = null;
    var source = "library";
    var i;
    if (ck) {
      for (i = 0; i < ps.length; i++) {
        if (ps[i].boundCharacterKeys.indexOf(ck) >= 0) {
          chosen = ps[i];
          source = "character";
          break;
        }
      }
    }
    if (!chosen) {
      for (i = 0; i < ps.length; i++) {
        if (ps[i].enabledByDefault) {
          chosen = ps[i];
          source = "default";
          break;
        }
      }
    }
    if (chosen) {
      /* 命中的方案只要存在，就由方案决定结果（即使为空/全部禁用），
       * 绝不回退总库；方案内规则按 ruleIds 顺序，且仅含实际存在的规则。 */
      var byId = {};
      st.rules.forEach(function (r) { if (!byId[r.id]) byId[r.id] = r; });
      var out = [], seen = {};
      for (i = 0; i < chosen.ruleIds.length; i++) {
        var id = chosen.ruleIds[i];
        if (seen[id]) continue;
        var r = byId[id];
        if (!r) continue;
        if (!_ruleIncluded(r, ck)) continue;
        seen[id] = true;
        out.push(r);
      }
      return { source: source, rules: out };
    }
    var lib = st.rules.filter(function (r) { return _ruleIncluded(r, ck); });
    return { source: "library", rules: lib };
  }

  /* ---------- 注入分组 ---------- */
  function _ruleHeader(r) {
    if (r.type === "style") return "【文风：" + r.name + "】";
    if (r.type === "restriction") return "【强制限制：" + r.name + "】";
    return "【其他资料：" + r.name + "】";
  }
  function renderRuleText(rule) {
    var r = normalizeRule(rule);
    var header = _ruleHeader(r);
    if (r.type === "style") {
      return header + "\n以下写作规范必须落实到措辞、句式、节奏、叙事视角与描写方式，不要在正文中解释：\n" + r.content;
    }
    if (r.type === "restriction") {
      return header + "\n以下限制必须优先落实，不得忽略、弱化或绕开：\n" + r.content;
    }
    return header + "\n以下资料需要参考落实，不要在正文中复述：\n" + r.content;
  }
  function groupForInjection(rules) {
    var out = { before: [], prompt: [], chat: [] };
    var list = Array.isArray(rules) ? rules : [];
    list.forEach(function (raw) {
      if (!isObj(raw)) return;
      var r = normalizeRule(raw);
      var text = renderRuleText(r);
      var header = _ruleHeader(r);
      out[r.position].push({ rule: r, text: text, header: header });
    });
    return out;
  }

  /* ---------- 快捷指令 ---------- */
  function instructionMode(state, id) {
    var st = normalizeState(state);
    var key = str(id);
    if (!key) return "off";
    if (st.persistentInstructionIds.indexOf(key) >= 0) return "always";
    if (st.pendingInstructionIds.indexOf(key) >= 0) return "once";
    return "off";
  }
  function setInstructionMode(state, id, mode) {
    var st = normalizeState(state);
    if (INSTRUCTION_MODES.indexOf(mode) < 0) return st;
    var key = str(id);
    if (!key) return st;
    st.pendingInstructionIds = st.pendingInstructionIds.filter(function (x) { return x !== key; });
    st.persistentInstructionIds = st.persistentInstructionIds.filter(function (x) { return x !== key; });
    if (mode === "once") st.pendingInstructionIds.push(key);
    else if (mode === "always") st.persistentInstructionIds.push(key);
    return st;
  }
  function consumeOnceInstructions(state) {
    var st = normalizeState(state);
    var byId = {};
    st.quickInstructions.forEach(function (q) { byId[q.id] = q; });
    var texts = [];
    st.pendingInstructionIds.forEach(function (id) {
      var q = byId[id];
      if (q && str(q.content).trim()) texts.push(q.content);
    });
    st.pendingInstructionIds = [];
    return { state: st, texts: texts };
  }

  /* ---------- 导入导出 ---------- */
  function _cloneRule(r) {
    var n = normalizeRule(r);
    return {
      id: n.id, name: n.name, groupId: n.groupId, type: n.type, content: n.content,
      enabled: n.enabled, scope: n.scope, characterKey: n.characterKey,
      position: n.position, depth: n.depth, role: n.role,
      addToCheck: n.addToCheck, autoQuestion: n.autoQuestion
    };
  }
  function _cloneGroup(g) {
    return { id: str(g.id), name: str(g.name) };
  }
  function _cloneQuick(q) {
    return { id: str(q.id), name: str(q.name), content: str(q.content) };
  }
  function _clonePlan(p) {
    var n = normalizePlan(p);
    return {
      id: n.id, name: n.name, ruleIds: n.ruleIds.slice(),
      enabledByDefault: n.enabledByDefault,
      boundCharacterKeys: n.boundCharacterKeys.slice(),
      updatedAt: n.updatedAt
    };
  }
  function exportRules(state, plans) {
    var st = normalizeState(state);
    var rules = st.rules.map(_cloneRule);
    var groups = st.groups.map(_cloneGroup);
    var quick = st.quickInstructions.map(_cloneQuick);
    var pl = Array.isArray(plans) ? plans.filter(isObj).map(_clonePlan) : [];
    var cleanState = {
      version: 1,
      rules: rules,
      groups: groups,
      quickInstructions: quick,
      persistentInstructionIds: st.persistentInstructionIds.slice(),
      updatedAt: st.updatedAt
    };
    /* 同时给出 state 与顶层常用字段，便于独立格式读取；不含 pending 指令与额外密钥。 */
    return {
      exportFormat: EXPORT_FORMAT,
      formatVersion: FORMAT_VERSION,
      state: cleanState,
      rules: cleanState.rules.map(_cloneRule),
      groups: cleanState.groups.map(_cloneGroup),
      quickInstructions: cleanState.quickInstructions.map(_cloneQuick),
      plans: pl.map(_clonePlan)
    };
  }
  function importRules(obj) {
    if (!isObj(obj)) return null;
    if (obj.exportFormat !== EXPORT_FORMAT || obj.formatVersion !== FORMAT_VERSION) return null;

    var stateSrc = {};
    if (obj.state !== undefined) {
      if (!isObj(obj.state)) return null;
      stateSrc = obj.state;
    }
    var arrayFields = ["rules", "groups", "quickInstructions"];
    for (var ai = 0; ai < arrayFields.length; ai++) {
      var f = arrayFields[ai];
      if (obj[f] !== undefined && !Array.isArray(obj[f])) return null;
      if (stateSrc[f] !== undefined && !Array.isArray(stateSrc[f])) return null;
      var topArr = obj[f], stArr = stateSrc[f];
      if (topArr !== undefined && stArr !== undefined && JSON.stringify(topArr) !== JSON.stringify(stArr)) return null;
    }
    var rulesRaw = stateSrc.rules !== undefined ? stateSrc.rules : obj.rules;
    if (!Array.isArray(rulesRaw)) return null;
    for (var ri = 0; ri < rulesRaw.length; ri++) {
      if (!isObj(rulesRaw[ri])) return null;
    }
    var groupsRaw = stateSrc.groups !== undefined ? stateSrc.groups
      : (obj.groups !== undefined ? obj.groups : []);
    var quickRaw = stateSrc.quickInstructions !== undefined ? stateSrc.quickInstructions
      : (obj.quickInstructions !== undefined ? obj.quickInstructions : []);
    for (var gi = 0; gi < groupsRaw.length; gi++) if (!isObj(groupsRaw[gi])) return null;
    for (var qi = 0; qi < quickRaw.length; qi++) if (!isObj(quickRaw[qi])) return null;

    var plansRaw = obj.plans !== undefined ? obj.plans : [];
    if (!Array.isArray(plansRaw)) return null;
    for (var pi = 0; pi < plansRaw.length; pi++) if (!isObj(plansRaw[pi])) return null;

    var persistentRaw = stateSrc.persistentInstructionIds !== undefined
      ? stateSrc.persistentInstructionIds
      : obj.persistentInstructionIds;
    if (persistentRaw !== undefined && !Array.isArray(persistentRaw)) return null;
    var updatedAt = stateSrc.updatedAt !== undefined ? stateSrc.updatedAt
      : (obj.updatedAt !== undefined ? obj.updatedAt : "");

    /* 非法 type/position/role 不拒收，统一规范化（见文件头注释与 tests/test_rules.js）；
     * 未知字段忽略，pending 指令一律从空开始。 */
    var importedState = normalizeState({
      version: 1,
      rules: rulesRaw,
      groups: groupsRaw,
      quickInstructions: quickRaw,
      pendingInstructionIds: [],
      persistentInstructionIds: Array.isArray(persistentRaw) ? persistentRaw : [],
      updatedAt: updatedAt
    });
    return {
      state: importedState,
      plans: plansRaw.map(normalizePlan)
    };
  }

  return {
    RULE_TYPES: RULE_TYPES,
    RULE_POSITIONS: RULE_POSITIONS,
    RULE_ROLES: RULE_ROLES,
    RULE_TYPE_DEFAULTS: RULE_TYPE_DEFAULTS,
    exportFormat: EXPORT_FORMAT,
    formatVersion: FORMAT_VERSION,
    scopeKey: scopeKey,
    load: load,
    save: save,
    loadPlans: loadPlans,
    savePlans: savePlans,
    clear: clear,
    ruleDefaults: ruleDefaults,
    createRule: createRule,
    normalizeRule: normalizeRule,
    renderAutoQuestion: renderAutoQuestion,
    applyTypeDefaults: applyTypeDefaults,
    emptyState: emptyState,
    normalizeState: normalizeState,
    createPlan: createPlan,
    normalizePlan: normalizePlan,
    resolveRules: resolveRules,
    groupForInjection: groupForInjection,
    renderRuleText: renderRuleText,
    instructionMode: instructionMode,
    setInstructionMode: setInstructionMode,
    consumeOnceInstructions: consumeOnceInstructions,
    exportRules: exportRules,
    importRules: importRules,
    BUILTIN_RULE_PACKS: BUILTIN_RULE_PACKS,
    listBuiltinPacks: listBuiltinPacks,
    getBuiltinPack: getBuiltinPack,
    importBuiltinPack: importBuiltinPack
  };
})();

var api = {};
Object.keys(legacy).forEach(function (k) { api[k] = legacy[k]; });
Object.keys(rulesApi).forEach(function (k) { api[k] = rulesApi[k]; });
if (typeof module !== "undefined" && module.exports) module.exports = api;
if (typeof globalThis !== "undefined") globalThis.RP_RULES = api;
else if (root) root.RP_RULES = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
