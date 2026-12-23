/* RP_VARS.replay：仅按已确认 assistant 消息顺序重放变量补丁（纯函数，零存储写入）。 */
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
let pass = 0, fail = 0;
const t = (n, ok, d) => { if (ok) pass++; else { fail++; console.log("FAIL:", n, d === undefined ? "" : d); } };

const patch = (ops) => "<UpdateVariable>\n<JSONPatch>\n" + JSON.stringify(ops) + "\n</JSONPatch>\n</UpdateVariable>";

/* 1. 基本顺序重放 + 每步快照互不污染 */
const init = { 角色状态: { 母亲: { 亲密度: 5 }, 继父: { 好感度: 10, 怀疑度: 0 } } };
const msgs = [
  { mid: "u1", role: "user", content: "你好 " + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 99 }]) },
  { mid: "a1", role: "assistant", content: "第一答" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 20 }]) },
  { mid: "a2", role: "assistant", content: "第二答" + patch([{ op: "add", path: "/角色状态/继父/怀疑度", value: 30 }]) }
];
const r = V.replay("run1", "母亲", msgs, init);
t("仅扫 assistant 已确认消息：user 补丁不生效", r.steps.length === 2 && r.vars.角色状态.母亲.亲密度 === 20);
t("返回每步快照", r.steps[0].snapshot.角色状态.母亲.亲密度 === 20
  && r.steps[1].snapshot.角色状态.继父.怀疑度 === 30);
t("applied 计数", r.applied === 2 && r.steps[0].applied === 1 && r.steps[1].applied === 1);
t("初始快照不被修改", init.角色状态.母亲.亲密度 === 5 && r.initial.角色状态.母亲.亲密度 === 5);
t("每步快照互相独立且 final 一致", r.steps[0].snapshot !== r.steps[1].snapshot
  && r.steps[0].snapshot.角色状态.继父.怀疑度 === 0 && r.vars.角色状态.继父.怀疑度 === 30);
t("纯函数不写 localStorage", Object.keys(store).length === 0);

/* 2. 忽略未确认 / 已删 / ghost / 非 assistant */
const ignoredMsgs = [
  { mid: "a1", role: "assistant", content: "确认" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 40 }]) },
  { mid: "u2", role: "user", content: "用户" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 50 }]) },
  { mid: "a2", role: "assistant", pending: true, content: "未确认" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 60 }]) },
  { mid: "a3", role: "assistant", confirmed: false, content: "未确认2" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 61 }]) },
  { mid: "a4", role: "assistant", deleted: true, content: "已删" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 70 }]) },
  { mid: "a5", role: "assistant", status: "pending", content: "pending" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 71 }]) },
  { mid: "a6", role: "assistant", ghost: true, content: "⚠️ 报错" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 72 }]) },
  { mid: "a7", role: "assistant", status: "deleted", content: "status删" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 73 }]) }
];
const r2 = V.replay("run1", "母亲", ignoredMsgs, init);
t("忽略未确认/已删/ghost/user 的补丁", r2.steps.length === 1 && r2.vars.角色状态.母亲.亲密度 === 40);
t("忽略项记录原因且 skipped 有计数", r2.ignored.length === 7 && r2.skipped >= 4);
t("忽略项不影响 final/applied", r2.applied === 1 && r2.final.角色状态.母亲.亲密度 === 40);

/* 3. delta 扩展（含正负数、已有缺失基数、尾随多块） */
const dMsgs = [
  { mid: "d1", role: "assistant", content: patch([
    { op: "delta", path: "/角色状态/继父/好感度", value: 5 },
    { op: "delta", path: "/角色状态/继父/好感度", value: "-3" },
    { op: "delta", path: "/stat_data/角色状态/母亲/亲密度", value: 2 },
    { op: "delta", path: "/角色状态/继父/怀疑度", value: 4 }
  ]) }
];
const r3 = V.replay("run1", "母亲", dMsgs, init);
t("delta 数值加减与 /stat_data 兼容", r3.vars.角色状态.继父.好感度 === 12
  && r3.vars.角色状态.母亲.亲密度 === 7 && r3.vars.角色状态.继父.怀疑度 === 4);
t("delta 全部 applied", r3.applied === 4 && r3.skipped === 0);

/* 4. 未知字段 / 未知 op 安全过滤并保留原值 */
const unkMsgs = [
  { mid: "k1", role: "assistant", content: patch([
    { op: "replace", path: "/未知字段/x", value: 1 },
    { op: "bogus", path: "/角色状态/母亲/亲密度", value: 88 },
    { op: "__proto__", path: "/__proto__/polluted", value: true },
    { op: "replace", path: "/角色状态/母亲/亲密度", value: 33 }
  ]) }
];
const r4 = V.replay("run1", "母亲", unkMsgs, init);
t("未知字段/未知op/原型污染被跳过", r4.vars.角色状态.母亲.亲密度 === 33
  && r4.vars.未知字段 === undefined && r4.vars.polluted === undefined
  && !({}.polluted));
t("跳过项进 skippedOps 与 errors", r4.applied === 1 && r4.skipped === 3
  && r4.skippedOps.some(x => x.reason === "unknown-field")
  && r4.errors.length >= 2);

/* 5. pause（消息属性与内容 writingScope）硬阻断本轮写入 */
const pauseMsgs = [
  { mid: "p0", role: "assistant", content: patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 30 }]) },
  { mid: "p1", role: "assistant", writingScope: "pause", content: patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 99 }]) },
  { mid: "p2", role: "assistant", content: "<writingScope>pause</writingScope>" + patch([{ op: "delta", path: "/角色状态/继父/好感度", value: 50 }]) },
  { mid: "p3", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/继父/好感度", value: 1 }]) }
];
const r5 = V.replay("run1", "母亲", pauseMsgs, init);
t("pause 轮硬阻断不写入", r5.vars.角色状态.母亲.亲密度 === 30 && r5.vars.角色状态.继父.好感度 === 11);
t("pause 步仍留快照并标 paused/skipped", r5.steps[1].paused === true && r5.steps[1].applied === 0
  && r5.steps[1].skipped === 1 && r5.steps[1].snapshot.角色状态.母亲.亲密度 === 30
  && r5.steps[2].paused === true);
t("pause 后后续轮正常继续", r5.steps.length === 4 && r5.applied === 2 && r5.skipped >= 2);

/* 6. 多块 / 单块多 JSONPatch / 坏 JSON 容错继续 */
const multiMsgs = [
  { mid: "m1", role: "assistant", content:
      "正文" + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 15 }])
      + "中间<UpdateVariable><JSONPatch>" + JSON.stringify([{ op: "delta", path: "/角色状态/继父/怀疑度", value: 2 }])
      + "</JSONPatch><JSONPatch>" + JSON.stringify([{ op: "add", path: "/角色状态/继父/好感度", value: 77 }])
      + "</JSONPatch></UpdateVariable>"
      + "<update>变量</update>" },
  { mid: "m2", role: "assistant", content:
      "<UpdateVariable><JSONPatch>[{bad json</JSONPatch></UpdateVariable>"
      + patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 16 }]) }
];
const r6 = V.replay("run1", "母亲", multiMsgs, init);
t("多块与单块多 JSONPatch 都生效", r6.steps[0].applied === 3
  && r6.vars.角色状态.母亲.亲密度 === 16
  && r6.vars.角色状态.继父.怀疑度 === 2 && r6.vars.角色状态.继父.好感度 === 77);
t("坏 JSON 记录 skipped 且后续块仍应用", r6.steps[1].applied === 1 && r6.steps[1].skipped >= 1
  && r6.steps[1].errors.length >= 1 && r6.vars.角色状态.母亲.亲密度 === 16);
t("坏 JSON 总数进 skipped", r6.skipped >= 1 && r6.applied === 4);

/* 7. 编辑中部消息后重算：第 1 轮补丁改后第 3 轮值正确 */
const editMsgs = [
  { mid: "a1", role: "assistant", content: patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 10 }]) },
  { mid: "a2", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 5 }]) },
  { mid: "a3", role: "assistant", content: patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 5 }]) }
];
const r7a = V.replay("run1", "母亲", editMsgs, init);
editMsgs[0] = { mid: "a1", role: "assistant", content: patch([{ op: "replace", path: "/角色状态/母亲/亲密度", value: 50 }]) };
const r7b = V.replay("run1", "母亲", editMsgs, init);
t("编辑第 1 轮补丁后重放第 3 轮值正确", r7a.vars.角色状态.母亲.亲密度 === 20
  && r7b.vars.角色状态.母亲.亲密度 === 60
  && r7b.steps[2].snapshot.角色状态.母亲.亲密度 === 60);

/* 8. applyReply 兼容 + delta 也可通过 applyReply 落盘 */
const scope = V.scopeKey("compat", "阿茶");
V.save(scope, { 角色状态: { 好感: 10 } });
const ar = V.applyReply(patch([{ op: "delta", path: "/角色状态/好感", value: 4 }]), { runId: "compat", name: "阿茶" });
t("applyReply 保持兼容并支持 delta", ar.changed === true && ar.applied === 1
  && V.load(scope).角色状态.好感 === 14);

/* 9. 候选消息按 ci 取当前 content 且空输入不崩 */
const r9 = V.replay("run1", "母亲", [{ mid: "c1", role: "assistant", candidates: [patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 1 }]),
  patch([{ op: "delta", path: "/角色状态/母亲/亲密度", value: 7 }])], ci: 1 }], init);
t("候选消息按 ci 读取当前内容", r9.vars.角色状态.母亲.亲密度 === 12);
const r10 = V.replay("run1", "母亲", null, null);
t("空/坏输入安全返回", r10.steps.length === 0 && r10.applied === 0 && r10.skipped === 0
  && r10.vars && typeof r10.vars === "object");

console.log(`vars_replay: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
