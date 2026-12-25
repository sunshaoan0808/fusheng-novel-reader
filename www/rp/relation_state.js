/* K2 data-only contract. Explicit assignments, never gameplay scoring or decay.
 * Browser: RP_RELATION_STATE; CommonJS: require('./relation_state').
 * migrate accepts FavorEngine snapshots or single.favor saves (requires name).
 * createStore owns only rp_relation_state_v1: keys, reads rp_wire_favor_v1
 * as a one-time fallback. Loading never writes the legacy bucket.
 * Events: {id, source:{event_id,kind,...}, duration?, changes:[{name,values}],
 *   story_clock?, resentment_ledger?, impact_event?, absence_ledger?}.
 * Duration and story_clock units are supplied by callers, not inferred here.
 * Wave C must adjudicate values/evidence before calling apply/commit.
 */
var RP_RELATION_STATE = (function () {
  "use strict";
  var VERSION = 1;
  var LEDGERS = ["resentment_ledger", "impact_event", "absence_ledger"];
  var NUMBERS = ["relation_base", "mood", "guard", "resentment"];
  var MODES = ["normal", "cold_war", "hostile", "blackened", "guarded_recovery", "betrayed"];
  function own(o, k) { return Object.prototype.hasOwnProperty.call(o, k); }
  function object(o) { return o && typeof o === "object" && !Array.isArray(o); }
  function check(ok, message) { if (!ok) throw new Error("relation_state: " + message); }
  function finite(n) { return typeof n === "number" && Number.isFinite(n); }
  function text(s) { return typeof s === "string" && s.trim().length > 0; }
  function json(value) {
    if (typeof value === "number") check(finite(value), "finite JSON number required");
    else if (value !== null && typeof value === "object") Object.keys(value).forEach(function (k) { json(value[k]); });
    else check(value === null || ["string", "boolean"].indexOf(typeof value) !== -1, "JSON value required");
  }
  function copy(value) { json(value); return JSON.parse(JSON.stringify(value)); }
  function put(o, k, v) { Object.defineProperty(o, k, {value:v, enumerable:true, writable:true, configurable:true}); }
  function stable(value) {
    if (Array.isArray(value)) return "[" + value.map(stable).join(",") + "]";
    if (object(value)) return "{" + Object.keys(value).sort().map(function (k) { return JSON.stringify(k) + ":" + stable(value[k]); }).join(",") + "}";
    return JSON.stringify(value);
  }
  function relation(base) {
    return {relation_base:base, mood:0, guard:0, resentment:0, betrayed:false, relation_mode:"normal", stage:null};
  }
  function values(v) {
    check(object(v), "values object required");
    Object.keys(v).forEach(function (k) {
      if (NUMBERS.indexOf(k) !== -1) check(finite(v[k]), "finite " + k + " required");
      else if (k === "betrayed") check(typeof v[k] === "boolean", "betrayed boolean required");
      else if (k === "relation_mode") check(MODES.indexOf(v[k]) !== -1, "invalid relation_mode");
      else if (k === "stage") json(v[k]); // Opaque legacy stage; no recalculation.
      else check(false, "unknown dimension " + k);
    });
  }
  function source(s) { check(object(s) && text(s.event_id) && text(s.kind), "source.event_id and source.kind required"); }
  function event(input) {
    check(object(input) && text(input.id), "event id required"); source(input.source);
    var e = copy(input);
    if (!own(e, "duration")) e.duration = null;
    check(e.duration === null || (finite(e.duration) && e.duration >= 0), "invalid duration");
    if (!own(e, "changes")) e.changes = [];
    check(Array.isArray(e.changes), "changes array required");
    e.changes.forEach(function (c) { check(object(c) && text(c.name), "change name required"); values(c.values); });
    if (own(e, "story_clock")) check(finite(e.story_clock) && e.story_clock >= 0, "invalid story_clock");
    LEDGERS.forEach(function (k) {
      if (!own(e, k)) return;
      check(Array.isArray(e[k]), k + " array required");
      e[k].forEach(function (r) { check(object(r) && text(r.id), k + " row id required"); });
    });
    Object.keys(e).forEach(function (k) {
      check(["id", "source", "duration", "changes", "story_clock"].concat(LEDGERS).indexOf(k) !== -1, "unknown event field " + k);
    });
    return e;
  }
  function validate(s) {
    check(s.schema_version === VERSION && object(s.relations), "unsupported schema or relations");
    check(finite(s.story_clock) && s.story_clock >= 0, "invalid story_clock");
    Object.keys(s.relations).forEach(function (n) {
      var r = s.relations[n]; values(r);
      NUMBERS.concat(["betrayed", "relation_mode", "stage"]).forEach(function (k) { check(own(r,k), "missing dimension " + k); });
    });
    check(Array.isArray(s.events), "events array required");
    var ids = new Map();
    s.events.forEach(function (e) { event(e); check(!ids.has(e.id), "duplicate event id"); ids.set(e.id, e); });
    LEDGERS.forEach(function (k) {
      check(Array.isArray(s[k]), k + " array required");
      var rowIds = new Set();
      s[k].forEach(function (r) {
        check(object(r) && text(r.id) && ids.has(r.source_event_id), "invalid ledger source_event_id");
        check(!rowIds.has(r.id), "duplicate ledger id"); rowIds.add(r.id); source(r.source);
        var origin = ids.get(r.source_event_id);
        check(stable(r.source) === stable(origin.source) && r.duration === origin.duration, "ledger provenance mismatch");
      });
    });
    return s;
  }
  function migrate(input, opts) {
    opts = opts || {};
    if (object(input) && own(input, "schema_version")) return validate(copy(input));
    var s = {schema_version:VERSION, relations:{}, resentment_ledger:[], impact_event:[], absence_ledger:[], story_clock:0, events:[]};
    if (input == null) return s;
    check(object(input), "legacy snapshot object required");
    s.legacy_snapshot = copy(input);
    var data;
    if (own(input, "data")) { check(object(input.data), "legacy data object required"); data = input.data; }
    else if (object(input.single) && own(input.single, "favor")) {
      check(text(opts.name), "name required for single.favor"); data = {}; put(data, opts.name, input.single.favor);
    } else check(false, "unsupported legacy favor snapshot");
    var changes = [];
    Object.keys(data).forEach(function (name) {
      check(text(name) && finite(data[name]), "legacy name and finite favor required");
      var r = relation(data[name]);
      if (object(input.single) && own(input.single, "stage")) r.stage = copy(input.single.stage);
      put(s.relations, name, r); changes.push({name:name, values:copy(r)});
    });
    if (changes.length) s.events.push(event({id:"migration:legacy_favor:v1", source:{event_id:"legacy_favor_snapshot", kind:"legacy_favor"}, duration:null, changes:changes}));
    return validate(s);
  }
  function apply(state, input) {
    var s = migrate(state), e = event(input);
    var previous = s.events.find(function (x) { return x.id === e.id; });
    if (previous) { check(stable(previous) === stable(e), "event id conflict " + e.id); return s; }
    if (own(e, "story_clock")) { check(e.story_clock >= s.story_clock, "story_clock cannot move backwards"); s.story_clock = e.story_clock; }
    e.changes.forEach(function (c) {
      if (!own(s.relations, c.name)) put(s.relations, c.name, relation(0));
      Object.keys(c.values).forEach(function (k) { put(s.relations[c.name], k, copy(c.values[k])); });
    });
    LEDGERS.forEach(function (k) {
      (e[k] || []).forEach(function (row) {
        check(!s[k].some(function (r) { return r.id === row.id; }), "ledger id conflict " + row.id);
        var r = copy(row);
        // These fields always point to this write, not an untrusted row override.
        r.source = copy(e.source); r.source_event_id = e.id; r.duration = e.duration;
        s[k].push(r);
      });
    });
    s.events.push(e);
    return validate(s);
  }
  function replay(state, events) {
    check(Array.isArray(events), "replay events array required");
    return events.reduce(function (s, e) { return apply(s, e); }, migrate(state));
  }
  function createStore(storage) {
    if (!storage && typeof localStorage !== "undefined") storage = localStorage;
    check(storage && typeof storage.getItem === "function" && typeof storage.setItem === "function", "storage adapter required");
    function key(runId, name) {
      check(typeof runId === "string" && text(name), "runId string and name required");
      return "rp_relation_state_v1:" + JSON.stringify([runId,name]);
    }
    function save(runId, name, state) {
      var s = migrate(state); storage.setItem(key(runId,name), JSON.stringify(s)); return s;
    }
    function load(runId, name, legacy) {
      var raw = storage.getItem(key(runId,name));
      if (raw !== null && raw !== undefined) return migrate(JSON.parse(raw));
      if (legacy === undefined) {
        var old = storage.getItem("rp_wire_favor_v1");
        if (old !== null && old !== undefined) {
          var buckets = JSON.parse(old); check(object(buckets), "legacy buckets object required");
          if (own(buckets,runId + "|" + name)) legacy = buckets[runId + "|" + name];
        }
      }
      var s = migrate(legacy, {name:name});
      // No fallback after a new empty state exists; persist migration once only.
      if (legacy !== undefined && legacy !== null) return save(runId,name,s);
      return s;
    }
    function commit(runId, name, e) { return save(runId,name,apply(load(runId,name),e)); }
    return {key:key, load:load, save:save, commit:commit};
  }
  return {schema_version:VERSION, migrate:migrate, apply:apply, replay:replay, createStore:createStore};
})();
if (typeof module !== "undefined" && module.exports) module.exports = RP_RELATION_STATE;
