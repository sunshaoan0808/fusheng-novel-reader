/* 同修 v16 回归（2026-12-12）：讲师候选放开 + 三处入口 + 按课程持久化 + 默认吴用。
 * 覆盖：候选 = 各书 lead（内置 index / 蒸馏包，排除 supporting）+ 经典收录，
 *       按 pkgId|name 去重、带书名、已设小助手人设的标注；
 *       课程页 / 教材导入 / 新建目标三处都能选讲师；
 *       内置课走覆盖表、导入课/目标课写回课程库，跨重载仍在，可重置；
 *       不选时默认吴用，人设走角色卡并进判分 prompt。
 * 无 LLM 调用。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  const st = {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
  st._raw = m;
  return st;
}
/* 假数据：两本内置书（含 lead）、一个蒸馏包（lead + supporting）、两张内置角色卡。 */
const DATA = {
  index: [
    { run_id: "shuihu_full", novel: "水浒传", characters: ["吴用", "林冲", "李逵"] },
    { run_id: "honglou_full", novel: "红楼梦", characters: ["林黛玉", "贾宝玉"] }
  ],
  rp_cards: {
    shuihu_full: [{ name: "林冲", fields: {
      core_identity: "八十万禁军枪棒教头", core_traits: "隐忍、重义",
      speech_style: "言辞克制，怒时短促冷厉", ooc_redline: "绝不主动背叛结义兄弟"
    } }]
  },
  runs: {}
};
const PKG = {
  listPackages: () => [{ id: "pk_jiumeng", novel: "旧梦怪诞" }],
  getPackage: id => (id === "pk_jiumeng" ? {
    id: "pk_jiumeng", novel: "旧梦怪诞",
    characters: [{ name: "林栀", tier: "lead" }, { name: "陈猴", tier: "supporting" }]
  } : null),
  getCharacterCard: () => null
};
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/classics.js", "utf8"), ctx, { filename: "rp/classics.js" });
  if(o.data !== false) ctx.__DATA__ = JSON.parse(JSON.stringify(DATA));
  if(o.pkg !== false) ctx.DISTILL_PACKAGE = PKG;
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  vm.runInContext(fs.readFileSync(WWW + "/rp/study_visual.js", "utf8"), ctx, { filename: "rp/study_visual.js" });
  return { E: ctx.ND_STUDY, V: ctx.ND_STUDY_SVG, store, ctx };
}
function loadPage(E, V, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = {
    console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, esc,
    jq: s => String(s).replace(/'/g, "\\'"), icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null,
    RP_HB: { getCfg: () => ({}), saveCfg(){} }
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}
const NOW = new Date(2026, 11, 12, 12).getTime();
const MATERIAL = "# 第一章 变量\n\n自变量由研究者主动改变。\n\n# 第二章 对照\n\n对照组不接受处理。";
const ITEMS = [
  { title: "自变量", quote: "自变量由研究者主动改变。", conclusion: "研究者主动改变的量叫自变量。",
    question: "谁由研究者主动改变？", hints: ["看原文第二句。", "注意主动改变。", "它和因变量相对。"] },
  { title: "对照组", quote: "对照组不接受处理。", conclusion: "不接受处理的一组叫对照组。",
    question: "哪一组不接受处理？", hints: ["看第二章。", "对照组三个字。", "它用来排除其他解释。"] }
];
function seedImported(E){
  const course = E.importCourse({ title: "书架教材", text: MATERIAL }).course;
  const ap = E.applyExtraction(course.id, ITEMS, { sectionId: "all", model: "mock-chat" });
  assert.equal(ap.ok, true, ap.error || "");
  return course;
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("候选放开：各书 lead + 经典收录，去重带书名，配角不进，小助手标注", () => {
  const { E, ctx } = loadEngine();
  ctx.ND_CLASSICS.toggle("shuihu_full", "林冲", "水浒传");
  ctx.ND_CLASSICS.setPersona({ pkgId: "shuihu_full", name: "林冲", novel: "水浒传", text: "教头口吻" });
  const opts = E.tutorOptions();
  const names = opts.map(o => o.name);
  ["吴用", "林冲", "李逵", "林黛玉", "贾宝玉", "林栀"].forEach(nm =>
    assert(names.includes(nm), "候选缺重点角色：" + nm));
  assert(!names.includes("陈猴"), "配角 supporting 不得进候选");
  /* 林冲同时在 index 与经典收录：按 pkgId|name 去重成一条，并带上收录/小助手标记。 */
  const lc = opts.filter(o => o.name === "林冲" && o.pkgId === "shuihu_full");
  assert.equal(lc.length, 1, "同一身份只出现一次");
  assert.equal(lc[0].classic, true, "合并后保留经典收录标记");
  assert.equal(lc[0].persona, true, "已设小助手人设要标注");
  assert.equal(lc[0].novel, "水浒传", "候选带书名");
  assert.equal(opts.filter(o => o.name === "林栀")[0].novel, "旧梦怪诞", "蒸馏包 lead 带书名");
});

t("入口分离：课堂只留当前问，导师选择在课程设置/导入/目标页", () => {
  const env = loadEngine();
  const page = loadPage(env.E, env.V, env.store);
  page.renderStudy();
  let html = page.view.innerHTML;
  assert(!html.includes('id="studyTutorPick"'), "课堂首屏不再挂课程设置");
  assert(html.includes("study-classbar"), "课堂有自己的轻顶栏");
  assert(html.includes("求助"), "课内只留一个求助口");

  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  assert(router.includes("studyRouteSetTutor") && router.includes("主讲导师"), "课程设置页有主讲导师下拉");
  assert(router.includes("跟随默认（吴用）"), "默认项显示吴用");
  assert(router.includes("studyTutorOptions") || router.includes("tutorOptions()"), "设置页候选来自引擎");

  page.studyImportStart();
  html = page.view.innerHTML;
  assert(html.includes('id="studyImportTutor"'), "教材导入页有讲师下拉");
  assert(html.includes("林黛玉《红楼梦》"), "导入页候选含另一本书 lead");

  page.studyGoalStart();
  html = page.view.innerHTML;
  assert(html.includes('id="studyGoalTutor"'), "新建目标页有导师下拉");
  assert(html.includes("林栀《旧梦怪诞》"), "目标页候选含蒸馏包 lead");
});

t("持久化：内置课覆盖表、导入/目标课写回课程库，跨重载仍在，可重置", () => {
  const env = loadEngine();
  const E = env.E;
  /* 内置课：写单独覆盖表 nd_study_tutor_v1。 */
  assert.equal(E.defaultTutorName(E.LESSON), "吴用", "内置课默认吴用");
  let r = E.setCourseTutor(E.LESSON.id, "shuihu_full|林冲");
  assert(r.ok && E.courseTutorId(E.LESSON) === "shuihu_full|林冲", "内置课换讲师成功");
  assert(env.store.getItem("nd_study_tutor_v1").includes("林冲"), "内置课选择落覆盖表");
  const again = loadEngine({ store: env.store });
  assert.equal(again.E.courseTutorId(again.E.LESSON), "shuihu_full|林冲", "覆盖表跨重载仍在");
  r = again.E.setCourseTutor(again.E.LESSON.id, "");
  assert(r.ok && again.E.courseTutorId(again.E.LESSON) === "", "内置课可重置默认");
  assert.equal(again.E.tutorPersonaFor(again.E.LESSON).name, "吴用", "重置后回吴用");

  /* 导入课：写回课程库 tutorRef。 */
  const course = seedImported(again.E);
  assert.equal(again.E.courseTutorId(again.E.lessonById(course.id)), "", "导入课初始无显式讲师");
  r = again.E.setCourseTutor(course.id, "honglou_full|林黛玉");
  assert(r.ok, "导入课换讲师成功");
  assert.equal(again.E.lessonById(course.id).tutorRef.name, "林黛玉", "导入课 tutorRef 落库");
  const re2 = loadEngine({ store: env.store });
  assert.equal(re2.E.courseTutorId(re2.E.lessonById(course.id)), "honglou_full|林黛玉", "导入课选择跨重载仍在");
  /* 回归：重置不能把刚撤销的角色名当成默认值（曾把自己重置回上一讲师）。 */
  re2.E.setCourseTutor(course.id, "");
  assert.equal(re2.E.lessonById(course.id).tutor, "吴用", "导入课重置后 tutor 字段回吴用");
  assert.equal(re2.E.tutorPersonaFor(re2.E.lessonById(course.id)).name, "吴用", "导入课重置后人设回吴用");

  /* 新建目标课：创建时选的讲师直接进 tutorRef。 */
  const g = again.E.createGoal({ type: "creative", title: "写一首诗", goal: "台风", tutor: "shuihu_full|林冲" });
  assert(g.ok, g.error || "");
  assert.equal(g.course.tutorRef.name, "林冲", "目标课创建即带讲师");
  assert.equal(again.E.tutorPersonaFor(again.E.lessonById(g.course.id)).name, "林冲", "目标课人设跟随");
});

t("默认吴用不变：人设走角色卡并进判分 prompt；非法候选被拒", () => {
  const env = loadEngine();
  const E = env.E;
  /* 未选时默认吴用，来源 default。 */
  const p0 = E.tutorPersonaFor(E.LESSON);
  assert.equal(p0.name, "吴用", "默认导师吴用");
  assert.equal(p0.source, "default", "默认来源 default");

  /* 选内置书 lead：人设文本取自 rp_cards，进入判分 prompt。 */
  E.setCourseTutor(E.LESSON.id, "shuihu_full|林冲");
  const p1 = E.tutorPersonaFor(E.LESSON);
  assert.equal(p1.name, "林冲", "换讲师后名字");
  assert(p1.text.includes("八十万禁军枪棒教头"), "人设文本来自角色卡");
  assert.equal(p1.source, "classic", "角色卡人设来源 classic");
  E.startLesson(E.LESSON.id, NOW);
  const judge = E.buildJudgePrompt(E.load(), "我的答案");
  assert(judge.includes("林冲") && judge.includes("八十万禁军枪棒教头"), "判分 prompt 用新讲师口吻");

  /* 不在候选里的身份（配角 / 不存在的课）一律拒绝。 */
  let r = E.setCourseTutor(E.LESSON.id, "pk_jiumeng|陈猴");
  assert(!r.ok, "配角不能当讲师");
  r = E.setCourseTutor("no-such-lesson", "shuihu_full|林冲");
  assert(!r.ok, "不存在的课不能换讲师");
});

t("XSS：候选名/书名/人设标注进下拉统一转义", () => {
  const env = loadEngine({ pkg: false });
  env.ctx.__DATA__.index = [{ run_id: "evil", novel: '<img src=x onerror="alert(1)">', characters: ['<script>alert(1)</script>'] }];
  const page = loadPage(env.E, env.V, env.store);
  page.renderStudy();
  const html = page.view.innerHTML;
  assert(!html.includes("<script>alert(1)</script>"), "课堂不注入脚本");
  assert(!html.includes("<img src=x"), "课堂不注入标签");
  /* 候选下拉已移到课程设置路由：统一经 studyRouteEsc 转义。 */
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  ["studyRouteEsc(e.id)", "studyRouteEsc(e.name)", "studyRouteEsc(e.novel)"].forEach(x =>
    assert(router.includes(x), "设置页候选缺转义：" + x));
});

t("确认框走 uiConfirm，不用原生 window.confirm", () => {
  const src = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  assert(!src.includes("window.confirm"), "不得出现原生 window.confirm");
  assert(src.includes("uiConfirm"), "确认框应走 uiConfirm");
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
