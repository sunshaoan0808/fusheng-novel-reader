/* 同修 v10 回归（2026-12-11）：目标类型扩展 + 共读剧情打通。
 * 覆盖：创作陪练/备课同修/习惯养成的创建、推进、证据、完成；
 * 习惯连续天数 / 断签只记录 / 里程碑日记 / heartbeat 复用 v6 通道；
 * 备课可复制教案；章-幕提示的有/无剧情线、进度前/后与推不出映射；
 * 三类目标在课程列表 / 聚合卡 / 周报里的口径。LLM 全部 mock。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;
const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };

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
function reply(content){
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}
function mockFetch(handler){
  const calls = [];
  function f(url, opts){
    const body = JSON.parse(opts.body);
    const prompt = body.messages[0].content;
    calls.push({ url, opts, body, prompt });
    return Promise.resolve(handler(prompt, body));
  }
  f.calls = calls;
  return f;
}
function classics(){
  const list = [
    { pkgId: "p1", name: "林黛玉", novel: "红楼梦" },
    { pkgId: "p2", name: "吴用", novel: "水浒传" }
  ];
  return {
    list: () => list.slice(),
    persona: () => ({ name: "林黛玉", novel: "红楼梦", text: "多愁善感，说话细。" }),
    buildPersonaText: () => "多愁善感，说话细。"
  };
}
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.classics) ctx.ND_CLASSICS = classics();
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: ctx.ND_STUDY, V: ctx.ND_STUDY_SVG, store, ctx };
}
function loadPage(E, V, store, extra){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = {
    console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, esc,
    jq: s => String(s).replace(/'/g, "\\'"), icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null,
    navigator: { clipboard: { writeText: () => Promise.resolve() } }
  };
  Object.assign(ctx, extra || {});
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}
function loadFull(o){
  o = o || {};
  const eng = loadEngine(o);
  const ctx = eng.ctx;
  vm.runInContext(fs.readFileSync(WWW + "/rp/heartbeat.js", "utf8"), ctx, { filename: "rp/heartbeat.js" });
  eng.HB = ctx.RP_HB;
  return eng;
}
async function microtasks(n){
  for(let i = 0; i < (n || 8); i++) await Promise.resolve();
}
async function driveToDone(E, id, now, prefix){
  E.setLesson(id);
  E.start(now);
  let s = E.load(), guard = 0;
  while(!s.completedAt && guard++ < 30){
    const r = await E.answer(String(prefix || "这是第 ") + guard + " 步：写了一个具体场景和动作。", now + guard * 1000);
    assert(r.ok, "目标步骤应通过：" + (r.feedback || "") + " " + (r.reason || ""));
    s = E.load();
  }
  assert(s.completedAt, "目标应完成：" + id);
  return s;
}
function quoteOf(text){
  return String(text).slice(0, 12);
}
async function makeOriginCourse(E, book, chapterIndex, now){
  E.setOriginalLoader(() => Promise.resolve(book));
  const b = await E.beginOriginalChapter(book.bookId, chapterIndex, {});
  assert(b.ok, "共读课应建立：" + (b.error || ""));
  const source = book.chapters[chapterIndex].x;
  const quote = quoteOf(source);
  const ap = E.applyExtraction(b.course.id, [{
    title: "甲点", quote: quote, conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock-chat" });
  assert(ap.ok, "共读课应成课：" + (ap.error || ""));
  E.startLesson(b.course.id, now);
  const s = E.load();
  s.completedAt = now;
  s.phase = "done";
  s.afterCard = null;
  E.save(s);
  return b.course.id;
}

const NOW = new Date(2026, 11, 7, 12).getTime(); /* 周一，周报口径稳定 */

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("目标创建：三类模板都落进课程库，考点数量/goalType/tutorRef 正确", () => {
  const { E } = loadEngine({ role: false, classics: true });
  const c1 = E.createGoal({ type: "creative", title: "台风", goal: "写一首关于台风的短诗" });
  assert(c1.ok, c1.error);
  assert.equal(c1.course.goalType, "creative");
  assert.equal(c1.course.sourceType, "goal");
  assert.equal(c1.course.kps.length, 5);
  assert.deepEqual(c1.course.kps.map(k => k.title), ["立意与素材", "结构提纲", "初稿", "修改打磨", "交付定稿"]);
  c1.course.kps.forEach(kp => {
    assert.equal(kp.steps.length, 1);
    assert.equal(kp.steps[0].expect.type, "output");
  });

  const c2 = E.createGoal({ type: "prep", title: "自由落体", goal: "高一物理备课" });
  assert(c2.ok, c2.error);
  assert.equal(c2.course.goalType, "prep");
  assert.deepEqual(c2.course.kps.map(k => k.title), ["目标", "重难点", "活动", "作业"]);

  const c3 = E.createGoal({ type: "habit", title: "晨读", goal: "每天十分钟", tutor: "p1|林黛玉" });
  assert(c3.ok, c3.error);
  assert.equal(c3.course.goalType, "habit");
  assert.deepEqual(c3.course.kps.map(k => k.title), ["连续 3 天", "连续 7 天", "连续 14 天"]);
  assert.equal(c3.course.tutorRef.name, "林黛玉");
  assert.equal(E.tutorPersonaFor(E.lessonById(c3.course.id)).name, "林黛玉", "导师从经典收录选");
  assert.equal(E.lessonList().filter(L => L.sourceType === "goal").length, 3);
  assert(E.createGoal({ type: "nope", title: "x" }).error.includes("目标类型"));
  assert(E.createGoal({ type: "creative", title: "" }).error.includes("创作目标"));
});

t("创作陪练：逐步产出进证据账本，完成时给考官式点评（模板）", async () => {
  const { E } = loadEngine({ role: false });
  const c = E.createGoal({ type: "creative", title: "台风", goal: "写一首短诗" });
  const s = await driveToDone(E, c.course.id, NOW, "台风里的");
  assert.equal(s.evidence.length, 5, "五步各留一条证据");
  assert(s.evidence.every(e => e.mode === "self" && e.verdict === "correct"), "产出都走现有证据结构");
  assert(s.evidence[0].answer.indexOf("台风里的") >= 0, "用户原话逐字入账");
  assert.equal(s.reviews.length, 5, "完成仍走现有复习卡结构");
  const card = E.afterCard(s);
  assert.equal(card.goalType, "creative");
  assert(card.critique, "创作目标完成后有考官点评");
  assert.equal(card.critique.verdict, "correct");
  assert.equal(card.critique.source, "template");
  assert(card.critique.feedback.indexOf("考官点评") >= 0);
  const tpl = await E.critiqueGoal(s);
  assert.equal(tpl.source, "template");
  assert.equal(tpl.verdict, "correct");
});

t("创作陪练：LLM 考官点评复用 v7 verdict JSON 结构，坏 JSON 回退模板", async () => {
  let mode = "good";
  const fetch = mockFetch(() => mode === "good"
    ? reply('```json\n{"verdict":"partial","feedback":"考官：第三段还停在说明，改成动作。"}\n```')
    : reply("不是 JSON"));
  const { E } = loadEngine({ fetch: fetch });
  const c = E.createGoal({ type: "creative", title: "台风", goal: "写一首短诗" });
  E.setLesson(c.course.id);
  E.start(NOW);
  const s = E.load();
  s.evidence = [{ kpId: "creative1", answer: "第一段的具体场景", verdict: "correct", mode: "self", ts: NOW }];
  E.save(s);
  const good = await E.critiqueGoal(E.load());
  assert.equal(good.source, "llm");
  assert.equal(good.verdict, "partial");
  assert.equal(good.feedback.indexOf("第三段") >= 0, true);
  const prompt = fetch.calls[0].prompt;
  assert(prompt.indexOf('{"verdict":"correct|partial|wrong"') >= 0, "复用 v7 考官 JSON 结构");
  assert(prompt.indexOf("不得编造") >= 0);
  mode = "bad";
  const bad = await E.critiqueGoal(E.load());
  assert.equal(bad.source, "template", "坏 JSON 回退模板");
  assert(bad.feedback.indexOf("考官点评") >= 0);
});

t("备课同修：四项逐项产出，完成后生成可复制的教案文本", async () => {
  const { E } = loadEngine({ role: false });
  const c = E.createGoal({ type: "prep", title: "自由落体", goal: "高一物理" });
  const s = await driveToDone(E, c.course.id, NOW, "课堂设计");
  const plan = E.prepPlanText(c.course.id, NOW);
  assert(plan.ok && plan.complete);
  assert.equal(plan.items.length, 4);
  ["《自由落体》备课教案", "一、教学目标", "二、教学重难点", "三、课堂活动", "四、作业设计"]
    .forEach(x => assert(plan.text.indexOf(x) >= 0, "教案缺：" + x));
  assert(plan.text.indexOf("课堂设计1") >= 0, "教案包含用户原话");
  assert(plan.text.endsWith("\n"));
  assert.equal(s.evidence.length, 4);
});

t("习惯养成：连续 3 天达成里程碑、写里程碑日记、证据与活动同步", () => {
  const { E, store } = loadEngine({ role: false });
  const c = E.createGoal({ type: "habit", title: "晨读", goal: "每天十分钟" });
  E.setLesson(c.course.id);
  E.start(NOW);
  let r = null;
  for(let i = 0; i < 3; i++) r = E.habitCheckin(c.course.id, "今天读了 " + (i + 1) + " 页", NOW + i * DAY);
  assert(r.ok);
  assert.equal(r.milestone, 3);
  assert.equal(r.stats.streak, 3);
  assert(r.diaryId, "里程碑应写日记");
  assert.equal(r.completed, false);
  assert.equal(E.load().kpIndex, 1, "进入下一里程碑");
  assert.equal(E.load().kps.habit1.state, "derived");
  assert.equal(E.habitStats(c.course.id, NOW + 2 * DAY).checkedToday, true);
  const db = JSON.parse(store.getItem(E.DIARY_KEY));
  assert(db.entries.some(e => e.title.indexOf("习惯里程碑") >= 0 && e.body.indexOf("晨读") >= 0), "里程碑日记落在现有日记库");
  assert(E.habitCheckin(c.course.id, "重复", NOW + 2 * DAY).already, "同日重复打卡被拒");
});

t("习惯养成：断签只记录不惩罚；连续天数从下一次打卡重新累计", () => {
  const { E } = loadEngine({ role: false });
  const c = E.createGoal({ type: "habit", title: "练字" });
  E.setLesson(c.course.id);
  E.start(NOW);
  E.habitCheckin(c.course.id, "第一天", NOW);
  E.habitCheckin(c.course.id, "第二天", NOW + DAY);
  /* 第三天断签 */
  const r = E.habitCheckin(c.course.id, "第四天", NOW + 3 * DAY);
  assert(r.ok);
  const st = r.stats;
  assert.equal(st.streak, 1, "断签后从 1 重新累计");
  assert.equal(st.longest, 2, "最长连续仍保留");
  assert.equal(st.missedCount, 1, "断签只记录");
  assert(st.missed.indexOf(E.studyDayKey(NOW + 2 * DAY)) >= 0);
  const s = E.load();
  assert.equal(s.kps.habit1.state, "asking", "断签不改变知识点状态");
  assert.equal(s.reviews.length, 0, "断签不加入复习/惩罚");
  /* 第 5 天再打卡：4/5 连续 2 天，仍不足 3 天，不触发里程碑。 */
  E.habitCheckin(c.course.id, "第五天", NOW + 4 * DAY);
  const st2 = E.habitStats(c.course.id, NOW + 4 * DAY);
  assert.equal(st2.streak, 2, "重新累计后 2 天");
  assert.equal(st2.missedCount, 1, "断签仍只记录一天");
});

t("习惯养成：14 天连续完成全部里程碑并完成目标；里程碑日记不重复", async () => {
  const { E, store } = loadEngine({ role: false });
  const c = E.createGoal({ type: "habit", title: "晨跑" });
  E.setLesson(c.course.id);
  E.start(NOW);
  let last = null, milestones = [];
  for(let i = 0; i < 14; i++){
    last = E.habitCheckin(c.course.id, "跑了 " + (i + 1) + " 圈", NOW + i * DAY);
    if(last.milestone) milestones.push(last.milestone);
  }
  assert.deepEqual(milestones, [3, 7, 14]);
  assert.equal(last.completed, true);
  const s = E.load();
  assert(s.completedAt, "习惯目标完成");
  assert.equal(s.reviews.length, 3, "每个里程碑仍进复习结构");
  await E.diarySettled();
  await microtasks();
  const db = JSON.parse(store.getItem(E.DIARY_KEY));
  const ms = db.entries.filter(e => e.title.indexOf("习惯里程碑") >= 0);
  assert.equal(ms.length, 3, "三个里程碑各一篇，不重复");
  assert.equal(db.entries.filter(e => e.category === "study").length, 3,
    "完成日不再额外写第二篇日记");
  assert(db.entries.some(e => e.category === "study"), "沿用现有日记 category");
  /* 完成里程碑后习惯仍可继续每日打卡（不重置完成态/复习）。 */
  const after = E.habitCheckin(c.course.id, "完成后继续打卡", NOW + 14 * DAY);
  assert(after.ok && !after.completed);
  assert.equal(after.stats.total, 15);
  assert.equal(E.load().reviews.length, 3, "完成后打卡不影响复习结构");
});

t("共读剧情提示：有剧情线且幕进度落后时提示；进度追平/超前则不提示", async () => {
  const { E, store } = loadEngine({ role: false });
  const book = {
    bookId: "testbook", title: "测试书",
    chapters: [
      { t: "第1章", x: "第一章的原文，第一句。" },
      { t: "第2章", x: "第二章的原文，第一句。" },
      { t: "第3章", x: "第三章的原文，第一句。" },
      { t: "第4章", x: "第四章的原文，第一句。" },
      { t: "第5章", x: "第五章的原文，第一句。" },
      { t: "第6章", x: "第六章的原文，第一句。" }
    ]
  };
  /* 蓝图：幕 0 覆盖第 1 章，幕 1 覆盖第 3 章，幕 2 覆盖第 6 章。 */
  const wc = { directorDefinitions: [{ stages: [
    { id: "stage-00", title: "开端" }, { id: "stage-01", title: "发展" }, { id: "stage-02", title: "转折" }
  ], nodes: [
    { id: "a", stageId: "stage-00", sourceRefs: ["ch001"] },
    { id: "b", stageId: "stage-01", sourceRefs: ["ch003"] },
    { id: "c", stageId: "stage-02", sourceRefs: ["ch006"] }
  ] }] };
  const engine = loadEngine({ role: false });
  engine.ctx.window.__WORLDCARD_testbook = wc;
  const e2 = engine.E;
  const noProg = e2.plotChapterHint("testbook", 2, NOW);
  assert(noProg, "未开始剧情 + 共读第 3 章 → 提示");
  assert.equal(noProg.stageNo, 2);
  assert.equal(noProg.text, "剧情可推进到第 2 幕《发展》");

  engine.store.setItem("nd_plotrun_old", JSON.stringify({ v: 1, id: "old", runId: "testbook", stageId: "stage-00", completedNodeIds: ["a"], updatedAt: 1 }));
  assert(engine.E.plotChapterHint("testbook", 2, NOW), "幕 0 落后于第 3 章");

  engine.store.setItem("nd_plotrun_new", JSON.stringify({ v: 1, id: "new", runId: "testbook", stageId: "stage-01", completedNodeIds: ["b"], updatedAt: 2 }));
  assert.equal(engine.E.plotChapterHint("testbook", 2, NOW), null, "第 2 幕已开始 → 不提示");
  assert(engine.E.plotChapterHint("testbook", 5, NOW).stageNo === 3, "第 6 章可提示到第 3 幕");
  engine.store.setItem("nd_plotrun_03", JSON.stringify({ v: 1, id: "03", runId: "testbook", stageId: "stage-02", completedNodeIds: ["c"], updatedAt: 3 }));
  assert.equal(engine.E.plotChapterHint("testbook", 5, NOW), null, "进度已超前/追平不提示");

  /* 无剧情线 / 蓝图推不出章节映射都不提示。 */
  assert.equal(engine.E.plotChapterHint("plainbook", 2, NOW), null);
  engine.ctx.window.__WORLDCARD_norefs = { directorDefinitions: [{ stages: [{ id: "s0", title: "无引用" }], nodes: [{ id: "n", stageId: "s0", sourceRefs: [] }] }] };
  assert.equal(engine.E.plotChapterHint("norefs", 0, NOW), null, "推不出章-幕映射就不提示");

  /* 只读：提示不写剧情存档。 */
  const before = JSON.stringify(Object.keys(engine.store._raw).filter(k => k.indexOf("nd_plotrun_") === 0).sort());
  engine.E.plotChapterHint("testbook", 2, NOW);
  const after = JSON.stringify(Object.keys(engine.store._raw).filter(k => k.indexOf("nd_plotrun_") === 0).sort());
  assert.equal(after, before);
});

t("共读剧情提示：课后卡与聚合卡给入口，无剧情线不渲染；入口只跳选幕不推进", async () => {
  const eng = loadEngine({ role: false });
  const E = eng.E;
  const book = {
    bookId: "testbook", title: "测试书",
    chapters: [
      { t: "第1章", x: "第一章的原文，第一句。" },
      { t: "第2章", x: "第二章的原文，第一句。" },
      { t: "第3章", x: "第三章的原文，第一句。" }
    ]
  };
  eng.ctx.window.__WORLDCARD_testbook = { directorDefinitions: [{ stages: [
    { id: "stage-00", title: "开端" }, { id: "stage-01", title: "发展" }
  ], nodes: [
    { id: "a", stageId: "stage-00", sourceRefs: ["ch001"] },
    { id: "b", stageId: "stage-01", sourceRefs: ["ch003"] }
  ] }] };
  const id = await makeOriginCourse(E, book, 2, NOW);
  const calls = [];
  const C = loadPage(E, eng.V, eng.store, {
    NAV: "product",
    plotlinePickStage: (runId) => calls.push(runId),
    loadWorldcard: () => Promise.resolve(null)
  });
  E.setLesson(id);
  C.showStudy();
  assert(C.view.innerHTML.indexOf("剧情可推进到第 2 幕") >= 0, "课后卡应提示剧情可推进");
  assert(C.view.innerHTML.indexOf("不会自动推进剧情") >= 0, "提示写明只提示不推进");
  C.studyGoPlot("testbook");
  assert.deepEqual(calls, ["testbook"], "入口跳剧情选幕");

  /* P0-r1：剧情提示从书架挪进同修「今天」，书架只留一条续学链接。 */
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  assert(router.includes("studyShelfPlotHintHTML"), "今天根页接剧情提示");
  assert(!C.studyShelfCardHTML().includes("剧情可推进"), "书架不再挂剧情提示");

  /* 无剧情线：同一本书不挂蓝图，不显示提示。 */
  const eng2 = loadEngine({ role: false });
  const book2 = { bookId: "plainbook", title: "无剧情书", chapters: book.chapters };
  const id2 = await makeOriginCourse(eng2.E, book2, 0, NOW);
  const C2 = loadPage(eng2.E, eng2.V, eng2.store, { NAV: "product", loadWorldcard: () => Promise.resolve(null) });
  eng2.E.setLesson(id2);
  C2.showStudy();
  assert(C2.view.innerHTML.indexOf("剧情可推进") < 0, "无剧情线不显示提示");
  assert(C2.studyShelfCardHTML().indexOf("剧情可推进") < 0);
});

t("聚合口径：三类目标计入课程列表/聚合卡/周报；习惯打卡计入学习天数", async () => {
  const { E } = loadEngine({ role: false });
  const creative = E.createGoal({ type: "creative", title: "台风", goal: "写诗" });
  const prep = E.createGoal({ type: "prep", title: "自由落体" });
  const habit = E.createGoal({ type: "habit", title: "晨读" });
  await driveToDone(E, creative.course.id, NOW, "创作产出");
  await driveToDone(E, prep.course.id, NOW + 100, "备课产出");
  E.setLesson(habit.course.id);
  E.start(NOW - 13 * DAY);
  for(let i = 0; i < 14; i++) E.habitCheckin(habit.course.id, "读了 " + (i + 1) + " 页", NOW - 13 * DAY + i * DAY);

  const today = E.todayStudy(NOW);
  assert.equal(today.goals.total, 3);
  assert.equal(today.goals.creative, 1);
  assert.equal(today.goals.prep, 1);
  assert.equal(today.goals.habit, 1);
  assert.equal(today.habit, null, "今天已打卡，聚合卡不再催");

  const list = E.lessons(NOW);
  const hb = list.find(x => x.id === habit.course.id);
  assert(hb && hb.goalType === "habit" && hb.habit);
  assert.equal(hb.habit.total, 14);
  assert(hb.completed);

  const rep = E.weeklyReport(NOW + 10000);
  assert.equal(rep.goalTypes.creative, 1);
  assert.equal(rep.goalTypes.prep, 1);
  assert.equal(rep.goalTypes.habit, 1);
  assert(rep.habitCheckins >= 1, "本周最后一天打卡计入");
  assert.equal(rep.completed.length >= 3, true);
  assert(rep.hasData);
  const tpl = E.weeklyTemplate(rep);
  assert(tpl.indexOf("目标完成") >= 0 && tpl.indexOf("习惯打卡") >= 0, "周报模板口径适配");

  /* 第二天未打卡：habit 提醒出现，heartbeat 复用 v6 通道。 */
  const next = E.todayStudy(NOW + DAY);
  assert(next.habit && next.habit.id === habit.course.id, "次日未打卡进聚合卡");
  assert.equal(next.habit.streak, 14, "连续记录保留");
});

t("heartbeat：习惯待打卡复用 v6 注入与入口，不催促不惩罚", async () => {
  const { E, HB } = loadFull({ role: false });
  const c = E.createGoal({ type: "habit", title: "晨读" });
  E.setLesson(c.course.id);
  E.start(NOW);
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: true }));
  const sum = E.dueSummary(NOW);
  assert(sum.habit && sum.habit.id === c.course.id);
  const inj = HB.studyInjection(NOW);
  assert(inj.text.indexOf("习惯打卡") >= 0, "注入习惯打卡");
  assert(inj.text.indexOf("晨读") >= 0);
  assert(inj.habit && inj.habit.id === c.course.id);
  /* 主动消息沿用 v6 的 study 字段承载习惯入口。 */
  const res = await HB.runCheck({
    charName: "林黛玉", hist: [], now: NOW,
    complete: async () => '{"need":true,"message":"今天还没打卡，要不要现在补上？"}'
  });
  assert.equal(res.ok, true);
  assert(res.study && res.study.habit, "runCheck 回传习惯入口");
  E.habitCheckin(c.course.id, "今天读了", NOW);
  assert.equal(E.dueSummary(NOW).habit, null, "今日已打卡不再提醒");
});

t("页面：三类目标创建面板、习惯打卡面板与 XSS 转义", () => {
  const { E, V, store } = loadEngine({ role: false, classics: true });
  const C = loadPage(E, V, store, { NAV: "product" });
  C.showStudy();
  C.studyGoalStart();
  const html = C.view.innerHTML;
  ["创作陪练", "备课同修", "习惯养成", "导师（从经典收录选）", "林黛玉"]
    .forEach(x => assert(html.indexOf(x) >= 0, "目标面板缺：" + x));
  C.__studyUI.goalTitle = '"><img src=x onerror=alert(1)>';
  C.__studyUI.goalText = "<script>alert(1)</script>";
  const panel = C.studyGoalPanelHTML();
  assert(panel.indexOf("<img") < 0, "标题必须转义");
  assert(panel.indexOf("<script") < 0, "说明必须转义");
  assert(panel.indexOf("&lt;img") >= 0);

  C.__studyUI.goalTitle = "晨读";
  C.__studyUI.goalText = "每天十分钟";
  C.studyGoalPickType("habit");
  C.studyGoalSave();
  assert.equal(E.currentLesson().goalType, "habit");
  ["每日打卡", "连续天数", "最长连续", "断签记录", "今日打卡"]
    .forEach(x => assert(C.view.innerHTML.indexOf(x) >= 0, "习惯面板缺：" + x));
  C.__studyUI.habitText = "今天读了 3 页";
  C.studyHabitCheckin();
  assert(C.view.innerHTML.indexOf("今日已打卡") >= 0 || C.view.innerHTML.indexOf("今日打卡") >= 0);
  assert.equal(E.habitStats(E.currentLesson().id, Date.now()).total, 1);
  const entry = C.studyMsgEntryHTML({ habit: { id: E.currentLesson().id, title: "晨读" } });
  assert(entry.indexOf("习惯打卡") >= 0, "主动消息入口带习惯打卡");
  assert(entry.indexOf("studyOpenLesson") >= 0);
});

t("页面：备课完成后显示可复制教案文本，教案转义", async () => {
  const { E, V, store } = loadEngine({ role: false });
  const c = E.createGoal({ type: "prep", title: "自由落体" });
  await driveToDone(E, c.course.id, NOW, "含<em>标签</em>的教案");
  const C = loadPage(E, V, store, { NAV: "product" });
  C.showStudy();
  const html = C.view.innerHTML;
  assert(html.indexOf("教案文本（可复制）") >= 0);
  assert(html.indexOf("&lt;em&gt;标签") >= 0, "教案文本必须转义");
  assert(html.indexOf("<em>标签") < 0);
  assert(html.indexOf("复制教案") >= 0);
});

let failed = 0;
(async () => {
  for(const [name, fn] of tests){
    try{ await fn(); console.log("ok " + (++n) + " " + name); }
    catch(e){ failed++; console.error("FAIL " + name + "\n" + (e && e.stack || e)); }
  }
  console.log(`\n${tests.length - failed}/${tests.length} passed`);
  process.exit(failed ? 1 : 0);
})();
