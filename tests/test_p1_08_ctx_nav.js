"use strict";
const assert = require("node:assert/strict"), fs = require("node:fs"), vm = require("node:vm");
const writes = [];
const ctx = vm.createContext({console, window: {}, document: {addEventListener() {}}, localStorage: {getItem: () => null}, NAV: "book", CHAT: {mode: "single", runId: "A", name: "旧角色"},
  chatKey: () => "old-chat", chatHistKey: () => "old-chat", sendChatText: () => { writes.push("old-chat"); },
  getLore: () => [], saveLore: run => writes.push(run),
  RP_MEM: {get: () => ({}), addFact: (run, name) => {writes.push([run, name]); return {ok:true};}}});
for(const file of ["js/app_chat_settings.js", "rp/toolreg.js", "rp/commands.js", "rp/assistant.js", "rp/tools_ext.js"])
  vm.runInContext(fs.readFileSync(`${__dirname}/../www/${file}`, "utf8"), ctx, {filename: file});
const page = ctx.asstCtx();
const {RP_COMMANDS: cmd, ASSISTANT: asst} = ctx;
asst._tools.add_lorebook_entry.run({title: "测试", content: "测试"}, page);
cmd.get("memory_add_fact").run({text: "测试"}, page);
cmd.get("chat_send").run({text: "测试"}, page);
assert.equal(page.chatId, undefined);
assert.equal(page.charName, undefined);
assert.equal(page.runId, undefined);
assert.equal(page.spoiler, undefined);
assert.deepEqual(writes, []);
ctx.NAV = "chat";
assert.equal(ctx.asstCtx().chatId, "old-chat");
console.log("P1-08: navigation isolation passed");
