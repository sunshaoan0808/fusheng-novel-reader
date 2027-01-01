/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* RP_CALENDAR 接线回归：脚本加载顺序、prompt 历法段注入（有锚/无锚/蓝图开关/scope 口径/
 * ST 路径插入）、档案页「历法 · 轴」面板静态接线与转义/无内联事件。纯 Node + VM，不联网。 */
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };

const html = fs.readFileSync("www/index.html", "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/calendar.js", scripts.includes("rp/calendar.js"));
t("rp/calendar.js 紧跟 rp/ledger.js",
  scripts.includes("rp/ledger.js")
  && scripts.indexOf("rp/calendar.js") === scripts.indexOf("rp/ledger.js") + 1);
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("index 静态脚本数 <= 236（同步 +rp/selfcheck.js / +rp/lines.js / +rp/blobstore.js / +rp/imgstore.js / +rp/space.js / +rp/theater.js / +rp/events.js +rp/darklines.js / +rp/imglook.js / +rp/bgm.js +js/app_bgm.js / +rp/bgm_auto.js / +rp/points.js / +rp/theater_light.js +js/app_theater_light.js / +rp/worldtick.js）", scripts.length <= 236);

function mkCtx(withVars){
  const store = new Map();
  const localStorage = {
    getItem: k => store.has(k) ? store.get(k) : null,
    setItem: (k, v) => { store.set(k, String(v)); },
    removeItem: k => { store.delete(k); },
    clear: () => { store.clear(); }
  };
  const ctx = { console: {log(){}, warn(){}, error(){}, info(){}}, JSON, Math, Date,
    localStorage, setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){} };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [];
  if(withVars) files.push("www/rp/vars.js");
  files.push("www/rp/calendar.js", "www/rp/prompt.js", "www/rp/preset.js");
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f}));
  return ctx;
}

const ctx = mkCtx(false);
const P = vm.runInContext("RP_PROMPT", ctx);
const C = vm.runInContext("RP_CALENDAR", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
const HEAD = "【当前日期】";

t("BP_DISABLEABLE 含 calendar", P.blueprintKinds.includes("calendar"));
t("四套预设 order 都含 calendar 且排在 identity 之前",
  ["classic", "lite", "immers", "narr"].every(k =>
    P.PRESETS[k] && typeof P.PRESETS[k].order.calendar === "number"
    && P.PRESETS[k].order.calendar > 4 && P.PRESETS[k].order.calendar < 5
    && P.PRESETS[k].order.calendar < P.PRESETS[k].order.identity));

/* 无 anchor：不注入 calendar 段 */
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const importedScope = C.scopeKey("imported", "阿茶");
C.save(importedScope, {calendar: C.defaultCalendar(), anchor: null, almanacs: []});
const b0 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无 anchor prompt 不含当前日期段", b0.preview.indexOf(HEAD) < 0);
t("无 anchor 无 segTokens.calendar", !b0.stats.segTokens.calendar);

/* 有 anchor：按当前 chat scope 读取并直接注入 injectionText 输出 */
const cal = C.normalizeCalendar({era: "大燕", style: "classical",
  months: Array.from({length: 12}, (_, i) => ({name: (i + 1) + "月", days: 30}))});
const anchor = {year: 3, month: 1, day: 1};
const almanacs = C.parseAlmanacWidget(`<almanac_widget>
Item: 元旦|festival|1|2|0|正月初二|新年
Item: 远节|festival|9|1|0|九月初一|很远
</almanac_widget>`);
C.save(importedScope, {calendar: cal, anchor, almanacs});
const expected = C.injectionText(cal, anchor, almanacs, 7);
const b1 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有 anchor prompt 注入当前日期段", b1.preview.indexOf(HEAD) >= 0);
t("prompt 注入文本与 injectionText 输出一致", expected.length > 0 && b1.preview.indexOf(expected) >= 0);
t("prompt 注入含纪年/星期/临近 7 天节日",
  b1.preview.indexOf("大燕") >= 0 && b1.preview.indexOf("星期") >= 0
  && b1.preview.indexOf("元旦") >= 0 && b1.preview.indexOf("1天后") >= 0
  && b1.preview.indexOf("远节") < 0);
t("历法段计入 segTokens.calendar", (b1.stats.segTokens.calendar || 0) > 0);

/* scope 隔离：别的 chat scope 有 anchor 不影响当前 chat；切到该 chat 才注入 */
C.setAnchor(importedScope, null);
C.save(C.scopeKey("imported", "别人"), {calendar: cal, anchor, almanacs});
const bOther = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("别的 chat scope 不串注入", bOther.preview.indexOf(HEAD) < 0);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'别人'};", ctx);
const bMine = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("切到对应 chat 后按同 chat scope 注入", bMine.preview.indexOf(HEAD) >= 0);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
C.setAnchor(importedScope, anchor);

/* 蓝图开关 */
P.setBlueprintSeg("calendar", false);
const bOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图关闭 calendar 后不再注入",
  bOff.preview.indexOf(HEAD) < 0 && !bOff.stats.segTokens.calendar);
P.setBlueprintSeg("calendar", true);
const bOn = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蓝图重新开启 calendar 后恢复注入", bOn.preview.indexOf(HEAD) >= 0);

/* ST 路径：有内容插一条 marker:false + group=App 分段 system 条目，关闭/无锚不插 */
const stPreset = {name: "st-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
const stSys = bSt.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
t("ST 路径有 anchor 时注入历法 system 条目",
  stSys.indexOf(HEAD) >= 0 && stSys.indexOf("大燕") >= 0 && stSys.indexOf("元旦") >= 0);
P.setBlueprintSeg("calendar", false);
const bStOff = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
t("ST 路径蓝图关闭时不插历法条目",
  bStOff.messages.filter(m => m.role === "system").map(m => m.content).join("\n").indexOf(HEAD) < 0);
P.setBlueprintSeg("calendar", true);
C.setAnchor(importedScope, null);
const bStNoAnchor = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192, stPreset});
t("ST 路径无 anchor 时不插历法条目",
  bStNoAnchor.messages.filter(m => m.role === "system").map(m => m.content).join("\n").indexOf(HEAD) < 0);
C.setAnchor(importedScope, anchor);

const promptSrc = fs.readFileSync("www/rp/prompt.js", "utf8");
t("ST 插入条目为 marker:false + group:App 分段",
  /if\(parts\.calendar\)\{[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(promptSrc));
t("prompt 实现 _calendarScopeFor 并复用 RP_VARS.scopeFor 前缀转换",
  /function _calendarScopeFor\(/.test(promptSrc)
  && /RP_VARS\.scopeFor\(/.test(promptSrc)
  && /RP_CALENDAR\.scopeKey\(/.test(promptSrc)
  && promptSrc.includes("nd_rp_vars_v1::"));

/* 加载 RP_VARS 时仍按 chat 口径（single 与 group 都能转换前缀） */
const ctxV = mkCtx(true);
const PV = vm.runInContext("RP_PROMPT", ctxV);
const CV = vm.runInContext("RP_CALENDAR", ctxV);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctxV);
const vScope = CV.scopeKey("imported", "阿茶");
CV.save(vScope, {calendar: cal, anchor, almanacs});
const bVars = PV.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("有 RP_VARS 时仍读 calendar scopeKey 口径", bVars.preview.indexOf(HEAD) >= 0);
vm.runInContext("CHAT = {mode:'group', members:['乙','甲']};", ctxV);
const groupScope = CV.scopeKey("group", ["乙","甲"].map(x=>encodeURIComponent(x)).sort().join("|"));
CV.save(groupScope, {calendar: cal, anchor, almanacs});
const bGroup = PV.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("group 模式 scope 与 vars 前缀转换一致", bGroup.preview.indexOf(HEAD) >= 0);

/* 档案页面板静态接线与转义/无内联事件 */
const ac = fs.readFileSync("www/js/app_character.js", "utf8");
t("档案页含「历法 · 轴」面板标识",
  ac.includes("历法 · 轴") && ac.includes('id="calendarPanel"')
  && ac.includes('id="calendarMeta"') && ac.includes('id="calendarAnchor"')
  && ac.includes('id="calendarUpcoming"') && ac.includes('id="calendarDate"')
  && ac.includes('id="calendarSetAnchor"') && ac.includes('id="calendarPrev"')
  && ac.includes('id="calendarNext"') && ac.includes('id="calendarRaw"')
  && ac.includes('id="calendarApply"') && ac.includes('id="calendarMsg"'));
t("档案页调用 RP_CALENDAR.setAnchor/advanceAnchor/parseCalendarResponse/upcomingAlmanacs",
  /RP_CALENDAR\.setAnchor\(/.test(ac)
  && /RP_CALENDAR\.advanceAnchor\(scope, 1\)/.test(ac)
  && /RP_CALENDAR\.advanceAnchor\(scope, -1\)/.test(ac)
  && /RP_CALENDAR\.parseCalendarResponse\(/.test(ac)
  && /RP_CALENDAR\.upcomingAlmanacs\(/.test(ac)
  && /RP_CALENDAR\.load\(/.test(ac)
  && /RP_CALENDAR\.save\(/.test(ac));
t("档案页日历 scope 与 vars/calendar 同口径（calendarScopeFor）",
  /function calendarScopeFor\(/.test(ac)
  && /RP_VARS\.scopeFor\(/.test(ac)
  && /RP_CALENDAR\.scopeKey\(/.test(ac)
  && ac.includes("nd_rp_calendar_v1::"));
t("档案页按钮文案齐全且日期输入为 YYYY-MM-DD",
  ac.includes(">设置日期</button>") && ac.includes(">日期 -1</button>")
  && ac.includes(">日期 +1</button>") && ac.includes(">解析并应用</button>")
  && ac.includes("日期（YYYY-MM-DD）"));
t("档案页含 era/almanac 解析与去重注释",
  ac.includes("parseCalendarResponse") && ac.includes("era_widget")
  && ac.includes("almanac_widget") && ac.includes("同 name + type + month + day"));

const panelStart = ac.indexOf("/* ============ 历法 · 轴");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1f. 2026-12-18 历法 · 轴");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("历法面板与档案区块无新增内联事件",
  panelBlock.length > 0 && archiveBlock.length > 0
  && !/\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock));
t("历法面板动态文本走 esc/textContent（无裸插值）",
  panelBlock.includes("${esc(name)}") && panelBlock.includes("${esc(type)}")
  && panelBlock.includes("${esc(when)}") && panelBlock.includes("esc(disp)")
  && panelBlock.includes("${esc(note)}")
  && panelBlock.includes('el.textContent = msg || ""')
  && archiveBlock.includes("${esc(calendarMetaHTML(calendarInit))}")
  && archiveBlock.includes("${esc(calendarAnchorText(calendarInit))}")
  && !/\$\{\s*(name|type|when|disp|note|raw|scope|st|cal|anchor)\s*\}/.test(panelBlock + archiveBlock));
t("历法面板监听按钮事件用 addEventListener",
  panelBlock.includes('setBtn.addEventListener("click"')
  && panelBlock.includes('prevBtn.addEventListener("click"')
  && panelBlock.includes('nextBtn.addEventListener("click"')
  && panelBlock.includes('applyBtn.addEventListener("click"'));

console.log(`calendar_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
