/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_LINES 事件线接线回归：脚本加载顺序/脚本数上限、prompt 注入（无 active/有 active/
 * 蓝图开关/ST 路径/scope 口径/摘要截断）、档案页「事件线 · 线」面板静态接线与转义/无内联事件。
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

const html = fs.readFileSync("www/index.html", "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/lines.js", scripts.includes("rp/lines.js"));
t("rp/lines.js 紧跟 rp/selfcheck.js",
  scripts.includes("rp/selfcheck.js")
  && scripts.indexOf("rp/lines.js") === scripts.indexOf("rp/selfcheck.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（+rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js / +rp/bgm.js +js/app_bgm.js / +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js +js/app_theater_light.js / +rp/worldtick.js）", scripts.length <= 236);
const p1 = fs.readFileSync("tests/test_p1_media.js", "utf8");
const pf6 = fs.readFileSync("tests/test_pf6_lazy_groups.js", "utf8");
const cal = fs.readFileSync("tests/test_calendar_wire.js", "utf8");
const sc = fs.readFileSync("tests/test_selfcheck_wire.js", "utf8");
t("test_p1_media 脚本上限同步 236 且注明 +rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js",
  p1.includes("<= 236") && p1.includes("+rp/lines.js") && p1.includes("+rp/blobstore.js") && p1.includes("+rp/imgstore.js") && p1.includes("+rp/space.js") && p1.includes("+rp/theater.js") && p1.includes("+rp/events.js") && p1.includes("+rp/darklines.js") && p1.includes("+rp/imglook.js"));
t("test_pf6_lazy_groups 脚本上限同步 236 且注明 +rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js",
  pf6.includes("<= 236") && pf6.includes("+rp/lines.js") && pf6.includes("+rp/blobstore.js") && pf6.includes("+rp/imgstore.js") && pf6.includes("+rp/space.js") && pf6.includes("+rp/theater.js") && pf6.includes("+rp/events.js") && pf6.includes("+rp/darklines.js") && pf6.includes("+rp/imglook.js"));
t("test_calendar_wire / test_selfcheck_wire 脚本上限同步 236",
  cal.includes("<= 236") && sc.includes("<= 236"));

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
  files.push("www/rp/lines.js", "www/rp/prompt.js", "www/rp/preset.js");
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f}));
  return { ctx, store };
}

const { ctx, store } = mkCtx(false);
const P = vm.runInContext("RP_PROMPT", ctx);
const L = vm.runInContext("RP_LINES", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
const HEAD = "【事件线（进行中的剧情线，仅供连续性参考，不要逐条复述）】\n";

/* ---------- 1. 蓝图开关与预设顺序 ---------- */
t("BP_DISABLEABLE 含 lines", P.blueprintKinds.includes("lines"));
t("四套预设 order 都含 lines 且位于 16 之后、ledger 之前（约 18.5）",
  ["classic", "lite", "immers", "narr"].every(k => {
    const o = P.PRESETS[k] && P.PRESETS[k].order;
    return o && typeof o.lines === "number" && o.lines > 16
      && o.lines < o.ledger;
  }));
t("classic 中 lines 在 stage(16) 之后、ledger(19) 之前",
  P.PRESETS.classic.order.lines > P.PRESETS.classic.order.arc
  && P.PRESETS.classic.order.lines > P.PRESETS.classic.order.stage
  && P.PRESETS.classic.order.lines < P.PRESETS.classic.order.ledger);

/* ---------- 2. 无 active 线条：零变化、不注入 ---------- */
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const b0 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无 active 线 prompt 不含事件线头", b0.preview.indexOf(HEAD) < 0);
t("无 active 线无 segTokens.lines", !b0.stats.segTokens.lines);

/* ---------- 3. 有 active 线条：注入标题/名称/摘要，terminal 不注入 ---------- */
const scope = L.scopeKey("imported", "阿茶");
const ledger0 = L.emptyLedger ? L.emptyLedger() : {version: 1, items: [], updatedAt: ""};
const parsed = L.parseLineWidget([
  "<line_widget>",
  "Line: 雨夜来信|起线|第一章|player|false|false",
  "Desc: 主角收到一封信",
  "Next: 等主角拆信",
  "Line: 旧宅钟声|延展|第二章|world|true|true",
  "Desc: 钟声每夜响",
  "Next: 等钟声停下",
  "Line: 已收束线|收束|第三章|world|false|false",
  "Desc: 已经结束",
  "Next: 无",
  "</line_widget>"
].join("\n"));
const ledger1 = L.applyLines(ledger0, parsed.items, {today: "2026-12-18"});
L.save(scope, ledger1);
const expected = HEAD + L.summarize(L.load(scope), 600);
const b1 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有 active 线 prompt 注入事件线标题", b1.preview.indexOf(HEAD) >= 0);
t("prompt 注入名称与摘要（与 summarize(ledger,600) 一致）",
  b1.preview.indexOf("雨夜来信") >= 0 && b1.preview.indexOf("旧宅钟声") >= 0
  && b1.preview.indexOf(expected.slice(0, 80)) >= 0
  && b1.preview.indexOf(expected) >= 0);
t("terminal 线不进入 prompt", b1.preview.indexOf("已收束线") < 0);
t("事件线段计入 segTokens.lines", (b1.stats.segTokens.lines || 0) > 0);
const bClassic = P.buildMessages(card, {novel: "茶馆", history: []},
  {maxContext: 8192, preset: "lite"});
t("lite 预设同样注入 lines 段", bClassic.preview.indexOf(HEAD) >= 0
  && (bClassic.stats.segTokens.lines || 0) > 0);

/* ---------- 4. 蓝图关闭 lines 后不注入，重新开启恢复 ---------- */
P.setBlueprintSeg("lines", false);
const bOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭 lines 后不再注入",
  bOff.preview.indexOf(HEAD) < 0 && !bOff.stats.segTokens.lines);
P.setBlueprintSeg("lines", true);
const bOn = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图重新开启 lines 后恢复注入", bOn.preview.indexOf(HEAD) >= 0);

/* ---------- 5. ST 路径：有 active 插 system 条目；关闭/无数据不插 ---------- */
const stPreset = {name: "st-lines-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stSys = bSt.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
t("ST 路径有 active 线时注入事件线 system 条目",
  stSys.indexOf(HEAD) >= 0 && stSys.indexOf("雨夜来信") >= 0
  && (bSt.stats.segTokens.lines || 0) > 0);
P.setBlueprintSeg("lines", false);
const bStOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
t("ST 路径蓝图关闭 lines 时不插条目",
  bStOff.messages.filter(m => m.role === "system").map(m => m.content).join("\n")
    .indexOf(HEAD) < 0);
P.setBlueprintSeg("lines", true);
L.save(scope, L.emptyLedger ? L.emptyLedger() : {version: 1, items: [], updatedAt: ""});
const bStEmpty = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
t("ST 路径无 active 线时不插条目",
  bStEmpty.messages.filter(m => m.role === "system").map(m => m.content).join("\n")
    .indexOf(HEAD) < 0);

/* ---------- 6. prompt scope 与 RP_VARS 同口径（single/group） ---------- */
const envV = mkCtx(true);
const PV = vm.runInContext("RP_PROMPT", envV.ctx);
const LV = vm.runInContext("RP_LINES", envV.ctx);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", envV.ctx);
const vScope = LV.scopeKey("imported", "阿茶");
LV.save(vScope, LV.applyLines(LV.emptyLedger(), parsed.items, {today: "2026-12-18"}));
const bVars = PV.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有 RP_VARS 时仍按 lines scopeKey 读取并注入",
  bVars.preview.indexOf(HEAD) >= 0 && bVars.preview.indexOf("雨夜来信") >= 0);
vm.runInContext("CHAT = {mode:'group', members:['乙','甲']};", envV.ctx);
t("group 模式 _linesScopeFor 按 members 排序生成同口径 scope",
  PV._linesScopeFor(card, {}) === LV.scopeKey("group", ["乙","甲"].map(x=>encodeURIComponent(x)).sort().join("|")));
const groupScope = LV.scopeKey("group", ["乙","甲"].map(x=>encodeURIComponent(x)).sort().join("|"));
LV.save(groupScope, LV.applyLines(LV.emptyLedger(), parsed.items, {today: "2026-12-18"}));
const bGroup = PV.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("group 模式按 group scope 注入事件线",
  bGroup.preview.indexOf(HEAD) >= 0 && bGroup.preview.indexOf("雨夜来信") >= 0);

/* ---------- 7. summarize 截断（直接 require 模块） ---------- */
const Lmod = require(path.resolve("www/rp/lines.js"));
const longLedger = Lmod.applyLines(Lmod.emptyLedger(), [{
  name: "长线", stage: "延展", agency: "world", stall: false, pin: false,
  desc: "很长的描述".repeat(80), next: "下一步"
}], {today: "2026-12-18"});
const sum50 = Lmod.summarize(longLedger, 50);
t("summarize 按 maxChars 截断到上限长度", sum50.length === 50);
t("summarize 截断结尾带省略号", /…$/.test(sum50));
t("summarize 不截断时保留完整条目", Lmod.summarize(longLedger, 10000).indexOf("长线") >= 0);
t("summarize 无 active 线返回空串", Lmod.summarize(Lmod.emptyLedger(), 600) === "");
t("summarize 600 字上限生效",
  Lmod.summarize(Lmod.applyLines(Lmod.emptyLedger(), [{
    name: "超长", stage: "起线", agency: "world", stall: false, pin: false,
    desc: "字".repeat(700), next: "等"
  }]), 600).length === 600);

/* ---------- 8. 档案页「事件线 · 线」面板静态接线与转义/无内联事件 ---------- */
const ac = fs.readFileSync("www/js/app_character.js", "utf8");
t("档案页含「事件线 · 线」面板标识",
  ac.includes("事件线 · 线") && ac.includes('id="linesPanel"')
  && ac.includes('id="linesMeta"') && ac.includes('id="linesList"')
  && ac.includes('id="linesRaw"') && ac.includes('id="linesApply"')
  && ac.includes('id="linesMsg"'));
t("面板在写作自检面板后",
  ac.indexOf("selfcheckPanelBind();") >= 0
  && ac.indexOf("selfcheckPanelBind();") < ac.indexOf("linesPanelBind(runId, nm, card);")
  && ac.indexOf("/* 1h. 2026-12-18 写作自检") < ac.indexOf("/* 1i. 2026-12-18 事件线")
  && ac.indexOf("/* 1i. 2026-12-18 事件线") < ac.indexOf("/* 2. 世界书"));
t("面板调用 RP_LINES.parseLineWidget/applyLines/advanceStage",
  /RP_LINES\.parseLineWidget\(/.test(ac)
  && /RP_LINES\.applyLines\(/.test(ac)
  && ac.includes('advanceStage(item,{evidence:"用户确认"})')
  && /RP_LINES\.load\(/.test(ac) && /RP_LINES\.save\(/.test(ac));
t("面板推进阶段带 window.confirm 且提示正文有证据",
  /window\.confirm\(/.test(ac) && /正文有证据/.test(ac)
  && /data-lines-act="advance"/.test(ac));
t("面板有固定/取消固定/淡出按钮与固定线标记",
  ac.includes('data-lines-act="pin"') && ac.includes('data-lines-act="fade"')
  && ac.includes("固定线") && ac.includes("取消固定") && ac.includes("淡出"));
t("面板提示 rejected 数量与原因",
  /rejected\.length/.test(ac) && /r\.reason/.test(ac));
t("lines scope 与 prompt/台账同口径（linesScopeFor + RP_VARS.scopeFor + RP_LINES.scopeKey）",
  /function linesScopeFor\(/.test(ac) && /RP_VARS\.scopeFor\(/.test(ac)
  && /RP_LINES\.scopeKey\(/.test(ac)
  && ac.includes('runId == null ? "imported" : runId'));
t("prompt 有 _linesScopeFor 并复用 vars 前缀转换",
  /function _linesScopeFor\(/.test(fs.readFileSync("www/rp/prompt.js", "utf8")));

const panelStart = ac.indexOf("/* ============ 事件线 · 线");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1i. 2026-12-18 事件线");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("面板与档案区块无新增内联事件",
  panelBlock.length > 0 && archiveBlock.length > 0
  && !/\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock));
t("面板动态文本走 esc/textContent（无裸插值）",
  panelBlock.includes("${esc(id)}") && panelBlock.includes("${esc(name || \"未命名事件线\")}")
  && panelBlock.includes("${esc(stage)}") && panelBlock.includes("${esc(agency)}")
  && panelBlock.includes("${esc(desc || \"（无）\")}")
  && panelBlock.includes("${esc(next || \"（无）\")}")
  && panelBlock.includes('el.textContent = msg || ""')
  && !/\$\{\s*(id|name|stage|agency|desc|next|restore|pin|msg)\s*\}/.test(panelBlock));
t("面板展示名称/stage/agency（player/world）/stall/desc/next/固定线",
  panelBlock.includes("stage：") && panelBlock.includes("agency：")
  && panelBlock.includes("player（玩家选择）") && panelBlock.includes("world（世界推进）")
  && panelBlock.includes("stall：") && panelBlock.includes("<b>desc</b>：")
  && panelBlock.includes("<b>next</b>：") && panelBlock.includes("固定线"));
t("prompt ST 条目为 marker:false + group:App 分段",
  /if\(parts\.lines\)\{[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(
    fs.readFileSync("www/rp/prompt.js", "utf8")));
t("新面板不改 lines.js 语义/不加远程脚本",
  !/<script[^>]+src=["']\s*https?:/i.test(html)
  && fs.existsSync("www/rp/lines.js")
  && fs.readFileSync("www/rp/lines.js", "utf8").indexOf("globalThis.RP_LINES") >= 0
  && fs.readFileSync("www/app.js", "utf8").split("\n").length - 1 <= 3000);

void store;
console.log(`lines_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
