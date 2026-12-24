/* K8 data-only attribution/refusal journal. No scoring, decay or gate wiring.
 * append requires an existing K1 event, original messages and explicit semantic
 * confirmation (quote location alone is NOT semantic proof). story_clock and
 * cooldown use caller-supplied matching units, never wall time.
 * Refusals are immutable: probe/repair/recall append records referencing the first
 * refusal. A repair record is evidence of progress, not automatic forgiveness.
 * applyToRelation writes a sourced K2 impact_event with changes: []; K9 owns values.
 * Browser load order: narrative_ledger, relation_state, relation_attribution.
 * Persist serialize() in the caller's session snapshot; no new global storage key.
 */
(function (root) {
  "use strict";
  var common = typeof module !== "undefined" && module.exports;
  var N = common ? require("./narrative_ledger.js") : root.RP_NARRATIVE_LEDGER;
  var R = common ? require("./relation_state.js") : root.RP_RELATION_STATE;
  var CATEGORIES = ["positive", "negative", "boundary", "life_saving", "betrayal", "refusal", "misunderstanding"];
  var DIMENSIONS = ["relation_base", "mood", "guard", "resentment", "betrayed", "relation_mode", "stage"];
  function check(ok, message) { if (!ok) throw new Error("relation_attribution: " + message); }
  function obj(v) { return v && typeof v === "object" && !Array.isArray(v); }
  function text(v) { return typeof v === "string" && v.trim().length > 0; }
  function number(v) { return typeof v === "number" && Number.isFinite(v) && v >= 0; }
  function json(v) {
    if (typeof v === "number") check(Number.isFinite(v), "finite JSON required");
    else if (v !== null && typeof v === "object") Object.keys(v).forEach(function (k) { json(v[k]); });
    else check(v === null || ["string", "boolean"].indexOf(typeof v) >= 0, "JSON required");
  }
  function copy(v) { json(v); return JSON.parse(JSON.stringify(v)); }
  function stable(v) {
    if (Array.isArray(v)) return "[" + v.map(stable).join(",") + "]";
    if (obj(v)) return "{" + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(v[k]); }).join(",") + "}";
    return JSON.stringify(v);
  }
  function fields(v, keys) { check(obj(v), "object required"); Object.keys(v).forEach(function (k) { check(keys.indexOf(k) >= 0, "unknown field " + k); }); }
  function strings(v, label, nonempty) {
    check(Array.isArray(v) && (!nonempty || v.length > 0) && v.every(text), label + " required");
    check(new Set(v).size === v.length, "duplicate " + label); return v.slice();
  }
  function normalize(input) {
    fields(input, ["id", "source_event_id", "target_id", "category", "reason_code", "reason", "dimensions", "duration", "story_clock", "chapter_id", "semantic_confirmed", "action", "refusal", "refusal_id", "player_reaction", "satisfied_conditions"]);
    var e = copy(input);
    ["id", "source_event_id", "target_id", "reason_code", "reason", "chapter_id"].forEach(function (k) { check(text(e[k]), k + " required"); });
    check(CATEGORIES.indexOf(e.category) >= 0, "invalid category");
    e.dimensions = strings(e.dimensions, "dimensions", true);
    check(e.dimensions.every(function (d) { return DIMENSIONS.indexOf(d) >= 0; }), "invalid dimension");
    if (e.duration === undefined) e.duration = null;
    check(e.duration === null || number(e.duration), "invalid duration");
    check(number(e.story_clock), "story_clock required");
    check(e.semantic_confirmed === true, "semantic confirmation required");
    if (e.action === undefined) e.action = "event";
    check(["event", "refuse", "probe", "repair", "recall"].indexOf(e.action) >= 0, "invalid action");
    if (e.category === "refusal" && e.action === "event") e.action = "refuse";
    if (e.action === "refuse") {
      check(e.category === "refusal", "refuse category required");
      fields(e.refusal, ["boundary_id", "trigger_action", "refusal_type", "severity", "protected_goal", "cooldown", "repair_conditions", "player_reaction"]);
      var r = e.refusal;
      ["boundary_id", "trigger_action", "protected_goal"].forEach(function (k) { check(text(r[k]), "refusal " + k + " required"); });
      check(["boundary", "stage", "goal_conflict", "guard", "resentment"].indexOf(r.refusal_type) >= 0, "invalid refusal_type");
      check(Number.isInteger(r.severity) && r.severity >= 0 && r.severity <= 3, "invalid severity");
      check(number(r.cooldown) && number(e.story_clock + r.cooldown), "invalid cooldown");
      check(Array.isArray(r.repair_conditions) && r.repair_conditions.length > 0, "repair_conditions required");
      var ids = [];
      r.repair_conditions.forEach(function (c) { fields(c, ["id", "description"]); check(text(c.id) && text(c.description), "repair condition required"); ids.push(c.id); });
      check(new Set(ids).size === ids.length, "duplicate repair condition");
      check(["none", "apology", "changed_action", "ignored"].indexOf(r.player_reaction) >= 0, "invalid player_reaction");
      check(e.refusal_id === undefined && e.player_reaction === undefined && e.satisfied_conditions === undefined, "unexpected refusal reference fields");
    } else {
      check(e.refusal === undefined, "refusal only for refuse action");
      if (e.action !== "event") check(text(e.refusal_id), "refusal_id required");
      else check(e.category !== "refusal" && e.refusal_id === undefined, "refusal action required");
      if (e.action === "probe") check(e.category === "refusal", "probe category required");
      if (e.action === "repair") {
        check(e.category === "positive", "repair category required");
        check(["none", "apology", "changed_action", "ignored"].indexOf(e.player_reaction) >= 0, "invalid player_reaction");
        e.satisfied_conditions = strings(e.satisfied_conditions, "satisfied_conditions", false);
      } else {
        check(e.satisfied_conditions === undefined, "conditions require repair action");
        if (e.action === "probe") check(e.player_reaction === undefined || ["none", "apology", "changed_action", "ignored"].indexOf(e.player_reaction) >= 0, "invalid player_reaction");
        else check(e.player_reaction === undefined, "reaction requires probe or repair action");
      }
    }
    return e;
  }
  function build(events, input, origin) {
    var e = normalize(input), n = N.normalizeEvent(origin);
    check(n.event_id === e.source_event_id && n.target_id === e.target_id, "source event/target mismatch");
    check(n.status !== "not_yet", "source event has not happened");
    check(n.evidence_spans.length > 0 && n.evidence_spans.every(function (s) { return Number.isSafeInteger(s.start) && Number.isSafeInteger(s.end); }), "located source evidence required");
    check(!events.length || e.story_clock >= events[events.length - 1].story_clock, "story_clock cannot move backwards");
    var out = {id:e.id, input:e, source:n, source_event_id:n.event_id, target_id:e.target_id,
      category:e.category, reason_code:e.reason_code, reason:e.reason, dimensions:e.dimensions.slice(), duration:e.duration,
      story_clock:e.story_clock, chapter_id:e.chapter_id, action:e.action, refusal_id:null, refusal:null,
      repeat_count:0, in_cooldown:false, cooldown_until:null, repair_status:null};
    var first = null;
    if (e.action === "refuse") {
      first = events.find(function (x) { return x.action === "refuse" && x.refusal_id === x.id && x.target_id === e.target_id && x.refusal.boundary_id === e.refusal.boundary_id; });
    } else if (e.action !== "event") {
      first = events.find(function (x) { return x.id === e.refusal_id && x.action === "refuse" && x.refusal_id === x.id; });
      check(first && first.target_id === e.target_id, "unknown refusal or target mismatch");
    }
    if (first) {
      check(first.reason_code === e.reason_code && first.reason === e.reason, "refusal reason mismatch");
      if (e.action === "refuse") {
        var contract = copy(e.refusal); contract.player_reaction = first.refusal.player_reaction;
        check(stable(first.refusal) === stable(contract), "same boundary refusal contract changed; use a new boundary id for a new contract");
      }
      out.refusal_id = first.id; out.refusal = copy(first.refusal);
      out.cooldown_until = first.cooldown_until;
      var probes = events.filter(function (x) { return x.refusal_id === first.id && (x.action === "probe" || (x.action === "refuse" && x.id !== first.id)); }).length;
      out.repeat_count = probes + ((e.action === "probe" || e.action === "refuse") ? 1 : 0);
      out.in_cooldown = e.story_clock < out.cooldown_until;
      if (e.action === "repair") {
        var required = first.refusal.repair_conditions.map(function (c) { return c.id; });
        check(e.satisfied_conditions.every(function (id) { return required.indexOf(id) >= 0; }), "unknown repair condition");
        out.repair_status = !out.in_cooldown && e.player_reaction === "changed_action" && required.every(function (id) { return e.satisfied_conditions.indexOf(id) >= 0; }) ? "recorded" : "pending";
      }
    } else if (e.action === "refuse") {
      out.refusal_id = e.id; out.refusal = copy(e.refusal);
      out.cooldown_until = e.story_clock + e.refusal.cooldown;
      out.in_cooldown = e.refusal.cooldown > 0;
    }
    return out;
  }
  function empty() { return {schema_version:1, events:[]}; }
  /* Rebuild all derived metadata on load and reject inconsistent imports. This is
   * structural integrity, not cryptographic authentication of edited save files. */
  function deserialize(value) {
    if (typeof value === "string") value = JSON.parse(value);
    fields(value, ["schema_version", "events"]);
    check(value.schema_version === 1 && Array.isArray(value.events), "unsupported ledger");
    var next = empty(), ids = new Set();
    value.events.forEach(function (row) {
      check(obj(row), "invalid row");
      var expected = build(next.events, row.input, row.source);
      check(!ids.has(expected.id), "duplicate attribution id");
      check(stable(expected) === stable(row), "journal integrity mismatch");
      ids.add(expected.id); next.events.push(expected);
    });
    return next;
  }
  function serialize(value) { return JSON.stringify(deserialize(value)); }
  function append(state, input, narrativeLedger, messages) {
    var next = deserialize(state), e = normalize(input), ledger = N.deserialize(narrativeLedger);
    var origin = ledger.events.find(function (n) { return n.event_id === e.source_event_id; });
    check(origin, "source event not found");
    // Require real messages even if the saved K1 row already has offsets.
    check(Array.isArray(messages), "original messages required");
    origin = N.locateEvidence(origin, messages);
    var index = next.events.findIndex(function (x) { return x.id === e.id; });
    var row = build(index < 0 ? next.events : next.events.slice(0, index), e, origin);
    if (index >= 0) { check(stable(next.events[index]) === stable(row), "attribution id conflict"); return next; }
    next.events.push(row); return next;
  }
  function applyToRelation(state, ledger, id) {
    var row = deserialize(ledger).events.find(function (x) { return x.id === id; });
    check(row, "attribution not found");
    return R.apply(state, {id:"k8:" + row.id, source:{event_id:row.source_event_id, kind:"relation_attribution",
      attribution_id:row.id, target_id:row.target_id, evidence_spans:copy(row.source.evidence_spans)},
      duration:row.duration, changes:[], impact_event:[{id:"k8:" + row.id, name:row.target_id, attribution:copy(row)}]});
  }
  var api = {empty:empty, append:append, serialize:serialize, deserialize:deserialize, applyToRelation:applyToRelation,
    categories:Object.freeze(CATEGORIES.slice()), dimensions:Object.freeze(DIMENSIONS.slice())};
  if (common) module.exports = api; else root.RP_RELATION_ATTRIBUTION = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
