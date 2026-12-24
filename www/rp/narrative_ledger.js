/* K1 narrative_event ledger. Records verdicts, never evaluates/advances plot gates.
 * IDs are stable caller-assigned strings. Offsets are JS UTF-16 [start,end).
 * normalizeEvent validates structure; locateEvidence additionally validates source
 * messages. Neither claims that a located quote semantically supports a verdict.
 * Embed the JSON ledger in a session snapshot, or explicitly inject Storage.
 * No automatic production wiring: director/plotrun integrations belong to wave B.
 */
(function(root){
"use strict";
var STATUS = ["achieved", "not_yet", "deviated"];
var CONFLICT = ["none", "fact", "commitment", "player_input", "evidence_missing", "intentional_rewrite", "character_refusal"];
var INTENT = ["unknown", "continue", "intentional_rewrite", "branch_confirmed"];
var ACTION = ["unknown", "dialogue", "request", "action", "meta_confirmation", "uncertain"];
/* K5 names are canonical; the K1 names remain readable for old ledgers. */
var INTERVENTION = ["none", "soft_hint", "soft_pullback", "confirm", "hard_refuse",
  "topic_hook", "world_hint", "npc_influence", "consequence_preview", "temporary_block", "hard_refusal"];
var CONFIRMATION_RESULT = ["branch_confirmed", "return_main", "observe"];
var EVIDENCE_STRENGTH = ["none", "weak", "strong", "certain"];
function fail(field){ throw new Error("narrative_ledger: " + field); }
function object(value, field){
  if(!value || typeof value !== "object" || Array.isArray(value)) fail(field);
  return value;
}
function text(value, field){
  if(typeof value !== "string" || !value.trim()) fail(field);
  return value;
}
function choice(value, values, field, fallback){
  if(value === undefined) value = fallback;
  if(values.indexOf(value) < 0) fail(field);
  return value;
}
function bool(value, field, fallback){
  if(value === undefined) return fallback;
  if(typeof value !== "boolean") fail(field);
  return value;
}
function integer(value, field){
  if(!Number.isSafeInteger(value) || value < 0) fail(field);
  return value;
}
function normalizeEvent(input){
  object(input, "event");
  var ids = input.message_ids;
  if(!Array.isArray(ids) || !ids.length) fail("message_ids");
  ids = ids.map(function(id){ return text(id, "message_ids"); });
  if(new Set(ids).size !== ids.length) fail("duplicate message_ids");
  var confidence = input.confidence === undefined ? 0 : input.confidence;
  if(typeof confidence !== "number" || !Number.isFinite(confidence) || confidence < 0 || confidence > 1) fail("confidence");
  var out = {
    event_id: text(input.event_id, "event_id"),
    turn_id: text(input.turn_id, "turn_id"),
    message_ids: ids,
    target_id: text(input.target_id, "target_id"),
    player_action_type: choice(input.player_action_type, ACTION, "player_action_type", "unknown"),
    player_intent: choice(input.player_intent, INTENT, "player_intent", "unknown"),
    status: choice(input.status, STATUS, "status"),
    conflict_type: choice(input.conflict_type, CONFLICT, "conflict_type", "none"),
    evidence_spans: [],
    confidence: confidence,
    needs_confirmation: bool(input.needs_confirmation, "needs_confirmation", false),
    player_confirmed: bool(input.player_confirmed, "player_confirmed", false),
    severity: input.severity === undefined ? 0 : integer(input.severity, "severity"),
    severity_total: input.severity_total === undefined ? (input.severity === undefined ? 0 : integer(input.severity, "severity")) : integer(input.severity_total, "severity_total"),
    evidence_strength: choice(input.evidence_strength, EVIDENCE_STRENGTH, "evidence_strength", "none"),
    intervention: choice(input.intervention, INTERVENTION, "intervention", "none"),
    intervention_record: null,
    confirmation_request: null,
    confirmation_result: input.confirmation_result === undefined || input.confirmation_result === null ? null :
      choice(input.confirmation_result, CONFIRMATION_RESULT, "confirmation_result"),
  };
  if(out.severity > 3 || out.severity_total < out.severity) fail("severity");
  var spans = input.evidence_spans === undefined ? [] : input.evidence_spans;
  if(!Array.isArray(spans)) fail("evidence_spans");
  out.evidence_spans = spans.map(function(span){
    object(span, "evidence_span");
    var result = {message_id: text(span.message_id, "evidence message_id"), quote: text(span.quote, "quote")};
    if(ids.indexOf(result.message_id) < 0) fail("evidence message_id must be in message_ids");
    if(span.start !== undefined || span.end !== undefined){
      result.start = integer(span.start, "start offset");
      result.end = integer(span.end, "end offset");
      if(result.end - result.start !== result.quote.length) fail("quote offset length");
    }
    return result;
  });
  if(out.status === "deviated" && !out.evidence_spans.length) fail("deviated requires evidence");
  if(input.intervention_record != null){
    var record = object(input.intervention_record, "intervention_record");
    out.intervention_record = {
      reason_code: text(record.reason_code, "intervention reason_code"),
      target_id: text(record.target_id, "intervention target_id")
    };
    if(out.intervention_record.target_id !== out.target_id) fail("intervention target_id mismatch");
    if(record.message_id !== undefined){
      out.intervention_record.message_id = text(record.message_id, "intervention message_id");
      if(ids.indexOf(record.message_id) < 0) fail("intervention message_id must be in message_ids");
    }
  }
  if(input.confirmation_request != null){
    var request = object(input.confirmation_request, "confirmation_request");
    if(!Array.isArray(request.options) || request.options.length !== 3) fail("confirmation_request options");
    out.confirmation_request = {
      options: request.options.map(function(option){ return text(option, "confirmation option"); }),
      evidence: text(request.evidence, "confirmation evidence"),
      reason: text(request.reason, "confirmation reason"),
      target_id: text(request.target_id, "confirmation target_id")
    };
    if(out.confirmation_request.target_id !== out.target_id) fail("confirmation target_id mismatch");
  }
  if(out.intervention !== "none" && !out.intervention_record) fail("intervention_record required");
  if(out.intervention === "none" && out.intervention_record) fail("intervention_record requires intervention");
  return out;
}
/* Exact positioning only. Repeated quotes without offsets are rejected rather
 * than silently assigning the first occurrence. No whitespace normalization. */
function locateEvidence(input, messages){
  var event = normalizeEvent(input), byId = new Map();
  if(!Array.isArray(messages)) fail("messages");
  messages.forEach(function(message){
    object(message, "message");
    var id = text(message.id, "message id");
    if(byId.has(id)) fail("duplicate message id");
    if(typeof message.content !== "string") fail("message content");
    byId.set(id, message.content);
  });
  event.evidence_spans.forEach(function(span){
    if(!byId.has(span.message_id)) fail("message not found: " + span.message_id);
    var content = byId.get(span.message_id);
    if(span.start === undefined){
      var start = content.indexOf(span.quote);
      if(start < 0) fail("quote not found: " + span.message_id);
      if(content.indexOf(span.quote, start + 1) >= 0) fail("ambiguous quote: provide offset");
      span.start = start;
      span.end = start + span.quote.length;
    } else if(content.slice(span.start, span.end) !== span.quote){
      fail("quote offset mismatch: " + span.message_id);
    }
  });
  return event;
}
function empty(){ return {schema_version: 1, events: []}; }
function deserialize(input){
  if(typeof input === "string"){
    try { input = JSON.parse(input); } catch(e){ fail("invalid JSON"); }
  }
  object(input, "ledger");
  if(input.schema_version !== 1) fail("schema_version");
  if(!Array.isArray(input.events)) fail("events");
  var seen = new Set();
  return {schema_version: 1, events: input.events.map(function(event){
    var normalized = normalizeEvent(event);
    if(seen.has(normalized.event_id)) fail("duplicate event_id");
    seen.add(normalized.event_id);
    return normalized;
  })};
}
function serialize(ledger){ return JSON.stringify(deserialize(ledger)); }
/* Same event_id + same normalized content is an idempotent retry. Corrections
 * or confirmations require a new event_id; the historical record stays intact. */
function append(ledger, input, messages){
  var next = deserialize(ledger);
  var event = messages === undefined ? normalizeEvent(input) : locateEvidence(input, messages);
  var previous = next.events.find(function(item){ return item.event_id === event.event_id; });
  if(previous){
    if(JSON.stringify(previous) !== JSON.stringify(event)) fail("event_id conflict: " + event.event_id);
    return next;
  }
  next.events.push(event);
  return next;
}
function findByMessageId(ledger, id){
  return deserialize(ledger).events.filter(function(event){ return event.message_ids.indexOf(id) >= 0; });
}
/* Separate namespace, session-scoped. Errors (bad data/quota/unavailable storage)
 * deliberately propagate; a failed load must not masquerade as an empty ledger. */
function createStore(storage){
  if(!storage || typeof storage.getItem !== "function" || typeof storage.setItem !== "function") fail("Storage required");
  function key(id){ return "nd_narrative_ledger_v1:" + encodeURIComponent(text(id, "session_id")); }
  return {
    key: key,
    load: function(id){ var data = storage.getItem(key(id)); return data === null ? empty() : deserialize(data); },
    save: function(id, ledger){ storage.setItem(key(id), serialize(ledger)); }
  };
}
var api = {empty: empty, normalizeEvent: normalizeEvent, locateEvidence: locateEvidence,
  append: append, findByMessageId: findByMessageId, serialize: serialize,
  deserialize: deserialize, createStore: createStore,
  statuses: Object.freeze(STATUS.slice()), conflictTypes: Object.freeze(CONFLICT.slice()),
  playerIntents: Object.freeze(INTENT.slice()), playerActionTypes: Object.freeze(ACTION.slice()),
  interventions: Object.freeze(INTERVENTION.slice()),
  confirmationResults: Object.freeze(CONFIRMATION_RESULT.slice()),
  evidenceStrengths: Object.freeze(EVIDENCE_STRENGTH.slice())};
if(typeof module !== "undefined" && module.exports) module.exports = api;
else root.RP_NARRATIVE_LEDGER = api;
})(typeof globalThis !== "undefined" ? globalThis : this);
