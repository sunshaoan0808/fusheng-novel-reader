/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* RP_FATELINE P0 WP3 运行时接线回归：sendChatText 命运线上下文/Steer 消耗/fatecheck/fatesteer/
 * 选项生成目标约束，以及 app.js 行数、静态脚本数与解析失败静默行为（纯 Node，无浏览器/网络）。 */
"use strict";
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
const plotSrc = read("www/js/app_plotline.js");
const appSrc = read("www/app.js");
const chatCore = read("www/js/app_chat_core.js");
const indexSrc = read("www/index.html");
const F = require(path.join(ROOT, "www", "rp", "fateline.js"));
/* 轻量 localStorage 桩：验证 fatecheck 的 costPaid 持久化，不依赖浏览器。 */
const lsStore = {};
try {
  global.localStorage = {
    getItem(k){ return Object.prototype.hasOwnProperty.call(lsStore, k) ? lsStore[k] : null; },
    setItem(k, v){ lsStore[k] = String(v); },
    removeItem(k){ delete lsStore[k]; }
  };
} catch(e){}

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

/* ---------- 源码断言：门控与接线 ---------- */
t("fateLine 上下文门控：rcfg.fateLine && !rcfg.canonReplay + 穿越会话",
  /if\(rcfg\.fateLine && !rcfg\.canonReplay && isTrav && CHAT && CHAT\.travId/.test(plotSrc));
t("runId 用 trav.worldId（RP_TRAVERSE.get）",
  /const __ftrav = RP_TRAVERSE\.get\(CHAT\.travId\);/.test(plotSrc)
  && /__ftrav && __ftrav\.worldId/.test(plotSrc));
t("调用 RP_FATELINE.ensure(runId, __ftrav.id)（按 trav.id 隔离命运线）",
  plotSrc.includes("RP_FATELINE.ensure(runId, __ftrav.id)")
  && !plotSrc.includes("RP_FATELINE.ensure(runId)"));
t("只此一处 ensure，且位于 fateLine 门控内",
  (plotSrc.match(/RP_FATELINE\.ensure\(/g) || []).length === 1);
t("HUD 两处 load 均按 trav.worldId + trav.id 取命运线（与 ensure 同 scope）",
  (appSrc.match(/RP_FATELINE\.load\(trav\.worldId, trav\.id\)/g) || []).length === 2
  && !/RP_FATELINE\.load\(trav\.worldId\)/.test(appSrc)
  && appSrc.includes("RP_FATELINE.hudHTML(RP_FATELINE.load(trav.worldId, trav.id))"));
t("promptBlock(__fline) 注入主请求 extraPrompt（与 __canonNote 同拼接方式）",
  plotSrc.includes("RP_FATELINE.promptBlock(__fline)")
  && /sendOpts\.extraPrompt = \[sendOpts\.extraPrompt, __fateNote\]\.filter\(Boolean\)\.join\("\\n"\)/.test(plotSrc)
  && /\(__fateNote \? \("\\n" \+ __fateNote\) : ""\)/.test(plotSrc));
t("promptBlock 上下文块不塞入 chapters/未来章完整计划（只有当前章+未用 Steer）", (() => {
  const a = plotSrc.indexOf("/* 命运线目标层（P0 WP3）");
  const b = plotSrc.indexOf("/* 选项后置", a);
  const block = a >= 0 && b > a ? plotSrc.slice(a, b) : "";
  return block.length > 0 && !/chapters/i.test(block) && !/__fline\.chapters/.test(plotSrc);
})());
t("Steer 消耗：consumeSteer 存在且在回复成功后/被本轮注入时才调用",
  plotSrc.includes("RP_FATELINE.consumeSteer(__fline)")
  && /if\(_flOk && __fateSteerInjected\)\{[\s\S]{0,120}consumeSteer\(__fline\)/.test(plotSrc)
  && /!r\.aborted && !r\.failed && !r\.stale/.test(plotSrc)
  && /!_flLast\.ghost/.test(plotSrc));
t("fatecheck 独立调用 tag=fatecheck", /tag:\s*"fatecheck"/.test(plotSrc));
t("fatesteer 独立调用 tag=fatesteer", /tag:\s*"fatesteer"/.test(plotSrc));
t("连续无进展触发 RP_FATELINE.needsSteer(__fline, 3)", plotSrc.includes("RP_FATELINE.needsSteer(__fline, 3)"));
t("选项生成路径注入 objectiveOptionBlock（补选项+修复两处）", (() => {
  const n = (plotSrc.match(/RP_FATELINE\.objectiveOptionBlock\(__fline\)/g) || []).length;
  return n >= 2
    && /repairRoleplayOptCards\(k, _laRP\.mid, _laRP\.content[\s\S]{0,200}__optFateBlockRP\)/.test(plotSrc)
    && /supplementOptCards\(k, _la\.mid, _la\.content[\s\S]{0,200}__optFateBlock\)/.test(plotSrc);
})());
t("fatecheck/fatesteer 失败静默（helper catch 返回 null）",
  /async function fateCheckNarrative[\s\S]*?catch\(e\)\{ return null; \}/.test(plotSrc)
  && /async function fateSteerNarrative[\s\S]*?catch\(e\)\{ return null; \}/.test(plotSrc)
  && /async function fatePlanNarrative[\s\S]*?catch\(e\)\{ return null; \}/.test(plotSrc));
t("fatecheck 只以当前回复判事件完成，玩家本轮行动仅作贡献输入", (() => {
  const fn = extract(plotSrc, "fateCheckMessages");
  return /function fateCheckMessages\(reply, line, ch(?:, storyBlock)?(?:, playerText)?\)/.test(fn)
    && /playerText/.test(fn)
    && /本轮正文/.test(fn) && /当前目标/.test(fn) && /检查条件/.test(fn) && /当前进度变量/.test(fn)
    && /严禁把玩家消息、玩家声明/.test(fn)
    && /completion_predicate 为准/.test(fn)
    && /不要求逐字复述/.test(fn)
    && /fateCheckNarrative\(_flLast\.content, __fline, sendOpts\.cfg, rcfg, text\)/.test(plotSrc);
})());
t("fatecheck 位于 canoncheck 之后、saveHist(k, r.history) 之前", (() => {
  const iCanon = plotSrc.indexOf("await canonCheckNarrative(");
  const iFate = plotSrc.indexOf("await fateCheckNarrative(");
  const iSave = plotSrc.indexOf("if(!isGroupHost) saveHist(k, r.history);");
  return iCanon > 0 && iFate > iCanon && iSave > iFate;
})());
t("fatecheck 结果写入 window.__lastFate 调试字段",
  /window\.__lastFate = window\.__lastFate \|\| \{\};/.test(plotSrc)
  && /window\.__lastFate\.check = check;/.test(plotSrc)
  && /window\.__lastFate\.steer = steer;/.test(plotSrc));
t("默认关闭零变化（无 fateLine:true 默认，且 fate 路径受 fateLine 门控）",
  !/\bfateLine\s*:\s*true\b/.test(plotSrc)
  && !/\bfateLine\s*:\s*true\b/.test(appSrc)
  && !/\bfateLine\s*:\s*true\b/.test(chatCore));
t("canonReplay 时 fateLine 路径被跳过（fatecheck 闸门也显式排除）",
  /if\(_flOk && typeof RP_NET !== "undefined"/.test(plotSrc)
  && /const _flOk = !!\(__fline && rcfg\.fateLine && !rcfg\.canonReplay/.test(plotSrc));
t("不改变 canonReplay 10 拍硬路径（canon 检查仍在）",
  /if\(__canonCtx && rcfg\.canonReplay && r && !r\.aborted/.test(plotSrc)
  && /!\(__canonCtx && rcfg\.canonReplay\)/.test(plotSrc));
t("fateplan 独立调用 tag=fateplan、maxTokens 在 500-800", (() => {
  const fn = extract(plotSrc, "fatePlanNarrative");
  const m = fn.match(/maxTokens:\s*(\d+)/);
  return /tag:\s*"fateplan"/.test(fn)
    && !!m && Number(m[1]) >= 500 && Number(m[1]) <= 800;
})());
t("fateplan 在 main 请求前调用（门控 fateLine && !canonReplay && isTrav && __fline）", (() => {
  const iCall = plotSrc.indexOf("await fatePlanNarrative(");
  const iMain = plotSrc.indexOf("const r = isGroupHost");
  const iSend = plotSrc.indexOf(": await RP.send(CHAT.runId");
  return iCall > 0 && iMain > iCall && iSend > iCall
    && /if\(__fline && rcfg\.fateLine && !rcfg\.canonReplay && isTrav/.test(plotSrc)
    && (plotSrc.match(/await fatePlanNarrative\(/g) || []).length === 1;
})());
t("fateplan 文本追加到 sendOpts.extraPrompt 且 traverse 也携带（不重复叠加）", (() => {
  return /if\(__fatePlanNote\) sendOpts\.extraPrompt = \[sendOpts\.extraPrompt, __fatePlanNote\]\.filter\(Boolean\)\.join\("\\n"\);/.test(plotSrc)
    && /\(__fatePlanNote \? \("\\n" \+ __fatePlanNote\) : ""\)/.test(plotSrc)
    && (plotSrc.match(/__fatePlanNote \? \("\\n" \+ __fatePlanNote\)/g) || []).length === 1;
})());
t("fateplan 只传当前章与最近历史（源函数不读完整章节列表/未来章）", (() => {
  const fn = extract(plotSrc, "fatePlanMessages");
  return !/chapters/i.test(fn)
    && /history\.slice\(-6\)/.test(fn)
    && /slice\(0, 400\)/.test(fn)
    && /slice\(0, 1200\)/.test(fn);
})());
t("fateplan canonReplay 时跳过（与 fateLine 同门控）", (() => {
  const iCall = plotSrc.indexOf("await fatePlanNarrative(");
  const around = iCall >= 0 ? plotSrc.slice(Math.max(0, iCall - 500), iCall) : "";
  return /if\(__fline && rcfg\.fateLine && !rcfg\.canonReplay && isTrav/.test(around)
    && /rcfg\.canonReplay/.test(around);
})());
t("fateplan 默认关闭无调用（仅 fateLine 开启分支内唯一调用）", (() => {
  const iCall = plotSrc.indexOf("await fatePlanNarrative(");
  const before = iCall > 0 ? plotSrc.slice(0, iCall) : "";
  const gate = before.lastIndexOf("if(__fline && rcfg.fateLine && !rcfg.canonReplay && isTrav");
  return iCall > 0 && gate > 0
    && (plotSrc.match(/await fatePlanNarrative\(/g) || []).length === 1
    && !/\bfateLine\s*:\s*true\b/.test(plotSrc);
})());

/* ---------- 选项生成 prompt 约束 ---------- */
const octx = { console };
octx.window = octx; octx.globalThis = octx;
octx.optCardsInstr = () => "【选项指令】";
vm.createContext(octx);
vm.runInContext(extract(plotSrc, "optSupplementMessages"), octx);
vm.runInContext(extract(plotSrc, "optRepairMessages"), octx);
const block = "【选项生成约束 · 目标+方法+代价】\n当前目标：拿到底册\n代价：童叶不能同行";
const suppMsgs = vm.runInContext(`optSupplementMessages("正文", 3, "none", "native", false, ${JSON.stringify(block)})`, octx);
const repairMsgs = vm.runInContext(`optRepairMessages("正文", "", "missing", 4, "none", false, ${JSON.stringify(block)})`, octx);
t("optfill 补选项 prompt 带目标+方法+代价约束",
  suppMsgs && suppMsgs[1] && String(suppMsgs[1].content).includes(block));
t("roleplay 选项修复 prompt 带目标+方法+代价约束",
  repairMsgs && repairMsgs[1] && String(repairMsgs[1].content).includes(block));
t("无 fate 块时选项 prompt 保持原样", (() => {
  const m = vm.runInContext('optSupplementMessages("正文", 3, "none", "native", false)', octx);
  return m && m[1] && !String(m[1].content).includes("【选项生成约束");
})());

/* ---------- 增量/选项开关语义不变 ---------- */
t("主请求仍 optCards:false，保留 __wantOpts/canon 开关语义",
  /const sendOpts = \{[\s\S]*?optCards:\s*false/.test(plotSrc)
  && plotSrc.includes("let __wantOpts = false;")
  && plotSrc.includes("if(__canonNote) __wantOpts = false;")
  && /let __optStillWaiting = __wantOpts;/.test(plotSrc));

/* ---------- 轻量行为：vm + 桩 ---------- */
const fctx = { console, RP_FATELINE: F };
fctx.window = fctx; fctx.globalThis = fctx;
fctx.RP_NET = { complete: async () => "not json" };
vm.createContext(fctx);
["parseAutoFix", "parseFateCheck", "fateCheckMessages", "fateCheckNarrative",
  "parseFatePlan", "fatePlanMessages", "fatePlanBlock", "fatePlanNarrative", "storyRuntimeContext",
  "parseFateSteer", "fateSteerMessages", "fateSteerNarrative"].forEach(function(n){
  vm.runInContext(extract(plotSrc, n), fctx);
});

(async () => {
  const line1 = F.create("distill_pkg_my43x5m2_bqf0");
  const before1 = JSON.stringify(line1);
  const r1 = await fctx.fateCheckNarrative("正文内容", line1, {}, {});
  t("fatecheck 解析失败：返回 null 且状态完全不变",
    r1 === null && JSON.stringify(line1) === before1);

  const line2 = F.create("distill_pkg_my43x5m2_bqf0");
  const before2 = JSON.stringify(line2);
  fctx.RP_NET.complete = async () => "   ";
  const r2 = await fctx.fateCheckNarrative("正文内容", line2, {}, {});
  t("fatecheck 空返回：静默不改状态",
    r2 === null && JSON.stringify(line2) === before2);

  const line3 = F.create("distill_pkg_my43x5m2_bqf0");
  const before3 = JSON.stringify(line3);
  fctx.RP_NET.complete = async () => { throw new Error("network"); };
  const r3 = await fctx.fateCheckNarrative("正文内容", line3, {}, {});
  t("fatecheck 网络异常：静默不改状态",
    r3 === null && JSON.stringify(line3) === before3);

  const line4 = F.create("distill_pkg_my43x5m2_bqf0");
  let cap4 = null;
  fctx.RP_NET.complete = async (cfg, msgs, temp, mod, extra) => {
    cap4 = { msgs: msgs, extra: extra };
    return '{"vars":{"ledger":1},"progressed":true,"goalMet":false,"failureMet":false,"costPaid":false,"note":"拿到部分底册"}';
  };
  const r4 = await fctx.fateCheckNarrative("他翻出了底册的一页。", line4, {}, {});
  const ch4 = F.activeChapter(line4);
  t("fatecheck 成功：tag=fatecheck、取当前回复与目标/代价/检查/变量",
    cap4 && cap4.extra && cap4.extra.tag === "fatecheck"
    && cap4.msgs && cap4.msgs.length === 2
    && String(cap4.msgs[1].content).includes("他翻出了底册的一页。")
    && String(cap4.msgs[1].content).includes(ch4.objective)
    && String(cap4.msgs[1].content).includes(ch4.cost)
    && String(cap4.msgs[1].content).includes("ledger"));
  t("fatecheck 成功：applyDelta 推进变量并重置 stalled",
    r4 && r4.goalMet === false && r4.progressed === true
    && line4.vars.ledger === 1 && line4.turn === 1 && line4.stalled === 0);

  const line5 = F.create("distill_pkg_my43x5m2_bqf0");
  fctx.RP_NET.complete = async () =>
    '{"vars":{"address":1},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":false,"note":"确认当面验纸"}';
  const r5 = await fctx.fateCheckNarrative("老季答应当面验纸。", line5, {}, {});
  t("fatecheck goalMet 但 costPaid=false -> 不 resolve，保留当前章并标记 costPending",
    r5 && r5.goalMet === true && r5.costPaid === false
    && line5.history && line5.history.length === 0
    && line5.activeChapterId === "ch-1"
    && F.isCostPaid(line5) === false
    && fctx.window.__lastFate && fctx.window.__lastFate.costPending === true)
  t("fatecheck 代价未付下一轮 promptBlock 带代价待付提示",
    F.promptBlock(line5).includes("目标条件已满足，但代价尚未支付：童叶不能同行；江柏必须选谁留下看珺珺"));
  fctx.RP_NET.complete = async () =>
    '{"vars":{},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":true,"note":"付出代价并确认验纸"}';
  const r5b = await fctx.fateCheckNarrative("江柏留下看珺珺，老季当面验纸。", line5, {}, {});
  t("fatecheck goalMet + costPaid=true -> resolved、记录 history、进入下一章并重置代价",
    r5b && r5b.goalMet === true && r5b.costPaid === true
    && line5.history && line5.history.length === 1
    && line5.history[0].status === "resolved" && line5.activeChapterId === "ch-2"
    && F.isCostPaid(line5) === false
    && fctx.window.__lastFate.costPending === false);

  const line5c = F.create("distill_pkg_my43x5m2_bqf0");
  fctx.RP_NET.complete = async () =>
    '{"vars":{"ledger":1},"progressed":true,"goalMet":false,"failureMet":false,"costPaid":true,"note":"先付代价"}';
  const r5c = await fctx.fateCheckNarrative("先把代价付了。", line5c, {}, {});
  t("fatecheck costPaid=true 持久化到 line，即使目标尚未达成",
    r5c && r5c.costPaid === true && F.isCostPaid(line5c) === true
    && line5c.activeChapterId === "ch-1"
    && F.load("distill_pkg_my43x5m2_bqf0").costPaid === true);
  fctx.RP_NET.complete = async () =>
    '{"vars":{},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":false,"note":"目标达成"}';
  const r5d = await fctx.fateCheckNarrative("目标达成。", line5c, {}, {});
  t("fatecheck 已持久化 isCostPaid=true 时 goalMet 可直接 resolve",
    r5d && r5d.goalMet === true && line5c.history.length === 1
    && line5c.history[0].status === "resolved" && line5c.activeChapterId === "ch-2"
    && F.isCostPaid(line5c) === false);

  const line6 = F.create("distill_pkg_my43x5m2_bqf0");
  fctx.RP_NET.complete = async () =>
    '{"vars":{},"progressed":true,"goalMet":false,"failureMet":false,"costPaid":false,"note":"实际上没有增量"}';
  const r6a = await fctx.fateCheckNarrative("只是等待。", line6, {}, {});
  t("fatecheck 空 vars 即使模型报 progressed=true 也不清 stalled",
    r6a && r6a.progressed === false && line6.stalled === 1);
  fctx.RP_NET.complete = async () =>
    '{"vars":{},"progressed":false,"goalMet":false,"failureMet":true,"costPaid":true,"note":"童叶被拖走"}';
  const r6 = await fctx.fateCheckNarrative("童叶被拖进了雨里。", line6, {}, {});
  t("fatecheck failureMet -> failed",
    r6 && r6.failureMet === true && !!line6.outcome && line6.outcome.status === "failed"
    && line6.outcome.costPaid === true);

  t("parseFatePlan：feasible 必须布尔、decisionLevel 仅 L0-L4、risk 白名单、非法返回 null", (() => {
    const mk = function(lvl, extra){
      return JSON.stringify(Object.assign({
        intent: {action: "骑马去美国", feasible: true, risk: "low"},
        decisionLevel: lvl,
        planNote: "短提示",
        alternative: "",
        pauseReason: ""
      }, extra || {}));
    };
    const ok = ["L0", "L1", "L2", "L3", "L4"].every(function(l){
      const p = fctx.parseFatePlan(mk(l));
      return p && p.decisionLevel === l && p.intent.feasible === true && p.intent.risk === "low";
    });
    const badFeasible = fctx.parseFatePlan(JSON.stringify({
      intent: {action: "x", feasible: "true", risk: "low"},
      decisionLevel: "L1", planNote: "", alternative: "", pauseReason: ""
    }));
    const badRisk = fctx.parseFatePlan(JSON.stringify({
      intent: {action: "x", feasible: true, risk: "extreme"},
      decisionLevel: "L1", planNote: "", alternative: "", pauseReason: ""
    }));
    const flat = fctx.parseFatePlan(JSON.stringify({
      intent: "骑马去美国", feasible: false, risk: "high", decisionLevel: "L3",
      planNote: "拦下", alternative: "先走船行", pauseReason: "不可行"
    }));
    return ok
      && badFeasible === null
      && badRisk === null
      && flat && flat.intent.action === "骑马去美国" && flat.intent.feasible === false
      && flat.intent.risk === "high" && flat.decisionLevel === "L3"
      && fctx.parseFatePlan(mk("L5")) === null
      && fctx.parseFatePlan(mk("l3")) === null
      && fctx.parseFatePlan("not json") === null
      && fctx.parseFatePlan("[]") === null
      && fctx.parseFatePlan('{"decisionLevel":"L1"}') === null;
  })());

  const lineP = F.create("distill_pkg_my43x5m2_bqf0");
  const beforeP = JSON.stringify(lineP);
  delete fctx.window.__lastFate;
  let planSilentOk = true;
  for(const bad of ["not json", "   ", '{"intent":{"action":"x","feasible":"yes","risk":"low"},"decisionLevel":"L1"}']){
    fctx.RP_NET.complete = async () => bad;
    const r = await fctx.fatePlanNarrative("骑马去美国", lineP, [], {}, {});
    if(r !== null || JSON.stringify(lineP) !== beforeP) planSilentOk = false;
  }
  fctx.RP_NET.complete = async () => { throw new Error("network"); };
  const rn = await fctx.fatePlanNarrative("骑马去美国", lineP, [], {}, {});
  t("fatePlanNarrative 解析失败/空/网络异常静默返回 null 且不改状态",
    planSilentOk && rn === null && JSON.stringify(lineP) === beforeP
    && !(fctx.window.__lastFate && fctx.window.__lastFate.plan));

  let capPlan = null;
  const linePlan = F.create("distill_pkg_my43x5m2_bqf0");
  const beforePlan = JSON.stringify(linePlan);
  const hist10 = [];
  for(let i = 0; i < 4; i++) hist10.push({role: i % 2 ? "assistant" : "user", content: "OLDEST-HISTORY-MARKER-" + i});
  for(let i = 0; i < 5; i++) hist10.push({role: i % 2 ? "assistant" : "user", content: "RECENT-HISTORY-MARKER-" + i});
  hist10.push({role: "assistant", content: "RECENT-HISTORY-MARKER-" + "x".repeat(1000)});
  fctx.RP_NET.complete = async (cfg, msgs, temp, mod, extra) => {
    capPlan = {msgs: msgs, extra: extra};
    return JSON.stringify({
      intent: {action: "骑马去美国", feasible: false, risk: "high"},
      decisionLevel: "L2",
      planNote: "语义空气墙：先找车马行",
      alternative: "去码头问船班",
      pauseReason: ""
    });
  };
  const plan1 = await fctx.fatePlanNarrative("我要骑马去美国", linePlan, hist10, {}, {});
  const chPlan = F.activeChapter(linePlan);
  t("fatePlanNarrative 成功：tag=fateplan、只传当前章+本轮输入+最近截断历史",
    capPlan && capPlan.extra && capPlan.extra.tag === "fateplan"
    && capPlan.extra.maxTokens >= 500 && capPlan.extra.maxTokens <= 800
    && capPlan.msgs && capPlan.msgs.length === 2
    && String(capPlan.msgs[1].content).includes("我要骑马去美国")
    && String(capPlan.msgs[1].content).includes(chPlan.objective)
    && String(capPlan.msgs[1].content).includes(chPlan.cost)
    && String(capPlan.msgs[1].content).includes("ledger")
    && String(capPlan.msgs[1].content).includes("RECENT-HISTORY-MARKER")
    && !String(capPlan.msgs[1].content).includes("OLDEST-HISTORY-MARKER")
    && !String(capPlan.msgs[1].content).includes("x".repeat(500))
    && String(capPlan.msgs[1].content).includes("x".repeat(300))
    && !String(capPlan.msgs[1].content).includes("87 万的来路与签字人被证实")
    && !String(capPlan.msgs[1].content).includes("旧账定性、珺珺安全"));
  t("fatePlanNarrative 成功：存 window.__lastFate.plan 且不直接改 line/vars/goal",
    plan1 && plan1.intent.feasible === false && plan1.decisionLevel === "L2"
    && fctx.window.__lastFate && fctx.window.__lastFate.plan
    && fctx.window.__lastFate.plan.intent.action === "骑马去美国"
    && JSON.stringify(linePlan) === beforePlan);
  t("fatePlanBlock：feasible=false 带承认意图/语义空气墙/可行替代/不得写成成功约束",
    (() => {
      const txt = fctx.fatePlanBlock(plan1);
      return txt.includes("【导演裁决】") && txt.includes("不可行")
        && txt.includes("承认玩家意图") && txt.includes("语义空气墙")
        && txt.includes("不可行原因") && txt.includes("可行替代")
        && txt.includes("去码头问船班")
        && txt.includes("不得把不可能动作写成成功");
    })());
  t("fatePlanBlock：L3/L4 写入关键选择需保留真实决策约束，L0-L2 不写",
    (() => {
      const base = {intent: {action: "询问老季", feasible: true, risk: "medium"}, planNote: "推进"};
      const l3 = fctx.fatePlanBlock(Object.assign({decisionLevel: "L3"}, base));
      const l4 = fctx.fatePlanBlock(Object.assign({decisionLevel: "L4"}, base));
      const l1 = fctx.fatePlanBlock(Object.assign({decisionLevel: "L1"}, base));
      return l3.includes("关键选择需保留真实决策") && l4.includes("关键选择需保留真实决策")
        && !l1.includes("关键选择需保留真实决策")
        && !l1.includes("语义空气墙")
        && fctx.fatePlanBlock(null) === "";
    })());

  t("parseFateSteer：pacing 白名单 escalate|resolve|hold|twist",
    fctx.parseFateSteer('{"missing":"底册","text":"让老季松口","pacing":"escalate"}').pacing === "escalate"
    && fctx.parseFateSteer('{"missing":"底册","text":"让老季松口","pacing":"bogus"}').pacing === "hold"
    && fctx.parseFateSteer("not json") === null
    && fctx.parseFateSteer('{"missing":"","text":""}') === null);

  const line7 = F.create("distill_pkg_my43x5m2_bqf0");
  line7.stalled = 3;
  const before7 = JSON.stringify(line7);
  fctx.RP_NET.complete = async () => "not json";
  const s7 = await fctx.fateSteerNarrative(line7, {}, {});
  t("fatesteer 解析失败：静默不改状态",
    s7 === null && JSON.stringify(line7) === before7);

  const line8 = F.create("distill_pkg_my43x5m2_bqf0");
  line8.stalled = 3;
  let cap8 = null;
  fctx.RP_NET.complete = async (cfg, msgs, temp, mod, extra) => {
    cap8 = { msgs: msgs, extra: extra };
    return '{"missing":"缺验纸地址","text":"让老季提一个能验纸的地点","pacing":"twist"}';
  };
  const s8 = await fctx.fateSteerNarrative(line8, {}, {});
  t("fatesteer 成功：tag=fatesteer、写 lastSteer(used=false) 待下轮注入",
    cap8 && cap8.extra && cap8.extra.tag === "fatesteer"
    && s8 && s8.pacing === "twist"
    && line8.lastSteer && line8.lastSteer.text === "让老季提一个能验纸的地点"
    && line8.lastSteer.used === false);
  t("fatesteer 提示文本进入下轮 promptBlock",
    F.promptBlock(line8).includes("让老季提一个能验纸的地点"));

  /* ---------- P1-17：fatecheck 坏 JSON 保守 salvage ---------- */
  const badCheckRaw = '{"vars":{"truth":1,"evidence":2},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":false,"note":"坏 JSON 但字段完整","completedEvents":[],"anchors[]}\'';
  const pSalv = fctx.parseFateCheck(badCheckRaw);
  t("parseFateCheck 真机坏 JSON（anchors[]}' 尾巴）：保守 salvage 顶层安全字段，不造锚点",
    pSalv && pSalv.salvaged === true
    && pSalv.progressed === true && pSalv.goalMet === true
    && pSalv.failureMet === false && pSalv.costPaid === false
    && pSalv.vars.truth >= 1 && pSalv.vars.evidence === 2
    && pSalv.note === "坏 JSON 但字段完整"
    && Array.isArray(pSalv.completedEvents) && pSalv.completedEvents.length === 0
    && Array.isArray(pSalv.anchorsCompleted) && pSalv.anchorsCompleted.length === 0
    && Array.isArray(pSalv.playerContributions) && pSalv.playerContributions.length === 0);
  const pStrict = fctx.parseFateCheck('{"vars":{"ledger":1},"progressed":true,"goalMet":false,"failureMet":false,"costPaid":false,"note":"合法 JSON"}');
  t("parseFateCheck 合法 JSON 仍走严格路径（无 salvaged）",
    pStrict && pStrict.salvaged === undefined
    && pStrict.vars.ledger === 1 && pStrict.progressed === true && pStrict.goalMet === false
    && pStrict.note === "合法 JSON");
  t("parseFateCheck 纯垃圾/空串/只有 anchors[] 尾巴：返回 null",
    fctx.parseFateCheck("") === null
    && fctx.parseFateCheck("   ") === null
    && fctx.parseFateCheck("纯文本垃圾") === null
    && fctx.parseFateCheck("not json") === null
    && fctx.parseFateCheck('"anchors[]}\'') === null);
  const badVarsRaw = '{"vars":{"nested":{"a":1},"text":"5"},"progressed":true,"goalMet":false,"failureMet":false,"costPaid":false,"note":"","completedEvents":["E1",null,true,"","E1",7],"anchorsCompleted":["A1",{},"A1"],"playerContributions":["P1",{"event_id":"E2","role":"江柏"},{"unknown":"NOPE"},42,{"event_id":"E3"}]},"anchors[]}\'';
  const pBadVars = fctx.parseFateCheck(badVarsRaw);
  const flatBadVars = fctx.parseFateCheck('{"vars":{"a":"5","b":true,"c":2},"progressed":true,"anchors[]}\'');
  t("parseFateCheck salvage 拒绝坏 vars，数组中非法项被丢弃",
    pBadVars && pBadVars.salvaged === true
    && Object.keys(pBadVars.vars).length === 0
    && JSON.stringify(pBadVars.completedEvents) === JSON.stringify(["E1", "7"])
    && pBadVars.anchorsCompleted.length === 0
    && JSON.stringify(pBadVars.playerContributions) === JSON.stringify([
      { event_id: "P1", role: "" }, { event_id: "E2", role: "江柏" }, { event_id: "E3", role: "" }
    ])
    && JSON.stringify(pBadVars).indexOf("NOPE") < 0
    && flatBadVars && JSON.stringify(flatBadVars.vars) === JSON.stringify({ c: 2 }));
  const lineSalv = F.create("distill_pkg_my43x5m2_bqf0");
  fctx.RP_NET.complete = async () => badCheckRaw;
  const rSalv = await fctx.fateCheckNarrative("正文内容", lineSalv, {}, {});
  t("fatecheckNarrative salvage 成功不报 parse_failed 且正常应用状态",
    rSalv && rSalv.salvaged === true && rSalv.goalMet === true && rSalv.costPaid === false
    && lineSalv.vars.truth === 1 && lineSalv.vars.evidence === 2
    && fctx.window.__lastFate && fctx.window.__lastFate.checkError === ""
    && fctx.window.__lastFate.check && fctx.window.__lastFate.check.salvaged === true
    && fctx.window.__lastFate.checkRaw === badCheckRaw);

  /* ---------- P1-18：fatecheck 前两轮空回复/解析失败追加缩窄上下文第三次 ---------- */
  const __origSRT = fctx.storyRuntimeContext;
  const __origRT = fctx.RP_STORYRUNTIME;
  fctx.storyRuntimeContext = () => ({sessionId: "fateline-third", authoring: {}});
  fctx.RP_STORYRUNTIME = {
    chapterPrompt: () => "【当前章节】ch-1 | title=验纸\nCH-ANCHOR-" + "锚".repeat(2000) + "-TAIL-MARKER",
    commitEvidence: () => ({ok: true}),
    status: () => ({ok: true, chapterStatus: {complete: true}}),
    advance: () => ({ok: true})
  };
  const line3rd = F.create("distill_pkg_my43x5m2_bqf0", undefined, "fateline-third-scope");
  const calls3rd = [];
  fctx.RP_NET.complete = async (cfg, msgs, temp, mod, extra) => {
    calls3rd.push({msgs: msgs, extra: extra});
    return calls3rd.length <= 2 ? "(空回复)"
      : '{"vars":{"ledger":1},"progressed":true,"goalMet":true,"failureMet":false,"costPaid":true,"note":"第三次成功","completedEvents":["A1"],"anchorsCompleted":["A1"],"playerContributions":[]}';
  };
  const r3rd = await fctx.fateCheckNarrative("正文内容", line3rd, {}, {fateLine: true, canonReplay: false});
  t("fatecheck 前两轮空回复后第三次成功：共 3 次调用/checkAttempts=3 且正常提交并判章节",
    calls3rd.length === 3 && r3rd && r3rd.goalMet === true && r3rd.costPaid === true
    && fctx.window.__lastFate && fctx.window.__lastFate.checkAttempts === 3
    && fctx.window.__lastFate.checkError === ""
    && line3rd.history && line3rd.history.length === 1
    && line3rd.history[0].status === "resolved" && line3rd.activeChapterId === "ch-2");
  t("fatecheck 第三次使用缩窄 prompt：前两次 maxTokens=1800，第三次 1600 且 storyBlock 截到约 1200",
    calls3rd[0].extra && calls3rd[0].extra.maxTokens === 1800
    && calls3rd[1].extra && calls3rd[1].extra.maxTokens === 1800
    && calls3rd[2].extra && calls3rd[2].extra.maxTokens === 1600
    && calls3rd[2].extra.tag === "fatecheck"
    && String(calls3rd[0].msgs[1].content).includes("-TAIL-MARKER")
    && !String(calls3rd[2].msgs[1].content).includes("-TAIL-MARKER")
    && String(calls3rd[2].msgs[1].content).includes("CH-ANCHOR-")
    && String(calls3rd[2].msgs[1].content).length < String(calls3rd[0].msgs[1].content).length
    && String(calls3rd[2].msgs[1].content).length < String(calls3rd[1].msgs[1].content).length);
  t("fatecheck 第三次 system 明确只输出 JSON 且无证据返回空数组，仍保留目标/代价/证据字段要求",
    /只输出 JSON，不要任何解释/.test(String(calls3rd[2].msgs[0].content))
    && /无证据返回空数组/.test(String(calls3rd[2].msgs[0].content))
    && ["当前章节", "当前目标", "代价", "检查条件", "当前进度变量", "completedEvents", "anchorsCompleted", "playerContributions"]
      .every(k => String(calls3rd[2].msgs[1].content).includes(k)));

  const lineAllEmpty = F.create("distill_pkg_my43x5m2_bqf0");
  const beforeAllEmpty = JSON.stringify(lineAllEmpty);
  let emptyCalls = 0;
  fctx.RP_NET.complete = async () => { emptyCalls++; return "(空回复)"; };
  const rAllEmpty = await fctx.fateCheckNarrative("正文内容", lineAllEmpty, {}, {fateLine: true, canonReplay: false});
  t("fatecheck 三次都空回复：返回 null、checkAttempts=3、parse_failed 且状态不变",
    emptyCalls === 3 && rAllEmpty === null
    && JSON.stringify(lineAllEmpty) === beforeAllEmpty
    && fctx.window.__lastFate && fctx.window.__lastFate.checkAttempts === 3
    && fctx.window.__lastFate.checkError === "parse_failed");
  fctx.storyRuntimeContext = __origSRT;
  fctx.RP_STORYRUNTIME = __origRT;

  /* ---------- 计数门禁 ---------- */
  const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  const appLines = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
  t("app.js 行数仍 2998", appLines === 2998, "当前 " + appLines);
  t("index 静态脚本数仍 236", scripts.length === 236, "当前 " + scripts.length);

  console.log("fateline_wire: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(function(e){
  console.error(e && e.stack || e);
  process.exit(1);
});
