"use strict";
/* P0-15 回归（先红后绿）：小助手确认卡必须绑定 pendingAction 身份。
 * - 每次写操作提案带唯一 id 与上下文快照；
 * - 旧卡 actionId 不能执行新提案（含 double 二次确认标记）；
 * - 取消旧卡不影响新待办；切换会话/上下文后旧卡拒绝执行；
 * - 正确 actionId 才执行，double 只对同一 actionId 生效。
 * 运行：node tests/test_asst_pending_bind.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const SRC = fs.readFileSync(WWW + "/rp/assistant.js", "utf8");
let pass = 0, fail = 0;
const t = (n, c, extra) => { c ? pass++ : (fail++, console.log("FAIL:", n + (extra !== undefined ? " " + JSON.stringify(extra) : ""))); };

const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
let rpCfg = { directorStyle: "a" };
const sb = {
  console, localStorage, setTimeout, clearTimeout,
  Date, Math, JSON, RegExp, Object, Array, String, Number, Boolean, Promise, Map, Set, Error,
  parseInt, parseFloat,
  __DATA__: { index: [{ run_id: "r1", novel: "测试书" }], runs: { r1: { run_id: "r1", novel: "测试书" } } },
  getRpCfg: () => rpCfg,
  saveRpCfg: c => { rpCfg = c; },
  RP_DIRECTOR: { STYLES: { a: { name: "甲" }, b: { name: "乙" }, c: { name: "丙" } } },
};
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(SRC, sb, { filename: "assistant.js" });
const A = sb.ASSISTANT;
const CFG = { key: "sk-test", base: "https://llm.test/v1", model: "m" };
const CTX = { runId: "r1", charName: "林远", chatId: "chat_r1_林远", snapshot: "测试上下文" };
function scripted(replies) {
  let i = 0;
  return async () => replies[Math.min(i++, replies.length - 1)];
}
const styleCall = style => '<tool>{"name":"director_set_style","args":{"style":"' + style + '"}}</tool>';

(async () => {
  A.clearHistory();
  /* 提案 A，再提案 B（覆盖 pendingAction）*/
  let rA = await A.chat("切乙", CFG, scripted([styleCall("b")]), CTX, {});
  const idA = rA.pending && rA.pending.id;
  t("提案 A 带唯一 id", typeof idA === "string" && idA.length > 0);
  t("提案 A 带上下文快照", !!rA.pending.ctx && rA.pending.ctx.runId === "r1" && rA.pending.ctx.chatId === "chat_r1_林远");
  let rB = await A.chat("切丙", CFG, scripted([styleCall("c")]), CTX, {});
  const idB = rB.pending && rB.pending.id;
  t("提案 B 与 A id 不同", typeof idB === "string" && idB !== idA);
  t("pendingAction 当前为 B", A._pending() && A._pending().id === idB && A._pending().name === "director_set_style");

  /* 旧卡 A 不能执行 B（即使带 double 标记）*/
  let res = await A.execPending(CFG, scripted(["不应汇报"]), CTX, {}, { actionId: idA, double: true });
  t("旧卡 actionId 被拒绝", !!res && res.stale === true);
  t("旧卡不执行新动作", rpCfg.directorStyle === "a");
  t("拒绝后 B 仍在待办", A._pending() && A._pending().id === idB);

  /* 取消旧卡 A 不影响 B */
  const cancelRet = A.cancelPending(idA);
  t("取消旧卡返回失败", cancelRet === false);
  t("取消旧卡后 B 仍在", A.hasPending() && A._pending().id === idB);

  /* double 只对同一 actionId 生效 */
  A._pending().confirm = "double";
  res = await A.execPending(CFG, scripted(["不应汇报"]), CTX, {}, { actionId: idA, double: true });
  t("旧卡带 double 仍被拒绝", !!res && res.stale === true && rpCfg.directorStyle === "a");
  res = await A.execPending(CFG, scripted(["不应汇报"]), CTX, {}, { actionId: idB });
  t("正确 id 未带 double 保留待办", !!res && res.pendingKept === 1 && rpCfg.directorStyle === "a" && A._pending() && A._pending().id === idB);

  /* 切换书/聊天上下文后旧卡不能执行 */
  const otherCtx = Object.assign({}, CTX, { runId: "r2", chatId: "chat_r2" });
  res = await A.execPending(CFG, scripted(["不应汇报"]), otherCtx, {}, { actionId: idB, double: true });
  t("跨上下文旧卡被拒绝", !!res && res.stale === true && rpCfg.directorStyle === "a" && A._pending() && A._pending().id === idB);

  /* 切会话后旧卡不能执行 */
  A.newSession("旁聊");
  res = await A.execPending(CFG, scripted(["不应汇报"]), CTX, {}, { actionId: idB, double: true });
  t("切会话后旧卡被拒绝", !!res && res.stale === true && rpCfg.directorStyle === "a");

  /* 回到原会话重新提案，正确 id + double 才执行 */
  A.clearHistory();
  rB = await A.chat("切丙", CFG, scripted([styleCall("c")]), CTX, {});
  const idC = rB.pending && rB.pending.id;
  A._pending().confirm = "double";
  res = await A.execPending(CFG, scripted(["切好了。"]), CTX, {}, { actionId: idC, double: true });
  t("正确 actionId + double 成功执行", rpCfg.directorStyle === "c" && /切好了/.test(res.text || ""));
  t("执行后待办清空", !A.hasPending());

  /* UI 接线：确认卡把自身 p.id 传给执行/取消（静态核验防止回退） */
  const uiSrc = fs.readFileSync(WWW + "/js/app_chat_settings.js", "utf8");
  t("确认卡执行传 actionId", /asstExecPending\(d, doubleOk, p\.id\)/.test(uiSrc) && /actionId:\s*actionId/.test(uiSrc));
  t("确认卡取消传 p.id", /cancelPending\(p\.id\)/.test(uiSrc));

  /* 无 actionId 的既有内部调用仍兼容（老测试/脚本）*/
  A.clearHistory();
  rA = await A.chat("切乙", CFG, scripted([styleCall("b")]), CTX, {});
  res = await A.execPending(CFG, scripted(["好了。"]), CTX, {});
  t("无 actionId 旧调用兼容", rpCfg.directorStyle === "b");

  console.log(fail ? ("PENDING_BIND FAIL x" + fail) : "PENDING_BIND ALL PASS (" + pass + ")");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
