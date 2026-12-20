/* 蒸馏进度行定时重绘回归 (2026-12-20):
 * 进度行 [调用 N 次 · 耗时 Ns] 在飞期间不能冻结，运行中每秒重算 stats+耗时，
 * 结束/暂停/中止清定时器；多 run 只刷可见的；切页不泄漏 interval。 */
const fs = require("fs");
const vm = require("vm");
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : (fail++, console.log("  FAIL", m)); };

const R = (p) => fs.readFileSync(require("path").join(__dirname, "..", p), "utf8");
let src = R("www/rp/distill_ui.js");
/* 仅测试注入内部钩子（不改生产导出） */
src = src.replace("return api;",
  "api.__test = {S: S, RUNS: RUNS, syncRunning: syncRunning, _syncProgTimer: _syncProgTimer, " +
  "_stopProgTimer: _stopProgTimer, _progTick: _progTick, _renderRunProg: _renderRunProg, " +
  "paintProg: paintProg}; return api;");

const RealDate = Date;
let fakeNow = 1700000000000;
class FakeDate extends RealDate {
  constructor(...a){ if(a.length === 0) super(fakeNow); else super(...a); }
  static now(){ return fakeNow; }
}
let timers = new Map(), nextTimerId = 1, clearCount = 0;
function fakeSetInterval(fn, ms){ const id = nextTimerId++; timers.set(id, {fn, ms}); return id; }
function fakeClearInterval(id){ clearCount++; timers.delete(id); }
function fireTimer(){ Array.from(timers.values()).forEach((t) => t.fn()); }

const elements = {};
function mkEl(){ return { innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {},
  firstElementChild: { style: {} },
  addEventListener: function(){}, classList: { add(){}, remove(){}, toggle(){}, contains: () => false },
  querySelectorAll: () => [], querySelector: () => null, closest: () => null }; }
elements["d_msg"] = mkEl();
elements["d_bar"] = mkEl();
const view = mkEl();
const mem = new Map();
const statsState = { calls: 0, stage: false, statCalls: 0 };
const sandbox = {
  console, Date: FakeDate, Math, JSON, RegExp, Object, Array, String, Number,
  parseInt, parseFloat, Promise, Map, Set,
  setTimeout, clearTimeout, setInterval: fakeSetInterval, clearInterval: fakeClearInterval,
  localStorage: { getItem: k => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: k => mem.delete(k) },
  document: {
    getElementById: id => (id === "view" ? view : (elements[id] || null)),
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener: function(){}, createElement: () => mkEl(),
  },
  DISTILL_LLM: {
    fmtStageStats: function(){ statsState.statCalls++; return statsState.stage ? "抽取 1/1" : ""; },
    fmtStats: function(){ statsState.statCalls++; return "调用 " + statsState.calls + " 次 · 耗时 0s"; },
    resetRun: function(){}, resetStats: function(){},
  },
};
sandbox.window = sandbox; sandbox.globalThis = sandbox;
sandbox.NAV = "distill";
vm.createContext(sandbox);
vm.runInContext(src, sandbox, { filename: "distill_ui.js" });
const U = sandbox.DISTILL_UI;
const T = U.__test;

function mkRun(id, msg){
  return { pkgId: id, novel: "书" + id, fileName: "书" + id + ".txt", chunks: [], depth: "full",
    chars: ["甲"], paused: false, aborted: false, stageState: "", lastProg: null,
    lastMsg: msg, lastPct: 10, startedAt: fakeNow, kind: "full" };
}

/* ── 1. 在飞期间每秒重算 stats + 耗时并刷新 #d_msg ── */
const r1 = mkRun("p1", "抽取 ch002-1");
T.RUNS[r1.pkgId] = r1;
T.S.viewPkgId = "p1"; T.S.step = 4;
T._renderRunProg(r1); T.paintProg(r1);
T.syncRunning();
ok(timers.size === 1, "启动 run 后应有一个进度定时器 (实际 " + timers.size + ")");
const tEntry = Array.from(timers.values())[0];
ok(tEntry && tEntry.ms === 1000, "进度定时器周期为 1 秒");
ok(elements["d_msg"].textContent.indexOf("调用 0 次") >= 0 && elements["d_msg"].textContent.indexOf("耗时 0s") >= 0,
   "初始进度行含 调用 0 次 · 耗时 0s (实际: " + elements["d_msg"].textContent + ")");

fakeNow += 1000; statsState.calls = 1; fireTimer();
const txt1 = elements["d_msg"].textContent;
ok(txt1.indexOf("调用 1 次") >= 0 && txt1.indexOf("耗时 1s") >= 0,
   "1 秒后调用数与耗时随秒更新 (实际: " + txt1 + ")");

fakeNow += 1000; statsState.calls = 3; fireTimer();
const txt2 = elements["d_msg"].textContent;
ok(txt2.indexOf("调用 3 次") >= 0 && txt2.indexOf("耗时 2s") >= 0,
   "2 秒后继续更新 (实际: " + txt2 + ")");
ok(txt2.indexOf("抽取 ch002-1") >= 0, "进度文案主体保留");

/* 分阶段 stats 时也补上实时耗时 */
statsState.stage = true; fakeNow += 1000; fireTimer();
ok(elements["d_msg"].textContent.indexOf("抽取 1/1") >= 0 && elements["d_msg"].textContent.indexOf("耗时 3s") >= 0,
   "fmtStageStats 有输出时同样更新耗时 (实际: " + elements["d_msg"].textContent + ")");
statsState.stage = false;

/* ── 2. 多 run 并存只刷可见的 ── */
const r2 = mkRun("p2", "抽取 ch009-1");
T.RUNS[r2.pkgId] = r2;
T.S.viewPkgId = "p2"; T.S.step = 4; T.syncRunning();
const before = statsState.statCalls;
fakeNow += 1000; fireTimer();
const delta = statsState.statCalls - before;
ok(delta === 2, "多 run 并存时每 tick 只重算可见 run (期望 2 次 stats 调用, 实际 " + delta + ")");

/* 主页进度条可见也算可见 */
T.S.step = 0; T.S.viewPkgId = "p2";
elements["d_strip_msg_p1"] = mkEl();
const before2 = statsState.statCalls;
fakeNow += 1000; fireTimer();
ok(statsState.statCalls - before2 === 2, "主页上仅存在进度条的 run 才被刷新");
delete elements["d_strip_msg_p1"];

/* ── 3. 暂停/中止/结束清定时器，恢复/新 run 再启动 ── */
T.S.viewPkgId = "p1"; T.S.step = 4;
T.RUNS["p2"].paused = true; T._syncProgTimer();
ok(timers.size === 1, "还有活跃 run 时暂停一个不清全局定时器");
T.RUNS["p1"].paused = true; T._syncProgTimer();
ok(timers.size === 0, "全部暂停后清定时器");
T.RUNS["p1"].paused = false; T._syncProgTimer();
ok(timers.size === 1, "恢复后重新启动定时器");
T.RUNS["p1"].aborted = true; T._syncProgTimer();
ok(timers.size === 0, "中止后清定时器");
T.RUNS["p1"].aborted = false; T.RUNS["p2"].paused = false; T._syncProgTimer();
ok(timers.size === 1, "再次活跃后启动定时器");
delete T.RUNS["p1"]; delete T.RUNS["p2"]; T.syncRunning();
ok(timers.size === 0 && clearCount > 0, "run 结束(syncRunning)后清定时器");

/* ── 4. 切页不泄漏 interval ── */
T.RUNS["p3"] = mkRun("p3", "抽取 ch001-1");
T.S.viewPkgId = "p3"; T.S.step = 4; T.syncRunning();
ok(timers.size === 1, "切页测试前定时器在跑");
sandbox.NAV = "chat";
const clearsBefore = clearCount;
fireTimer();
ok(timers.size === 0 && clearCount > clearsBefore, "离开蒸馏页后 tick 自行清掉 interval");
sandbox.NAV = "distill";
T._syncProgTimer();
ok(timers.size === 1, "回到蒸馏页可重新启动");
T._stopProgTimer();
ok(timers.size === 0, "_stopProgTimer 收尾清理");

console.log(`test_distill_prog_timer: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
