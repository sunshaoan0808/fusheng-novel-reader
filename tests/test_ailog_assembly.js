/* AIRPA3: 每条调用日志关联可下钻的装配快照。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rd = p => fs.readFileSync(WWW + p, "utf8");
function ctxFor(source){
  const store = {}, ctx = { console, Date, JSON, Math, Promise, Set, Array, Object, String, Number,
    localStorage: { getItem: k => store[k] || null, setItem: (k,v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } }, window: {} };
  ctx.window.localStorage = ctx.localStorage;
  vm.createContext(ctx);
  vm.runInContext(rd("/rp/ailog.js"), ctx);
  if(source) vm.runInContext(source, ctx);
  return ctx;
}
const c = ctxFor();
const snapshot = { id: "A-round-1", segments: [{ role: "system", kind: "preset", sourcePath: "prompt.js → core", text: "设定段", tokens: 4 }], historyKeep: [], historyDrop: [], worldbookDiagnostics: [], memoryRows: [], totals: { messageCount: 1 } };
c.window.__aiLogHook({ ts: Date.now(), messages: [{ role: "user", content: "继续" }], reply: "回复", assemblySnapshot: snapshot });
const item = c.RP_AILOG.summaries()[0];
assert.strictEqual(item.assemblyId, "A-round-1", "摘要保留快照 ID");
assert.deepStrictEqual(JSON.parse(JSON.stringify(c.RP_AILOG.getAssembly("A-round-1"))), snapshot, "可按 ID 取回完整快照");
const exported = c.RP_AILOG.exportObj();
assert(exported.assemblySnapshots.some(x => x.id === "A-round-1"), "导出诊断包包含关联快照");
assert.strictEqual(c.RP_AILOG.exportObj({ redact: true }).assemblySnapshots.length, 0, "脱敏包不包含装配正文");
const restored = ctxFor();
restored.RP_AILOG.importObj(exported);
assert(restored.RP_AILOG.getAssembly("A-round-1"), "导入诊断包恢复装配快照");
for(let i = 0; i < 31; i++){
  const s = { id: "A-cap-" + i, segments: [] };
  c.window.__aiLogHook({ messages: [], reply: "r", assemblySnapshot: s });
}
assert.strictEqual(c.RP_AILOG.getAssembly("A-cap-0"), null, "快照环形上限淘汰最旧项");
assert(c.RP_AILOG.getAssembly("A-cap-30"), "快照环保留最新项");

/* chat.js 的传输日志挂钩必须从 RP_PROMPT 读取本轮快照并传给日志。 */
const chat = rd("/rp/chat.js");
assert(chat.includes("assemblySnapshot") && chat.includes("getLastAssembly"), "网络日志挂钩传入最近装配快照");
const prompt = rd("/rp/prompt.js");
assert(prompt.includes('id: "A" + Date.now().toString(36)') && prompt.includes("version: 1"), "prompt 快照带稳定关联 ID");

/* 日志详情按 ID 展示装配内容；无快照的旧记录也有明确空态。 */
const app = rd("/js/app_ailog.js");
assert(app.includes("getAssembly") && app.includes("本轮请求装配"), "日志详情支持装配下钻");
assert(app.includes("暂无关联的请求装配快照"), "旧日志显示装配空态");
console.log("PASS: AIRPA3 log assembly association");
