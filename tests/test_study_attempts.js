/* P0-05 回归：作答先存 / 无模型待判 / 超时释放锁 / 同 attempt 重试 / A-B 隔离。
 * 先红后绿：实现前应因 attemptId / pendingJudge / 超时 / 按 run 锁缺失失败。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ROLE = { base: "https://llm.test/v1", key: "sk-test", model: "mock-chat", provider: "Mock" };

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadEngine(o){
  o = o || {};
  /* 后台日记/复盘会用默认 30s 超时；测试只等课堂链路，避免未等待的 30s 计时器拖住进程退出。 */
  const testTimeout = (fn, ms, ...args) => {
    const timer = setTimeout(fn, ms, ...args);
    if(ms >= 30000 && timer && typeof timer.unref === "function") timer.unref();
    return timer;
  };
  const ctx = { console, JSON, Math, Date, Promise,
    setTimeout: o.realTimers ? testTimeout : () => 0,
    clearTimeout: o.realTimers ? clearTimeout : () => {} };
  if(o.store !== null) ctx.localStorage = o.store || mkStore();
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? ROLE : null) };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage, ctx };
}
function openCourse(E, title, quote){
  const q = quote || (title + "的原文一句。");
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + q });
  assert(imp.ok, imp.error);
  const ap = E.applyExtraction(imp.course.id, [{
    title: title + "点", quote: q, conclusion: title + "的结论", question: "你怎么理解？", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
const verdict = (v) => JSON.stringify({ verdict: v, feedback: "导师说：" + v, hint: "" });
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("无模型开放题：先保存完整原答并待判，不判错、不推进", async () => {
  const { E } = loadEngine({ role: false });
  const id = openCourse(E, "甲课");
  E.startLesson(id, 1000);
  const long = "我的理解是：" + "因为情境会改变结论。".repeat(80);
  const r = await E.answer(long, 1001);
  assert.equal(r.verdict, "unjudged");
  assert.equal(r.pendingJudge, true);
  assert.equal(r.durableSaved, true);
  const s = E.load();
  assert.equal(s.stepIndex, 0, "待判不推进");
  const ev = s.evidence[0];
  assert(ev && ev.attemptId && ev.evidenceId !== "", "attempt 身份入证据");
  assert.equal(ev.pendingJudge, true);
  assert.equal(ev.answer, long, "完整原答不被 500 字截断");
  assert.equal(ev.verdict, "unjudged");
  assert(s.messages.some(m => m.role === "user" && m.answer === long));
});

t("超时：释放 run 锁、保留待判；同 attempt 重试只更新一条证据", async () => {
  const { E } = loadEngine({ role: true, realTimers: true });
  const id = openCourse(E, "乙课");
  E.startLesson(id, 2000);
  E.setLLM(() => new Promise(() => {}));
  const first = await E.answer("第一次理解", 2001, { timeoutMs: 25 });
  assert.equal(first.timedOut, true, "超时要显式返回");
  assert.equal(first.verdict, "unjudged");
  assert.equal(first.pendingJudge, true);
  let s = E.load();
  assert.equal(s.evidence.length, 1, "超时也保留原答");
  assert.equal(s.evidence[0].answer, "第一次理解");

  E.setLLM(() => Promise.resolve(verdict("correct")));
  const retry = await E.answer("第一次理解", 2002, { attemptId: s.evidence[0].attemptId, timeoutMs: 200 });
  assert.notEqual(retry.busy, true, "超时后锁必须释放");
  assert.equal(retry.verdict, "correct");
  s = E.load();
  assert.equal(s.evidence.length, 1, "同 attempt 重试不新增证据");
  assert.equal(s.evidence[0].verdict, "correct");
  assert.equal(s.evidence[0].pendingJudge, false);
  assert(s.evidence[0].judgements.length >= 2, "重试追加判定版本，不覆盖历史");

  const again = await E.answer("第一次理解", 2003, { attemptId: s.evidence[0].attemptId, timeoutMs: 200 });
  assert.equal(again.already, true, "已判 attempt 再提交不再发请求");
  assert.equal(E.load().evidence.length, 1);
});

t("A/B 同 step 并发：B 不被 A 的 busy 挡住，A 迟到结果只写 A、不跳 B 的课", async () => {
  const { E } = loadEngine({ role: true, realTimers: true });
  const A = openCourse(E, "甲课", "甲的原文一句。");
  const B = openCourse(E, "乙课", "乙的原文一句。");
  E.startLesson(A, 3000);
  let releaseA = null;
  E.setLLM(() => new Promise(res => { releaseA = res; }));
  const first = E.answer("A 的理解", 3001, { timeoutMs: 1000 });
  E.setLesson(B);
  E.startLesson(B, 3002);
  E.setLLM(() => Promise.resolve(verdict("correct")));
  const rb = await E.answer("B 的理解", 3003, { timeoutMs: 200 });
  assert.notEqual(rb.busy, true, "B 与 A 不是同一个 run，不能被 A 的锁挡住");
  assert.equal(rb.verdict, "correct");
  assert.equal(E.load().lessonId, B);
  const bStep = E.currentStep(E.load()).id;

  releaseA(verdict("correct"));
  const ra = await first;
  assert.equal(ra.verdict, "correct");
  const A2 = E.readSession ? E.readSession(A) : null;
  assert(!A2 || A2.lessonId === A);
  const bNow = E.load();
  assert.equal(bNow.lessonId, B, "A 迟到结果不能切当前课");
  assert.equal(E.currentStep(bNow).id, bStep, "A 结果不能推动 B 的步骤");
  assert(bNow.evidence.every(e => String(e.answer).indexOf("B 的理解") >= 0), "B 的证据不被 A 污染");
});

t("A 判分期间重学 A：迟到结果作废，不写进新 run", async () => {
  const { E } = loadEngine({ role: true, realTimers: true });
  const A = openCourse(E, "丙课");
  E.startLesson(A, 4000);
  let release = null;
  E.setLLM(() => new Promise(res => { release = res; }));
  const first = E.answer("旧课次答案", 4001, { timeoutMs: 1000 });
  const oldRun = E.load().lessonRunId;
  E.reset();
  const freshRun = E.load().lessonRunId;
  assert.notEqual(freshRun, oldRun);
  release(verdict("correct"));
  const r = await first;
  assert.equal(r.stale, true, "旧 run 的迟到结果必须标记 stale");
  assert.equal(r.applied, false);
  const s = E.load();
  assert.equal(s.lessonRunId, freshRun);
  assert.equal(s.evidence.filter(e => e.answer === "旧课次答案").length, 0, "新 run 不接收旧答案");
});

t("A 判分期间复习写入不被覆盖：迟到合并只动自己的 attempt", async () => {
  const { E } = loadEngine({ role: true, realTimers: true });
  const A = openCourse(E, "丁课");
  E.startLesson(A, 5000);
  let s = E.load();
  s.reviews = [{ id: "rev_d_1", kpId: "kp1", kpTitle: "丁点", interval: 3, due: 9000, status: "pending", createdAt: 5000 }];
  E.save(s);
  let release = null;
  E.setLLM(() => new Promise(res => { release = res; }));
  const first = E.answer("并发期间作答", 5001, { timeoutMs: 1000 });
  s = E.load();
  s.reviews[0].interval = 7;
  s.reviews[0].due = 99000;
  E.save(s);
  release(verdict("correct"));
  await first;
  s = E.load();
  assert.equal(s.reviews[0].interval, 7, "迟到结果不得覆盖期间写下的复习排期");
  assert.equal(s.evidence[0].verdict, "correct", "自己的 attempt 仍要合并");
});

t("A 判分期间删除 A：迟到结果作废，不复活已删课程或写入别课", async () => {
  const { E } = loadEngine({ role: true, realTimers: true });
  const A = openCourse(E, "戊课");
  E.startLesson(A, 6000);
  let release = null;
  E.setLLM(() => new Promise(res => { release = res; }));
  const first = E.answer("删前答案", 6001, { timeoutMs: 1000 });
  const del = E.deleteCourse(A);
  assert(del.ok, del.error);
  const bBefore = E.load();
  release(verdict("correct"));
  const r = await first;
  assert.equal(r.stale, true);
  assert.equal(r.applied, false);
  assert.equal(E.readSession(A), null, "已删课程的进度不复活");
  const bNow = E.load();
  assert.equal(bNow && bNow.lessonRunId, bBefore && bBefore.lessonRunId, "迟到结果不写当前课");
  assert(!((bNow && bNow.evidence) || []).some(e => e.answer === "删前答案"), "别课不接收已删课程的答案");
  const after = await E.answer("删后提交", 6002, { courseId: A });
  assert.equal(after.stale, true, "显式指向已删课程的新命令也不得落到 active 课");
  assert.equal(E.readSession("doe-interaction"), null, "不静默创建别课进度");
});

t("同 attempt 待判期间追加提示：不污染提交时的独立性", async () => {
  const { E } = loadEngine({ role: true });
  const id = openCourse(E, "己课");
  E.startLesson(id, 7000);
  E.setLLM(() => Promise.reject(new Error("down")));
  const first = await E.answer("先独立作答", 7001);
  assert.equal(first.pendingJudge, true);
  const s0 = E.load();
  assert.equal(s0.evidence[0].independent, true, "首次提交是独立作答");
  const h = E.hint(7002);
  assert.equal(h.ok, true);
  E.setLLM(() => Promise.resolve(verdict("correct")));
  const retry = await E.answer("先独立作答", 7003, { attemptId: s0.evidence[0].attemptId, timeoutMs: 200 });
  assert.equal(retry.verdict, "correct");
  const s = E.load();
  assert.equal(s.evidence[0].hintLevel, 0, "证据保留提交时的援助层级");
  assert.equal(s.evidence[0].independent, true, "待判期间的提示不回溯污染原答");
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
