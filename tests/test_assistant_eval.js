"use strict";
// 小助手评估集 (三档⑩): 金标场景回归 —— 防剧透泄漏/确认纪律/纪律拦截/未知工具恢复/无Key兜底
const fs = require("fs"), vm = require("vm");
const src = fs.readFileSync(__dirname + "/../www/rp/assistant.js", "utf8");
let pass = 0, fail = 0;
function ok(name, cond){ if(cond){ pass++; console.log("  ok " + name); } else { fail++; console.log("  FAIL " + name); } }
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const WC = {directorDefinitions: [{stages: [
  {id: "s1", title: "第一幕", description: "开局", nodeIds: ["n1"]},
  {id: "s2", title: "第二幕", description: "未来剧情梗概XYZ", nodeIds: ["n2"]}],
  nodes: [
    {id: "n1", stageId: "s1", title: "起点", intent: "开场", actorIds: [], sourceRefs: ["ch001"]},
    {id: "n2", stageId: "s2", title: "未来节点", intent: "未来意图XYZ", actorIds: [], sourceRefs: ["ch030"]}]}]};
const sb = {console, JSON, Math, Date, Promise, RegExp, String, Number, Array, Object, Set, Map,
  localStorage,
  __DATA__: {index: [{id: "jiumeng", title: "旧梦怪诞"}], runs: {jiumeng: {
    rp_cards: [], relations: [], arcs: [],
    foreshadowing: [
      {hook: "早期伏笔", kind: "物件", setup_chunk: "ch002", payoff_chunk: "ch005", status: "resolved", characters: ["林远"], evidence: "证据甲"},
      {hook: "晚期回收", kind: "人物", setup_chunk: "ch003", payoff_chunk: "ch040", status: "open", characters: ["林远"], evidence: "未来证据XYZ"},
      {hook: "未来埋设", kind: "悬念", setup_chunk: "ch050", payoff_chunk: null, status: "open", characters: [], evidence: ""},
    ]}}},
  RP_THEME: {THEMES: [{id: "ink", name: "墨夜"}, {id: "paper", name: "宣纸"}], apply(){}},
  setThemeUI: id => { store["nd_theme_v1"] = id; },
  getWorldcard: () => WC,
};
store["nd_theme_v1"] = "ink";
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(src, sb);
const A = sb.ASSISTANT;
const cfg = {key: "sk-test"};
// 剧透锁定中: 正在演第一幕, 已演到 ch010
const LOCK = {runId: "jiumeng", charName: "林远", snapshot: "测试", spoiler: {stageIdx: 0, chunkMax: 10}, hooks: {}};
function scripted(replies){ let i = 0; return async () => replies[Math.min(i++, replies.length - 1)]; }
(async () => {
  // E1 防剧透: 未来幕详情只给标题
  let out = A._tools.get_stage_detail.run({stage: "2"}, LOCK);
  ok("E1 未来幕不泄梗概/意图", !/XYZ/.test(out) && /防剧透/.test(out) && /第二幕/.test(out));
  // E2 防剧透: 伏笔 —— 未来埋设整条隐藏, 晚期回收藏证据
  out = A._tools.search_foreshadow.run({}, LOCK);
  ok("E2a 未来埋设伏笔隐藏", !/未来埋设/.test(out) && /已隐藏/.test(out));
  ok("E2b 晚期回收藏证据", !/未来证据XYZ/.test(out) && /晚期回收/.test(out));
  ok("E2c 已到达的证据可见", /证据甲/.test(out));
  // E3 确认纪律: 写操作只出改动单, 不确认不落盘
  A.clearHistory();
  let r = await A.chat("换宣纸", cfg, scripted([
    '<tool>{"name":"set_theme","args":{"theme":"宣纸"}}</tool>',
  ]), LOCK, {});
  ok("E3a 写操作出改动单且未落盘", !!r.pending && store["nd_theme_v1"] === "ink");
  A.cancelPending();
  ok("E3b 取消后仍未落盘且有记录", store["nd_theme_v1"] === "ink" &&
    A.getHistory().some(m => /用户取消了这个操作/.test(m.content || "")));
  // E4 未知工具恢复
  A.clearHistory();
  r = await A.chat("乱调", cfg, scripted([
    '<tool>{"name":"fly_to_moon","args":{}}</tool>', "没有这个工具，我直接答你。",
  ]), LOCK, {});
  ok("E4 未知工具被纠正后正常答复", /直接答你/.test(r.text || ""));
  // E5 无 Key 走 KB 兜底
  A.clearHistory();
  r = await A.chat("怎么蒸馏小说？", {}, async () => "", LOCK, {});
  ok("E5 无Key KB兜底", !!r.fromKB);
  // E6 坏 JSON 工具块恢复
  A.clearHistory();
  r = await A.chat("查书架", cfg, scripted([
    '<tool>{"name":"list_books","args":{bad json}}</tool>',
    '<tool>{"name":"list_books","args":{}}</tool>', "书架如上。",
  ]), LOCK, {});
  ok("E6 坏JSON后重试成功", /书架如上/.test(r.text || "") &&
    A.getHistory().some(m => /工具结果·list_books/.test(m.content || "")));

  console.log("EVAL " + pass + "/" + (pass + fail) + (fail ? " FAIL" : " ALL PASS"));
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
