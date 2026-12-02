"use strict";
// 三档: 自定义幕 goal/entry 进合并数据 / 导出导入往返 / 导入撤销 (vm)
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let fails = 0;
function ok(name, cond){ if(cond) console.log("  ok " + name); else { fails++; console.log("  FAIL " + name); } }
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const WC = {name: "旧梦怪诞", directorDefinitions: [{title: "t", stages: [
  {id: "s1", title: "第一幕", description: "d1", nodeIds: ["n1"]}],
  nodes: [{id: "n1", stageId: "s1", title: "节点一", intent: "i1", actorIds: [], sourceRefs: ["ch001"]}]}]};
const sb = {console, JSON, Math, Date, Promise, RegExp, String, Number, Array, Object, Set, Map,
  localStorage, __DATA__: {index: [{id: "jiumeng", title: "旧梦怪诞"}, {id: "other", title: "另一本"}], runs: {}}};
sb.window = sb; sb.globalThis = sb;
vm.createContext(sb);
vm.runInContext(fs.readFileSync(WWW + "/rp/wcoverride.js", "utf8"), sb);
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), sb);
vm.runInContext("getWorldcard = function(id){ return RP_WCOVERRIDE.merged(id, __WC); };", sb);
sb.__WC = WC;
const A = sb.ASSISTANT, OV = sb.RP_WCOVERRIDE;
const cfg = {key: "sk-test"};
const CTX = {runId: "jiumeng", snapshot: "测试", hooks: {}};
function scripted(replies){ let i = 0; return async () => replies[Math.min(i++, replies.length - 1)]; }
(async () => {
  // 1) 建带 goal/entry 的幕 → 合并数据带字段
  let r = await A.chat("建一幕", cfg, scripted([
    '<tool>{"name":"list_custom_stages","args":{}}</tool>',
    '<tool>{"name":"add_stage","args":{"title":"夜探圆坑","description":"夜里去看圆坑","goal":"确认圆坑的来历","entry":"拿到老杨头家的钥匙后","nodes":[{"title":"出发","intent":"林远夜里出门","actors":["林远"]}]}}</tool>',
  ]), CTX, {});
  ok("建幕进改动单", !!r.pending);
  r = await A.execPending(cfg, scripted(["建好了。"]), CTX, {});
  const m = OV.merged("jiumeng", WC);
  const st = m.directorDefinitions[0].stages.find(x => x.title === "夜探圆坑");
  ok("合并幕带 goal/entry", !!st && st.goal === "确认圆坑的来历" && st.entry === "拿到老杨头家的钥匙后");

  // 2) 导出 → 导入另一本 → 幂等
  r = await A.chat("导出", cfg, scripted([
    '<tool>{"name":"export_custom_stages","args":{}}</tool>', "导出如上。",
  ]), CTX, {});
  const hist = A.getHistory().map(x => x.content || "").join("\n");
  const mJson = hist.match(/\{"addedStages":\[[\s\S]*?\]\}/);
  ok("导出含 JSON", !!mJson);
  const CTX2 = {runId: "other", snapshot: "测试", hooks: {}};
  A.clearHistory();
  r = await A.chat("导入", cfg, scripted([
    '<tool>{"name":"list_custom_stages","args":{"runId":"other"}}</tool>',
    '<tool>{"name":"import_custom_stages","args":{"runId":"other","json":' + JSON.stringify(mJson[0]) + '}}</tool>',
  ]), CTX2, {});
  ok("导入进改动单", !!r.pending);
  r = await A.execPending(cfg, scripted(["导入好了。"]), CTX2, {});
  const ov2 = OV.load("other");
  ok("另一本有了自建幕", ov2.addedStages.length === 1 && ov2.addedNodes.length === 1);
  // 再导一次 → 没有新增
  const out2 = A._tools.import_custom_stages.run({runId: "other", json: mJson[0]}, CTX2);
  ok("重复导入幂等", /没有新增/.test(out2));
  // 撤销第一次导入的执行? 撤销栈顶是导入 → undo 后 other 清空
  A.undoLast();
  ok("导入可撤销", OV.load("other").addedStages.length === 0);

  console.log(fails ? ("TIER3 FAIL x" + fails) : "TIER3 ALL PASS");
  process.exit(fails ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
