/* P0-11 回归：study 内部 purpose 解析、每课次预算、用量与费用口径。
 * 先红后绿：实现前没有 resolvePurposeCfg/spendStudyBudget/usageSummary，
 * 判分没有 8 次/总 12 次闸，主讲在额度耗尽时仍会继续请求。
 * 覆盖：chat 回退 / purpose 优先 / 一次提交一次请求 / 判分满额转待判 /
 * 总请求上限回退脚本 / 抽取每章 2 次 / 有 usage 与无 usage 的费用显示。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ROLE = { base: "https://llm.test/v1", key: "sk-test", model: "mock-chat", provider: "Mock" };
const JUDGE_ROLE = { base: "https://llm.test/v1", key: "sk-test", model: "mock-judge", provider: "Mock" };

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
  ctx.LLM_ROLES = {
    resolve: role => role === "chat" ? ROLE : (role === "studyJudge" ? JUDGE_ROLE : null)
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: ctx.ND_STUDY, store: ctx.localStorage, ctx };
}
function openCourse(E, title, multi) {
  const quote = title + "原文一句。";
  const quote2 = title + "第二句。";
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + quote + (multi ? quote2 : "") });
  assert(imp.ok, imp.error);
  const items = [{
    title: title + "点", quote: quote, conclusion: title + "的结论",
    question: "你怎么理解？", hints: ["a", "b", "c"]
  }];
  if (multi) items.push({
    title: title + "点二", quote: quote2, conclusion: "第二点结论",
    question: "第二问？", hints: ["a", "b", "c"]
  });
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
const verdict = v => JSON.stringify({ verdict: v, feedback: "导师说：" + v, hint: "" });

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("purpose：studyJudge 优先，未注册用途回退 chat", () => {
  const { E } = loadEngine();
  assert.equal(E.resolvePurposeCfg("studyJudge").model, "mock-judge", "已指派用途优先");
  assert.equal(E.resolvePurposeCfg("studyExtract").model, "mock-chat", "未注册用途回退 chat");
  assert.equal(E.resolvePurposeCfg("chat").model, "mock-chat");
});

t("一次提交只发一次判分请求；用量按 lessonRunId 记账", async () => {
  const { E } = loadEngine();
  const id = openCourse(E, "甲课", true);
  E.startLesson(id, 1000);
  let calls = 0;
  E.setLLM(() => { calls++; return Promise.resolve(verdict("correct")); });
  const r = await E.answer("我的理解", 1001);
  assert.equal(r.verdict, "correct");
  assert.equal(calls, 1, "一次提交一次判分");
  const runId = E.load().lessonRunId;
  const sum = E.usageSummary(runId);
  assert.equal(sum.requests, 1);
  assert.equal(sum.judge, 1);
  assert.equal(sum.total, 1);
  assert.equal(sum.byPurpose.studyJudge, 1);
  assert.equal(sum.usageKnown, false, "字符串传输没有 usage");
});

t("判分额度 8 次：第 9 次转待判，不再请求模型", async () => {
  const { E } = loadEngine();
  const id = openCourse(E, "乙课");
  E.startLesson(id, 2000);
  let calls = 0;
  E.setLLM(() => { calls++; return Promise.resolve(verdict("wrong")); });
  let last = null;
  for (let i = 0; i < 9; i++) last = await E.answer("第 " + (i + 1) + " 次理解", 2001 + i);
  assert.equal(calls, 8, "只发 8 次判分");
  assert.equal(last.budgetExhausted, true, "第 9 次显式报告额度耗尽");
  assert.equal(last.verdict, "unjudged", "开放题转待判，不判错");
  assert.equal(last.pendingJudge, true);
  assert(last.feedback.includes("额度已用完"), last.feedback);
  const sum = E.usageSummary(E.load().lessonRunId);
  assert.equal(sum.requests, 8);
  assert.equal(sum.judge, 8);
});

t("总请求 12 次：额度耗尽后主讲回退脚本，不再请求", async () => {
  const { E } = loadEngine();
  const id = openCourse(E, "丙课");
  E.startLesson(id, 3000);
  let calls = 0;
  E.setLLM(() => { calls++; return Promise.resolve("这一问先自己推。"); });
  let last = null;
  for (let i = 0; i < 13; i++) last = await E.tutorLine(E.load(), 3001 + i, { mode: "llm" });
  assert.equal(calls, 12, "总请求上限");
  assert.equal(last.source, "script", "满额后回退脚本");
  assert.equal(last.reason, "budget");
  assert.equal(E.usageSummary(E.load().lessonRunId).requests, 12);
});

t("抽取每章 2 次（含重试）：第 3 次明确额度用完且不请求", async () => {
  const { E } = loadEngine();
  const id = openCourse(E, "丁课");
  const course = E.lessonById(id);
  const secId = course.sections[0].id;
  let calls = 0;
  E.setLLM(() => {
    calls++;
    return Promise.resolve(JSON.stringify([{
      title: "点", quote: "丁课原文一句。", conclusion: "结论",
      question: "问题？", hints: ["a", "b", "c"]
    }]));
  });
  const r1 = await E.extractKnowledge(id, secId);
  const r2 = await E.extractKnowledge(id, secId);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r2.ok, true, r2.error);
  assert.equal(calls, 2);
  const r3 = await E.extractKnowledge(id, secId);
  assert.equal(r3.ok, false);
  assert.equal(r3.budgetExhausted, true);
  assert(r3.error.includes("额度已用完"), r3.error);
  assert.equal(calls, 2, "第 3 次不再请求");
});

t("费用：有 usage 且有单价才算得出；缺任一显示未知", () => {
  const { E } = loadEngine();
  const known = E.costOfUsage({ usageKnown: true, tokensIn: 1000, tokensOut: 2000 }, { in: 1, out: 2 });
  assert.equal(known.known, true);
  assert.equal(known.cost, 0.005, "1M 单价：1000*1/1e6 + 2000*2/1e6");
  const noUsage = E.costOfUsage({ usageKnown: false, tokensIn: 1000, tokensOut: 2000 }, { in: 1, out: 2 });
  assert.equal(noUsage.known, false);
  assert.equal(noUsage.reason, "no-usage");
  const noPrice = E.costOfUsage({ usageKnown: true, tokensIn: 1000, tokensOut: 2000 }, null);
  assert.equal(noPrice.known, false);
  assert.equal(noPrice.reason, "no-price");
});

t("usageLine：有 usage+单价显示估算；无 usage 明说模型未返回用量", async () => {
  const withUsage = loadEngine();
  const p = withUsage.E.setStudyPricing({ in: 1, out: 2 });
  assert.equal(p.ok, true, p.error);
  const id = openCourse(withUsage.E, "戊课", true);
  withUsage.E.startLesson(id, 4000);
  withUsage.E.setLLM(() => Promise.resolve({
    text: verdict("correct"), usage: { prompt_tokens: 1000, completion_tokens: 2000 }
  }));
  await withUsage.E.answer("我的理解", 4001);
  const sum = withUsage.E.usageSummary(withUsage.E.load().lessonRunId);
  assert.equal(sum.usageKnown, true);
  assert.equal(sum.cost.known, true);
  assert.equal(sum.cost.cost, 0.005);
  const line = withUsage.E.usageLine(sum);
  assert(line.includes("估算费用"), line);
  assert(line.includes("0.0050"), line);

  const noUsage = loadEngine();
  noUsage.E.setStudyPricing({ in: 1, out: 2 });
  const id2 = openCourse(noUsage.E, "己课");
  noUsage.E.startLesson(id2, 5000);
  noUsage.E.setLLM(() => Promise.resolve(verdict("correct")));
  await noUsage.E.answer("我的理解", 5001);
  const sum2 = noUsage.E.usageSummary(noUsage.E.load().lessonRunId);
  assert.equal(sum2.usageKnown, false);
  assert.equal(sum2.cost.known, false);
  const line2 = noUsage.E.usageLine(sum2);
  assert(line2.includes("模型未返回用量"), line2);
});

t("P1-01 成本闸收口：总量满额后创作点评 0 发、回退模板，拒发不记 usage", async () => {
  const { E } = loadEngine();
  const c = E.createGoal({ type: "creative", title: "台风", goal: "写一首短诗" });
  E.setLesson(c.course.id); E.start(1000);
  const s = E.load();
  s.evidence = [{ kpId: "creative1", answer: "第一段的具体场景", verdict: "correct", mode: "self", ts: 1000 }];
  E.save(s);
  const runId = E.load().lessonRunId;
  for(let i = 0; i < 12; i++) assert(E.spendStudyBudget("teach", runId, 1000 + i).ok);
  let calls = 0;
  E.setLLM(() => { calls++; return Promise.resolve(verdict("partial")); });
  const r = await E.critiqueGoal(E.load());
  assert.equal(calls, 0, "满额后点评不得发请求");
  assert.equal(r.source, "template");
  assert.equal(E.usageSummary(runId).requests, 0, "拒发不写请求 usage");
});

t("P1-01 周报/画像/闪卡桶：scope 限额各 1/1/8，judge 满额生成仍可发", () => {
  const { E } = loadEngine();
  assert(E.spendStudyBudget("weekly", "weekly:2026-12-07", 1000).ok);
  assert.equal(E.spendStudyBudget("weekly", "weekly:2026-12-07", 1001).ok, false, "周报同周第二次拒");
  assert(E.spendStudyBudget("weekly", "weekly:2026-12-14", 1002).ok, "次周恢复");
  assert(E.spendStudyBudget("profile", "profile:2026-12-13", 1000).ok);
  assert.equal(E.spendStudyBudget("profile", "profile:2026-12-13", 1001).ok, false);
  for(let i = 0; i < 8; i++) assert(E.spendStudyBudget("judge", "review:2026-12-13", 1000 + i).ok);
  assert.equal(E.spendStudyBudget("judge", "review:2026-12-13", 2000).ok, false, "闪卡第 9 次拒");
  assert(E.spendStudyBudget("judge", "review:2026-12-14", 2001).ok, "次日恢复");
  for(let i = 0; i < 8; i++) E.spendStudyBudget("judge", "run-x", 1000 + i);
  assert.equal(E.spendStudyBudget("judge", "run-x", 2000).ok, false);
  assert(E.spendStudyBudget("teach", "run-x", 2001).ok, "judge=8/total=8 时生成仍可发");
});


(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log("ok -", name); }
    catch (e) { fail++; console.log("FAIL:", name, "—", e && e.message || e); }
  }
  console.log(`study_budget: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
