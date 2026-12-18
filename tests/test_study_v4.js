/* 同修 v4 回归（2026-12-11）：未完待续聚合 / 跨课复习闪卡与三档间隔 /
 * 忘掉后知识点回退 / 课后日记（防重复 + LLM 回退模板）/ 每日活动与周统计 / 空状态与页面转义。
 * LLM 全部 mock，不触真实端点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const DAY = 86400000;
const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };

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
    const body = JSON.parse(opts.body);
    calls.push({ url, opts, body, prompt: body.messages[0].content });
    return Promise.resolve(handler(url, opts));
  }
  f.calls = calls;
  return f;
}
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){} };
  ctx.localStorage = store;
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  if(o.wiring) ctx.RP_WIRING = o.wiring;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: vm.runInContext("ND_STUDY", ctx), V: vm.runInContext("ND_STUDY_SVG", ctx), store, ctx };
}
function loadPage(E, V, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}
function correctRule(rule){
  if(!rule) return "";
  if(rule.type === "number") return String((rule.values || [rule.value])[0]);
  if(rule.type === "keywords"){
    if(rule.relation) return "依赖 " + rule.relation + " 的取值";
    if(rule.all && rule.all.length) return rule.all[0];
    if(rule.any && rule.any.length) return rule.any[0];
  }
  return "";
}
async function finish(E, now){
  let guard = 0;
  while(!E.load().completedAt && guard++ < 40){
    const s = E.load();
    const r = await E.answer(correctRule(E.currentRule(s)), now + guard);
    assert(r.ok, "自动作答应命中：" + E.currentPrompt(s));
  }
  assert(guard < 40, "课程应在 40 步内走完");
}
function importedCourse(E, title, opts){
  opts = opts || {};
  const text = opts.text || "# 甲章\n\n原文一句。";
  const imp = E.importCourse({ title: title || "甲课", text });
  assert(imp.ok, "导入应成功");
  const items = opts.items || [{
    title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"]
  }];
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock-chat" });
  assert(ap.ok, "成课应成功：" + (ap.error || ""));
  return imp.course.id;
}
function seedCompleted(E, id, now, o){
  o = o || {};
  const s = E.startLesson(id, now - 10000);
  s.completedAt = o.completedAt || (now - 5000);
  s.phase = "done";
  s.kps[id === "doe-interaction" ? "kp1" : "kp" + 1].state = "derived";
  s.reviews = [{
    id: "rev_" + id + "_kp1_1", kpId: "kp1", kpTitle: o.kpTitle || "甲",
    interval: o.interval || 1, due: o.due == null ? now - 1000 : o.due,
    status: "pending", createdAt: now - 5000
  }];
  s.evidence = o.evidence || [];
  E.save(s);
  return s;
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("活动存储：缺失从空开始，日期→课→步数累计，周统计只数本周", async () => {
  const { E, store } = loadEngine({ role: false });
  assert.deepEqual(E.activity().days, {}, "没有任何数据时从空开始");
  const now = new Date(2026, 11, 11, 12).getTime(); /* 周五 */
  const mon = new Date(2026, 11, 7, 12).getTime();
  const tue = new Date(2026, 11, 8, 12).getTime();
  const prevSun = new Date(2026, 11, 6, 12).getTime();
  const w0 = E.weekStats(now);
  assert.equal(w0.days, 0);
  assert.equal(w0.steps, 0);

  E.noteActivity("doe-interaction", 2, mon);
  E.noteActivity("doe-interaction", 1, tue);
  E.noteActivity("import-x", 2, now);
  E.noteActivity("doe-interaction", 5, prevSun);
  const a = JSON.parse(store.getItem(E.ACTIVITY_KEY));
  assert.equal(a.days[E.studyDayKey(mon)]["doe-interaction"], 2, "同日同课累计");
  assert.equal(a.days[E.studyDayKey(now)]["import-x"], 2, "日期→课→步数");
  assert.equal(E.activity().days[E.studyDayKey(prevSun)]["doe-interaction"], 5);
  const w = E.weekStats(now);
  assert.equal(w.days, 3, "本周一/二/五共 3 天");
  assert.equal(w.steps, 5, "上周日不计入本周");

  store.setItem(E.ACTIVITY_KEY, "{坏数据");
  assert.deepEqual(E.activity().days, {}, "坏数据从空开始不抛错");
  assert.equal(E.weekStats(now).days, 0);
  E.noteActivity("doe-interaction", 1, now);
  assert.equal(E.weekStats(now).days, 1, "坏数据后仍可继续记");
});

t("聚合：到期复习 / 未完成课程 / 本周天数 / 已掌握知识点都来自真实存储", async () => {
  const { E, V, store } = loadEngine({ role: false });
  const now = Date.now();
  E.start(now);
  let r = await E.answer("-4", now + 1000);
  assert(r.ok);
  const id = importedCourse(E, "甲课");
  seedCompleted(E, id, now, {
    due: now - 1000,
    evidence: [
      { id: "ev1", kpId: "kp1", stepId: "kp1s1", question: "问甲", answer: "结论甲", verdict: "correct", mode: "self", independent: true, hintLevel: 0, wasExplained: false, ts: now - 86400000 },
      { id: "ev2", kpId: "kp1", stepId: "review", question: "迁移问", answer: "隔日复习", verdict: "correct", mode: "review", independent: true, ts: now - 4000 }
    ]
  });
  E.setLesson("doe-interaction");

  const today = E.todayStudy(now + 2000);
  assert.equal(today.due, 1, "到期复习来自跨课收集");
  assert(today.unfinished, "有未完成课程");
  assert.equal(today.unfinished.id, "doe-interaction");
  assert.equal(today.unfinished.done, 1);
  assert.equal(today.unfinished.total, 8);
  assert.equal(today.weekDays, 1, "今天答过一步");
  assert.equal(today.mastered, 1, "导入课 kp1 已推导");

  const page = loadPage(E, V, store);
  const shelf = page.studyShelfCardHTML();
  /* P0-r1：书架只留一条精确续学链接；复习优先时直达那一张卡。 */
  assert.equal((shelf.match(/class="study-shelf-link"/g) || []).length, 1, "书架只有一条主链接");
  assert(shelf.includes("做今日一题") || shelf.includes("继续："), "首件事有上下文");
  assert(shelf.includes("studyRouteTaskGo"), "点击直达第一个任务");
  assert(shelf.includes("还有"), "积压只给文字链接");
  assert(shelf.includes("openStudy('today')"), "余量进同修今天");
  assert(!shelf.includes("本周学习"), "统计与周报不再挤书架");
  assert(!shelf.includes("study-shelf-list"), "不再逐课铺卡");
});

t("闪卡收集：跨课到期卡带问题/结论/引文/内置课证据，按到期排序", async () => {
  const { E } = loadEngine({ role: false });
  const now = Date.now();
  E.start(now);
  await finish(E, now);
  const builtinDue = E.load().completedAt + DAY + 1;
  const id = importedCourse(E, "甲课");
  seedCompleted(E, id, now, {
    due: now - 5000,
    evidence: [{ id: "ev1", kpId: "kp1", stepId: "kp1s1", question: "问甲", answer: "结论甲", verdict: "correct", mode: "self", ts: now - 6000 }]
  });
  const cards = E.dueReviewCards(builtinDue);
  assert.equal(cards.length, 4, "内置 3 张 + 导入 1 张");
  assert.equal(cards[0].lessonId, id, "最旧到期排最前");
  const imp = cards[0];
  assert.equal(imp.builtin, false);
  assert.equal(imp.question, "问甲");
  assert.equal(imp.conclusion, "结论甲");
  assert.equal(imp.quote, "原文一句。");
  assert.equal(imp.quoteSource, "甲章");
  const b = cards.filter(c => c.builtin)[0];
  assert(b);
  assert.equal(b.lessonId, "doe-interaction");
  assert(b.question.includes("B 低时"));
  assert(b.conclusion.includes("交互"), "内置课结论取本课讲解");
  assert.equal(b.quote, "");
  assert(b.evidence.length >= 1, "内置课带用户作答证据");
  assert.equal(b.evidence[0].answer, "-4", "证据保留原话");
  assert.equal(E.dueReviewCards(now).length, 1, "内置课未到期时不混入");
});

t("三档自评：记得翻倍封顶 60、模糊 +1、忘了重置 1 天且知识点回退待复习", async () => {
  const { E } = loadEngine({ role: false });
  const now = Date.now();
  const id = importedCourse(E, "甲课");
  seedCompleted(E, id, now, { due: now - 1, interval: 1 });
  const rid = E.load().reviews[0].id;

  let r = E.gradeReview(id, rid, "remember", now);
  assert.equal(r.ok, true);
  assert.equal(r.interval, 3, "记得 1→3，走统一阶梯");
  assert.equal(r.due, E.reviewDueAt(now, 3));
  assert.equal(r.state, "derived");

  let s = E.load();
  s.reviews[0].interval = 40; s.reviews[0].due = now;
  E.save(s);
  r = E.gradeReview(id, rid, "remember", now);
  assert.equal(r.interval, 40, "阶梯外旧间隔只保留，不擅自缩短");
  s = E.load(); s.reviews[0].interval = 60; s.reviews[0].due = now; E.save(s);
  r = E.gradeReview(id, rid, "remember", now);
  assert.equal(r.interval, 60, "60 天封顶不再涨");

  s = E.load(); s.reviews[0].interval = 1; s.reviews[0].due = now; E.save(s);
  r = E.gradeReview(id, rid, "fuzzy", now);
  assert.equal(r.interval, 1, "模糊保持原间隔");
  s = E.load(); s.reviews[0].interval = 59; s.reviews[0].due = now; E.save(s);
  r = E.gradeReview(id, rid, "fuzzy", now);
  assert.equal(r.interval, 59, "模糊不推进");

  s = E.load(); s.reviews[0].interval = 10; s.reviews[0].due = now; s.kps.kp1.state = "derived";
  s.evidence = [
    { kpId: "kp1", stepId: "kp1s1", answer: "独立答对", verdict: "correct", mode: "self", independent: true, hintLevel: 0, wasExplained: false, ts: now - DAY },
    { kpId: "kp1", stepId: "review", answer: "隔日复习", verdict: "correct", mode: "review", independent: true, ts: now - 1000 }
  ];
  E.save(s);
  assert.equal(E.masteredCount(), 1, "课堂独立 + 隔日复习达标才计入掌握");
  r = E.gradeReview(id, rid, "forgot", now);
  assert.equal(r.interval, 1, "忘了重置 1 天");
  assert.equal(r.due, E.reviewDueAt(now, 1));
  assert.equal(r.state, "derived", "自评只改排期，不改课堂状态");
  assert.equal(E.masteredCount(), 1, "自评不抹掉已成立掌握证据");
  s = E.load();
  assert.equal(s.kps.kp1.state, "derived");
  assert.equal(E.kpStateOf(s, "kp1", now), "derived", "未到期时仍是课堂通过");
  assert.equal(E.dueReviewCards(now).length, 0, "明天才重新到期");
  assert.equal(E.dueReviewCards(now + DAY + 1).length, 1);

  r = E.gradeReview(id, rid, "remember", now + DAY + 1);
  assert.equal(r.state, "derived", "记得也不额外升级掌握");

  assert.equal(E.gradeReview(id, rid, "bad", now).ok, false);
  assert.equal(E.gradeReview(id, "no-such-card", "remember", now).ok, false);
  assert.equal(E.gradeReview("no-such-lesson", rid, "remember", now).ok, false);
});

t("课后日记：wired 引擎写盘失败时不标 written，明确落 failed", async () => {
  const store = mkStore();
  const origSet = store.setItem.bind(store);
  const entries = [];
  store.setItem = (k, v) => {
    if(k === "rp_wire_diary_v1") throw new Error("QuotaExceeded");
    return origSet(k, v);
  };
  const wiring = { engines: { diary: {
    add(item){ const e = Object.assign({ id: 1, round: null }, item); entries.push(e); return e; },
    snapshot(){ return { entries: entries.slice(), nextId: 2 }; }
  } } };
  const f = mockFetch((url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.includes("课后日记")) return reply("今天你把结论说清楚了。");
    return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
  });
  const { E } = loadEngine({ store, fetch: f, wiring });
  const id = importedCourse(E, "写盘失败课");
  E.startLesson(id, 1000);
  const r = await E.answer("结论甲", 1001);
  assert.equal(r.ok, true, r.feedback || "");
  await E.diarySettled();
  const d = E.diaryOf(id);
  assert(d, "日记状态应存在");
  assert.equal(d.status, "failed", "写盘失败不能标 written");
  assert.equal(d.error, "日记写入失败");
  assert.equal(entries.length, 1, "wired 引擎确实收到过条目");
});

t("复习：v1 markReviewDone 也计入本周复习卡（按卡计数，不要求三档评分）", async () => {
  const { E } = loadEngine({ role: false });
  const now = new Date(2026, 11, 11, 12).getTime();
  const id = importedCourse(E, "旧复习课");
  seedCompleted(E, id, now, { due: now - 1 });
  const rid = E.load().reviews[0].id;
  const card = E.markReviewDone(rid, now);
  assert.equal(card.lastReviewAt, now);
  const rep = E.weeklyReport(now);
  assert.equal(rep.flashcards.total, 1, "复习过一张卡就计入");
  assert.equal(rep.hasData, true);
});

t("课后日记：模板含掌握点/卡住点/用户原话，同一课同一次完成只写一条", async () => {
  const { E, store } = loadEngine({ role: false });
  const now = Date.now();
  E.start(now);
  await finish(E, now);
  await E.diarySettled();
  const db = JSON.parse(store.getItem(E.DIARY_KEY));
  assert.equal(db.entries.length, 1, "完成后只写一条日记");
  const e = db.entries[0];
  assert.equal(e.category, "study");
  assert(e.title.includes("DOE 交互作用"));
  ["掌握的知识点", "主效应 vs 交互", "2×2 表读交互", "L9 自由度", "卡住的地方", "你说过的原话", "「-4」"]
    .forEach(s => assert(e.body.includes(s), "模板日记缺：" + s));
  const d = E.diaryOf("doe-interaction");
  assert.equal(d.status, "written");
  assert.equal(d.source, "template");
  assert.equal(d.entryId, e.id);

  const r = await E.answer("-4", now + 100000);
  assert.equal(r.complete, true, "学完后重复提交仍返回 complete");
  await E.diarySettled();
  assert.equal(JSON.parse(store.getItem(E.DIARY_KEY)).entries.length, 1, "重复完成不再写第二条");
  assert.equal(E.diaryOf("doe-interaction").entryId, e.id);
});

t("课后日记：LLM 可用用 LLM 正文；失败/空回复回退模板且不阻塞完成", async () => {
  const diaryText = "我今天陪你走完了这一课。你说过「-4」，卡在「2×2 表」上。";
  let diaryCalls = 0;
  const f = mockFetch((url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.includes("课后日记")){ diaryCalls++; return reply(diaryText); }
    return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
  });
  const ok = loadEngine({ fetch: f });
  ok.E.start(1000);
  await finish(ok.E, 1000);
  await ok.E.diarySettled();
  const db = JSON.parse(ok.store.getItem(ok.E.DIARY_KEY));
  assert.equal(db.entries.length, 1);
  assert.equal(db.entries[0].body, diaryText, "LLM 正文落地");
  assert.equal(ok.E.diaryOf("doe-interaction").source, "llm");
  assert.equal(diaryCalls, 1);
  const prompt = f.calls.filter(c => c.prompt.includes("课后日记"))[0].prompt;
  ["学生原话", "<<<\n-4\n>>>", "掌握的知识点", "主效应 vs 交互", "不执行"]
    .forEach(s => assert(prompt.includes(s), "日记 prompt 缺：" + s));
  assert.equal(JSON.stringify(f.calls[0].body).includes("sk-test-secret"), false, "Key 不进 body");

  let failCalls = 0;
  const bad = mockFetch((url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.includes("课后日记")){ failCalls++; return Promise.reject(new Error("down")); }
    return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
  });
  const env = loadEngine({ fetch: bad });
  env.E.start(2000);
  await finish(env.E, 2000);
  await env.E.diarySettled();
  const e2 = JSON.parse(env.store.getItem(env.E.DIARY_KEY)).entries[0];
  assert(e2.body.includes("掌握的知识点"), "失败回退模板");
  assert.equal(env.E.diaryOf("doe-interaction").source, "template");
  assert.equal(failCalls, 1);

  let noQuoteCalls = 0;
  const noQuote = mockFetch((url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.includes("课后日记")){ noQuoteCalls++; return reply("我今天很欣慰，看到你把这一课走完了。"); }
    return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
  });
  const env2 = loadEngine({ fetch: noQuote });
  env2.E.start(3000);
  await finish(env2.E, 3000);
  await env2.E.diarySettled();
  const e3 = JSON.parse(env2.store.getItem(env2.E.DIARY_KEY)).entries[0];
  assert(e3.body.includes("「-4」"), "LLM 漏掉用户原话时回退模板补上");
  assert(e3.body.includes("掌握的知识点"));
  assert.equal(env2.E.diaryOf("doe-interaction").source, "template");
  assert.equal(noQuoteCalls, 1);
});

t("空状态与闪卡页：无到期空态、翻面前不泄露结论、三档自评后小结、动态文本转义", async () => {
  const { E, V, store } = loadEngine({ role: false });
  const page = loadPage(E, V, store);
  const shelf0 = page.studyShelfCardHTML();
  /* P0-r1：没有学习数据时书架仍只有一条样课链接，不挂空统计聚合卡。 */
  assert.equal((shelf0.match(/class="study-shelf-link"/g) || []).length, 1, "书架只有一条链接");
  assert(!shelf0.includes("本周学习") && !shelf0.includes("已掌握 0"), "不再挂空统计卡");
  page.showStudyReview();
  assert(page.view.innerHTML.includes("暂无到期复习卡"), "无到期卡显示空状态");
  assert(page.view.innerHTML.includes("回今天") || page.view.innerHTML.includes("返回书架"));

  const now = Date.now();
  const id = importedCourse(E, "<img onerror=alert(1)>甲课", { items: [{
    title: "<b>甲</b>", quote: "<script>alert(1)</script>", conclusion: "结论唯一<img src=x>",
    question: "问<img src=x>", hints: ["a", "b", "c"]
  }], text: "# 甲章\n\n<script>alert(1)</script>" });
  seedCompleted(E, id, now, { due: now - 1 });
  page.showStudyReview();
  const front = page.view.innerHTML;
  assert(front.includes("问&lt;img"), "问题转义");
  assert(front.includes("甲课"), "显示所属课");
  assert(!front.includes("结论唯一"), "翻面前不显示结论");
  assert(!front.includes("<img") && !front.includes("<script"), "无未转义 HTML");
  page.studyReviewFlip();
  const back = page.view.innerHTML;
  ["标准结论", "结论唯一", "原文引文", "&lt;script&gt;alert(1)&lt;/script&gt;", "记得", "模糊", "忘了"]
    .forEach(s => assert(back.includes(s), "翻面卡缺：" + s));
  page.studyReviewGrade("remember");
  const done = page.view.innerHTML;
  ["本轮复习完成", "共 1 张", "记得 1", "模糊 0", "忘了 0", "再复习一轮"]
    .forEach(s => assert(done.includes(s), "小结缺：" + s));
  assert.equal(E.dueReviewCards(Date.now()).length, 0);
  assert.equal(E.load().reviews[0].interval, 3, "记得后走统一阶梯 1→3");
});

t("页面接线：聚合/闪卡入口挂 window，所有动态文本走 esc，样式已就位", async () => {
  const src = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["showStudyReview", "studyReviewFlip", "studyReviewGrade", "studySettleHTML",
    "esc(c.question)", "esc(c.conclusion)", "esc(c.quote)", "esc(e.answer)", "study-shelf-link"]
    .forEach(s => assert(src.includes(s), "页面缺：" + s));
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  ["getTodaySlice", "studyRouteTaskGo", "studyRouteEnterClassroom"].forEach(s =>
    assert(router.includes(s), "路由缺：" + s));
  const css = fs.readFileSync(WWW + "/study.css", "utf8");
  [".study-today", ".study-today-due", ".study-review", ".study-review-q", ".study-review-acts", ".study-grade"]
    .forEach(s => assert(css.includes(s), "样式缺：" + s));
  const idx = fs.readFileSync(WWW + "/index.html", "utf8");
  /* PF-6：引擎+页面在 studyui 懒加载组（组内引擎先于页面） */
  const lazy4 = fs.readFileSync(WWW + "/rp/lazy.js", "utf8");
  assert(idx.indexOf('src="rp/study.js"') === -1 && idx.indexOf('src="js/app_study.js"') === -1
    && lazy4.indexOf('"rp/study.js"') > 0
    && lazy4.indexOf('"js/app_study.js"') > lazy4.indexOf('"rp/study.js"'));
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
