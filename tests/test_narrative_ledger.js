/* K1 narrative event ledger regression tests. Pure Node; no plot advancement wiring. */
const nodeAssert = require("assert");
let assertions = 0;
const assert = new Proxy(nodeAssert, {get(target, key) {
  return typeof target[key] === "function" ? (...args) => { assertions++; return target[key](...args); } : target[key];
}});
const Ledger = require("../www/rp/narrative_ledger.js");

const event = {
  event_id: "turn-7:node-arrival",
  turn_id: "turn-7",
  message_ids: ["m-user-7", "m-assistant-7"],
  target_id: "node-arrival",
  player_action_type: "action",
  player_intent: "continue",
  status: "achieved",
  conflict_type: "none",
  evidence_spans: [{ message_id: "m-assistant-7", quote: "她终于打开了门。" }],
  confidence: 0.96,
  needs_confirmation: false,
  intervention: "none"
};

const deviated = {
  event_id: "turn-8:node-arrival",
  turn_id: "turn-8",
  message_ids: ["m-user-8"],
  target_id: "node-arrival",
  player_action_type: "action",
  player_intent: "unknown",
  status: "deviated",
  conflict_type: "commitment",
  evidence_spans: [{ message_id: "m-user-8", quote: "我转身离开，不再赴约。", start: 0, end: 11 }],
  confidence: 0.81,
  needs_confirmation: true,
  intervention: "topic_hook",
  intervention_record: { reason_code: "missing_commitment", target_id: "node-arrival", message_id: "m-user-8" }
};

const notYet = {
  event_id: "turn-9:node-arrival",
  turn_id: "turn-9",
  message_ids: ["m-user-9"],
  target_id: "node-arrival",
  player_action_type: "dialogue",
  player_intent: "continue",
  status: "not_yet",
  conflict_type: "evidence_missing",
  evidence_spans: [],
  confidence: 0.42,
  needs_confirmation: false,
  intervention: "none"
};

const led0 = Ledger.empty();
assert.deepStrictEqual(led0.events, []);
assert.strictEqual(led0.schema_version, 1);

const led1 = Ledger.append(led0, event);
const led2 = Ledger.append(led1, notYet);
const led3 = Ledger.append(led2, deviated);
assert.strictEqual(led3.events.length, 3);
assert.deepStrictEqual(led0.events, []);
assert.deepStrictEqual(led3.events.map(e => e.status), ["achieved", "not_yet", "deviated"]);
assert.strictEqual(Ledger.findByMessageId(led3, "m-user-8")[0].event_id, deviated.event_id);
assert.strictEqual(Ledger.findByMessageId(led3, "missing").length, 0);
assert.strictEqual(led3.events[2].evidence_spans[0].message_id, "m-user-8");
assert.strictEqual(led3.events[2].intervention_record.reason_code, "missing_commitment");

const duplicate = Ledger.append(led3, Object.assign({}, deviated));
assert.strictEqual(duplicate.events.length, 3);
assert.throws(() => Ledger.append(led3, Object.assign({}, deviated, {status: "achieved"})), /event_id conflict/);

const roundTrip = Ledger.deserialize(Ledger.serialize(led3));
assert.deepStrictEqual(roundTrip, led3);

const storeData = new Map();
const storage = {
  getItem(key) { return storeData.has(key) ? storeData.get(key) : null; },
  setItem(key, value) { storeData.set(key, String(value)); },
  removeItem(key) { storeData.delete(key); }
};
const store = Ledger.createStore(storage);
store.save("chat-1", led3);
const restored = Ledger.createStore(storage).load("chat-1");
assert.deepStrictEqual(restored, led3);
assert.ok(store.key("chat-1").includes("narrative_ledger"));

assert.throws(() => Ledger.normalizeEvent(Object.assign({}, event, {status: "blocked"})), /status/);
assert.throws(() => Ledger.normalizeEvent(Object.assign({}, event, {
  evidence_spans: [{message_id: "other", quote: "无法定位"}]
})), /message_ids/);

// Same turn may contain independent verdicts for different targets.
const sameTurn = Ledger.append(Ledger.append(Ledger.append(Ledger.empty(), event),
  Object.assign({}, notYet, {event_id: "turn-7:waiting", turn_id: "turn-7", target_id: "waiting"})),
  Object.assign({}, deviated, {event_id: "turn-7:departure", turn_id: "turn-7", target_id: "departure", intervention_record: Object.assign({}, deviated.intervention_record, {target_id: "departure"})}));
assert.deepStrictEqual(sameTurn.events.map(e => e.status), ["achieved", "not_yet", "deviated"]);
const messages = [{id: "m-assistant-7", content: "她终于打开了门。"}, {id: "m-user-8", content: "我转身离开，不再赴约。"}];
const located = Ledger.locateEvidence(event, messages);
assert.deepStrictEqual(located.evidence_spans[0], {message_id: "m-assistant-7", quote: "她终于打开了门。", start: 0, end: 8});
assert.strictEqual(Ledger.append(Ledger.empty(), deviated, messages).events[0].evidence_spans[0].end, 11);
assert.throws(() => Ledger.locateEvidence(event, []), /message not found/);
assert.throws(() => Ledger.locateEvidence(event, [{id: "m-assistant-7", content: "她没有开门"}]), /quote not found/);
assert.throws(() => Ledger.locateEvidence(Object.assign({}, event, {evidence_spans: [{message_id: "m-assistant-7", quote: "门", start: 0, end: 1}]}), messages), /offset/);
assert.throws(() => Ledger.locateEvidence(event, [messages[0], messages[0]]), /duplicate message/);
assert.throws(() => Ledger.locateEvidence(event, [{id: "m-assistant-7", content: "她终于打开了门。她终于打开了门。"}]), /ambiguous quote/);
assert.strictEqual(Ledger.locateEvidence(Object.assign({}, event, {evidence_spans: [{message_id: "m-assistant-7", quote: "她终于打开了门。", start: 8, end: 16}]}), [{id: "m-assistant-7", content: "她终于打开了门。她终于打开了门。"}]).evidence_spans[0].start, 8);
assert.throws(() => Ledger.normalizeEvent(Object.assign({}, deviated, {evidence_spans: []})), /deviated.*evidence/);
for (const patch of [{confidence: 2}, {confidence: NaN}, {needs_confirmation: "false"}, {player_confirmed: "yes"}, {conflict_type: "invented"}, {player_intent: "invented"}, {player_action_type: "invented"}, {intervention: "invented"}, {turn_id: ""}, {message_ids: []}, {severity: 4}]) {
  assert.throws(() => Ledger.normalizeEvent(Object.assign({}, event, patch)));
}
assert.throws(() => Ledger.normalizeEvent(Object.assign({}, deviated, {intervention_record: null})), /intervention_record/);
for (const intervention of Ledger.interventions.filter(x => x !== "none")) {
  assert.strictEqual(Ledger.normalizeEvent(Object.assign({}, deviated, {intervention})).intervention, intervention);
}
const intentional = Ledger.append(led3, Object.assign({}, deviated, {
  event_id: "turn-8:confirmed-branch", player_action_type: "meta_confirmation",
  player_intent: "branch_confirmed", player_confirmed: true, needs_confirmation: false,
  conflict_type: "intentional_rewrite", severity: 3, intervention: "none", intervention_record: null
}));
assert.strictEqual(intentional.events[3].player_confirmed, true);
assert.strictEqual(intentional.events[2].needs_confirmation, true);
assert.deepStrictEqual(Ledger.deserialize(Ledger.serialize(intentional)), intentional);
assert.throws(() => Ledger.normalizeEvent(Object.assign({}, deviated, {intervention_record: {reason_code: "why", target_id: "other"}})), /target_id/);
assert.throws(() => Ledger.deserialize('{"schema_version":2,"events":[]}'), /schema_version/);
assert.throws(() => Ledger.deserialize('{"schema_version":1,"events":{}}'), /events/);
assert.throws(() => Ledger.deserialize('invalid'), /JSON/);
assert.throws(() => Ledger.deserialize(JSON.stringify({schema_version: 1, events: [event, event]})), /duplicate event_id/);
const detached = Ledger.append(led0, event);
detached.events[0].message_ids.push("mutated");
assert.strictEqual(event.message_ids.length, 2);
const queried = Ledger.findByMessageId(led3, "m-user-8");
queried[0].evidence_spans[0].quote = "changed";
assert.strictEqual(led3.events[2].evidence_spans[0].quote, deviated.evidence_spans[0].quote);
assert.deepStrictEqual(store.load("missing"), Ledger.empty());
store.save("chat:一", sameTurn);
assert.deepStrictEqual(store.load("chat:一"), sameTurn);
storeData.set(store.key("bad"), "not JSON");
assert.throws(() => store.load("bad"), /JSON/);
assert.throws(() => Ledger.createStore({getItem() {}, setItem() {throw Error("quota");}}).save("x", led3), /quota/);
const vm = require("vm"), fs = require("fs");
const ctx = {};
vm.runInNewContext(fs.readFileSync("www/rp/narrative_ledger.js", "utf8"), ctx);
assert.strictEqual(typeof ctx.RP_NARRATIVE_LEDGER.append, "function");
assert.strictEqual(ctx.RP_NARRATIVE_LEDGER.serialize(ctx.RP_NARRATIVE_LEDGER.deserialize(Ledger.serialize(led3))), Ledger.serialize(led3));
// Storage inside a whole-session snapshot is just JSON; no plotrun gate mutation.
const snapshot = {plotrun: {currentNodeId: "waiting", waitRounds: {waiting: 3}}, narrative_ledger: led3};
const restoredSnapshot = JSON.parse(JSON.stringify(snapshot));
assert.deepStrictEqual(Ledger.deserialize(restoredSnapshot.narrative_ledger), led3);
assert.deepStrictEqual(restoredSnapshot.plotrun, snapshot.plotrun);
console.log(`narrative_ledger: ${assertions} passed, 0 failed`);
