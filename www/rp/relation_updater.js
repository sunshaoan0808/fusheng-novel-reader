/* K9/K10 deterministic relationship updater.
 * Base is a protected slow variable; mood is a bounded fast offset that regresses
 * toward zero by an explicit story-clock elapsed value. K10 keeps the story clock
 * separate from real absence time: absence only records a reunion and settlement.
 * Every write needs a caller-supplied source event. There is no random input here.
 * Browser: RP_RELATION_UPDATER and RP_RELATION_CLOCK; CommonJS: require('./relation_updater').
 */
(function (root) {
  "use strict";
  var common = typeof module !== "undefined" && module.exports;
  var R = common ? require("./relation_state.js") : root.RP_RELATION_STATE;
  if (!R) throw new Error("relation_updater: relation_state is required");

  var DEFAULTS = {
    baseMin: 0, baseMax: 100, moodMin: -100, moodMax: 100, moodBaseline: 0,
    moodRegressionPerClock: 1,
    baseGain: {positive: 2, negative: -1, boundary: 0, life_saving: 6, betrayal: -12, refusal: 0, misunderstanding: -1, neutral: 0},
    moodGain: {positive: 10, negative: -8, boundary: -5, life_saving: 20, betrayal: -35, refusal: -6, misunderstanding: -6, neutral: 0},
    impactBaseDelta: -35, impactSeverity: 3,
    guardGain: {boundary: 5, refusal: 5, negative: 0, betrayal: 15},
    resentmentGain: {boundary: 2, refusal: 2, negative: 0, betrayal: 30},
    repairMoodGain: 12, repairGuardDrop: 20, repairResentmentDrop: 60,
    repairTypes: {apology:{mood:12, guard:12, resentment:18, base:0}, compensation:{mood:7, guard:18, resentment:25, base:1}, explanation:{mood:4, guard:8, resentment:10, base:0}, boundary:{mood:2, guard:24, resentment:30, base:0}},
    repairRepeatScale: 0.65, repairBaseGain: 1, repairBaseLoss: 1,
    blackenEnterResentment: 80, blackenExitResentment: 35, blackenExitGuard: 35,
    hostileGuard: 70, hostileResentment: 70, guardedExitGuard: 25, guardedExitResentment: 25, coldWarGuard: 40,
    stageThresholds: [0, 20, 40, 60, 80]
  };
  var CATEGORIES = ["positive", "negative", "boundary", "life_saving", "betrayal", "refusal", "misunderstanding", "neutral"];

  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function obj(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function text(v) { return typeof v === "string" && v.trim().length > 0; }
  function finite(v) { return typeof v === "number" && Number.isFinite(v); }
  function nonnegative(v) { return finite(v) && v >= 0; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function check(ok, message) { if (!ok) throw new Error("relation_updater: " + message); }
  function copy(v) { return JSON.parse(JSON.stringify(v)); }
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (obj(v)) return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(v[k]); }).join(",") + "}";
    return JSON.stringify(v);
  }
  function merge(base, patch) {
    var out = copy(base);
    Object.keys(patch || {}).forEach(function (k) {
      if (obj(patch[k]) && obj(out[k])) out[k] = merge(out[k], patch[k]);
      else out[k] = copy(patch[k]);
    });
    return out;
  }
  function params(input) {
    var p = merge(DEFAULTS, input || {});
    ["baseMin", "baseMax", "moodMin", "moodMax", "moodBaseline", "moodRegressionPerClock", "impactBaseDelta", "impactSeverity",
      "repairMoodGain", "repairGuardDrop", "repairResentmentDrop", "blackenEnterResentment", "blackenExitResentment", "blackenExitGuard",
      "hostileGuard", "hostileResentment", "coldWarGuard"].forEach(function (k) { check(finite(p[k]), "invalid parameter " + k); });
    check(p.baseMin <= p.baseMax && p.moodMin <= p.moodMax && p.moodRegressionPerClock >= 0, "invalid parameter range");
    check(Array.isArray(p.stageThresholds) && p.stageThresholds.length > 0 && p.stageThresholds.every(finite), "invalid stage thresholds");
    return p;
  }
  function normalized(input) {
    check(obj(input), "event object required");
    var e = input.event && obj(input.event) ? input.event : input;
    var id = e.id;
    var source = e.source;
    var sourceEventId = e.source_event_id || (source && source.event_id);
    check(text(id), "event id required");
    check(obj(source) && text(sourceEventId), "source event required");
    var target = e.target_id || e.name;
    check(text(target), "target required");
    var category = e.category || "neutral";
    check(CATEGORIES.indexOf(category) >= 0, "invalid category");
    var severity = e.severity;
    if (!finite(severity) && e.refusal && finite(e.refusal.severity)) severity = e.refusal.severity;
    if (!finite(severity) && e.impact_event && finite(e.impact_event.severity)) severity = e.impact_event.severity;
    severity = finite(severity) ? clamp(Math.round(severity), 0, 3) : 0;
    var elapsed = own(e, "elapsed") ? e.elapsed : 0;
    check(nonnegative(elapsed), "elapsed must be nonnegative");
    var storyClock = own(e, "story_clock") ? e.story_clock : null;
    if (storyClock !== null) check(nonnegative(storyClock), "invalid story_clock");
    return {input:e, id:String(id), target:String(target), sourceEventId:String(sourceEventId), category:category,
      severity:severity, elapsed:elapsed, storyClock:storyClock, duration:own(e, "duration") ? e.duration : null,
      action:e.action || "event", repairStatus:e.repair_status || null, repairType:e.repair_type || null,
      branchId:e.branch_id || null, impact:e.impact === true,
      reason:e.reason || "", reasonCode:e.reason_code || "", fingerprint:stable(e)};
  }
  function relationOf(state, name) {
    var r = state.relations[name];
    return r ? copy(r) : {relation_base:0, mood:0, guard:0, resentment:0, betrayed:false, relation_mode:"normal", stage:null};
  }
  function stageIndex(value, p) {
    var i = 0;
    p.stageThresholds.forEach(function (threshold, index) { if (value >= threshold) i = index; });
    return i;
  }
  function regressMood(value, elapsed, p) {
    var distance = Math.max(0, elapsed * p.moodRegressionPerClock);
    if (value > p.moodBaseline) return Math.max(p.moodBaseline, value - distance);
    if (value < p.moodBaseline) return Math.min(p.moodBaseline, value + distance);
    return p.moodBaseline;
  }
  function isImpact(e, p) {
    return e.impact || (e.severity >= p.impactSeverity && ["negative", "boundary", "betrayal", "refusal", "misunderstanding"].indexOf(e.category) >= 0);
  }
  function baseDelta(e, p) {
    var delta = p.baseGain[e.category] || 0;
    if (isImpact(e, p)) delta += e.category === "betrayal" || e.category === "negative" || e.category === "refusal" || e.category === "boundary" ? p.impactBaseDelta : 0;
    return delta;
  }
  function moodDelta(e, p) {
    if (e.action === "repair" && e.repairStatus === "recorded") return p.repairMoodGain;
    return p.moodGain[e.category] || 0;
  }
  function guardDelta(e, p) {
    if (e.action === "repair" && e.repairStatus === "recorded") return -p.repairGuardDrop;
    var repeated = finite(e.input.repeat_count) ? Math.max(0, e.input.repeat_count - 1) : 0;
    var gain = p.guardGain[e.category] || 0;
    return gain * Math.max(1, e.severity) + repeated * 3;
  }
  function resentmentDelta(e, p) {
    if (e.action === "repair" && e.repairStatus === "recorded") return -p.repairResentmentDrop;
    return (p.resentmentGain[e.category] || 0) * Math.max(1, e.severity);
  }
  function repairProfile(e, p) {
    if (e.action !== "repair" || e.repairStatus !== "recorded") return null;
    var profile = p.repairTypes[e.repairType || "apology"];
    check(obj(profile), "repair_type must be apology, compensation, explanation, or boundary");
    return {mood:profile.mood, guard:profile.guard, resentment:profile.resentment, base:profile.base};
  }
  function modeAfter(before, after, e, p, repair) {
    if (after.betrayed && after.resentment >= p.blackenEnterResentment) return "blackened";
    if (e.category === "betrayal" && (e.severity >= 2 || e.impact)) return "hostile";
    if (before.relation_mode === "blackened" || before.relation_mode === "hostile" || before.relation_mode === "betrayed") {
      if (repair && after.guard <= p.guardedExitGuard && after.resentment <= p.guardedExitResentment) return "guarded_recovery";
      return before.relation_mode === "betrayed" ? "hostile" : before.relation_mode;
    }
    if (before.relation_mode === "guarded_recovery") {
      if (e.category === "betrayal" || e.category === "boundary" || e.category === "refusal") return after.resentment >= p.hostileResentment || after.guard >= p.hostileGuard ? "blackened" : "hostile";
      if (repair && after.guard <= p.guardedExitGuard && after.resentment <= p.guardedExitResentment) return "cold_war";
      return "guarded_recovery";
    }
    if (after.betrayed) return "betrayed";
    if (after.guard >= p.hostileGuard || after.resentment >= p.hostileResentment) return "hostile";
    if (after.guard >= p.coldWarGuard) return "cold_war";
    return before.relation_mode === "cold_war" && repair ? "normal" : before.relation_mode;
  }
  function modeLegacy(before, after, e, p) {
    var mode = before.relation_mode;
    var repair = e.action === "repair" && e.repairStatus === "recorded";
    var transgression = ["betrayal", "boundary", "refusal"].indexOf(e.category) >= 0;
    if (mode === "blackened" && repair && after.resentment <= p.blackenExitResentment && after.guard <= p.blackenExitGuard) return "guarded_recovery";
    if (after.betrayed && after.resentment >= p.blackenEnterResentment) return "blackened";
    if (mode === "blackened") return "blackened";
    if (e.category === "betrayal" && (e.severity >= 2 || e.impact)) return "hostile";
    if (mode === "hostile" || mode === "betrayed") {
      if (repair && after.guard <= p.guardedExitGuard && after.resentment <= p.guardedExitResentment) return "guarded_recovery";
      return mode === "betrayed" ? "hostile" : mode;
    }
    if (mode === "guarded_recovery") {
      if (transgression) return after.resentment >= p.hostileResentment || after.guard >= p.hostileGuard ? "blackened" : "hostile";
      if (repair && after.guard <= p.guardedExitGuard && after.resentment <= p.guardedExitResentment) return "cold_war";
      return "guarded_recovery";
    }
    if (after.betrayed) return "betrayed";
    if (after.guard >= p.hostileGuard || after.resentment >= p.hostileResentment) return "hostile";
    if (after.guard >= p.coldWarGuard) return "cold_war";
    return mode === "cold_war" && repair ? "normal" : mode;
  }
  function fingerprint(e) { return stable(e.input); }

  function settle(state, input, overrides) {
    var s = R.migrate(state), e = normalized(input), p = params(overrides);
    var eventId = "k9:" + e.id;
    var previous = s.events.find(function (row) { return row.id === eventId; });
    if (previous) {
      check(previous.source && previous.source.input_fingerprint === fingerprint(e), "event id conflict " + e.id);
      return s;
    }
    var before = relationOf(s, e.target), next = copy(before);
    var repair = repairProfile(e, p);
    var repeatCount = repair ? s.events.filter(function (row) {
      return row.source && row.source.action === "repair" && row.source.repair_status === "recorded"
        && row.source.repair_type === (e.repairType || "apology") && row.source.branch_id === (e.branchId || null)
        && Array.isArray(row.changes) && row.changes.some(function (change) { return change.name === e.target; });
    }).length : 0;
    if (repair) repair.scale = Math.pow(p.repairRepeatScale, repeatCount);
    var diff = difficultyFor(e);
    var delta = baseDelta(e, p);
    if (repair) delta = repair.base * diff.recoveryScale;
    else if (e.action === "repair") delta = 0;
    else if (isImpact(e, p)) delta *= diff.consequenceScale;
    var floor = p.stageThresholds[stageIndex(before.relation_base, p)];
    next.relation_base = clamp(before.relation_base + delta, p.baseMin, p.baseMax);
    if (delta < 0 && !isImpact(e, p)) next.relation_base = Math.max(floor, next.relation_base);
    var moodChange = repair ? repair.mood * repair.scale * diff.recoveryScale : moodDelta(e, p) * (isImpact(e, p) ? diff.consequenceScale : 1);
    var guardChange = repair ? -repair.guard * repair.scale * diff.recoveryScale / diff.cooldownScale : guardDelta(e, p) * (isImpact(e, p) ? diff.consequenceScale * diff.cooldownScale : 1);
    var resentmentChange = repair ? -repair.resentment * repair.scale * diff.recoveryScale / diff.cooldownScale : resentmentDelta(e, p) * (isImpact(e, p) ? diff.consequenceScale : 1);
    next.mood = clamp(regressMood(before.mood, e.elapsed, p) + moodChange, p.moodMin, p.moodMax);
    next.guard = clamp(before.guard + guardChange, 0, 100);
    next.resentment = clamp(before.resentment + resentmentChange, 0, 100);
    if (e.category === "betrayal") next.betrayed = true;
    next.relation_mode = modeLegacy(before, next, e, p);
    var clock = e.storyClock === null ? s.story_clock : Math.max(s.story_clock, e.storyClock);
    var source = {event_id:e.sourceEventId, kind:"relation_updater", updater:"K11", attribution_id:e.id,
      target_id:e.target, input_fingerprint:fingerprint(e), elapsed:e.elapsed,
      action:e.action, repair_status:e.repairStatus, repair_type:repair ? (e.repairType || "apology") : null,
      branch_id:e.branchId, timeline:e.branchId ? "branch" : "main", repair_repeat_index:repair ? repeatCount : null,
      difficulty_mode:diff.mode, recovery_scale:diff.recoveryScale, cooldown_scale:diff.cooldownScale, consequence_scale:diff.consequenceScale};
    var ledger = [{id:"k9:impact:" + e.id, name:e.target, category:e.category, severity:e.severity,
      impact:isImpact(e, p), base_delta:delta, mood_delta:moodChange, reason:e.reason, reason_code:e.reasonCode,
      repair_type:repair ? (e.repairType || "apology") : null, branch_id:e.branchId, timeline:e.branchId ? "branch" : "main"}];
    var resentment = resentmentChange > 0 ? [{id:"k9:resentment:" + e.id, name:e.target, amount:resentmentChange, category:e.category, severity:e.severity}] : [];
    if (e.branchId) { ledger[0].branch_id = e.branchId; ledger[0].timeline = "branch"; }
    return R.apply(s, {id:eventId, source:source, duration:e.duration, story_clock:clock,
      changes:[{name:e.target, values:next}], impact_event:ledger, resentment_ledger:resentment});
  }
  function regress(state, input, overrides) {
    var e = obj(input) ? copy(input) : {id:String(input)};
    e.category = "neutral"; e.action = "event"; e.elapsed = e.elapsed === undefined ? 1 : e.elapsed;
    return settle(state, e, overrides);
  }
  function effective(relation, p) {
    p = params(p); relation = relation || {};
    return clamp((finite(relation.relation_base) ? relation.relation_base : 0) + (finite(relation.mood) ? relation.mood - p.moodBaseline : 0), p.baseMin, p.baseMax);
  }
  function behaviorGate(relation, overrides) {
    var p = params(overrides), r = relation || {}, reasons = [];
    var guard = finite(r.guard) ? r.guard : 0, resentment = finite(r.resentment) ? r.resentment : 0;
    if (guard >= p.hostileGuard) reasons.push("戒备=" + guard + "≥" + p.hostileGuard);
    if (resentment >= p.hostileResentment) reasons.push("仇怨=" + resentment + "≥" + p.hostileResentment);
    if (r.relation_mode === "hostile" || r.relation_mode === "blackened") reasons.push("关系模式=" + r.relation_mode);
    return {allowed: reasons.length === 0, effective: effective(r, p), reasons:reasons, independent:true};
  }

  /* K10 product parameters. Real time is milliseconds supplied by the caller;
   * story_clock is never inferred from it. Thresholds are adjustable first
   * release values: up to two days is nearly invisible, a week is a small
   * temperature change, and a month can lose at most one stage interval. */
  var calibration = common ? require('./calibration.js') : root.RP_CALIBRATION;
  var CLOCK_DEFAULTS = {
    absenceMoodDelta: {none:0, soft:-6, month:-18, long:-22},
    absenceBaseDelta: {none:0, soft:-2, month:-20, long:-20},
    absenceGuardDelta: {none:0, soft:1, month:3, long:4},
    reunionWarmth: {none:0, soft:4, month:6, long:6},
    absenceBaseDecayCap: 20,
    baseMin: 0, baseMax: 100, moodMin: -100, moodMax: 100
  };
  function clockDefaults() {
    var p = copy(CLOCK_DEFAULTS);
    ['absenceNoImpactMs','absenceSoftMs','absenceMonthMs'].forEach(function(k){p[k]=calibration.current[k];});
    return p;
  }
  function clockParams(input) {
    var p = merge(clockDefaults(), input || {});
    ["absenceNoImpactMs", "absenceSoftMs", "absenceMonthMs", "absenceBaseDecayCap",
      "baseMin", "baseMax", "moodMin", "moodMax"].forEach(function (k) {
      check(finite(p[k]), "invalid clock parameter " + k);
    });
    check(p.absenceNoImpactMs >= 0 && p.absenceSoftMs >= 0 && p.absenceMonthMs >= 0
      && p.absenceBaseDecayCap >= 0 && p.baseMin <= p.baseMax && p.moodMin <= p.moodMax,
      "invalid clock parameter range");
    check(p.absenceNoImpactMs <= p.absenceSoftMs && p.absenceSoftMs <= p.absenceMonthMs,
      "absence thresholds must be ordered");
    return p;
  }
  function difficultyFor(input) {
    var d = input && obj(input.difficulty) ? input.difficulty : (input && input.input && obj(input.input.difficulty) ? input.input.difficulty : null);
    if (!d && root && typeof root.getRelationDifficulty === "function") {
      try { d = root.getRelationDifficulty(); } catch (ignore) { d = null; }
    }
    var raw = d && obj(d.parameters) ? d.parameters : d;
    raw = raw || {};
    var consequence = finite(raw.consequenceScale) ? raw.consequenceScale : 1;
    var recovery = finite(raw.recoveryScale) ? raw.recoveryScale : 1;
    var cooldown = finite(raw.cooldownScale) ? raw.cooldownScale : 1;
    check(consequence >= 0 && recovery >= 0 && cooldown >= 0, "invalid difficulty scale");
    return {mode:d && text(d.mode) ? d.mode : "canon", consequenceScale:consequence,
      recoveryScale:recovery, cooldownScale:cooldown};
  }
  function realAbsence(input) {
    var e = input || {}, from = own(e, "from_real") ? e.from_real : e.fromReal;
    var to = own(e, "to_real") ? e.to_real : e.toReal;
    var direct = own(e, "real_absence_ms") ? e.real_absence_ms : e.absence_ms;
    if (direct !== undefined && (from === undefined || to === undefined)) { from = 0; to = direct; }
    check(finite(from) && finite(to) && from >= 0 && to >= 0, "real absence endpoints required");
    return {from:from, to:to, ms:Math.max(0, to - from)};
  }
  function absenceBand(ms, p) {
    if (ms <= p.absenceNoImpactMs) return "none";
    if (ms <= p.absenceSoftMs) return "soft";
    if (ms <= p.absenceMonthMs) return "month";
    return "long";
  }
  function clockRelation(state, name) {
    var r = state.relations[name];
    return r ? copy(r) : {relation_base:0, mood:0, guard:0, resentment:0, betrayed:false, relation_mode:"normal", stage:null};
  }
  function absenceFingerprint(e, real, difficulty) {
    return stable({id:e.id, source_event_id:e.sourceEventId, target_id:e.target, from_real:real.from,
      to_real:real.to, difficulty:difficulty});
  }
  function existingK10(state, id, fingerprint) {
    var row = state.events.find(function (event) { return event.id === id; });
    if (!row) return false;
    check(row.source && row.source.input_fingerprint === fingerprint, "event id conflict " + id);
    return true;
  }
  function absenceLossAlreadyApplied(state, target) {
    return (state.absence_ledger || []).reduce(function (sum, row) {
      return row.name === target && finite(row.base_delta) && row.base_delta < 0 ? sum - row.base_delta : sum;
    }, 0);
  }
  function advanceStoryClock(state, input) {
    var e = input || {};
    check(obj(e.source) && text(e.source.event_id), "story clock source event required");
    check(text(e.id) && nonnegative(e.story_clock), "story clock event required");
    var source = {event_id:String(e.source.event_id), kind:"story_clock", updater:"K10", phase:"story_clock",
      input_fingerprint:stable({id:e.id, story_clock:e.story_clock, source_event_id:e.source.event_id})};
    return R.apply(state, {id:"k10:clock:" + e.id, source:source, story_clock:e.story_clock});
  }
  function settleAbsence(state, input, overrides) {
    var s = R.migrate(state), e = input || {}, p = clockParams(overrides), real = realAbsence(e);
    check(obj(e.source) && text(e.source.event_id), "absence source event required");
    check(text(e.id) && text(e.target_id || e.name), "absence id and target required");
    var target = String(e.target_id || e.name), difficulty = difficultyFor(e);
    var fingerprint = absenceFingerprint({id:String(e.id), sourceEventId:String(e.source.event_id), target:target}, real, difficulty);
    var settlementId = "k10:settlement:" + e.id, reunionId = "k10:reunion:" + e.id;
    if (existingK10(s, settlementId, fingerprint)) return s;
    var band = absenceBand(real.ms, p), before = clockRelation(s, target);
    var reunionSource = {event_id:String(e.source.event_id), kind:"absence_reunion", updater:"K10", phase:"reunion",
      target_id:target, input_fingerprint:fingerprint, real_absence_ms:real.ms, band:band};
    if (!existingK10(s, reunionId, fingerprint)) {
      var warmth = (p.reunionWarmth[band] || 0) * difficulty.recoveryScale;
      var reunionValues = {};
      if (warmth) reunionValues.mood = clamp(before.mood + warmth, p.moodMin, p.moodMax);
      s = R.apply(s, {id:reunionId, source:reunionSource,
        changes:Object.keys(reunionValues).length ? [{name:target, values:reunionValues}] : []});
    }
    var current = clockRelation(s, target), rawBase = p.absenceBaseDelta[band] || 0;
    var priorLoss = absenceLossAlreadyApplied(s, target);
    var available = Math.max(0, p.absenceBaseDecayCap - priorLoss);
    var baseDelta = rawBase < 0 ? -Math.min(-rawBase * difficulty.consequenceScale, available) : rawBase * difficulty.consequenceScale;
    var moodDelta = (p.absenceMoodDelta[band] || 0) * difficulty.consequenceScale;
    var guardDelta = (p.absenceGuardDelta[band] || 0) * difficulty.consequenceScale * difficulty.cooldownScale;
    var next = copy(current);
    next.relation_base = clamp(current.relation_base + baseDelta, p.baseMin, p.baseMax);
    next.mood = clamp(current.mood + moodDelta, p.moodMin, p.moodMax);
    next.guard = clamp(current.guard + guardDelta, 0, 100);
    /* stage, betrayed, resentment and relation_mode are deliberately untouched.
     * Absence can make the base more distant, but cannot erase a milestone or
     * bypass the independent K6/K9 vetoes. */
    var source = {event_id:String(e.source.event_id), kind:"absence_settlement", updater:"K10", phase:"settlement",
      target_id:target, input_fingerprint:fingerprint, real_absence_ms:real.ms, band:band,
      difficulty_mode:difficulty.mode, consequence_scale:difficulty.consequenceScale,
      recovery_scale:difficulty.recoveryScale, cooldown_scale:difficulty.cooldownScale};
    var ledger = [{id:"k10:absence:" + e.id, name:target, from_real:real.from, to_real:real.to,
      real_absence_ms:real.ms, band:band, reunion_event_id:reunionId, base_delta:baseDelta,
      mood_delta:moodDelta, guard_delta:guardDelta, decay_cap:p.absenceBaseDecayCap}];
    return R.apply(s, {id:settlementId, source:source, duration:real.ms,
      changes:[{name:target, values:next}], absence_ledger:ledger});
  }
  var api = {defaults:copy(DEFAULTS), categories:CATEGORIES.slice(), settle:settle, update:settle, apply:settle, regress:regress,
    effective:effective, behaviorGate:behaviorGate, stageIndex:stageIndex,
    get clockDefaults(){return clockDefaults();}, advanceStoryClock:advanceStoryClock, settleAbsence:settleAbsence};
  if (common) module.exports = api; else { root.RP_RELATION_UPDATER = api; root.RP_RELATION_CLOCK = api; }
})(typeof globalThis !== "undefined" ? globalThis : this);
