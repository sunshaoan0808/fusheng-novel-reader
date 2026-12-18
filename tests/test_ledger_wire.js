/* RP_LEDGER 接线回归：脚本加载顺序、prompt 注入（无 active / 有 active / 到期与日期 /
 * 蓝图开关 / 蒸馏 run 允许但空时不注入 / ST 路径插入）、档案页面板静态接线与转义。
 * 纯 Node + VM，不联网，不调用 LLM。 */
const fs = require("fs");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", name); } };

const html = fs.readFileSync("www/index.html", "utf8");
const scripts = [...html.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/ledger.js", scripts.includes("rp/ledger.js"));
t("rp/ledger.js 紧跟 rp/outline.js",
  scripts.includes("rp/outline.js")
  && scripts.indexOf("rp/ledger.js") === scripts.indexOf("rp/outline.js") + 1);
t("rp/ledger.js 位于 rp/vars.js 之后",
  scripts.indexOf("rp/ledger.js") > scripts.indexOf("rp/vars.js"));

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
  files.push("www/rp/prompt.js", "www/rp/preset.js", "www/rp/ledger.js");
  files.forEach(f => vm.runInContext(fs.readFileSync(f, "utf8"), ctx, {filename: f}));
  return ctx;
}

const ctx = mkCtx(false);
const P = vm.runInContext("RP_PROMPT", ctx);
const L = vm.runInContext("RP_LEDGER", ctx);
const card = {name: "阿茶", fields: {background: "茶馆掌柜。"}};
const HEAD = "【事件账本（持续状态/到期事项，仅供连续性参考，不要逐条复述）】";

t("BP_DISABLEABLE 含 ledger", P.blueprintKinds.includes("ledger"));
t("四套预设 order 都含 ledger 且接近 19",
  ["classic", "lite", "immers", "narr"].every(k =>
    P.PRESETS[k] && typeof P.PRESETS[k].order.ledger === "number"
    && P.PRESETS[k].order.ledger >= 18 && P.PRESETS[k].order.ledger <= 20));
t("classic 中 ledger 在 stage 之后、memory 之前",
  P.PRESETS.classic.order.ledger > P.PRESETS.classic.order.stage
  && P.PRESETS.classic.order.ledger < P.PRESETS.classic.order.memory);

/* 无 active 条目：prompt 不产生 ledger 段 */
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const b0 = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("无 active 条目 prompt 不含账本头", b0.preview.indexOf(HEAD) < 0);
t("无 active 条目无 segTokens.ledger", !b0.stats.segTokens.ledger);

/* 有 active 条目：header + summarize，today 走 ctx.storyDate，口径按当前 chat scope */
const importedScope = L.scopeKey("imported", "阿茶");
const led1 = L.applyCapture(L.load(importedScope),
  L.parseCapture("茶馆欠账|约定待办|阿茶|账目|三日内结清"), {today: "2026-12-18"});
L.save(importedScope, led1);
const b1 = P.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192});
t("prompt 注入含账本头", b1.preview.indexOf(HEAD) >= 0);
t("prompt 注入含 summarize 条目与已过天数",
  b1.preview.indexOf("[L1] 茶馆欠账") >= 0 && b1.preview.indexOf("已过2天") >= 0);
t("prompt 账本段计入 segTokens.ledger", (b1.stats.segTokens.ledger || 0) > 0);

/* today 也可取自 ctx.temporal.date / ctx.date */
const bTemporal = P.buildMessages(card,
  {novel: "茶馆", history: [], temporal: {date: "2026-12-25"}}, {maxContext: 8192});
t("ctx.temporal.date 作为 today", bTemporal.preview.indexOf(HEAD) >= 0
  && bTemporal.preview.indexOf("已过7天") >= 0);
const bDate = P.buildMessages(card,
  {novel: "茶馆", history: [], date: "2026-12-19"}, {maxContext: 8192});
t("ctx.date 作为 today", bDate.preview.indexOf(HEAD) >= 0
  && bDate.preview.indexOf("已过1天") >= 0);

/* 蓝图关闭 ledger 后不注入，重新开启恢复 */
P.setBlueprintSeg("ledger", false);
const bOff = P.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192});
t("蓝图关闭 ledger 后 prompt 不再注入",
  bOff.preview.indexOf(HEAD) < 0 && !bOff.stats.segTokens.ledger);
P.setBlueprintSeg("ledger", true);
const bOn = P.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192});
t("蓝图重新开启 ledger 后恢复注入", bOn.preview.indexOf(HEAD) >= 0);

/* 蒸馏 run 允许注入，但没有事件时为空（零变化） */
vm.runInContext("CHAT = {mode:'single', runId:'run_distill', name:'阿茶'};", ctx);
const bDistillEmpty = P.buildMessages(card, {novel: "茶馆", history: []}, {maxContext: 8192});
t("蒸馏 run 无事件时不注入", bDistillEmpty.preview.indexOf(HEAD) < 0);
const distillScope = L.scopeKey("run_distill", "阿茶");
L.save(distillScope, L.applyCapture(L.load(distillScope),
  L.parseCapture("旧约|约定待办|阿茶|茶馆|等回信"), {today: "2026-12-18"}));
const bDistill = P.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192});
t("蒸馏 run 有事件时按同口径注入",
  bDistill.preview.indexOf(HEAD) >= 0 && bDistill.preview.indexOf("[L1] 旧约") >= 0);

/* ST 路径：无事件不插条目；有事件插一条 group=App 分段 的 system */
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctx);
const stPreset = {name: "st-test", prompts: [
  {identifier: "charDescription", marker: true, enabled: true, name: "人设", role: "system"},
  {identifier: "personaDescription", marker: true, enabled: true, name: "玩家", role: "system"}
]};
const bSt = P.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192, stPreset});
const stSys = bSt.messages.filter(m => m.role === "system")
  .map(m => m.content).join("\n");
t("ST 路径有事件时注入账本 system 条目",
  stSys.indexOf(HEAD) >= 0 && stSys.indexOf("[L1] 茶馆欠账") >= 0);
P.setBlueprintSeg("ledger", false);
const bStOff = P.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192, stPreset});
t("ST 路径蓝图关闭时不插账本条目",
  bStOff.messages.filter(m => m.role === "system")
    .map(m => m.content).join("\n").indexOf(HEAD) < 0);
P.setBlueprintSeg("ledger", true);

const promptSrc = fs.readFileSync("www/rp/prompt.js", "utf8");
t("ST 插入条目为 marker:false + group:App 分段",
  /if\(parts\.ledger\)\{[\s\S]*?marker: false, enabled: true, group: "App 分段"/.test(promptSrc));

/* 加载 RP_VARS 时，账本仍与 vars 的 chat 口径对齐到 ledger 自己的 key */
const ctxV = mkCtx(true);
const PV = vm.runInContext("RP_PROMPT", ctxV);
const LV = vm.runInContext("RP_LEDGER", ctxV);
vm.runInContext("CHAT = {mode:'single', runId:'imported', name:'阿茶'};", ctxV);
const vScope = LV.scopeKey("imported", "阿茶");
LV.save(vScope, LV.applyCapture(LV.load(vScope),
  LV.parseCapture("雨夜约定|约定待办|阿茶|茶馆|明日赴约"), {today: "2026-12-18"}));
const bVars = PV.buildMessages(card, {novel: "茶馆", history: [], storyDate: "2026-12-20"},
  {maxContext: 8192});
t("有 RP_VARS 时仍读 ledger scopeKey 口径",
  bVars.preview.indexOf(HEAD) >= 0 && bVars.preview.indexOf("[L1] 雨夜约定") >= 0);

/* 档案页面板静态接线 */
const ac = fs.readFileSync("www/js/app_character.js", "utf8");
t("档案页含事件账本 · 刻度面板标识",
  ac.includes("事件账本 · 刻度") && ac.includes('id="ledgerPanel"')
  && ac.includes('id="ledgerMeta"') && ac.includes('id="ledgerList"')
  && ac.includes('id="ledgerRaw"') && ac.includes('id="ledgerApply"')
  && ac.includes('id="ledgerMsg"'));
t("档案页调用 RP_LEDGER.parseCapture/applyCapture/applyJudge",
  /RP_LEDGER\.parseCapture\(/.test(ac)
  && /RP_LEDGER\.applyCapture\(/.test(ac)
  && /RP_LEDGER\.applyJudge\(/.test(ac));
t("账本 scope 与 chat 同口径（ledgerScopeFor + RP_VARS.scopeFor + RP_LEDGER.scopeKey）",
  /function ledgerScopeFor\(/.test(ac) && /RP_VARS\.scopeFor\(/.test(ac)
  && /RP_LEDGER\.scopeKey\(/.test(ac)
  && ac.includes('runId == null ? "imported" : runId'));
t("条目有 data-id 与事件监听，不内联 onclick",
  ac.includes("data-ledger-act=") && ac.includes('data-id="${esc(id)}"')
  && ac.includes('addEventListener("click"') && /btn\.getAttribute\("data-id"\)/.test(ac));
t("active 条目按到期优先/最近排序",
  /RP_LEDGER\.activeItems\(ledger\)\.slice\(\)\.sort\(/.test(ac)
  && ac.includes("a.到期锚") && ac.includes("updatedAt ||") );

const panelStart = ac.indexOf("/* ============ 事件账本 · 刻度");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1e. 2026-12-18 事件账本 · 刻度");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
t("账本面板与档案区块无新增内联事件",
  panelBlock.length > 0 && archiveBlock.length > 0
  && !/\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock));
t("账本动态文本走 esc/textContent（无裸插值）",
  panelBlock.includes("${esc(id)}") && panelBlock.includes("${esc(type)}")
  && panelBlock.includes("${esc(cause)}") && panelBlock.includes("${esc(status)}")
  && panelBlock.includes("${esc(due || \"无\")}")
  && panelBlock.includes("el.textContent = msg || \"\"")
  && !/\$\{\s*(id|type|cause|status|due|age|raw|scope|next)\s*\}/.test(panelBlock));
t("账本展示 id/类型/事由/现状/到期锚/已过天数",
  archiveBlock.length > 0 && panelBlock.includes("RP_LEDGER.ageDays")
  && panelBlock.includes("<b>事由</b>") && panelBlock.includes("<b>现状</b>")
  && panelBlock.includes("到期锚：") && panelBlock.includes("已过 "));
t("捕获入口与两个条目按钮文案齐全",
  ac.includes("解析并加入") && ac.includes(">了结</button>")
  && ac.includes(">滚周期</button>"));

console.log(`ledger_wire: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
