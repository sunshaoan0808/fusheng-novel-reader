/* P1-04：导入/共读开放题无模型时可换点、待补、补齐后结算一次。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function loadEngine(o){
  o = o || {};
  const m = {};
  const store = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(o.role) ctx.LLM_ROLES = { resolve: () => o.role };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store };
}
function twoKpCourse(E){
  const imp = E.importCourse({ title: "两点课", text: "# 章\n\n第一句原文。\n\n第二句原文。" });
  assert(imp.ok, imp.error);
  const ap = E.applyExtraction(imp.course.id, [
    { title: "点一", quote: "第一句原文。", conclusion: "结论一", question: "问题一？", hints: ["a","b","c"] },
    { title: "点二", quote: "第二句原文。", conclusion: "结论二", question: "问题二？", hints: ["a","b","c"] }
  ], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
const tests = []; const t = (n, f) => tests.push([n, f]);

t("无模型：ask 待判→换点→第二点待判→已浏览待判，不结算", async () => {
  const { E } = loadEngine();
  const id = twoKpCourse(E);
  const now = new Date(2026, 11, 10, 10).getTime();
  E.startLesson(id, now);
  let r = await E.answer("我的理解一", now + 1);
  assert.equal(r.verdict, "unjudged");
  assert.equal(typeof E.deferStudyStep, "function");
  const d1 = E.deferStudyStep(id, now + 2);
  assert.equal(d1.ok, true, d1.error);
  let s = E.load();
  assert.equal(s.kpIndex, 1, "换到第二点");
  assert.equal(s.deferredSteps.length, 1);
  assert.equal(s.evidence[0].answer, "我的理解一", "原答保留");
  assert(!s.completedAt && !s.runCompletedAt);
  r = await E.answer("我的理解二", now + 3);
  assert.equal(r.verdict, "unjudged");
  const d2 = E.deferStudyStep(id, now + 4);
  assert.equal(d2.ok, true, d2.error);
  assert.equal(d2.browsed, true, "全部走过仍欠判=已浏览待判");
  s = E.load();
  assert.equal(s.deferredSteps.length, 2);
  assert(!s.completedAt, "待判不结算");
  assert.equal(s.reviews.length, 0, "挂起步不建完成卡");
  const again = E.deferStudyStep(id, now + 5);
  assert.equal(again.ok, false, "已浏览完不能反复换点");
  assert.equal(E.load().deferredSteps.length, 2, "反复点不重复入队");
});

t("回原问与补齐：resume 后答对清条目，最后结算一次", async () => {
  const ROLE = { base: "https://llm.test/v1", key: "k", model: "mock", provider: "M" };
  const { E } = loadEngine({ role: ROLE });
  const id = twoKpCourse(E);
  const now = new Date(2026, 11, 10, 10).getTime();
  E.startLesson(id, now);
  E.setLLM(() => Promise.resolve(JSON.stringify({ verdict: "correct", feedback: "对", hint: "" })));
  const d1 = E.deferStudyStep(id, now + 1);
  assert.equal(d1.ok, true, d1.error);
  assert.equal(E.load().kpIndex, 1);
  const back = E.resumeDeferredStep(id, "kp1", null, now + 2);
  assert.equal(back.ok, true, back.error);
  assert.equal(E.load().kpIndex, 0, "回原问");
  let r = await E.answer("理解一", now + 3);
  assert.equal(r.verdict, "correct");
  let s = E.load();
  assert.equal(s.deferredSteps.length, 0, "补答成功清对应条目");
  assert.equal(s.kpIndex, 1);
  r = await E.answer("理解二", now + 4);
  assert.equal(r.verdict, "correct");
  s = E.load();
  assert(s.completedAt > 0, "补齐后结算");
  assert.equal(s.reviews.length, 2);
});

t("非开放题不能换点；verify 可回原问且援助不刷新独立性", async () => {
  const { E } = loadEngine();
  const now = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", now);
  const d = E.deferStudyStep("doe-interaction", now + 1);
  assert.equal(d.ok, false, "数值题不许跳过");
  E.explain(now + 2);
  assert.equal(E.load().phase, "verify");
  const back = E.returnToAsk("doe-interaction", now + 3);
  assert.equal(back.ok, true, back.error);
  assert.equal(E.load().phase, "ask");
  assert(E.load().aids.length >= 1, "援助历史保留");
});

(async () => {
  let pass = 0;
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ console.log("FAIL - " + name + ": " + (e && e.message)); process.exitCode = 1; }
  }
  console.log((process.exitCode ? "FAIL" : "PASS") + ": " + pass + "/" + tests.length + " 项");
})();
