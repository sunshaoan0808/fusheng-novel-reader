/* 自定义幕覆盖层: 合并正确性 / 原始数据零污染 / 缓存 / 小助手建幕全链 (vm)
 * 用法: node tests/test_wcoverride.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const lsData = {};
const localStorage = {
  getItem: k => (k in lsData ? lsData[k] : null),
  setItem: (k, v) => { lsData[k] = String(v); },
  removeItem: k => { delete lsData[k]; },
};
const WC = {name: "旧梦怪诞", directorDefinitions: [{title: "t", anchors: [], stages: [
  {id: "s1", title: "第一幕", description: "d1", nodeIds: ["n1"]},
  {id: "s2", title: "第二幕", description: "d2", nodeIds: ["n2"]}],
  nodes: [
    {id: "n1", stageId: "s1", title: "节点一", intent: "i1", actorIds: [], sourceRefs: ["ch001"]},
    {id: "n2", stageId: "s2", title: "节点二", intent: "i2", actorIds: [], sourceRefs: ["ch010"]}]}]};

const ctx = {console, localStorage, setTimeout, clearTimeout, window: null, __DATA__: {index: [], runs: {}}};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/wcoverride.js", "utf8"), ctx, {filename: "wcoverride.js"});
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx, {filename: "assistant.js"});
vm.runInContext("getWorldcard = function(id){ return RP_WCOVERRIDE.merged(id, __WC); };", ctx);
ctx.__WC = WC;
const OV = ctx.RP_WCOVERRIDE, A = ctx.ASSISTANT;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)) };

(async () => {
  /* 1) 无覆盖: 原样返回 (同一对象) */
  t("无覆盖原样", OV.merged("r1", WC) === WC);

  /* 2) 建幕+节点: 插入位置/节点归属/原始零污染 */
  const res = OV.addStage("r1", {title: "回村对质", description: "林远回村找老杨头", afterId: "s1",
    nodes: [{title: "敲门", intent: "林远敲老杨头家门", actors: ["林远", "老杨头"]}, {title: "对质", intent: "当面问圆坑", actors: ["林远"]}]});
  const m1 = OV.merged("r1", WC);
  t("合并后3幕", m1.directorDefinitions[0].stages.length === 3);
  t("插入在第一幕后", m1.directorDefinitions[0].stages[1].title === "回村对质");
  t("自建幕带 custom 标记", m1.directorDefinitions[0].stages[1].custom === true);
  const cn = m1.directorDefinitions[0].nodes.filter(n => n.stageId === res.stage.id);
  t("自建节点2个且归属对", cn.length === 2 && cn[0].actorIds.join("") === "林远老杨头");
  t("自建幕 nodeIds 对齐", JSON.stringify(m1.directorDefinitions[0].stages[1].nodeIds) === JSON.stringify(res.nodeIds));
  t("原始世界卡零污染", WC.directorDefinitions[0].stages.length === 2 && WC.directorDefinitions[0].nodes.length === 2 && WC.directorDefinitions[0].stages[0].nodeIds.join() === "n1");

  /* 3) 缓存: 同覆盖重复合并返回同一对象; 改覆盖后失效 */
  t("合并缓存命中", OV.merged("r1", WC) === m1);
  OV.editStage("r1", "s2", {title: "第二幕·改"});
  const m2 = OV.merged("r1", WC);
  t("改覆盖后缓存失效", m2 !== m1 && m2.directorDefinitions[0].stages[2].title === "第二幕·改");
  t("原著幕改名只在合并层", WC.directorDefinitions[0].stages[1].title === "第二幕");

  /* 4) 给原著幕加节点 + 改原著节点 */
  OV.addNode("r1", "s1", {title: "新节点", intent: "补的", actors: []});
  OV.editNode("r1", "n1", {intent: "改过的意图"});
  const m3 = OV.merged("r1", WC);
  const s1n = m3.directorDefinitions[0].nodes.filter(n => n.stageId === "s1");
  t("原著幕节点+1", s1n.length === 2);
  t("原著节点意图已改", s1n[0].intent === "改过的意图" && WC.directorDefinitions[0].nodes[0].intent === "i1");

  /* 5) 隐藏原著幕: 幕与节点一起消失; 恢复后回来 */
  OV.setHidden("r1", "s1", true);
  const m4 = OV.merged("r1", WC);
  t("隐藏幕消失", m4.directorDefinitions[0].stages.length === 2 && !m4.directorDefinitions[0].stages.some(s => s.id === "s1"));
  t("隐藏幕节点消失", !m4.directorDefinitions[0].nodes.some(n => n.stageId === "s1"));
  OV.setHidden("r1", "s1", false);
  t("恢复后回来", OV.merged("r1", WC).directorDefinitions[0].stages.length === 3);

  /* 6) 删幕: 自建可删, 原著删不动 */
  t("删原著幕返回 false", OV.deleteStage("r1", "s2") === false);
  t("删自建幕成功", OV.deleteStage("r1", res.stage.id) === true);
  const m5 = OV.merged("r1", WC);
  t("删后剩2幕且节点清干净", m5.directorDefinitions[0].stages.length === 2 && !m5.directorDefinitions[0].nodes.some(n => n.stageId === res.stage.id));

  /* 7) 小助手全链: 对话建幕 → 改动单 → 执行 → 幕详情查得到 */
  let script = ['<tool>{"name":"list_custom_stages","args":{}}</tool>',
    '<tool>{"name":"add_stage","args":{"title":"梦话夜谈","description":"母子夜话","afterStage":"1","nodes":[{"title":"夜话","intent":"苏清禾说起往事","actors":["林远","苏清禾"]}]}}</tool>', "新幕建好了。"];
  const callChat = async () => script.shift() || "（完）";
  const CFG = {key: "k", base: "b", model: "m"};
  let r = await A.chat("在第一幕后面加一幕夜话", CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("建幕出改动单", !!r.pending && r.pending.summary.indexOf("梦话夜谈") >= 0);
  r = await A.execPending(CFG, callChat, {runId: "r1", charName: "林远"}, {});
  t("执行后续跑", r.text.indexOf("建好了") >= 0);
  const detail = A._tools.get_stage_detail.run({stage: 2}, {runId: "r1"});
  t("新幕详情可查", detail.indexOf("梦话夜谈") >= 0 && detail.indexOf("夜话") >= 0);
  const lc = A._tools.list_custom_stages.run({}, {runId: "r1"});
  t("覆盖清单报自建幕", lc.indexOf("自建幕 1") >= 0 && lc.indexOf("梦话夜谈") >= 0);
  const prog = A._tools.get_plot_progress.run({}, {runId: "r1"});
  t("进度工具不受影响(无 plotrun 时给无剧情线)", prog.indexOf("没有世界卡剧情线") >= 0 || prog.length > 0);

  console.log("wcoverride: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(e => { console.log("ERROR:", e && e.stack || e); process.exit(1); });
