/* RP_VARS 原型污染防线：模型输出/不可信路径不得穿透 __proto__/constructor/prototype。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const store = {};
const ctx = { console, localStorage: {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; }
} };
ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/vars.js", "utf8"), ctx);
const V = ctx.RP_VARS;
const VM_OBJ_PROTO = vm.runInContext("Object.prototype", ctx);
let pass = 0, fail = 0;
const t = (n, ok, d) => { if (ok) pass++; else { fail++; console.log("FAIL:", n, d === undefined ? "" : d); } };

/* 1. replace/add 不能写原型链 */
let r = V.applyPatch({}, [{ op: "replace", path: "/__proto__/polluted", value: true }]);
t("replace __proto__ 被拦截且不污染", r.applied === 0 && r.errors.indexOf("unsafe-path") >= 0 && !({}).polluted);
r = V.applyPatch({}, [{ op: "add", path: "/constructor/prototype/polluted2", value: true }]);
t("add constructor.prototype 被拦截且不污染", r.applied === 0 && r.errors.indexOf("unsafe-path") >= 0 && !({}).polluted2);
r = V.applyPatch({ 角色状态: {} }, [{ op: "replace", path: "/角色状态/__proto__/polluted3", value: true }]);
t("嵌套 __proto__ 被拦截且不污染", r.applied === 0 && r.errors.indexOf("unsafe-path") >= 0 && !({}).polluted3);
r = V.applyPatch({ 角色状态: {} }, [{ op: "replace", path: "/角色状态/prototype/polluted4", value: true }]);
t("嵌套 prototype 被拦截", r.applied === 0 && r.errors.indexOf("unsafe-path") >= 0 && !({}).polluted4);

/* 2. delta 也不能走原型链 */
Object.defineProperty(Object.prototype, "__victimDelta", { value: 1, writable: true, configurable: true, enumerable: false });
r = V.applyPatch({}, [{ op: "delta", path: "/__proto__/__victimDelta", value: 5 }]);
t("delta __proto__ 不改 Object.prototype", r.applied === 0 && Object.prototype.__victimDelta === 1);
delete Object.prototype.__victimDelta;

/* 3. move/copy 的 from 路径同样必须过滤 */
Object.defineProperty(Object.prototype, "__victim", { value: 7, writable: true, configurable: true, enumerable: false });
r = V.applyPatch({}, [{ op: "move", from: "/__proto__/__victim", path: "/safe" }]);
t("move from __proto__ 被拦截且不删原型属性",
  r.applied === 0 && r.errors.indexOf("unsafe-path") >= 0
  && Object.prototype.__victim === 7 && !("safe" in {}));
r = V.applyPatch({}, [{ op: "copy", from: "/constructor/prototype/__victim", path: "/copied" }]);
t("copy from constructor.prototype 被拦截", r.applied === 0 && r.errors.indexOf("unsafe-path") >= 0 && !("copied" in {}));
delete Object.prototype.__victim;

/* 4. getVar/getPath 不读原型链（避免间接泄漏/污染入口） */
t("getPath/getVar 不穿透 __proto__", V.getVar({}, "__proto__.toString") === undefined
  && V.getVar({}, "constructor.prototype") === undefined);

/* 5. parseInitYaml 过滤危险键且不污染原型 */
const init = V.parseInitYaml("__proto__:\n  polluted: true\nconstructor:\n  prototype:\n    polluted2: true\n正常: 1");
t("parseInitYaml 危险键被过滤且原型未被污染",
  !({}).polluted && !({}).polluted2 && init.正常 === 1
  && init.polluted === undefined && init.polluted2 === undefined
  && Object.getPrototypeOf(init) === VM_OBJ_PROTO && !Object.prototype.hasOwnProperty.call(init, "__proto__"));

/* 6. mirrorFavor 角色名不得作为原型污染入口 */
const scope = V.scopeKey("proto", "茶");
V.save(scope, { 角色状态: {} });
V.mirrorFavor(scope, [{ name: "__proto__", total: 99 }, { name: "constructor", total: 98 }]);
const mfVars = V.load(scope);
t("mirrorFavor 拒绝危险角色名", VM_OBJ_PROTO.好感 === undefined
  && !Object.prototype.hasOwnProperty.call(mfVars.角色状态, "constructor")
  && Object.getPrototypeOf(mfVars.角色状态) === VM_OBJ_PROTO);
V.mirrorFavor(scope, [{ name: "阿茶", total: 12 }]);
t("mirrorFavor 正常角色仍生效", V.load(scope).角色状态.阿茶.好感 === 12);

/* 7. bootstrapForRun 角色名不得改写对象原型 */
const boot = V.bootstrapForRun("r1", { name: "__proto__" });
t("bootstrapForRun 拒绝危险角色名",
  Object.getPrototypeOf(boot.角色状态) === VM_OBJ_PROTO
  && !Object.prototype.hasOwnProperty.call(boot.角色状态, "__proto__"));

/* 8. schema clamp/coerce 路径不得穿透原型 */
r = V.applyPatch({}, [{ op: "add", path: "/n", value: 1 }]);
V.clampVars(r.doc, { bounds: { "__proto__.x": { min: 1, max: 2 } } });
V.coerceEnums(r.doc, { enums: { "constructor.prototype.x": ["a"] } });
t("clampVars/coerceEnums 不穿透原型", !({}).x);

/* 9. applyReply 端到端：模型输出污染路径被跳过，安全操作仍生效 */
V.save(scope, { 角色状态: { 好感: 10 } });
const txt = "<UpdateVariable><JSONPatch>" + JSON.stringify([
  { op: "replace", path: "/__proto__/polluted", value: true },
  { op: "move", from: "/constructor/prototype/x", path: "/y" },
  { op: "delta", path: "/角色状态/好感", value: 3 }
]) + "</JSONPatch></UpdateVariable>";
const ar = V.applyReply(txt, { runId: "proto", name: "茶" });
t("applyReply 拦住危险 op 且正常 op 生效",
  ar.changed === true && ar.applied === 1 && V.load(scope).角色状态.好感 === 13
  && !({}).polluted && ar.errors.indexOf("unsafe-path") >= 0);

/* 10. replay 兼容：危险 from/path 进 skippedOps，安全补丁继续 */
const rep = V.replay("proto", "茶", [{ mid: "a1", role: "assistant", content: txt }], { 角色状态: { 好感: 10 } });
t("replay 跳过危险 op 且保留安全补丁",
  rep.applied === 1 && rep.vars.角色状态.好感 === 13
  && !({}).polluted && rep.skipped >= 2);

console.log(`vars_proto: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
