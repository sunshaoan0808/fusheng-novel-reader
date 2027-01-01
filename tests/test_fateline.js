/* RP_FATELINE 目标层纯模块单测（P0 WP1，纯 Node，无浏览器依赖）。
 * 覆盖：卡数据/生命周期往返、any/all 求值、vars 夹 0–3、进展/停滞、Steer 单条与消费、
 * resolveChapter 切章/结局/历史、deadlineTurns 超限失败、HUD 转义与 prompt 防剧透。 */
"use strict";
const assert = require("assert");
const path = require("path");

const store = {};
const stub = {
  getItem(k){ return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
  setItem(k, v){ store[k] = String(v); },
  removeItem(k){ delete store[k]; }
};
const hadLS = Object.prototype.hasOwnProperty.call(global, "localStorage");
const prevLS = global.localStorage;
global.localStorage = stub;
process.on("exit", function(){
  try {
    if(hadLS) global.localStorage = prevLS;
    else delete global.localStorage;
  } catch(e){}
});

const F = require(path.join(__dirname, "..", "www", "rp", "fateline.js"));
const PILOT = "distill_pkg_my43x5m2_bqf0";

let pass = 0, fail = 0;
function t(name, fn){
  try {
    fn();
    pass++;
    console.log("ok - " + name);
  } catch(e){
    fail++;
    console.log("FAIL - " + name + " :: " + (e && e.stack || e));
  }
}
function hugeTemplate(){
  return {
    northStar: "测试北极星",
    chapters: [
      {
        id: "c1",
        title: "第一章",
        objective: "测试目标一",
        vars: { a: 0, b: 0 },
        checks: {
          mode: "all",
          items: [
            { key: "a", op: "gte", value: 1 },
            { key: "b", op: "gt", value: 1 }
          ]
        },
        cost: "测试代价一",
        opponent: "测试阻力一",
        deadlineTurns: 99,
        endHook: "测试钩子一",
        nextQuestion: "测试问题一"
      },
      {
        id: "c2",
        title: "第二章",
        objective: "未来目标二",
        vars: { c: 0 },
        checks: {
          mode: "any",
          items: [
            { key: "c", op: "eq", value: 2 }
          ]
        },
        cost: "测试代价二",
        opponent: "测试阻力二",
        deadlineTurns: 99,
        endHook: "未来钩子二",
        nextQuestion: "未来问题二"
      }
    ]
  };
}

t("模块形态与卡片数据：API 齐全、试点三章、North Star、无旧字段", function(){
  ["create", "load", "save", "ensure", "reset", "activeChapter", "evaluate",
   "applyDelta", "needsSteer", "setSteer", "consumeSteer", "resolveChapter",
   "isCostPaid", "markCostPaid", "storageKey", "keyOf",
   "hudHTML", "promptBlock", "objectiveOptionBlock"].forEach(function(k){
    assert.strictEqual(typeof F[k], "function", "缺少 API: " + k);
  });
  const tpl = F.BUILTIN_LINES[PILOT];
  assert.ok(tpl && Array.isArray(tpl.chapters));
  assert.strictEqual(tpl.northStar, "天亮前弄清 87 万旧账，把珺珺安全带回来");
  assert.strictEqual(tpl.chapters.length, 3);
  const [c1, c2, c3] = tpl.chapters;
  assert.strictEqual(c1.id, "ch-1");
  assert.strictEqual(c1.title, "验纸");
  assert.strictEqual(c1.deadlineTurns, 12);
  assert.ok(c1.objective.includes("老季"));
  assert.ok(c1.cost.includes("童叶"));
  assert.ok(c1.opponent.length > 0 && c1.endHook.length > 0 && c1.nextQuestion.length > 0);
  ["ledger", "address", "tongye_out", "gua_safe"].forEach(function(k){
    assert.ok(Object.prototype.hasOwnProperty.call(c1.vars, k), "ch-1 vars 缺 " + k);
  });
  assert.strictEqual(c1.checks.mode, "any");
  assert.strictEqual(c2.id, "ch-2");
  assert.strictEqual(c2.title, "对账");
  assert.strictEqual(c2.deadlineTurns, 14);
  assert.strictEqual(c2.checks.mode, "any");
  const c2json = JSON.stringify(c2);
  ["truth", "signer", "ledger"].forEach(function(k){ assert.ok(c2json.includes(k)); });
  assert.strictEqual(c3.id, "ch-3");
  assert.strictEqual(c3.title, "收束");
  assert.strictEqual(c3.deadlineTurns, 16);
  assert.strictEqual(c3.checks.mode, "all");
  const c3json = JSON.stringify(c3);
  assert.ok(c3json.includes("ledger_resolved") && c3json.includes("gua_safe"));

  const line = F.create(PILOT);
  assert.ok(Array.isArray(line.chapters) && line.chapters.length === 3);
  assert.strictEqual(line.activeChapterId, "ch-1");
  assert.strictEqual(Object.prototype.hasOwnProperty.call(line, "acts"), false);
  assert.ok(line.vars && line.vars.ledger === 0 && line.vars.address === 0
    && line.vars.tongye_out === 0 && line.vars.gua_safe === 0);
});

t("create/load/save/ensure/reset 往返与无卡 run 返回 null", function(){
  F.reset(PILOT);
  assert.strictEqual(F.load(PILOT), null);
  assert.strictEqual(F.create("no_such_run__xyz"), null);
  assert.strictEqual(F.load("no_such_run__xyz"), null);
  assert.strictEqual(F.ensure("no_such_run__xyz"), null);

  const made = F.create(PILOT);
  assert.ok(made && made.activeChapterId === "ch-1");
  assert.ok(Object.prototype.hasOwnProperty.call(store, "nd_fateline_" + PILOT));

  const loaded = F.load(PILOT);
  assert.ok(loaded);
  assert.strictEqual(loaded.runId, PILOT);
  assert.strictEqual(loaded.activeChapterId, "ch-1");
  assert.strictEqual(loaded.chapters.length, 3);
  assert.strictEqual(loaded.northStar, tplNorthStarForTest());

  loaded.vars.ledger = 2;
  F.save(loaded);
  const back = F.load(PILOT);
  assert.strictEqual(back.vars.ledger, 2);

  F.reset(PILOT);
  assert.strictEqual(F.load(PILOT), null);
  const ensured = F.ensure(PILOT);
  assert.ok(ensured && ensured.activeChapterId === "ch-1");
  assert.ok(F.load(PILOT));

  const custom = F.create("custom_run", hugeTemplate());
  assert.ok(custom && custom.chapters.length === 2);
  assert.strictEqual(F.load("custom_run").activeChapterId, "c1");
  F.reset("custom_run");
});

t("scopeId：同 runId 不同 trav 的 create/ensure/load/save/reset 完全隔离", function(){
  const A = "trav_a_scope", B = "trav_b_scope";
  F.reset(PILOT);
  F.reset(PILOT, A);
  F.reset(PILOT, B);

  const oldLine = F.create(PILOT);
  assert.ok(oldLine && Object.prototype.hasOwnProperty.call(store, "nd_fateline_" + PILOT));
  oldLine.vars.ledger = 3;
  F.save(oldLine);

  const a = F.create(PILOT, undefined, A);
  assert.ok(a && a.runId === PILOT && a.storyId === PILOT);
  assert.strictEqual(a.scopeId, A);
  assert.strictEqual(a.activeChapterId, "ch-1");
  assert.strictEqual(a.vars.ledger, 0);
  assert.ok(Object.prototype.hasOwnProperty.call(store, "nd_fateline_" + PILOT + "_" + A));
  assert.strictEqual(JSON.parse(store["nd_fateline_" + PILOT]).vars.ledger, 3, "无 scope 旧数据不被改写");

  a.vars.ledger = 2;
  a.vars.address = 1;
  F.save(a);
  assert.strictEqual(F.load(PILOT, A).vars.ledger, 2);
  assert.strictEqual(F.load(PILOT, A).vars.address, 1);
  assert.strictEqual(F.load(PILOT, B), null, "B 尚未建线不应读到 A");
  assert.strictEqual(F.load(PILOT).vars.ledger, 3, "无 scope 旧线仍独立可读");

  const ensuredB = F.ensure(PILOT, B);
  assert.ok(ensuredB && ensuredB.scopeId === B);
  assert.strictEqual(ensuredB.activeChapterId, "ch-1");
  assert.strictEqual(ensuredB.vars.ledger, 0, "新会话 ensure 不得继承旧会话进度");
  assert.strictEqual(ensuredB.vars.address, 0);
  assert.ok(Object.prototype.hasOwnProperty.call(store, "nd_fateline_" + PILOT + "_" + B));

  ensuredB.vars.ledger = 1;
  ensuredB.activeChapterId = "ch-2";
  F.save(ensuredB);
  const againA = F.ensure(PILOT, A);
  assert.strictEqual(againA.vars.ledger, 2, "ensure 命中同 scope 已存线");
  assert.strictEqual(againA.activeChapterId, "ch-1");
  const againB = F.ensure(PILOT, B);
  assert.strictEqual(againB.vars.ledger, 1);
  assert.strictEqual(againB.activeChapterId, "ch-2");
  assert.strictEqual(againA.scopeId, A);
  assert.strictEqual(againB.scopeId, B);

  F.reset(PILOT, A);
  assert.strictEqual(F.load(PILOT, A), null, "reset 只清对应 scope");
  assert.ok(F.load(PILOT, B), "reset A 不得清 B");
  assert.ok(F.load(PILOT), "reset A 不得清无 scope 旧线");
  const freshA = F.ensure(PILOT, A);
  assert.strictEqual(freshA.vars.ledger, 0, "reset 后 ensure 重建新线");
  assert.strictEqual(freshA.activeChapterId, "ch-1");

  F.reset(PILOT, A);
  F.reset(PILOT, B);
  F.reset(PILOT);
});

t("scope key：格式、安全化/限长、line.scopeId 往返与按 line.scopeId 写回", function(){
  const clean = "trav_01.v2-x";
  assert.strictEqual(F.storageKey(PILOT), "nd_fateline_" + PILOT);
  assert.strictEqual(F.keyOf(PILOT), "nd_fateline_" + PILOT);
  assert.strictEqual(F.storageKey(PILOT, clean), "nd_fateline_" + PILOT + "_" + clean);
  assert.strictEqual(F.keyOf(PILOT, clean), F.storageKey(PILOT, clean));

  const dirty = "  trav / 一\n号  ";
  const dirtyKey = F.storageKey(PILOT, dirty);
  assert.ok(dirtyKey.startsWith("nd_fateline_" + PILOT + "_"));
  assert.strictEqual(/[\s/]/.test(dirtyKey), false, "scope key 应安全化空白与斜杠");
  const longScope = "s".repeat(300);
  const longKey = F.storageKey(PILOT, longScope);
  assert.ok(longKey.length <= ("nd_fateline_" + PILOT + "_").length + 64, "scope 段应限长");
  assert.strictEqual(F.storageKey(PILOT, longScope), longKey, "同 scope 稳定映射同 key");

  F.reset(PILOT, dirty);
  F.reset(PILOT, longScope);
  const dline = F.create(PILOT, undefined, "  trav / 一\n号  ");
  assert.strictEqual(dline.scopeId, "trav / 一 号", "scopeId 持久化前清洗控制字符/首尾空白");
  assert.ok(Object.prototype.hasOwnProperty.call(store, dirtyKey));
  const dback = F.load(PILOT, dirty);
  assert.strictEqual(dback.scopeId, dline.scopeId);
  F.reset(PILOT, dirty);
  const lline = F.create(PILOT, undefined, longScope);
  assert.strictEqual(lline.scopeId.length, 120, "scopeId 自身限长");
  assert.ok(Object.prototype.hasOwnProperty.call(store, longKey));
  assert.ok(F.load(PILOT, longScope));
  F.reset(PILOT, longScope);

  const A = "save_scope_a", B = "save_scope_b";
  F.reset(PILOT, A);
  F.reset(PILOT, B);
  F.create(PILOT, undefined, A);
  F.create(PILOT, undefined, B);
  const lineA = F.load(PILOT, A);
  lineA.vars.ledger = 1;
  F.save(lineA);
  assert.strictEqual(F.load(PILOT, A).vars.ledger, 1);
  assert.strictEqual(F.load(PILOT, B).vars.ledger, 0, "save 必须按 line.scopeId 写回，不得写错 key");
  assert.strictEqual(F.load(PILOT, A).scopeId, A, "line.scopeId 往返");
  const crafted = JSON.parse(JSON.stringify(lineA));
  crafted.scopeId = B;
  crafted.vars.ledger = 2;
  F.save(crafted);
  assert.strictEqual(F.load(PILOT, B).vars.ledger, 2);
  assert.strictEqual(F.load(PILOT, A).vars.ledger, 1);
  F.reset(PILOT, A);
  F.reset(PILOT, B);

  const custom = F.ensure("custom_scope_ensure", hugeTemplate());
  assert.ok(custom && custom.scopeId === "" && custom.chapters.length === 2, "ensure(runId, template) 旧行为保持");
  F.reset("custom_scope_ensure");
});

function tplNorthStarForTest(){
  return "天亮前弄清 87 万旧账，把珺珺安全带回来";
}

t("evaluate：any / all 两种模式与纯计算不写状态", function(){
  const line = F.create("eval_run", hugeTemplate());
  F.reset("eval_run");
  line.vars.a = 1;
  line.vars.b = 1;
  const before = JSON.stringify(line);
  assert.strictEqual(F.evaluate(line), false);
  assert.strictEqual(JSON.stringify(line), before, "evaluate 不得改动 line");
  line.vars.b = 2;
  assert.strictEqual(F.evaluate(line), true);

  const ch1 = F.create("eval_pilot", {
    northStar: "n",
    chapters: [F.BUILTIN_LINES[PILOT].chapters[0]]
  });
  F.reset("eval_pilot");
  assert.strictEqual(F.evaluate(ch1), false);
  ch1.vars.ledger = 1;
  assert.strictEqual(F.evaluate(ch1), true);
  ch1.vars.ledger = 0;
  ch1.vars.address = 1;
  assert.strictEqual(F.evaluate(ch1), true);

  const ch2 = F.create("eval_ch2", {
    chapters: [F.BUILTIN_LINES[PILOT].chapters[0], F.BUILTIN_LINES[PILOT].chapters[1]]
  });
  F.reset("eval_ch2");
  ch2.activeChapterId = "ch-2";
  ch2.vars.truth = 2;
  ch2.vars.signer = 1;
  ch2.vars.ledger = 0;
  assert.strictEqual(F.evaluate(ch2), true);
  ch2.vars.truth = 1;
  assert.strictEqual(F.evaluate(ch2), false);
  ch2.vars.ledger = 2;
  assert.strictEqual(F.evaluate(ch2), true);

  const ch3 = F.create("eval_ch3", {
    chapters: [F.BUILTIN_LINES[PILOT].chapters[2]]
  });
  F.reset("eval_ch3");
  ch3.vars.ledger_resolved = 1;
  ch3.vars.gua_safe = 0;
  assert.strictEqual(F.evaluate(ch3), false);
  ch3.vars.gua_safe = 1;
  assert.strictEqual(F.evaluate(ch3), true);
});

t("applyDelta：vars 夹 0–3、turn/chapterTurn、进展重置 stalled 并清 Steer", function(){
  const line = F.create("apply_run", hugeTemplate());
  F.reset("apply_run");
  line.stalled = 2;
  F.setSteer(line, { text: "旧提示", missing: "缺线索", pacing: "hold" });
  assert.ok(line.lastSteer && line.lastSteer.used === false);

  F.applyDelta(line, { a: 9, b: -5 }, false);
  assert.strictEqual(line.vars.a, 3);
  assert.strictEqual(line.vars.b, 0);
  assert.strictEqual(line.turn, 1);
  assert.strictEqual(line.chapterTurn, 1);
  assert.strictEqual(line.stalled, 3);
  assert.ok(line.lastSteer, "无进展不应清掉 lastSteer");

  F.applyDelta(line, { a: -1 }, true);
  assert.strictEqual(line.vars.a, 2);
  assert.strictEqual(line.turn, 2);
  assert.strictEqual(line.chapterTurn, 2);
  assert.strictEqual(line.stalled, 0);
  assert.strictEqual(line.lastSteer, null);
  assert.strictEqual(line.lastProgressTurn, 2);

  F.applyDelta(line, { b: 99 }, false);
  assert.strictEqual(line.vars.b, 3);
  assert.strictEqual(line.stalled, 1);
});

t("needsSteer：阈值 3、单条 Steer、consume 后不待用、有进展清空", function(){
  const line = F.create("steer_run", hugeTemplate());
  F.reset("steer_run");
  assert.strictEqual(F.needsSteer(line), false);
  F.applyDelta(line, {}, false);
  F.applyDelta(line, {}, false);
  assert.strictEqual(F.needsSteer(line), false);
  F.applyDelta(line, {}, false);
  assert.strictEqual(line.stalled, 3);
  assert.strictEqual(F.needsSteer(line), true);
  assert.strictEqual(F.needsSteer(line, 2), true);
  assert.strictEqual(F.needsSteer(line, 4), false);

  F.setSteer(line, { text: "提示一", missing: "缺甲", pacing: "escalate" });
  assert.strictEqual(F.needsSteer(line), false);
  assert.strictEqual(line.lastSteer.text, "提示一");
  assert.strictEqual(line.lastSteer.used, false);
  assert.strictEqual(Array.isArray(line.lastSteer), false);

  F.setSteer(line, { text: "提示二", missing: "缺乙", pacing: "resolve" });
  assert.strictEqual(line.lastSteer.text, "提示二");
  assert.ok(F.promptBlock(line).includes("提示二"));
  assert.strictEqual(F.promptBlock(line).includes("提示一"), false);

  F.consumeSteer(line);
  assert.strictEqual(line.lastSteer.used, true);
  assert.strictEqual(F.promptBlock(line).includes("提示二"), false);
  assert.strictEqual(F.needsSteer(line), true, "消费后连续无进展仍可再次求助");

  F.setSteer(line, { text: "提示三" });
  assert.strictEqual(F.needsSteer(line), false);
  F.applyDelta(line, { a: 1 }, true);
  assert.strictEqual(line.stalled, 0);
  assert.strictEqual(line.lastSteer, null);
  assert.strictEqual(F.needsSteer(line), false);
});

t("resolveChapter：切下一章、历史记录、无下一章置 outcome、章节卡不存 status", function(){
  const line = F.create("resolve_run", hugeTemplate());
  F.reset("resolve_run");
  F.applyDelta(line, { a: 1 }, true);
  F.resolveChapter(line, "completed", "第一章完成");
  assert.strictEqual(line.activeChapterId, "c2");
  assert.strictEqual(line.chapterTurn, 0);
  assert.strictEqual(line.history.length, 1);
  assert.strictEqual(line.history[0].chapterId, "c1");
  assert.strictEqual(line.history[0].status, "completed");
  assert.strictEqual(line.history[0].note, "第一章完成");
  assert.strictEqual(line.chapters.some(function(c){
    return Object.prototype.hasOwnProperty.call(c, "status");
  }), false, "章节卡不得被写入 status");
  assert.strictEqual(line.outcome, null);

  F.resolveChapter(line, "completed", "第二章完成");
  assert.strictEqual(line.history.length, 2);
  assert.ok(line.outcome && line.outcome.status === "completed");
  assert.strictEqual(line.outcome.chapterId, "c2");
  assert.strictEqual(line.history[1].note, "第二章完成");

  const failedLine = F.create("resolve_fail", hugeTemplate());
  F.reset("resolve_fail");
  F.resolveChapter(failedLine, "failed", "主动失败");
  assert.ok(failedLine.outcome && failedLine.outcome.status === "failed");
  assert.strictEqual(failedLine.activeChapterId, "c1");
  assert.strictEqual(failedLine.history[0].status, "failed");
});

t("costPaid：标记幂等/非法值归一/持久化/跨章重置/outcome 保留", function(){
  const line = F.create("cost_run", hugeTemplate());
  F.reset("cost_run");
  assert.strictEqual(F.isCostPaid(line), false);
  assert.strictEqual(F.isCostPaid(null), false);
  assert.strictEqual(F.markCostPaid(null, true), null);

  F.markCostPaid(line, true);
  assert.strictEqual(line.costPaid, true);
  assert.strictEqual(F.isCostPaid(line), true);
  F.markCostPaid(line, true);
  assert.strictEqual(F.isCostPaid(line), true, "重复标记 true 应幂等");
  F.markCostPaid(line, 1);
  assert.strictEqual(F.isCostPaid(line), true);
  F.markCostPaid(line, "true");
  assert.strictEqual(F.isCostPaid(line), true);
  F.markCostPaid(line, "bogus");
  assert.strictEqual(line.costPaid, false, "非法值安全归一为 false");
  F.markCostPaid(line, 0);
  assert.strictEqual(F.isCostPaid(line), false);
  F.markCostPaid(line, null);
  assert.strictEqual(F.isCostPaid(line), false);
  F.markCostPaid(line, false);
  assert.strictEqual(F.isCostPaid(line), false, "重复标记 false 应幂等");

  F.markCostPaid(line, true);
  F.save(line);
  const loaded = F.load("cost_run");
  assert.strictEqual(loaded.costPaid, true, "costPaid 必须持久化");
  assert.strictEqual(F.isCostPaid(loaded), true);

  F.resolveChapter(loaded, "completed", "带代价过章");
  assert.strictEqual(loaded.activeChapterId, "c2");
  assert.strictEqual(loaded.costPaid, false, "进入下一章重置 costPaid");
  assert.strictEqual(F.isCostPaid(loaded), false);

  F.markCostPaid(loaded, true);
  F.resolveChapter(loaded, "completed", "终章完成");
  assert.ok(loaded.outcome && loaded.outcome.status === "completed");
  assert.strictEqual(loaded.outcome.costPaid, true, "最终 outcome 保留 costPaid");

  const failedLine = F.create("cost_fail", hugeTemplate());
  F.reset("cost_fail");
  F.markCostPaid(failedLine, true);
  F.resolveChapter(failedLine, "failed", "失败");
  assert.strictEqual(failedLine.outcome.costPaid, true, "失败 outcome 也保留 costPaid");
  F.reset("cost_run");
  F.reset("cost_fail");
});

t("deadlineTurns：到点/超限失败并落入 outcome/history", function(){
  const timed = {
    northStar: "限时测试",
    chapters: [
      {
        id: "t1", title: "限时章", objective: "限时目标", vars: { x: 0 },
        checks: { mode: "any", items: [{ key: "x", op: "gte", value: 1 }] },
        cost: "限时代价", deadlineTurns: 2, endHook: "限时钩子", nextQuestion: "限时问题"
      },
      {
        id: "t2", title: "后章", objective: "后章目标", vars: { y: 0 },
        checks: { mode: "any", items: [{ key: "y", op: "gte", value: 1 }] },
        cost: "后章代价", deadlineTurns: 4, endHook: "后章钩子", nextQuestion: "后章问题"
      }
    ]
  };
  const line = F.create("deadline_run", timed);
  F.reset("deadline_run");
  assert.strictEqual(F.deadlineExceeded(line), false);
  F.applyDelta(line, {}, false);
  assert.strictEqual(F.deadlineExceeded(line), false);
  assert.strictEqual(line.outcome, null);
  F.applyDelta(line, {}, false);
  assert.strictEqual(F.deadlineExceeded(line), true);
  assert.strictEqual(line.chapters[0].deadlineTurns, 2);
  assert.ok(line.outcome && line.outcome.status === "failed");
  assert.strictEqual(line.history.length, 1);
  assert.strictEqual(line.history[0].status, "failed");
  assert.strictEqual(line.activeChapterId, "t1");

  const pilotLine = F.create(PILOT);
  F.reset(PILOT);
  pilotLine.turn = 12;
  assert.strictEqual(F.deadlineExceeded(pilotLine), true, "可用 turn 超限触发到期判定");
  assert.strictEqual(F.evaluate(pilotLine), false);
});

t("hudHTML：Quest Journal 内容与 <script> 转义", function(){
  const hostile = {
    northStar: '北极<script>alert("n")</script>',
    chapters: [
      {
        id: "h1", title: "<script>badTitle()</script>", objective: "目标<script>badObj()</script>",
        vars: { a: 0 }, checks: { mode: "any", items: [{ key: "a", op: "gte", value: 1 }] },
        cost: "代价<img src=x onerror=alert(1)>", deadlineTurns: 4,
        endHook: "钩子", nextQuestion: "问题"
      }
    ]
  };
  const line = F.create("hud_run", hostile);
  F.reset("hud_run");
  F.setSteer(line, { text: "提示<script>steer()</script>", missing: "缺<script>x</script>", pacing: "escalate" });
  const html = F.hudHTML(line);
  assert.strictEqual(typeof html, "string");
  assert.ok(html.length > 0);
  assert.ok(html.includes("Quest Journal") || html.includes("quest-journal"));
  assert.ok(html.includes("当前目标"));
  assert.ok(html.includes("代价"));
  assert.ok(html.includes("&lt;script&gt;"), "应转义 script 标签");
  assert.strictEqual(html.includes("<script>"), false, "不得输出未转义的 script 标签");
  assert.strictEqual(/<script/i.test(html), false);
  assert.strictEqual(html.includes("<img"), false);
  assert.strictEqual(F.hudHTML(null), "");

  const pilotLine = F.create(PILOT);
  F.reset(PILOT);
  const normal = F.hudHTML(pilotLine);
  assert.ok(normal.includes("天亮前弄清 87 万旧账，把珺珺安全带回来"));
  assert.ok(normal.includes("验纸"));
  assert.ok(normal.includes("ledger"));
});

t("hudHTML：当前章显示代价已付/未付并安全转义", function(){
  const line = F.create(PILOT);
  F.reset(PILOT);
  const unpaid = F.hudHTML(line);
  assert.ok(unpaid.includes("代价："));
  assert.ok(unpaid.includes("童叶不能同行；江柏必须选谁留下看珺珺"));
  assert.ok(unpaid.includes("（未付）"));
  F.markCostPaid(line, true);
  const paid = F.hudHTML(line);
  assert.ok(paid.includes("（已付）"));
  assert.strictEqual(paid.includes("（未付）"), false);

  const hostile = F.create("hud_cost_xss", {
    chapters: [{
      id: "h1", title: "章", objective: "目标", vars: { a: 0 },
      checks: { mode: "any", items: [{ key: "a", op: "gte", value: 1 }] },
      cost: "代价<img src=x onerror=alert(1)>"
    }]
  });
  F.reset("hud_cost_xss");
  const hhtml = F.hudHTML(hostile);
  assert.ok(hhtml.includes("（未付）"));
  assert.strictEqual(hhtml.includes("<img"), false);
  F.reset(PILOT);
  F.reset("hud_cost_xss");
});

t("promptBlock：仅当前章目标/代价/期限 + 未用 Steer，不含未来章完整计划", function(){
  const line = F.create(PILOT);
  F.reset(PILOT);
  const block = F.promptBlock(line);
  assert.ok(block.includes("拿到老季的底册，或确认老季肯当面验纸"));
  assert.ok(block.includes("童叶不能同行；江柏必须选谁留下看珺珺"));
  assert.ok(block.includes("天亮前") && block.includes("12"));
  assert.strictEqual(block.includes("87 万的来路与签字人被证实"), false);
  assert.strictEqual(block.includes("旧账定性、珺珺安全"), false);
  assert.strictEqual(block.includes("签字人反咬"), false);
  assert.strictEqual(block.includes("底册缺页"), false);
  assert.strictEqual(block.includes("谁去城南"), false);

  F.setSteer(line, { text: "去找老季", missing: "缺地址", pacing: "escalate" });
  const withSteer = F.promptBlock(line);
  assert.ok(withSteer.includes("去找老季"));
  assert.ok(withSteer.includes("缺地址"));
  F.consumeSteer(line);
  assert.strictEqual(F.promptBlock(line).includes("去找老季"), false);

  F.resolveChapter(line, "completed", "过章");
  const ch2Block = F.promptBlock(line);
  assert.ok(ch2Block.includes("87 万的来路与签字人被证实"));
  assert.strictEqual(ch2Block.includes("旧账定性、珺珺安全"), false, "不得泄露 ch-3 目标");
});

t("promptBlock：goalMet 但 costPaid=false 时追加代价未付提示，不泄露未来章", function(){
  const line = F.create(PILOT);
  F.reset(PILOT);
  line.vars.ledger = 1;
  assert.strictEqual(F.evaluate(line), true);
  assert.strictEqual(F.isCostPaid(line), false);
  const pending = F.promptBlock(line);
  assert.ok(pending.includes("目标条件已满足，但代价尚未支付：童叶不能同行；江柏必须选谁留下看珺珺"));
  assert.strictEqual(pending.includes("87 万的来路与签字人被证实"), false);
  assert.strictEqual(pending.includes("旧账定性、珺珺安全"), false);
  assert.strictEqual(pending.includes("底册缺页"), false);

  F.markCostPaid(line, true);
  const paid = F.promptBlock(line);
  assert.strictEqual(paid.includes("目标条件已满足，但代价尚未支付"), false);

  const notYet = F.create(PILOT);
  F.reset(PILOT);
  const before = F.promptBlock(notYet);
  assert.strictEqual(before.includes("目标条件已满足，但代价尚未支付"), false);
  F.reset(PILOT);
});

t("objectiveOptionBlock：输出目标+方法+代价约束文本", function(){
  const line = F.create(PILOT);
  F.reset(PILOT);
  const block = F.objectiveOptionBlock(line);
  assert.ok(block.includes("目标"));
  assert.ok(block.includes("方法"));
  assert.ok(block.includes("代价"));
  assert.ok(block.includes("拿到老季的底册，或确认老季肯当面验纸"));
  assert.ok(block.includes("童叶不能同行；江柏必须选谁留下看珺珺"));
  assert.strictEqual(block.includes("87 万的来路与签字人被证实"), false);
  assert.strictEqual(F.objectiveOptionBlock(null), "");
});

console.log("fateline: " + pass + " pass, " + fail + " fail");
process.exit(fail ? 1 : 0);
