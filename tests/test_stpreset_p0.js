/* ST 预设剩余 P0 三件回归（2026-12-12）：
 *  1) ST 路径补齐经典路径已有的 ooc / tags / scene 段；标准 ST 预设没有这三个
 *     marker 时按经典序相对位置合成完整 marker（scene → persona → sysprompt →
 *     tags → ooc → charDescription）。
 *  2) worldInfoBefore 真正接线：世界书默认段进世界书前置槽；预设同时有
 *     worldInfoBefore/After 时只注入一次，且落在 before 槽；只有 after 时仍走
 *     after（向后兼容）；两个都没有时合成 worldInfoBefore，世界书不得静默丢失。
 *  3) Prompt 蓝图开关对 ST 路径生效：关掉的段在 ST 组装里不注入，也不合成空
 *     marker 节点；功能段（身份/核心/叙事者/末尾铁律）不受影响。
 *
 * 旧代码预期红：ST parts 没有 scene/ooc/tags、loreBefore 恒空、蓝图完全不参与
 * ST 分支。新代码应全绿。
 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkCtx(){
  const store = {};
  const localStorage = {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  };
  const ctx = {console, JSON, Math, Date, localStorage,
    setTimeout, clearTimeout, setInterval: () => 0, clearInterval(){}};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/prompt.js", "rp/preset.js"].forEach(f =>
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f}));
  return ctx;
}

const CARD = {
  name: "林远",
  fields: {
    core_identity: "旧梦村的年轻货郎",
    core_traits: "冷静寡言",
    soul_goal: "查明父亲失踪的真相",
    speech_style: "说话简短，爱用反问",
    background: "自幼在旧梦村长大，父亲三年前失踪。",
    appearance_feature: "清瘦，左眉有一道旧疤",
    action_pattern: "遇事先观察再开口",
  },
  tags: ["冷静", "寡言"],
  oocCorrections: [{prompt_injection_rule: "不要用现代网络词汇，不要提手机与互联网"}],
  scenario: "旧梦村依山傍水，村口有一棵老槐树。",
  flair: "narrative",
  exampleBlocks: [{turns: [{who: "char", text: "这戒指，你从哪儿得来的？"}]}],
};

const WB = [{name: "旧铁戒指", key: ["戒指"], content: "林家有一枚传了三代的旧铁戒指。"}];
const CTX = {
  novel: "旧梦", personaName: "阿哲",
  history: [{role: "user", content: "这枚戒指有什么来历？"}],
  worldbook: WB,
  sceneText: "村口老槐树下，黄昏的风卷着落叶。",
  memory: "玩家曾在祠堂里见过林远的父亲。",
  arc: "从怯懦货郎走向敢查真相的人。",
  stage: "【人生阶段】少年时期",
  relations: [{source_character: "林远", target_character: "林父", relationship_summary: "父子"}],
};

function P(id, prompts){ return {id: id, name: "P0 " + id, prompts: prompts}; }
function M(name, identifier){ return {name: name, role: "system", content: "",
  marker: true, identifier: identifier, enabled: true, group: "定位标记",
  injection_position: "", injection_depth: null}; }
function E(name, content){ return {name: name, role: "system", content: content,
  marker: false, identifier: "", enabled: true, group: "测试",
  injection_position: "", injection_depth: null}; }

/* 完整标准预设：两个世界书槽都在，前后各放一个锚点，便于断言注入位置 */
const FULL = P("t_p0_full", [
  E("总则", "总则内容ABC"),
  E("前段锚", "【前段锚】"),
  M("世界书前", "worldInfoBefore"),
  M("角色", "charDescription"),
  M("性格", "charPersonality"),
  M("场景", "scenario"),
  M("示例", "dialogueExamples"),
  E("中段锚", "【中段锚】"),
  M("世界书后", "worldInfoAfter"),
  E("后段锚", "【后段锚】"),
  M("历史", "chatHistory"),
  E("收尾", "【收尾规则】保持冷静。"),
]);

/* 极简预设：除角色/历史外没有任何 marker，检验合成完整性 */
const MIN = P("t_p0_min", [
  M("角色", "charDescription"),
  M("历史", "chatHistory"),
]);

/* worldInfoBefore 被关掉、worldInfoAfter 仍开：世界书应回落到 after，不得丢 */
const AFTER_ONLY = P("t_p0_after", [
  E("前段锚", "【前段锚】"),
  Object.assign(M("世界书前", "worldInfoBefore"), {enabled: false}),
  M("角色", "charDescription"),
  M("世界书后", "worldInfoAfter"),
  E("后段锚", "【后段锚】"),
  M("历史", "chatHistory"),
]);

let pass = 0, fail = 0;
const t = (name, fn) => {
  try{ fn(); pass++; }
  catch(e){ fail++; console.log("FAIL:", name, "-", e.message); }
};
const build = (ctx, preset, extra, budgetPreset) => {
  ctx.__card = CARD; ctx.__ctx = Object.assign({}, CTX, extra || {}); ctx.__p = preset;
  ctx.__bp = budgetPreset || "classic";
  return vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, {maxContext:32768, stPreset:__p, preset:__bp})", ctx);
};
const allText = b => b.messages.map(m => m.content).join("\n");
const count = (s, sub) => s.split(sub).length - 1;
const idx = (s, sub) => s.indexOf(sub);

/* ---------- 1) ST 路径补 ooc/tags/scene ---------- */
t("ST 路径含当前场景段", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, MIN));
  assert(all.includes("【当前场景（高权重）】"), "缺场景段头");
  assert(all.includes("村口老槐树下，黄昏的风卷着落叶。"), "缺场景正文");
});
t("ST 路径含 OOC 纠错段", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, MIN));
  assert(all.includes("【OOC 纠错（最高优先级，严格遵守）】"), "缺 OOC 段头");
  assert(all.includes("不要用现代网络词汇"), "缺 OOC 规则");
});
t("ST 路径含行为标签段", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, MIN));
  assert(all.includes("【行为标签】冷静、寡言"), "缺行为标签");
});
t("极简预设下三段按经典序合成在核心人设之前", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, MIN));
  const core = idx(all, "【核心人设】");
  assert(core >= 0, "缺核心人设");
  assert(idx(all, "【当前场景（高权重）】") < core, "场景应在核心之前");
  assert(idx(all, "【行为标签】") < core, "标签应在核心之前");
  assert(idx(all, "【OOC 纠错") < core, "OOC 应在核心之前");
  assert(idx(all, "【行为标签】") < idx(all, "【OOC 纠错"), "标签应在 OOC 之前（经典 pri 8→9）");
});
t("预设已有 scene/tags/ooc marker 时不重复注入", () => {
  const ctx = mkCtx();
  const P2 = P("t_p0_dup", [
    M("场景", "scene"), M("标签", "tags"), M("OOC", "ooc"),
    M("角色", "charDescription"), M("历史", "chatHistory"),
  ]);
  const all = allText(build(ctx, P2));
  assert.strictEqual(count(all, "【当前场景（高权重）】"), 1, "场景重复");
  assert.strictEqual(count(all, "【行为标签】"), 1, "标签重复");
  assert.strictEqual(count(all, "【OOC 纠错（最高优先级，严格遵守）】"), 1, "OOC 重复");
});
t("预设同名 marker 被关掉时仍合成启用槽位，不丢段", () => {
  const ctx = mkCtx();
  const P2 = P("t_p0_disabled_marker", [
    Object.assign(M("场景", "scene"), {enabled: false}),
    Object.assign(M("标签", "tags"), {enabled: false}),
    M("角色", "charDescription"), M("历史", "chatHistory"),
  ]);
  const all = allText(build(ctx, P2));
  assert(all.includes("【当前场景（高权重）】"), "被关的 scene marker 顶替了合成槽位");
  assert(all.includes("【行为标签】"), "被关的 tags marker 顶替了合成槽位");
  assert.strictEqual(count(all, "【当前场景（高权重）】"), 1, "场景重复");
  assert.strictEqual(count(all, "【行为标签】"), 1, "标签重复");
});

/* ---------- 2) worldInfoBefore 接线 ---------- */
t("世界书默认段进 worldInfoBefore（before 槽）", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, FULL));
  assert(all.includes("林家有一枚传了三代的旧铁戒指"), "世界书未注入");
  assert(idx(all, "【前段锚】") < idx(all, "林家有一枚传了三代的旧铁戒指"), "应在 before 锚之后");
  assert(idx(all, "林家有一枚传了三代的旧铁戒指") < idx(all, "【中段锚】"), "应落在 worldInfoBefore 槽（中段锚之前）");
});
t("同时有 before/after 时世界书只注入一次", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, FULL));
  assert.strictEqual(count(all, "林家有一枚传了三代的旧铁戒指"), 1, "世界书重复注入");
});
t("worldInfoBefore 被关时回落到 worldInfoAfter，不丢世界书", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, AFTER_ONLY));
  assert(all.includes("林家有一枚传了三代的旧铁戒指"), "回落后世界书丢失");
  assert.strictEqual(count(all, "林家有一枚传了三代的旧铁戒指"), 1, "回落后重复");
  assert(idx(all, "【前段锚】") < idx(all, "林家有一枚传了三代的旧铁戒指"), "应在 after 槽（前锚之后）");
});
t("预设两个世界书 marker 都没有时合成前置槽，世界书不丢", () => {
  const ctx = mkCtx();
  const all = allText(build(ctx, MIN));
  assert(all.includes("林家有一枚传了三代的旧铁戒指"), "无 marker 时世界书丢失");
  assert.strictEqual(count(all, "林家有一枚传了三代的旧铁戒指"), 1, "世界书重复");
});

/* ---------- 3) 蓝图开关对 ST 路径生效 ---------- */
t("关蓝图各段后 ST 路径不再注入对应内容", () => {
  const ctx = mkCtx();
  ["lore", "relations", "examples", "background", "appearance", "speech",
    "memory", "arc", "tags", "flair"].forEach(k =>
    vm.runInContext("RP_PROMPT.setBlueprintSeg(" + JSON.stringify(k) + ", false)", ctx));
  const all = allText(build(ctx, FULL));
  assert(!all.includes("林家有一枚传了三代的旧铁戒指"), "lore 未关");
  assert(!all.includes("父子"), "relations 未关");
  assert(!all.includes("这戒指，你从哪儿得来的"), "examples 未关");
  assert(!all.includes("自幼在旧梦村长大"), "background 未关");
  assert(!all.includes("依山傍水"), "scenario/background 未关");
  assert(!all.includes("左眉有一道旧疤"), "appearance 未关");
  assert(!all.includes("说话简短，爱用反问"), "speech 未关");
  assert(!all.includes("玩家曾在祠堂里见过林远的父亲"), "memory 未关");
  assert(!all.includes("从怯懦货郎走向敢查真相的人"), "arc 未关");
  assert(!all.includes("【行为标签】"), "tags 未关");
  assert(!all.includes(vm.runInContext("RP_PROMPT.FLAIR.narrative.instr", ctx)), "flair 未关");
  /* 关掉的段连空 marker 节点都不留（段头不应出现） */
  ["【背景】", "【说话方式】", "【对话示例】", "【人物关系】", "【长期记忆】",
    "【人物弧光】", "【行为标签】", "【外貌与举止】"].forEach(h =>
    assert(!all.includes(h), "空节点残留: " + h));
});
t("只关 tags 时 OOC/场景仍在（开关按段独立生效）", () => {
  const ctx = mkCtx();
  vm.runInContext("RP_PROMPT.setBlueprintSeg('tags', false)", ctx);
  const all = allText(build(ctx, FULL));
  assert(!all.includes("【行为标签】"), "tags 未关");
  assert(all.includes("【OOC 纠错（最高优先级，严格遵守）】"), "OOC 被误关");
  assert(all.includes("【当前场景（高权重）】"), "场景被误关");
});
t("只关 appearance 时核心人设仍在", () => {
  const ctx = mkCtx();
  vm.runInContext("RP_PROMPT.setBlueprintSeg('appearance', false)", ctx);
  const all = allText(build(ctx, FULL));
  assert(!all.includes("左眉有一道旧疤"), "appearance 未关");
  assert(all.includes("【核心人设】"), "核心人设被误关");
  assert(all.includes("冷静寡言"), "核心字段被误关");
});
t("关蓝图后功能段与叙事硬边界仍在", () => {
  const ctx = mkCtx();
  ["lore", "relations", "examples", "background", "appearance", "speech",
    "memory", "arc", "tags", "flair"].forEach(k =>
    vm.runInContext("RP_PROMPT.setBlueprintSeg(" + JSON.stringify(k) + ", false)", ctx));
  /* P1-5 后：叙事者只在 narr 预设注入；功能段/铁律/篇幅在 classic 预设下验证 */
  const b = build(ctx, FULL);
  const all = allText(b);
  assert(all.includes("你是林远"), "身份段被误关");
  assert(all.includes("【核心人设】"), "核心人设被误关");
  assert(all.includes("冷静寡言"), "核心字段被误关");
  assert(all.includes("【人生阶段】"), "阶段段被误关");
  assert(!all.includes("【叙事者模式】"), "classic 预算下 ST 不应注入叙事者");
  const last = b.messages[b.messages.length - 1];
  assert(last && last.role === "system", "末尾不是 system 压尾");
  assert(last.content.includes("【玩家行动铁律】"), "末尾缺玩家行动铁律");
  assert(last.content.includes("绝不描写玩家的任何身体动作"), "末尾缺具体禁令");
  assert(last.content.includes("人称：第二人称"), "末尾缺人称约定");
  assert(last.content.includes("【篇幅】"), "末尾缺篇幅下限");
  const bn = build(ctx, FULL, {}, "narr");
  const allN = allText(bn);
  assert(allN.includes("【叙事者模式】"), "narr 预设叙事者指令被误关");
  assert(allN.includes("6. 主角铁律"), "主角铁律被误关");
  assert(allN.includes("7. 旁白人称"), "旁白人称被误关");
});
t("蓝图恢复后 ST 路径重新注入", () => {
  const ctx = mkCtx();
  vm.runInContext("RP_PROMPT.setBlueprintSeg('lore', false)", ctx);
  const off = allText(build(ctx, FULL));
  assert(!off.includes("林家有一枚传了三代的旧铁戒指"), "关 lore 未生效");
  vm.runInContext("RP_PROMPT.restoreBlueprint(0)", ctx);
  const on = allText(build(ctx, FULL));
  assert(on.includes("林家有一枚传了三代的旧铁戒指"), "恢复后 lore 未回来");
});

/* ---------- 4) P0 prompt 预算回归 ---------- */
t("预算外 extraPrompt 计入 ST 预算快照且不会无限追加", () => {
  const ctx = mkCtx();
  const big = "追加规则".repeat(1800);
  const c = Object.assign({}, CTX, {extraPrompt: big});
  ctx.__card = CARD; ctx.__ctx = c; ctx.__p = MIN;
  const b = vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, {maxContext:2048, response:512, priming:200, stPreset:__p})", ctx);
  const extra = b.lastAssembly.segments.find(s => s.kind === "extraPrompt");
  assert(extra, "装配快照缺 extraPrompt");
  assert(extra.tokens < 11520, "超预算追加未裁剪/丢弃: " + extra.tokens);
  assert.strictEqual(extra.tokens, vm.runInContext("RP_PROMPT.estTokens(" + JSON.stringify(extra.text) + ")", ctx), "快照 token 与实际文本不符");
  assert(b.stats.sysTokens <= b.stats.avail, "extraPrompt 未计入系统预算");
});
t("核心人设超预算时保留可用核心字段而非整段丢弃", () => {
  const ctx = mkCtx();
  const c = Object.assign({}, CTX, {history: [], memory: "", relations: []});
  const card = Object.assign({}, CARD, {fields: Object.assign({}, CARD.fields,
    {core_identity: "核心开头标记" + "核心身份内容".repeat(180) + "核心结尾标记"})});
  ctx.__card = card; ctx.__ctx = c;
  const b = vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, {maxContext:2048, response:512, priming:200})", ctx);
  const all = allText(b);
  assert(all.includes("核心开头标记"), "核心段被整段丢弃");
  assert(all.includes("【核心人设】"), "核心段头丢失");
});
t("预算压力下记忆与关系硬约束保持完整", () => {
  const ctx = mkCtx();
  const c = Object.assign({}, CTX, {history: [], memory: "记忆事实".repeat(300),
    epistemicText: "【认知边界】林远未知父亲去向，不得将未知事实当作已知。",
    relations: [{source_character: "林远", target_character: "林父", relationship_summary: "父子".repeat(300)}]});
  ctx.__card = CARD; ctx.__ctx = c; ctx.__p = MIN;
  const b = vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, {maxContext:2048, response:512, priming:200, stPreset:__p})", ctx);
  const all = allText(b);
  assert(all.includes("不得编造未提及的往事细节。"), "记忆约束被截断");
  assert(all.includes("不得编造上面未列出的人物关系。"), "关系约束被截断");
  assert(all.includes("不得将未知事实当作已知。"), "认知边界被截断");
});

console.log(`stpreset_p0: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
