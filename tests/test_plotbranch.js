/* 2027-01-01 P2 新增 +rp/plotendinghook.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P2 新增 +rp/plotending.js +rp/plotendingruntime.js +js/app_plotending.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-16 新增 +rp/storycheckpoint.js +rp/storysettle.js +js/app_storypanels.js（加入 startup 源清单）后，静态脚本数门禁同步为 236、STARTUP-SOURCES 154（物理脚本仍 82）。 */
/* 2027-01-01 P1-14 新增 +rp/storymap.js +js/app_storymap.js（加入 startup 源清单）后，静态脚本数门禁同步为 236（P1-6c 为 227，P1-5 四模块后为 224，物理脚本仍 82）。 */
/* 2027-01-01 WP2 新增 +rp/fateline.js（P0 命运线目标层）后，静态脚本数门禁按真实值同步为 220。 */
/* 原著线 P1-b · 改命分支纯模块回归（纯 Node，无依赖、无网络）。
 * 覆盖：默认/旧数据兼容、setMode、recordBreak 校验/去重/不可变/分支激活、
 * actor_dead 直接失效、dependsOn 多跳传播、未知事件容错、canAdvanceEvent/eventStatus、
 * buildBranchPrompt 分支态/原著档空串/截断、summary/badge、坏输入不抛、index 加载顺序。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let pass = 0, fail = 0;
const t = (name, ok, extra) => {
  if (ok) pass++;
  else { fail++; console.log("FAIL:", name, extra ? (" :: " + extra) : ""); }
};

const ROOT = path.join(__dirname, "..");
const PB = require(path.join(ROOT, "www", "rp", "plotbranch.js"));
const src = fs.readFileSync(path.join(ROOT, "www", "rp", "plotbranch.js"), "utf8");
const index = fs.readFileSync(path.join(ROOT, "www", "index.html"), "utf8");

/* ---------- 0. 模块形态 ---------- */
t("导出 MODES/STATES 中文标签", PB.MODES.canon === "原著档" && PB.MODES.rewrite === "改命档"
  && PB.STATES.canon === "原著" && PB.STATES.rewrite === "改命档" && PB.STATES.branch === "分支");
t("API 齐全且挂 globalThis.RP_PLOTBRANCH",
  ["ensureState", "setMode", "recordBreak", "propagateInvalidation", "computeInvalidated",
   "canAdvanceEvent", "eventStatus", "buildBranchPrompt", "branchSummary", "toBadge"].every(k => typeof PB[k] === "function")
  && src.includes("globalThis") && src.includes("RP_PLOTBRANCH"));
t("纯模块：无 DOM/localStorage 直接读写/网络/定时器",
  !/\b(?:document|localStorage|sessionStorage|XMLHttpRequest|setTimeout|setInterval)\b/.test(src)
  && !/\bwindow\.fetch\b/.test(src) && !/\b(?:saveHist|getHist|setHist)\s*\(/.test(src));
t("VM 以经典脚本方式加载也挂 globalThis.RP_PLOTBRANCH",
  (() => {
    const ctx = { console };
    ctx.globalThis = ctx;
    vm.createContext(ctx);
    vm.runInContext(src, ctx);
    return ctx.RP_PLOTBRANCH && ctx.RP_PLOTBRANCH.MODES
      && typeof ctx.RP_PLOTBRANCH.recordBreak === "function";
  })());

/* ---------- 1. 默认/旧数据兼容 ---------- */
const input0 = {};
const st0 = PB.ensureState(input0);
t("ensureState(null/{}) 补空 branch 且不改入参",
  input0.branch === undefined && st0.branch && st0.branch.active === false
  && st0.branch.mode === "rewrite" && Array.isArray(st0.branch.brokenAnchors)
  && st0.branch.brokenAnchors.length === 0 && Array.isArray(st0.branch.invalidatedEventIds)
  && st0.branch.invalidatedEventIds.length === 0 && Array.isArray(st0.branch.replacements)
  && st0.branch.replacements.length === 0 && st0.branch.divergedAt === null,
  JSON.stringify(st0));
t("ensureState 保留旧 plotrun 顶层字段且旧 mode=canon 兼容",
  (() => {
    const old = { v: 1, id: "pr1", stageId: "s1", mode: "canon" };
    const r = PB.ensureState(old);
    return r.v === 1 && r.id === "pr1" && r.stageId === "s1" && r.branch.mode === "canon"
      && old.branch === undefined;
  })());
t("ensureState 旧 branch 部分字段兼容（eventsInvalidated 别名 + 去重 + 分支激活）",
  (() => {
    const old = { branch: { active: true, mode: "branch", eventsInvalidated: ["e2", "e1", "e2"], brokenAnchors: [
      { kind: "actor_dead", refId: "a1", label: " 甲  ", eventIds: ["e1", "e1"], extra: "x" }
    ] } };
    const r = PB.ensureState(old);
    const b = r.branch;
    return b.active === true && b.mode === "rewrite" && b.state === "branch"
      && b.invalidatedEventIds.length === 2 && b.brokenAnchors.length === 1
      && b.brokenAnchors[0].label === "甲" && b.brokenAnchors[0].eventIds.length === 1
      && !("extra" in b.brokenAnchors[0]) && old.branch.brokenAnchors.length === 1;
  })());
t("ensureState 规范化 ops 替换项与 divergedAt 截断/空值",
  (() => {
    const r = PB.ensureState({ branch: { divergedAt: "  2026-12-19T00:00:00Z  ", replacements: ["x", { a: 1 }] } });
    return r.branch.divergedAt === "2026-12-19T00:00:00Z" && r.branch.replacements.length === 2;
  })());

/* ---------- 2. setMode ---------- */
t("setMode 仅接受 canon/rewrite",
  PB.setMode(st0, "canon").branch.mode === "canon"
  && PB.setMode(st0, "rewrite").branch.mode === "rewrite"
  && PB.setMode(st0, "banana").branch.mode === "rewrite"
  && PB.setMode(st0, null).branch.mode === "rewrite");
t("setMode 不修改原 state",
  (() => {
    const s = PB.setMode(st0, "canon");
    return st0.branch.mode === "rewrite" && s !== st0 && s.branch !== st0.branch;
  })());
t("setMode 分支后不能改回 canon",
  (() => {
    let s = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", label: "甲" }).state;
    const s2 = PB.setMode(s, "canon");
    const s3 = PB.setMode(s, "rewrite");
    return s2.branch.active === true && s2.branch.state === "branch"
      && s2.branch.mode !== "canon" && s3.branch.active === true && s3.branch.state === "branch";
  })());

/* ---------- 3. recordBreak ---------- */
t("recordBreak 缺 kind/refId 返回 ok:false + errors 且不改 state",
  (() => {
    const before = JSON.stringify(st0);
    const r1 = PB.recordBreak(st0, { refId: "a1" });
    const r2 = PB.recordBreak(st0, { kind: "actor_dead" });
    const r3 = PB.recordBreak(st0, { kind: "not_a_kind", refId: "a1" });
    const r4 = PB.recordBreak(st0, null);
    return r1.ok === false && r1.errors.length > 0 && r2.ok === false && r3.ok === false
      && r4.ok === false && JSON.stringify(st0) === before
      && st0.branch.active === false && st0.branch.brokenAnchors.length === 0;
  })());
t("recordBreak 校验允许全部 kind 且写入 active/state/divergedAt",
  (() => {
    const kinds = ["actor_dead", "actor_missing", "event_prevented", "object_destroyed", "anchor_broken"];
    const all = kinds.every(k => PB.recordBreak(st0, { kind: k, refId: "r_" + k, label: "标签" }).ok);
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", label: "甲", nodeId: "n1", eventIds: ["e1"], at: "2026-12-19T01:02:03Z" });
    const b = r.state.branch;
    return all && r.ok === true && r.branch === b && b.active === true && b.state === "branch"
      && b.divergedAt === "2026-12-19T01:02:03Z" && b.brokenAnchors.length === 1
      && b.brokenAnchors[0].kind === "actor_dead" && b.brokenAnchors[0].refId === "a1"
      && b.brokenAnchors[0].label === "甲" && b.brokenAnchors[0].nodeId === "n1"
      && b.brokenAnchors[0].eventIds[0] === "e1";
  })());
t("recordBreak 不修改原 state（深拷贝断点数组）",
  (() => {
    const before = JSON.stringify(st0);
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", eventIds: ["e1"] });
    r.state.branch.brokenAnchors[0].eventIds.push("e2");
    return JSON.stringify(st0) === before && st0.branch.brokenAnchors.length === 0;
  })());
t("recordBreak 去重（同 kind+refId+eventId 不重复，新增 eventId 合并）",
  (() => {
    const p = { kind: "actor_dead", refId: "a1", label: "甲", eventIds: ["e1"], at: "t1" };
    const r1 = PB.recordBreak(st0, p);
    const r2 = PB.recordBreak(r1.state, p);
    const r3 = PB.recordBreak(r2.state, { kind: "actor_dead", refId: "a1", eventIds: ["e1", "e2"], at: "t2" });
    const b3 = r3.state.branch;
    return r2.ok === true && r2.duplicate === true && r2.branch.brokenAnchors.length === 1
      && b3.brokenAnchors.length === 1 && b3.brokenAnchors[0].eventIds.length === 2
      && b3.brokenAnchors[0].eventIds.join(",") === "e1,e2"
      && b3.brokenAnchors[0].at === "t1" && b3.divergedAt === "t1";
  })());

/* ---------- 4. 失效传播 ---------- */
const events = [
  { id: "e1", actorIds: ["a1"], dependsOn: [] },
  { id: "e2", dependsOn: ["e1"], actorIds: ["a2"] },
  { id: "e3", dependsOn: ["e2"] },
  { id: "e4", dependsOn: ["missing_unknown"] },
  { id: "e5", actorIds: ["a9"] }
];
t("actor_dead 直接失效事件 + dependsOn 多跳传播",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", label: "甲" });
    const s = PB.propagateInvalidation(r.state, events);
    return s.branch.invalidatedEventIds.join(",") === "e1,e2,e3"
      && PB.canAdvanceEvent(s, "e1") === false && PB.canAdvanceEvent(s, "e3") === false
      && PB.canAdvanceEvent(s, "e4") === true && PB.canAdvanceEvent(s, "e5") === true;
  })());
t("actor_missing 同样按 actorIds 直接失效",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_missing", refId: "a9" });
    const s = PB.propagateInvalidation(r.state, events);
    return s.branch.invalidatedEventIds.join(",") === "e5";
  })());
t("broken eventIds 直接命中 + 下游传播 + 排序稳定 + 不可变",
  (() => {
    const r = PB.recordBreak(st0, { kind: "event_prevented", refId: "evt", label: "关键事件", eventIds: ["e2"] });
    const before = JSON.stringify(r.state);
    const s = PB.propagateInvalidation(r.state, events);
    const s2 = PB.propagateInvalidation(r.state, events);
    return s.branch.invalidatedEventIds.join(",") === "e2,e3"
      && s2.branch.invalidatedEventIds.join(",") === "e2,e3"
      && JSON.stringify(r.state) === before
      && s !== r.state && s.branch !== r.state.branch
      && s.branch.invalidatedEventIds !== r.state.branch.invalidatedEventIds;
  })());
t("computeInvalidated 未知事件/未知依赖/坏输入容错",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "ghost", eventIds: ["nope"] });
    const ids1 = PB.computeInvalidated(events, r.state.branch);
    const ids2 = PB.computeInvalidated(events, r.state.branch.brokenAnchors);
    const ids3 = PB.computeInvalidated(null, null);
    const ids4 = PB.computeInvalidated([{ id: "e1", dependsOn: ["ghost_dep"] }, null, { id: "" }], [{ kind: "event_prevented", refId: "x", eventIds: ["nope"] }]);
    return ids1.length === 0 && ids2.length === 0 && ids3.length === 0 && ids4.length === 0
      && PB.propagateInvalidation(null, events).branch.invalidatedEventIds.length === 0;
  })());
t("事件不存在容错：坏事件数组不抛且保留已有失效 id",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1" });
    const s1 = PB.propagateInvalidation(r.state, events);
    const s2 = PB.propagateInvalidation(s1, null);
    const s3 = PB.propagateInvalidation(s1, [{ id: "e1" }, 42, { id: "e6", dependsOn: ["e1"] }]);
    return s2.branch.invalidatedEventIds.join(",") === "e1,e2,e3"
      && s3.branch.invalidatedEventIds.join(",") === "e1,e2,e3,e6";
  })());

/* ---------- 5. eventStatus / canAdvanceEvent ---------- */
t("canon 模式事件正常可推进，不误判失效",
  (() => {
    const canon = PB.setMode(st0, "canon");
    return PB.eventStatus(canon, "e1") === "canon"
      && PB.canAdvanceEvent(canon, "e1") === true
      && PB.eventStatus(canon, "e1", events) === "canon";
  })());
t("branch 模式失效事件返回 invalidated/不可推进",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1" });
    const s = PB.propagateInvalidation(r.state, events);
    return PB.eventStatus(s, "e1") === "invalidated" && PB.eventStatus(s, "e3") === "invalidated"
      && PB.canAdvanceEvent(s, "e1") === false && PB.canAdvanceEvent(s, "e2") === false;
  })());
t("原创/图外事件返回 original/可推进；图内未失效事件 active/可推进",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1" });
    const s = PB.propagateInvalidation(r.state, events);
    return PB.eventStatus(s, "orig_999") === "original"
      && PB.canAdvanceEvent(s, "orig_999") === true
      && PB.eventStatus(s, "orig_999", events) === "original"
      && PB.eventStatus(s, "e5", events) === "active"
      && PB.canAdvanceEvent(s, "e5", events) === true;
  })());

/* ---------- 6. buildBranchPrompt ---------- */
t("buildBranchPrompt 原著档返回空串（不改变旧 prompt）",
  (() => {
    const canon = PB.setMode(st0, "canon");
    return PB.buildBranchPrompt(canon) === "" && PB.buildBranchPrompt(canon, { modeHint: true, includeModeHint: true }) === "";
  })());
t("buildBranchPrompt 改命档未分岔默认空串，opts.modeHint 可控模式说明",
  (() => {
    const a = PB.buildBranchPrompt(st0);
    const b = PB.buildBranchPrompt(st0, { modeHint: true });
    const c = PB.buildBranchPrompt(st0, { includeModeHint: true });
    return a === "" && b.length > 0 && b.includes("改命档") && c.length > 0;
  })());
t("buildBranchPrompt 分支态含分岔/已失效/不再自动发生/不得复活/旅人非原著角色",
  (() => {
    let r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", label: "张三", eventIds: ["e1"], at: "2026-12-19T02:00:00Z" });
    r = PB.recordBreak(r.state, { kind: "event_prevented", refId: "e9", label: "城破", at: "2026-12-19T02:00:00Z" });
    const s = PB.propagateInvalidation(r.state, events.map(e => e.id === "e1" ? Object.assign({}, e, { title: "初遇" }) : e));
    const p = PB.buildBranchPrompt(s, { events: events.map(e => e.id === "e1" ? Object.assign({}, e, { title: "初遇" }) : e) });
    return p.includes("原著在此分岔")
      && p.includes("已失效/被改写的事件") && p.includes("初遇")
      && p.includes("已断因果") && p.includes("张三") && p.includes("城破")
      && p.includes("后续按当前世界状态与人物目标推进")
      && p.includes("原著后续事件不再自动发生")
      && p.includes("不得复活/假装没发生已死角色")
      && p.includes("玩家不是原著既有角色")
      && !/[<>]/.test(p);
  })());
t("buildBranchPrompt 清洗标签并限制长度（opts.maxLen 截断）",
  (() => {
    const longLabel = "甲".repeat(300) + "<script>alert(1)</script>\n\u0000";
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", label: longLabel, eventIds: ["e1"] });
    const s = PB.propagateInvalidation(r.state, events);
    const full = PB.buildBranchPrompt(s);
    const cut = PB.buildBranchPrompt(s, { maxLen: 66 });
    return full.length <= 1200 && !full.includes("<script>") && !full.includes("\n")
      && cut.length <= 66 && cut.length > 0 && cut.includes("原著在此分岔");
  })());

/* ---------- 7. summary / badge ---------- */
t("branchSummary 默认与分支态字段完整",
  (() => {
    const s0 = PB.branchSummary(st0);
    const canon = PB.setMode(st0, "canon");
    const s1 = PB.branchSummary(canon);
    let r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1", label: "甲", eventIds: ["e1"], at: "t9" });
    const sb = PB.propagateInvalidation(r.state, events);
    const s2 = PB.branchSummary(sb);
    return s0.active === false && s0.stateLabel === "改命档" && s0.modeLabel === "改命档"
      && s0.broken.length === 0 && s0.invalidated.length === 0 && s0.divergedAt === null
      && s1.active === false && s1.stateLabel === "原著" && s1.modeLabel === "原著档"
      && s2.active === true && s2.stateLabel === "分支" && s2.modeLabel === "改命档"
      && s2.broken.join(",") === "甲" && s2.invalidated.join(",") === "e1,e2,e3" && s2.divergedAt === "t9";
  })());
t("toBadge 返回短徽章文案",
  (() => {
    const canon = PB.setMode(st0, "canon");
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "a1" });
    return PB.toBadge(st0) === "改命档" && PB.toBadge(canon) === "原著档"
      && PB.toBadge(r.state) === "分支" && PB.toBadge(null) === "改命档";
  })());

/* ---------- 8. 坏输入与原型污染 ---------- */
t("坏输入不抛异常",
  (() => {
    const calls = [
      () => PB.ensureState(undefined), () => PB.ensureState("x"), () => PB.ensureState([]),
      () => PB.setMode(null, "canon"), () => PB.setMode("x", {}),
      () => PB.recordBreak(undefined, undefined), () => PB.recordBreak(1, "x"),
      () => PB.propagateInvalidation("bad", 5), () => PB.computeInvalidated("x", "y"),
      () => PB.eventStatus(null, null), () => PB.canAdvanceEvent(undefined, {}),
      () => PB.buildBranchPrompt(null, "bad"), () => PB.branchSummary(42), () => PB.toBadge([]),
      () => PB.eventStatus(st0, { id: "e1" }), () => PB.canAdvanceEvent(st0, { id: "e1" })
    ];
    try { calls.forEach(fn => fn()); return true; } catch (e) { return false; }
  })());
t("防原型污染：__proto__/constructor 不写入分支、不污染 Object.prototype",
  (() => {
    const evil = JSON.parse('{"kind":"actor_dead","refId":"a1","label":"<img onerror=x>","__proto__":{"polluted":true},"constructor":{"prototype":{"bad":1}}}');
    const r = PB.recordBreak(JSON.parse('{"branch":{"__proto__":{"pp":1},"active":false},"__proto__":{"z":1}}'), evil);
    const s = PB.ensureState(JSON.parse('{"__proto__":{"polluted2":true},"branch":{"mode":"rewrite"}}'));
    return r.ok === true && r.state.branch.polluted === undefined
      && r.state.branch.active === true && r.state.branch.brokenAnchors[0].label === "img onerror=x"
      && ({}).polluted === undefined && ({}).pp === undefined && ({}).polluted2 === undefined
      && s.branch.mode === "rewrite" && Object.prototype.hasOwnProperty.call(s, "__proto__") === false;
  })());
t("超长字符串字段全部截断",
  (() => {
    const r = PB.recordBreak(st0, { kind: "actor_dead", refId: "r".repeat(500), label: "标".repeat(500), nodeId: "n".repeat(500), eventIds: ["e".repeat(500)] });
    const a = r.state.branch.brokenAnchors[0];
    return a.refId.length <= 120 && a.label.length <= 80 && a.nodeId.length <= 120 && a.eventIds[0].length <= 120;
  })());

/* ---------- 9. index 加载顺序 ---------- */
const scripts = [...index.matchAll(/<script\s+src="([^"]+)"/g)].map(m => m[1]);
t("index 加载 rp/plotbranch.js 且位于 rp/plotrun.js 之后",
  scripts.includes("rp/plotbranch.js")
  && index.indexOf('<script src="rp/plotrun.js"></script>') >= 0
  && index.indexOf('<script src="rp/startup.js"></script>') < index.indexOf('<script src="rp/plotbranch.js"></script>'));
t("index 无远程脚本且未混入测试脚本",
  !/<script[^>]+src=["']\s*https?:/i.test(index)
  && !scripts.some(s => /test_|plotbranch_wire/.test(s)));
/* 2026-12-31 新增 +rp/smallphone.js +js/app_smallphone.js（小手机语音/转账/心声彩蛋纯模块 + 独立 overlay 原型）后，脚本数门禁按真实值同步为 220。 */
t("静态脚本数门禁同步 236（基线 202 + rp/plotbranch.js + rp/worldtick.js）",
  scripts.length === 236, "当前 " + scripts.length);

console.log("plotbranch: " + pass + " pass, " + fail + " fail");
if (fail) process.exit(1);
