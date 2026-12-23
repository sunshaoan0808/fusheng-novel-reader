/* 内置 GM 叙事协议规则包 + 档案页导入入口回归（纯 Node，零依赖）。
 * 覆盖：包结构/规则数/字段/超长/冻结不可变、autoQuestion 动态生成、
 * importBuiltinPack 新增/幂等跳过/不原地改/保留旧 state/未知包、
 * normalizeState 合法性、旧 Horon API 保留、档案页静态接线与转义/无内联事件。 */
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

const root = path.join(__dirname, "..");
const store = (function () {
  const m = {};
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    clear() { for (const k in m) delete m[k]; }
  };
})();
global.localStorage = store;
const R = require(path.join(root, "www", "rp", "rules.js"));

/* ---------- 1. 内置包结构与不可变 ---------- */
t("listBuiltinPacks 返回含 gm-narrative 的数组", () => {
  assert.ok(Array.isArray(R.listBuiltinPacks()));
  const packs = R.listBuiltinPacks();
  assert.ok(packs.length >= 1);
  const gm = packs.find(p => p && p.id === "gm-narrative");
  assert.ok(gm, "缺少 gm-narrative 包");
  assert.strictEqual(gm.name, "GM 叙事协议");
});

t("getBuiltinPack 命中/未知返回 null，且与列表一致", () => {
  const gm = R.getBuiltinPack("gm-narrative");
  assert.ok(gm);
  assert.strictEqual(gm.id, "gm-narrative");
  assert.strictEqual(R.getBuiltinPack("no-such-pack"), null);
  assert.strictEqual(R.getBuiltinPack(""), null);
  assert.strictEqual(R.getBuiltinPack(null), null);
  assert.strictEqual(R.listBuiltinPacks()[0], gm);
});

t("BUILTIN_RULE_PACKS 已导出且对象/规则全部冻结", () => {
  assert.ok(R.BUILTIN_RULE_PACKS && typeof R.BUILTIN_RULE_PACKS === "object");
  const gm = R.BUILTIN_RULE_PACKS["gm-narrative"];
  assert.ok(gm);
  assert.ok(Object.isFrozen(R.BUILTIN_RULE_PACKS));
  assert.ok(Object.isFrozen(gm));
  assert.ok(Object.isFrozen(gm.rules));
  gm.rules.forEach(r => assert.ok(Object.isFrozen(r)));
});

t("gm-narrative 含 6~8 条规则且名称唯一、带稳定 GM· 标签", () => {
  const gm = R.getBuiltinPack("gm-narrative");
  assert.ok(gm.rules.length >= 6 && gm.rules.length <= 8, "规则数=" + gm.rules.length);
  const names = gm.rules.map(r => r.name);
  assert.strictEqual(new Set(names).size, names.length);
  names.forEach(n => {
    assert.ok(typeof n === "string" && n.startsWith("GM·"), "名称标签异常: " + n);
  });
  [
    "GM·反超游双层认知", "GM·NPC 自主边界", "GM·叙事节奏晚进早出", "GM·事件不注销",
    "GM·事件落地", "GM·暗线蓄水", "GM·细节与生活常识", "GM·用户核心需求留白"
  ].forEach(n => assert.ok(names.includes(n), "缺少规则: " + n));
});

t("每条规则字段合法且 position/depth/role 跟类型默认一致", () => {
  const gm = R.getBuiltinPack("gm-narrative");
  gm.rules.forEach(r => {
    assert.ok(["style", "restriction", "other"].includes(r.type), r.name + " type=" + r.type);
    const def = R.ruleDefaults(r.type);
    assert.strictEqual(r.position, def.position, r.name + " position");
    assert.strictEqual(r.depth, def.depth, r.name + " depth");
    assert.strictEqual(r.role, def.role, r.name + " role");
    assert.strictEqual(r.enabled, true, r.name + " enabled");
    assert.strictEqual(r.scope, "global");
    assert.strictEqual(r.characterKey, "");
    assert.ok(typeof r.id === "string" && r.id.length > 0);
  });
});

t("每条规则 content 非空且 ≤260 字", () => {
  const gm = R.getBuiltinPack("gm-narrative");
  gm.rules.forEach(r => {
    assert.ok(typeof r.content === "string" && r.content.trim().length > 0, r.name);
    assert.ok(r.content.length <= 260, r.name + " 超长: " + r.content.length);
  });
});

t("autoQuestion 由 renderAutoQuestion 生成：无占位符、含规则名且与渲染结果一致", () => {
  const gm = R.getBuiltinPack("gm-narrative");
  gm.rules.forEach(r => {
    assert.ok(typeof r.autoQuestion === "string" && r.autoQuestion.length > 0, r.name);
    assert.ok(!r.autoQuestion.includes("{{"), r.name + " 仍是模板占位符");
    assert.ok(r.autoQuestion.includes(r.name), r.name + " autoQuestion 未含规则名");
    assert.strictEqual(r.autoQuestion, R.renderAutoQuestion(r), r.name + " 未由 renderAutoQuestion 生成");
  });
});

/* ---------- 2. importBuiltinPack 行为 ---------- */
t("importBuiltinPack 空 state 导入全部规则并返回 added 名称", () => {
  const res = R.importBuiltinPack(R.emptyState(), "gm-narrative");
  const gm = R.getBuiltinPack("gm-narrative");
  assert.deepStrictEqual(res.added, gm.rules.map(r => r.name));
  assert.deepStrictEqual(res.skipped, []);
  assert.strictEqual(res.state.rules.length, gm.rules.length);
  assert.strictEqual(res.state.version, 1);
});

t("导入后 state 经 normalizeState 仍合法且字段一致", () => {
  const res = R.importBuiltinPack(R.emptyState(), "gm-narrative");
  const norm = R.normalizeState(res.state);
  assert.deepStrictEqual(norm, res.state);
  const ids = norm.rules.map(r => r.id);
  assert.strictEqual(new Set(ids).size, ids.length);
  const gm = R.getBuiltinPack("gm-narrative");
  const packIds = gm.rules.map(r => r.id);
  norm.rules.forEach((r, i) => {
    assert.ok(!packIds.includes(r.id), "导入规则应生成新 id 而非复用包内 id");
    assert.strictEqual(r.name, gm.rules[i].name);
    assert.strictEqual(r.type, gm.rules[i].type);
    assert.strictEqual(r.content, gm.rules[i].content);
    assert.strictEqual(r.enabled, true);
    const def = R.ruleDefaults(r.type);
    assert.strictEqual(r.position, def.position);
    assert.strictEqual(r.role, def.role);
    assert.strictEqual(r.depth, def.depth);
    assert.ok(!r.autoQuestion.includes("{{"));
    assert.ok(r.autoQuestion.includes(r.name));
  });
});

t("同名规则已存在时幂等跳过，不重复、不改已有规则", () => {
  const first = R.importBuiltinPack(R.emptyState(), "gm-narrative");
  const second = R.importBuiltinPack(first.state, "gm-narrative");
  const gm = R.getBuiltinPack("gm-narrative");
  assert.deepStrictEqual(second.added, []);
  assert.deepStrictEqual(second.skipped, gm.rules.map(r => r.name));
  assert.strictEqual(second.state.rules.length, first.state.rules.length);
  assert.deepStrictEqual(second.state.rules.map(r => r.id), first.state.rules.map(r => r.id));
});

t("仅同名规则跳过、其余补齐", () => {
  const gm = R.getBuiltinPack("gm-narrative");
  const custom = R.normalizeRule({
    id: "custom-1", name: gm.rules[0].name, type: "style",
    content: "用户自定义内容", enabled: false
  });
  const state = R.normalizeState({ rules: [custom], updatedAt: "2026-01-01T00:00:00.000Z" });
  const res = R.importBuiltinPack(state, "gm-narrative");
  assert.deepStrictEqual(res.skipped, [gm.rules[0].name]);
  assert.strictEqual(res.added.length, gm.rules.length - 1);
  assert.strictEqual(res.state.rules.length, gm.rules.length);
  const kept = res.state.rules.find(r => r.id === "custom-1");
  assert.ok(kept);
  assert.strictEqual(kept.content, "用户自定义内容");
  assert.strictEqual(kept.enabled, false);
});

t("importBuiltinPack 不原地修改输入 state（含嵌套数组/规则）", () => {
  const oldRule = R.normalizeRule({ id: "old-1", name: "旧规则", type: "style", content: "旧内容" });
  const state = R.normalizeState({
    rules: [oldRule],
    groups: [{ id: "g1", name: "旧分组" }],
    quickInstructions: [{ id: "q1", name: "旧指令", content: "旧快捷内容" }],
    pendingInstructionIds: ["q1"],
    persistentInstructionIds: ["q1"],
    updatedAt: "2026-02-02T00:00:00.000Z"
  });
  const before = JSON.stringify(state);
  const rulesRef = state.rules;
  const ruleRef = state.rules[0];
  const res = R.importBuiltinPack(state, "gm-narrative");
  assert.strictEqual(JSON.stringify(state), before);
  assert.strictEqual(state.rules, rulesRef);
  assert.strictEqual(state.rules[0], ruleRef);
  assert.strictEqual(state.rules.length, 1);
  assert.notStrictEqual(res.state, state);
  assert.notStrictEqual(res.state.rules, state.rules);
});

t("importBuiltinPack 保留旧 state 其余字段与已有规则", () => {
  const oldRule = R.normalizeRule({
    id: "old-1", name: "旧规则", type: "restriction", content: "旧内容", enabled: true
  });
  const state = R.normalizeState({
    rules: [oldRule],
    groups: [{ id: "g1", name: "旧分组" }],
    quickInstructions: [{ id: "q1", name: "旧指令", content: "旧快捷内容" }],
    pendingInstructionIds: ["q1"],
    persistentInstructionIds: ["q1"],
    updatedAt: "2026-02-02T00:00:00.000Z"
  });
  const res = R.importBuiltinPack(state, "gm-narrative");
  assert.strictEqual(res.state.rules.length, 1 + R.getBuiltinPack("gm-narrative").rules.length);
  assert.deepStrictEqual(res.state.rules[0], oldRule);
  assert.deepStrictEqual(res.state.groups, state.groups);
  assert.deepStrictEqual(res.state.quickInstructions, state.quickInstructions);
  assert.deepStrictEqual(res.state.pendingInstructionIds, ["q1"]);
  assert.deepStrictEqual(res.state.persistentInstructionIds, ["q1"]);
  assert.strictEqual(res.state.updatedAt, state.updatedAt);
});

t("未知包 id 返回规范化 state、added/skipped 为空且不抛错", () => {
  const state = R.normalizeState({ rules: [{ id: "a", name: "A", content: "c" }] });
  const res = R.importBuiltinPack(state, "missing-pack");
  assert.deepStrictEqual(res.added, []);
  assert.deepStrictEqual(res.skipped, []);
  assert.deepStrictEqual(res.state, state);
  const resNull = R.importBuiltinPack(null, "gm-narrative");
  assert.strictEqual(resNull.state.rules.length, R.getBuiltinPack("gm-narrative").rules.length);
});

t("两次独立导入生成不同规则 id", () => {
  const a = R.importBuiltinPack(R.emptyState(), "gm-narrative");
  const b = R.importBuiltinPack(R.emptyState(), "gm-narrative");
  const idsA = a.state.rules.map(r => r.id);
  const idsB = b.state.rules.map(r => r.id);
  idsA.forEach(id => assert.ok(!idsB.includes(id)));
});

/* ---------- 3. 旧 Horon API 与导出兼容 ---------- */
t("旧 Horon API 仍保留且可调用", () => {
  ["result", "isResult", "emit", "events", "note", "auditOf", "auditReport",
    "enqueue", "pending", "drain", "ack", "fail", "generation", "bumpGeneration",
    "capture", "isCurrent", "resetAll"].forEach(n => {
    assert.strictEqual(typeof R[n], "function", "缺少旧 API: " + n);
  });
  const res = R.result("gm.compat", true, { reason: "ok" });
  assert.strictEqual(res.ok, true);
  assert.strictEqual(res.status, "allowed");
  assert.strictEqual(R.isResult(res), true);
});

t("新增内置包 API 均导出到 RP_RULES 与 globalThis", () => {
  ["BUILTIN_RULE_PACKS", "listBuiltinPacks", "getBuiltinPack", "importBuiltinPack"].forEach(n => {
    assert.ok(Object.prototype.hasOwnProperty.call(R, n), "RP_RULES 缺少 " + n);
  });
  assert.strictEqual(typeof R.listBuiltinPacks, "function");
  assert.strictEqual(typeof R.getBuiltinPack, "function");
  assert.strictEqual(typeof R.importBuiltinPack, "function");
  assert.strictEqual(globalThis.RP_RULES, R);
  assert.strictEqual(globalThis.RP_RULES.getBuiltinPack("gm-narrative").name, "GM 叙事协议");
});

/* ---------- 4. 档案页静态接线 ---------- */
const ac = fs.readFileSync(path.join(root, "www", "js", "app_character.js"), "utf8");
const panelStart = ac.indexOf("/* ============ 写作规则");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1g. 2026-12-18 写作规则");
const archiveEnd = ac.indexOf("/* 2. 世界书", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";

t("档案页含「内置规则包」小区与容器", () => {
  assert.ok(archiveBlock.length > 0);
  assert.ok(archiveBlock.includes("内置规则包"));
  assert.ok(archiveBlock.includes('id="rulesPackList"'));
  assert.ok(panelBlock.includes("rulesBuiltinPacksHTML"));
});

t("导入按钮走 data-rules-pack-act/data-pack-id/data-scope + addEventListener", () => {
  assert.ok(panelBlock.includes('data-rules-pack-act="import"'));
  assert.ok(panelBlock.includes('data-pack-id="${esc(pid)}"'));
  assert.ok(panelBlock.includes('data-scope="${esc(scope)}"'));
  assert.ok(panelBlock.includes('packEl.addEventListener("click"'));
  assert.ok(panelBlock.includes("rulesHandlePackClick"));
  assert.ok(panelBlock.includes("RP_RULES.importBuiltinPack("));
});

t("导入后保存当前 scope、刷新列表并报「已导入 N 条，跳过 M 条」", () => {
  assert.ok(/RP_RULES\.save\(sc,\s*next\)/.test(panelBlock));
  assert.ok(panelBlock.includes("rulesPanelRefresh(runId, nm, card, currentScope)"));
  assert.ok(panelBlock.includes('"已导入 " + added + " 条，跳过 " + skipped + " 条"'));
});

t("包名/规则数/按钮文案均转义，面板无内联事件", () => {
  assert.ok(panelBlock.includes("${esc(pname)}"));
  assert.ok(panelBlock.includes("${esc(String(prules.length))}"));
  assert.ok(panelBlock.includes('${esc("导入 " + pname)}'));
  assert.ok(!/\bon(click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock));
});

t("档案页通过 listBuiltinPacks 动态读取内置包且空态有提示", () => {
  assert.ok(panelBlock.includes("RP_RULES.listBuiltinPacks"));
  assert.ok(panelBlock.includes("没有可导入的内置规则包"));
  assert.ok(panelBlock.includes("写作规则模块未加载"));
});

console.log(`gm_pack: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
