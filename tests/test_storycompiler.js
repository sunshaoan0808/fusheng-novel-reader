/* P1-4 · StoryCompiler 人工审核配置 → Story JSON 纯模块回归
 * 直接运行：node tests/test_storycompiler.js
 * 覆盖：模块形态与纯模块边界、嵌套/顶层两种 anchors 写法、snake/camel、
 * 人工审核门、必填元数据、ID/归属补全、required/optional 推导、
 * 不自动补写缺失字段、未知前置/循环依赖透传、不修改入参与确定性输出。 */
"use strict";
const assert = require("assert");
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const ROOT = path.join(__dirname, "..");
const MODULE_PATH = path.join(ROOT, "www", "rp", "storycompiler.js");
const STORY = require(path.join(ROOT, "www", "rp", "story.js"));
const COMPILER = require(MODULE_PATH);
const src = fs.readFileSync(MODULE_PATH, "utf8");

let pass = 0, fail = 0;
function t(name, fn){
  try { fn(); pass++; }
  catch(e){
    fail++;
    console.log("FAIL: " + name + " :: " + (e && e.stack || e));
  }
}
const json = v => JSON.stringify(v);
const clone = v => JSON.parse(JSON.stringify(v));
const hasOwn = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
const hasCode = (res, code) => res && Array.isArray(res.errors)
  && res.errors.some(e => e && e.code === code);
const anchorOf = (story, id) => story.anchors.find(a => a.event_id === id);

function fixture(){
  return {
    story_id: "pilot_story",
    title: "示例故事",
    source_ref: "licensed-or-original-source",
    version: 1,
    mode: "restore",
    review: { approved: true, reviewer: "planner", reviewed_at: "2027-01-01" },
    arcs: [
      { arc_id: "arc-1", title: "第一篇章", chapter_ids: ["ch-1", "ch-2"] }
    ],
    chapters: [
      {
        chapter_id: "ch-1", order: 1, arc_id: "arc-1",
        title: "第一章", objective: "完成第一件事", checkpoint: "ch-1-start",
        scenes: [
          {
            scene_id: "sc-1", location: "教室", time_window: "放学后",
            allowed_actions: ["对话", "调查"], skippable: false,
            anchors: [
              {
                event_id: "A1", type: "fixed", required: true,
                predecessors: [], fixed_facts: ["完成准备工作"],
                required_player_roles: [], completion_predicate: "preparation_done",
                recovery_policy: []
              },
              {
                event_id: "M1", type: "mandatory_participation", required: true,
                predecessors: ["A1"], fixed_facts: [],
                required_player_roles: ["协助"],
                completion_predicate: "preparation_done AND player_contributed",
                recovery_policy: ["invite", "checkpoint"]
              },
              {
                event_id: "O1", type: "optional", required: false,
                predecessors: [], fixed_facts: [], required_player_roles: [],
                completion_predicate: "optional_done", recovery_policy: []
              },
              {
                event_id: "V1", type: "variable", required: false,
                predecessors: [], fixed_facts: [], required_player_roles: [],
                completion_predicate: "variable_done", recovery_policy: []
              },
              {
                event_id: "W1", type: "world_event", required: false,
                predecessors: [], fixed_facts: [], required_player_roles: [],
                completion_predicate: "world_optional", recovery_policy: []
              },
              {
                event_id: "W2", type: "world_event", required: true,
                predecessors: [], fixed_facts: [], required_player_roles: [],
                completion_predicate: "world_required", recovery_policy: []
              }
            ]
          }
        ]
      },
      {
        chapter_id: "ch-2", order: 2, arc_id: "arc-1",
        title: "第二章", objective: "完成第二件事", checkpoint: "ch-2-start",
        scenes: [
          {
            scene_id: "sc-2", location: "操场", time_window: "清晨",
            allowed_actions: ["等待"], skippable: true,
            anchors: [
              {
                event_id: "A2", type: "fixed", required: true,
                predecessors: ["M1"], fixed_facts: ["事实二"],
                required_player_roles: [], completion_predicate: "done_a2",
                recovery_policy: []
              }
            ]
          }
        ]
      }
    ]
  };
}

function camelFixture(){
  return {
    storyId: "camel_story",
    title: "驼峰故事",
    sourceRef: "manual-source",
    version: 2,
    mode: "strict",
    review: { approved: true, reviewer: "planner", reviewed_at: "2027-02-02" },
    arcs: [{ arcId: "arc-t", title: "顶层", chapterIds: ["ch-t"] }],
    chapters: [{
      chapterId: "ch-t", order: 1, arcId: "arc-t",
      title: "顶层章", objective: "目标", checkpoint: "cp-t",
      scenes: [{
        sceneId: "sc-t", location: "地点", timeWindow: "夜晚",
        allowedActions: ["观察"], skippable: false,
        anchorIds: ["E1", "E2", "E3"]
      }]
    }],
    anchors: [
      {
        eventId: "E1", type: "fixed", required: true,
        predecessors: [], fixedFacts: ["f1"], requiredPlayerRoles: [],
        completionPredicate: "done_e1", recoveryPolicy: []
      },
      {
        eventId: "E2", type: "optional", required: false,
        predecessors: [], fixedFacts: [], requiredPlayerRoles: [],
        completionPredicate: "done_e2", recoveryPolicy: []
      },
      {
        eventId: "E3", type: "world_event", required: false,
        predecessors: [], fixedFacts: [], requiredPlayerRoles: [],
        completionPredicate: "done_e3", recoveryPolicy: []
      }
    ]
  };
}

/* ---------- 模块形态 / 边界 ---------- */
t("导出 API 与 VERSION，并挂载 globalThis", function(){
  assert.strictEqual(typeof COMPILER.VERSION, "number");
  assert.strictEqual(typeof COMPILER.compile, "function");
  assert.strictEqual(typeof COMPILER.validateAuthoring, "function");
  assert.strictEqual(globalThis.RP_STORYCOMPILER, COMPILER);
});

t("源码零 DOM/网络/定时器/动态执行/外部依赖，且不写死 fixture 业务名", function(){
  assert.ok(!/\b(?:document|window|sessionStorage|XMLHttpRequest|fetch|setTimeout|setInterval|require)\b/.test(src));
  assert.ok(!/https?:\/\//.test(src));
  assert.ok(!/\beval\b/.test(src));
  assert.ok(!/\bFunction\b/.test(src));
  assert.ok(!/Date\.now\s*\(/.test(src));
  assert.ok(!/(pilot_story|示例故事|教室|planner|2027-01-01|ch-1|A1)/.test(src));
});

t("VM 经典脚本加载挂到 globalThis.RP_STORYCOMPILER", function(){
  const ctx = { console };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src, ctx);
  assert.ok(ctx.RP_STORYCOMPILER);
  assert.strictEqual(typeof ctx.RP_STORYCOMPILER.compile, "function");
});

/* ---------- 嵌套写法：合法 fixture ---------- */
t("合法嵌套 fixture 编译成功并通过 RP_STORY.validateStory", function(){
  const story = fixture();
  const before = json(story);
  const res = COMPILER.compile(story);
  assert.strictEqual(res.ok, true, json(res));
  assert.ok(Array.isArray(res.errors) && res.errors.length === 0);
  assert.ok(Array.isArray(res.warnings));
  const vr = STORY.validateStory(res.story);
  assert.strictEqual(vr.ok, true, json(vr));
  assert.strictEqual(json(story), before, "compile 不得修改 authoring");
  assert.strictEqual(json(COMPILER.compile(fixture()).story), json(res.story),
    "相同输入输出应确定一致");
});

t("章节/场景/锚点 ID 与归属由嵌套关系补全", function(){
  const res = COMPILER.compile(fixture());
  const s = res.story;
  assert.strictEqual(s.story_id, "pilot_story");
  assert.strictEqual(s.version, 1);
  assert.strictEqual(s.mode, "restore");
  assert.deepStrictEqual(s.chapters[0].scene_ids, ["sc-1"]);
  assert.deepStrictEqual(s.chapters[1].scene_ids, ["sc-2"]);
  assert.strictEqual(s.scenes.length, 2);
  assert.strictEqual(s.scenes[0].scene_id, "sc-1");
  assert.strictEqual(s.scenes[0].chapter_id, "ch-1");
  assert.strictEqual(s.scenes[1].scene_id, "sc-2");
  assert.strictEqual(s.scenes[1].chapter_id, "ch-2");
  assert.strictEqual(anchorOf(s, "A1").chapter_id, "ch-1");
  assert.strictEqual(anchorOf(s, "M1").chapter_id, "ch-1");
  assert.strictEqual(anchorOf(s, "A2").chapter_id, "ch-2");
  assert.strictEqual(anchorOf(s, "A2").predecessors.join(","), "M1");
  assert.strictEqual(anchorOf(s, "M1").fixed_facts.length, 0);
  assert.deepStrictEqual(anchorOf(s, "M1").required_player_roles, ["协助"]);
});

t("required/optional 按 type/required 推导且 scene.anchor_ids 保留归属", function(){
  const s = COMPILER.compile(fixture()).story;
  assert.deepStrictEqual(s.chapters[0].required_anchor_ids,
    ["A1", "M1", "W2"]);
  assert.deepStrictEqual(s.chapters[0].optional_anchor_ids,
    ["O1", "V1", "W1"]);
  assert.deepStrictEqual(s.chapters[1].required_anchor_ids, ["A2"]);
  assert.deepStrictEqual(s.chapters[1].optional_anchor_ids, []);
  assert.deepStrictEqual(s.scenes[0].anchor_ids,
    ["A1", "M1", "O1", "V1", "W1", "W2"]);
  assert.deepStrictEqual(s.scenes[1].anchor_ids, ["A2"]);
  assert.strictEqual(anchorOf(s, "W2").type, "world_event");
});

t("review 原样保留在 review/compile_meta 且不影响校验", function(){
  const s = COMPILER.compile(fixture()).story;
  assert.strictEqual(s.review.approved, true);
  assert.strictEqual(s.review.reviewed_at, "2027-01-01");
  assert.strictEqual(s.compile_meta.review.approved, true);
  assert.strictEqual(s.compile_meta.review.reviewed_at, "2027-01-01");
  assert.strictEqual(s.compile_meta.approved, true);
  assert.strictEqual(STORY.validateStory(s).ok, true);
});

/* ---------- 顶层 anchors + anchor_ids + camelCase ---------- */
t("顶层 anchors + scene.anchor_ids 写法统一编译并补全归属", function(){
  const authoring = camelFixture();
  const before = json(authoring);
  const res = COMPILER.compile(authoring);
  assert.strictEqual(res.ok, true, json(res));
  const s = res.story;
  assert.strictEqual(STORY.validateStory(s).ok, true);
  assert.strictEqual(json(authoring), before);
  assert.strictEqual(s.source_ref, "manual-source");
  assert.strictEqual(s.mode, "strict");
  assert.deepStrictEqual(s.chapters[0].scene_ids, ["sc-t"]);
  assert.strictEqual(s.scenes[0].chapter_id, "ch-t");
  assert.deepStrictEqual(s.scenes[0].anchor_ids, ["E1", "E2", "E3"]);
  assert.deepStrictEqual(s.chapters[0].required_anchor_ids, ["E1"]);
  assert.deepStrictEqual(s.chapters[0].optional_anchor_ids, ["E2", "E3"]);
  ["E1", "E2", "E3"].forEach(id => {
    const a = anchorOf(s, id);
    assert.ok(a, "缺少锚点 " + id);
    assert.strictEqual(a.chapter_id, "ch-t");
  });
  assert.deepStrictEqual(anchorOf(s, "E1").fixed_facts, ["f1"]);
  assert.strictEqual(s.review.reviewed_at, "2027-02-02");
});

/* ---------- 人工审核门与必填元数据 ---------- */
t("未审核 approved:false/缺失 review 返回 unapproved", function(){
  const a = fixture();
  a.review.approved = false;
  const ra = COMPILER.compile(a);
  assert.strictEqual(ra.ok, false);
  assert.strictEqual(ra.code, "unapproved");
  assert.ok(hasCode(ra, "unapproved"));
  assert.ok(!hasOwn(ra, "story"));

  const b = fixture();
  delete b.review;
  const rb = COMPILER.compile(b);
  assert.strictEqual(rb.ok, false);
  assert.strictEqual(rb.code, "unapproved");
  assert.strictEqual(COMPILER.validateAuthoring(b).ok, false);
});

t("缺 source_ref/version/mode 或非法版本/模式返回 errors", function(){
  const a = fixture();
  delete a.source_ref;
  const ra = COMPILER.compile(a);
  assert.strictEqual(ra.ok, false);
  assert.strictEqual(ra.code, "validation_failed");
  assert.ok(hasCode(ra, "missing_source_ref"));

  const b = fixture();
  delete b.version;
  assert.ok(hasCode(COMPILER.compile(b), "missing_version"));

  const c = fixture();
  c.version = 0;
  assert.ok(hasCode(COMPILER.compile(c), "invalid_version"));

  const d = fixture();
  delete d.mode;
  assert.ok(hasCode(COMPILER.compile(d), "missing_mode"));

  const e = fixture();
  e.mode = "sandbox";
  assert.ok(hasCode(COMPILER.compile(e), "invalid_mode"));

  const f = fixture();
  delete f.title;
  assert.ok(hasCode(COMPILER.compile(f), "missing_title"));

  const g = fixture();
  delete g.story_id;
  assert.ok(hasCode(COMPILER.compile(g), "missing_id"));

  const h = fixture();
  h.chapters = "bad";
  assert.ok(hasCode(COMPILER.compile(h), "invalid_type"));
});

/* ---------- 不补写缺失字段 ---------- */
t("缺 completion_predicate/required_player_roles 直接交给 RP_STORY 报错", function(){
  const a = fixture();
  delete a.chapters[0].scenes[0].anchors[1].completion_predicate;
  const ra = COMPILER.compile(a);
  assert.strictEqual(ra.ok, false);
  assert.strictEqual(ra.code, "validation_failed");
  assert.ok(hasCode(ra, "missing_completion_predicate"));
  assert.ok(!hasOwn(ra, "story"));

  const b = fixture();
  delete b.chapters[0].scenes[0].anchors[1].required_player_roles;
  const rb = COMPILER.compile(b);
  assert.strictEqual(rb.ok, false);
  assert.strictEqual(rb.code, "validation_failed");
  assert.ok(hasCode(rb, "missing_required_player_roles"));

  const c = fixture();
  delete c.chapters[0].scenes[0].anchors[1].completion_predicate;
  delete c.chapters[0].scenes[0].anchors[1].required_player_roles;
  const rc = COMPILER.compile(c);
  assert.strictEqual(rc.ok, false);
  assert.ok(hasCode(rc, "missing_completion_predicate"));
  assert.ok(hasCode(rc, "missing_required_player_roles"));
});

t("可选锚点缺省字段不被凭空填充 required_player_roles/fixed_facts/completion_predicate", function(){
  const authoring = {
    story_id: "opt_story", title: "可选", source_ref: "manual",
    version: 1, mode: "rewrite",
    review: { approved: true },
    chapters: [{
      chapter_id: "ch-o", checkpoint: "cp-o",
      scenes: [{
        scene_id: "sc-o",
        anchors: [{
          event_id: "OPT", type: "optional", required: false,
          predecessors: []
        }]
      }]
    }]
  };
  const res = COMPILER.compile(authoring);
  assert.strictEqual(res.ok, true, json(res));
  const opt = anchorOf(res.story, "OPT");
  assert.ok(opt);
  assert.ok(!hasOwn(opt, "required_player_roles"));
  assert.ok(!hasOwn(opt, "fixed_facts"));
  assert.ok(!hasOwn(opt, "completion_predicate"));
  assert.strictEqual(opt.chapter_id, "ch-o");
  assert.deepStrictEqual(res.story.chapters[0].optional_anchor_ids, ["OPT"]);
  assert.strictEqual(STORY.validateStory(res.story).ok, true);
});

/* ---------- 依赖图透传 ---------- */
t("未知 predecessor → validation_failed 并附 RP_STORY 错误", function(){
  const a = fixture();
  a.chapters[0].scenes[0].anchors[0].predecessors = ["NO_SUCH_ANCHOR"];
  const res = COMPILER.compile(a);
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.code, "validation_failed");
  assert.ok(hasCode(res, "unknown_predecessor"));
  assert.ok(res.errors.some(e => e && e.code === "unknown_predecessor"
    && String(e.message).indexOf("NO_SUCH_ANCHOR") >= 0));
});

t("循环依赖 → validation_failed 并附 dependency_cycle", function(){
  const a = fixture();
  a.chapters[0].scenes[0].anchors[0].predecessors = ["A2"];
  a.chapters[1].scenes[0].anchors[0].predecessors = ["A1"];
  const res = COMPILER.compile(a);
  assert.strictEqual(res.ok, false);
  assert.strictEqual(res.code, "validation_failed");
  assert.ok(hasCode(res, "dependency_cycle"));
  assert.ok(res.errors.some(e => e && e.code === "dependency_cycle"
    && String(e.message).indexOf("A1") >= 0
    && String(e.message).indexOf("A2") >= 0));
});

/* ---------- validateAuthoring 与坏输入 ---------- */
t("validateAuthoring 只做检查不产出 story，并与 compile 一致", function(){
  const ok = COMPILER.validateAuthoring(fixture());
  assert.strictEqual(ok.ok, true);
  assert.ok(Array.isArray(ok.errors) && ok.errors.length === 0);
  assert.ok(!hasOwn(ok, "story"));

  const bad = fixture();
  bad.review.approved = false;
  const rBad = COMPILER.validateAuthoring(bad);
  assert.strictEqual(rBad.ok, false);
  assert.ok(rBad.errors.length > 0);
  assert.ok(!hasOwn(rBad, "story"));

  const missing = fixture();
  delete missing.chapters[0].scenes[0].anchors[1].completion_predicate;
  assert.strictEqual(COMPILER.validateAuthoring(missing).ok, false);
});

t("compile 对 null/非对象坏输入不抛并返回失败", function(){
  [null, undefined, 42, "text", []].forEach(v => {
    let res;
    assert.doesNotThrow(() => { res = COMPILER.compile(v); });
    assert.strictEqual(res.ok, false);
    assert.ok(Array.isArray(res.errors) && res.errors.length > 0);
  });
});

t("缺 checkpoint 仍成功但透传 RP_STORY warning", function(){
  const a = fixture();
  delete a.chapters[0].checkpoint;
  const res = COMPILER.compile(a);
  assert.strictEqual(res.ok, true, json(res));
  assert.ok(res.warnings.some(w => w && w.code === "missing_checkpoint"));
});

/* ---------- north_star / 章节目标元数据 ---------- */
t("编译保留 north_star 与 snake/camel 章节元数据并统一为 snake_case", function(){
  const authoring = fixture();
  authoring.northStar = "北极星目标";
  authoring.chapters[0].cost = "代价一";
  authoring.chapters[0].opponent = "对手一";
  authoring.chapters[0].deadline = "天亮前";
  authoring.chapters[0].deadlineTurns = 12;
  authoring.chapters[0].endHook = "结尾钩子";
  authoring.chapters[0].nextQuestion = "下一问";
  authoring.chapters[1].cost = "代价二";
  authoring.chapters[1].opponent = "对手二";
  authoring.chapters[1].deadline = "后半夜";
  authoring.chapters[1].deadline_turns = 14;
  authoring.chapters[1].end_hook = "升级";
  authoring.chapters[1].next_question = "谁背锅";
  const res = COMPILER.compile(authoring);
  assert.strictEqual(res.ok, true, json(res));
  const s = res.story;
  assert.strictEqual(STORY.validateStory(s).ok, true);
  assert.strictEqual(s.north_star, "北极星目标");
  assert.ok(!hasOwn(s, "northStar"));
  const ch1 = s.chapters[0];
  assert.strictEqual(ch1.cost, "代价一");
  assert.strictEqual(ch1.opponent, "对手一");
  assert.strictEqual(ch1.deadline, "天亮前");
  assert.strictEqual(ch1.deadline_turns, 12);
  assert.strictEqual(ch1.end_hook, "结尾钩子");
  assert.strictEqual(ch1.next_question, "下一问");
  assert.ok(!hasOwn(ch1, "deadlineTurns"));
  assert.ok(!hasOwn(ch1, "endHook"));
  assert.ok(!hasOwn(ch1, "nextQuestion"));
  const ch2 = s.chapters[1];
  assert.strictEqual(ch2.deadline_turns, 14);
  assert.strictEqual(ch2.end_hook, "升级");
  assert.strictEqual(ch2.next_question, "谁背锅");
  assert.ok(!hasOwn(ch2, "endHook"));
  assert.ok(!hasOwn(ch2, "nextQuestion"));
});

t("缺省元数据不被自动补写，非法类型交给 RP_STORY.validateStory 报错", function(){
  const base = fixture();
  const r0 = COMPILER.compile(base);
  assert.strictEqual(r0.ok, true, json(r0));
  assert.ok(!hasOwn(r0.story, "north_star"));
  assert.ok(!hasOwn(r0.story.chapters[0], "cost"));
  assert.ok(!hasOwn(r0.story.chapters[0], "deadline_turns"));

  const bad = fixture();
  bad.northStar = ["x"];
  bad.chapters[0].cost = { text: "x" };
  bad.chapters[0].deadline_turns = 0;
  const rb = COMPILER.compile(bad);
  assert.strictEqual(rb.ok, false);
  assert.strictEqual(rb.code, "validation_failed");
  assert.ok(hasCode(rb, "invalid_type"));
  assert.ok(rb.errors.some(e => e && e.path === "north_star"));
  assert.ok(rb.errors.some(e => e && e.path === "chapters[0].cost"));
  assert.ok(rb.errors.some(e => e && e.path === "chapters[0].deadline_turns"));
  assert.ok(!hasOwn(rb, "story"));
});

t("编译保留 authoring 顶层 judge_rules，不修改入参并由 validateStory 校验通过", function(){
  const authoring = fixture();
  authoring.judge_rules = [{
    id: "r1", kind: "forbidden_terms", terms: ["离开本市"],
    mode: "hard", code: "forbidden_action", reason: "不能离开",
    decision_level: "L3"
  }];
  const before = json(authoring);
  const res = COMPILER.compile(authoring);
  assert.strictEqual(res.ok, true, json(res));
  assert.strictEqual(json(authoring), before);
  assert.ok(hasOwn(res.story, "judge_rules"));
  assert.deepStrictEqual(res.story.judge_rules, authoring.judge_rules);
  assert.ok(!hasOwn(res.story, "judgeRules"));
  assert.strictEqual(STORY.validateStory(res.story).ok, true);
});

t("authoring judgeRules 驼峰别名保留为 Story judge_rules", function(){
  const authoring = fixture();
  authoring.judgeRules = [{
    type: "required_terms", terms: ["验纸"], mode: "soft", decisionLevel: "L2"
  }];
  const res = COMPILER.compile(authoring);
  assert.strictEqual(res.ok, true, json(res));
  assert.ok(hasOwn(res.story, "judge_rules"));
  assert.ok(!hasOwn(res.story, "judgeRules"));
  assert.strictEqual(res.story.judge_rules.length, 1);
  assert.strictEqual(res.story.judge_rules[0].type, "required_terms");
  assert.strictEqual(STORY.validateStory(res.story).ok, true);
  assert.strictEqual(STORY.normalizeStory(res.story).judge_rules[0].kind,
    "required_terms");
});

t("authoring 缺省 judge_rules 时不自动补规则", function(){
  const res = COMPILER.compile(fixture());
  assert.strictEqual(res.ok, true, json(res));
  assert.ok(!hasOwn(res.story, "judge_rules"));
  assert.ok(!hasOwn(res.story, "judgeRules"));
});

t("非法 judge_rules 交给 RP_STORY.validateStory 报 validation_failed", function(){
  const a = fixture();
  a.judge_rules = [{ kind: "no_such_kind", terms: ["x"] }];
  const ra = COMPILER.compile(a);
  assert.strictEqual(ra.ok, false);
  assert.strictEqual(ra.code, "validation_failed");
  assert.ok(hasCode(ra, "invalid_judge_rule_kind"));
  assert.ok(ra.errors.some(e => e && e.path === "judge_rules[0].kind"));
  assert.ok(!hasOwn(ra, "story"));

  const b = fixture();
  b.judge_rules = { kind: "forbidden_terms", terms: ["x"] };
  const rb = COMPILER.compile(b);
  assert.strictEqual(rb.ok, false);
  assert.strictEqual(rb.code, "validation_failed");
  assert.ok(hasCode(rb, "invalid_type"));
  assert.ok(rb.errors.some(e => e && e.path === "judge_rules"));
  assert.strictEqual(COMPILER.validateAuthoring(b).ok, false);
});

console.log("storycompiler: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
