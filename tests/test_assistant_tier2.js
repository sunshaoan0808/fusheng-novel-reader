"use strict";
// 二档补强: 可见计划/多工具块批处理/原生FC路径/长期记忆/上下文视图 (vm)
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const src = fs.readFileSync(__dirname + "/../www/rp/assistant.js", "utf8");
let fails = 0;
function ok(name, cond){ if(cond) console.log("  ok " + name); else { fails++; console.log("  FAIL " + name); } }
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const sb = {
  console, JSON, Math, Date, Promise, RegExp, String, Number, Array, Object, Set, Map,
  localStorage,
  __DATA__: {index: [{id: "jiumeng", title: "旧梦怪诞"}], runs: {jiumeng: {rp_cards: [], relations: [], arcs: []}}},
};
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(src, sb);
const A = sb.ASSISTANT;
const cfg = {key: "sk-test"};
const CTX = {runId: "jiumeng", charName: "林远", snapshot: "测试上下文", hooks: {}};
function scripted(replies){
  let i = 0; const f = async (c, msgs) => { f.lastMsgs = msgs; return replies[Math.min(i++, replies.length - 1)]; };
  return f;
}
(async () => {
  // 1) 计划: make_plan → plan_update → 状态落盘 + 系统提示带计划
  A.clearHistory(); A.clearPlan();
  const planEvents = [];
  let r = await A.chat("帮我巡检这本书", cfg, scripted([
    '<tool>{"name":"make_plan","args":{"steps":["查进度","查伏笔","给结论"]}}</tool>' +
    '<tool>{"name":"plan_update","args":{"index":1,"status":"doing"}}</tool>',
    "计划推进中。",
  ]), CTX, {onPlan: p => planEvents.push(p)});
  ok("计划已建且回调", planEvents.length >= 1 && A.getPlan() && A.getPlan().steps.length === 3);
  ok("同回复多块批处理(plan_update 已生效)", A.getPlan().steps[0].status === "doing");
  r = await A.chat("继续", cfg, scripted([
    '<tool>{"name":"plan_update","args":{"index":1,"status":"done"}}</tool>',
    "第一步完成。",
  ]), CTX, {});
  ok("plan_update 打勾", A.getPlan().steps[0].status === "done");
  const f3 = scripted(["好。"]);
  await A.chat("嗯", cfg, f3, CTX, {});
  ok("系统提示带当前计划", /当前计划/.test(f3.lastMsgs[0].content) && /查伏笔/.test(f3.lastMsgs[0].content));
  // 1b) 回归（2026-12-03 真机同类）：steps 发成字符串不能崩
  A.clearPlan();
  r = await A.chat("列个计划", cfg, scripted([
    '<tool>{"name":"make_plan","args":{"steps":"查进度|给结论"}}</tool>',
    "计划列好了。",
  ]), CTX, {});
  ok("计划 steps 是分隔串也归一", !!A.getPlan() && A.getPlan().steps.length === 2 && A.getPlan().steps[1].text === "给结论");
  A.clearPlan();

  // 2) 多个只读工具一块批处理
  A.clearHistory();
  let rounds = 0;
  const f4 = async () => { rounds++; return rounds === 1
    ? '<tool>{"name":"list_books","args":{}}</tool><tool>{"name":"get_plot_progress","args":{}}</tool>'
    : "查完了。"; };
  r = await A.chat("巡检", cfg, f4, CTX, {});
  ok("两只读工具同轮执行", A.getHistory().some(m => /工具结果·list_books/.test(m.content || "")) &&
     A.getHistory().some(m => /工具结果·get_plot_progress/.test(m.content || "")));
  ok("只用两轮模型调用", rounds === 2);

  // 3) 原生 FC 路径: callChatEx 返回 calls
  A.clearHistory();
  let exCalls = 0;
  const hooks = {callChatEx: async () => {
    exCalls++;
    if(exCalls === 1) return {text: "", calls: [{name: "list_books", args: {}}], native: true};
    return {text: "书架查好了。", calls: [], native: false};
  }};
  r = await A.chat("书架有啥", cfg, async () => { throw new Error("不应走文本通道"); }, CTX, hooks);
  ok("原生FC执行并答复", /书架查好了/.test(r.text || "") && A.getHistory().some(m => /工具结果·list_books/.test(m.content || "")));
  // 原生写调用 → 改动单
  A.clearHistory();
  let ex2 = 0;
  const hooks2 = {callChatEx: async () => { ex2++; return {text: "", calls: [{name: "set_theme", args: {theme: "宣纸"}}], native: true}; }};
  // set_theme 需要 RP_THEME; 这里只验 pending 形成 (执行会在 execPending 才发生)
  sb.RP_THEME = {THEMES: [{id: "paper", name: "宣纸"}], apply(){}};
  r = await A.chat("换主题", cfg, async () => "", CTX, hooks2);
  ok("原生写调用出改动单", !!r.pending && r.pending.name === "set_theme");

  // 4) 长期记忆: 记住 → 系统提示带记忆 → 撤销 → 忘掉
  A.clearHistory();
  r = await A.chat("记住我喜欢慢热文风", cfg, scripted([
    '<tool>{"name":"remember","args":{"text":"用户喜欢慢热文风"}}</tool>',
  ]), CTX, {});
  ok("remember 出改动单", !!r.pending);
  r = await A.execPending(cfg, scripted(["记好了。"]), CTX, {});
  ok("记忆落盘", A.memLoad().indexOf("用户喜欢慢热文风") >= 0);
  const f5 = scripted(["在的。"]);
  await A.chat("在吗", cfg, f5, CTX, {});
  ok("系统提示带长期记忆", /长期记忆/.test(f5.lastMsgs[0].content) && /慢热文风/.test(f5.lastMsgs[0].content));
  A.undoLast();
  ok("撤销记住", A.memLoad().length === 0);

  // 5) 上下文视图
  const view = A.getContextView(CTX).join("\n");
  ok("上下文视图含关键行", /长期记忆：0 条/.test(view) && /可撤销改动/.test(view) && /本会话已查过/.test(view));

  console.log(fails ? ("TIER2 FAIL x" + fails) : "TIER2 ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
