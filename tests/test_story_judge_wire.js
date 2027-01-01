/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-8b RP_STORYJUDGE 接线回归：index/startup 顺序与计数、
 * fatePlanNarrative 在主 LLM 前调用确定性 checkIntent、硬拦截返回确定性 plan
 * 且不调用 LLM、非硬拦截/无 runtime 保持旧路径（纯 Node + 轻量 vm）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本 227 -> 236、startup 源数 145 -> 150（物理脚本仍 82）。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else { fail++; console.log("FAIL:", name, extra ? "— " + extra : ""); }
}
const ROOT = path.join(__dirname, "..");
const read = rel => fs.readFileSync(path.join(ROOT, rel), "utf8");

const indexSrc = read("www/index.html");
const startupSrc = read("www/startup.js");
const plotSrc = read("www/js/app_plotline.js");
const appSrc = read("www/app.js");
const F = require(path.join(ROOT, "www", "rp", "fateline.js"));
const RUNTIME = require(path.join(ROOT, "www", "rp", "storyruntime.js"));
const JUDGE = require(path.join(ROOT, "www", "rp", "storyjudge.js"));
const PILOT = require(path.join(ROOT, "www", "data", "story_pilot_olddebt.js"));

const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];
const physicalHtml = indexSrc.replace(/<!--[\s\S]*?-->/g, "");
const physicalScripts = [...physicalHtml.matchAll(/<script\b[^>]*\bsrc="([^"]+)"/g)].map(m => m[1]);

function extract(src, name){
  const re = new RegExp("(?:async\\s+)?function\\s+" + name + "\\s*\\(");
  const m = src.match(re);
  if(!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index);
  let depth = 0;
  for(let k = j; k < src.length; k++){
    if(src[k] === "{") depth++;
    else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); }
  }
  throw new Error("unbalanced: " + name);
}

/* ---------- index / startup 顺序与计数 ---------- */
t("index 加载 rp/storyjudge.js，位于 rp/storycompiler.js 之后、app_plotline.js 之前",
  scripts.includes("rp/storyjudge.js")
  && scripts.indexOf("rp/storyjudge.js") > scripts.indexOf("rp/storycompiler.js")
  && scripts.indexOf("rp/storyjudge.js") < scripts.indexOf("js/app_plotline.js"),
  "judge=" + scripts.indexOf("rp/storyjudge.js")
    + " compiler=" + scripts.indexOf("rp/storycompiler.js")
    + " plotline=" + scripts.indexOf("js/app_plotline.js"));
t("STARTUP-SOURCES 含 rp/storyjudge.js 且位于 rp/storycompiler.js 之后",
  sources.includes("rp/storyjudge.js")
  && sources.indexOf("rp/storyjudge.js") > sources.indexOf("rp/storycompiler.js"));
t("www/startup.js 含 RP_STORYJUDGE 可见标记与全局导出",
  startupSrc.includes("STARTUP: rp/storyjudge.js")
  && startupSrc.includes("globalThis.RP_STORYJUDGE = api"));
t("index 静态脚本数同步为 236（P1-14 新增 rp/storymap.js + js/app_storymap.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("STARTUP-SOURCES 源数同步为 154（150 -> 154）",
  sources.length === 154, "当前 " + sources.length);
t("物理静态脚本数仍为 82",
  physicalScripts.length === 82, "当前 " + physicalScripts.length);
const appLines = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
t("app.js 行数仍为 2998", appLines === 2998, "当前 " + appLines);

/* ---------- app_plotline 源级接线 ---------- */
const fnSrc = extract(plotSrc, "fatePlanNarrative");
t("fatePlanNarrative 调用签名不变",
  /^async function fatePlanNarrative\(userText, __fline, history, cfg, rcfg\)/.test(fnSrc));
t("fatePlanNarrative 在 RP_NET.complete 之前调用 storyRuntimeContext 与 RP_STORYJUDGE.checkIntent",
  fnSrc.includes("const __srtx = storyRuntimeContext(__fline, rcfg);")
  && fnSrc.includes("RP_STORYJUDGE.checkIntent(__srtx.story, __srtx.open.state, {text: String(userText || \"\")}, {rules: __rules})")
  && fnSrc.indexOf("storyRuntimeContext(__fline, rcfg)") >= 0
  && fnSrc.indexOf("RP_STORYJUDGE.checkIntent(") > fnSrc.indexOf("storyRuntimeContext(__fline, rcfg)")
  && fnSrc.indexOf("RP_NET.complete(") > fnSrc.indexOf("RP_STORYJUDGE.checkIntent("));
t("规则来自 __srtx.story.judge_rules，硬拦截条件为 ok===true 且 hardBlock===true",
  /Array\.isArray\(__srtx\.story\.judge_rules\)/.test(fnSrc)
  && /__verdict && __verdict\.ok === true && __verdict\.hardBlock === true/.test(fnSrc));
t("judge 结果只写 window.__lastFate.judge，硬拦截才写确定性 window.__lastFate.plan",
  fnSrc.includes("window.__lastFate.judge = __verdict;")
  && fnSrc.includes("window.__lastFate.plan = plan;"));
t("接线不硬编码试点 story id 或禁用词",
  !plotSrc.includes(PILOT.story_id)
  && !plotSrc.includes("pilot_forbidden_absences")
  && !plotSrc.includes("去美国")
  && !plotSrc.includes("骑马去美国")
  && !plotSrc.includes("离开本市"));

/* ---------- 轻量 vm 行为：硬拦截 / 非硬拦截 / 无 runtime 旧路径 ---------- */
const lsStore = {};
global.localStorage = {
  getItem(k){ return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem(k, v){ lsStore[k] = String(v); },
  removeItem(k){ delete lsStore[k]; }
};

const fctx = { console, RP_FATELINE: F };
fctx.window = fctx; fctx.globalThis = fctx;
fctx.CHAT = { travId: "judge-wire-sess" };
vm.createContext(fctx);
["parseAutoFix", "parseFatePlan", "fatePlanMessages", "fatePlanNarrative", "storyRuntimeContext"]
  .forEach(function(n){ vm.runInContext(extract(plotSrc, n), fctx); });

const order = [];
let llmCalls = 0;
let llmPlanAction = "LLM-PLAN-ACTION";
fctx.RP_STORYJUDGE = {
  checkIntent(story, state, intent, opts){
    order.push("judge");
    return JUDGE.checkIntent(story, state, intent, opts);
  }
};
fctx.RP_NET = {
  complete: async function(){
    llmCalls++;
    order.push("llm");
    return JSON.stringify({
      intent: {action: llmPlanAction, feasible: true, risk: "medium"},
      decisionLevel: "L1",
      planNote: "模型导演提示",
      alternative: "",
      pauseReason: ""
    });
  }
};

(async () => {
  /* 1) 有 runtime + authoring：硬拦截直接返回确定性 plan，不调用 LLM */
  fctx.__FS_STORY_PILOT_AUTHORING__ = PILOT;
  fctx.RP_STORYRUNTIME = RUNTIME;
  RUNTIME.clearCache();
  const sidHard = "judge-wire-sess-hard";
  const lineHard = F.create(PILOT.story_id, undefined, sidHard);
  const beforeHard = JSON.stringify(lineHard);
  order.length = 0;
  llmCalls = 0;
  fctx.__lastFate = undefined;
  const planHard = await fctx.fatePlanNarrative("我要骑马去美国", lineHard, [],
    {}, { fateLine: true, canonReplay: false });
  t("硬拦截返回确定性 plan（action/feasible/risk/decisionLevel/planNote/alternative/pauseReason）",
    planHard
    && planHard.intent && planHard.intent.action === "我要骑马去美国"
    && planHard.intent.feasible === false && planHard.intent.risk === "high"
    && planHard.decisionLevel === "L3"
    && typeof planHard.planNote === "string" && planHard.planNote.includes("当前章行动必须留在旧账与旧码头线内")
    && planHard.alternative === ""
    && planHard.pauseReason === "forbidden_action",
    JSON.stringify(planHard));
  t("硬拦截不调用 LLM 且 judge 先于 LLM 路径执行",
    llmCalls === 0 && JSON.stringify(order) === JSON.stringify(["judge"]),
    "llmCalls=" + llmCalls + " order=" + JSON.stringify(order));
  t("硬拦截写 window.__lastFate.judge 与确定性 plan，不改 fate line",
    fctx.__lastFate && fctx.__lastFate.judge && fctx.__lastFate.judge.hardBlock === true
    && fctx.__lastFate.plan && fctx.__lastFate.plan.intent.feasible === false
    && fctx.__lastFate.plan.pauseReason === "forbidden_action"
    && JSON.stringify(lineHard) === beforeHard);
  const stateBeforeSecond = JSON.stringify(RUNTIME.getState(sidHard));
  const planHard2 = await fctx.fatePlanNarrative("离开本市", lineHard, [],
    {}, { fateLine: true, canonReplay: false });
  t("硬拦截不改 state，且禁用词命中仍走确定性裁决",
    planHard2 && planHard2.intent.feasible === false
    && planHard2.pauseReason === "forbidden_action"
    && JSON.stringify(RUNTIME.getState(sidHard)) === stateBeforeSecond);

  /* 2) 非硬拦截（ok/hardBlock:false）继续原 LLM 调用，judge 不写进 plan */
  const sidSoft = "judge-wire-sess-soft";
  const lineSoft = F.create(PILOT.story_id, undefined, sidSoft);
  const beforeSoft = JSON.stringify(lineSoft);
  order.length = 0;
  llmCalls = 0;
  llmPlanAction = "LLM-PLAN-ACTION-SOFT";
  fctx.__lastFate = undefined;
  const planSoft = await fctx.fatePlanNarrative("我去老季铺子验纸", lineSoft, [],
    {}, { fateLine: true, canonReplay: false });
  t("非硬拦截继续调用 LLM 且 judge 在 LLM 之前",
    llmCalls === 1 && JSON.stringify(order) === JSON.stringify(["judge", "llm"]),
    "llmCalls=" + llmCalls + " order=" + JSON.stringify(order));
  t("非硬拦截时 judge 仅写调试字段，__lastFate.plan 仍为 LLM 解析结果",
    planSoft
    && planSoft.intent.action === "LLM-PLAN-ACTION-SOFT"
    && planSoft.decisionLevel === "L1"
    && fctx.__lastFate && fctx.__lastFate.judge
    && fctx.__lastFate.judge.ok === true && fctx.__lastFate.judge.hardBlock === false
    && fctx.__lastFate.plan === planSoft
    && fctx.__lastFate.plan.pauseReason === ""
    && JSON.stringify(lineSoft) === beforeSoft);

  /* 3) 无 runtime/authoring：旧路径零变化，不调用 judge */
  fctx.__FS_STORY_PILOT_AUTHORING__ = null;
  const sidOld = "judge-wire-sess-old";
  const lineOld = F.create(PILOT.story_id, undefined, sidOld);
  const beforeOld = JSON.stringify(lineOld);
  order.length = 0;
  llmCalls = 0;
  llmPlanAction = "LLM-PLAN-ACTION-OLD";
  fctx.__lastFate = undefined;
  const planOld = await fctx.fatePlanNarrative("随便行动", lineOld, [],
    {}, { fateLine: true, canonReplay: false });
  t("无 runtime/无 authoring 时走旧路径：不调 judge、直接调 LLM 并解析 plan",
    llmCalls === 1 && order.length === 1 && order[0] === "llm"
    && planOld && planOld.intent.action === "LLM-PLAN-ACTION-OLD"
    && fctx.__lastFate && fctx.__lastFate.plan
    && fctx.__lastFate.plan.intent.action === "LLM-PLAN-ACTION-OLD"
    && fctx.__lastFate.judge === undefined
    && JSON.stringify(lineOld) === beforeOld);

  console.log("story_judge_wire: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(function(e){
  console.error(e && e.stack || e);
  process.exit(1);
});
