/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* GM 调度台 / 暗线池接线回归：脚本加载顺序/数量、prompt 注入（有 active/无数据/
 * 蓝图关闭/ST 路径/scope 口径）、档案页面板静态接线（调用/esc/无内联事件/不写聊天历史）。
 * 纯 Node + VM，不联网、不调用 LLM。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { spawnSync } = require("child_process");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};

const ROOT = path.join(__dirname, "..");
const html = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/events.js", scripts.includes("rp/events.js"));
t("index 加载 rp/darklines.js", scripts.includes("rp/darklines.js"));
t("脚本顺序 rp/theater.js < rp/theater_face.js < rp/events.js < rp/darklines.js",
  scripts.indexOf("rp/theater.js") >= 0
  && scripts.indexOf("rp/theater_face.js") === scripts.indexOf("rp/theater.js") + 1
  && scripts.indexOf("rp/events.js") === scripts.indexOf("rp/theater_face.js") + 1
  && scripts.indexOf("rp/darklines.js") === scripts.indexOf("rp/events.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（+rp/points.js / +rp/theater_light.js / +rp/worldtick.js）", scripts.length <= 236);

const p1 = fs.readFileSync(path.join(ROOT, "tests", "test_p1_media.js"), "utf8");
const pf6 = fs.readFileSync(path.join(ROOT, "tests", "test_pf6_lazy_groups.js"), "utf8");
const cal = fs.readFileSync(path.join(ROOT, "tests", "test_calendar_wire.js"), "utf8");
const linesWire = fs.readFileSync(path.join(ROOT, "tests", "test_lines_wire.js"), "utf8");
const selfcheckWire = fs.readFileSync(path.join(ROOT, "tests", "test_selfcheck_wire.js"), "utf8");
const spaceTest = fs.readFileSync(path.join(ROOT, "tests", "test_space.js"), "utf8");
const theaterTest = fs.readFileSync(path.join(ROOT, "tests", "test_theater.js"), "utf8");
t("脚本数门禁同步 236 并注明 +rp/events.js +rp/darklines.js +rp/imglook.js +rp/bgm_auto.js +rp/points.js +rp/theater_light.js",
  p1.includes("<= 236") && p1.includes("+rp/events.js") && p1.includes("+rp/darklines.js") && p1.includes("+rp/imglook.js")
  && pf6.includes("<= 236") && pf6.includes("+rp/events.js") && pf6.includes("+rp/darklines.js") && pf6.includes("+rp/imglook.js")
  && cal.includes("<= 236") && cal.includes("+rp/events.js") && cal.includes("+rp/darklines.js") && cal.includes("+rp/imglook.js")
  && linesWire.includes("<= 236") && selfcheckWire.includes("<= 236")
  && spaceTest.includes("<= 236") && theaterTest.includes("<= 236"));

function mkCtx(withVars){
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = { console: {log(){}, warn(){}, error(){}, info(){}}, JSON, Math, Date,
    parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
    localStorage };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [];
  if(withVars) files.push("www/rp/vars.js");
  files.push("www/rp/events.js", "www/rp/darklines.js", "www/rp/prompt.js", "www/rp/preset.js");
  files.forEach(f => vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8"), ctx, {filename: f}));
  return { ctx, store };
}

const { ctx, store } = mkCtx(false);
const P = vm.runInContext("RP_PROMPT", ctx);
const E = vm.runInContext("RP_EVENTS", ctx);
const D = vm.runInContext("RP_DARKLINES", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
const EVENT_HEAD = "【GM 事件调度（当前抽中事件；仅供叙事调度参考）】\n";
const DARK_HEAD = "【在册暗线（GM 侧资料，不得直接向玩家说出真相；按需留线头）】\n";
const evScope = E.scopeKey("imported", "阿茶");
const dkScope = D.scopeKey("imported", "阿茶");
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);

/* ---------- 1. 蓝图开关 / 预设顺序 / scope ---------- */
t("BP_DISABLEABLE 含 event_track 与 darklines",
  P.blueprintKinds.includes("event_track") && P.blueprintKinds.includes("darklines"));
t("四套预设 order 都含 event_track(18.6) 与 darklines(18.8) 且位于 lines 与 ledger 之间",
  ["classic", "lite", "immers", "narr"].every(k => {
    const o = P.PRESETS[k] && P.PRESETS[k].order;
    return o && typeof o.event_track === "number" && typeof o.darklines === "number"
      && o.event_track > o.lines && o.event_track < o.darklines
      && o.darklines < o.ledger;
  })
  && P.PRESETS.classic.order.event_track === 18.6
  && P.PRESETS.classic.order.darklines === 18.8);
t("prompt scope 助手同口径：_eventsScopeFor/_darkScopeFor 返回模块 scopeKey",
  typeof P._eventsScopeFor === "function" && typeof P._darkScopeFor === "function"
  && P._eventsScopeFor(card, {runId: "imported", name: "阿茶"}) === evScope
  && P._darkScopeFor(card, {runId: "imported", name: "阿茶"}) === dkScope);

/* ---------- 2. 无数据零变化：不注入、无 segTokens ---------- */
const b0 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无 active 事件时 prompt 不注入事件段",
  b0.preview.indexOf(EVENT_HEAD) < 0 && !b0.stats.segTokens.event_track);
t("无在册暗线时 prompt 不注入暗线段",
  b0.preview.indexOf(DARK_HEAD) < 0 && !b0.stats.segTokens.darklines);

/* ---------- 3. 有 active 事件：标题/摘要/落地指引 ---------- */
const ev0 = E.resetState();
const draw = E.drawEvent(ev0, {random: () => 0});
t("抽签得到候选事件", !!(draw && draw.event && draw.pool));
const ev1 = E.lockEvent(ev0, draw);
E.save(evScope, ev1);
const active = E.activeEvent(E.load(evScope));
const b1 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有 active 事件时注入事件段标题头", b1.preview.indexOf(EVENT_HEAD) >= 0);
t("事件段含 schedulerSummary 与 buildLandingGuide(active, {}) 文本",
  b1.preview.indexOf(E.schedulerSummary(E.load(evScope))) >= 0
  && b1.preview.indexOf(E.buildLandingGuide(active, {})) >= 0);
t("事件段含当前事件标题与落地四档提示",
  b1.preview.indexOf(String(active.title)) >= 0
  && b1.preview.indexOf("落地状态四档") >= 0);
t("事件段计入 segTokens.event_track", (b1.stats.segTokens.event_track || 0) > 0);

/* ---------- 4. 有在册暗线：摘要含 truth 与 GM 侧警告 ---------- */
const dkAdd = D.addItem(D.emptyState(), {
  name: "旧信", surface: "门房多了一封旧信", thread: "每逢雨夜出现",
  trigger: "主角拆信", truth: "寄信人早已死去"
}, {now: "2026-12-18T00:00:00.000Z"});
t("暗线 addItem 成功", !!(dkAdd && dkAdd.added && !dkAdd.error));
D.save(dkScope, dkAdd.state);
const b2 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有在册暗线时注入暗线段标题头", b2.preview.indexOf(DARK_HEAD) >= 0);
t("暗线段含 summary(state,{includeTruth:true}) 的名称/阶段/线头/引爆/truth",
  b2.preview.indexOf(D.summary(D.load(dkScope), {includeTruth: true})) >= 0
  && b2.preview.indexOf("旧信") >= 0 && b2.preview.indexOf("潜伏") >= 0
  && b2.preview.indexOf("每逢雨夜出现") >= 0 && b2.preview.indexOf("寄信人早已死去") >= 0);
t("暗线段带 GM 侧不得说出真相的提示头",
  b2.preview.indexOf("不得直接向玩家说出真相") >= 0);
t("暗线段计入 segTokens.darklines", (b2.stats.segTokens.darklines || 0) > 0);

/* ---------- 5. 蓝图关闭：两段都不注入，重开恢复 ---------- */
P.setBlueprintSeg("event_track", false);
P.setBlueprintSeg("darklines", false);
const bOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭 event_track 与 darklines 后两段都不注入",
  bOff.preview.indexOf(EVENT_HEAD) < 0 && bOff.preview.indexOf(DARK_HEAD) < 0
  && !bOff.stats.segTokens.event_track && !bOff.stats.segTokens.darklines);
P.setBlueprintSeg("event_track", true);
P.setBlueprintSeg("darklines", true);
const bOn = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图重新开启后两段恢复注入",
  bOn.preview.indexOf(EVENT_HEAD) >= 0 && bOn.preview.indexOf(DARK_HEAD) >= 0);

/* ---------- 6. ST 路径：动态注入 + 静态条目形态断言 ---------- */
const stPreset = {name: "st-gm-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stSys = bSt.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
t("ST 路径有数据时注入事件段与暗线段",
  stSys.indexOf(EVENT_HEAD) >= 0 && stSys.indexOf(DARK_HEAD) >= 0
  && (bSt.stats.segTokens.event_track || 0) > 0
  && (bSt.stats.segTokens.darklines || 0) > 0);
P.setBlueprintSeg("event_track", false);
P.setBlueprintSeg("darklines", false);
const bStOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
t("ST 路径蓝图关闭时不插两段",
  bStOff.messages.filter(m => m.role === "system").map(m => m.content).join("\n")
    .indexOf(EVENT_HEAD) < 0
  && bStOff.messages.filter(m => m.role === "system").map(m => m.content).join("\n")
    .indexOf(DARK_HEAD) < 0);
P.setBlueprintSeg("event_track", true);
P.setBlueprintSeg("darklines", true);
E.clear(evScope);
D.clear(dkScope);
const bStEmpty = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stEmptySys = bStEmpty.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
t("ST 路径无数据时不插两段",
  stEmptySys.indexOf(EVENT_HEAD) < 0 && stEmptySys.indexOf(DARK_HEAD) < 0);

const promptSrc = fs.readFileSync(path.join(ROOT, "www", "rp", "prompt.js"), "utf8");
t("ST 分支静态断言：event_track 插 system 条目 marker:false/group App 分段",
  /if\s*\(parts\.event_track\)\s*\{[\s\S]*?name:\s*"GM 事件调度"[\s\S]*?marker:\s*false[\s\S]*?group:\s*"App 分段"/.test(promptSrc));
t("ST 分支静态断言：darklines 插 system 条目 marker:false/group App 分段",
  /if\s*\(parts\.darklines\)\s*\{[\s\S]*?name:\s*"暗线池"[\s\S]*?marker:\s*false[\s\S]*?group:\s*"App 分段"/.test(promptSrc));
t("ST 分支按蓝图关闭/无内容过滤两段",
  promptSrc.includes('event_track: (!__bpOff("event_track") && __gmEventText)')
  && promptSrc.includes('darklines: (!__bpOff("darklines") && __darklinesText)'));

/* ---------- 7. prompt 新代码不写 chat history、无存储/网络调用 ---------- */
const injectStart = promptSrc.indexOf("/* GM 事件调度（RP_EVENTS）注入");
const injectEnd = promptSrc.indexOf("/* 历法注入", injectStart);
const injectBlock = injectStart >= 0 && injectEnd > injectStart ? promptSrc.slice(injectStart, injectEnd) : "";
t("prompt 注入块存在且不写聊天历史/不碰 localStorage",
  injectBlock.length > 0
  && !/saveHist|getHist|localStorage|nd_chat_|fetch\s*\(|RP_NET/.test(injectBlock));

/* ---------- 8. 档案页静态接线 ---------- */
const ac = fs.readFileSync(path.join(ROOT, "www", "js", "app_character.js"), "utf8");
const funcStart = ac.indexOf("/* ============ GM 调度台 / 暗线池");
const funcEnd = ac.indexOf("window.openCardArchive", funcStart);
const funcBlock = funcStart >= 0 && funcEnd > funcStart ? ac.slice(funcStart, funcEnd) : "";
const panelStart = ac.indexOf("/* 1l. 2026-12-18 GM 调度台");
const panelEnd = ac.indexOf("/* 2. 世界书", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const combo = funcBlock + "\n" + panelBlock;

t("档案页有 GM 调度台面板与池统计/抽签/当前事件/摘要容器",
  panelBlock.includes('id="gmEventPanel"') && panelBlock.includes('id="gmPoolStats"')
  && panelBlock.includes('id="gmDrawLock"') && panelBlock.includes('id="gmActive"')
  && panelBlock.includes('id="gmSchedulerSummary"')
  && panelBlock.includes("抽签并锁定") && panelBlock.includes("落地中→已落地")
  && panelBlock.includes("受阻未落") && panelBlock.includes("过一轮"));
t("档案页有暗线池面板与列表/表单/摘要/回执容器",
  panelBlock.includes('id="darkPanel"') && panelBlock.includes('id="darkList"')
  && panelBlock.includes('id="darkName"') && panelBlock.includes('id="darkSurface"')
  && panelBlock.includes('id="darkThread"') && panelBlock.includes('id="darkTrigger"')
  && panelBlock.includes('id="darkTruth"') && panelBlock.includes('id="darkAdd"')
  && panelBlock.includes('id="darkSummary"') && panelBlock.includes('id="darkGuide"')
  && /id="darkName"[^>]*maxlength="6"/.test(panelBlock)
  && panelBlock.includes("仅 GM 可见") && panelBlock.includes("添加暗线"));
t("面板紧跟小剧场面板且在 1k 之后、世界书之前",
  ac.indexOf("/* 1k. 2026-12-18 小剧场") >= 0
  && ac.indexOf("/* 1k. 2026-12-18 小剧场") < panelStart
  && panelEnd > panelStart);
t("面板绑定在 theaterPanelBind 之后且调用 gmEventsPanelBind/gmDarklinesPanelBind",
  /theaterPanelBind\(runId, nm, card\);\s*gmEventsPanelBind\(runId, nm, card\);\s*gmDarklinesPanelBind\(runId, nm, card\);/.test(ac));
t("调度台调用 RP_EVENTS.drawEvent/lockEvent/setLandStage/tickTurn/poolStats/schedulerSummary/activeEvent/load/save",
  /RP_EVENTS\.drawEvent\(/.test(funcBlock)
  && /RP_EVENTS\.lockEvent\(/.test(funcBlock)
  && /RP_EVENTS\.setLandStage\(/.test(funcBlock)
  && /RP_EVENTS\.tickTurn\(/.test(funcBlock)
  && /RP_EVENTS\.poolStats\(/.test(funcBlock)
  && /RP_EVENTS\.schedulerSummary\(/.test(funcBlock)
  && /RP_EVENTS\.activeEvent\(/.test(funcBlock)
  && /RP_EVENTS\.load\(/.test(funcBlock)
  && /RP_EVENTS\.save\(/.test(funcBlock));
t("暗线池调用 RP_DARKLINES.addItem/advanceStage/removeItem/summary{includeTruth}/buildReceiptGuide/load/save",
  /RP_DARKLINES\.addItem\(/.test(funcBlock)
  && /RP_DARKLINES\.advanceStage\(/.test(funcBlock)
  && /RP_DARKLINES\.removeItem\(/.test(funcBlock)
  && /RP_DARKLINES\.summary\(state,\s*\{\s*includeTruth:\s*true\s*\}\)/.test(funcBlock)
  && /RP_DARKLINES\.buildReceiptGuide\(/.test(funcBlock)
  && /RP_DARKLINES\.load\(/.test(funcBlock)
  && /RP_DARKLINES\.save\(/.test(funcBlock));
t("暗线池错误提示覆盖上限/缺字段/重名",
  funcBlock.includes('"max-items"') && funcBlock.includes('"duplicate"')
  && funcBlock.includes('"missing-truth"') && funcBlock.includes('"missing-surface"')
  && funcBlock.includes('"missing-name"'));
t("scope 与 prompt 一致：gmScopeFor 复用 RP_VARS.scopeFor 前缀换算 + eventsScopeFor/darklinesScopeFor",
  /function gmScopeFor\(card, runId, nm, kind\)/.test(funcBlock)
  && /RP_VARS\.scopeFor\(/.test(funcBlock)
  && /nd_rp_vars_v1::/.test(funcBlock)
  && /function eventsScopeFor\(/.test(funcBlock)
  && /function darklinesScopeFor\(/.test(funcBlock)
  && /mod\.scopeKey\(/.test(funcBlock));
t("暗线/调度台渲染全部使用 esc（无裸模板插值风险出口）",
  (funcBlock.match(/esc\(/g) || []).length >= 15
  && /esc\(active\.title/.test(funcBlock)
  && /esc\(it\.name/.test(funcBlock)
  && /esc\(it\.truth/.test(funcBlock));
t("面板与脚本块无内联 onclick/onchange 事件",
  !/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=/.test(combo));
t("面板使用 addEventListener 事件委托与 data-* 属性",
  combo.includes("addEventListener")
  && combo.includes('data-gm-event-act="draw"')
  && combo.includes('data-gm-event-act="landed"')
  && combo.includes('data-gm-event-act="blocked"')
  && combo.includes('data-gm-event-act="tick"')
  && combo.includes('data-dark-act="advance"')
  && combo.includes('data-dark-act="remove"')
  && combo.includes('data-dark-act="add"'));
t("GM 调度台/暗线池不写聊天历史、不直接碰 localStorage、不调 LLM/网络",
  !/saveHist|getHist|localStorage|nd_chat_|RP_NET|fetch\s*\(|RP_LLM|LLM\./.test(combo));

/* ---------- 9. 既有纯模块单测仍通过 ---------- */
const evRun = spawnSync(process.execPath, [path.join(ROOT, "tests", "test_events.js")], {encoding: "utf8"});
t("node tests/test_events.js 仍通过（0 fail）",
  evRun.status === 0 && /0 fail/.test(evRun.stdout || ""), (evRun.stdout || "") + (evRun.stderr || ""));
const dkRun = spawnSync(process.execPath, [path.join(ROOT, "tests", "test_darklines.js")], {encoding: "utf8"});
t("node tests/test_darklines.js 仍通过（0 fail）",
  dkRun.status === 0 && /0 fail/.test(dkRun.stdout || ""), (dkRun.stdout || "") + (dkRun.stderr || ""));

console.log(`gm_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
