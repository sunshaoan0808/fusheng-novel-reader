/* 单聊审计 P1-3/P1-4/P1-5/P1-6 回归（prompt 层）。
 *  P1-3 最后指令自相矛盾：同一段既要求「描写玩家所作所为」又要求「绝不描写玩家动作」。
 *  P1-4 ST 路径丢记忆/关系/世界书三条反编造约束。
 *  P1-5 ST 路径无条件注入【叙事者模式】，覆盖预设风格。
 *  P1-6 动态关系永远被 slice(0,5) 截掉（合并层把动态关系放最后）。
 * 红：旧 prompt.js 四条都复现。绿：本文件全过。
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
  const ctx = {console, JSON, Math, Date, Object, Array, String, Number, RegExp,
    parseInt, parseFloat, setTimeout, clearTimeout, localStorage};
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  ["rp/lorebook.js", "rp/prompt.js", "rp/preset.js"].forEach(f =>
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, {filename: f}));
  vm.runInContext("globalThis.RP_PROMPT = RP_PROMPT;", ctx);
  return ctx;
}

function M(name, identifier){
  return {name, role: "system", content: "", marker: true, identifier,
    enabled: true, group: "定位标记", injection_position: "", injection_depth: null};
}
function E(name, content){
  return {name, role: "system", content, marker: false, identifier: "",
    enabled: true, group: "测试", injection_position: "", injection_depth: null};
}
const ST_PRESET = {name: "测试ST", prompts: [
  E("总则", "保持角色与时代。"),
  M("角色", "charDescription"),
  M("性格", "charPersonality"),
  M("场景", "scenario"),
  M("世界书前", "worldInfoBefore"),
  M("历史", "chatHistory"),
]};

const CARD = {name: "林远", fields: {
  core_identity: "旧梦村的年轻货郎", core_traits: "冷静寡言",
  speech_style: "说话简短", background: "自幼在旧梦村长大。",
}};
const WB = [{title: "旧铁戒指", trigger_keywords: ["戒指"], content: "林家有一枚传了三代的旧铁戒指。"}];
const CTX = {
  novel: "旧梦", personaName: "阿哲", memory: "玩家曾在祠堂里见过林远的父亲。",
  worldbook: WB, history: [{role: "user", content: "这枚戒指有什么来历？"}],
  relations: [{source_character: "林远", target_character: "林父", relationship_summary: "父子"}],
};

function build(ctx, ctxObj, budget){
  ctx.__card = CARD; ctx.__ctx = ctxObj; ctx.__budget = budget || {maxContext: 32768};
  return vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, __budget)", ctx);
}
const allText = b => b.messages.map(m => m.content || "").join("\n");

let pass = 0, fail = 0;
const t = (n, fn) => { try { fn(); pass++; } catch(e){ fail++; console.log("FAIL:", n, "-", e.message); } };

/* ---------- P1-3 最后指令不再自相矛盾 ---------- */
t("经典路径不再要求「描写玩家所作所为」", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 8192});
  const last = b.messages[b.messages.length - 1];
  assert(last.content.includes("所见所闻"), "保留所见所闻");
  assert(!last.content.includes("所作所为"), "仍含「所作所为」");
  assert(last.content.includes("玩家已经说出口、做出来的事所引发的外部变化"), "改成外部变化口径");
  assert(last.content.includes("【玩家行动铁律】"), "铁律仍在");
});

/* ---------- P1-4 ST 路径补三条约束 ---------- */
t("经典路径三条约束在位（基线）", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 8192});
  const all = allText(b);
  assert(all.includes("不得编造未提及的往事细节"), "记忆约束");
  assert(all.includes("不得编造上面未列出的人物关系"), "关系约束");
  assert(all.includes("不得编造书中未记载的设定细节"), "世界书约束");
});
t("ST 路径记忆段带反编造约束", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 32768, stPreset: ST_PRESET});
  const all = allText(b);
  assert(all.includes("【长期记忆】") && all.includes("不得编造未提及的往事细节"), "ST 记忆约束缺失");
});
t("ST 路径关系段带反编造约束", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 32768, stPreset: ST_PRESET});
  const all = allText(b);
  assert(all.includes("【人物关系】") && all.includes("不得编造上面未列出的人物关系"), "ST 关系约束缺失");
});
t("ST 路径世界书带反编造约束", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 32768, stPreset: ST_PRESET});
  const all = allText(b);
  assert(all.includes("旧铁戒指") && all.includes("不得编造书中未记载的设定细节"), "ST 世界书约束缺失");
});

/* ---------- P1-5 ST 不再无条件注入叙事者 ---------- */
t("ST + classic 预设: 不注入【叙事者模式】", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 32768, stPreset: ST_PRESET});
  const all = allText(b);
  assert(!all.includes("【叙事者模式】"), "非 narr 预设仍被强制叙事者");
  const last = b.messages[b.messages.length - 1];
  assert(last.content.includes("【玩家行动铁律】"), "铁律压尾不应丢");
});
t("ST + narr 预设: 仍注入【叙事者模式】", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 32768, stPreset: ST_PRESET, preset: "narr"});
  const all = allText(b);
  assert(all.includes("【叙事者模式】"), "narr 预设应保留叙事者");
  assert(all.includes("主角铁律（最高优先级）"), "叙事者硬边界仍在");
});
t("经典 classic 仍不注入叙事者（基线）", () => {
  const b = build(mkCtx(), Object.assign({}, CTX), {maxContext: 8192});
  assert(!allText(b).includes("【叙事者模式】"));
});

/* ---------- P1-6 动态关系优先于静态关系 ---------- */
t("动态关系在 9 条静态关系后仍能注入", () => {
  const rels = [];
  for(let i = 0; i < 9; i++) rels.push({
    source_character: "林远", target_character: "配角" + i,
    relationship_summary: "静态关系" + i,
  });
  rels.push({source_character: "林远", target_character: "林舟",
    relationship_summary: "渐生知己之情，愿意说些体己话", _dynamic: true});
  const b = build(mkCtx(), Object.assign({}, CTX, {relations: rels}), {maxContext: 8192});
  const all = allText(b);
  assert(all.includes("渐生知己之情"), "动态关系被 slice 截掉");
  assert(all.includes("静态关系0"), "静态关系不应整体消失");
});
t("同修状态摘要注入进度/错题/导师关系，且受固定预算限制", () => {
  const ctx = mkCtx();
  ctx.ND_STUDY = {
    lessons: () => [
      {id: "lesson-1", title: "人物关系课", origin: {bookId: "book-1"},
        tutorName: "吴用", pct: 42, done: 3, total: 7, due: 2, completed: false},
      {id: "lesson-other", title: "别的书", origin: {bookId: "book-2"},
        tutorName: "别的导师", pct: 99, done: 9, total: 9, due: 0, completed: true}
    ],
    wrongbookEntries: () => ({entries: [{lessonId: "lesson-1", lessonTitle: "人物关系课",
      kpTitle: "关系边界", count: 2, kindLabel: "概念混淆"}]})
  };
  const b = build(ctx, Object.assign({}, CTX, {runId: "book-1"}), {maxContext: 8192});
  const all = allText(b);
  assert(all.includes("【同修状态（来源：ND_STUDY"), "同修摘要缺失");
  assert(all.includes("人物关系课") && all.includes("42%"), "课程进度缺失");
  assert(all.includes("关系边界") && all.includes("概念混淆"), "错题摘要缺失");
  assert(all.includes("吴用（课程导师）"), "导师关系缺失");
  assert(!all.includes("别的书"), "无关书课程不应注入");
  const seg = b.lastAssembly.segments.find(x => x.kind === "study");
  assert(seg && seg.tokens <= 220, "同修段超过固定 token 上限");
  assert(b.lastAssembly.budget.sysTokens <= b.lastAssembly.budget.avail, "同修段突破现有 prompt 配额");
});

t("蒸馏卡的核心预算不被同修摘要挤出", () => {
  const ctx = mkCtx();
  ctx.ND_STUDY = {
    lessons: () => [{id: "lesson-1", title: "人物关系课", origin: {bookId: "book-1"}, tutorName: "吴用", pct: 42, done: 3, total: 7}],
    wrongbookEntries: () => ({entries: []})
  };
  const distillCard = Object.assign({}, CARD, {
    fields: Object.assign({}, CARD.fields, {
      core_identity: "旧梦村货郎", core_traits: "冷静寡言", speech_style: "说话简短",
      life_timeline: "自幼在旧梦村长大。", chunk_count: "1"
    }), sections: {core: true}
  });
  ctx.__card = distillCard;
  ctx.__ctx = Object.assign({}, CTX, {runId: "book-1"});
  ctx.__budget = {maxContext: 2048, response: 256, priming: 100};
  const b = vm.runInContext("RP_PROMPT.buildMessages(__card, __ctx, __budget)", ctx);
  const core = b.lastAssembly.segments.find(x => x.kind === "core");
  assert(core && core.included, "蒸馏核心段不应被同修摘要挤掉");
  assert(b.lastAssembly.budget.sysTokens <= b.lastAssembly.budget.avail, "蒸馏 prompt 超预算");
});

t("ST 预设也把同修摘要放在角色描述关系段，不丢失", () => {
  const ctx = mkCtx();
  ctx.ND_STUDY = {
    lessons: () => [{id: "lesson-1", title: "人物关系课", origin: {bookId: "book-1"}, tutorName: "吴用", pct: 42, done: 3, total: 7}],
    wrongbookEntries: () => ({entries: []})
  };
  const b = build(ctx, Object.assign({}, CTX, {runId: "book-1"}), {maxContext: 32768, stPreset: ST_PRESET});
  assert(allText(b).includes("【同修状态（来源：ND_STUDY"), "ST 预设缺少同修摘要");
});

t("动态关系超额时也优先于静态（只取 5 条）", () => {
  const rels = [];
  for(let i = 0; i < 9; i++) rels.push({
    source_character: "林远", target_character: "配角" + i,
    relationship_summary: "静态关系" + i,
  });
  for(let i = 0; i < 3; i++) rels.push({source_character: "林远", target_character: "新友" + i,
    relationship_summary: "动态关系" + i, _dynamic: true});
  const b = build(mkCtx(), Object.assign({}, CTX, {relations: rels}), {maxContext: 8192});
  const sec = allText(b).split("【人物关系】")[1] || "";
  const lines = sec.split("\n").filter(x => /^- 与/.test(x));
  assert(lines.length === 5, "关系条数应为 5，实际 " + lines.length);
  assert(lines.slice(0, 3).every(x => x.includes("动态关系")), "应优先注入动态关系");
  assert(lines.slice(3).every(x => x.includes("静态关系")), "不足 5 条动态时用静态补齐");
});

console.log(`\nsinglechat_prompt: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
