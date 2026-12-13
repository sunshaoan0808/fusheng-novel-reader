/* 同修 P0 三单回归（2026-12-13，基线 3709e7b）：
 * P0-B 独立性按「本步援助」判定，不再被 KP 全域提示/讲解一刀切污染；
 * P0-C LLM hint/feedback 出闸：数值/关键词/长逐字结论/直给句式直接清空；
 * P0-A 复习卡客观作答 answerReviewCard：写 mode:"review" 证据 → 隔日独立答对可 mastered。
 *
 * 先红后绿：本文件在旧代码上应分别因
 *   ① 第 2 步零提示仍 independent=false；
 *   ② mock LLM 的泄漏 hint/feedback 原样返回且进 judgements；
 *   ③ ND_STUDY.answerReviewCard 不存在 / 复习页无客观作答入口
 * 而失败。ONLY=P0-B|P0-C|P0-A 可只跑一组。
 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;
const ONLY = process.env.ONLY || "";

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}

function reply(content){
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}
function mockFetch(handler){
  const calls = [];
  function f(url, opts){
    calls.push({ url, opts, body: JSON.parse(opts.body) });
    return Promise.resolve(handler(url, opts));
  }
  f.calls = calls;
  return f;
}
const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };
const verdictJSON = (verdict, feedback, hint) => JSON.stringify({
  verdict, feedback: feedback || ("导师口吻：" + verdict), hint: hint == null ? "" : hint
});

function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  if(o.persona) ctx.ND_CLASSICS = { persona: () => o.persona };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), ctx, store };
}

function loadPage(E, store){
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: {}, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    __answerInput: "",
    document: { body: { classList: { toggle(){}, remove(){} } },
      getElementById: id => (id === "studyReviewAnswerInput" ? { value: ctx.__answerInput } : null) },
    setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/study_visual.js", "js/app_study.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return ctx;
}

function openCourse(E, title){
  const q = title + "的原文一句。";
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + q });
  assert(imp.ok, imp.error);
  const ap = E.applyExtraction(imp.course.id, [{
    title: title + "点", quote: q, conclusion: "结论", question: "你怎么理解？", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
function openReviewCourse(E, title, conclusion){
  const q = title + "的原文一句。";
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + q });
  assert(imp.ok, imp.error);
  const ap = E.applyExtraction(imp.course.id, [{
    title: title + "点", quote: q, conclusion: conclusion, question: "你怎么理解？", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
/* 真走课堂：kp1 两步都独立答对（第 1 步带 hint 时由调用方自己控制）。 */
async function finishKp1(E, t0, opts){
  opts = opts || {};
  if(opts.hint) E.hint(t0 + 1);
  let r = await E.answer("-4", t0 + 2);
  assert.equal(r.ok, true, "第 1 步应答对：" + r.feedback);
  r = await E.answer("因为依赖 b 的取值", t0 + 3);
  assert.equal(r.ok, true, "第 2 步应答对：" + r.feedback);
  return E.load();
}
function reviewCardOf(s, kpId){
  return (s.reviews || []).filter(r => r.kpId === kpId && r.status === "pending")[0];
}

const tests = [];
const t = (name, fn) => tests.push([name, fn]);

/* ================= P0-B 独立性按本步援助 ================= */
t("P0-B 第1步用提示答对后，第2步零提示答对仍是独立", async () => {
  const { E } = loadEngine();
  E.start(1000);
  E.hint(1001);
  let r = await E.answer("-4", 1002);
  assert.equal(r.ok, true, r.feedback);
  let s = E.load();
  assert.equal(s.stepIndex, 1, "第 1 步通过后换步");
  assert.equal(s.evidence[0].stepId, "kp1s1");
  assert.equal(s.evidence[0].hintLevel, 1);
  assert.equal(s.evidence[0].independent, false, "本步用了提示，不算独立");
  r = await E.answer("因为依赖 b 的取值", 1003);
  assert.equal(r.ok, true, r.feedback);
  s = E.load();
  const ev2 = s.evidence.filter(e => e.stepId === "kp1s2")[0];
  assert(ev2, "第 2 步应有证据");
  assert.equal(ev2.hintLevel, 0, "第 2 步零提示");
  assert.equal(ev2.independent, true, "上一问的提示不能污染本步独立性");
  assert.equal(E.masteryOf("doe-interaction", "kp1", 1004), "classroom",
    "KP 内至少有一条独立答对应记课堂通过（待隔日验证）");
});

t("P0-B 本步用了提示仍不算独立；上一步讲解不污染下一步", async () => {
  const { E } = loadEngine();
  E.start(2000);
  E.explain(2001);
  let r = await E.answer("-4", 2002);
  assert.equal(r.ok, true, r.feedback);
  let s = E.load();
  assert.equal(s.evidence[0].phase, "verify");
  assert.equal(s.evidence[0].independent, false, "verify 阶段一律非独立");
  assert.equal(s.evidence[0].wasExplained, true, "本步讲解过");
  assert.equal(s.stepIndex, 1, "验证通过后换步");
  r = await E.answer("因为依赖 b 的取值", 2003);
  assert.equal(r.ok, true, r.feedback);
  s = E.load();
  const ev2 = s.evidence.filter(e => e.stepId === "kp1s2")[0];
  assert(ev2, "第 2 步应有证据");
  assert.equal(ev2.wasExplained, false, "上一步的讲解不算本步讲解");
  assert.equal(ev2.independent, true, "上一步讲解不污染本步独立性");
});

t("P0-B 本步用过提示，即使第 1 步独立也不算独立", async () => {
  const { E } = loadEngine();
  E.start(2500);
  let r = await E.answer("-4", 2501);
  assert.equal(r.ok, true, r.feedback);
  E.hint(2502);
  r = await E.answer("因为依赖 b 的取值", 2503);
  assert.equal(r.ok, true, r.feedback);
  const s = E.load();
  const ev2 = s.evidence.filter(e => e.stepId === "kp1s2")[0];
  assert.equal(ev2.hintLevel, 1);
  assert.equal(ev2.independent, false, "本步用了提示就不算独立");
});

/* ================= P0-C LLM 出闸 ================= */
t("P0-C LLM hint 泄漏正确数值：hint 与 judgements 都不含结论原文", async () => {
  const f = mockFetch(() => reply(verdictJSON("partial", "已经接近了。", "答案是 -4。")));
  const { E } = loadEngine({ fetch: f });
  E.start(3000);
  /* 学生答对但模型降级为 partial：judgeSource=llm，正是 hint/feedback 会透传的路径。 */
  const r = await E.answer("-4", 3001);
  assert.equal(r.verdict, "partial");
  assert.equal(r.judgeSource, "llm");
  assert.equal(r.hint, "", "泄漏数值的 hint 必须清空");
  assert.equal(r.feedback, "已经接近了。", "正常反馈保留");
  const s = E.load();
  const ev = s.evidence[0];
  assert.equal(ev.judgements[0].hint, "", "证据留痕里的 hint 也要清空");
  assert(!JSON.stringify(ev.judgements).includes("答案是"), "证据账本不许留下泄漏原文");
});

t("P0-C LLM feedback 抄讲解长句：降级通用文案，不留原文", async () => {
  let explain = "";
  const f = mockFetch(() => reply(verdictJSON("wrong", explain, "再想想")));
  const { E } = loadEngine({ fetch: f });
  E.start(3100);
  explain = E.currentStep(E.load()).explain;
  assert(explain && explain.length > 10, "内置课应有脚本讲解");
  const r = await E.answer("-4", 3101);
  assert.equal(r.verdict, "wrong");
  assert.equal(r.judgeSource, "llm");
  assert(!r.feedback.includes("10→6"), "不得把讲解原句透传：" + r.feedback);
  assert(r.feedback.includes("先别急"), "应降级为通用缺口文案：" + r.feedback);
  const ev = E.load().evidence[0];
  assert.equal(ev.judgements[0].feedback, "", "证据留痕里的 feedback 也要清空");
});

t("P0-C 开放题 feedback 逐字抄结论：长逐字重叠命中并降级", async () => {
  const CONC = "这段结论说的是变量之间互相影响，不能只看单个因素，要放在一起比较。";
  const f = mockFetch(() => reply(verdictJSON("wrong", CONC, "再想想两个变量")));
  const { E } = loadEngine({ fetch: f });
  const id = openReviewCourse(E, "开放丙", CONC);
  E.startLesson(id, 3200);
  const r = await E.answer("我随便写一点自己的理解", 3201);
  assert.equal(r.verdict, "wrong");
  assert(!r.feedback.includes(CONC.slice(0, 12)), "结论长句不得原样出现：" + r.feedback);
  assert(r.feedback.includes("先别急"), "应降级通用文案：" + r.feedback);
  assert.equal(r.hint, "再想想两个变量", "不泄漏的 hint 正常保留");
});

t("P0-C 正常思路 hint 原样保留；correct 时 feedback 含结论不误杀", async () => {
  const f = mockFetch(() => reply(verdictJSON("wrong", "符号再核一遍。", "先想一想变化量的正负。")));
  const { E } = loadEngine({ fetch: f });
  E.start(3300);
  let r = await E.answer("-4", 3301);
  assert.equal(r.verdict, "wrong");
  assert.equal(r.judgeSource, "llm");
  assert.equal(r.hint, "先想一想变化量的正负。", "思路型 hint 不受影响");
  assert.equal(r.feedback, "符号再核一遍。");

  const f2 = mockFetch(() => reply(verdictJSON("correct", "对，就是 −4。", "")));
  const env2 = loadEngine({ fetch: f2 });
  env2.E.start(3400);
  r = await env2.E.answer("-4", 3401);
  assert.equal(r.verdict, "correct");
  assert(r.feedback.includes("−4"), "学生已答对时结论不算泄漏：" + r.feedback);
});

t("P0-C revealsConclusion 导出：数值/关键词/开放长句/直给句式", async () => {
  const { E } = loadEngine();
  E.start(3500);
  const step1 = E.currentStep(E.load());
  assert.equal(E.revealsConclusion("答案是 -4", step1, "ask"), true);
  assert.equal(E.revealsConclusion("先看 10，再减 6", step1, "ask"), false);
  assert.equal(E.revealsConclusion("再想一想变化量的正负", step1, "ask"), false);

  let s = E.load();
  s.stepIndex = 1;
  E.save(s);
  const step2 = E.currentStep(E.load());
  assert.equal(E.revealsConclusion("答案是 b", step2, "ask"), true, "keywords all 命中");
  assert.equal(E.revealsConclusion("不依赖 b", step2, "ask"), false, "negatives 豁免语义保留");
  assert.equal(E.revealsConclusion("再想想 A 的效果跟谁有关", step2, "ask"), false);

  const CONC = "把两个因素放在一起看，才能看出它们互相影响的方向和大小。";
  const id = openReviewCourse(E, "开放丁", CONC);
  E.startLesson(id, 3600);
  const openStep = E.currentStep(E.load());
  assert.equal(E.revealsConclusion(CONC, openStep, "ask"), true, "开放题长逐字重叠");
  assert.equal(E.revealsConclusion("我的一点想法，还没想全", openStep, "ask"), false);
  assert.equal(E.revealsConclusion("正确答案就是那个意思", openStep, "ask"), true, "直给句式");
});

t("P0-C 陪练复用它不回归：数值/关键词仍丢，普通台词仍留", () => {
  const { E } = loadEngine();
  E.start(3700);
  assert.equal(E.sparringReveals("-4", E.load()), true);
  assert.equal(E.sparringReveals("先看 10，再减 6，得到 -4", E.load()), true);
  assert.equal(E.sparringReveals("先看 10，再减 6", E.load()), false);
  assert.equal(E.sparringReveals("像做菜一样，看火候。", E.load()), false);
});

/* ================= P0-A 复习卡客观作答 ================= */
t("P0-A 引擎导出 answerReviewCard", () => {
  const { E } = loadEngine();
  assert.equal(typeof E.answerReviewCard, "function", "ND_STUDY 必须导出 answerReviewCard");
});

t("P0-A 课堂独立答对→隔日复习卡答对→mastered；同 attemptId 幂等", async () => {
  const { E } = loadEngine();
  const day1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", day1);
  let s = await finishKp1(E, day1);
  const card = reviewCardOf(s, "kp1");
  assert(card, "KP 走完应入复习队列");
  assert.equal(E.masteryOf("doe-interaction", "kp1", day1 + 100), "classroom",
    "只有课堂证据时是课堂通过");
  const day2 = day1 + DAY;
  let r = await E.answerReviewCard("doe-interaction", card.id, "-4", day2 + 1000, { attemptId: "att-rev-1" });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.verdict, "correct");
  assert.equal(r.correct, true);
  assert.equal(r.mastery, "mastered");
  assert.equal(E.masteryOf("doe-interaction", "kp1", day2 + 2000), "mastered");
  assert.equal(E.masteredCount(), 1);
  s = E.load();
  const rev = s.evidence.filter(e => e.mode === "review");
  assert.equal(rev.length, 1, "写一条复习证据");
  assert.equal(rev[0].evidenceType, "review");
  assert.equal(rev[0].verdict, "correct");
  assert.equal(rev[0].independent, true);
  assert.equal(rev[0].hintLevel, 0);
  assert.equal(rev[0].wasExplained, false);
  assert.equal(rev[0].stepId, "review");
  assert.equal(rev[0].ts, day2 + 1000);
  assert(Array.isArray(rev[0].judgements) && rev[0].judgements.length, "判定留痕");
  const reviewCount = reviewCardOf(s, "kp1").reviewCount;
  const dueAfter = reviewCardOf(s, "kp1").due;
  r = await E.answerReviewCard("doe-interaction", card.id, "-4", day2 + 2000, { attemptId: "att-rev-1" });
  assert.equal(r.ok, true);
  assert.equal(r.duplicate, true, "同 attemptId 重放应幂等返回");
  s = E.load();
  assert.equal(s.evidence.filter(e => e.mode === "review").length, 1, "重放不重复写证据");
  assert.equal(reviewCardOf(s, "kp1").reviewCount, reviewCount, "重放不重复排期");
  assert.equal(reviewCardOf(s, "kp1").due, dueAfter);
});

t("P0-A 同日答对不 mastered；自评 remember 不产生复习证据", async () => {
  const env = loadEngine();
  const E = env.E;
  const day1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", day1);
  let s = await finishKp1(E, day1);
  let card = reviewCardOf(s, "kp1");
  s = E.load();
  card = reviewCardOf(s, "kp1");
  card.due = day1 + 1500; /* 模拟当天到期 */
  E.save(s);
  const r = await E.answerReviewCard("doe-interaction", card.id, "-4", day1 + 2000);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.verdict, "correct");
  assert.notEqual(r.mastery, "mastered", "同日复习不满足隔日门槛");
  assert.equal(E.masteryOf("doe-interaction", "kp1", day1 + 3000), "classroom");

  const env2 = loadEngine();
  const E2 = env2.E;
  const d1 = new Date(2026, 11, 12, 9).getTime();
  E2.startLesson("doe-interaction", d1);
  let s2 = await finishKp1(E2, d1);
  const g = E2.gradeReview("doe-interaction", reviewCardOf(s2, "kp1").id, "remember", d1 + DAY);
  assert.equal(g.ok, true, g.error);
  s2 = E2.load();
  assert.equal(s2.evidence.filter(e => e.mode === "review").length, 0, "自评不写复习证据");
  assert.notEqual(E2.masteryOf("doe-interaction", "kp1", d1 + DAY + 1000), "mastered",
    "自评 remember 不升级掌握");
});

t("P0-A 无模型开放题：unjudged、pendingJudge、不动排期、不升级", async () => {
  const { E } = loadEngine({ role: false });
  const id = openReviewCourse(E, "开放复习", "把两个变量放在一起比较，才能看出它们怎么互相影响。");
  const d1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson(id, d1);
  const s0 = E.load();
  s0.kps.kp1.state = "derived";
  s0.reviews = [{ id: "rev_open_1", kpId: "kp1", kpTitle: "开放复习点", interval: 1,
    due: d1 + 1000, status: "pending", createdAt: d1 }];
  E.save(s0);
  const r = await E.answerReviewCard(id, "rev_open_1", "我自己的理解", d1 + 2000);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.verdict, "unjudged");
  assert.equal(r.correct, false);
  const s1 = E.load();
  const card = reviewCardOf(s1, "kp1");
  assert.equal(card.due, d1 + 1000, "判不了就不动排期");
  assert.equal(card.interval, 1);
  const ev = s1.evidence.filter(e => e.mode === "review")[0];
  assert(ev, "原答仍要落证据");
  assert.equal(ev.verdict, "unjudged");
  assert.equal(ev.pendingJudge, true);
  assert.notEqual(E.masteryOf(id, "kp1", d1 + 2000), "mastered");
});

t("P0-A 翻面后作答 seenConclusion：independent=false、不 mastered", async () => {
  const { E } = loadEngine();
  const day1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", day1);
  const s = await finishKp1(E, day1);
  const card = reviewCardOf(s, "kp1");
  const day2 = day1 + DAY;
  const r = await E.answerReviewCard("doe-interaction", card.id, "-4", day2 + 1000, { seenConclusion: true });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.verdict, "correct");
  assert.notEqual(r.mastery, "mastered", "看过结论的作答不算独立检索");
  const ev = E.load().evidence.filter(e => e.mode === "review")[0];
  assert.equal(ev.independent, false);
});

t("P0-A 入参校验：空答案 / 未到期 / 卡不存在都不写证据", async () => {
  const { E } = loadEngine();
  const day1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", day1);
  const s = await finishKp1(E, day1);
  const card = reviewCardOf(s, "kp1");
  const before = E.load().evidence.length;
  let r = await E.answerReviewCard("doe-interaction", card.id, "   ", day1 + DAY);
  assert.equal(r.ok, false);
  assert(r.error.includes("先写下"), r.error);
  r = await E.answerReviewCard("doe-interaction", card.id, "-4", day1 + 10);
  assert.equal(r.ok, false);
  assert(r.error.includes("到期"), r.error);
  r = await E.answerReviewCard("doe-interaction", "rev-nope", "-4", day1 + DAY);
  assert.equal(r.ok, false);
  r = await E.answerReviewCard("no-such-course", card.id, "-4", day1 + DAY);
  assert.equal(r.ok, false);
  assert.equal(E.load().evidence.length, before, "被拒的提交不写证据");
});

t("P0-A 复习页：未翻面有客观作答框与提交入口；答过不再出自评", async () => {
  const { E, store } = loadEngine();
  const now = Date.now();
  E.startLesson("doe-interaction", now - 2 * DAY);
  let s = E.load();
  s.reviews = [{ id: "rev_ui_1", kpId: "kp1", kpTitle: "主效应 vs 交互", interval: 1,
    due: now - 1000, status: "pending", createdAt: now - 2 * DAY }];
  E.save(s);
  const page = loadPage(E, store);
  page.showStudyReview();
  let html = page.view.innerHTML;
  assert(html.includes('id="studyReviewAnswerInput"'), "应有作答输入框");
  assert(html.includes('onclick="studyReviewSubmit()"'), "应有提交入口");
  assert(html.includes("先自己答一句"), "应有产品文案");
  assert(!/onclick="[^"]*JSON\.stringify/.test(html), "onclick 不许用 JSON.stringify 死写法");

  page.studyReviewFlip();
  html = page.view.innerHTML;
  assert(!html.includes('id="studyReviewAnswerInput"'), "翻面看到结论后不再允许客观作答");
  assert(html.includes("studyReviewGrade('remember')"), "保留原翻面+自评路径");

  page.showStudyReview();
  page.__answerInput = "-4";
  await page.studyReviewSubmit();
  html = page.view.innerHTML;
  assert(html.includes("答对") || html.includes("✔"), "提交后显示判分反馈：" + html.slice(0, 200));
  assert(!html.includes('id="studyReviewAnswerInput"'), "答过后不再显示作答框");
  assert(!html.includes("studyReviewGrade('remember')"), "客观作答后不再出三档自评，防双重排期");
  assert(html.includes('onclick="studyReviewNext()"'), "应出现「下一张」");
  page.studyReviewNext();
  assert(page.view.innerHTML.includes("本轮复习完成"), "下一张后收尾");
  const ev = E.load().evidence.filter(e => e.mode === "review");
  assert.equal(ev.length, 1, "UI 提交写入复习证据");
});

t("P0-A 复习页转义：结论里的 HTML 进 innerHTML 前被 esc", () => {
  const { E, store } = loadEngine();
  const id = openReviewCourse(E, "伪装课", "<img src=x onerror=alert(1)> 这段是标准结论");
  const now = Date.now();
  E.startLesson(id, now - 2 * DAY);
  const s = E.load();
  s.reviews = [{ id: "rev_xss_1", kpId: "kp1", kpTitle: "伪装点", interval: 1,
    due: now - 1000, status: "pending", createdAt: now - 2 * DAY }];
  E.save(s);
  const page = loadPage(E, store);
  page.showStudyReview();
  page.studyReviewFlip();
  const html = page.view.innerHTML;
  assert(html.includes("&lt;img src=x"), "结论应被转义");
  assert(!html.includes("<img src=x"), "不许未转义 HTML 进 innerHTML");
});

t("P1-06 看过结论再翻回：markReviewRevealed 落盘，seenConclusion=false 不能覆盖", async () => {
  const { E } = loadEngine();
  const day1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", day1);
  const s = await finishKp1(E, day1);
  const card = reviewCardOf(s, "kp1");
  const day2 = day1 + DAY;
  assert.equal(typeof E.markReviewRevealed, "function");
  const mk = E.markReviewRevealed("doe-interaction", card.id, day2 + 500);
  assert.equal(mk.ok, true, mk.error);
  const shown = E.dueReviewCards(day2 + 600).filter(c => c.id === card.id)[0];
  assert.equal(shown.seenConclusion, true, "重进页面仍标记已看");
  const r = await E.answerReviewCard("doe-interaction", card.id, "-4", day2 + 1000, { seenConclusion: false });
  assert.equal(r.ok, true, r.error);
  const ev = E.load().evidence.filter(e => e.mode === "review")[0];
  assert.equal(ev.independent, false, "翻回后作答不算独立");
  assert.notEqual(r.mastery, "mastered");
});

t("P1-06 并发同 attempt 只发一次、只写一条证据、只排期一次", async () => {
  const { E } = loadEngine();
  const id = openReviewCourse(E, "并发复习", "两个变量互相影响时，效果要看条件。");
  const d1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson(id, d1);
  const s0 = E.load();
  s0.reviews = [{ id: "rev_conc_1", kpId: "kp1", kpTitle: "并发复习点", interval: 1,
    due: d1 + 1000, status: "pending", createdAt: d1, reviewCount: 0 }];
  E.save(s0);
  let calls = 0;
  E.setLLM(() => { calls++; return new Promise(res => setTimeout(() => res(verdictJSON("correct")), 5)); });
  const [a, b] = await Promise.all([
    E.answerReviewCard(id, "rev_conc_1", "我的理解", d1 + 2000, { attemptId: "att-conc" }),
    E.answerReviewCard(id, "rev_conc_1", "我的理解", d1 + 2000, { attemptId: "att-conc" })
  ]);
  assert.equal(calls, 1, "同 attempt 并发只发一次");
  assert.equal(a.ok && b.ok, true);
  const s1 = E.load();
  assert.equal(s1.evidence.filter(e => e.mode === "review").length, 1);
  assert.equal(reviewCardOf(s1, "kp1").reviewCount, 1, "只排期一次");
});

t("P1-06 题面与规则一致：确定性首步题面优先于 KP 自定义题", async () => {
  const { E } = loadEngine();
  const day1 = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", day1);
  const s = await finishKp1(E, day1);
  const card = reviewCardOf(s, "kp1");
  const shown = E.dueReviewCards(day1 + DAY + 1000).filter(c => c.id === card.id)[0];
  assert(shown.question.includes("变化量是多少"), shown.question);
  const r = await E.answerReviewCard("doe-interaction", card.id, "-4", day1 + DAY + 2000);
  const ev = E.load().evidence.filter(e => e.mode === "review")[0];
  assert.equal(ev.question, shown.question, "证据题面与展示一致");
  assert.equal(r.verdict, "correct");
});


(async () => {
  let n = 0;
  for(const [name, fn] of tests){
    if(ONLY && name.indexOf(ONLY) < 0) continue;
    await fn(); n++; console.log("ok -", name);
  }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
