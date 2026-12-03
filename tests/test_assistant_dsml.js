/* 小助手工具协议健壮性（2026-12-04 真机实报）: DSML 原生调用 / 字面换行 JSON /
 * 截断工具块——能认的要真执行落盘，认不出的绝不把原始标记漏给用户。
 * 用法: node tests/test_assistant_dsml.js */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const lsData = {};
const localStorage = {
  getItem: k => (k in lsData ? lsData[k] : null),
  setItem: (k, v) => { lsData[k] = String(v); },
  removeItem: k => { delete lsData[k]; },
};
let rpCfg = {directorStyle: "slowburn"};
const DATA = {
  index: [{run_id: "r1", novel: "水浒传", characters: ["林冲"], has_worldcard: true}],
  runs: {r1: {run_id: "r1", novel: "水浒传", n_chunks: 3, characters: ["林冲"],
    worldbook: [], relations: [], arcs: [], outline_md: "# 大纲", openings: {}, foreshadowing: []}},
};
const WC = {directorDefinitions: [{title: "t", anchors: [], stages: [
  {id: "s1", title: "第一幕", description: "梗概", nodeIds: ["n1"], opening: {text: "开场"}}],
  nodes: [{id: "n1", stageId: "s1", title: "节点一", intent: "x", actorIds: ["林冲"], sourceRefs: ["ch001"]}]}]};
const ctx = {
  console, localStorage, setTimeout, clearTimeout, window: null,
  __DATA__: DATA,
  getWorldcard: () => WC,
  getRpCfg: () => rpCfg, saveRpCfg: c => { rpCfg = c; },
  getLore: () => [], saveLore: () => {},
  RP: {findCard: () => null},
  RP_PLOTRUN: {listStages: () => [{id: "s1", title: "第一幕", total: 1, done: 0, resumable: false, finished: false}],
    load: () => null, nodeById: () => null, completeNode: () => {},
    progress: () => ({done: 0, total: 1}), stageBrief: () => ({})},
  RP_DIRECTOR: {STYLES: {slowburn: {name: "慢热"}}},
  RP_WIRING: {favorOf: () => 0},
  RP_WRITER: {CARD_FIELDS: [], findCustom: () => null, quickFinish: n => n, getCustomChars: () => [], saveCustomChars: () => {}},
  AGENT_PUSHSTORY: {arm: () => {}},
  RP_ORIG: {availFor: () => null, ensure: async () => null},
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/plotplan.js", "utf8"), ctx, {filename: "plotplan.js"});
vm.runInContext(fs.readFileSync(WWW + "/rp/assistant.js", "utf8"), ctx, {filename: "assistant.js"});
const A = ctx.ASSISTANT;
const CFG = {key: "sk-test", base: "https://llm.test/v1", model: "m"};
const CCTX = {runId: "r1", charName: "林冲", chatId: "chat_r1_林冲"};
const LEAK = /<tool>|DSML|<\/?[|｜]/;

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
let script = [];
const callChat = async () => script.shift() || "（脚本用完）";
const READ1 = '<tool>{"name":"get_plot_progress","args":{}}</tool>';

async function run(replies){
  A.clearHistory();
  delete lsData["nd_plotplan_v1"];
  script = [READ1].concat(replies);
  return A.chat("就按推荐的来，把规则钉进剧情计划", CFG, callChat, CCTX, {});
}
async function confirm(){
  script = ["已经钉好了，之后每轮都会照这个走。"];
  return A.execPending(CFG, callChat, CCTX, {});
}
function savedPlan(){
  try{ const o = JSON.parse(lsData["nd_plotplan_v1"] || "{}"); return (o["chat_r1_林冲"] || {}).text || ""; }catch(e){ return ""; }
}

(async () => {
  /* 1) 纯 DSML invoke: 识别 -> 改动单 -> 确认 -> 真落盘 */
  const DSML = "明白，就先按推荐的那条来。\n" +
    "<｜DSML｜function_calls>\n<｜DSML｜invoke name=\"set_plot_plan\">\n" +
    "<｜DSML｜parameter name=\"text\" string=\"true\">林冲遇高俅只瞪眼按刀，一个字不提招安。</｜DSML｜parameter>\n" +
    "</｜DSML｜invoke>\n</｜DSML｜function_calls>";
  let r = await run([DSML]);
  t("DSML出改动单", !!r.pending);
  t("DSML正文无标记", !LEAK.test(r.text || ""));
  await confirm();
  t("DSML确认后落盘", savedPlan().indexOf("不提招安") >= 0);

  /* 2) DSML 调只读工具: 同一路执行并回喂 */
  A.clearHistory();
  script = ["<｜DSML｜invoke name=\"get_plot_progress\"><｜DSML｜parameter name=\"dummy\" string=\"true\">x</｜DSML｜parameter></｜DSML｜invoke>",
    "你现在在第一幕。"];
  r = await A.chat("我演到哪了？", CFG, callChat, CCTX, {});
  t("DSML只读工具可执行", (r.text || "").indexOf("第一幕") >= 0 && !LEAK.test(r.text || ""));

  /* 3) 字面换行 JSON + DSML 残片（实录形态）: 宽容解析救回 */
  const MIX = "明白，就先按推荐的那条来。\n" +
    "<tool>{\"name\":\"set_plot_plan\",\"args\":{\"text\":\"第一条：林冲遇高俅只瞪眼。\n第二条：绝不提招安。\"}}</tool>\n" +
    "</｜DSML｜ parameter>\n</｜DSML｜ invoke>\n</｜DSML｜ calls>";
  r = await run([MIX]);
  t("混排坏JSON出改动单", !!r.pending);
  t("混排正文无标记", !LEAK.test(r.text || ""));
  await confirm();
  t("混排落盘含两条", savedPlan().indexOf("第一条") >= 0 && savedPlan().indexOf("第二条") >= 0);

  /* 4) 截断工具块: 不漏字, 引擎纠正后续跑, 给正常答复 */
  r = await run(["好的，我这就钉住。\n<tool>{\"name\":\"set_plot_plan\",\"args\":{\"text\":\"林冲遇高",
    "刚才格式出了问题，我重新说：计划还没钉上，你确认一下内容我再钉。"]);
  t("截断不漏标记", !LEAK.test(r.text || ""));
  t("截断后续跑给答复", (r.text || "").indexOf("重新说") >= 0);
  t("截断不误落盘", savedPlan() === "");

  /* 5) 两轮孤儿 DSML 碎片: 明确状态, 无标记 */
  A.clearHistory();
  const FRAG = "</｜DSML｜ parameter>\n</｜DSML｜ invoke>\n</｜DSML｜ calls>";
  script = [FRAG, FRAG];
  r = await A.chat("好了没", CFG, callChat, CCTX, {});
  t("孤儿碎片给明确状态", (r.text || "").indexOf("没能完成") >= 0);
  t("孤儿碎片无标记", !LEAK.test(r.text || ""));

  /* 6) 历史回放不漏 */
  const dh = A.displayHistory().map(x => x.text).join("\n");
  t("displayHistory无标记", !LEAK.test(dh));

  console.log("assistant_dsml: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})();
