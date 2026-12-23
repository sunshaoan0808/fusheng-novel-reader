/* P0-r1（2026-12-14）：同修一级入口 / 今天-课程-手札拆屏 / 返回栈 / 点继续直达那一问。
 * 只测路由与页面契约；引擎判定与排期仍由 test_study_*.js 覆盖。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const NOW = new Date(2026, 11, 14, 10).getTime();

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadAll(){
  const store = mkStore();
  const ctx = {
    console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, NAV: "product", __backAction: null,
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
  ["rp/escutil.js", "rp/study_visual.js", ...STUDY_FILES, "js/app_study.js", "js/app_study_router.js"]
    .forEach(f => vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f }));
  return { ctx, E: vm.runInContext("ND_STUDY", ctx), store };
}
function addCourse(E, title, n){
  const text = "# 章\n\n" + title + "原文一句。\n\n" + title + "原文二句。";
  const imp = E.importCourse({ title, text });
  assert(imp.ok, imp.error);
  const items = [];
  for(let i = 0; i < (n || 2); i++){
    items.push({
      title: title + "点" + (i + 1), quote: title + "原文" + (i ? "二" : "一") + "句。",
      conclusion: "结论" + (i + 1), question: "问" + (i + 1) + "？", hints: ["a", "b", "c"]
    });
  }
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
function dueReview(E, courseId, kpId, due){
  const s = E.readSession(courseId) || E.startLesson(courseId, due - 86400000);
  s.reviews = (s.reviews || []).filter(r => r.kpId !== kpId);
  s.reviews.push({ id: "rv-" + kpId, kpId, kpTitle: kpId, interval: 1, due, status: "pending", createdAt: due - 86400000 });
  E.save(s);
}
const tests = [];
const t = (n, fn) => tests.push([n, fn]);

t("今天根页：只挂一张主卡，余量是文字链接", () => {
  const { ctx, E } = loadAll();
  const a = addCourse(E, "甲课", 2);
  const b = addCourse(E, "乙课", 2);
  E.startLesson(a, NOW);
  E.startLesson(b, NOW + 1);
  dueReview(E, b, "kp1", Date.now() - 1000);
  ctx.NAV = "study";
  ctx.openStudy("today");
  const html = ctx.view.innerHTML;
  assert.equal((html.match(/class="study-hero[" ]/g) || []).length, 1, "首页只有一张主卡");
  assert.equal((html.match(/class="btn study-hero-go"/g) || []).length, 1, "只有一个主动作");
  assert(!html.includes("study-shelf-list"), "不铺全课程 DOM");
  assert(html.includes("其他待办"), "余量给文字链接");
  assert(!html.includes("周末报告") && !html.includes("学习周报"), "周报不在今天首屏");
});

t("20 门课 / 无导入课：首页都最多一张主卡，不挂课程列表", () => {
  const { ctx, E } = loadAll();
  ctx.NAV = "study";
  ctx.openStudy("today");
  let html = ctx.view.innerHTML;
  assert.equal((html.match(/class="study-hero[" ]/g) || []).length, 1, "无导入课仍只有一张样课卡");
  assert(html.includes("从这一问开始"), "本地样课一击可开");
  for(let i = 0; i < 19; i++) E.importCourse({ title: "批量课" + i, text: "# 章\n\n正文一句。" });
  ctx.openStudy("today");
  html = ctx.view.innerHTML;
  assert.equal((html.match(/class="study-hero[" ]/g) || []).length, 1, "20 课首页仍只有一张主卡");
  assert.equal((html.match(/class="study-course-row"/g) || []).length, 0, "首页不挂课程列表 DOM");
});

t("返回栈：根页无返回，深页按来源回上一屏", () => {
  const { ctx, E } = loadAll();
  const id = addCourse(E, "丙课", 1);
  ctx.NAV = "study";
  ctx.openStudy("courses");
  assert.equal(ctx.__backAction, null, "根页交给全局返回规则");
  ctx.openStudy("course", { courseId: id });
  assert.equal(typeof ctx.__backAction, "function", "详情页有返回");
  assert.equal(ctx.STUDY_NAV.parent.route, "courses", "课程详情回课程");
  ctx.openStudy("settings", { courseId: id });
  assert.equal(ctx.STUDY_NAV.parent.route, "course", "设置回课程详情");
  assert.equal(ctx.studyBack(), true);
  assert.equal(ctx.STUDY_NAV.route, "course");
  assert.equal(ctx.studyBack(), true);
  assert.equal(ctx.STUDY_NAV.route, "courses");
  assert.equal(ctx.studyBack(), false, "根页不再往书架退");
});

t("从书架深链进课堂：返回到发起页而不是同修首页", () => {
  const { ctx, E } = loadAll();
  const id = addCourse(E, "辛课", 1);
  ctx.NAV = "product";
  ctx.openStudy("classroom", { courseId: id });
  assert.equal(ctx.NAV, "study");
  assert.equal(ctx.STUDY_NAV.parent.route, "product", "parent 记录发起页");
  assert.equal(ctx.studyBack(), true);
  assert.equal(ctx.NAV, "product", "原路返回书架");
});

t("点继续直达上次那一问：自动解除暂停并在课堂", () => {
  const { ctx, E } = loadAll();
  const id = addCourse(E, "丁课", 1);
  E.startLesson(id, NOW);
  E.pause(NOW + 1000, id);
  assert.equal(E.readSession(id).pausedAt > 0, true, "先有暂停点");
  ctx.NAV = "study";
  ctx.openStudy("today");
  ctx.__studyUI.importing = true; /* 一次性导入态不得带进课堂 */
  ctx.openStudy("classroom", { courseId: id });
  assert.equal(ctx.NAV, "study");
  assert.equal(ctx.STUDY_NAV.route, "classroom");
  assert.equal(ctx.__studyUI.importing, false, "进课堂清掉导入态");
  const s = E.readSession(id);
  assert.equal(s.pausedAt, 0, "进入课堂即解除暂停，不再多一页等待");
  assert(ctx.view.innerHTML.includes("study-classbar"), "课堂有轻顶栏");
  assert(ctx.view.innerHTML.includes("studyInput"), "直接看到当前问与输入");
  assert(!ctx.view.innerHTML.includes("study-tools-toggle"), "课程设置退出课堂 DOM");
  assert(!ctx.view.innerHTML.includes("已暂停"), "不再先停在暂停页");
});

t("更多目标：课程页可达，目标页独占一屏并可返回", () => {
  const { ctx, E } = loadAll();
  addCourse(E, "癸课", 1);
  ctx.NAV = "study";
  ctx.openStudy("courses");
  assert(ctx.view.innerHTML.includes("更多目标"), "课程页有更多目标入口");
  ctx.openStudy("goal");
  const html = ctx.view.innerHTML;
  assert(html.includes('id="studyGoalTutor"'), "目标页有导师选择");
  assert.equal(ctx.STUDY_NAV.parent.route, "courses", "目标页回课程");
  assert(!html.includes("study-route-tabs"), "目标向导不挂根层导航");
  assert.equal(ctx.studyBack(), true);
  assert.equal(ctx.STUDY_NAV.route, "courses");
});

t("课程设置承接导师/范围/编组/导出；手札详情保留一句原话", () => {
  const { ctx, E } = loadAll();
  const id = addCourse(E, "戊课", 1);
  E.startLesson(id, NOW);
  ctx.NAV = "study";
  ctx.openStudy("settings", { courseId: id });
  const set = ctx.view.innerHTML;
  ["主讲导师", "本次范围", "主讲模式", "编组（可选）", "导出学习数据"].forEach(x =>
    assert(set.includes(x), "设置页缺：" + x));
  assert(set.includes("studyRouteSetTutor") && set.includes("studyRouteCrewSave"), "设置动作已接线");

  const s = E.readSession(id);
  s.evidence.push({ id: "ev-say", kpId: "kp1", stepId: "kp1s1", question: "你怎么理解？",
    answer: "我先算了 15 再改 20", verdict: "correct", mode: "self", independent: true,
    hintLevel: 0, wasExplained: false, ts: NOW + 2, kpVersion: 0 });
  s.runCompletedAt = NOW + 3;
  E.save(s);
  ctx.openStudy("journalDetail", { courseId: id }, "course");
  const j = ctx.view.innerHTML;
  assert(j.includes("我先算了 15 再改 20"), "手札首屏摘一条原话");
  assert(j.includes("查看原答与依据"), "全量证据向下查");
  assert(j.includes("约明天再试一题"), "给下次约定");
});

t("今日一题：指定卡排第一，答后可收手", () => {
  const { ctx, E } = loadAll();
  const a = addCourse(E, "己课", 1);
  const b = addCourse(E, "庚课", 1);
  E.startLesson(a, NOW);
  E.startLesson(b, NOW + 1);
  dueReview(E, a, "kp1", Date.now() - 2000);
  dueReview(E, b, "kp1", Date.now() - 1000);
  ctx.NAV = "study";
  ctx.openStudy("review", { courseId: b, reviewId: "rv-kp1" });
  assert.equal(ctx.__studyReviewUI.cards[0].reviewId, "rv-kp1", "指定卡排在第一张");
  const s = E.readSession(b);
  s.evidence.push({ id: "ev-ok", kpId: "kp1", stepId: "review", question: "问1？", answer: "答对",
    verdict: "correct", mode: "review", independent: true, ts: NOW + 5, kpVersion: 0 });
  E.save(s);
  ctx.__studyReviewUI.answered = true;
  ctx.__studyReviewUI.flipped = true;
  ctx.renderStudyReview();
  const html = ctx.view.innerHTML;
  assert(html.includes("收手"), "答完允许结束");
  assert(html.includes("再做一题"), "下一题需主动点");
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
