/* P0-12 闭环回归：导入 → 开短课 → 暂停/重启 → 下课 → 次日复习。
 * 只测工程可达；真实用户试学与真机软键盘在报告里标“待验收”。
 * 同时覆盖：暂停不冒充整章完成、重启回到同一问与原答、复习入队、
 * 无模型开放题保留原答待判、重学换 runId 不覆盖旧证据。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;
const NOW = new Date(2026, 11, 13, 10).getTime();

function mkStore() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for (const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
}
function loadEngine(opts) {
  opts = opts || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {} };
  ctx.localStorage = opts.store || mkStore();
  if (opts.role !== false) ctx.LLM_ROLES = { resolve: role => role === "chat"
    ? { base: "https://llm.test/v1", key: "sk-test", model: "mock-chat", provider: "Mock" }
    : null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  if (opts.heartbeat) {
    ctx.RP_AMBIENT = { enabled: () => true, isQuiet: () => false };
    vm.runInContext(fs.readFileSync(WWW + "/rp/heartbeat.js", "utf8"), ctx, { filename: "rp/heartbeat.js" });
  }
  return { E: ctx.ND_STUDY, HB: ctx.RP_HB, store: ctx.localStorage, ctx };
}
/* 一章三课点：每次短课只选 1 个，确保“课次结束 ≠ 整章完成”。 */
function seedCourse(E, title) {
  const quotes = [title + "第一句。", title + "第二句。", title + "第三句。"];
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + quotes.join("") });
  assert(imp.ok, imp.error);
  const items = quotes.map((q, i) => ({
    title: title + "点" + (i + 1), quote: q, conclusion: title + "结论" + (i + 1),
    question: "第 " + (i + 1) + " 问：你怎么理解？", hints: ["a", "b", "c"]
  }));
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
const verdict = v => JSON.stringify({ verdict: v, feedback: "导师说：" + v, hint: "" });

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("闭环：短课只选 1 点 → 答错暂停 → 重启回同一问与原答 → 答对下课（整章未完）", async () => {
  const { E } = loadEngine();
  const id = seedCourse(E, "实验设计");
  const s0 = E.startLesson(id, NOW, { selectedKpIds: ["kp1"] });
  assert(s0, "开课");
  assert.equal(E.runInfo(id).scopeKps, 1, "本次范围 1 个点");
  assert.equal(E.runInfo(id).fullCourseKps, 3, "整章 3 个点");
  const firstPrompt = E.currentPrompt(E.load());
  assert(firstPrompt.indexOf("第 1 问") >= 0);

  E.setLLM(() => Promise.resolve(verdict("wrong")));
  const wrong = await E.answer("我先猜是甲", NOW + 1000);
  assert.equal(wrong.verdict, "wrong");
  const afterWrong = E.load();
  assert.equal(afterWrong.evidence.length, 1, "答错也留证据");
  assert.equal(afterWrong.evidence[0].answer, "我先猜是甲", "保留原话");

  const paused = E.pause(NOW + 2000, id);
  assert.equal(paused.ok, true);
  const pausedState = E.readSession(id);
  assert.equal(pausedState.runStatus, "paused");
  assert.equal(pausedState.completedAt, 0, "暂停不写整章完成");
  assert.equal(pausedState.runCompletedAt, 0);
  assert.equal(E.currentPrompt(pausedState), firstPrompt, "暂停点就是原问题");

  const resumed = E.unpause(NOW + 3000, id);
  assert(resumed && resumed.ok !== false, "可继续");
  const fresh = E.readSession(id);
  assert.equal(E.currentPrompt(fresh), firstPrompt, "重启回到同一问");
  assert(fresh.messages.some(m => m.role === "user" && m.answer === "我先猜是甲"), "原答可看");
  assert.equal(fresh.lessonRunId, pausedState.lessonRunId, "暂停不换 runId");

  E.setLLM(() => Promise.resolve(verdict("correct")));
  const right = await E.answer("现在我明白了：是乙", NOW + 4000);
  assert.equal(right.verdict, "correct");
  const done = E.readSession(id);
  assert(done.runCompletedAt > 0, "本次课点走完");
  assert.equal(done.completedAt, 0, "整章未完，不冒充完成");
  const card = E.afterCard(done);
  assert.equal(card.scopeComplete, true);
  assert.equal(card.fullCourseComplete, false);
  assert(card.remainingKpIds.length >= 2, "剩余点留给下次");
  assert.equal(done.reviews.length, 1, "为本次课点建复习卡");
  const reviewDue = done.reviews[0].due;
  assert(reviewDue >= NOW + 4000, "排到未来");
});

t("次日：复习卡进入今日切片与提醒候选", async () => {
  const { E, HB } = loadEngine({ heartbeat: true });
  const id = seedCourse(E, "统计推断");
  E.startLesson(id, NOW, { selectedKpIds: ["kp1"] });
  E.setLLM(() => Promise.resolve(verdict("correct")));
  await E.answer("自己的话", NOW + 1000);
  const s = E.readSession(id);
  assert(s.reviews.length === 1);
  /* 把课次标成整章结束，次日只剩复习，便于验证闭环可进入。 */
  s.completedAt = NOW + 2000;
  E.save(s);
  const next = NOW + DAY;
  const slice = E.getTodaySlice({ now: next });
  assert(slice.planned.some(t => t.kind === "review" && t.target.reviewId), "次日切片有到期复习");
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: true }));
  const inj = HB.studyInjection(next, { roleName: E.defaultTutorName() });
  assert.equal(inj.text.indexOf("到期复习") >= 0, true, inj.text);
  assert(inj.reminderId, "提醒带稳定 id");
  assert.equal(E.remindedToday(next), false, "未送达不算提醒过");
});

t("无模型开放题：断网也保存原答并待判，不判错、不推进", async () => {
  const { E } = loadEngine({ role: false });
  const id = seedCourse(E, "无模型课");
  E.startLesson(id, NOW, { selectedKpIds: ["kp1"] });
  const long = "我的理解：" + "因为证据要先能复述。".repeat(40);
  const r = await E.answer(long, NOW + 1000);
  assert.equal(r.verdict, "unjudged");
  assert.equal(r.pendingJudge, true);
  const s = E.load();
  assert.equal(s.stepIndex, 0, "待判不推进");
  assert.equal(s.evidence[0].answer, long, "完整原答保留");
  assert.equal(s.evidence[0].pendingJudge, true);
  assert(s.messages.some(m => m.role === "user" && m.answer === long));
});

t("重学：新 runId，旧 run 归档可追，不覆盖原证据", async () => {
  const { E, store } = loadEngine();
  const id = seedCourse(E, "重学课");
  const first = E.startLesson(id, NOW, { selectedKpIds: ["kp1"] });
  E.setLLM(() => Promise.resolve(verdict("wrong")));
  await E.answer("第一次原话", NOW + 1000);
  const oldRun = first.lessonRunId;
  const second = E.startLesson(id, NOW + 5000, { selectedKpIds: ["kp1"] });
  assert(second.lessonRunId !== oldRun, "重学换 runId");
  const cur = E.readSession(id);
  assert.equal(cur.evidence.length, 0, "新 run 从干净证据开始");
  const archives = E.archivesFor(id);
  assert(archives.length > 0, "旧 run 有归档");
  const joined = archives.map(a => store.getItem(a.archiveKey) || "").join("\n");
  assert(joined.indexOf("第一次原话") >= 0, "旧原话仍可追溯");
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log("ok -", name); }
    catch (e) { fail++; console.log("FAIL:", name, "—", e && e.message || e); }
  }
  console.log(`study_loop: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
