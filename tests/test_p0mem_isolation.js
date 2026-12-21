/* P0MEM 回归：聊天记忆、助手记忆、动态关系与 RP_VARS 必须按一致的世界/会话 scope 隔离。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
  key: i => Object.keys(store)[i] || null,
  get length() { return Object.keys(store).length; }
};
const ctx = {console, localStorage, setTimeout, clearTimeout, Date, Math, JSON, RegExp, Object, Array, String,
  Number, Boolean, parseInt, parseFloat, Promise, Map, Set, Error, __DATA__: {runs: {}}};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for(const f of ["rp/scope.js", "rp/vars.js", "rp/agent_relations.js", "rp/assistant.js"])
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
const V = ctx.RP_VARS, R = ctx.AGENT_RELATIONS, A = ctx.ASSISTANT;
let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };

/* 群聊读取与回复写回必须得到同一 scope；另一群组不应看到该变量。 */
const groupCtx = {runId: "book-1", name: "甲", chatMode: "group", members: ["乙", "甲"]};
const gScope = V.scopeFor(null, groupCtx);
const groupWrite = V.applyReply('<UpdateVariable><JSONPatch>[{"op":"replace","path":"/好感","value":7}]</JSONPatch></UpdateVariable>',
  {runId: "book-1", name: "甲", scope: gScope});
const otherGroupScope = V.scopeFor(null, {runId: "book-1", name: "甲", chatMode: "group", members: ["丙", "甲"]});
t("群聊 scope 包含世界与排序成员", gScope !== V.scopeKey("book-1", "甲") && gScope !== otherGroupScope);
t("群聊变量回复写回其读取 scope", groupWrite.changed && V.load(gScope).好感 === 7 && V.load(otherGroupScope).好感 === undefined);

/* 动态关系需按 runId + 当前角色区分；同名角色不同 run 也隔离。 */
R.setDyn("book-1", "甲", [{a: "甲", b: "乙", summary: "A线"}]);
R.setDyn("book-1", "丙", [{a: "丙", b: "乙", summary: "B线"}]);
R.setDyn("book-2", "甲", [{a: "甲", b: "乙", summary: "另一世界"}]);
t("动态关系按角色和世界隔离", R.getDyn("book-1", "甲")[0].summary === "A线"
  && R.getDyn("book-1", "丙")[0].summary === "B线"
  && R.getDyn("book-2", "甲")[0].summary === "另一世界");

/* 助手记忆按世界隔离，无世界的助手入口仍保留 global 记忆。 */
A._tools.remember.run({text: "红楼偏好"}, {worldKind: "book", worldId: "book-1"});
A._tools.remember.run({text: "水浒偏好"}, {worldKind: "book", worldId: "book-2"});
t("助手记忆按 worldKind/worldId 隔离", A.memLoad({worldKind: "book", worldId: "book-1"}).join("") === "红楼偏好"
  && A.memLoad({worldKind: "book", worldId: "book-2"}).join("") === "水浒偏好"
  && A.memLoad({}).length === 0);

/* 群聊 RP_MEM/RP_TASKS 使用独立于单聊的稳定 scope（接线守卫）。 */
const chatSrc = fs.readFileSync(WWW + "/rp/chat.js", "utf8");
t("群聊记忆与任务使用 group scope", /genOneSpeaker[\s\S]{0,1800}(?:groupMemRunId|groupMemoryRunId|memoryScope)/.test(chatSrc)
  && /RP_MEM\.maybeAnalyze\([^\n]*groupMemRunId|RP_MEM\.maybeAnalyze\([^\n]*groupMemoryRunId|RP_MEM\.maybeAnalyze\([^\n]*memoryScope/.test(chatSrc)
  && /RP_TASKS\.maybeRun\([^\n]*groupMemRunId|RP_TASKS\.maybeRun\([^\n]*groupMemoryRunId|RP_TASKS\.maybeRun\([^\n]*memoryScope/.test(chatSrc));

console.log("p0mem_isolation:", pass, "pass,", fail, "fail");
if(fail) process.exit(1);
