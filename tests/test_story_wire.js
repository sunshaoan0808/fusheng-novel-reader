/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* P1-6c 试点 StoryRuntime 接线回归：index/startup 顺序与计数、app_plotline 的
 * storyRuntimeContext / fatecheck 新字段与旧调用兼容、StoryEngine 章节收口门控、
 * app.js 同行 HUD 拼接与 2998 行红线（纯 Node + 轻量 vm，无网络/无 LLM）。 */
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
const PILOT = require(path.join(ROOT, "www", "data", "story_pilot_olddebt.js"));

const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
const manifest = /<!-- STARTUP-SOURCES\n([\s\S]*?)\nEND-STARTUP-SOURCES -->/.exec(indexSrc);
const sources = manifest
  ? [...manifest[1].matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
  : [];

/* ---------- index / startup ---------- */
t("index 静态脚本数同步为 236（P1-14 新增 rp/storymap.js + js/app_storymap.js 加入 startup 源清单）",
  scripts.length === 236, "当前 " + scripts.length);
t("index 在 rp/storycompiler.js 后依次挂 data/story_pilot_olddebt.js → rp/storyruntime.js，且位于 rp/fate.js 前",
  scripts.indexOf("data/story_pilot_olddebt.js") === scripts.indexOf("rp/storycompiler.js") + 1
  && scripts.indexOf("rp/storyruntime.js") === scripts.indexOf("data/story_pilot_olddebt.js") + 1
  && scripts.indexOf("rp/storyruntime.js") < scripts.indexOf("rp/fate.js"),
  "compiler=" + scripts.indexOf("rp/storycompiler.js")
    + " pilot=" + scripts.indexOf("data/story_pilot_olddebt.js")
    + " runtime=" + scripts.indexOf("rp/storyruntime.js")
    + " fate=" + scripts.indexOf("rp/fate.js"));
t("STARTUP-SOURCES 源数同步为 154（142 -> 144 -> 145 -> 150 -> 154），并保持 pilot → runtime → fate 顺序",
  sources.length === 154
  && sources.indexOf("rp/storycompiler.js") + 1 === sources.indexOf("data/story_pilot_olddebt.js")
  && sources.indexOf("data/story_pilot_olddebt.js") + 1 === sources.indexOf("rp/storyruntime.js")
  && sources.indexOf("rp/storyruntime.js") < sources.indexOf("rp/fate.js"),
  "当前 " + sources.length);
t("www/startup.js 含 pilot authoring 与 RP_STORYRUNTIME 可见标记/全局导出",
  startupSrc.includes("STARTUP: data/story_pilot_olddebt.js")
  && startupSrc.includes("STARTUP: rp/storyruntime.js")
  && startupSrc.includes("globalThis.__FS_STORY_PILOT_AUTHORING__ = AUTHORING")
  && startupSrc.includes("globalThis.RP_STORYRUNTIME = api"));

/* ---------- app_plotline 源级接线 ---------- */
t("app_plotline 含 storyRuntimeContext 且门控 fateLine/!canonReplay/line/story_id 匹配",
  /function storyRuntimeContext\(line/.test(plotSrc)
  && /rcfg\.fateLine && !rcfg\.canonReplay/.test(plotSrc)
  && /compiled\.story\.story_id !== lineRunId/.test(plotSrc)
  && /__FS_STORY_PILOT_AUTHORING__/.test(plotSrc)
  && /RP_STORYRUNTIME\.open\(sessionId, authoring\)/.test(plotSrc));
t("fateCheckNarrative 接线 chapterPrompt / commitEvidence / status / advance",
  plotSrc.includes("RP_STORYRUNTIME.chapterPrompt(")
  && plotSrc.includes("RP_STORYRUNTIME.commitEvidence(")
  && plotSrc.includes("RP_STORYRUNTIME.status(")
  && plotSrc.includes("RP_STORYRUNTIME.advance("));
t("fatecheck 使用 fate:<turn>/adv:<turn>，写 window.__lastStory，含 chapter_incomplete 门控",
  plotSrc.includes('"fate:" + String(__fline.turn)')
  && plotSrc.includes('"adv:" + String(__fline.turn)')
  && plotSrc.includes("window.__lastStory =")
  && plotSrc.includes("storyComplete")
  && plotSrc.includes('blocked = "chapter_incomplete"'));
t("fateCheckMessages 新增 completedEvents/anchorsCompleted/playerContributions 要求，且区分有/无 storyBlock", (() => {
  return /function fateCheckMessages\(reply, line, ch, storyBlock(?:, playerText)?\)/.test(plotSrc)
    && plotSrc.includes("completedEvents")
    && plotSrc.includes("anchorsCompleted")
    && plotSrc.includes("playerContributions")
    && plotSrc.includes("【章节证据输出要求】")
    && plotSrc.includes("playerText")
    && /const storyPart = blockText \?/.test(plotSrc);
})());

/* ---------- app.js HUD ---------- */
const appLines = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
t("app.js 行数仍为 2998（同行追加 HUD 不增行）", appLines === 2998, "当前 " + appLines);
t("app.js HUD 受 fateLine/!canonReplay 门控并调用 RP_STORYRUNTIME.hudHTML(trav.id, __FS_STORY_PILOT_AUTHORING__, trav.worldId)",
  appSrc.includes("RP_STORYRUNTIME.hudHTML(trav.id, __FS_STORY_PILOT_AUTHORING__, trav.worldId)")
  && /getRpCfg\(\)\.fateLine && !getRpCfg\(\)\.canonReplay/.test(appSrc)
  && appSrc.includes('typeof __FS_STORY_PILOT_AUTHORING__!=="undefined"'));

/* ---------- vm 行为：旧调用兼容 + 试点收口 ---------- */
const lsStore = {};
global.localStorage = {
  getItem(k){ return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
  setItem(k, v){ lsStore[k] = String(v); },
  removeItem(k){ delete lsStore[k]; }
};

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

const fctx = { console, RP_FATELINE: F };
fctx.window = fctx; fctx.globalThis = fctx;
fctx.RP_NET = { complete: async () => "{}" };
vm.createContext(fctx);
["parseAutoFix", "parseFateCheck", "fateCheckMessages", "fateCheckNarrative",
 "storyRuntimeContext"].forEach(function(n){
  vm.runInContext(extract(plotSrc, n), fctx);
});

(async () => {
  const lineOld = F.create("distill_pkg_my43x5m2_bqf0", undefined, "wire-old-prompt");
  const chOld = F.activeChapter(lineOld);
  const m3 = fctx.fateCheckMessages("正文内容", lineOld, chOld);
  const m4 = fctx.fateCheckMessages("正文内容", lineOld, chOld, "");
  t("fateCheckMessages 旧三参调用兼容，且空 storyBlock 时提示与四参空块一致",
    m3 && m4 && m3.length === 2 && m4.length === 2
    && m3[1].content === m4[1].content
    && !m3[1].content.includes("【当前章锚点与场景提示】")
    && !m3[1].content.includes("completedEvents"));
  const m5 = fctx.fateCheckMessages("正文内容", lineOld, chOld, "【当前章节】ch-1 | title=验纸");
  t("fateCheckMessages 有 storyBlock 时追加当前章提示与新字段输出要求",
    m5 && m5[1] && String(m5[1].content).includes("【当前章节】ch-1")
    && String(m5[1].content).includes("completedEvents")
    && String(m5[1].content).includes("anchorsCompleted")
    && String(m5[1].content).includes("playerContributions")
    && String(m5[1].content).includes("本轮正文")
    && String(m5[1].content).includes("不得凭空完成锚点"));

  const pOld = fctx.parseFateCheck('{"vars":{"ledger":1},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":false,"note":"n"}');
  t("parseFateCheck 旧字段语义不变，缺省新字段为空数组",
    pOld && pOld.vars.ledger === 1 && pOld.progressed === true && pOld.goalMet === true
    && pOld.failureMet === false && pOld.costPaid === false && pOld.note === "n"
    && Array.isArray(pOld.completedEvents) && pOld.completedEvents.length === 0
    && Array.isArray(pOld.anchorsCompleted) && pOld.anchorsCompleted.length === 0
    && Array.isArray(pOld.playerContributions) && pOld.playerContributions.length === 0);
  const pNew = fctx.parseFateCheck(JSON.stringify({
    vars: {}, progressed: false, goalMet: false, failureMet: false, costPaid: false, note: "",
    completedEvents: ["A1", " A1 ", "", { event_id: "A2" }, { unknown: "NOPE" }, null],
    anchorsCompleted: "A1",
    playerContributions: ["A1", { event_id: "A2", role: "江柏" }, { unknown: "NOPE" }, { role: "江柏" }],
    unknownField: ["GHOST"]
  }));
  t("parseFateCheck 新字段把字符串/对象清理成规范数组并去重，忽略未知字段",
    pNew
    && JSON.stringify(pNew.completedEvents) === JSON.stringify(["A1", "A2"])
    && JSON.stringify(pNew.anchorsCompleted) === JSON.stringify(["A1"])
    && JSON.stringify(pNew.playerContributions) === JSON.stringify([
      { event_id: "A1", role: "" }, { event_id: "A2", role: "江柏" }, { event_id: "", role: "江柏" }
    ])
    && !JSON.stringify(pNew).includes("NOPE")
    && !JSON.stringify(pNew).includes("GHOST"));

  const lineNoPilot = F.create("distill_pkg_my43x5m2_bqf0", undefined, "wire-no-pilot");
  fctx.RP_NET.complete = async () =>
    '{"vars":{},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":true,"note":"旧路径"}';
  const rOld = await fctx.fateCheckNarrative("正文内容", lineNoPilot, {}, { fateLine: true, canonReplay: false });
  t("无 authoring/RP_STORYRUNTIME 时仍走旧 P0 路径（直接 resolve 且不写 __lastStory）",
    rOld && lineNoPilot.history && lineNoPilot.history.length === 1
    && lineNoPilot.history[0].status === "resolved"
    && lineNoPilot.activeChapterId === "ch-2"
    && fctx.__lastStory === undefined);

  fctx.__FS_STORY_PILOT_AUTHORING__ = PILOT;
  fctx.RP_STORYRUNTIME = RUNTIME;
  fctx.CHAT = { travId: "wire-sess-1" };
  RUNTIME.clearCache();
  const lineWire = F.create("distill_pkg_my43x5m2_bqf0", undefined, "wire-sess-1");
  const ctx1 = fctx.storyRuntimeContext(lineWire, { fateLine: true, canonReplay: false });
  t("storyRuntimeContext 运行时空匹配：scopeId 优先，runId 不匹配/canonReplay 返回 null",
    ctx1 && ctx1.sessionId === "wire-sess-1" && ctx1.authoring === PILOT
    && ctx1.story.story_id === PILOT.story_id
    && fctx.storyRuntimeContext(lineWire, { fateLine: true, canonReplay: true }) === null
    && fctx.storyRuntimeContext(Object.assign({}, lineWire, { runId: "other_run" }), { fateLine: true, canonReplay: false }) === null
    && fctx.storyRuntimeContext(lineWire, { fateLine: false, canonReplay: false }) === null);

  fctx.RP_NET.complete = async () => JSON.stringify({
    vars: {}, progressed: true, goalMet: true, failureMet: false, costPaid: true, note: "完成第一章",
    completedEvents: ["A1", "A2"], anchorsCompleted: ["A1", "A2"],
    playerContributions: [{ event_id: "A1", role: "江柏" }]
  });
  const rWire = await fctx.fateCheckNarrative("江柏留下看珺珺，老季当面验纸。", lineWire, {}, { fateLine: true, canonReplay: false });
  t("试点 fatecheck 提交章节证据，章节完成后 advance 成功才 resolve 进入下一章",
    rWire && lineWire.history && lineWire.history.length === 1
    && lineWire.history[0].status === "resolved"
    && lineWire.activeChapterId === "ch-2"
    && fctx.__lastStory && fctx.__lastStory.commit && fctx.__lastStory.commit.ok === true
    && fctx.__lastStory.status && fctx.__lastStory.status.chapterStatus.complete === true
    && fctx.__lastStory.advance && fctx.__lastStory.advance.ok === true
    && fctx.__lastStory.blocked === ""
    && RUNTIME.getState("wire-sess-1").chapter_id === "ch-2",
    JSON.stringify(fctx.__lastStory && { blocked: fctx.__lastStory.blocked, advance: fctx.__lastStory.advance }));

  const lineIncomplete = F.create("distill_pkg_my43x5m2_bqf0", undefined, "wire-sess-2");
  fctx.RP_NET.complete = async () => JSON.stringify({
    vars: {}, progressed: true, goalMet: true, failureMet: false, costPaid: true, note: "未给章节证据"
  });
  const rInc = await fctx.fateCheckNarrative("只写目标达成但没有锚点证据。", lineIncomplete, {}, { fateLine: true, canonReplay: false });
  t("试点 goalMet+costOk 但章节未完成时不 resolve，blocked=chapter_incomplete，不凭空完成锚点",
    rInc && lineIncomplete.history && lineIncomplete.history.length === 0
    && lineIncomplete.activeChapterId === "ch-1"
    && fctx.__lastStory && fctx.__lastStory.blocked === "chapter_incomplete"
    && fctx.__lastStory.advance === null
    && RUNTIME.getState("wire-sess-2").chapter_id === "ch-1"
    && RUNTIME.getState("wire-sess-2").completed_events.length === 0);

  console.log("story_wire: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(function(e){
  console.error(e && e.stack || e);
  process.exit(1);
});
