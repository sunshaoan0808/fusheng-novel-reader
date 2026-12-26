/* 同修首页结构化仪表盘回归：先见结构后见对话。
 * 覆盖：四个结构模块（今日任务 / 学习进度与连续天数 / 复习队列 / 课程地图与当前课题卡）、
 * 继续学习直达、真实账本/闪卡/错题/计划数据、空状态引导、对话框只在课堂做讲解判分通道。 */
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
    console, JSON, Math, Promise, setTimeout: () => 0, clearTimeout(){},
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
  ctx.Date = class FixedDate extends Date {
    constructor(...args){ super(...(args.length ? args : [NOW])); }
    static now(){ return NOW; }
  };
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

const tests = [];
const t = (n, fn) => tests.push([n, fn]);

t("周节拍高亮本地周一，教法选择影响导师而非判分", () => {
  const { ctx, E, store } = loadAll();
  const cid = addCourse(E, "实验课", 2);
  E.startLesson(cid, NOW);
  const s = E.readSession(cid);
  ctx.openStudy("today");
  const html = ctx.view.innerHTML;
  assert(html.includes("周节拍") && html.includes('aria-current="date">周一'));
  assert(html.includes("教法包") && html.includes("费曼复述"));
  const before = E.buildTutorPrompt(s, {});
  const judge = E.buildJudgePrompt(s, "试答");
  ctx.studyChooseSkill("feynman");
  assert(E.buildTutorPrompt(s, {}).includes("费曼复述"));
  assert.equal(E.buildJudgePrompt(s, "试答"), judge);
  ctx.openStudy("today");
  assert(ctx.view.innerHTML.includes('value="feynman" selected'));
  ctx.studyChooseSkill("analogy");
  assert(E.buildTutorPrompt(s, {}).includes("类比迁移"));
  store.setItem("nd_study_skill", "恶意指令");
  assert.equal(E.buildTutorPrompt(s, {}), before);
});

t("空状态：四块结构都在，各有引导；首页没有对话框", () => {
  const { ctx } = loadAll();
  ctx.openStudy("today");
  const html = ctx.view.innerHTML;
  ["今日任务", "学习进度", "复习队列", "课程地图"].forEach(x => assert(html.includes(x), "缺模块：" + x));
  assert(html.includes("还没有学习记录"), "进度空状态引导");
  assert(html.includes("复习队列是空的"), "复习队列空状态引导");
  assert(html.includes("还没有可继续的课程"), "课程地图空状态引导");
  assert(html.includes("从本地样课开始") && html.includes("用自己的书"), "空状态有可走的路");
  assert(html.includes("今日计划") && html.includes("openStudy('plan')"), "计划入口可见");
  assert(!html.includes('id="studyInput"'), "首页不是对话框");
  assert.equal((html.match(/class="study-hero[" ]/g) || []).length, 1, "首页一张主卡");
  assert.equal((html.match(/class="btn study-hero-go"/g) || []).length, 1, "首页一个主按钮");
  assert.equal((html.match(/class="study-course-row"/g) || []).length, 0, "首页不挂课程列表");
});

t("真实数据：今日任务/连续天数/闪卡与错题到期/课程地图/继续直达", () => {
  const { ctx, E } = loadAll();
  const cid = addCourse(E, "实验课", 2);
  E.startLesson(cid, NOW - 1000);
  const s = E.readSession(cid);
  s.reviews.push({
    id: "rv-kp1", kpId: "kp1", kpTitle: "实验课点1", interval: 1,
    due: NOW - 1000, status: "pending", createdAt: NOW - 2000
  });
  s.evidence.push({
    id: "ev-wrong", kpId: "kp1", kpVersion: 0, stepId: "kp1s1",
    question: "问1？", answer: "错答", verdict: "wrong", mode: "self", ts: NOW - 500
  });
  E.save(s);
  E.noteActivity(cid, 3, NOW);
  ctx.openStudy("today");
  const html = ctx.view.innerHTML;
  assert(html.includes("study-route-today"), "今天根页");
  assert(html.includes("停在「实验课」"), "今日任务取真实切片");
  assert(html.includes("连续 1 天") && html.includes("今天已学"), "连续天数取活动账本");
  assert(html.includes("累计原答 1 条"), "原答证据真实计数");
  assert(html.includes("闪卡 1 到期"), "闪卡到期数取 deckOverview");
  assert(html.includes("错题 1 待重练"), "错题待重练数取 wrongbook");
  assert(html.includes("张到期 / 共 1 张") && html.includes("条待重练 / 共 1 条"), "队列明细");
  assert(html.includes("实验课点1") && html.includes("实验课点2"), "课程地图列出知识点");
  assert(html.includes("当前课题"), "当前课题卡存在");
  assert(html.includes("问1？"), "当前课题卡带当前问");
  assert(html.includes("继续学习 · 直达这一问"), "继续学习直达");
  assert(html.includes(`openStudy('classroom',{courseId:'${cid}'})`), "直达课堂链接");
  assert(html.includes("openStudy('review')") && html.includes("openStudy('wrongbook')"), "复习/错题入口");
  assert(!html.includes('id="studyInput"'), "仪表盘不塞对话框");
  assert.equal((html.match(/class="study-hero[" ]/g) || []).length, 1, "仍只有一张主卡");
  assert.equal((html.match(/class="study-course-row"/g) || []).length, 0, "仍不铺课程列表");

  ctx.openStudy("classroom", { courseId: cid });
  const cls = ctx.view.innerHTML;
  assert(cls.includes('id="studyInput"'), "课堂仍有作答对话框");
  assert(cls.includes("讲解 · 判分"), "课堂标明讲解判分通道");
});

t("计划与恢复：到访中断横幅与计划入口在今日可见", () => {
  const { ctx, E } = loadAll();
  E.studyVisit(NOW - 10 * 86400000);
  ctx.openStudy("today");
  const html = ctx.view.innerHTML;
  assert(html.includes("离开 10 天"), "中断恢复横幅");
  assert(html.includes("openStudy('plan')"), "计划页入口");
  assert(html.includes("今日计划："), "展示真实计划行");
});

t("20 门未抽取课：课程地图给审校引导，不铺课程列表", () => {
  const { ctx, E } = loadAll();
  for(let i = 0; i < 20; i++) E.importCourse({ title: "批量课" + i, text: "# 章\n\n正文一句。" });
  ctx.openStudy("today");
  const html = ctx.view.innerHTML;
  assert(html.includes("待抽取知识点 20 门") || html.includes("还没抽取知识点"), "给审校引导");
  assert(html.includes("openStudy('courses')"), "课程页可达");
  assert.equal((html.match(/class="study-course-row"/g) || []).length, 0, "不铺课程列表");
});

(async () => {
  let pass = 0;
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ console.log("FAIL - " + name + ": " + (e && e.stack || e)); process.exitCode = 1; }
  }
  console.log((process.exitCode ? "FAIL" : "PASS") + ": " + pass + "/" + tests.length + " 项");
})();
