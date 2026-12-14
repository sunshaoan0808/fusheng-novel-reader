/* RP_RULES：浮生统一事件 / 门禁结果 / 规则审计 / 通知队列合同（2026-12-14，Horon P0 借鉴）。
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
var RP_RULES = (function () {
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
