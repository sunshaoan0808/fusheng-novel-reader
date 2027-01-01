/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
/* RP_POINTS 与 RP_LINES 历史接线回归：index/脚本数 236 门禁、档案页面板/绑定、
 * prompt 注入与默认空数据零变化、linesPanel 回退与 pushHistory 快照。
 * 纯 Node + VM，不联网，不调用 LLM。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, detail ? (":: " + detail) : ""); }
};
const read = rel => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");

/* ================= 1. index 与脚本数门禁 ================= */
const html = read("www/index.html");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/points.js", scripts.includes("rp/points.js"));
t("index 静态脚本数为 236", scripts.length === 236, "当前 " + scripts.length);
t("rp/points.js 位于 rp/adult_ticket.js 之后、rp/prompt.js 之前",
  html.indexOf('<script src="rp/points.js"></script>') > html.indexOf('<script src="rp/adult_ticket.js"></script>')
  && html.indexOf('<script src="rp/points.js"></script>') < html.indexOf('<script src="rp/prompt.js"></script>'));
t("rp/lines.js 仍紧跟 rp/selfcheck.js",
  scripts.indexOf("rp/lines.js") === scripts.indexOf("rp/selfcheck.js") + 1);
t("rp/pcomments.js 仍紧跟 rp/bgm_auto.js 且前于 rp/fileio.js",
  scripts.indexOf("rp/pcomments.js") === scripts.indexOf("rp/bgm_auto.js") + 1
  && scripts.indexOf("rp/pcomments.js") === scripts.indexOf("rp/fileio.js") - 1);
t("index 无远程脚本", scripts.every(s => !/^(?:https?:)?\/\//i.test(s)));

const gateFiles = [
  "tests/test_bgm_auto_wire.js", "tests/test_bgm_reader.js", "tests/test_bgm_theater.js",
  "tests/test_bgm_wire.js", "tests/test_calendar_wire.js", "tests/test_gm_finish.js",
  "tests/test_gm_wire.js", "tests/test_imgwire.js", "tests/test_lines_wire.js",
  "tests/test_openings5_wire.js", "tests/test_p1_media.js", "tests/test_pcomments_wire.js",
  "tests/test_pf6_lazy_groups.js", "tests/test_selfcheck_wire.js", "tests/test_space.js",
  "tests/test_theater.js", "tests/test_theater_face_wire.js", "tests/test_theater_five_wire.js"
];
for (const f of gateFiles) {
  const src = read(f);
  t(f + " 脚本数门禁同步 236 并注明 +rp/points.js",
    src.includes("236") && src.includes("+rp/points.js"));
}

/* ================= 2. 档案页 pointsPanel 与绑定 ================= */
const ac = read("www/js/app_character.js");
const pointsMark = "/* ============ 点 · 每日日程";
const linesMark = "/* ============ 事件线 · 线";
const pointsStart = ac.indexOf(pointsMark);
const linesStart = ac.indexOf(linesMark, pointsStart);
const pointsBlock = pointsStart >= 0 && linesStart > pointsStart ? ac.slice(pointsStart, linesStart) : "";
t("档案页有「点 · 每日日程」面板区块", pointsBlock.length > 0);
t("pointsPanel 面板与元素 id 齐全",
  pointsBlock.includes("function pointsPanelHTML(")
  && pointsBlock.includes('id="pointsPanel"')
  && pointsBlock.includes('id="pointsSummary"')
  && pointsBlock.includes('id="pointsList"')
  && pointsBlock.includes('id="pointsGen"')
  && pointsBlock.includes('id="pointsMsg"')
  && pointsBlock.includes("AI 生成点日程"));
t("pointsPanel 有 refresh/bind/scope 函数",
  /function pointsPanelRefresh\(/.test(pointsBlock)
  && /function pointsPanelBind\(/.test(pointsBlock)
  && /function pointsScopeFor\(/.test(pointsBlock));
t("pointsPanel 接线 RP_POINTS.summary/生成/解析/normalizeState/成人票标记/锁天/save",
  /RP_POINTS\.summary\(/.test(pointsBlock)
  && /RP_POINTS\.buildGenerationPrompt\(/.test(pointsBlock)
  && /RP_POINTS\.parseSchedule\(/.test(pointsBlock)
  && /RP_POINTS\.normalizeState\(/.test(pointsBlock)
  && /RP_POINTS\.markAdultTicket\(/.test(pointsBlock)
  && /RP_POINTS\.lockDay\(/.test(pointsBlock)
  && /RP_POINTS\.unlockDay\(/.test(pointsBlock)
  && /RP_POINTS\.save\(/.test(pointsBlock));
t("pointsPanel 生成调用 outlineGenCfg + RP_NET.complete 0.8 maxTokens 3000",
  /outlineGenCfg\(\)/.test(pointsBlock)
  && /outlineRecentText\(runId, nm\)/.test(pointsBlock)
  && /RP_NET\.complete\(/.test(pointsBlock)
  && /0\.8,\s*null,\s*\{\s*maxTokens:\s*3000\s*\}/.test(pointsBlock));
t("pointsPanel 使用当前成人票模式 markAdultTicket",
  /RP_ADULT\.loadCfg\(\)/.test(pointsBlock)
  && /markAdultTicket\(normalized,\s*adultMode(?:,\s*adultGate)?\)/.test(pointsBlock));
t("pointsPanel 动态列表用 DOM API/textContent（无 innerHTML 注入）",
  /createElement\(tag\)/.test(pointsBlock)
  && /textContent\s*=/.test(pointsBlock)
  && !/\.innerHTML\s*[+]?=/.test(pointsBlock)
  && !/insertAdjacentHTML\s*\(/.test(pointsBlock));
t("pointsPanel 失败提示且不直接清空旧日程",
  /pointsPanelMsg\("生成失败/.test(pointsBlock)
  && /parseSchedule\(respText,\s*old\)/.test(pointsBlock));
t("openCardArchive 加入 pointsPanelHTML 与 pointsPanelBind",
  /h\s*\+=\s*pointsPanelHTML\(\);/.test(ac)
  && /pointsPanelBind\(runId,\s*nm,\s*card\);/.test(ac)
  && ac.indexOf("adultPanelHTML();") < ac.indexOf("pointsPanelHTML();")
  && ac.indexOf("pointsPanelHTML();") < ac.indexOf("linesPanelBind(runId, nm, card);"));

/* ================= 3. prompt.js 注入接线与默认零变化 ================= */
const promptSrc = read("www/rp/prompt.js");
t("prompt.js 有 _pointsScopeFor 且导出",
  /function _pointsScopeFor\(card, ctx\)/.test(promptSrc)
  && /_pointsScopeFor:\s*_pointsScopeFor/.test(promptSrc));
t("prompt.js 读取当前 scope 并调用 RP_POINTS.promptInjection",
  /RP_POINTS\.scopeKey/.test(promptSrc)
  && /RP_POINTS\.load\(__ptscope\)/.test(promptSrc)
  && /RP_POINTS\.promptInjection\(__ptstate\)/.test(promptSrc));
t("prompt.js 记录 segTokens.points 并拼接 preview 尾串",
  /segTokens\.points\s*=\s*estTokens\(__pointsText\)/.test(promptSrc)
  && /__pointsAppended\s*\?\s*"\\n\\n"\s*\+\s*__pointsText/.test(promptSrc));

function mkCtx(withPoints) {
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = { console: { log(){}, warn(){}, error(){}, info(){} }, JSON, Math, Date,
    parseInt, parseFloat, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
    localStorage };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [];
  if (withPoints) files.push("www/rp/points.js");
  files.push("www/rp/prompt.js", "www/rp/preset.js");
  files.forEach(f => vm.runInContext(read(f), ctx, { filename: f }));
  return { ctx, store };
}

const card = { name: "阿茶", fields: { background: "茶馆掌柜。" } };
const noPoints = mkCtx(false);
const P0 = vm.runInContext("RP_PROMPT", noPoints.ctx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", noPoints.ctx);
const b0 = P0.buildMessages(card, { novel: "茶馆", history: [] }, { maxContext: 8192 });

const withPoints = mkCtx(true);
const P1 = vm.runInContext("RP_PROMPT", withPoints.ctx);
const PT = vm.runInContext("RP_POINTS", withPoints.ctx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", withPoints.ctx);
const bEmpty = P1.buildMessages(card, { novel: "茶馆", history: [] }, { maxContext: 8192 });
t("RP_POINTS 已加载但默认空数据：messages/preview 与无模块基线逐字一致",
  JSON.stringify(bEmpty.messages) === JSON.stringify(b0.messages)
  && bEmpty.preview === b0.preview
  && bEmpty.stats.segTokens.points === undefined);

const raw = [
  '<point_widget version="1" updatedAt="2026-12-19T00:00:00.000Z">',
  '  <day id="d1" offset="0" label="今天" weather="晴" temp="22℃" locked="false">',
  '    <point slot="morning" kind="main" adult="false" ticketId="">',
  '      <title>清晨茶香</title><text>阿茶开门迎客</text>',
  '    </point>',
  '    <point slot="afternoon" kind="hidden" adult="false" ticketId="">',
  '      <title>旧信</title><text>柜台下压着一封旧信</text>',
  '    </point>',
  '    <point slot="evening" kind="bond" adult="false" ticketId="">',
  '      <title>夜话</title><text>打烊后闲聊</text>',
  '    </point>',
  '  </day>',
  '</point_widget>'
].join("\n");
const scope = PT.scopeKey("imported", "阿茶");
const state = PT.parseSchedule(raw);
PT.save(scope, state);
const inj = PT.promptInjection(PT.load(scope));
const bOn = P1.buildMessages(card, { novel: "茶馆", history: [] }, { maxContext: 8192 });
const last = bOn.messages[bOn.messages.length - 1];
t("有日程时追加独立 system 段并包含 promptInjection 摘要",
 !!inj && inj.indexOf("【点 · 每日日程】") === 0
  && last && last.role === "system" && last.content === inj
  && bOn.preview.indexOf(inj) >= 0);
t("有日程时计入 segTokens.points", (bOn.stats.segTokens.points || 0) > 0);
t("prompt 注入不包含 truth 类字段/露骨内容",
  bOn.preview.indexOf("truth") < 0 && !/阴茎|阴道|乳房|插入|性交/.test(bOn.preview));

/* scope 口径：group 与 RP_VARS 前缀转换 */
vm.runInContext("CHAT = {mode:'group', members:['乙','甲']};", withPoints.ctx);
t("group 模式 _pointsScopeFor 按 members 排序生成同口径 scope",
  P1._pointsScopeFor(card, {}) === PT.scopeKey("group", "乙+甲"));

const withVars = (() => {
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => store.clear()
  };
  const ctx = { console: { log(){}, warn(){}, error(){}, info(){} }, JSON, Math, Date,
    parseInt, parseFloat, isFinite, String, Number, Object, Array, Boolean, RegExp,
    Map, Set, Promise, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){},
    localStorage };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["www/rp/vars.js", "www/rp/points.js", "www/rp/prompt.js", "www/rp/preset.js"]
    .forEach(f => vm.runInContext(read(f), ctx, { filename: f }));
  return ctx;
})();
const PV = vm.runInContext("RP_PROMPT", withVars);
const PTV = vm.runInContext("RP_POINTS", withVars);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", withVars);
const vScope = PTV.scopeKey("imported", "阿茶");
PTV.save(vScope, PTV.parseSchedule(raw));
const bVars = PV.buildMessages(card, { novel: "茶馆", history: [] }, { maxContext: 8192 });
t("有 RP_VARS 时按 points scopeKey 读取并注入",
  bVars.preview.indexOf("【点 · 每日日程】") >= 0
  && bVars.preview.indexOf("清晨茶香") >= 0
  && (bVars.stats.segTokens.points || 0) > 0);

/* ================= 4. lines 历史回退 UI 与快照 ================= */
const archiveStart = ac.indexOf("/* 1i. 2026-12-18 事件线");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("lines 面板有「回退上一版」按钮 id=linesRestore",
  archiveBlock.includes('id="linesRestore"') && archiveBlock.includes("回退上一版"));
const linesBindStart = ac.indexOf("function linesPanelBind(");
const linesBindEnd = ac.indexOf("/* ============ 间 · 局外聊天", linesBindStart);
const linesBindBlock = linesBindStart >= 0 && linesBindEnd > linesBindStart
  ? ac.slice(linesBindStart, linesBindEnd) : "";
t("linesRestore 点击调用 listHistory 与 restoreHistory(scope, 0) 并刷新/提示",
  linesBindBlock.includes("linesRestore")
  && /RP_LINES\.listHistory\(scope\)/.test(linesBindBlock)
  && /RP_LINES\.restoreHistory\(scope,\s*0\)/.test(linesBindBlock)
  && /linesPanelRefresh\(runId, nm, card, scope\)/.test(linesBindBlock)
  && /linesPanelMsg\("暂无历史版本可回退"\)/.test(linesBindBlock));
t("lines 改状态操作前调用 pushHistory 快照（应用/推进/固定/淡出）",
  (linesBindBlock.match(/RP_LINES\.pushHistory\(scope,/g) || []).length >= 4);
t("linesApply 前有 pushHistory",
  /RP_LINES\.pushHistory\(scope,\s*"应用事件线"\)[\s\S]{0,160}RP_LINES\.applyLines/.test(linesBindBlock));
t("推进阶段/淡出前有 pushHistory",
  /RP_LINES\.pushHistory\(scope,\s*"推进阶段/.test(linesBindBlock)
  && /RP_LINES\.pushHistory\(scope,\s*"淡出事件线/.test(linesBindBlock));

console.log(`points_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
