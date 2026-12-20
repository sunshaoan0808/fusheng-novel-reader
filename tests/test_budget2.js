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
function build(ctx, card, p){
  ctx.__card = card; ctx.__preset = p;
  return vm.runInContext(`RP_PROMPT.buildMessages(__card, {
    runId: "distill_pkg1", novel: "测试书", personaName: "玩家",
    history: [], worldbook: [], relations: []
  }, {maxContext: 4096, response: 512, priming: 200, stPreset: __preset})`, ctx);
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
    core_identity: "蒸馏核心身份",
    core_traits: "蒸馏核心性格",
    speech_style: "蒸馏核心说话方式",
    appearance_feature: "蒸馏外貌信息"
  }
};
const HUGE_STYLE = "预设文风规则".repeat(1800);
const PRESET = preset([
  entry("长文风", HUGE_STYLE),
  marker("角色", "charDescription"),
  marker("历史", "chatHistory")
]);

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
  const post = vm.runInContext("RP_PROMPT.postInstructions('蒸馏角色')", ctx) + "\n" +
    vm.runInContext("RP_PROMPT.PRESETS.classic.lengthFloor ? RP_PROMPT.PRESETS.classic.lengthFloor : ''", ctx);
  const stAvail = b.lastAssembly.budget.avail - vm.runInContext("RP_PROMPT.estTokens", ctx)(post) - 32;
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
  const post = vm.runInContext("RP_PROMPT.postInstructions('蒸馏角色')", ctx) + "\n" +
    vm.runInContext("RP_PROMPT.PRESETS.classic.lengthFloor ? RP_PROMPT.PRESETS.classic.lengthFloor : ''", ctx);
  const stAvail = b.lastAssembly.budget.avail - vm.runInContext("RP_PROMPT.estTokens", ctx)(post) - 32;
  assert(core.tokens >= Math.floor(stAvail * policy.distillCoreRatio) - 2,
    `蒸馏核心未达保底: ${core.tokens}/${stAvail}`);
  assert(b.stats.sysTokens <= b.stats.avail, "系统提示超出输入预算");
});

console.log(`budget2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
