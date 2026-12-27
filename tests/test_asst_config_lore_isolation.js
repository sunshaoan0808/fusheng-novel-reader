"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm");
const store = new Map(), cards = [{id:"a", name:"卡A"}, {id:"b", name:"卡B"}];
const win = {__DATA__: {runs: {imported: {worldbook: []}}}};
const ctx = vm.createContext({console, window: win, setTimeout, clearTimeout,
  document: {addEventListener() {}, getElementById: () => null},
  localStorage: {getItem: k => store.get(k) ?? null, setItem: (k,v) => store.set(k,String(v)), removeItem: k => store.delete(k)},
  CHAT: {runId:"imported", name:"卡B"}, NAV:"settings", getCfg: () => ({base:"https://chat.test"}),
  LLM: {resolve: () => ({base:"https://assist.test", key:"fixture", model:"assist-model"})},
  RP_CARDIMPORT: {find: n => cards.find(c => c.name === n), findById: id => cards.find(c => c.id === id)}});
for(const file of ["rp/scope.js", "js/app_lore.js", "rp/assistant.js", "js/app_chat_settings.js"])
  vm.runInContext(fs.readFileSync(`${__dirname}/../www/${file}`, "utf8"), ctx, {filename: file});
const A = ctx.ASSISTANT;
(async () => {
  const modelCalls = [];
  ctx.asstHooks = () => ({callChat: async cfg => { modelCalls.push(cfg); return "模型已答复。"; }});
  await ctx.asstSendText("测试模型入口");
  assert.equal(modelCalls.length, 1);
  assert.equal(modelCalls[0].model, "assist-model");
  assert.equal(modelCalls[0].base, "https://assist.test");
  const a = {runId:"imported", worldKind:"card", worldId:"a", charName:"魂穿角色"};
  const files = {a:"nd_lore_imported_a", b:"nd_lore_imported_b", legacy:"nd_lore_imported"};
  const original = JSON.stringify([{name:"A原条目", content:"A"}]);
  store.set(files.a, original);
  store.set(files.b, "[]");
  store.set(files.legacy, '[{"name":"旧共享条目"}]');
  const script = ['<tool>{"name":"search_worldbook","args":{}}</tool>', '<tool>{"name":"add_lorebook_entry","args":{"title":"A新条目","content":"测试","keys":[]}}</tool>'];
  const turn = await A.chat("在这张卡的世界书加条目", {key:"fixture"}, async () => script.shift(), a, {});
  assert.equal(turn.pending?.name, "add_lorebook_entry");
  ctx.asstCtx = () => a;
  await win.asstExecPending(null, false, turn.pending.id);
  assert.equal(modelCalls.length, 2);
  assert.deepEqual(JSON.parse(store.get(files.a)).map(e => e.name), ["A原条目", "A新条目"]);
  assert.equal(A.undoLast(), turn.pending.summary);
  assert.equal(store.get(files.a), original);
  assert.equal(store.get(files.b), "[]");
  assert.equal(store.get(files.legacy), '[{"name":"旧共享条目"}]');
  console.log("P1-17: assist-only config and cross-card lore undo passed");
})().catch(err => { console.error(err); process.exitCode = 1; });
