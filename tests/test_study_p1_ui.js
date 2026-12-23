/* P1-r2 页面冒烟：手札三分类（错题本 / 闪卡 / 计划）、换例重练页、
 * 抽样与 FSRS 区块、课堂费曼复述面板。只验证路由、渲染与处理器可达。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const NOW = new Date(2026, 11, 14, 10).getTime();
const DAY = 86400000;

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadAll(){
  const store = mkStore();
  const ctx = {
    console, JSON, Math,
    Date: class FixedDate extends Date {
      constructor(...args){ super(...(args.length ? args : [NOW])); }
      static now(){ return NOW; }
    },
    Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, NAV: "study", __backAction: null,
    document: { body: { classList: { add(){}, remove(){}, toggle(){}, contains: () => false } },
      getElementById: () => null, querySelector: () => null },
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    window: null, globalThis: null
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.setNav = (n) => {
    ctx.NAV = n;
    if(n === "study" && typeof ctx.studyRouteShow === "function") ctx.studyRouteShow();
  };
  ctx.__navToken = () => 1;
  ctx.__navStale = () => false;
  ctx.esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;")
    .replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  ctx.icon = () => "";
  ctx.jq = s => String(s == null ? "" : s).replace(/\\/g, "\\\\").replace(/'/g, "\\'");
  vm.createContext(ctx);
  vm.runInContext("Date.now = () => " + NOW + ";", ctx);
  ["rp/escutil.js", "rp/study_visual.js", ...STUDY_FILES, "js/app_study.js", "js/app_study_router.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  return { ctx, E: vm.runInContext("ND_STUDY", ctx), store };
}
function importedCourse(E, title, n){
  const text = "# 章\n\n" + title + "原文一句。\n\n" + title + "原文二句。";
  const imp = E.importCourse({ title, text });
  assert(imp.ok, imp.error);
  const items = [];
  for(let i = 0; i < (n || 2); i++){
    items.push({ title: title + "点" + (i + 1), quote: i ? title + "原文二句。" : title + "原文一句。",
      conclusion: "结论" + (i + 1), question: "问" + (i + 1) + "？", hints: ["a", "b", "c"] });
  }
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
function startAndSeed(E, cid){
  const s = E.startLesson(cid, NOW - 10 * DAY);
  s.reviews = [
    { id: "rv-1", kpId: "kp1", kpTitle: "点1", interval: 1, due: NOW - 4 * DAY, status: "pending", createdAt: NOW - 10 * DAY },
    { id: "rv-2", kpId: "kp2", kpTitle: "点2", interval: 1, due: NOW - DAY, status: "pending", createdAt: NOW - 10 * DAY }
  ];
  E.save(s);
  return s;
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("手札根页提供错题本 / 闪卡 / 计划三个分类入口", () => {
  const { ctx } = loadAll();
  ctx.openStudy("journal");
  const html = ctx.view.innerHTML;
  assert(html.includes("错题本"), html.slice(0, 300));
  assert(html.includes("闪卡与卡组"));
  assert(html.includes("计划与恢复"));
  assert(html.includes("openStudy('wrongbook')"));
  assert(html.includes("openStudy('cards')"));
  assert(html.includes("openStudy('plan')"));
});

t("错题本页：自动入册的条目可一键换例重练并进入重练页", async () => {
  const { ctx, E } = loadAll();
  E.startLesson("doe-interaction", NOW);
  await E.answer("4", NOW + 1); /* 方向相反 */
  const entry = E.wrongbook(NOW + 2).entries[0];
  assert(entry);
  ctx.openStudy("wrongbook");
  let html = ctx.view.innerHTML;
  assert(html.includes("错题本"), html.slice(0, 300));
  assert(html.includes("方向相反"), html);
  assert(html.includes("换例重练"));
  assert(html.includes("存进闪卡"));
  ctx.studyP1Retry(entry.id);
  assert.equal(ctx.STUDY_NAV.route, "wrongRetry");
  html = ctx.view.innerHTML;
  assert(html.includes("换个例子重练"), html);
  assert(html.includes("studyWrongRetryInput"));
  assert(html.includes("提交重练"));
  /* 模拟提交：处理器会读 DOM；这里直接走引擎，页面结果由重绘验证。 */
  const retry = ctx.__studyP1UI.retry;
  const res = await E.submitWrongRetry(retry.lessonId, retry.id, "4", NOW + 3, { attemptId: "ui-1" });
  ctx.__studyP1UI.retryResult = res;
  ctx.studyRouteShow();
  html = ctx.view.innerHTML;
  assert(html.includes("这次换例接住了") || html.includes("还要再隔一天"), html);
});

t("闪卡页：三来源徽标、抽样验证、手写卡表单", () => {
  const { ctx, E } = loadAll();
  const cid = importedCourse(E, "页面卡课", 2);
  E.startLesson(cid, NOW - 1000);
  let s = E.load();
  const L = E.lessonById(cid);
  E.ensureReviewCard(s, L, L.kps[0], NOW);
  E.save(s);
  const manual = E.addManualCard({ lessonId: cid, front: "页面手写正面", back: "页面手写背面" }, NOW);
  assert(manual.ok, manual.error);
  ctx.openStudy("cards", { lessonId: cid });
  const html = ctx.view.innerHTML;
  assert(html.includes("闪卡与卡组"), html.slice(0, 300));
  assert(html.includes("课堂"));
  assert(html.includes("手写"));
  assert(html.includes("抽样验证这组卡"));
  assert(html.includes("手写一张卡"));
  assert(html.includes("studyCardFront"));
  assert(html.includes("移出卡组"));
});

t("计划页：偏差建议、接受按钮、中断恢复与 FSRS 影子区块", async () => {
  const { ctx, E } = loadAll();
  const cid = importedCourse(E, "页面计划课", 2);
  startAndSeed(E, cid);
  E.studyVisit(NOW - 10 * DAY);
  E.studyVisit(NOW);
  const dev = E.planDeviation(NOW);
  const prop = E.proposePlanChange(NOW);
  assert(prop.proposal);
  ctx.openStudy("plan");
  let html = ctx.view.innerHTML;
  assert(html.includes("偏差与重规划"), html.slice(0, 400));
  assert(html.includes("接受这次重规划"));
  assert(html.includes("中断恢复"));
  assert(html.includes("离开 10 天"));
  assert(html.includes("离线评估"));
  assert(html.includes("不改实际 due"));
  ctx.studyP1AcceptPlan(prop.proposal.revision);
  html = ctx.view.innerHTML;
  assert(html.includes("当前已接受计划"), html);
  assert(html.includes("今天最多 1 件"));
  /* FSRS 页面：先造样本，再点离线评估。 */
  for(let i = 0; i < 14; i++){
    const card = E.readSession(cid).reviews[0];
    E.gradeReview(cid, card.id, i % 3 === 0 ? "forgot" : "remember", NOW + i * DAY);
  }
  ctx.studyP1EvaluateFSRS();
  html = ctx.view.innerHTML;
  assert(html.includes("Brier"), html);
  assert(html.includes("LogLoss"));
  assert(html.includes("样本"));
});

t("课堂费曼复述面板：有输入、有缺口结果，且不改课堂答区", () => {
  const { ctx, E } = loadAll();
  E.startLesson("doe-interaction", NOW);
  const s = E.load();
  ctx.__studyUI.teachOpen = true;
  ctx.__studyUI.teachResult = null;
  let html = ctx.studyTeachbackHTML(s);
  assert(html.includes("讲给外行听"), html);
  assert(html.includes("studyTeachInput"));
  assert(html.includes("检查缺口"));
  assert(html.includes("不替你升级掌握"));
  ctx.__studyUI.teachResult = {
    verdict: "partial", pendingJudge: false,
    missing: ["缺一个具体例子"], feedback: "方向对了，还差：缺一个具体例子。",
    retellPrompt: "只重讲：缺一个具体例子"
  };
  html = ctx.studyTeachbackHTML(s);
  assert(html.includes("只重讲卡点"));
  assert(html.includes("缺一个具体例子"));
  assert(html.includes("再讲一遍"));
  /* 课堂主输入区仍只属于自己的作答，不被复述面板替换。 */
  assert(!html.includes('id="studyInput"'));
});

(async () => {
  let pass = 0;
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ console.log("FAIL - " + name + ": " + (e && e.stack || e)); process.exitCode = 1; }
  }
  console.log((process.exitCode ? "FAIL" : "PASS") + ": " + pass + "/" + tests.length + " 项");
})();
