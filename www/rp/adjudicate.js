/* RP_ADJUDICATE — 状态裁定层（2026-12-02 剧情一致性一期，纯逻辑，无 DOM 依赖）。
 * 原则：模型只能提议，代码裁定落账（SillyTavern MVU 范式）。
 * - 文本通道（模型 <status> 区块）：增量封顶 ±5；写绝对值先转增量再封顶；
 *   不得跨阶段——阶段只认里程碑。被阶段门挡住的正向溢出进"待释放"账，
 *   攒够 RELEASE_AT 点后，下一次正向提议获准越一阶（慢慢来，但水到渠成）。
 * - 事件通道（系统事件：节点完成/命运骰/送礼）：增量封顶 ±15；带 milestone
 *   标记的事件可越一阶（升降均可），无标记同样受阶段门与待释放规则约束。
 * - 负向文本提议不得跌破当前阶段下限（阶段不因日常文本倒退——Persona
 *   惩罚性衰减被系列自己砍掉的教训）；降阶只认里程碑事件。
 * 阶段表与 FavorEngine（status.js）保持一致：阈值 0/20/40/60/80。 */
var RP_ADJUDICATE = (function () {
  "use strict";

  var THRESHOLDS = [0, 20, 40, 60, 80];
  var STAGES = ["疏远", "平淡", "友善", "亲近", "倾心"];
  var TEXT_CAP = 5;
  var EVENT_CAP = 15;
  var RELEASE_AT = 8;

  function clamp100(v) { return Math.max(0, Math.min(100, Math.round(v || 0))); }
  function stageIndexOf(v) {
    v = clamp100(v);
    var i = 0;
    for (var k = 0; k < THRESHOLDS.length; k++) if (v >= THRESHOLDS[k]) i = k;
    return i;
  }
  function stageOf(v) {
    var i = stageIndexOf(v);
    return { index: i, name: STAGES[i], floor: THRESHOLDS[i],
      next: i < THRESHOLDS.length - 1 ? THRESHOLDS[i + 1] : 100 };
  }
  function stageName(v) { return stageOf(v).name; }

  /* 待释放账本：name -> 被阶段门挡下的正向溢出点数 */
  function createLedger() {
    var pending = {};
    function banked(name) { return pending[name] || 0; }
    /* propose({name, current, delta, source, milestone})
       -> {delta, value, crossed, banked, usedBank} */
    function propose(o) {
      var name = o.name;
      var cur = clamp100(o.current);
      var d = Math.round(o.delta || 0);
      if (!isFinite(d)) d = 0;
      var cap = o.source === "event" ? EVENT_CAP : TEXT_CAP;
      if (d > cap) d = cap;
      if (d < -cap) d = -cap;
      var st = stageOf(cur);
      var nv = cur + d;
      var bankedNow = 0, usedBank = false;
      if (d > 0) {
        var crossUp = !!o.milestone || banked(name) >= RELEASE_AT;
        var ceil;
        if (crossUp) ceil = st.index + 2 < THRESHOLDS.length ? THRESHOLDS[st.index + 2] - 1 : 100;
        else ceil = st.index >= THRESHOLDS.length - 1 ? 100 : st.next - 1;
        if (nv > ceil) { bankedNow = nv - ceil; nv = ceil; }
        if (crossUp && !o.milestone && stageIndexOf(nv) > st.index) usedBank = true;
      } else if (d < 0) {
        var flr = o.milestone ? (st.index > 0 ? THRESHOLDS[st.index - 1] : 0) : st.floor;
        if (nv < flr) nv = flr;
      }
      if (bankedNow > 0) pending[name] = banked(name) + bankedNow;
      if (usedBank) pending[name] = Math.max(0, banked(name) - RELEASE_AT);
      return { delta: nv - cur, value: nv, crossed: stageIndexOf(nv) !== st.index,
        banked: bankedNow, usedBank: usedBank };
    }
    function snapshot() { var out = {}; for (var k in pending) out[k] = pending[k]; return out; }
    function restore(data) {
      pending = {};
      if (data && typeof data === "object") {
        for (var k in data) { var v = Math.round(Number(data[k])); if (isFinite(v) && v > 0) pending[k] = v; }
      }
    }
    return { propose: propose, banked: banked, snapshot: snapshot, restore: restore };
  }

  /* 把模型 <status> 解析出的 zone 对象裁定成安全 zone：
   * 只保留「角色名好感: "+d"/"-d"」增量键；绝对值设定转增量；
   * 同一角色多键先合并期望增量再统一裁定。favorOf(name) 读现值。 */
  var BARE = { "好感": 1, "好感度": 1 };
  var SUFFIXES = ["好感度", "好感"];
  function parseZoneKey(key) {
    if (BARE[key]) return "";
    for (var i = 0; i < SUFFIXES.length; i++) {
      var s = SUFFIXES[i];
      if (key.length > s.length && key.slice(key.length - s.length) === s) return key.slice(0, key.length - s.length);
    }
    return null;
  }
  function extractNum(v) {
    if (typeof v === "number") return isFinite(v) ? { num: v, isDelta: false } : null;
    var str = String(v == null ? "" : v).replace(/＋/g, "+").replace(/－/g, "-");
    var m = str.match(/([+-]?\d+(?:\.\d+)?)/);
    if (!m) return null;
    var t = str.trim();
    return { num: parseFloat(m[1]), isDelta: t.charAt(0) === "+" || t.charAt(0) === "-" };
  }
  var FIELD_ACCESS = { NONE: "none", READ: "read", RESTRICTED_WRITE: "restricted-write" };
  var AUDIT_STORAGE_KEY = "nd_field_audit_v1";
  var AUDIT_MAX = 100;
  var _memAudit = [];
  var _auditSeq = 0;

  var NONE_PATH_RE = /(?:封存|后续幕|未来蓝图|蓝图|底牌|隐藏真相|反派意图|未解锁伏笔|导演私密|sealed|future_act|blueprint|secret_card|trump_card|hidden_truth|villain_intent|unrevealed|director_only|gm_secret)/i;
  var READ_PATH_RE = /(?:当前幕|剧情阶段|关系阶段|角色身份|已揭晓|只读|act_title|relation_stage|story_stage|readonly|locked)/i;
  var REL_NUM_PATH_RE = /(?:好感度?|信任度?|亲密度?|敬意|敌意|怀疑度?|亏欠|裂痕|关系值|关系分|羁绊|声望|favor|trust|affection|intimacy|respect|hostility|suspicion|debt|bond|reputation)/i;

  function _normPath(p) {
    var s = String(p == null ? "" : p).trim();
    if (!s) return "";
    if (s.charAt(0) === "/") {
      s = s.replace(/^\/+/, "").split("/").filter(Boolean)
        .map(function (x) { return x.replace(/~1/g, "/").replace(/~0/g, "~"); }).join(".");
    }
    if (s.indexOf("stat_data.") === 0) s = s.slice(10);
    return s;
  }
  function _unsafeKey(k) {
    k = String(k == null ? "" : k);
    return k === "__proto__" || k === "constructor" || k === "prototype";
  }
  function _loadAudit() {
    try {
      if (typeof localStorage !== "undefined") {
        var raw = localStorage.getItem(AUDIT_STORAGE_KEY);
        if (raw) {
          var arr = JSON.parse(raw);
          if (Array.isArray(arr)) { _memAudit = arr.slice(-AUDIT_MAX); return _memAudit; }
        }
      }
    } catch (e) {}
    return _memAudit;
  }
  function _saveAudit(list) {
    _memAudit = list.slice(-AUDIT_MAX);
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(AUDIT_STORAGE_KEY, JSON.stringify(_memAudit));
      }
    } catch (e) {}
  }
  function recordAudit(entry) {
    if (!entry || typeof entry !== "object") return null;
    var list = _loadAudit().slice();
    var rec = {
      id: "fa" + Date.now().toString(36) + (++_auditSeq).toString(36),
      ts: Date.now(),
      scope: String(entry.scope || ""),
      channel: String(entry.channel || "field"),
      path: _normPath(entry.path || ""),
      access: String(entry.access || ""),
      decision: String(entry.decision || "rejected"),
      reason: String(entry.reason || ""),
      detail: String(entry.detail || "").slice(0, 160),
      current: entry.current !== undefined ? entry.current : null,
      proposed: entry.proposed !== undefined ? entry.proposed : null,
      finalValue: entry.finalValue !== undefined ? entry.finalValue : null,
      eventId: String(entry.eventId || entry.sourceEventId || ""),
      evidence: String(entry.evidence || "").slice(0, 160)
    };
    list.push(rec);
    _saveAudit(list);
    return rec;
  }
  function getAuditLog(filter) {
    var list = _loadAudit().slice();
    if (!filter || typeof filter !== "object") return list;
    return list.filter(function (x) {
      if (filter.scope && x.scope !== filter.scope) return false;
      if (filter.decision && x.decision !== filter.decision) return false;
      if (filter.reason && x.reason !== filter.reason) return false;
      if (filter.path && x.path !== _normPath(filter.path)) return false;
      return true;
    });
  }
  function clearAuditLog(scope) {
    if (!scope) {
      _saveAudit([]);
      return;
    }
    var keep = _loadAudit().filter(function (x) { return x.scope !== scope; });
    _saveAudit(keep);
  }

  /* Snapshot integration: sync the read-through cache, without re-adjudicating entries. */
  function refreshAuditSnapshot() {
    var raw = typeof localStorage !== "undefined" ? localStorage.getItem(AUDIT_STORAGE_KEY) : null;
    var list = raw ? JSON.parse(raw) : [];
    _memAudit = Array.isArray(list) ? list.slice(-AUDIT_MAX) : [];
  }

  function _normalizeAccess(a) {
    var s = String(a == null ? "" : a).trim().toLowerCase();
    if (s === "none" || s === "hidden" || s === "sealed" || s === "director") return FIELD_ACCESS.NONE;
    if (s === "read" || s === "readonly" || s === "read-only") return FIELD_ACCESS.READ;
    if (s === "restricted-write" || s === "restricted" || s === "write") return FIELD_ACCESS.RESTRICTED_WRITE;
    return "";
  }
  function _matchRuleKey(path, pattern) {
    var p = _normPath(path), pat = _normPath(pattern);
    if (!pat) return false;
    if (pat === p) return true;
    if (pat.indexOf("*.") === 0) {
      var suf = pat.slice(2);
      return p === suf || p.slice(-suf.length - 1) === "." + suf;
    }
    if (pat.slice(-2) === ".*") {
      var pre = pat.slice(0, -2);
      return p === pre || p.indexOf(pre + ".") === 0;
    }
    return false;
  }
  function resolveFieldPolicy(path, customPolicies, defaultAccess) {
    var p = _normPath(path);
    var custom = null;
    if (customPolicies && typeof customPolicies === "object") {
      if (Object.prototype.hasOwnProperty.call(customPolicies, p)) {
        custom = customPolicies[p];
      } else {
        var keys = Object.keys(customPolicies);
        for (var i = 0; i < keys.length; i++) {
          if (_matchRuleKey(p, keys[i])) { custom = customPolicies[keys[i]]; break; }
        }
      }
    }
    if (custom != null) {
      var co = typeof custom === "string" ? { access: custom } : custom;
      var ca = _normalizeAccess(co.access) || FIELD_ACCESS.READ;
      return {
        path: p,
        access: ca,
        min: isFinite(Number(co.min)) ? Number(co.min) : (ca === FIELD_ACCESS.RESTRICTED_WRITE ? 0 : null),
        max: isFinite(Number(co.max)) ? Number(co.max) : (ca === FIELD_ACCESS.RESTRICTED_WRITE ? 100 : null),
        maxDelta: isFinite(Number(co.maxDelta)) ? Math.abs(Number(co.maxDelta)) : (ca === FIELD_ACCESS.RESTRICTED_WRITE ? TEXT_CAP : null),
        requireEvidence: co.requireEvidence !== undefined ? !!co.requireEvidence : (ca === FIELD_ACCESS.RESTRICTED_WRITE),
        allowedValues: Array.isArray(co.allowedValues) ? co.allowedValues.slice() : (Array.isArray(co.enum) ? co.enum.slice() : null),
        explicit: true
      };
    }
    var segs = p.split(".");
    var leaf = segs[segs.length - 1] || p;
    if (NONE_PATH_RE.test(p)) {
      return { path: p, access: FIELD_ACCESS.NONE, min: null, max: null, maxDelta: null, requireEvidence: false, allowedValues: null, explicit: false };
    }
    if (READ_PATH_RE.test(p)) {
      return { path: p, access: FIELD_ACCESS.READ, min: null, max: null, maxDelta: null, requireEvidence: false, allowedValues: null, explicit: false };
    }
    if (REL_NUM_PATH_RE.test(leaf) || REL_NUM_PATH_RE.test(p)) {
      return { path: p, access: FIELD_ACCESS.RESTRICTED_WRITE, min: 0, max: 100, maxDelta: TEXT_CAP, requireEvidence: true, allowedValues: null, explicit: false };
    }
    var defAcc = _normalizeAccess(defaultAccess) || FIELD_ACCESS.READ;
    return {
      path: p,
      access: defAcc,
      min: null,
      max: null,
      maxDelta: defAcc === FIELD_ACCESS.RESTRICTED_WRITE ? TEXT_CAP : null,
      requireEvidence: defAcc === FIELD_ACCESS.RESTRICTED_WRITE,
      allowedValues: null,
      explicit: false
    };
  }

  function _normEvidenceText(s) {
    return String(s == null ? "" : s).replace(/\s+/g, "").trim();
  }
  function verifyEvidence(evidence, transcript) {
    var ev = String(evidence == null ? "" : evidence).trim();
    var evNorm = _normEvidenceText(ev);
    if (evNorm.length < 2) return { ok: false, reason: "missing-evidence" };
    if (transcript != null && String(transcript).trim() !== "") {
      var trNorm = _normEvidenceText(transcript);
      if (trNorm.indexOf(evNorm) < 0) return { ok: false, reason: "fabricated-evidence" };
    }
    return { ok: true, reason: "verified" };
  }

  /* 通用状态字段写入校验（none / read / restricted-write）：
   * proposal: { path, op, value, delta, current, evidence, channel }
   * opts: { policies, transcript, defaultAccess, clampOnExceed, scope, recordAudit, schema } */
  function validateFieldWrite(proposal, opts) {
    proposal = proposal || {};
    opts = opts || {};
    var path = _normPath(proposal.path || "");
    var policy = resolveFieldPolicy(path, opts.policies || (opts.schema && opts.schema.permissions), opts.defaultAccess);
    /* schema.bounds 若存在则覆盖默认范围 */
    if (opts.schema && opts.schema.bounds && opts.schema.bounds[path]) {
      var sb = opts.schema.bounds[path];
      if (isFinite(Number(sb.min))) policy.min = Number(sb.min);
      if (isFinite(Number(sb.max))) policy.max = Number(sb.max);
    }
    var cur = proposal.current;
    var op = String(proposal.op || "replace").toLowerCase();
    var proposedVal = proposal.value;
    if (op === "delta") {
      var d0 = Number(proposal.delta != null ? proposal.delta : proposal.value);
      var base0 = (cur == null || cur === "" || !isFinite(Number(cur))) ? 0 : Number(cur);
      proposedVal = isFinite(d0) ? (base0 + d0) : NaN;
    }
    var evidence = String(proposal.evidence != null ? proposal.evidence : (opts.evidence != null ? opts.evidence : "")).trim();
    var scope = String(opts.scope || opts.auditScope || "");
    var channel = String(proposal.channel || opts.channel || "field");
    var eventId = String(proposal.eventId || proposal.sourceEventId || opts.eventId || opts.sourceEventId || "");
    var doAudit = opts.recordAudit !== false;

    function reject(reason, detail) {
      var rec = doAudit ? recordAudit({
        scope: scope, channel: channel, path: path, access: policy.access,
        decision: "rejected", reason: reason, detail: detail || reason,
        current: cur, proposed: proposedVal, finalValue: cur, evidence: evidence, eventId: eventId
      }) : null;
      return {
        ok: false, access: policy.access, path: path, current: cur, proposed: proposedVal,
        acceptedValue: cur, delta: 0, reason: reason, detail: detail || reason,
        evidence: evidence, auditEntry: rec
      };
    }

    if (!path) return reject("invalid-path", "字段路径为空");
    if (policy.access === FIELD_ACCESS.NONE) {
      return reject("permission-none", "字段权限为 none（模型不可见、禁止写入）");
    }
    if (policy.access === FIELD_ACCESS.READ) {
      return reject("permission-readonly", "字段权限为 read（只读，禁止模型修改）");
    }
    /* restricted-write: 校验证据 -> 类型/枚举 -> 单轮幅度 -> 范围 */
    if (policy.requireEvidence) {
      var evRes = verifyEvidence(evidence, opts.transcript);
      if (!evRes.ok) {
        return reject(evRes.reason, evRes.reason === "missing-evidence" ? "缺少本轮对话证据" : "提议证据未出现在本轮对话原文中");
      }
    }
    if (policy.allowedValues && policy.allowedValues.length) {
      if (policy.allowedValues.indexOf(proposedVal) < 0 && policy.allowedValues.indexOf(String(proposedVal)) < 0) {
        return reject("invalid-enum", "提议值不在允许枚举内");
      }
    }
    var isNumericField = (policy.min !== null || policy.max !== null || policy.maxDelta !== null ||
      op === "delta" || typeof cur === "number" || typeof proposedVal === "number");
    var finalVal = proposedVal;
    var delta = 0;
    var clamped = false;
    if (isNumericField) {
      var numProp = Number(proposedVal);
      if (!isFinite(numProp)) return reject("invalid-value", "数值字段收到非法数字");
      var numCur = (cur == null || cur === "" || !isFinite(Number(cur))) ? 0 : Number(cur);
      delta = numProp - numCur;
      if (policy.maxDelta !== null && Math.abs(delta) > policy.maxDelta) {
        if (opts.clampOnExceed) {
          delta = delta > 0 ? policy.maxDelta : -policy.maxDelta;
          finalVal = numCur + delta;
          clamped = true;
        } else {
          return reject("delta-exceeded", "单轮变动幅度 " + delta + " 超过上限 ±" + policy.maxDelta);
        }
      }
      if (policy.min !== null && finalVal < policy.min) {
        if (opts.clampOnExceed) { finalVal = policy.min; delta = finalVal - numCur; clamped = true; }
        else return reject("out-of-range", "目标值 " + finalVal + " 低于下限 " + policy.min);
      }
      if (policy.max !== null && finalVal > policy.max) {
        if (opts.clampOnExceed) { finalVal = policy.max; delta = finalVal - numCur; clamped = true; }
        else return reject("out-of-range", "目标值 " + finalVal + " 高于上限 " + policy.max);
      }
    }
    var recOk = (doAudit && (clamped || opts.recordAccepted !== false)) ? recordAudit({
      scope: scope, channel: channel, path: path, access: policy.access,
      decision: clamped ? "clamped" : "accepted",
      reason: clamped ? "clamped-to-policy" : "accepted",
      detail: clamped ? "超幅/越界已按规则裁定" : "通过受限写校验",
      current: cur, proposed: proposedVal, finalValue: finalVal, evidence: evidence, eventId: eventId
    }) : null;
    return {
      ok: true, access: policy.access, path: path, current: cur, proposed: proposedVal,
      acceptedValue: finalVal, delta: delta, clamped: clamped,
      reason: clamped ? "clamped-to-policy" : "accepted",
      detail: clamped ? "已裁定" : "通过", evidence: evidence, auditEntry: recOk
    };
  }

  /* 注入侧权限过滤：彻底剥离 none 字段，标记 read / restricted-write 字段 */
  function filterStateForPrompt(obj, opts) {
    opts = opts || {};
    var policies = opts.policies || (opts.schema && opts.schema.permissions) || null;
    var defaultAccess = opts.defaultAccess || FIELD_ACCESS.READ;
    var hidden = [], readOnly = [], restricted = [];
    function walk(node, prefix) {
      if (!node || typeof node !== "object" || Array.isArray(node)) return node;
      var out = {};
      var keys = Object.keys(node);
      for (var i = 0; i < keys.length; i++) {
        var k = keys[i];
        if (_unsafeKey(k)) continue;
        var path = prefix ? (prefix + "." + k) : k;
        var pol = resolveFieldPolicy(path, policies, defaultAccess);
        if (pol.access === FIELD_ACCESS.NONE) {
          hidden.push({ path: path, reason: "permission-none" });
          continue;
        }
        var v = node[k];
        if (v && typeof v === "object" && !Array.isArray(v)) {
          var sub = walk(v, path);
          if (sub && Object.keys(sub).length) out[k] = sub;
        } else {
          out[k] = v;
          if (pol.access === FIELD_ACCESS.READ) readOnly.push(path);
          else if (pol.access === FIELD_ACCESS.RESTRICTED_WRITE) {
            restricted.push({ path: path, min: pol.min, max: pol.max, maxDelta: pol.maxDelta, requireEvidence: pol.requireEvidence });
          }
        }
      }
      return out;
    }
    var visible = (obj && typeof obj === "object" && !Array.isArray(obj)) ? walk(obj, "") : {};
    return { visible: visible, hidden: hidden, readOnly: readOnly, restricted: restricted };
  }

  function sanitizeZone(zone, opts) {
    var out = {};
    if (!zone || typeof zone !== "object") return out;
    opts = opts || {};
    var favorOf = typeof opts.favorOf === "function" ? opts.favorOf : function () { return 0; };
    var ledger = opts.ledger || null;
    var scope = String(opts.auditScope || opts.scope || "");
    var zoneEvidence = String(zone["证据"] || zone.evidence || opts.evidence || "").trim();
    var want = {}; /* name -> 期望增量合计 */
    Object.keys(zone).forEach(function (key) {
      if (key === "证据" || key === "evidence") return;
      var name = parseZoneKey(key);
      if (name === null) {
        /* 企图在 <status> 中写 none/read 关键字段时拦截留痕 */
        var pol = resolveFieldPolicy(key, opts.policies, null);
        if (pol.access === FIELD_ACCESS.NONE || pol.access === FIELD_ACCESS.READ) {
          var rejRec = recordAudit({
            scope: scope, channel: "status-zone", path: key, access: pol.access,
            decision: "rejected", reason: pol.access === FIELD_ACCESS.NONE ? "permission-none" : "permission-readonly",
            detail: "status 区块不允许修改该权限字段", current: null, proposed: zone[key], finalValue: null, evidence: zoneEvidence
          });
          if (Array.isArray(opts.rejected) && rejRec) opts.rejected.push(rejRec);
        }
        return;
      }
      if (name === "") { if (!opts.defaultTarget) return; name = opts.defaultTarget; }
      var p = extractNum(zone[key]);
      if (!p) return;
      var delta = p.isDelta ? p.num : p.num - (favorOf(name) || 0);
      want[name] = (want[name] || 0) + delta;
    });
    Object.keys(want).forEach(function (name) {
      var cur = favorOf(name) || 0;
      var rawDelta = want[name];
      if (opts.requireEvidence || zoneEvidence) {
        var evCheck = verifyEvidence(zoneEvidence, opts.transcript);
        if (!evCheck.ok) {
          var rEv = recordAudit({
            scope: scope, channel: "status-zone", path: "角色状态." + name + ".好感", access: FIELD_ACCESS.RESTRICTED_WRITE,
            decision: "rejected", reason: evCheck.reason, detail: "好感变更未通过证据校验",
            current: cur, proposed: cur + rawDelta, finalValue: cur, evidence: zoneEvidence
          });
          if (Array.isArray(opts.rejected) && rEv) opts.rejected.push(rEv);
          return;
        }
      }
      var res = ledger
        ? ledger.propose({ name: name, current: cur, delta: rawDelta, source: "text", milestone: false })
        : { delta: Math.max(-TEXT_CAP, Math.min(TEXT_CAP, Math.round(rawDelta))), value: clamp100(cur + Math.max(-TEXT_CAP, Math.min(TEXT_CAP, Math.round(rawDelta)))) };
      if (Math.round(rawDelta) !== res.delta) {
        recordAudit({
          scope: scope, channel: "status-zone", path: "角色状态." + name + ".好感", access: FIELD_ACCESS.RESTRICTED_WRITE,
          decision: "clamped", reason: Math.abs(rawDelta) > TEXT_CAP ? "delta-exceeded" : "stage-gate",
          detail: "提议增量 " + Math.round(rawDelta) + " 裁定为 " + res.delta,
          current: cur, proposed: cur + Math.round(rawDelta), finalValue: res.value != null ? res.value : cur + res.delta,
          evidence: zoneEvidence
        });
      }
      if (res.delta) out[name + "好感"] = (res.delta > 0 ? "+" : "") + res.delta;
    });
    return out;
  }

  return {
    THRESHOLDS: THRESHOLDS, STAGES: STAGES,
    TEXT_CAP: TEXT_CAP, EVENT_CAP: EVENT_CAP, RELEASE_AT: RELEASE_AT,
    FIELD_ACCESS: FIELD_ACCESS,
    stageOf: stageOf, stageIndexOf: stageIndexOf, stageName: stageName,
    createLedger: createLedger, sanitizeZone: sanitizeZone,
    resolveFieldPolicy: resolveFieldPolicy, verifyEvidence: verifyEvidence,
    validateFieldWrite: validateFieldWrite, filterStateForPrompt: filterStateForPrompt,
    recordAudit: recordAudit, getAuditLog: getAuditLog, clearAuditLog: clearAuditLog,
    refreshAuditSnapshot: refreshAuditSnapshot
  };
})();

if (typeof module !== "undefined" && module.exports) { module.exports = RP_ADJUDICATE; }
