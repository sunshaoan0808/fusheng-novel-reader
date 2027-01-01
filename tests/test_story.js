/* P1-1 · Story / Arc / Chapter / Scene / Anchor 纯数据模型与依赖图校验回归
 * 直接运行：node tests/test_story.js
 * 覆盖：合法 fixture、ID/引用/归属、锚点类型与 required 关系、
 * 前置自指/缺失/环、跨章节前置、chapterCompletion 证据规则、
 * normalizeStory 兼容 snake/camel 且不改原对象、全局挂载与纯模块边界。 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "story.js");
const STORY = require(MODULE_PATH);
const src = fs.readFileSync(MODULE_PATH, "utf8");

let pass = 0, fail = 0;
function t(name, cond, extra){
  if(cond) pass++;
  else {
    fail++;
    console.log("FAIL:", name, extra !== undefined ? " :: " + extra : "");
  }
}
const json = v => JSON.stringify(v);
const clone = v => JSON.parse(JSON.stringify(v));
const hasCode = (res, code) => res && Array.isArray(res.errors)
  && res.errors.some(e => e && e.code === code);
const hasWarn = (res, code) => res && Array.isArray(res.warnings)
  && res.warnings.some(e => e && e.code === code);
const errHas = (res, code, needle) => res && Array.isArray(res.errors)
  && res.errors.some(e => e && e.code === code
    && String(e.message || "").indexOf(needle) >= 0);

/* ---------- fixture（具体业务名只出现在测试里） ---------- */
function fixture(){
  return {
    story_id: "story-main",
    title: "测试故事",
    source_ref: "fixture-source",
    version: 1,
    mode: "restore",
    arcs: [
      { arc_id: "arc-1", title: "第一卷", chapter_ids: ["ch-1", "ch-2"] }
    ],
    chapters: [
      {
        chapter_id: "ch-1", order: 1, arc_id: "arc-1",
        title: "第一章", objective: "目标一",
        scene_ids: ["sc-1"],
        required_anchor_ids: ["A1", "M1"],
        optional_anchor_ids: ["O1"],
        unlock_if: [], checkpoint: "ch-1-start",
        goal_checks: { mode: "any", items: [{ key: "k1", op: "gte", value: 1 }] }
      },
      {
        chapter_id: "ch-2", order: 2, arc_id: "arc-1",
        title: "第二章", objective: "目标二",
        scene_ids: ["sc-2"],
        required_anchor_ids: ["A2"],
        optional_anchor_ids: [],
        unlock_if: [], checkpoint: "ch-2-start"
      }
    ],
    scenes: [
      {
        scene_id: "sc-1", chapter_id: "ch-1",
        location: "地点一", time_window: "白天",
        allowed_actions: ["查看", "交谈"], skippable: false,
        anchor_ids: ["A1", "M1"]
      },
      {
        scene_id: "sc-2", chapter_id: "ch-2",
        location: "地点二", time_window: "夜晚",
        allowed_actions: ["等待"], skippable: true,
        anchor_ids: ["A2"]
      }
    ],
    anchors: [
      {
        event_id: "A1", type: "fixed", required: true, chapter_id: "ch-1",
        predecessors: [], fixed_facts: ["事实一"],
        required_player_roles: [], completion_predicate: "done-a1",
        recovery_policy: ["invite"]
      },
      {
        event_id: "M1", type: "mandatory_participation", required: true,
        chapter_id: "ch-1", predecessors: ["A1"], fixed_facts: [],
        required_player_roles: ["role-a", "role-b"],
        completion_predicate: { mode: "all", items: [{ key: "k1", op: "gte", value: 1 }] },
        recovery_policy: ["motivation_link"]
      },
      {
        event_id: "V1", type: "variable", required: false, chapter_id: "ch-1",
        predecessors: [], fixed_facts: [], required_player_roles: [],
        completion_predicate: "dynamic", recovery_policy: []
      },
      {
        event_id: "O1", type: "optional", required: false, chapter_id: "ch-1",
        predecessors: [], fixed_facts: [], required_player_roles: [],
        completion_predicate: "optional", recovery_policy: []
      },
      {
        event_id: "A2", type: "fixed", required: true, chapter_id: "ch-2",
        predecessors: ["A1", "M1"], fixed_facts: ["事实二"],
        required_player_roles: [], completion_predicate: "done-a2",
        recovery_policy: []
      }
    ]
  };
}

/* ---------- 模块形态 / 边界 ---------- */
{
  t("导出 API 与 VERSION",
    typeof STORY.VERSION === "number"
    && ["normalizeStory", "validateStory", "chapterById", "anchorById",
        "chapterRequiredAnchors", "chapterCompletion"]
      .every(k => typeof STORY[k] === "function"));

  t("源码零 DOM/网络/定时器/外部依赖/谓词执行，且不写死 fixture 业务名",
    !/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src)
    && !/https?:\/\//.test(src)
    && !/\beval\b/.test(src)
    && !/(?:测试故事|fixture-source|role-a|ch-1|A1)/.test(src));

  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  let vmOk = true;
  try { vm.runInContext(src, ctx); } catch(e){ vmOk = false; }
  t("VM 经典脚本加载挂到 globalThis.RP_STORY",
    vmOk && ctx.RP_STORY && typeof ctx.RP_STORY.validateStory === "function"
    && typeof ctx.RP_STORY.normalizeStory === "function"
    && typeof ctx.RP_STORY.chapterCompletion === "function");
}

/* ---------- 合法 fixture 与查询辅助 ---------- */
{
  const story = fixture();
  const before = json(story);
  const res = STORY.validateStory(story);
  t("合法 fixture 通过且无 error/warning",
    res.ok === true && res.errors.length === 0 && res.warnings.length === 0,
    json(res));
  t("validateStory 不修改入参",
    json(story) === before);

  const ch = STORY.chapterById(story, "ch-1");
  t("chapterById 命中并返回规范化章节",
    ch && ch.chapter_id === "ch-1" && ch.objective === "目标一");
  t("chapterById / anchorById 未知 ID 返回 null",
    STORY.chapterById(story, "nope") === null
    && STORY.anchorById(story, "nope") === null
    && STORY.chapterById(null, "ch-1") === null);
  const an = STORY.anchorById(story, "M1");
  t("anchorById 返回锚点字段",
    an && an.event_id === "M1" && an.type === "mandatory_participation");
  const req = STORY.chapterRequiredAnchors(story, "ch-1");
  t("chapterRequiredAnchors 只返回必选锚点且不含 optional",
    Array.isArray(req) && req.length === 2
    && req.map(a => a.event_id).join(",") === "A1,M1"
    && !req.some(a => a.event_id === "O1"));
  t("chapterRequiredAnchors 未知章节返回空数组",
    Array.isArray(STORY.chapterRequiredAnchors(story, "nope"))
    && STORY.chapterRequiredAnchors(story, "nope").length === 0);
  t("validateStory 坏输入不抛且返回 ok:false",
    (() => {
      try {
        const r = STORY.validateStory(null);
        return r && r.ok === false && Array.isArray(r.errors) && r.errors.length > 0;
      } catch(e){ return false; }
    })());
}

/* ---------- ID 缺失/非法/重复 ---------- */
{
  const a = fixture();
  delete a.story_id;
  const ra = STORY.validateStory(a);
  t("缺 story_id 报 missing_id 且 path 清晰",
    ra.ok === false && errHas(ra, "missing_id", "Story")
    && ra.errors.some(e => e.path === "story_id"));

  const b = fixture();
  delete b.chapters[0].chapter_id;
  const rb = STORY.validateStory(b);
  t("缺 chapter_id 报 missing_id",
    rb.ok === false && hasCode(rb, "missing_id")
    && rb.errors.some(e => e.path === "chapters[0].chapter_id"));

  const c = fixture();
  delete c.scenes[0].scene_id;
  const rc = STORY.validateStory(c);
  t("缺 scene_id 报 missing_id",
    rc.ok === false && hasCode(rc, "missing_id")
    && rc.errors.some(e => e.path === "scenes[0].scene_id"));

  const d = fixture();
  delete d.anchors[0].event_id;
  const rd = STORY.validateStory(d);
  t("缺 anchor event_id 报 missing_id",
    rd.ok === false && hasCode(rd, "missing_id")
    && rd.errors.some(e => e.path === "anchors[0].event_id"));

  const e = fixture();
  e.story_id = "bad id with space";
  const re = STORY.validateStory(e);
  t("非法 ID 格式报 invalid_id",
    re.ok === false && hasCode(re, "invalid_id")
    && re.errors.some(x => x.path === "story_id"));

  const f = fixture();
  f.chapters.push(Object.assign({}, clone(f.chapters[0]), {
    scene_ids: [], required_anchor_ids: [], optional_anchor_ids: []
  }));
  const rf = STORY.validateStory(f);
  t("重复 chapter_id 报 duplicate_id 并带 ID",
    rf.ok === false && errHas(rf, "duplicate_id", "ch-1")
    && rf.errors.some(e => e.path === "chapters[2].chapter_id"));

  const g = fixture();
  g.anchors.push(clone(g.anchors[0]));
  const rg = STORY.validateStory(g);
  t("重复 anchor event_id 报 duplicate_id 并带 ID",
    rg.ok === false && errHas(rg, "duplicate_id", "A1")
    && rg.errors.some(e => e.path === "anchors[5].event_id"));

  const h = fixture();
  h.scenes.push(clone(h.scenes[0]));
  const rh = STORY.validateStory(h);
  t("重复 scene_id 报 duplicate_id 并带 ID",
    rh.ok === false && errHas(rh, "duplicate_id", "sc-1"));

  const k = fixture();
  k.arcs.push({ arc_id: "arc-1", title: "重复卷", chapter_ids: [] });
  const rk = STORY.validateStory(k);
  t("重复 arc_id 报 duplicate_id 并带 ID",
    rk.ok === false && errHas(rk, "duplicate_id", "arc-1"));
}

/* ---------- 未知引用与归属一致性 ---------- */
{
  const a = fixture();
  a.arcs[0].chapter_ids.push("ch-missing");
  t("arc.chapter_ids 未知章报 unknown_arc_chapter 并带 ID",
    errHas(STORY.validateStory(a), "unknown_arc_chapter", "ch-missing"));

  const b = fixture();
  b.chapters[0].arc_id = "arc-missing";
  t("chapter.arc_id 未知报 unknown_arc 并带 ID",
    errHas(STORY.validateStory(b), "unknown_arc", "arc-missing"));

  const c = fixture();
  c.arcs.push({ arc_id: "arc-2", title: "第二卷", chapter_ids: ["ch-2"] });
  const rc = STORY.validateStory(c);
  t("章节归属多卷/归属不一致报 arc_chapter_mismatch",
    rc.ok === false && hasCode(rc, "arc_chapter_mismatch"));

  const d = fixture();
  d.chapters[1].arc_id = "arc-missing";
  t("归属不一致（Arc 存在但 chapter_ids 不含本章）也报 arc_chapter_mismatch",
    (() => {
      const x = fixture();
      x.arcs[0].chapter_ids = ["ch-1"];
      x.chapters[1].arc_id = "arc-1";
      const r = STORY.validateStory(x);
      return r.ok === false && hasCode(r, "arc_chapter_mismatch");
    })());

  const e = fixture();
  e.chapters[0].scene_ids.push("sc-missing");
  t("chapter.scene_ids 未知报 unknown_scene 并带 ID",
    errHas(STORY.validateStory(e), "unknown_scene", "sc-missing"));

  const f = fixture();
  f.chapters[0].required_anchor_ids.push("A-missing");
  t("required anchor 未知报 unknown_required_anchor 并带 ID",
    errHas(STORY.validateStory(f), "unknown_required_anchor", "A-missing"));

  const g = fixture();
  g.chapters[0].optional_anchor_ids.push("O-missing");
  t("optional anchor 未知报 unknown_optional_anchor 并带 ID",
    errHas(STORY.validateStory(g), "unknown_optional_anchor", "O-missing"));

  const h = fixture();
  h.scenes[1].chapter_id = "ch-1";
  t("scene.chapter_id 与所属章节不一致报 scene_chapter_mismatch",
    (() => {
      const r = STORY.validateStory(h);
      return r.ok === false && hasCode(r, "scene_chapter_mismatch");
    })());

  const i = fixture();
  i.scenes[1].chapter_id = "ch-missing";
  t("scene.chapter_id 未知报 unknown_chapter 并带 ID",
    errHas(STORY.validateStory(i), "unknown_chapter", "ch-missing"));

  const j = fixture();
  j.scenes[0].anchor_ids.push("A-missing");
  t("scene.anchor_ids 未知报 unknown_anchor 并带 ID",
    errHas(STORY.validateStory(j), "unknown_anchor", "A-missing"));

  const k = fixture();
  k.anchors[4].chapter_id = "ch-1";
  const rk = STORY.validateStory(k);
  t("anchor 所属章节与引用章节不一致报 anchor_chapter_mismatch",
    rk.ok === false && hasCode(rk, "anchor_chapter_mismatch")
    && errHas(rk, "anchor_chapter_mismatch", "A2"));

  const l = fixture();
  l.anchors[4].chapter_id = "ch-missing";
  t("anchor.chapter_id 未知报 unknown_chapter 并带 ID",
    errHas(STORY.validateStory(l), "unknown_chapter", "ch-missing"));
}

/* ---------- 前置依赖：自指/缺失/环/跨章节 ---------- */
{
  const a = fixture();
  a.anchors[0].predecessors = ["A1"];
  const ra = STORY.validateStory(a);
  t("前置自指报 self_predecessor 并带 ID",
    ra.ok === false && errHas(ra, "self_predecessor", "A1"));

  const b = fixture();
  b.anchors[0].predecessors = ["A-missing"];
  const rb = STORY.validateStory(b);
  t("缺失 predecessor 报 unknown_predecessor 并带源/目标 ID",
    rb.ok === false && errHas(rb, "unknown_predecessor", "A1")
    && errHas(rb, "unknown_predecessor", "A-missing"));

  const c = fixture();
  c.anchors[0].predecessors = ["A2"];
  c.anchors[4].predecessors = ["A1"];
  const rc = STORY.validateStory(c);
  t("循环依赖 A→B→A 报 dependency_cycle 并给出涉及 ID",
    rc.ok === false && hasCode(rc, "dependency_cycle")
    && errHas(rc, "dependency_cycle", "A1")
    && errHas(rc, "dependency_cycle", "A2"));

  const d = fixture();
  d.anchors.push({
    event_id: "A3", type: "fixed", required: true, chapter_id: "ch-2",
    predecessors: ["A2"], fixed_facts: [], required_player_roles: [],
    completion_predicate: "done-a3", recovery_policy: []
  });
  d.anchors[0].predecessors = ["A3"];
  d.anchors[4].predecessors = ["A1"];
  const rd = STORY.validateStory(d);
  t("三节点环 A1→A2→A3→A1 也报 dependency_cycle 且包含全部 ID",
    rd.ok === false && hasCode(rd, "dependency_cycle")
    && errHas(rd, "dependency_cycle", "A1")
    && errHas(rd, "dependency_cycle", "A2")
    && errHas(rd, "dependency_cycle", "A3"));

  const e = fixture();
  t("跨章节前置（ch-2 的 A2 依赖 ch-1 的 A1/M1）不误报",
    STORY.validateStory(e).ok === true
    && STORY.validateStory(e).errors.length === 0);
}

/* ---------- 锚点类型 / required / 参与方式 ---------- */
{
  const a = fixture();
  a.chapters[0].required_anchor_ids.push("O1");
  const ra = STORY.validateStory(a);
  t("optional 被 required 引用报 optional_in_required 并带 ID",
    ra.ok === false && errHas(ra, "optional_in_required", "O1"));

  const b = fixture();
  b.chapters[0].required_anchor_ids.push("V1");
  const rb = STORY.validateStory(b);
  t("variable 进 required 报 variable_in_required 并带 ID",
    rb.ok === false && errHas(rb, "variable_in_required", "V1"));

  const c = fixture();
  c.anchors[1].required_player_roles = [];
  const rc = STORY.validateStory(c);
  t("mandatory 缺 required_player_roles 报错并带 ID",
    rc.ok === false && errHas(rc, "missing_required_player_roles", "M1"));

  const d = fixture();
  d.anchors[1].required_player_roles = ["   "];
  t("mandatory 的 required_player_roles 仅空白也报错",
    hasCode(STORY.validateStory(d), "missing_required_player_roles"));

  const e = fixture();
  delete e.anchors[1].completion_predicate;
  const re = STORY.validateStory(e);
  t("mandatory 缺 completion_predicate 报错并带 ID",
    re.ok === false && errHas(re, "missing_completion_predicate", "M1"));

  const f = fixture();
  f.anchors[1].completion_predicate = "   ";
  t("mandatory 的 completion_predicate 仅空白也报错",
    hasCode(STORY.validateStory(f), "missing_completion_predicate"));

  const g = fixture();
  delete g.anchors[0].completion_predicate;
  const rg = STORY.validateStory(g);
  t("required anchor 无 completion_predicate 报错",
    rg.ok === false && errHas(rg, "missing_completion_predicate", "A1"));

  const h = fixture();
  h.anchors[0].completion_predicate = "  ";
  t("required anchor 的 completion_predicate 为空白字符串也报错",
    hasCode(STORY.validateStory(h), "missing_completion_predicate"));

  const i = fixture();
  i.anchors[0].required = false;
  const ri = STORY.validateStory(i);
  t("fixed 且 required=false 报 fixed_required_false",
    ri.ok === false && errHas(ri, "fixed_required_false", "A1"));

  const j = fixture();
  delete j.anchors[0].required;
  t("fixed 缺 required=true 同样报 fixed_required_false",
    hasCode(STORY.validateStory(j), "fixed_required_false"));

  const k = fixture();
  k.anchors[1].required = false;
  const rk = STORY.validateStory(k);
  t("mandatory_participation 且 required=false 报 mandatory_required_false",
    rk.ok === false && errHas(rk, "mandatory_required_false", "M1"));

  const l = fixture();
  l.anchors[3].required = true;
  const rl = STORY.validateStory(l);
  t("optional 且 required=true 报 optional_required_true",
    rl.ok === false && errHas(rl, "optional_required_true", "O1"));

  const m = fixture();
  delete m.anchors[3].required;
  t("optional 不带 required（或 false）合法",
    STORY.validateStory(m).ok === true);

  const n = fixture();
  n.anchors[0].predecessors = ["O1"];
  const rn = STORY.validateStory(n);
  t("required 锚点依赖 optional 锚点报 optional_blocks_required",
    rn.ok === false && errHas(rn, "optional_blocks_required", "A1")
    && errHas(rn, "optional_blocks_required", "O1"));

  const o = fixture();
  o.anchors[0].type = "unknown_type";
  t("未知 anchor type 报 invalid_anchor_type",
    hasCode(STORY.validateStory(o), "invalid_anchor_type"));

  const p = fixture();
  p.mode = "sandbox";
  t("非法 story mode 报 invalid_mode",
    hasCode(STORY.validateStory(p), "invalid_mode"));

  const q = fixture();
  q.chapters[0].required_anchor_ids.push("A1");
  t("重复引用通过 normalize 去重后仍不误报",
    STORY.validateStory(q).ok === true);
}

/* ---------- order / checkpoint / goal_checks ---------- */
{
  const a = fixture();
  a.chapters[1].order = 1;
  const ra = STORY.validateStory(a);
  t("重复 order 报 duplicate_order 并带章节信息",
    ra.ok === false && hasCode(ra, "duplicate_order")
    && ra.errors.some(e => e.code === "duplicate_order"
      && String(e.message).indexOf("ch-2") >= 0));

  const b = fixture();
  b.chapters[0].checkpoint = "";
  const rb = STORY.validateStory(b);
  t("缺 checkpoint 产生 warning，仍 ok:true",
    rb.ok === true && hasWarn(rb, "missing_checkpoint")
    && rb.warnings.some(e => e.path === "chapters[0].checkpoint"
      && String(e.message).indexOf("ch-1") >= 0));

  const c = fixture();
  delete c.chapters[1].checkpoint;
  t("checkpoint 字段缺失也产生 missing_checkpoint warning",
    hasWarn(STORY.validateStory(c), "missing_checkpoint")
    && STORY.validateStory(c).ok === true);

  const d = fixture();
  d.chapters[0].goal_checks = { mode: "xor", items: [] };
  t("goal_checks.mode 非法报 invalid_goal_checks_mode",
    hasCode(STORY.validateStory(d), "invalid_goal_checks_mode"));

  const e = fixture();
  e.chapters[0].goal_checks = { mode: "all", items: [{ key: "x", op: "bad", value: 1 }] };
  t("goal_checks item op 非法报 invalid_goal_check_op",
    hasCode(STORY.validateStory(e), "invalid_goal_check_op"));
}

/* ---------- chapterCompletion 证据规则 ---------- */
{
  const story = fixture();
  const full = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"],
    completedAnchorIds: ["A2"],
    playerContributions: { M1: { role: "role-a", contributed: true } }
  });
  t("必选全完成 + mandatory 有玩家贡献 => complete",
    full.complete === true && full.missing.length === 0
    && full.reasons.length === 0, json(full));

  const byEvent = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"],
    playerContributions: { M1: true }
  });
  t("玩家贡献按 event_id 记账也识别",
    byEvent.complete === true && byEvent.missing.length === 0);

  const byRole = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"],
    playerContributions: { "role-b": true }
  });
  t("玩家贡献按角色记账也识别",
    byRole.complete === true && byRole.missing.length === 0);

  const aliasState = STORY.chapterCompletion(story, "ch-1", {
    completed_events: ["A1"],
    completed_anchor_ids: ["M1"],
    player_contributions: { "role-a": true }
  });
  t("state 兼容 snake_case 别名（completed_events/completed_anchor_ids/player_contributions）",
    aliasState.complete === true && aliasState.missing.length === 0);

  const missingFixed = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["M1"],
    playerContributions: { M1: true }
  });
  t("缺必选 fixed 锚点 => complete:false 且 missing 含 A1",
    missingFixed.complete === false
    && missingFixed.missing.indexOf("A1") >= 0
    && missingFixed.reasons.some(r => String(r).indexOf("A1") >= 0));

  const missingMandatory = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1"],
    playerContributions: { M1: true }
  });
  t("缺 mandatory 事件本身 => complete:false 且 missing 含 M1",
    missingMandatory.complete === false
    && missingMandatory.missing.indexOf("M1") >= 0);

  const noContribution = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"]
  });
  t("mandatory 事件完成但无玩家贡献 => complete:false",
    noContribution.complete === false
    && noContribution.missing.indexOf("M1") >= 0
    && noContribution.reasons.some(r => String(r).indexOf("contribution") >= 0));

  const falseContribution = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"],
    playerContributions: { M1: false }
  });
  t("玩家贡献为 false 不算真实贡献",
    falseContribution.complete === false
    && falseContribution.missing.indexOf("M1") >= 0);

  const negObjContribution = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"],
    playerContributions: { M1: { contributed: false, role: "role-a" } }
  });
  t("玩家贡献对象显式 contributed:false 不算真实贡献",
    negObjContribution.complete === false
    && negObjContribution.missing.indexOf("M1") >= 0);

  const optionalMissing = STORY.chapterCompletion(story, "ch-1", {
    completedEvents: ["A1", "M1"],
    playerContributions: { M1: true }
  });
  t("optional 锚点 O1 未完成不影响章节完成",
    optionalMissing.complete === true
    && optionalMissing.missing.indexOf("O1") < 0);

  const stringPredicateNotEval = fixture();
  stringPredicateNotEval.anchors[0].completion_predicate = "1 === 1";
  const noEvidence = STORY.chapterCompletion(stringPredicateNotEval, "ch-1", {
    completedEvents: ["M1"],
    playerContributions: { M1: true }
  });
  t("字符串 completion_predicate 不被当作完成证据",
    noEvidence.complete === false
    && noEvidence.missing.indexOf("A1") >= 0);

  const structuredPredicateNotEvidence = fixture();
  structuredPredicateNotEvidence.anchors[0].completion_predicate =
    { mode: "any", items: [{ key: "x", op: "gte", value: 1 }] };
  const noEventEvidence = STORY.chapterCompletion(structuredPredicateNotEvidence, "ch-1", {
    completedEvents: ["M1"],
    playerContributions: { M1: true },
    vars: { x: 1 }
  });
  t("结构化谓词字段本身不替代 completedEvents 证据",
    noEventEvidence.complete === false
    && noEventEvidence.missing.indexOf("A1") >= 0);

  const nullState = STORY.chapterCompletion(story, "ch-1", null);
  t("state 缺失/坏输入不抛且不完成",
    nullState.complete === false
    && nullState.missing.indexOf("A1") >= 0
    && nullState.missing.indexOf("M1") >= 0);

  const unknownChapter = STORY.chapterCompletion(story, "nope", {});
  t("chapterCompletion 未知章节返回 complete:false 与原因",
    unknownChapter.complete === false
    && Array.isArray(unknownChapter.missing)
    && Array.isArray(unknownChapter.reasons)
    && unknownChapter.reasons.length > 0);

  const ch2 = STORY.chapterCompletion(story, "ch-2", {
    completedEvents: ["A1", "M1", "A2"]
  });
  t("ch-2 必选 A2 完成即可（不重复要求上一章锚点）",
    ch2.complete === true && ch2.missing.length === 0);
}

/* ---------- normalizeStory：兼容 snake/camel、不修改原对象、嵌入统一 ---------- */
{
  const camel = {
    storyId: "story-camel",
    title: "驼峰故事",
    sourceRef: "camel-source",
    version: 2,
    mode: "restore",
    arcs: [{ arcId: "arc-c", title: "卷", chapterIds: ["c-1"] }],
    chapters: [{
      chapterId: "c-1", order: 1, arcId: "arc-c",
      title: "章", objective: "目标",
      sceneIds: ["s-1"], requiredAnchorIds: ["e-1"], optionalAnchorIds: ["e-2"],
      unlockIf: [], checkpoint: "cp-1",
      goalChecks: { mode: "all", items: [{ key: "v", op: "gte", value: 1 }] },
      anchors: [{
        eventId: "e-3", type: "fixed", required: true,
        predecessors: [], fixedFacts: ["f"],
        requiredPlayerRoles: [], completionPredicate: "p",
        recoveryPolicy: []
      }]
    }],
    scenes: [{
      sceneId: "s-1", chapterId: "c-1", location: "loc",
      timeWindow: "t", allowedActions: ["a"], skippable: true,
      anchorIds: ["e-1", "e-2"]
    }],
    anchors: [
      {
        eventId: "e-1", type: "fixed", required: true, chapterId: "c-1",
        predecessors: [], fixedFacts: [], requiredPlayerRoles: [],
        completionPredicate: "p1", recoveryPolicy: []
      },
      {
        eventId: "e-2", type: "optional", required: false, chapterId: "c-1",
        predecessors: [], fixedFacts: [], requiredPlayerRoles: [],
        completionPredicate: "p2", recoveryPolicy: []
      }
    ]
  };
  const snap = json(camel);
  const norm = STORY.normalizeStory(camel);
  t("normalizeStory 不修改原对象",
    json(camel) === snap);
  t("normalizeStory 统一 snake_case 读取（story/arc/chapter/scene/anchor）",
    norm.story_id === "story-camel" && norm.source_ref === "camel-source"
    && norm.title === "驼峰故事" && norm.mode === "restore"
    && norm.arcs[0].arc_id === "arc-c"
    && norm.arcs[0].chapter_ids.join(",") === "c-1"
    && norm.chapters[0].chapter_id === "c-1"
    && norm.chapters[0].scene_ids.join(",") === "s-1"
    && norm.chapters[0].required_anchor_ids.join(",") === "e-1"
    && norm.chapters[0].optional_anchor_ids.join(",") === "e-2"
    && norm.chapters[0].goal_checks.mode === "all"
    && norm.chapters[0].goal_checks.items[0].key === "v"
    && norm.scenes[0].scene_id === "s-1"
    && norm.scenes[0].time_window === "t"
    && norm.scenes[0].allowed_actions.join(",") === "a"
    && norm.scenes[0].anchor_ids.join(",") === "e-1,e-2"
    && norm.anchors[0].event_id === "e-1"
    && norm.anchors[0].completion_predicate === "p1");
  t("normalizeStory 把 chapter 内嵌 anchors 统一收集到 story.anchors 并从 chapter 移除",
    norm.anchors.length === 3
    && norm.anchors[2].event_id === "e-3"
    && norm.anchors[2].chapter_id === "c-1"
    && norm.chapters[0].anchors === undefined);
  t("camelCase fixture 经 normalize 后通过 validateStory",
    STORY.validateStory(camel).ok === true);

  const dupAliases = fixture();
  dupAliases.chapters[0].requiredAnchorIds = ["O1"];
  const normDup = STORY.normalizeStory(dupAliases);
  t("snake 与 camel 同名键同时存在时只读一份且不拼接（snake 优先）",
    normDup.chapters[0].required_anchor_ids.join(",") === "A1,M1");

  const dupRefs = fixture();
  dupRefs.chapters[0].required_anchor_ids = ["A1", "A1", "M1"];
  const normRefs = STORY.normalizeStory(dupRefs);
  t("normalizeStory 对 ID 引用列表去重读取",
    normRefs.chapters[0].required_anchor_ids.join(",") === "A1,M1");

  const embeddedOnly = {
    storyId: "story-embed",
    chapters: [{
      chapterId: "ch-e", checkpoint: "cp-e",
      scenes: [{ sceneId: "sc-e", location: "loc-e" }],
      anchors: [{
        eventId: "E1", type: "fixed", required: true,
        completionPredicate: "done"
      }]
    }]
  };
  const normEmbed = STORY.normalizeStory(embeddedOnly);
  const rEmbed = STORY.validateStory(embeddedOnly);
  t("仅 chapter 内嵌 anchors/scenes 时 normalize 统一并自动关联本章",
    normEmbed.anchors.length === 1 && normEmbed.scenes.length === 1
    && normEmbed.scenes[0].chapter_id === "ch-e"
    && normEmbed.chapters[0].scene_ids.join(",") === "sc-e"
    && normEmbed.chapters[0].required_anchor_ids.join(",") === "E1"
    && rEmbed.ok === true, json(rEmbed));
  const cEmbed = STORY.chapterCompletion(embeddedOnly, "ch-e", {
    completedEvents: ["E1"]
  });
  t("内嵌锚点同样按证据参与章节完成判定",
    cEmbed.complete === true && cEmbed.missing.length === 0);

  const topAndEmbed = {
    storyId: "story-both",
    chapters: [{
      chapterId: "ch-b", checkpoint: "cp-b",
      anchors: [
        { eventId: "X1", type: "fixed", required: true, completionPredicate: "d1" },
        { eventId: "X2", type: "optional", required: false, completionPredicate: "d2" }
      ]
    }],
    anchors: [
      { eventId: "X1", type: "fixed", required: true, completionPredicate: "d1" }
    ]
  };
  const normBoth = STORY.normalizeStory(topAndEmbed);
  t("顶层与 chapter 内嵌同一 anchor ID 时合并去重并补齐 chapter_id",
    normBoth.anchors.length === 2
    && normBoth.anchors[0].event_id === "X1"
    && normBoth.anchors[0].chapter_id === "ch-b"
    && normBoth.anchors[1].event_id === "X2");
  t("合并去重后的故事校验通过",
    STORY.validateStory(topAndEmbed).ok === true);
}

/* ---------- north_star / 章节目标元数据 ---------- */
{
  const m = fixture();
  m.northStar = "北极星目标";
  m.chapters[0].cost = "代价一";
  m.chapters[0].opponent = "对手一";
  m.chapters[0].deadline = "天亮前";
  m.chapters[0].deadlineTurns = 12;
  m.chapters[0].endHook = "结尾钩子";
  m.chapters[0].nextQuestion = "下一问";
  const mSnap = json(m);
  const nm = STORY.normalizeStory(m);
  t("normalizeStory 统一输出 north_star 与章节元数据 snake_case",
    nm.north_star === "北极星目标" && nm.northStar === undefined
    && nm.chapters[0].cost === "代价一"
    && nm.chapters[0].opponent === "对手一"
    && nm.chapters[0].deadline === "天亮前"
    && nm.chapters[0].deadline_turns === 12
    && nm.chapters[0].deadlineTurns === undefined
    && nm.chapters[0].end_hook === "结尾钩子"
    && nm.chapters[0].endHook === undefined
    && nm.chapters[0].next_question === "下一问"
    && nm.chapters[0].nextQuestion === undefined, json(nm.chapters[0]));
  const rm = STORY.validateStory(m);
  t("含新增元数据的 Story 校验通过且不修改入参",
    rm.ok === true && rm.errors.length === 0 && json(m) === mSnap);

  const oldStory = fixture();
  const oldNorm = STORY.normalizeStory(oldStory);
  t("旧 Story 缺省新增字段仍校验通过且不伪造元数据",
    STORY.validateStory(oldStory).ok === true
    && !("north_star" in oldNorm)
    && !("cost" in oldNorm.chapters[0])
    && !("deadline_turns" in oldNorm.chapters[0]));

  const badA = fixture();
  badA.north_star = { text: "x" };
  const badB = fixture();
  badB.northStar = ["x"];
  const badC = fixture();
  badC.chapters[0].cost = { text: "x" };
  const badD = fixture();
  badD.chapters[1].endHook = ["x"];
  const badE = fixture();
  badE.chapters[0].next_question = 123;
  const rA = STORY.validateStory(badA);
  const rB = STORY.validateStory(badB);
  const rC = STORY.validateStory(badC);
  const rD = STORY.validateStory(badD);
  const rE = STORY.validateStory(badE);
  t("字符串元数据对象/数组/非字符串类型被 validateStory 拒绝并给清晰 path",
    rA.ok === false && hasCode(rA, "invalid_type")
    && rA.errors.some(e => e.path === "north_star")
    && rB.ok === false && rB.errors.some(e => e.path === "north_star")
    && rC.ok === false && hasCode(rC, "invalid_type")
    && rC.errors.some(e => e.path === "chapters[0].cost")
    && rD.ok === false && rD.errors.some(e => e.path === "chapters[1].end_hook")
    && rE.ok === false && rE.errors.some(e => e.path === "chapters[0].next_question"));

  const badDeadlines = [0, -1, 1.5, "12", null, {}];
  t("deadline_turns 非正整数被 validateStory 拒绝并给清晰 code/path",
    badDeadlines.every(function(v){
      const x = fixture();
      x.chapters[0].deadline_turns = v;
      const r = STORY.validateStory(x);
      return r.ok === false
        && r.errors.some(e => e.code === "invalid_deadline_turns"
          && e.path === "chapters[0].deadline_turns");
    }));
}

/* ---------- judge_rules：归一 / 浅校验 / 旧 Story 兼容 ---------- */
{
  const s = fixture();
  s.judge_rules = [
    {
      id: "r1", kind: "forbidden_terms",
      terms: ["去美国", "离开本市"], mode: "hard",
      code: "forbidden_action", reason: "不能离开",
      decision_level: "L3"
    },
    {
      id: "r2", type: "required_terms",
      terms: ["验纸"], mode: "soft",
      code: "must_verify", reason: "需要验纸",
      decisionLevel: "L2"
    },
    {
      id: "r3", kind: "allowed_actions",
      actions: ["验纸", "追问"], mode: "soft",
      code: "action_not_allowed", reason: "只能留在本地",
      decision_level: "L2"
    }
  ];
  const snap = json(s);
  const ns = STORY.normalizeStory(s);
  t("normalizeStory 统一输出 judge_rules（snake_case）并支持 kind/type 与 decisionLevel 别名",
    Array.isArray(ns.judge_rules) && ns.judge_rules.length === 3
    && ns.judge_rules[0].id === "r1"
    && ns.judge_rules[0].kind === "forbidden_terms"
    && ns.judge_rules[0].terms.join(",") === "去美国,离开本市"
    && ns.judge_rules[0].mode === "hard"
    && ns.judge_rules[0].code === "forbidden_action"
    && ns.judge_rules[0].reason === "不能离开"
    && ns.judge_rules[0].decision_level === "L3"
    && ns.judge_rules[0].decisionLevel === undefined
    && ns.judge_rules[1].kind === "required_terms"
    && ns.judge_rules[1].type === undefined
    && ns.judge_rules[1].decision_level === "L2"
    && ns.judge_rules[1].decisionLevel === undefined
    && ns.judge_rules[2].kind === "allowed_actions"
    && ns.judge_rules[2].actions.join(",") === "验纸,追问", json(ns.judge_rules));
  t("normalizeStory 对 judge_rules 深拷贝、去危险键且不修改入参",
    json(s) === snap
    && (() => {
      const x = fixture();
      x.judgeRules = [{
        kind: "forbidden_terms", terms: ["a"], mode: "hard", decisionLevel: "L3"
      }];
      const n = STORY.normalizeStory(x);
      n.judge_rules[0].terms.push("b");
      const dirty = JSON.parse('{"story_id":"s","judge_rules":[{"kind":"forbidden_terms","terms":["x"],"__proto__":{"bad":1},"constructor":"x"}]}');
      const dn = STORY.normalizeStory(dirty);
      const item = dn.judge_rules[0];
      return x.judgeRules[0].terms.length === 1
        && !Object.prototype.hasOwnProperty.call(item, "__proto__")
        && !Object.prototype.hasOwnProperty.call(item, "constructor")
        && item.kind === "forbidden_terms";
    })());
  const vr = STORY.validateStory(s);
  t("合法 judge_rules 通过 validateStory 且不修改入参",
    vr.ok === true && vr.errors.length === 0 && json(s) === snap, json(vr));
  t("judgeRules 驼峰输入经 normalize 转为 judge_rules 且校验通过",
    (() => {
      const x = fixture();
      x.judgeRules = [{ type: "forbidden_terms", terms: ["a"], decisionLevel: "L3" }];
      const n = STORY.normalizeStory(x);
      return !("judgeRules" in n) && n.judge_rules[0].kind === "forbidden_terms"
        && n.judge_rules[0].decision_level === "L3"
        && STORY.validateStory(x).ok === true;
    })());

  const badArray = fixture();
  badArray.judge_rules = { kind: "forbidden_terms", terms: ["x"] };
  const rArray = STORY.validateStory(badArray);
  t("judge_rules 非数组报 invalid_type 且 path 清晰",
    rArray.ok === false
    && rArray.errors.some(e => e.code === "invalid_type" && e.path === "judge_rules"));

  const badItem = fixture();
  badItem.judge_rules = ["not-object"];
  const rItem = STORY.validateStory(badItem);
  t("judge_rules 非对象项报 invalid_judge_rule 且 path 清晰",
    rItem.ok === false
    && rItem.errors.some(e => e.code === "invalid_judge_rule"
      && e.path === "judge_rules[0]"));

  const badKinds = ["unknown", "", "forbidden"];
  t("非法 judge_rules kind 报 invalid_judge_rule_kind 且 path 清晰",
    badKinds.every(function(k){
      const x = fixture();
      x.judge_rules = [{ kind: k, terms: ["x"] }];
      if(k === ""){
        x.judge_rules = [{ terms: ["x"] }];
      }
      const r = STORY.validateStory(x);
      return r.ok === false
        && r.errors.some(e => e.code === "invalid_judge_rule_kind"
          && e.path === "judge_rules[0].kind");
    }));

  t("forbidden_terms/required_terms 缺空或非字符串 terms 报错且允许空 actions",
    (() => {
      const variants = [
        { kind: "forbidden_terms" },
        { kind: "forbidden_terms", terms: [] },
        { kind: "forbidden_terms", terms: ["  "] },
        { kind: "required_terms", terms: ["ok", 123] }
      ];
      return variants.every(function(rule){
        const x = fixture();
        x.judge_rules = [rule];
        const r = STORY.validateStory(x);
        return r.ok === false
          && r.errors.some(e => e.code === "invalid_judge_rule_terms"
            && e.path === "judge_rules[0].terms");
      });
    })());

  t("allowed_actions 缺空或非字符串 actions 报错且 path 清晰",
    (() => {
      const variants = [
        { kind: "allowed_actions" },
        { kind: "allowed_actions", actions: [] },
        { kind: "allowed_actions", actions: ["x", ""] }
      ];
      return variants.every(function(rule){
        const x = fixture();
        x.judge_rules = [rule];
        const r = STORY.validateStory(x);
        return r.ok === false
          && r.errors.some(e => e.code === "invalid_judge_rule_actions"
            && e.path === "judge_rules[0].actions");
      });
    })());

  t("非法 judge_rules mode 报 invalid_judge_rule_mode 且 path 清晰",
    (() => {
      return ["strict", "", "HARD"].every(function(mode){
        const x = fixture();
        x.judge_rules = [{ kind: "forbidden_terms", terms: ["x"], mode: mode }];
        const r = STORY.validateStory(x);
        return r.ok === false
          && r.errors.some(e => e.code === "invalid_judge_rule_mode"
            && e.path === "judge_rules[0].mode");
      });
    })());

  t("非法 judge_rules decision_level/decisionLevel 报错且 path 清晰",
    (() => {
      const levels = ["L5", "L9", "high", "l3"];
      return levels.every(function(lv, idx){
        const x = fixture();
        const rule = { kind: "forbidden_terms", terms: ["x"] };
        rule[idx % 2 === 0 ? "decision_level" : "decisionLevel"] = lv;
        x.judge_rules = [rule];
        const r = STORY.validateStory(x);
        return r.ok === false
          && r.errors.some(e => e.code === "invalid_judge_rule_decision_level"
            && e.path === "judge_rules[0].decision_level");
      });
    })());

  const oldStory = fixture();
  const oldNorm = STORY.normalizeStory(oldStory);
  t("旧 Story 缺省 judge_rules 兼容：校验通过且 normalize 不伪造该字段",
    STORY.validateStory(oldStory).ok === true
    && !("judge_rules" in oldNorm)
    && !("judgeRules" in oldNorm));
}

console.log("story: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
