/* RP_RULES 写作规则库 / 资料方案 / 快捷指令 单测（纯 Node，无依赖）。
 * 用法: node tests/test_rules.js
 * 覆盖：类型默认/模板替换/切换保留自定义问题、normalize 容错与 clamp、
 * 方案解析优先级与空方案不回退、card scope 过滤、注入分组与文本、
 * 快捷指令三态与 once 消费、导入导出往返与严格拒绝、存储损坏/clear。 */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; }
  catch (e) {
    fail++;
    console.log("FAIL: " + name + " :: " + (e && e.message || e));
  }
}
function mkStore() {
  const m = {};
  let sets = 0;
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { sets++; m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    clear() { for (const k in m) delete m[k]; },
    _dump() { return m; },
    _sets() { return sets; }
  };
}

const store = mkStore();
global.localStorage = store;
const R = require(path.join(__dirname, "..", "www", "rp", "rules.js"));

/* ---------- 1. 类型默认 / 模板 / 切换 ---------- */
t("三类默认 position/role/depth", () => {
  const dStyle = R.ruleDefaults("style");
  const dRest = R.ruleDefaults("restriction");
  const dOther = R.ruleDefaults("other");
  assert.strictEqual(dStyle.position, "prompt");
  assert.strictEqual(dStyle.role, "system");
  assert.strictEqual(dStyle.depth, 0);
  assert.strictEqual(dRest.position, "chat");
  assert.strictEqual(dRest.role, "system");
  assert.strictEqual(dRest.depth, 0);
  assert.strictEqual(dOther.position, "before");
  assert.strictEqual(dOther.role, "system");
  assert.strictEqual(dOther.depth, 0);
  assert.deepStrictEqual(dStyle, R.RULE_TYPE_DEFAULTS.style);
  // ruleDefaults 每次返回副本，修改不污染默认表
  dStyle.position = "chat";
  assert.strictEqual(R.RULE_TYPE_DEFAULTS.style.position, "prompt");
});

t("三类 autoQuestion 模板含 {{name}} 与语义关键词", () => {
  const s = R.RULE_TYPE_DEFAULTS.style.autoQuestion;
  const r = R.RULE_TYPE_DEFAULTS.restriction.autoQuestion;
  const o = R.RULE_TYPE_DEFAULTS.other.autoQuestion;
  assert.ok(s.includes("{{name}}") && /语言|节奏|描写/.test(s));
  assert.ok(r.includes("{{name}}") && /具体执行/.test(r) && /避免违反/.test(r));
  assert.ok(o.includes("{{name}}") && /如何体现/.test(o));
  assert.notStrictEqual(s, r);
  assert.notStrictEqual(r, o);
});

t("createRule 形状完整并应用类型默认", () => {
  const r = R.createRule("克制文风", "style");
  assert.ok(typeof r.id === "string" && r.id.length > 0);
  assert.strictEqual(r.name, "克制文风");
  assert.strictEqual(r.groupId, "");
  assert.strictEqual(r.type, "style");
  assert.strictEqual(r.content, "");
  assert.strictEqual(r.enabled, true);
  assert.strictEqual(r.scope, "global");
  assert.strictEqual(r.characterKey, "");
  assert.strictEqual(r.position, "prompt");
  assert.strictEqual(r.depth, 0);
  assert.strictEqual(r.role, "system");
  assert.strictEqual(r.addToCheck, false);
  assert.strictEqual(r.autoQuestion, R.RULE_TYPE_DEFAULTS.style.autoQuestion);
  assert.notStrictEqual(R.createRule("a", "style").id, R.createRule("b", "style").id);
});

t("renderAutoQuestion 替换全部 {{name}}（含空白写法）", () => {
  const r = R.createRule("克制文风", "style");
  const q = R.renderAutoQuestion(r);
  assert.ok(!q.includes("{{name}}"));
  assert.ok(q.includes("克制文风"));
  assert.strictEqual(
    R.renderAutoQuestion({ name: "慢节奏", type: "other", autoQuestion: "A{{name}}B{{ name }}C" }),
    "A慢节奏B慢节奏C"
  );
});

t("applyTypeDefaults 默认问题随类型切换且不改原对象", () => {
  const src = R.createRule("克制", "style");
  const ch = R.applyTypeDefaults(src, "restriction");
  assert.strictEqual(ch.type, "restriction");
  assert.strictEqual(ch.position, "chat");
  assert.strictEqual(ch.depth, 0);
  assert.strictEqual(ch.role, "system");
  assert.strictEqual(ch.autoQuestion, R.RULE_TYPE_DEFAULTS.restriction.autoQuestion);
  // 原对象保持不变
  assert.strictEqual(src.type, "style");
  assert.strictEqual(src.position, "prompt");
});

t("applyTypeDefaults 自定义问题保留", () => {
  const src = R.createRule("克制", "style");
  src.autoQuestion = "自定义问题：{{name}} 是否保持冷静？";
  const ch = R.applyTypeDefaults(src, "restriction");
  assert.strictEqual(ch.type, "restriction");
  assert.strictEqual(ch.position, "chat");
  assert.strictEqual(ch.autoQuestion, "自定义问题：{{name}} 是否保持冷静？");
  assert.strictEqual(R.renderAutoQuestion(ch), "自定义问题：克制 是否保持冷静？");
});

/* ---------- 2. normalizeRule 容错 ---------- */
t("normalizeRule 容错：null/非对象补全全部字段", () => {
  const r = R.normalizeRule(null);
  ["id", "name", "groupId", "type", "content", "enabled", "scope", "characterKey",
    "position", "depth", "role", "addToCheck", "autoQuestion"].forEach(k => {
      assert.ok(Object.prototype.hasOwnProperty.call(r, k), "缺少字段 " + k);
    });
  assert.strictEqual(r.type, "other");
  assert.strictEqual(r.position, "before");
  assert.strictEqual(r.role, "system");
  assert.strictEqual(r.enabled, true);
  assert.strictEqual(r.addToCheck, false);
  assert.strictEqual(r.scope, "global");
  assert.strictEqual(r.characterKey, "");
  assert.strictEqual(r.depth, 0);
  assert.ok(typeof r.id === "string" && r.id.length > 0);
});

t("normalizeRule 非法 type/position/role/scope fallback", () => {
  const a = R.normalizeRule({
    id: 7, name: 123, type: "bogus", position: "nowhere", role: "root",
    scope: "weird", groupId: 9, characterKey: 456, enabled: "false",
    addToCheck: 1, content: 789, depth: "3"
  });
  assert.strictEqual(a.id, "7");
  assert.strictEqual(a.name, "123");
  assert.strictEqual(a.type, "other");
  assert.strictEqual(a.position, "before");
  assert.strictEqual(a.role, "system");
  assert.strictEqual(a.scope, "global");
  assert.strictEqual(a.groupId, "9");
  assert.strictEqual(a.characterKey, "456");
  assert.strictEqual(a.enabled, false);
  assert.strictEqual(a.addToCheck, true);
  assert.strictEqual(a.content, "789");
  assert.strictEqual(a.depth, 3);
  // 非法 position 跟着合法类型默认走
  const b = R.normalizeRule({ type: "restriction", position: "bogus" });
  assert.strictEqual(b.position, "chat");
  const c = R.normalizeRule({ type: "style", role: "assistant" });
  assert.strictEqual(c.role, "assistant");
  assert.strictEqual(c.position, "prompt");
  assert.strictEqual(R.normalizeRule({ scope: "card", characterKey: 42 }).characterKey, "42");
});

t("normalizeRule depth clamp", () => {
  assert.strictEqual(R.normalizeRule({ depth: -5 }).depth, 0);
  assert.strictEqual(R.normalizeRule({ depth: "abc" }).depth, 0);
  assert.strictEqual(R.normalizeRule({ depth: 2.9 }).depth, 2);
  assert.strictEqual(R.normalizeRule({ depth: 1e9 }).depth, 999);
  assert.strictEqual(R.normalizeRule({ depth: NaN }).depth, 0);
});

t("normalizeState / normalizePlan 容错与未知字段忽略", () => {
  const s = R.normalizeState({
    rules: [{ type: "style", content: "x", secret: "k" }, null, "bad"],
    groups: [{ name: "组" }, 3],
    quickInstructions: [{ id: "q1", name: "指令", content: "内容", extra: 1 }],
    pendingInstructionIds: ["q1", "q1", "", 5],
    persistentInstructionIds: ["q2"],
    extra: "ignored"
  });
  assert.strictEqual(s.version, 1);
  assert.strictEqual(s.rules.length, 1);
  assert.strictEqual(s.rules[0].secret, undefined);
  assert.strictEqual(s.groups.length, 1);
  assert.ok(s.groups[0].id);
  assert.strictEqual(s.quickInstructions[0].extra, undefined);
  assert.deepStrictEqual(s.pendingInstructionIds, ["q1", "5"]);
  assert.deepStrictEqual(s.persistentInstructionIds, ["q2"]);
  assert.strictEqual(s.extra, undefined);
  const es = R.emptyState();
  assert.deepStrictEqual(es, {
    version: 1, rules: [], groups: [], quickInstructions: [],
    pendingInstructionIds: [], persistentInstructionIds: [], updatedAt: ""
  });
  const p = R.normalizePlan({ name: 9, ruleIds: ["a", "a", "", "b"], enabledByDefault: "yes",
    boundCharacterKeys: [1, "1"], unknown: 1 });
  assert.strictEqual(p.name, "9");
  assert.deepStrictEqual(p.ruleIds, ["a", "b"]);
  assert.strictEqual(p.enabledByDefault, true);
  assert.deepStrictEqual(p.boundCharacterKeys, ["1"]);
  assert.strictEqual(p.unknown, undefined);
  assert.ok(typeof p.id === "string" && p.id.length > 0);
});

/* ---------- 3. resolveRules 方案优先级 / 过滤 ---------- */
function rule(id, patch) {
  return R.normalizeRule(Object.assign({ id, name: id, type: "other", content: "内容-" + id }, patch || {}));
}
function fixture() {
  const rules = [
    rule("lib1"),
    rule("libEmpty", { content: "   " }),
    rule("libDisabled", { enabled: false }),
    rule("libCardA", { scope: "card", characterKey: "A" }),
    rule("libCardB", { scope: "card", characterKey: "B" }),
    rule("pFirst"),
    rule("pSecond"),
    rule("pDisabled", { enabled: false }),
    rule("pEmpty", { content: "" }),
    rule("pCardB", { scope: "card", characterKey: "B" })
  ];
  const state = R.normalizeState({ rules });
  const plans = [
    R.normalizePlan({ id: "planChar", name: "角色方案", boundCharacterKeys: ["A"],
      ruleIds: ["pSecond", "missing", "pDisabled", "pEmpty", "pCardB", "pFirst"] }),
    R.normalizePlan({ id: "planDefault", name: "默认方案", enabledByDefault: true,
      ruleIds: ["pFirst", "libCardB", "pSecond"] }),
    R.normalizePlan({ id: "planEmpty", name: "空方案", boundCharacterKeys: ["Empty"],
      ruleIds: [] }),
    R.normalizePlan({ id: "planAllOff", name: "全禁用方案", boundCharacterKeys: ["Off"],
      ruleIds: ["pDisabled", "pEmpty", "missing"] })
  ];
  return { state, plans };
}

t("resolveRules 角色绑定 > 默认方案 > 总库", () => {
  const { state, plans } = fixture();
  const a = R.resolveRules(state, plans, "A");
  assert.strictEqual(a.source, "character");
  assert.deepStrictEqual(a.rules.map(r => r.id), ["pSecond", "pFirst"]);
  const c = R.resolveRules(state, plans, "C");
  assert.strictEqual(c.source, "default");
  assert.deepStrictEqual(c.rules.map(r => r.id), ["pFirst", "pSecond"]);
  // libCardB 在默认方案里：匹配 B 时纳入，C 时因 card scope 被过滤
  const b = R.resolveRules(state, plans, "B");
  assert.strictEqual(b.source, "default");
  assert.deepStrictEqual(b.rules.map(r => r.id), ["pFirst", "libCardB", "pSecond"]);
});

t("resolveRules 命中空方案/全禁用方案不回退总库", () => {
  const { state, plans } = fixture();
  const empty = R.resolveRules(state, plans, "Empty");
  assert.strictEqual(empty.source, "character");
  assert.deepStrictEqual(empty.rules, []);
  const off = R.resolveRules(state, plans, "Off");
  assert.strictEqual(off.source, "character");
  assert.deepStrictEqual(off.rules, []);
  // 即使没有 default 方案，空方案也不回退总库
  const noDefault = plans.filter(p => !p.enabledByDefault);
  const empty2 = R.resolveRules(state, noDefault, "Empty");
  assert.strictEqual(empty2.source, "character");
  assert.deepStrictEqual(empty2.rules, []);
});

t("resolveRules 总库路径过滤禁用/空内容并尊重 card scope", () => {
  const state = R.normalizeState({ rules: [
    rule("g1"), rule("empty", { content: " \n " }), rule("off", { enabled: false }),
    rule("cardA", { scope: "card", characterKey: "A" }),
    rule("cardEmptyKey", { scope: "card", characterKey: "" })
  ] });
  const a = R.resolveRules(state, [], "A");
  assert.strictEqual(a.source, "library");
  assert.deepStrictEqual(a.rules.map(r => r.id), ["g1", "cardA"]);
  const b = R.resolveRules(state, [], "B");
  assert.strictEqual(b.source, "library");
  assert.deepStrictEqual(b.rules.map(r => r.id), ["g1"]);
  const none = R.resolveRules(state, [], "");
  assert.strictEqual(none.source, "library");
  assert.deepStrictEqual(none.rules.map(r => r.id), ["g1"]);
  // characterKey 数字按 String 比较
  const n = R.resolveRules(state, [], 123);
  assert.strictEqual(n.source, "library");
});

t("resolveRules 方案无匹配时回退总库（plans 空/未启用）", () => {
  const state = R.normalizeState({ rules: [
    rule("lib1"), rule("libEmpty", { content: "  " }), rule("libOff", { enabled: false }),
    rule("libCardA", { scope: "card", characterKey: "A" })
  ] });
  const onlyOther = [R.normalizePlan({ id: "p", boundCharacterKeys: ["Z"], ruleIds: ["pFirst"] })];
  const res = R.resolveRules(state, onlyOther, "A");
  assert.strictEqual(res.source, "library");
  assert.deepStrictEqual(res.rules.map(r => r.id), ["lib1", "libCardA"]);
  const none = R.resolveRules(state, onlyOther, "Y");
  assert.strictEqual(none.source, "library");
  assert.deepStrictEqual(none.rules.map(r => r.id), ["lib1"]);
});

/* ---------- 4. 注入分组与渲染 ---------- */
t("groupForInjection 按规则数组顺序分组 before/prompt/chat", () => {
  const o1 = R.createRule("资料一", "other");
  o1.content = "资料内容";
  const s1 = R.createRule("文风一", "style");
  s1.content = "文风内容";
  const r1 = R.createRule("限制一", "restriction");
  r1.content = "限制内容";
  const s2 = R.createRule("文风二", "style");
  s2.content = "第二文风";
  const o2 = R.createRule("资料二", "other");
  o2.content = "第二资料";
  const g = R.groupForInjection([o1, s1, r1, s2, o2]);
  assert.deepStrictEqual(g.before.map(x => x.rule.name), ["资料一", "资料二"]);
  assert.deepStrictEqual(g.prompt.map(x => x.rule.name), ["文风一", "文风二"]);
  assert.deepStrictEqual(g.chat.map(x => x.rule.name), ["限制一"]);
  const first = g.before[0];
  assert.ok(first.rule && first.text && first.header);
  assert.strictEqual(first.header, "【其他资料：资料一】");
  assert.strictEqual(first.header, first.text.split("\n")[0]);
  assert.strictEqual(first.text, R.renderRuleText(o1));
  // 非法 position 回退到类型默认分组
  const bad = R.normalizeRule({ name: "x", type: "style", position: "nope", content: "c" });
  const g2 = R.groupForInjection([bad]);
  assert.strictEqual(g2.prompt.length, 1);
  assert.strictEqual(g2.before.length + g2.chat.length, 0);
});

t("renderRuleText 三类标题与固定引导语精确匹配", () => {
  const style = R.normalizeRule({ name: "克制", type: "style", content: "少用形容词" });
  const rest = R.normalizeRule({ name: "禁剧透", type: "restriction", content: "不得剧透" });
  const other = R.normalizeRule({ name: "设定", type: "other", content: "魔法需代价" });
  assert.strictEqual(R.renderRuleText(style),
    "【文风：克制】\n以下写作规范必须落实到措辞、句式、节奏、叙事视角与描写方式，不要在正文中解释：\n少用形容词");
  assert.strictEqual(R.renderRuleText(rest),
    "【强制限制：禁剧透】\n以下限制必须优先落实，不得忽略、弱化或绕开：\n不得剧透");
  assert.strictEqual(R.renderRuleText(other),
    "【其他资料：设定】\n以下资料需要参考落实，不要在正文中复述：\n魔法需代价");
});

t("renderRuleText 原样输出标题/内容，不做 HTML 转义", () => {
  const r = R.normalizeRule({ name: "<b>&名</b>", type: "other", content: "<script>alert(1)</script> & x" });
  const text = R.renderRuleText(r);
  assert.ok(text.includes("【其他资料：<b>&名</b>】"));
  assert.ok(text.includes("<script>alert(1)</script> & x"));
  const g = R.groupForInjection([r]);
  assert.strictEqual(g.before[0].header, "【其他资料：<b>&名</b>】");
});

/* ---------- 5. 快捷指令三态 ---------- */
function quickState() {
  return R.normalizeState({
    quickInstructions: [
      { id: "q1", name: "一", content: "指令甲" },
      { id: "q2", name: "二", content: "" },
      { id: "q3", name: "三", content: "指令丙" },
      { id: "q4", name: "四", content: "   " }
    ]
  });
}
t("快捷指令默认 off；set once/always 状态与纯函数不改原状态", () => {
  const base = quickState();
  assert.strictEqual(R.instructionMode(base, "q1"), "off");
  assert.strictEqual(R.instructionMode(base, "missing"), "off");
  const s1 = R.setInstructionMode(base, "q1", "once");
  assert.strictEqual(R.instructionMode(s1, "q1"), "once");
  assert.deepStrictEqual(s1.pendingInstructionIds, ["q1"]);
  assert.deepStrictEqual(base.pendingInstructionIds, []);
  const s2 = R.setInstructionMode(s1, "q3", "always");
  assert.strictEqual(R.instructionMode(s2, "q3"), "always");
  assert.deepStrictEqual(s2.persistentInstructionIds, ["q3"]);
  assert.deepStrictEqual(s2.pendingInstructionIds, ["q1"]);
  // always→once 移除 persistent；once→off 移除 pending
  const s3 = R.setInstructionMode(s2, "q3", "once");
  assert.strictEqual(R.instructionMode(s3, "q3"), "once");
  assert.deepStrictEqual(s3.persistentInstructionIds, []);
  const s4 = R.setInstructionMode(s3, "q1", "off");
  assert.strictEqual(R.instructionMode(s4, "q1"), "off");
  assert.deepStrictEqual(s4.pendingInstructionIds, ["q3"]);
});

t("快捷指令非法 mode 不改变状态", () => {
  const s = R.setInstructionMode(quickState(), "q1", "once");
  const bad = R.setInstructionMode(s, "q1", "sometimes");
  assert.strictEqual(R.instructionMode(bad, "q1"), "once");
  assert.deepStrictEqual(bad.pendingInstructionIds, ["q1"]);
  assert.deepStrictEqual(bad.persistentInstructionIds, []);
  const bad2 = R.setInstructionMode(s, "q1", null);
  assert.strictEqual(R.instructionMode(bad2, "q1"), "once");
});

t("consumeOnceInstructions 只取 pending 非空、清空 pending、保留 always", () => {
  let s = quickState();
  s = R.setInstructionMode(s, "q1", "once");
  s = R.setInstructionMode(s, "q2", "once");
  s = R.setInstructionMode(s, "q3", "always");
  s = R.setInstructionMode(s, "q4", "once");
  const beforeSets = store._sets();
  const out = R.consumeOnceInstructions(s);
  assert.deepStrictEqual(out.texts, ["指令甲"]);
  assert.deepStrictEqual(out.state.pendingInstructionIds, []);
  assert.deepStrictEqual(out.state.persistentInstructionIds, ["q3"]);
  assert.strictEqual(R.instructionMode(out.state, "q3"), "always");
  assert.strictEqual(R.instructionMode(out.state, "q1"), "off");
  // 纯函数：原 state 不被改，且不写 localStorage/聊天记录
  assert.deepStrictEqual(s.pendingInstructionIds, ["q1", "q2", "q4"]);
  assert.strictEqual(store._sets(), beforeSets);
  const again = R.consumeOnceInstructions(out.state);
  assert.deepStrictEqual(again.texts, []);
  assert.deepStrictEqual(again.state.pendingInstructionIds, []);
  assert.deepStrictEqual(again.state.persistentInstructionIds, ["q3"]);
});

/* ---------- 6. 存储 ---------- */
t("scopeKey 前缀格式与全局 scope", () => {
  assert.strictEqual(R.scopeKey("run1", "黛玉"), "nd_rp_rules_v1::run1::黛玉");
  assert.strictEqual(R.scopeKey("", ""), "nd_rp_rules_v1::::");
  const scope = R.scopeKey("r", "n");
  R.save(scope, { rules: [R.createRule("x", "style")] });
  assert.ok(store._dump()[scope]);
  assert.strictEqual(R.load(scope).rules.length, 1);
  R.save("global", { rules: [R.createRule("g", "other")] });
  assert.ok(store._dump()["nd_rp_rules_v1::global"]);
  assert.strictEqual(R.load("global").rules.length, 1);
  R.clear("global");
  assert.strictEqual(R.load("global").rules.length, 0);
});

t("save/load/loadPlans/savePlans/clear 往返并清理双前缀", () => {
  const scope = R.scopeKey("st", "c");
  const st = R.normalizeState({ rules: [R.createRule("规则", "restriction")], groups: [{ id: "g", name: "组" }] });
  const plans = [R.createPlan("方案")];
  R.save(scope, st, plans);
  assert.ok(store._dump()["nd_rp_rules_v1::st::c"]);
  assert.ok(store._dump()["nd_rp_rules_plans_v1::st::c"]);
  assert.deepStrictEqual(R.load(scope), st);
  assert.deepStrictEqual(R.loadPlans(scope), plans);
  R.clear(scope);
  assert.strictEqual(R.load(scope).rules.length, 0);
  assert.deepStrictEqual(R.loadPlans(scope), []);
  assert.deepStrictEqual(store._dump()[scope], undefined);
});

t("load 损坏 JSON 不抛并返回空状态；loadPlans 同理", () => {
  const scope = R.scopeKey("bad", "json");
  const key = scope;
  store.setItem(key, "{broken json");
  store.setItem("nd_rp_rules_plans_v1::bad::json", "[not json");
  let loaded, loadedPlans;
  assert.doesNotThrow(() => { loaded = R.load(scope); });
  assert.doesNotThrow(() => { loadedPlans = R.loadPlans(scope); });
  assert.deepStrictEqual(loaded, R.emptyState());
  assert.deepStrictEqual(loadedPlans, []);
  store.setItem(key, "123");
  assert.deepStrictEqual(R.load(scope), R.emptyState());
  store.setItem("nd_rp_rules_plans_v1::bad::json", "{}");
  assert.deepStrictEqual(R.loadPlans(scope), []);
});

/* ---------- 7. 导入导出 ---------- */
function exportFixture() {
  let st = R.normalizeState({
    version: 1,
    rules: [
      R.normalizeRule({ id: "r1", name: "文风", type: "style", content: "简洁", groupId: "g1" }),
      R.normalizeRule({ id: "r2", name: "限制", type: "restriction", content: "不剧透", scope: "card", characterKey: "A" })
    ],
    groups: [{ id: "g1", name: "写作" }],
    quickInstructions: [{ id: "q1", name: "快", content: "简短回答" }],
    pendingInstructionIds: ["q1"],
    persistentInstructionIds: ["q2"],
    updatedAt: "2026-12-18T00:00:00.000Z",
    secret: "sk-should-not-export"
  });
  st.pendingInstructionIds = ["q1"];
  const plans = [
    R.normalizePlan({ id: "p1", name: "方案", ruleIds: ["r1", "missing"], enabledByDefault: true,
      boundCharacterKeys: ["A"] })
  ];
  return { state: st, plans };
}

t("exportRules 纯 JSON、无 pending/密钥、带 format/version", () => {
  const { state, plans } = exportFixture();
  const exp = R.exportRules(state, plans);
  assert.strictEqual(exp.exportFormat, R.exportFormat);
  assert.strictEqual(exp.formatVersion, 1);
  assert.strictEqual(R.formatVersion, 1);
  assert.ok(typeof exp.exportFormat === "string" && exp.exportFormat.length > 0);
  const json = JSON.stringify(exp);
  assert.ok(!/pending/i.test(json), "导出不应含 pending 字段");
  assert.ok(!json.includes("sk-should-not-export"));
  assert.strictEqual(exp.state.pendingInstructionIds, undefined);
  assert.strictEqual(exp.state.secret, undefined);
  assert.strictEqual(exp.state.rules.length, 2);
  assert.strictEqual(exp.rules.length, 2);
  assert.deepStrictEqual(exp.plans.map(p => p.id), ["p1"]);
  // 可 JSON 往返
  assert.deepStrictEqual(JSON.parse(json), exp);
});

t("exportRules/importRules 往返保留规则/分组/快捷指令/方案", () => {
  const { state, plans } = exportFixture();
  const exp = R.exportRules(state, plans);
  const back = R.importRules(JSON.parse(JSON.stringify(exp)));
  assert.ok(back);
  assert.deepStrictEqual(back.state.rules, state.rules);
  assert.deepStrictEqual(back.state.groups, state.groups);
  assert.deepStrictEqual(back.state.quickInstructions, state.quickInstructions);
  assert.deepStrictEqual(back.state.pendingInstructionIds, []);
  assert.deepStrictEqual(back.state.persistentInstructionIds, ["q2"]);
  assert.strictEqual(back.state.updatedAt, state.updatedAt);
  assert.deepStrictEqual(back.plans, plans);
});

t("importRules 接受顶层字段格式并忽略未知字段/pending", () => {
  const obj = {
    exportFormat: R.exportFormat,
    formatVersion: 1,
    rules: [{ id: "x", name: "n", type: "style", content: "c", extra: "ignored" }],
    groups: [{ id: "g", name: "G", extra: 1 }],
    quickInstructions: [{ id: "q", name: "Q", content: "C" }],
    plans: [{ id: "p", name: "P", ruleIds: ["x"] }],
    pendingInstructionIds: ["q"],
    unknownTop: true
  };
  const back = R.importRules(obj);
  assert.ok(back);
  assert.strictEqual(back.state.rules[0].extra, undefined);
  assert.deepStrictEqual(back.state.pendingInstructionIds, []);
  assert.strictEqual(back.state.unknownTop, undefined);
  assert.deepStrictEqual(back.plans[0].ruleIds, ["x"]);
});

t("importRules 非法格式/结构返回 null", () => {
  const { state, plans } = exportFixture();
  const exp = R.exportRules(state, plans);
  assert.strictEqual(R.importRules(null), null);
  assert.strictEqual(R.importRules("str"), null);
  assert.strictEqual(R.importRules([]), null);
  assert.strictEqual(R.importRules({}), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { exportFormat: "x" })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { formatVersion: 2 })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { rules: "bad" })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { rules: [null] })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { plans: {} })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { plans: [1] })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { state: { rules: "bad" } })), null);
  assert.strictEqual(R.importRules(Object.assign({}, exp, { state: 1 })), null);
  const noRules = { exportFormat: R.exportFormat, formatVersion: 1 };
  assert.strictEqual(R.importRules(noRules), null);
});

t("importRules 对非法 type/position/role 规范化，未知字段忽略", () => {
  const obj = {
    exportFormat: R.exportFormat,
    formatVersion: 1,
    rules: [{
      id: "r", name: "坏枚举", type: "weird", position: "nowhere", role: "root",
      content: "正文", depth: -12, secret: "shh"
    }],
    plans: []
  };
  const back = R.importRules(obj);
  assert.ok(back);
  const r = back.state.rules[0];
  assert.strictEqual(r.type, "other");
  assert.strictEqual(r.position, "before");
  assert.strictEqual(r.role, "system");
  assert.strictEqual(r.depth, 0);
  assert.strictEqual(r.secret, undefined);
});

/* ---------- 8. 兼容旧合同与 UMD ---------- */
t("保留旧 RP_RULES 合同接口（不破坏现有调用）", () => {
  assert.strictEqual(typeof R.result, "function");
  assert.strictEqual(typeof R.emit, "function");
  assert.strictEqual(typeof R.note, "function");
  assert.strictEqual(typeof R.enqueue, "function");
  assert.ok(R.result("old", true).ok === true);
});

t("CommonJS 与 globalThis.RP_RULES 指向同一 api", () => {
  assert.strictEqual(globalThis.RP_RULES, R);
  assert.strictEqual(R.formatVersion, 1);
});

console.log(`rules: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
