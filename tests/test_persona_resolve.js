const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
/* 角色变化三期: RP_STAGE 按阶段解析画像 + 知识边界 + prompt 注入 */
const store = {};
const localStorage = {
  getItem: k => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: k => { delete store[k]; },
};
const ctx = {localStorage, console};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/persona_resolve.js", "utf8"), ctx, {filename: "rp/persona_resolve.js"});
vm.runInContext(fs.readFileSync(WWW + "/rp/prompt.js", "utf8"), ctx, {filename: "rp/prompt.js"});
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const S = vm.runInContext("RP_STAGE", ctx);

const card = {
  name: "林远",
  fields: {
    core_identity: "苏清禾之子",
    appearance_feature: "清瘦青年, 眼下青黑",
    soul_goal: "护住家人",
    age_stage: "青年",
    key_bonds: "母亲苏清禾(关系复杂)",
  },
  stages: [
    {stage_id: "幼年", age_range: "约12岁及以下", chunk_ids: ["c1"],
     overrides: {appearance_feature: "瘦小, 脸上有冻疮", soul_goal: "等妈妈回来",
                 key_bonds: "母亲苏清禾(唯一的依靠)"}},
    {stage_id: "青年", age_range: "约18-39岁", chunk_ids: ["c2"],
     overrides: {appearance_feature: "清瘦青年, 眼下青黑"}},
  ],
  axes: [{axis_id: "mother", name: "对母亲的态度", type: "relational",
          poles: {neg: "怨恨", pos: "依恋"},
          phases: [{stage: "幼年", position: "强正极", desc: "母亲是唯一的光", anchor_events: ["e1"]},
                   {stage: "青年", position: "偏负极", desc: "得知改嫁后心寒", anchor_events: ["e2"]}]}],
  event_log: [
    {event_id: "e1", chunk: "c1", setting_stage: "幼年", summary: "母亲离家, 林远留守",
     knowledge_gained: ["母亲去了远方"]},
    {event_id: "e2", chunk: "c2", setting_stage: "青年", summary: "目睹母亲改嫁",
     knowledge_gained: ["母亲已改嫁"]},
  ],
};

// ---- resolveCard: 阶段覆盖 + 不改原卡 + age_stage 锚定 ----
const kid = S.resolveCard(card, "幼年");
t("幼年外貌被覆盖", kid.fields.appearance_feature.includes("冻疮"));
t("幼年目标被覆盖", kid.fields.soul_goal === "等妈妈回来");
t("未覆盖字段保留主档", kid.fields.core_identity === "苏清禾之子");
t("age_stage 锚到幼年", kid.fields.age_stage.startsWith("幼年"));
t("原卡未被改动", card.fields.appearance_feature.includes("清瘦青年"));
const adult = S.resolveCard(card, "青年");
t("青年外貌用青年覆盖", adult.fields.appearance_feature.includes("眼下青黑"));
t("不存在的阶段原样返回", S.resolveCard(card, "老年") === card);
t("无 stageId 原样返回", S.resolveCard(card, "") === card);
t("无 stages 的卡原样返回", S.resolveCard({name: "x", fields: {}}, "幼年").fields !== undefined);

// ---- renderStagePrompt: 轴位置 + 知识边界硬过滤 ----
const sp = S.renderStagePrompt(card, "幼年");
t("阶段段含阶段头", sp.includes("【人生阶段：幼年"));
t("轴位置取幼年相位", sp.includes("对母亲的态度") && sp.includes("强正极"));
t("轴位置不含青年相位", !sp.includes("心寒"));
t("已知含幼年事实", sp.includes("母亲去了远方"));
t("不知道含青年事实且标硬约束", sp.includes("尚不知道") && sp.includes("母亲已改嫁"));
t("未发生含青年事件", sp.includes("尚未发生") && sp.includes("目睹母亲改嫁"));
const spA = S.renderStagePrompt(card, "青年");
t("青年已知含两段事实", spA.includes("母亲去了远方") && spA.includes("母亲已改嫁"));
t("青年无不知道段", !spA.includes("尚不知道"));
t("无选段渲染为空", S.renderStagePrompt(card, "") === "");

// ---- knowledgeOf: 从 event_log 汇总(无 knowledge 字段时) ----
const kn = S.knowledgeOf(card);
t("知识汇总 2 条", kn.length === 2 && kn[1].since_stage === "青年");

// ---- 选择持久化 ----
S.setSel("jiumeng", "林远", "幼年");
t("选择可读回", S.getSel("jiumeng", "林远") === "幼年");
S.setSel("jiumeng", "林远", "");
t("清空选择回到综合", S.getSel("jiumeng", "林远") === "");

// ---- prompt 注入: buildMessages 带 stage 段且 fields 已解析 ----
const RP_PROMPT = vm.runInContext("RP_PROMPT", ctx);
const b = RP_PROMPT.buildMessages(kid, {
  novel: "旧梦怪诞", history: [], stage: sp,
}, {maxContext: 32768});
const sysText = b.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
t("prompt 含阶段段", sysText.includes("【人生阶段：幼年"));
t("prompt 人设用幼年外貌", sysText.includes("冻疮"));
t("prompt 不含青年知识", !sysText.includes("母亲已改嫁") || sysText.includes("尚不知道"));
const b0 = RP_PROMPT.buildMessages(card, {novel: "旧梦怪诞", history: []}, {maxContext: 32768});
const sys0 = b0.messages.filter(m => m.role === "system").map(m => m.content).join("\n");
t("未选段无阶段段(零回归)", !sys0.includes("【人生阶段"));

// ---- 自动切段 (走剧本整改三): 章节进度 -> 阶段推导 (夹具照林远真实数据形状) ----
const autoCard = {
  name: "林远", fields: {},
  stages: [
    {stage_id: "幼年", age_range: "约12岁及以下", chunk_ids: ["ch003", "ch004-1", "ch004-2", "ch005-1", "ch007", "ch013", "ch018"], overrides: {}},
    {stage_id: "少年", age_range: "约13-17岁", chunk_ids: ["ch005-2", "ch009", "ch019"], overrides: {}},
    {stage_id: "青年", age_range: "约18-39岁", chunk_ids: ["ch001", "ch006", "ch008", "ch010", "ch011", "ch012", "ch014", "ch015", "ch017-2"], overrides: {}},
  ],
};
const autoSecs = [
  {title: "乡村暑假与母亲归来", chunk_range: ["ch001", "ch005-2"]},
  {title: "老杨头异变与旧梦之门", chunk_range: ["ch006", "ch015"]},
  {title: "荆棘百合与母爱修正", chunk_range: ["ch017-1", "ch019"]},
];
t("chunkNum 解析", S.chunkNum("ch005-2") === 5002 && S.chunkNum("ch005") === 5000 && S.chunkNum("x") === -1);
t("自动: 第1章多数票幼年", S.autoStageId(autoCard, autoSecs, 0) === "幼年");
t("自动: 第2章青年", S.autoStageId(autoCard, autoSecs, 1) === "青年");
t("自动: 第3章同票取更晚阶段", S.autoStageId(autoCard, autoSecs, 2) === "青年");
t("自动: 未设章节为空", S.autoStageId(autoCard, autoSecs, -1) === "");
t("自动: 越界为空", S.autoStageId(autoCard, autoSecs, 9) === "");
t("自动: 无交集取最近阶段", S.stageForSection(autoCard, {chunk_range: ["ch002", "ch002"]}) === "幼年");
t("自动: 无阶段卡为空", S.autoStageId({name: "x"}, autoSecs, 0) === "");
S.setSel("jiumeng", "林远", "");
var effAuto = S.effectiveSel("jiumeng", "林远", autoCard, {sections: autoSecs, chapterIdx: 1});
t("effectiveSel 自动来源", effAuto.stageId === "青年" && effAuto.source === "auto");
S.setSel("jiumeng", "林远", "少年");
var effMan = S.effectiveSel("jiumeng", "林远", autoCard, {sections: autoSecs, chapterIdx: 1});
t("effectiveSel 手动优先于自动", effMan.stageId === "少年" && effMan.source === "manual");
S.setSel("jiumeng", "林远", "");
var effNone = S.effectiveSel("jiumeng", "林远", autoCard, null);
t("effectiveSel 无指针无阶段", effNone.stageId === "" && effNone.source === "");

console.log(`test_persona_resolve: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
