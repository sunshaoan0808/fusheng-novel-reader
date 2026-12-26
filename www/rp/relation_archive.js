/* RP_RELARCHIVE — 关系档案（2026-12-12，只读聚合）。
 *
 * 把已经存在的关系记忆显式摊开：好感（RP_WIRING）、约定与共同经历
 * （RP_MEM 的 event3/record3 + RP_BONDS 羁绊簿）、学习记录（ND_STUDY）。
 * 铁律：只读，不新增采集、不写 localStorage、不生成新事实。
 * 空数据/坏数据一律返回空段，让页面给诚实的空态。
 */
var RP_RELARCHIVE = (function () {
  "use strict";

  var PROMISE_MAX = 6;
  var EXPERIENCE_MAX = 8;
  var COURSE_MAX = 6;
  var SESSION_MAX = 6;

  /* 供编年史用的全量导出：绕开 collect 的 PROMISE_MAX/EXPERIENCE_MAX/COURSE_MAX 截断，
   * 不做任何 max 切片（分章封顶由调用方按章控制）。只读，不写存储。 */
  function collectRaw(runId, name, opts) {
    opts = opts || {};
    runId = String(runId || "");
    name = String(name || "");
    var perspective = _perspective(runId, name, opts);
    var promises = [];
    var experiences = _dynamicRelations(runId, name, perspective.sourceHistory);
    var st = null;
    try { st = (typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.get === "function") ? RP_MEM.get(runId, name) : null; }
    catch (e) { st = null; }
    _events(st, perspective).forEach(function (e) {
      var ag = e && e.agreements != null ? String(e.agreements).trim() : "";
      var meta = _sourceMeta(e, perspective.sourceHistory);
      if (ag) promises.push(Object.assign({ text: ag.slice(0, 200), topic: String(e.topic || ""), ts: _ts(e) }, meta));
      var topic = String((e && e.topic) || "").trim();
      var state = String((e && e.state) || "").trim();
      var text = topic && state ? (topic + " —— " + state) : (topic || state);
      if (text) experiences.push(Object.assign({ text: text.slice(0, 200), kind: String((e && e.kind) || "事件"),
        topic: topic, impact: String((e && e.relationshipImpact) || "").trim(),
        attitude: String((e && e.attitudeToUser) || "").trim(), tAnchor: String((e && e.t_anchor) || ""), ts: _ts(e) }, meta));
    });
    _latest(st, "record3").filter(function (r) { return _visible(r, perspective); }).forEach(function (r) {
      var g = String((r && r.gist) || "").trim();
      if (g) experiences.push(Object.assign({ text: g.slice(0, 200), kind: "记录", topic: "", impact: "", attitude: "", tAnchor: "", ts: _ts(r) }, _sourceMeta(r, perspective.sourceHistory)));
    });
    try {
      if (typeof RP_BONDS !== "undefined" && RP_BONDS && typeof RP_BONDS.forChar === "function") {
        (RP_BONDS.forChar(runId, name) || []).forEach(function (b) {
          var text = String((b && b.text) || "").trim();
          if (text) experiences.push({ text: text.slice(0, 200), kind: String((b && b.kind) || "共同经历"),
            topic: "", impact: "", attitude: "", tAnchor: "", ts: parseInt(b && b.ts, 10) || 0 });
        });
      }
    } catch (e) { }
    promises = _uniq(promises);
    experiences = _uniq(experiences);
    var study = _study(runId, name, true);
    var favor = _favor(runId, name);
    return { runId: runId, name: name, favor: favor, promises: promises, experiences: experiences,
      study: study,
      counts: { promises: promises.length, experiences: experiences.length,
        studyCourses: study.courses.length, studySessions: study.sessions.length } };
  }

  function _sourceMeta(entry, history) {
    var meta = {};
    if (!entry) return meta;
    ["msg_from", "msg_to", "quoteStatus", "quoteSourceId"].forEach(function (key) {
      if (entry[key] != null) meta[key] = entry[key];
    });
    if (!entry.src) return meta;
    var ref = entry.src;
    return Object.assign(meta, { src: Object.assign({}, ref),
      sourceStatus: ref.msgId != null && ref.stamp && typeof RP_MEM !== "undefined" && RP_MEM.sourceStatus
        ? RP_MEM.sourceStatus(entry, history) : "unverified" });
  }
  function _latest(st, key) {
    var arr = (st && st[key]) || [];
    if (!Array.isArray(arr)) return [];
    var out = arr;
    var versioned = arr.some(function (e) { return !!(e && (e.v || e.vid)); });
    try {
      if (versioned && typeof RP_APEX !== "undefined" && RP_APEX && typeof RP_APEX.latestOf === "function" &&
          typeof RP_APEX.on === "function" && RP_APEX.on()) {
        out = RP_APEX.latestOf(arr);
      }
    } catch (e) { out = arr; }
    return out.filter(function (x) { return x && !x.void && (x.supersededBy == null || x.supersededBy === ""); });
  }
  function _ts(e) {
    var t = parseInt(e && (e.updatedAt || e.ts || e.at), 10);
    return isFinite(t) ? t : 0;
  }
  function _uniq(list, max) {
    var seen = {}, out = [];
    list.slice().sort(function (a, b) { return (b.ts || 0) - (a.ts || 0); }).forEach(function (x) {
      var k = String(x.text || "").trim();
      if (!k || seen[k]) return;
      seen[k] = 1;
      out.push(x);
    });
    return max == null ? out : out.slice(0, max);
  }
  function _favor(runId, name) {
    try {
      if (typeof RP_WIRING !== "undefined" && RP_WIRING && typeof RP_WIRING.favorTier === "function") {
        var t = RP_WIRING.favorTier(runId, name);
        if (t && typeof t.value === "number" && isFinite(t.value)) {
          return { value: Math.max(0, Math.min(100, Math.round(t.value))),
            level: typeof t.level === "number" ? t.level : 0,
            levelName: String(t.levelName || "") };
        }
      }
      if (typeof RP_WIRING !== "undefined" && RP_WIRING && typeof RP_WIRING.favorOf === "function") {
        var v = RP_WIRING.favorOf(runId, name);
        if (typeof v === "number" && isFinite(v))
          return { value: Math.max(0, Math.min(100, Math.round(v))), level: 0, levelName: "" };
      }
    } catch (e) { /* 好感引擎不可用时整段省略 */ }
    return null;
  }
  function _perspective(runId, name, opts) {
    var p = opts && opts.perspective;
    var base = p && typeof p === "object" ? p : { world: runId, worldId: runId, characterIds: name ? [name] : [] };
    var history = opts && opts.history;
    if (!Array.isArray(history) && typeof memorySourceHistory === "function") history = memorySourceHistory(runId, name);
    history = typeof RP_MEM !== "undefined" && RP_MEM.sourceHistory ? RP_MEM.sourceHistory(runId, name, history) : [];
    return Object.assign({}, base, {sourceHistory: history});
  }
  function _visible(entry, perspective) {
    try {
      if(typeof RP_MEM !== "undefined" && RP_MEM.sourceStatus &&
          RP_MEM.sourceStatus(entry, perspective && perspective.sourceHistory) === "invalid") return false;
      if (typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.memoryVisibility === "function")
        return !!RP_MEM.memoryVisibility(entry, perspective).ok;
      if (typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.knowledgeVisible === "function")
        return RP_MEM.knowledgeVisible(entry, perspective) !== false;
    } catch (e) { /* 可见性 API 缺失时保持旧条目兼容 */ }
    return true;
  }
  function _events(st, perspective) {
    return _latest(st, "event3").filter(function (e) { return _visible(e, perspective); });
  }
  /* 剧情线动态关系的只读投影：关系层按当前角色键隔离，这里只收当前角色
   * 参与且有摘要的条目。放在已有事件之前，重复文本去重时优先保留来源标记。 */
  function _dynamicRelations(runId, name, history) {
    var out = [];
    try {
      if (typeof AGENT_RELATIONS === "undefined" || !AGENT_RELATIONS ||
          typeof AGENT_RELATIONS.getDyn !== "function") return out;
      var dyn = AGENT_RELATIONS.getDyn(runId, name);
      if (!Array.isArray(dyn)) return out;
      dyn.forEach(function (d) {
        if (!d || !d.summary) return;
        var evidence = typeof RP_MEM !== "undefined" && RP_MEM.sourceHistory ? RP_MEM.sourceHistory(runId, name, history) : [];
        if(typeof RP_MEM !== "undefined" && RP_MEM.sourceStatus && RP_MEM.sourceStatus(d, evidence) === "invalid") return;
        var a = String(d.a || "").trim();
        var b = String(d.b || "").trim();
        if (!a || !b || (a !== name && b !== name)) return;
        var other = a === name ? b : a;
        var summary = String(d.summary).trim();
        if (!summary) return;
        out.push(Object.assign({
          text: ("与" + other + "：" + summary).slice(0, 200),
          kind: "动态关系",
          source: "agent-relations",
          sourceLabel: "剧情线动态关系",
          topic: "",
          impact: String(d.type || "").trim(),
          attitude: "",
          tAnchor: "",
          ts: _ts(d)
        }, _sourceMeta(d, evidence)));
      });
    } catch (e) { /* 动态关系层不可用时不影响既有档案 */ }
    return out;
  }
  function _study(runId, name, full) {
    var out = { courses: [], sessions: [], done: 0, total: 0, due: 0, streak: 0, todayStudied: false,
      lastDay: "", diaryCount: 0 };
    if (typeof ND_STUDY === "undefined" || !ND_STUDY || typeof ND_STUDY.lessons !== "function")
      return out;
    var relatedIds = {};
    try {
      (ND_STUDY.lessons() || []).forEach(function (L) {
        if (!L || !L.id) return;
        var raw = null;
        try { raw = (typeof ND_STUDY.lessonById === "function") ? ND_STUDY.lessonById(L.id) : null; } catch (e) { raw = null; }
        var ref = raw && raw.tutorRef;
        var byTutor = !!(ref && String(ref.name || "") === name);
        var byTutorName = !!(raw && String(raw.tutor || "") === name);
        var byBook = !!(L.origin && String(L.origin.bookId || "") === runId);
        if (!byTutor && !byTutorName && !byBook) return;
        relatedIds[L.id] = 1;
        out.courses.push({
          id: L.id,
          title: String(L.title || ""),
          pct: Math.max(0, Math.min(100, parseInt(L.pct, 10) || 0)),
          done: Math.max(0, parseInt(L.done, 10) || 0),
          total: Math.max(0, parseInt(L.total, 10) || 0),
          completed: !!L.completed,
          due: Math.max(0, parseInt(L.due, 10) || 0),
          goalType: String(L.goalType || "study")
        });
        out.done += Math.max(0, parseInt(L.done, 10) || 0);
        out.total += Math.max(0, parseInt(L.total, 10) || 0);
        out.due += Math.max(0, parseInt(L.due, 10) || 0);
        if (typeof ND_STUDY.diaryOf === "function") {
          try { if (ND_STUDY.diaryOf(L.id)) out.diaryCount++; } catch (e) { /* 日记缺失不算错 */ }
        }
      });
      if (!full) out.courses = out.courses.slice(0, COURSE_MAX);
      /* 课堂编组（陪练/考官/记录员）：只读查询，不新增采集；课程卡不收的
       * 编组参与记录也在这里补上，关系档案才不会漏掉「一起上过课」的痕迹。 */
      try {
        if (typeof ND_STUDY.sessionsFor === "function") {
          var ss = ND_STUDY.sessionsFor(name) || [];
          out.sessions = (full ? ss : ss.slice(0, SESSION_MAX)).map(function (x) {
            x = x || {};
            var roles = Array.isArray(x.roles) ? x.roles.filter(function (r) { return r && r.role; }).map(function (r) {
              return { key: String(r.key || ""), role: String(r.role) };
            }) : [];
            return {
              lessonId: String(x.lessonId || ""),
              title: String(x.title || "").slice(0, 120),
              roles: roles,
              roleText: roles.map(function (r) { return r.role; }).join("、"),
              day: String(x.day || ""),
              completed: !!x.completed,
              done: Math.max(0, parseInt(x.done, 10) || 0),
              total: Math.max(0, parseInt(x.total, 10) || 0),
              pct: Math.max(0, Math.min(100, parseInt(x.pct, 10) || 0))
            };
          });
          out.sessions.forEach(function (x) { if (x.lessonId) relatedIds[x.lessonId] = 1; });
        }
      } catch (e) { /* 编组查询失败不影响课程卡 */ }
      try {
        var sum = (typeof ND_STUDY.dueSummary === "function") ? ND_STUDY.dueSummary() : null;
        if (sum) {
          out.streak = Math.max(0, parseInt(sum.streak, 10) || 0);
          out.todayStudied = !!sum.todayStudied;
        }
      } catch (e) { /* 摘要失败保留课程数据 */ }
      try {
        var acts = (typeof ND_STUDY.activity === "function") ? ND_STUDY.activity() : null;
        var days = acts && acts.days;
        if (days && typeof days === "object") {
          Object.keys(days).sort().reverse().some(function (day) {
            var row = days[day];
            if (!row || typeof row !== "object") return false;
            var hit = Object.keys(relatedIds).some(function (id) { return (parseInt(row[id], 10) || 0) > 0; });
            if (hit) out.lastDay = day;
            return hit;
          });
        }
      } catch (e) { /* 活动记录缺失不影响课程卡 */ }
    } catch (e) { /* 同修引擎异常时整段降级 */ }
    return out;
  }

  /* 聚合一份档案。opts 目前只留 now（测试/未来用），不写任何存储。 */
  function collect(runId, name, opts) {
    opts = opts || {};
    runId = String(runId || "");
    name = String(name || "");
    var perspective = _perspective(runId, name, opts);
    var promises = [];
    var experiences = _dynamicRelations(runId, name, perspective.sourceHistory);
    var st = null;
    try { st = (typeof RP_MEM !== "undefined" && RP_MEM && typeof RP_MEM.get === "function") ? RP_MEM.get(runId, name) : null; }
    catch (e) { st = null; }
    _events(st, perspective).forEach(function (e) {
      var ag = e && e.agreements != null ? String(e.agreements).trim() : "";
      var meta = _sourceMeta(e, perspective.sourceHistory);
      if (ag) promises.push(Object.assign({ text: ag.slice(0, 200), topic: String(e.topic || ""), ts: _ts(e) }, meta));
      var topic = String((e && e.topic) || "").trim();
      var state = String((e && e.state) || "").trim();
      var text = topic && state ? (topic + " —— " + state) : (topic || state);
      if (text) experiences.push(Object.assign({ text: text.slice(0, 200), kind: String((e && e.kind) || "事件"), ts: _ts(e) }, meta));
    });
    _latest(st, "record3").filter(function (r) { return _visible(r, perspective); }).forEach(function (r) {
      var g = String((r && r.gist) || "").trim();
      if (g) experiences.push(Object.assign({ text: g.slice(0, 200), kind: "记录", ts: _ts(r) }, _sourceMeta(r, perspective.sourceHistory)));
    });
    try {
      if (typeof RP_BONDS !== "undefined" && RP_BONDS && typeof RP_BONDS.forChar === "function") {
        (RP_BONDS.forChar(runId, name) || []).forEach(function (b) {
          var text = String((b && b.text) || "").trim();
          if (text) experiences.push({ text: text.slice(0, 200), kind: String((b && b.kind) || "共同经历"), ts: parseInt(b && b.ts, 10) || 0 });
        });
      }
    } catch (e) { /* 羁绊簿不可用时省略 */ }

    promises = _uniq(promises, PROMISE_MAX);
    experiences = _uniq(experiences, EXPERIENCE_MAX);
    var study = _study(runId, name);
    var counts = { promises: promises.length, experiences: experiences.length, studyCourses: study.courses.length,
      studySessions: study.sessions.length };
    return {
      runId: runId,
      name: name,
      favor: _favor(runId, name),
      promises: promises,
      experiences: experiences,
      study: study,
      counts: counts,
      hasAny: !!(counts.promises || counts.experiences || counts.studyCourses || counts.studySessions)
    };
  }

  /* 心跳素材：从同一份只读档案里取约定；未完话头优先取最近一句带钩子的话；
   * 场景线取最近一条 assistant 消息上的 scene 卡（place/period/weather）。 */
  function _sceneOf(hist) {
    var list = hist || [];
    var labels = { dawn: "清晨", morning: "上午", noon: "正午", afternoon: "下午", dusk: "黄昏", night: "夜里", midnight: "深夜" };
    for (var i = list.length - 1; i >= 0; i--) {
      var s = list[i] && list[i].scene;
      if (!s || typeof s !== "object") continue;
      var parts = [];
      if (s.place) parts.push("地点：" + s.place);
      if (s.period) parts.push("时段：" + (labels[s.period] || s.period));
      if (s.weather) parts.push("天气：" + s.weather);
      if (parts.length) return parts.join("；");
    }
    return "";
  }
  function heartbeatMaterials(runId, name, hist) {
    var a = collect(runId, name);
    var promises = a.promises.map(function (p) { return p.text; }).slice(0, 4);
    var continuation = "";
    var list = hist || [];
    for (var i = list.length - 1; i >= 0; i--) {
      var m = list[i];
      if (!m || m.role !== "assistant" || !m.content) continue;
      var t = String(m.content).trim();
      if (!t) continue;
      if (/[？?…]|等你|回头|下次|还没|约定|别忘了|记得/.test(t)) continuation = t.slice(-180);
      break;
    }
    if (!continuation && a.experiences.length) continuation = a.experiences[0].text;
    return { promises: promises, continuation: continuation, scene: _sceneOf(hist) };
  }

  return {
    collect: collect,
    collectRaw: collectRaw,
    heartbeatMaterials: heartbeatMaterials,
    _sceneOf: _sceneOf
  };
})();

if (typeof module !== "undefined" && module.exports) module.exports = RP_RELARCHIVE;
if (typeof window !== "undefined") window.RP_RELARCHIVE = RP_RELARCHIVE;
