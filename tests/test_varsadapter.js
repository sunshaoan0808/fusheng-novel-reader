/* sapiF: vars/replay 适配 — MVU 映射、变更事件、快照重放一致性、越界写入拒绝。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const VARSRC = fs.readFileSync(WWW + "/rp/vars.js", "utf8");
const ADSRC = fs.readFileSync(WWW + "/rp/varsadapter.js", "utf8");
const SASRC = fs.readFileSync(WWW + "/rp/scriptapi.js", "utf8");

let pass = 0, fail = 0;
const t = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); } };
const J = x => JSON.stringify(x);

function makeEnv() {
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const ctx = { console: { log() {}, warn() {}, error() {} }, localStorage, setTimeout, clearTimeout };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(VARSRC, ctx, { filename: "vars.js" });
  vm.runInContext(SASRC, ctx, { filename: "scriptapi.js" });
  vm.runInContext(ADSRC, ctx, { filename: "varsadapter.js" });
  return { ctx, store, V: ctx.RP_VARS, A: ctx.RP_VARSADAPTER, S: ctx.RP_SCRIPTAPI };
}

const E = makeEnv();
const A = E.A, V = E.V;
t("模块导出 RP_VARSADAPTER 与命名空间", !!A && A.NAMESPACE === "fusheng.vars/1" && typeof A.createAdapter === "function");

/* ---------- 1. MVU 状态映射 ---------- */
const schema = {
  bounds: { "角色状态.母亲.亲密度": { min: 0, max: 100 }, "角色状态.继父.怀疑度": { min: 0, max: 50 } },
  enums: { "角色状态.关系": ["陌生", "熟悉", "亲密"] },
};
const mapped = A.mapMvuState({
  stat_data: {
    "角色状态.母亲.亲密度": 150,
    "角色状态.继父.怀疑度": "20",
    "角色状态.关系": "很亲密",
    "角色状态.姓名": "林黛玉",
  },
  "__proto__": { polluted: true },
  "constructor.x": 1,
}, schema);
t("MVU stat_data 包装与扁平点路径展开为规范嵌套状态", mapped.ok === true
  && mapped.vars.角色状态.母亲.亲密度 === 100
  && mapped.vars.角色状态.继父.怀疑度 === 20
  && mapped.vars.角色状态.姓名 === "林黛玉", J(mapped));
t("MVU 初始值按 schema clamp 并记录报告", mapped.ok && mapped.report.clamped.length === 1
  && mapped.report.clamped[0].path === "角色状态.母亲.亲密度"
  && mapped.report.clamped[0].from === 150 && mapped.report.clamped[0].to === 100);
t("MVU enum 归一化并记录报告", mapped.ok && mapped.vars.角色状态.关系 === "亲密"
  && mapped.report.coerced.length === 1);
t("MVU 原型污染键被剥离且报告", mapped.ok && mapped.vars.polluted === undefined
  && !({}.polluted) && mapped.report.stripped.some(x => /__proto__|constructor/.test(x.path)), J(mapped.report));
t("MVU 嵌套键冲突保留显式对象并报告", (() => {
  const r = A.mapMvuState({ a: { b: 1 }, "a.b": 2 });
  return r.ok && r.vars.a.b === 1 && r.report.conflicts.length === 1;
})());
t("同一 MVU 输入映射多次结果稳定", J(A.mapMvuState({ stat_data: { a: { b: 1 } }, "x.y": 2 }, schema))
  === J(A.mapMvuState({ "x.y": 2, stat_data: { a: { b: 1 } } }, schema)));

const card = {
  name: "母亲",
  vars: { initial: { "角色状态.母亲.亲密度": 5 }, schema },
  worldbook: [],
};
const cardVars = A.mapCardVars(card);
t("mapCardVars 从卡 vars.initial + schema 生成初始状态", cardVars.ok === true
  && cardVars.vars.角色状态.母亲.亲密度 === 5 && cardVars.schema.bounds["角色状态.母亲.亲密度"].max === 100);

/* ---------- 2. 变更事件 + 越界写入拒绝 ---------- */
const events = [];
const ad = A.createAdapter({ runId: "run-1", cardName: "母亲", schema, initial: mapped.vars });
ad.subscribe(ev => events.push(ev));
t("adapter 初始化使用 MVU 状态并未污染外部对象", ad.read().角色状态.母亲.亲密度 === 100
  && ad.snapshot().vars.角色状态.关系 === "亲密");

const w1 = ad.write("角色状态.母亲.亲密度", 40);
t("合法写入落盘并发出变更事件", w1.ok === true && w1.applied === 1
  && ad.read().角色状态.母亲.亲密度 === 40
  && events.length === 1 && events[0].seq === 1 && events[0].path === "角色状态.母亲.亲密度"
  && events[0].oldValue === 100 && events[0].value === 40, J({ w1, events }));
t("adapter.read 返回副本不可穿透修改内部/存储", (() => {
  const r = ad.read(); r.角色状态.母亲.亲密度 = 999;
  return ad.read().角色状态.母亲.亲密度 === 40;
})());

const before = J(ad.read());
const oobHigh = ad.write("角色状态.母亲.亲密度", 101);
const oobLow = ad.write("角色状态.母亲.亲密度", -1);
const oobDelta = ad.applyOps([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 80 }]);
const oobParent = ad.write("角色状态.母亲", { 亲密度: 999 });
const badEnum = ad.write("角色状态.关系", "敌人");
t("越界（高/低/delta/父对象）/非法 enum 写入全部拒绝且状态不变", oobHigh.ok === false && oobHigh.rejected === true
  && oobHigh.code === "OUT_OF_BOUNDS"
  && oobLow.ok === false && oobLow.code === "OUT_OF_BOUNDS"
  && oobDelta.ok === false && oobDelta.code === "OUT_OF_BOUNDS"
  && oobParent.ok === false && oobParent.code === "OUT_OF_BOUNDS"
  && badEnum.ok === false && badEnum.code === "INVALID_ENUM"
  && J(ad.read()) === before && events.length === 1, J({ oobHigh, oobLow, oobDelta, oobParent, badEnum }));
t("拒绝写入进入审计且不落盘不触发变更事件", ad.rejections().length === 5 && ad.events().length === 1
  && E.store[V.scopeKey("run-1", "母亲")].indexOf("999") < 0);

t("路径越权/原型键/空路径写入拒绝", (() => {
  const r1 = ad.write("__proto__.polluted", 1);
  const r2 = ad.write("", 1);
  const r3 = ad.write("a/b", 1);
  return r1.ok === false && r1.code === "PERMISSION_DENIED"
    && r2.ok === false && r2.code === "BAD_ARGS"
    && r3.ok === false && r3.code === "BAD_ARGS"
    && ({}.polluted === undefined);
})());
const adPath = A.createAdapter({ runId: "run-path", cardName: "母亲-路径", schema, allowedPaths: ["角色状态.母亲"] });
t("allowedPaths 外写入被拒绝", adPath.write("角色状态.继父.怀疑度", 10).ok === false
  && adPath.write("角色状态.继父.怀疑度", 10).code === "PERMISSION_DENIED"
  && adPath.write("角色状态.母亲.亲密度", 30).ok === true);

/* delta / remove 事件与事件重放 */
const dres = ad.applyOps([
  { op: "delta", path: "/角色状态/母亲/亲密度", value: 5 },
  { op: "add", path: "/角色状态/母亲/好感", value: 12 },
]);
t("applyOps 支持 delta/add 并逐项产生事件", dres.ok === true && dres.applied === 2
  && ad.read().角色状态.母亲.亲密度 === 45 && ad.read().角色状态.母亲.好感 === 12
  && ad.events().length === 3 && ad.events()[1].op === "delta"
  && ad.events()[1].oldValue === 40 && ad.events()[1].value === 45, J(dres));
const snap0 = ad.snapshot();
const evApplied = ad.applyEvents(snap0.vars, ad.events());
t("从快照 base 重放变更事件得到相同终态", evApplied.ok === true && J(evApplied.vars) === J(ad.read()));

/* ---------- 3. 快照/重放一致性 ---------- */
const snap = ad.snapshot();
t("snapshot 携带命名空间/版本/顺序号/深拷贝", snap.namespace === "fusheng.vars/1" && snap.schemaVersion === 1
  && snap.seq === ad.events().length && snap.vars.角色状态.母亲.亲密度 === 45);
const ad2 = A.createAdapter({ runId: "run-1", cardName: "母亲", schema });
const restored = ad2.restore(snap);
t("restore 校验快照并恢复终态与顺序号", restored.ok === true && ad2.read().角色状态.母亲.亲密度 === 45
  && ad2.snapshot().seq === snap.seq);
t("坏快照（缺命名空间/坏版本/原型键）被拒绝", ad2.restore({ vars: {} }).ok === false
  && ad2.restore({ namespace: "fusheng.vars/1", schemaVersion: 99, vars: {} }).ok === false
  && ad2.restore({ namespace: "fusheng.vars/1", schemaVersion: 1, vars: { __proto__: { x: 1 } } }).ok === false);

const patch = ops => "<UpdateVariable><JSONPatch>" + JSON.stringify(ops) + "</JSONPatch></UpdateVariable>";
const init = { 角色状态: { 母亲: { 亲密度: 10 }, 继父: { 怀疑度: 0 } } };
const msgs = [
  { mid: "a1", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 10 }]) },
  { mid: "a2", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 500 }]) },
  { mid: "a3", role: "assistant", content: patch([{ op: "replace", path: "/角色状态/继父/怀疑度", value: 200 }]) },
  { mid: "a4", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/继父/怀疑度", value: 5 }]) },
];
const r1 = ad.replay(msgs, { initial: init });
const r2 = ad.replay(msgs, { initial: init });
t("同一输入多次重放完全一致（含步骤快照/事件）", J(r1) === J(r2) && r1.ok === true);
t("重放中越界 op 被拒绝跳过，后续合法 op 继续", r1.vars.角色状态.母亲.亲密度 === 20
  && r1.vars.角色状态.继父.怀疑度 === 5
  && r1.applied === 2 && r1.rejected === 2
  && r1.steps[1].rejected === 1 && r1.steps[2].rejected === 1, J({ f: r1.vars, applied: r1.applied, rejected: r1.rejected }));
t("重放事件日志应用到初值得到相同终态", (() => {
  const ea = ad.applyEvents(init, r1.events);
  return ea.ok === true && J(ea.vars) === J(r1.vars) && r1.events.every((e, i) => e.seq === i + 1);
})());
t("replay 纯函数默认不写存储", (() => {
  const beforeLen = Object.keys(E.store).length;
  ad.persist ? 0 : ad.replay(msgs, { initial: init });
  return Object.keys(E.store).length === beforeLen;
})());

const verify = ad.verifySnapshotReplay(snap, msgs, { initial: init });
t("verifySnapshotReplay 双向校验通过且错误可定位", verify.ok === true && verify.consistent === true
  && verify.replay1.rejected === 2 && J(verify.eventVars) === J(verify.replay1.vars), J(verify && verify.errors));

/* 确认/删除/pause 语义仍委托 RP_VARS：未确认消息不生效 */
const filtered = ad.replay([
  { mid: "u", role: "user", content: patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 99 }]) },
  { mid: "p", role: "assistant", pending: true, content: patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 90 }]) },
  { mid: "ok", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 1 }]) },
], { initial: init });
t("重放沿用 RP_VARS 确认/忽略语义", filtered.vars.角色状态.母亲.亲密度 === 11 && filtered.ignored.length === 2);

/* ---------- 4. 与 RP_SCRIPTAPI 适配（fusheng.* 越界写入拒绝） ---------- */
const manifest = { id: "f.plugin", name: "F", version: "1.0.0", apiVersion: 1,
  capabilities: ["vars.read", "vars.write"], limits: { timeoutMs: 200 }, resources: [] };
const scriptStore = {};
const sctx = { require, console: { log() {}, warn() {}, error() {} }, localStorage: {
  getItem: k => (k in scriptStore ? scriptStore[k] : null),
  setItem: (k, v) => { scriptStore[k] = String(v); }, removeItem: k => { delete scriptStore[k]; },
}, setTimeout, clearTimeout };
sctx.globalThis = sctx;
vm.createContext(sctx);
vm.runInContext(VARSRC, sctx, { filename: "vars.js" });
vm.runInContext(SASRC, sctx, { filename: "scriptapi.js" });
vm.runInContext(ADSRC, sctx, { filename: "varsadapter.js" });
const sad = sctx.RP_VARSADAPTER.createAdapter({
  runId: "srun", cardName: "母亲", schema,
  initial: { 角色状态: { 母亲: { 亲密度: 10 } } },
});
const rt = sctx.RP_SCRIPTAPI.createRuntime({
  manifest, grants: ["vars.read", "vars.write"], cardId: "c1", cardName: "母亲", runId: "srun",
  varsAdapter: sad,
});
const sv = rt.run(`
  var o = {};
  var w1 = fusheng.vars.write("角色状态.母亲.亲密度", 30);
  o.w1 = w1;
  try { fusheng.vars.write("角色状态.母亲.亲密度", 999); o.bad = "LEAK"; }
  catch(e){ o.bad = e.code; }
  o.after = fusheng.vars.read("角色状态.母亲.亲密度");
  return o;
`);
t("scriptapi 经 fusheng.vars 写入走 adapter 并拒绝越界", sv.ok === true
  && sv.value.w1.applied === 1 && sv.value.bad === "OUT_OF_BOUNDS"
  && sv.value.after === 30 && sad.read().角色状态.母亲.亲密度 === 30, J(sv));
t("scriptapi 越界拒绝不落盘、不产生事件", sad.rejections().length === 1 && sad.events().length === 1);

console.log(`varsadapter: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
