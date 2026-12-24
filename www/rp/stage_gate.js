/* K6 stage gate: deterministic relationship affordances and evidence contracts.
 * The stage table is intentionally shared with status.js/adjudicate.js:
 * 0/20/40/60/80 => 疏远/平淡/友善/亲近/倾心.
 * No model output, random source, or permanent relation-state write happens here.
 */
(function (root) {
  "use strict";
  var THRESHOLDS = [0, 20, 40, 60, 80];
  var NAMES = ["疏远", "平淡", "友善", "亲近", "倾心"];
  var STAGES = NAMES.map(function (name, i) {
    return {index: i, name: name, threshold: THRESHOLDS[i]};
  });
  var TABLE = [
    {allowed: ["greeting", "small_talk"], gated: ["gift", "share_feeling", "personal_story", "ask_help"], blocked: ["trusted_task", "secret", "affectionate_touch", "intimate_touch"]},
    {allowed: ["greeting", "small_talk", "gift"], gated: ["share_feeling", "personal_story", "ask_help", "trusted_task"], blocked: ["secret", "affectionate_touch", "intimate_touch"]},
    {allowed: ["greeting", "small_talk", "gift", "share_feeling", "personal_story"], gated: ["ask_help", "trusted_task", "secret"], blocked: ["affectionate_touch", "intimate_touch"]},
    {allowed: ["greeting", "small_talk", "gift", "share_feeling", "personal_story", "ask_help", "trusted_task", "secret"], gated: ["affectionate_touch"], blocked: ["intimate_touch"]},
    {allowed: ["greeting", "small_talk", "gift", "share_feeling", "personal_story", "ask_help", "trusted_task", "secret", "affectionate_touch", "intimate_touch"], gated: [], blocked: []}
  ];
  var SENSITIVE = {gift: 1, share_feeling: 1, personal_story: 1, ask_help: 1, trusted_task: 1, secret: 1, affectionate_touch: 1, intimate_touch: 1};

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function obj(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function text(v) { return typeof v === "string" && v.trim().length > 0; }
  function number(v) { return typeof v === "number" && isFinite(v); }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function clampStage(v) { v = Math.round(Number(v)); return isFinite(v) ? Math.max(0, Math.min(STAGES.length - 1, v)) : 0; }
  function indexFromValue(v) {
    var n = Number(v), i = 0;
    if (!isFinite(n)) return 0;
    for (var k = 0; k < THRESHOLDS.length; k++) if (n >= THRESHOLDS[k]) i = k;
    return i;
  }
  function stageIndex(input) {
    if (typeof input === "number") return clampStage(input);
    if (typeof input === "string") {
      var byName = NAMES.indexOf(input.trim());
      return byName >= 0 ? byName : indexFromValue(input);
    }
    if (obj(input)) {
      if (number(input.index)) return clampStage(input.index);
      if (text(input.name) && NAMES.indexOf(input.name.trim()) >= 0) return NAMES.indexOf(input.name.trim());
      if (number(input.relation_base)) return indexFromValue(input.relation_base);
      if (number(input.favor)) return indexFromValue(input.favor);
      if (number(input.score)) return indexFromValue(input.score);
      if (number(input.closeness)) return indexFromValue(input.closeness);
      if (text(input.stage)) return stageIndex(input.stage);
    }
    return 0;
  }
  function stageInfo(input) { return copy(STAGES[stageIndex(input)]); }
  function affordancesFor(input) {
    var row = TABLE[stageIndex(input)];
    return {allowed: row.allowed.slice(), gated: row.gated.slice(), blocked: row.blocked.slice()};
  }
  function affordanceSet(row, action) {
    if (row.allowed.indexOf(action) >= 0) return "allowed";
    if (row.gated.indexOf(action) >= 0) return "gated";
    if (row.blocked.indexOf(action) >= 0) return "blocked";
    return "blocked";
  }
  function stageByRelation(relation) {
    relation = relation || {};
    if (number(relation.relation_base)) return {relation_base: relation.relation_base};
    if (number(relation.favor)) return {favor: relation.favor};
    if (number(relation.score)) return {score: relation.score};
    if (number(relation.closeness)) return {closeness: relation.closeness};
    return relation.stage;
  }
  function exceptionAt(exception, now) {
    var valid = obj(exception) && text(exception.reason) && number(exception.expiresAt) && number(now);
    var active = valid && now < exception.expiresAt && exception.used !== true;
    return {active: !!active, id: valid && text(exception.id) ? exception.id : "", reason: valid ? exception.reason : "", expiresAt: valid ? exception.expiresAt : null, oneTime: !!(exception && exception.oneTime), invalid: !!exception && !valid};
  }
  function boundaryMatch(boundaries, action) {
    var list = Array.isArray(boundaries) ? boundaries : [];
    var malformed = false;
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      if (!obj(b)) { malformed = true; continue; }
      var triggers = [];
      [b.trigger_action, b.trigger, b.affordance, b.action].forEach(function (v) {
        if (typeof v === "string") triggers.push(v);
        else if (Array.isArray(v)) v.forEach(function (x) { if (typeof x === "string") triggers.push(x); });
      });
      if (!triggers.length) { malformed = true; continue; }
      if (triggers.indexOf(action) >= 0) return {available: true, fallback: false, hit: true,
        id: text(b.id) ? b.id : "boundary:" + action, protectedGoal: text(b.protected_goal) ? b.protected_goal : "角色底线",
        severity: Number.isInteger(b.severity) ? Math.max(0, Math.min(3, b.severity)) : 1, row: b};
    }
    return {available: list.length > 0 && !malformed, fallback: list.length === 0 || malformed, hit: false, id: "", protectedGoal: "", severity: 0};
  }
  function moodGuard(mood, guard, action) {
    mood = number(mood) ? mood : 0; guard = number(guard) ? guard : 0;
    var hit = !!SENSITIVE[action] && (guard >= 70 || mood <= -50);
    var reasons = [];
    if (guard >= 70) reasons.push("戒备=" + guard + "≥70");
    if (mood <= -50) reasons.push("心情=" + mood + "≤-50");
    return {mood: mood, guard: guard, hit: hit, reasons: reasons};
  }
  function response(type, reason, condition) {
    return {type: type, reason: reason, condition: condition || "", preservePlayerInput: true};
  }
  function decide(input) {
    input = input || {};
    var action = String(input.action || "").trim();
    var st = stageInfo(own(input, "stage") ? input.stage : stageByRelation(input.relation || input));
    var sets = affordancesFor(st.index), set = affordanceSet(sets, action);
    var boundary = boundaryMatch(input.boundaries, action);
    var now = number(input.now) ? input.now : 0;
    var exception = exceptionAt(input.stageException, now);
    var mg = moodGuard(input.mood, input.guard, action);
    var trace = {stage: st, affordance: {action: action, set: set, allowed: sets.allowed.slice(), gated: sets.gated.slice(), blocked: sets.blocked.slice()},
      boundary: {available: boundary.available, fallback: boundary.fallback, hit: boundary.hit, id: boundary.id, protectedGoal: boundary.protectedGoal},
      moodGuard: mg, stageException: exception};
    var reason = "阶段「" + st.name + "」：";
    var result = {allowed: false, decision: "refuse", reasonCode: "stage-gate", reason: reason, trace: trace,
      response: null, permanentStageChange: false, modelDrift: false};
    if (boundary.hit) {
      result.reasonCode = "boundary";
      result.reason += "命中底线「" + boundary.id + "」";
      result.response = response("refusal", result.reason, "满足底线要求后再谈");
      return result;
    }
    if (mg.hit) {
      result.reasonCode = "mood-guard";
      result.reason += "当前心情/戒备触发第三重门（" + mg.reasons.join("、") + "）";
      result.response = response("hesitation", result.reason, "先缓和情绪并降低戒备");
      return result;
    }
    if (exception.active && set !== "allowed") {
      result.allowed = true;
      result.decision = "allow";
      result.reasonCode = "stage-exception";
      result.reason += "临时越阶：" + exception.reason + "（截至剧情钟 " + exception.expiresAt + "，不改变永久阶段）";
      result.response = response("conditional_exchange", result.reason, exception.oneTime ? "仅此一次" : "例外有效期内");
      return result;
    }
    if (set === "allowed") {
      result.allowed = true;
      result.decision = "allow";
      result.reasonCode = "allowed";
      result.reason += "行为在 allowed 集合内";
      result.response = response("allow", result.reason, "");
      return result;
    }
    if (set === "gated") {
      result.reasonCode = "stage-gated";
      result.reason += "行为在 gated 集合内，需要角色内动机或条件交换";
      result.response = response("conditional_exchange", result.reason, "说明动机、代价或先完成关系条件");
      result.modelDrift = input.internalMotivation === true ? false : true;
      return result;
    }
    result.reasonCode = "stage-blocked";
    result.reason += "行为在 blocked 集合内，当前阶段不开放";
    result.response = response("refusal", result.reason, "先完成升级证据或等待关系阶段变化");
    result.modelDrift = input.internalMotivation === true ? false : true;
    return result;
  }
  function evidenceRow(e) {
    return obj(e) && text(e.id) && text(e.source) && text(e.quote) && ["event", "milestone", "consistent_behavior"].indexOf(e.type) >= 0;
  }
  function proposeUpgrade(input) {
    input = input || {};
    var current = stageIndex(input.currentStage), target = stageIndex(input.targetStage), evidence = Array.isArray(input.evidence) ? input.evidence.filter(evidenceRow) : [];
    var next = current + 1, milestone = evidence.some(function (e) { return e.type === "milestone"; });
    var event = evidence.some(function (e) { return e.type === "event"; });
    var sources = {};
    evidence.filter(function (e) { return e.type === "consistent_behavior"; }).forEach(function (e) { sources[e.source] = 1; });
    var repeated = Object.keys(sources).length >= 2;
    var ok = target === next && (milestone || event || repeated);
    var reason = ok ? "升级证据已满足" : (target !== next ? "阶段升级只能逐阶进行" : "缺少可追溯事件/里程碑/多次一致行为证据");
    return {ok: ok, currentStage: current, targetStage: target, target: ok ? copy(STAGES[target]) : null,
      evidence: copy(evidence), evidenceTypes: {event: event, milestone: milestone, repeated: repeated}, reason: reason,
      permanentStageChange: false};
  }
  function upgradeHint(input) {
    var i = stageIndex(input);
    return i >= STAGES.length - 1 ? "已达最高阶段" : "下一阶需：可定位事件/里程碑，或来自不同事件的2次一致行为";
  }
  function summary(relation) {
    relation = relation || {};
    var i = stageIndex(stageByRelation(relation)), st = STAGES[i], row = TABLE[i];
    return "阶段门：" + st.name + "；allowed=" + row.allowed.join("、") + "；gated=" + (row.gated.join("、") || "无") + "；blocked=" + (row.blocked.join("、") || "无") + "；升级还差=" + upgradeHint(i);
  }
  function toAttributionInput(result, context) {
    context = context || {};
    if (!result || !result.trace || !text(context.id) || !text(context.sourceEventId) || !text(context.targetId) || !text(context.chapterId) || !number(context.storyClock)) throw new Error("stage_gate: K8 attribution context required");
    var b = result.trace.boundary, type = b.hit ? "boundary" : (result.reasonCode === "mood-guard" ? "guard" : "stage");
    var boundaryId = b.hit ? b.id : "stage:" + result.trace.stage.name;
    var protectedGoal = b.hit ? b.protectedGoal : "阶段分寸与角色自主";
    var severity = b.hit ? b.severity : (result.reasonCode === "stage-blocked" ? 2 : 1);
    return {id: context.id, source_event_id: context.sourceEventId, target_id: context.targetId, category: "refusal",
      reason_code: result.reasonCode, reason: result.reason, dimensions: ["mood", "guard", "stage"], duration: number(context.duration) ? context.duration : null,
      story_clock: context.storyClock, chapter_id: context.chapterId, semantic_confirmed: true, action: "refuse",
      refusal: {boundary_id: boundaryId, trigger_action: result.trace.affordance.action, refusal_type: type, severity: severity,
        protected_goal: protectedGoal, cooldown: number(context.cooldown) ? context.cooldown : 0,
        repair_conditions: [{id: "respect-stage-gate", description: result.response && result.response.condition || "尊重当前阶段边界"}], player_reaction: "none"}};
  }
  var api = {stages: STAGES.map(function (x) { return copy(x); }), thresholds: THRESHOLDS.slice(), stageIndex: stageIndex,
    stageInfo: stageInfo, affordancesFor: affordancesFor, decide: decide, proposeUpgrade: proposeUpgrade,
    upgradeHint: upgradeHint, summary: summary, toAttributionInput: toAttributionInput};
  if (root) root.RP_STAGE_GATE = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
