/* budget2: 蒸馏核心保底、预设文风份额、冲突优先级。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(){
  const ctx = {console, JSON, Math, Date, setTimeout, clearTimeout,
    setInterval: () => 0, clearInterval(){}};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/prompt.js", "rp/preset.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f});
  return ctx;
}
function marker(name, identifier){
  return {name, role: "system", content: "", marker: true, identifier,
    enabled: true, group: "定位标记"};
}
function entry(name, content){
  return {name, role: "system", content, marker: false, enabled: true, group: "文风"};
}
function preset(entries){
  return {id: "budget2", name: "预算冲突预设", prompts: entries};
}
function build(ctx, card, p, maxContext = 4096, runId = "distill_pkg1"){
  ctx.__card = card; ctx.__preset = p; ctx.__maxContext = maxContext; ctx.__runId = runId;
  return vm.runInContext(`RP_PROMPT.buildMessages(__card, {
    runId: __runId, novel: "测试书", personaName: "玩家",
    history: [], worldbook: [], relations: []
  }, {maxContext: __maxContext, response: 512, priming: 200, stPreset: __preset})`, ctx);
}
function allText(b){ return b.messages.map(m => m.content).join("\n"); }
function segmentTokens(b, kind){
  return b.lastAssembly.segments.filter(s => s.kind === kind && s.included)
    .reduce((n, s) => n + s.tokens, 0);
}

const CARD = {
  name: "蒸馏角色",
  _distill: {core_identity: "蒸馏核心身份"},
  fields: {
    core_identity: "蒸馏核心身份" + "身份证据".repeat(70),
    core_traits: "蒸馏核心性格" + "性格证据".repeat(70),
    speech_style: "蒸馏核心说话方式" + "语言证据".repeat(70),
    appearance_feature: "蒸馏外貌信息" + "外貌证据".repeat(260)
  }
};
const HUGE_STYLE = "预设文风规则".repeat(1800);
const PRESET = preset([
  entry("长文风", HUGE_STYLE),
  marker("角色", "charDescription"),
  marker("历史", "chatHistory")
]);
const REAL_PRESET = JSON.parse(fs.readFileSync("tests/fixtures/mom-2.4.json", "utf8"));

let pass = 0, fail = 0;
function t(name, fn){
  try { fn(); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, "-", e.message); }
}

t("蒸馏核心在大预设冲突下仍保留", () => {
  const ctx = mkCtx();
  const b = build(ctx, CARD, PRESET);
  const text = allText(b);
  assert(text.includes("蒸馏核心身份"), "核心身份被预设挤掉");
  assert(text.includes("蒸馏核心性格"), "核心性格被预设挤掉");
});

t("预设静态条目只占文风份额", () => {
  const ctx = mkCtx();
  const b = build(ctx, CARD, PRESET);
  const policy = vm.runInContext("RP_PROMPT.BUDGET_POLICY", ctx);
  assert(policy && policy.presetStyleRatio === 0.25, "缺少 25% 文风份额策略");
  const stAvail = b.lastAssembly.budget.stAvail;
  const styleTokens = segmentTokens(b, "stPreset");
  assert(styleTokens <= Math.floor(stAvail * policy.presetStyleRatio) + 2,
    `文风条目超额: ${styleTokens}/${stAvail}`);
  assert(styleTokens > 0, "文风条目被完全吞掉");
});

t("蒸馏核心与预设冲突时按蒸馏包优先", () => {
  const ctx = mkCtx();
  const b = build(ctx, CARD, PRESET);
  const policy = vm.runInContext("RP_PROMPT.BUDGET_POLICY", ctx);
  const core = b.lastAssembly.segments.find(s => s.kind === "charDesc" && s.included);
  assert(core, "缺少角色核心段快照");
  const stAvail = b.lastAssembly.budget.stAvail;
  assert(core.tokens >= Math.floor(stAvail * policy.distillCoreRatio) - 2,
    `蒸馏核心未达保底: ${core.tokens}/${stAvail}`);
  assert(b.stats.sysTokens <= b.stats.avail, "系统提示超出输入预算");
});

t("预算充足时预设也不能越过文风份额", () => {
  const ctx = mkCtx();
  const b = build(ctx, CARD, PRESET, 32768);
  const policy = vm.runInContext("RP_PROMPT.BUDGET_POLICY", ctx);
  const styleTokens = segmentTokens(b, "stPreset");
  assert(styleTokens <= Math.floor(b.lastAssembly.budget.stAvail * policy.presetStyleRatio) + 2,
    `预算充足时文风条目超额: ${styleTokens}/${b.lastAssembly.budget.stAvail}`);
});

t("存量内置蒸馏卡无标记时按真实字段形状识别并保住核心", () => {
  const ctx = mkCtx();
  const card = JSON.parse(fs.readFileSync("www/data/rp_cards_honglou_full.json", "utf8"))
    .find(item => item.name === "林黛玉");
  assert(card && !card._distill, "夹具应为无 _distill 的内置卡");
  const b = build(ctx, card, PRESET, 4096, "honglou_full");
  const text = allText(b);
  assert(text.includes("巡盐御史林如海与贾敏之独女"), "真实蒸馏身份没有进入 prompt");
  assert(text.includes("说话方式") || b.lastAssembly.segments.some(s => s.kind === "speech" && s.included),
    "真实蒸馏卡核心说话段被预设挤掉");
});

t("life_timeline 正文在四档真实预设 prompt 中可见", () => {
  const card = JSON.parse(fs.readFileSync("www/data/rp_cards_honglou_full.json", "utf8"))
    .find(item => item.name === "林黛玉");
  for(const maxContext of [32768, 8192, 4096, 2048]){
    const ctx = mkCtx();
    const b = build(ctx, card, REAL_PRESET, maxContext, "honglou_full");
    assert(allText(b).includes("五岁丧母"), `${maxContext} 档 life_timeline 正文未进入最终 prompt`);
  }
});

console.log(`budget2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
