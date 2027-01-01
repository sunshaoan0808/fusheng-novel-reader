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
t("调用 RP_FATELINE.ensure(runId)", plotSrc.includes("RP_FATELINE.ensure(runId)"));
t("只此一处 ensure，且位于 fateLine 门控内",
  (plotSrc.match(/RP_FATELINE\.ensure\(/g) || []).length === 1);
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
  && /async function fateSteerNarrative[\s\S]*?catch\(e\)\{ return null; \}/.test(plotSrc));
t("fatecheck 只传当前回复+当前章字段，不传玩家消息", (() => {
  const fn = extract(plotSrc, "fateCheckMessages");
  return /function fateCheckMessages\(reply, line, ch\)/.test(fn)
    && !/userText|playerText/.test(fn)
    && /本轮正文/.test(fn) && /当前目标/.test(fn) && /检查条件/.test(fn) && /当前进度变量/.test(fn)
    && /严禁把玩家消息、玩家声明/.test(fn)
    && /fateCheckNarrative\(_flLast\.content, __fline, sendOpts\.cfg, rcfg\)/.test(plotSrc);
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
t("未新增 pre-main fateplan 调用", !/fateplan/i.test(plotSrc));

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
  t("fatecheck goalMet -> resolved 并记录 history",
    r5 && r5.goalMet === true && line5.history && line5.history.length === 1
    && line5.history[0].status === "resolved" && line5.activeChapterId === "ch-2");

  const line6 = F.create("distill_pkg_my43x5m2_bqf0");
  fctx.RP_NET.complete = async () =>
    '{"vars":{},"progressed":false,"goalMet":false,"failureMet":true,"costPaid":true,"note":"童叶被拖走"}';
  const r6 = await fctx.fateCheckNarrative("童叶被拖进了雨里。", line6, {}, {});
  t("fatecheck failureMet -> failed",
    r6 && r6.failureMet === true && !!line6.outcome && line6.outcome.status === "failed");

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

  /* ---------- 计数门禁 ---------- */
  const scripts = [...indexSrc.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
  const appLines = appSrc.endsWith("\n") ? appSrc.split("\n").length - 1 : appSrc.split("\n").length;
  t("app.js 行数仍 2998", appLines === 2998, "当前 " + appLines);
  t("index 静态脚本数仍 220", scripts.length === 220, "当前 " + scripts.length);

  console.log("fateline_wire: " + pass + " pass, " + fail + " fail");
  process.exit(fail ? 1 : 0);
})().catch(function(e){
  console.error(e && e.stack || e);
  process.exit(1);
});
