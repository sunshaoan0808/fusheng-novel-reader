/* RP_RULES 资料方案 / 快捷指令 UI 与逻辑回归（纯 Node，静态 + VM，无依赖）。
 * 用法: node tests/test_rules_plans.js
 * 覆盖：档案页方案/快捷指令面板标识与 RP_RULES 调用、绑定键与 resolveRules 优先级文案、
 * 无未转义插值/内联事件；VM 验证方案优先级、createPlan 保存读取、快捷指令三态与一次消费。 */
"use strict";
const fs = require("fs");
const vm = require("vm");
const path = require("path");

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
  return {
    getItem(k) { return Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null; },
    setItem(k, v) { m[k] = String(v); },
    removeItem(k) { delete m[k]; },
    clear() { for (const k in m) delete m[k]; },
    _dump() { return m; }
  };
}

/* ---------- 1. 档案页静态接线 ---------- */
const ac = fs.readFileSync(path.join(__dirname, "..", "www", "js", "app_character.js"), "utf8");
const panelStart = ac.indexOf("/* ============ 写作规则");
const panelEnd = ac.indexOf("window.openCardArchive", panelStart);
const panelBlock = panelStart >= 0 && panelEnd > panelStart ? ac.slice(panelStart, panelEnd) : "";
const archiveStart = ac.indexOf("/* 1g. 2026-12-18 写作规则");
const archiveEnd = ac.indexOf("/* 1h. 2026-12-18 写作自检", archiveStart);
const archiveBlock = archiveStart >= 0 && archiveEnd > archiveStart ? ac.slice(archiveStart, archiveEnd) : "";
const planFuncStart = ac.indexOf("function rulesPlansScopeFor(");
const planFuncEnd = ac.indexOf("function rulesMetaHTML(", planFuncStart);
const planFuncBlock = planFuncStart >= 0 && planFuncEnd > planFuncStart ? ac.slice(planFuncStart, planFuncEnd) : "";

t("档案页含资料方案面板标识与新建控件", () => {
  const need = ["rulesPlansList", "rulesPlanRules", "rulesPlanName", "rulesPlanDefault", "rulesPlanAdd"];
  need.forEach(id => {
    if (!archiveBlock.includes('id="' + id + '"')) throw new Error("缺少 #" + id);
  });
  if (!panelBlock.includes("data-rules-plan-act=")) throw new Error("缺少方案按钮 data-rules-plan-act");
  if (!panelBlock.includes("data-rule-plan-rule")) throw new Error("缺少方案规则多选 data-rule-plan-rule");
});
t("档案页含快捷指令面板标识与新增控件", () => {
  const need = ["rulesQuickList", "rulesQuickName", "rulesQuickContent", "rulesQuickAdd"];
  need.forEach(id => {
    if (!archiveBlock.includes('id="' + id + '"')) throw new Error("缺少 #" + id);
  });
  if (!panelBlock.includes("data-rules-quick-act=")) throw new Error("缺少快捷指令删除按钮标识");
  if (!panelBlock.includes("data-rule-quick-field=\"mode\"")) throw new Error("缺少快捷指令模式 select 标识");
});
t("档案页调用方案 API：loadPlans/savePlans/createPlan/normalizePlan", () => {
  ["loadPlans", "savePlans", "createPlan", "normalizePlan"].forEach(fn => {
    if (!new RegExp("RP_RULES\\." + fn + "\\(").test(panelBlock))
      throw new Error("未调用 RP_RULES." + fn + "(");
  });
});
t("档案页调用快捷指令 API：instructionMode/setInstructionMode", () => {
  if (!/RP_RULES\.instructionMode\(/.test(panelBlock)) throw new Error("未调用 RP_RULES.instructionMode(");
  if (!/RP_RULES\.setInstructionMode\(/.test(panelBlock)) throw new Error("未调用 RP_RULES.setInstructionMode(");
});
t("方案绑定键取当前角色键 runId::name（与 prompt 同 characterKey）", () => {
  if (!panelBlock.includes("boundCharacterKeys")) throw new Error("未写 boundCharacterKeys");
  if (!/String\(scope[\s\S]*indexOf\(prefix\)/.test(panelBlock) || !panelBlock.includes("nd_rp_rules_v1::"))
    throw new Error("未按 rules 前缀剥离出 runId::name");
  if (!panelBlock.includes("_rulesCharacterKey") || !panelBlock.includes("characterKey"))
    throw new Error("缺少与 prompt 同口径注释/说明");
});
t("面板说明 resolveRules 优先级与空方案不回退总库", () => {
  const combo = archiveBlock + "\n" + panelBlock;
  if (!combo.includes("角色绑定") || !combo.includes("默认方案") || !combo.includes("总库"))
    throw new Error("缺少优先级说明");
  if (!combo.includes("resolveRules")) throw new Error("缺少 resolveRules 说明");
  if (!combo.includes("空方案") || !combo.includes("不回退总库"))
    throw new Error("缺少空方案不回退总库说明");
});
t("面板说明绑定使用 runId::name 且按当前 scope 保存", () => {
  if (!archiveBlock.includes("runId::name")) throw new Error("缺少 runId::name 提示");
  if (!archiveBlock.includes("同一 characterKey")) throw new Error("缺少 characterKey 提示");
  if (!panelBlock.includes("loadPlans(planScope)") || !panelBlock.includes("savePlans(planScope"))
    throw new Error("方案未统一走 planScope");
});
t("快捷指令模式文案含 关闭/临时一轮/常开 与 off/once/always", () => {
  const combo = archiveBlock + "\n" + panelBlock;
  ["关闭", "临时一轮", "常开"].forEach(x => {
    if (!combo.includes(x)) throw new Error("缺少模式文案 " + x);
  });
  ["value=\"off\"", "value=\"once\"", "value=\"always\""].forEach(x => {
    if (!panelBlock.includes(x)) throw new Error("缺少模式选项 " + x);
  });
});
t("面板说明临时一轮消耗、不写聊天记录、只管理状态", () => {
  if (!archiveBlock.includes("下一轮生成开始后被消耗")) throw new Error("缺少 once 消耗说明");
  if (!archiveBlock.includes("不写聊天记录")) throw new Error("缺少不写聊天记录说明");
  if (!panelBlock.includes("pendingInstructionIds")) throw new Error("未展示 pending 状态");
  if (!panelBlock.includes("consume") && !panelBlock.includes("消费")) throw new Error("缺少消费说明");
});
t("方案支持默认/绑定/删除按钮且删除有二次确认", () => {
  ["default", "bind", "delete"].forEach(act => {
    if (!panelBlock.includes('data-rules-plan-act="' + act + '"'))
      throw new Error("缺少方案动作 " + act);
  });
  if (!panelBlock.includes("再点一次确认删除") || !panelBlock.includes("data-armed"))
    throw new Error("删除方案缺少明确二次确认");
});
t("方案规则多选汇总当前 scope+global 并按 id 去重", () => {
  if (!planFuncBlock.includes("st && st.rules") || !planFuncBlock.includes("gst && gst.rules"))
    throw new Error("未同时读取当前 scope 与 global 规则");
  if (!planFuncBlock.includes("seen[rid]"))
    throw new Error("缺少按 id 去重逻辑");
  if (!archiveBlock.includes("按 id 去重"))
    throw new Error("缺少按 id 去重说明");
});
t("快捷指令新增校验空名称/空内容并提示 rulesPanelMsg", () => {
  if (!panelBlock.includes("快捷指令名称和内容不能为空")) throw new Error("缺少空名称/内容提示");
  if (!panelBlock.includes("rulesPanelMsg(")) throw new Error("未复用 rulesPanelMsg");
  if (!panelBlock.includes("请填写资料方案名称")) throw new Error("缺少方案空名称提示");
});
t("方案/快捷指令事件均用 data-* + addEventListener，无内联事件", () => {
  if (!panelBlock.includes('addEventListener("click"') || !panelBlock.includes('addEventListener("change"'))
    throw new Error("缺少事件监听");
  if (/\bon(?:click|change|input|mouseover|blur|focus|keyup)\s*=\s*["']/.test(panelBlock + archiveBlock))
    throw new Error("出现内联事件");
  if (!panelBlock.includes("data-id=\"${esc(pid)}\"") || !panelBlock.includes("data-scope=\"${esc(scope)}\""))
    throw new Error("按钮 data-* 未走 esc");
});
t("方案/快捷指令模板动态插值全部走 esc()", () => {
  if (!planFuncBlock) throw new Error("未定位到方案/快捷指令渲染函数");
  const bad = planFuncBlock.match(/\$\{(?!esc\()/g);
  if (bad && bad.length) throw new Error("发现未转义插值: " + bad.length + " 处");
  const archiveBad = archiveBlock.match(/\$\{(?!esc\()/g);
  if (archiveBad && archiveBad.length) throw new Error("档案区块发现未转义插值: " + archiveBad.length + " 处");
});
t("面板文本输出使用 textContent / esc（无裸 innerHTML 用户文本）", () => {
  if (!panelBlock.includes("el.textContent = msg || \"\"")) throw new Error("rulesPanelMsg 未用 textContent");
  if (!panelBlock.includes("${esc(pname") || !panelBlock.includes("${esc(qname"))
    throw new Error("名称/内容未走 esc");
  if (!panelBlock.includes("${esc(qcontent"))
    throw new Error("快捷指令内容未走 esc");
});
t("面板在档案页绑定并保留既有写作规则入口", () => {
  if (!panelBlock.includes("function rulesPanelBind(")) throw new Error("缺少 rulesPanelBind");
  if (!ac.includes("rulesPanelBind(runId, nm, card);")) throw new Error("档案页未调用 rulesPanelBind");
  ["rulesList", "rulesGlobalList", "rulesNewName", "rulesAdd"].forEach(id => {
    if (!archiveBlock.includes('id="' + id + '"')) throw new Error("既有规则面板入口缺失 #" + id);
  });
});

/* ---------- 2. VM 加载 rules.js：方案/快捷指令逻辑 ---------- */
const store = mkStore();
const ctx = {
  console: { log() {}, warn() {}, error() {}, info() {} },
  JSON, Math, Date, parseInt, isFinite, String, Number, Object, Array, Boolean, RegExp,
  localStorage: store,
  setTimeout, clearTimeout, setInterval: () => 0, clearInterval() {}
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "www", "rp", "rules.js"), "utf8"),
  ctx, { filename: "www/rp/rules.js" });
const R = vm.runInContext("RP_RULES", ctx);

t("VM: UI 引用的 RP_RULES API 全部存在", () => {
  ["load", "save", "loadPlans", "savePlans", "createPlan", "normalizePlan",
    "instructionMode", "setInstructionMode", "consumeOnceInstructions", "resolveRules", "scopeKey"
  ].forEach(fn => {
    if (typeof R[fn] !== "function") throw new Error("缺少 API " + fn);
  });
});

function mkRule(id, content, patch) {
  return R.normalizeRule(Object.assign({
    id, name: "规则-" + id, type: "other", content: content || ("内容-" + id)
  }, patch || {}));
}
const scope = R.scopeKey("imported", "阿茶");
const charKey = "imported::阿茶";
const state = R.normalizeState({ rules: [
  mkRule("lib1", "总库一"),
  mkRule("boundRule", "绑定方案规则"),
  mkRule("defaultRule", "默认方案规则")
] });
const plans = [
  R.normalizePlan({ id: "bound", name: "角色方案", boundCharacterKeys: [charKey],
    ruleIds: ["boundRule"], enabledByDefault: false }),
  R.normalizePlan({ id: "def", name: "默认方案", enabledByDefault: true,
    ruleIds: ["defaultRule"], boundCharacterKeys: [] }),
  R.normalizePlan({ id: "empty", name: "空方案", boundCharacterKeys: ["imported::别人"],
    ruleIds: [] })
];
R.save(scope, state, plans);

t("VM: 带角色绑定方案 > 默认方案 > 总库（resolveRules）", () => {
  const picked = R.resolveRules(state, plans, charKey);
  if (picked.source !== "character") throw new Error("来源应为 character，实际 " + picked.source);
  if (picked.rules.map(r => r.id).join(",") !== "boundRule")
    throw new Error("应只命中角色绑定方案规则，实际 " + picked.rules.map(r => r.id).join(","));
  const other = R.resolveRules(state, plans, "imported::别人");
  if (other.source !== "character" || other.rules.length !== 0)
    throw new Error("命中空方案不应回退默认/总库");
  const plain = R.resolveRules(state, plans, "imported::路人");
  if (plain.source !== "default" || plain.rules.map(r => r.id).join(",") !== "defaultRule")
    throw new Error("无绑定角色时应命中默认方案");
  const lib = R.resolveRules(state, plans.filter(p => !p.enabledByDefault), "imported::路人");
  if (lib.source !== "library" || lib.rules.length !== 3)
    throw new Error("无方案适用时应回落总库");
});

t("VM: createPlan + savePlans/loadPlans 往返（含 global）", () => {
  const created = R.normalizePlan(R.createPlan("新方案", {
    ruleIds: ["lib1", "lib1", ""], enabledByDefault: true, boundCharacterKeys: [charKey]
  }));
  if (!created.id) throw new Error("创建方案缺少 id");
  if (created.ruleIds.join(",") !== "lib1") throw new Error("ruleIds 未去重规范化");
  const cur = R.loadPlans(scope);
  cur.push(created);
  const saved = R.savePlans(scope, cur);
  const loaded = R.loadPlans(scope);
  if (loaded.length !== cur.length) throw new Error("保存后读取数量不一致");
  const back = loaded.find(p => p.id === created.id);
  if (!back || back.name !== "新方案" || !back.enabledByDefault
    || back.boundCharacterKeys.indexOf(charKey) < 0 || back.ruleIds.join(",") !== "lib1")
    throw new Error("方案往返字段不一致");
  R.savePlans("global", [created]);
  const gLoaded = R.loadPlans("global");
  if (gLoaded.length !== 1 || gLoaded[0].id !== created.id)
    throw new Error("global scope 方案保存读取失败");
  R.clear("global");
  if (R.loadPlans("global").length !== 0) throw new Error("global 清理异常");
});

t("VM: 快捷指令 instructionMode 三态切换/非法值不改状态", () => {
  let s = R.normalizeState({ quickInstructions: [
    { id: "q1", name: "一", content: "指令甲" },
    { id: "q2", name: "二", content: "指令乙" }
  ] });
  if (R.instructionMode(s, "q1") !== "off") throw new Error("默认应为 off");
  s = R.setInstructionMode(s, "q1", "once");
  if (R.instructionMode(s, "q1") !== "once") throw new Error("once 设置失败");
  s = R.setInstructionMode(s, "q2", "always");
  if (R.instructionMode(s, "q2") !== "always") throw new Error("always 设置失败");
  const bad = R.setInstructionMode(s, "q1", "sometimes");
  if (R.instructionMode(bad, "q1") !== "once" || bad.pendingInstructionIds.join(",") !== "q1")
    throw new Error("非法 mode 不应改变状态");
  const off = R.setInstructionMode(s, "q2", "off");
  if (R.instructionMode(off, "q2") !== "off" || off.persistentInstructionIds.length !== 0)
    throw new Error("off 未清除 always");
});

t("VM: 临时一轮在一次消费后清空 pending，保留常开", () => {
  let s = R.normalizeState({ quickInstructions: [
    { id: "q1", name: "一", content: "指令甲" },
    { id: "q2", name: "二", content: "指令乙" }
  ] });
  s = R.setInstructionMode(s, "q1", "once");
  s = R.setInstructionMode(s, "q2", "always");
  const out = R.consumeOnceInstructions(s);
  if (out.texts.join(",") !== "指令甲") throw new Error("一次消费文本不对");
  if (out.state.pendingInstructionIds.length !== 0) throw new Error("消费后 pending 未清空");
  if (R.instructionMode(out.state, "q2") !== "always") throw new Error("常开指令不应被消费");
  if (R.instructionMode(out.state, "q1") !== "off") throw new Error("一次消费后应回到 off");
  if (s.pendingInstructionIds.join(",") !== "q1") throw new Error("consume 不应改写原 state");
});

console.log(`rules_plans: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
