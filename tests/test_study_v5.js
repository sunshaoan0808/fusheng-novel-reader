/* 同修 v5 回归（2026-12-11）：原著章节共读成课 / 来源标注 / 原著路径 quote 逐字守卫 /
 * 无原著不挂入口 / 原著跳读按钮显隐 / 学习周报聚合与三档分布 / 导师寄语回退 / 空状态。
 * 原著由注入的 loader 提供（等价 RP_ORIG.ensure），LLM 全部 mock，不触真实端点。 */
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
  if(o.classics) ctx.ND_CLASSICS = o.classics;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  const E = vm.runInContext("ND_STUDY", ctx);
  if(o.original) E.setOriginalLoader(o.original);
  return { E, V: vm.runInContext("ND_STUDY_SVG", ctx), store, ctx };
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
function importedCourse(E, title, items){
  const imp = E.importCourse({ title: title || "甲课", text: "# 甲章\n\n原文一句。" });
  assert(imp.ok, "导入应成功");
  const ap = E.applyExtraction(imp.course.id, items || [{
    title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock-chat" });
  assert(ap.ok, "成课应成功：" + (ap.error || ""));
  return imp.course.id;
}

const BOOK = {
  title: "红楼梦",
  chapters: [
    { t: "第一回 黛玉进府", x: "林黛玉进了贾府，先见外祖母。\n\n她说话谨慎，处处留心。" },
    { t: "第二回 宝黛初见", x: "宝玉见黛玉，笑道：这个妹妹我曾见过的。" },
    { t: "第三回 长章", x: "甲".repeat(9000) }
  ]
};
const VALID_ITEM = {
  title: "处处留心", quote: "她说话谨慎，处处留心。", conclusion: "黛玉初进贾府时谨慎观察。",
  question: "黛玉进贾府时怎样说话？", hints: ["看第二句。", "注意“谨慎”。", "她处处留心。"]
};
function extractHandler(items){
  return (url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.indexOf("教材知识点抽取器") >= 0) return reply(JSON.stringify(items || [VALID_ITEM]));
    if(p.indexOf("学习周报寄语") >= 0) return reply("这一周你走得很稳，下周把卡点先捋顺。");
    return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
  };
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("共读成课：选章 → 取原文 → v3 抽取 → 成课，课程标来源书/章且不复制整章原文", async () => {
  const f = mockFetch(extractHandler());
  const store = mkStore();
  const env = loadEngine({ store, fetch: f, original: () => BOOK,
    classics: { list: () => [{ pkgId: "honglou", name: "林黛玉", novel: "红楼梦" }],
      buildPersonaText: () => "身份：绛珠仙子；说话方式：敏感细腻。", persona: () => null } });
  const E = env.E;

  const list = await E.originalChapters("book-1");
  assert.equal(list.ok, true);
  assert.equal(list.bookTitle, "红楼梦");
  assert.equal(list.chapters.length, 3);
  assert.equal(list.chapters[0].title, "第一回 黛玉进府");
  assert.equal(list.chapters[0].chars, BOOK.chapters[0].x.length);

  const begin = await E.beginOriginalChapter("book-1", 0, { bookTitle: "红楼梦" });
  assert.equal(begin.ok, true, begin.error || "");
  const course = begin.course;
  assert.equal(course.sourceType, "original");
  assert.deepEqual(course.origin, {
    bookId: "book-1", bookTitle: "红楼梦", chapterIndex: 0,
    chapterTitle: "第一回 黛玉进府", charCount: BOOK.chapters[0].x.length,
    chunks: 1, chunkMax: E.CHUNK_MAX
  });
  assert(course.title.includes("《红楼梦》") && course.title.includes("第一回"));
  assert.equal(course.tutor, "林黛玉", "默认该书经典收录角色");
  assert.equal(course.sections.length, 0, "原著课不把整章正文另存进课程库");

  const ext = await E.extractKnowledge(course.id, "all");
  assert.equal(ext.ok, true, ext.error || "");
  assert.equal(ext.items.length, 1);
  assert.equal(ext.items[0].quote, VALID_ITEM.quote);
  const ap = E.applyExtraction(course.id, ext.items, { sectionId: "all", model: ext.model, dropped: ext.dropped });
  assert.equal(ap.ok, true, ap.error || "");

  const L = E.lessonById(course.id);
  assert.equal(L.status, "ready");
  assert.equal(L.sections.length, 0, "抽取后课程库仍不存整章原文");
  assert.equal(L.kps.length, 1);
  const kp = L.kps[0];
  assert.equal(kp.quoteSource, "《红楼梦》第一回 黛玉进府");
  assert.equal(kp.quoteBook, "红楼梦");
  assert.equal(kp.quoteChapter, "第一回 黛玉进府");
  assert.equal(kp.origin.bookId, "book-1");
  assert.equal(kp.origin.chapterIndex, 0);
  assert.equal(kp.steps[0].visual, "map", "共读课用 v3 通用知识点地图");
  assert.equal(kp.steps[0].expect.type, "open");
  assert.equal(L.summary.includes("谨慎"), true);

  const stored = store.getItem(E.COURSES_KEY);
  assert(!stored.includes("林黛玉进了贾府，先见外祖母。"), "整章正文不得复制进课程库");
  assert(stored.includes(VALID_ITEM.quote), "逐字引文本身应保留在知识点里");

  const prog = E.lessonProgress(course.id);
  assert.equal(prog.sourceType, "original");
  assert.equal(prog.origin.bookId, "book-1");
  const persona = E.tutorPersonaFor(L);
  assert.equal(persona.name, "林黛玉");
  assert.equal(persona.source, "classic");
  const svg = env.V.mapSVG({ lesson: L, session: E.startLesson(course.id, 1000), now: 1000, animate: false });
  assert((svg.match(/class="sv-map-node/g) || []).length === 1);
  assert(svg.includes("sv-map-asking"));
  assert(svg.includes("sv-still"));
});

t("原著长章：沿用 v3 分块口径（单块 ≤ CHUNK_MAX）并在章节信息里明示块数", async () => {
  const env = loadEngine({ role: false, original: () => BOOK });
  const begin = await env.E.beginOriginalChapter("book-1", 2, { bookTitle: "红楼梦" });
  assert.equal(begin.ok, true, begin.error || "");
  assert(begin.chapter.chunks >= 3, "9000 字应被拆成多块");
  assert.equal(begin.chapter.chunked, true);
  assert.equal(begin.course.origin.chunks, begin.chapter.chunks);
  assert.equal(begin.course.origin.chunkMax, env.E.CHUNK_MAX);
  assert(begin.course.origin.charCount > env.E.CHUNK_MAX);
});

t("quote 守卫在原著路径生效：幻觉引文被丢弃并计数，成课二次守卫同样拦截", async () => {
  const bad = { title: "幻觉", quote: "她说话谨慎，逢人便笑。", conclusion: "错", question: "错问", hints: ["a", "b", "c"] };
  const f = mockFetch(extractHandler([VALID_ITEM, bad]));
  const env = loadEngine({ fetch: f, original: () => BOOK });
  const E = env.E;
  const begin = await E.beginOriginalChapter("book-1", 0, { bookTitle: "红楼梦" });
  const ext = await E.extractKnowledge(begin.course.id, "all");
  assert.equal(ext.ok, true);
  assert.equal(ext.items.length, 1, "只有逐字命中的一项留下");
  assert.equal(ext.dropped.quote, 1, "幻觉引文被丢弃并计数");
  assert.equal(ext.items[0].quote, VALID_ITEM.quote);
  const prompt = f.calls[0].prompt;
  assert(prompt.includes("quote 必须逐字摘"));
  assert(prompt.includes("她说话谨慎，处处留心。"), "抽取 prompt 里是本章原文");
  assert.equal(JSON.stringify(f.calls[0].body).includes("sk-test-secret"), false);

  const ap = E.applyExtraction(begin.course.id, [bad], { sectionId: "all" });
  assert.equal(ap.ok, false, "确认成课前会再做一次逐字守卫");
  assert.equal(ap.dropped.quote, 1);
  assert.equal(E.lessonById(begin.course.id).status, "raw", "没有通过守卫就不成课");

  const allBad = loadEngine({ fetch: mockFetch(extractHandler([bad])), original: () => BOOK });
  const b2 = await allBad.E.beginOriginalChapter("book-1", 0, { bookTitle: "红楼梦" });
  const e2 = await allBad.E.extractKnowledge(b2.course.id, "all");
  assert.equal(e2.ok, false);
  assert(e2.error.includes("逐字校验"));
  assert.equal(allBad.E.lessonById(b2.course.id).status, "raw");
});

t("无原著：书架不挂共读入口、共读读取明确失败；有原著才渲染入口", async () => {
  const env = loadEngine({ role: false, original: () => null });
  const page = loadPage(env.E, env.V, env.store);
  assert.equal(page.studyCoreadEntryHTML(null), "", "没有原著时不渲染入口");
  assert.equal(page.studyCoreadEntryHTML({ bookId: "", title: "无主" }), "");
  const html = page.studyCoreadEntryHTML({ bookId: "up_1", title: "红楼梦" });
  assert(html.includes("showStudyCoRead"));
  assert(html.includes("共读"));
  assert(html.includes("up_1"));
  const xss = page.studyCoreadEntryHTML({ bookId: "b'1", title: "<img onerror=alert(1)>" });
  assert(xss.includes("&lt;img"), "书目名转义");
  assert(!xss.includes("<img onerror"), "不允许未转义 HTML");

  const r = await env.E.originalChapters("none");
  assert.equal(r.ok, false);
  assert(r.error.includes("没有可读的原著"));

  const shelf = fs.readFileSync(WWW + "/js/app_shelf.js", "utf8");
  assert(shelf.includes("availFor(r.run_id, r.novel)"));
  assert(shelf.includes("studyCoreadEntryHTML(_av)"));
  const uploader = fs.readFileSync(WWW + "/js/app_reader.js", "utf8");
  assert(uploader.includes("showStudyCoRead"), "上传书卡也有共读入口");
});

t("共读页章节标题 XSS 负例：标题含 img onerror 时只输出转义文本", async () => {
  const env = loadEngine({ role: false, original: () => BOOK });
  const page = loadPage(env.E, env.V, env.store);
  page.__studyCoReadUI.active = true;
  page.__studyCoReadUI.chapter = { title: '<img src=x onerror="alert(1)">', chars: 12, chunks: 1 };
  page.__studyCoReadUI.chapters = [];
  page.renderStudyCoRead();
  const html = page.view.innerHTML;
  assert(html.includes("&lt;img src=x onerror="), "标题应转义后展示");
  assert(!html.includes("<img src=x onerror="), "不得输出原样标签");
});

t("陪读：引文卡标《书名》第X章；原著跳读按钮在 reader 不可用时隐藏、可用时跳对章节", async () => {
  const env = loadEngine({ fetch: mockFetch(extractHandler()), original: () => BOOK });
  const E = env.E;
  const begin = await E.beginOriginalChapter("book-1", 1, { bookTitle: "红楼梦" });
  // 本章原文是宝黛初见，抽取器返回的固定引文不在本章，换成逐字项。
  const item = {
    title: "似曾相识", quote: "宝玉见黛玉，笑道：这个妹妹我曾见过的。",
    conclusion: "宝玉初见黛玉便觉得眼熟。", question: "宝玉初见黛玉说了什么？", hints: ["看原文。", "他在笑。", "似曾相识。"]
  };
  const ap = E.applyExtraction(begin.course.id, [item], { sectionId: "all" });
  assert.equal(ap.ok, true, ap.error || "");
  E.startLesson(begin.course.id, 1000);
  const page = loadPage(E, env.V, env.store);
  const quote = page.studyQuoteHTML(E.resume());
  assert(quote.includes("《红楼梦》第二回 宝黛初见"));
  assert(quote.includes("出处："));

  const noReader = page.studyOriginHTML(E.lessonById(begin.course.id));
  assert(!noReader.includes("回到原著本章"), "reader 不在环境里时隐藏跳转按钮");
  assert(noReader.includes("共读 ·"));
  let called = null;
  page.openReader = (bookId, back, chapter) => { called = { bookId, back, chapter }; };
  const withReader = page.studyOriginHTML(E.lessonById(begin.course.id));
  assert(withReader.includes("回到原著本章"), "reader 可用时显示跳转按钮");
  page.studyOpenOrigin();
  assert.deepEqual({ bookId: called.bookId, chapter: called.chapter }, { bookId: "book-1", chapter: 1 });
  assert.equal(typeof called.back, "function");

  const reader = fs.readFileSync(WWW + "/js/app_reader.js", "utf8");
  assert(reader.includes("wantCh"), "reader 入口支持指定章节");
  assert(reader.includes("fromChapter ? 0 :"));
});

t("周报聚合：学习天数/完成课程/掌握待复习/闪卡三档/卡住点 Top 全部来自真实夹具", async () => {
  const env = loadEngine({ role: false });
  const E = env.E;
  const now = new Date(2026, 11, 11, 12).getTime(); /* 周五 */
  const mon = new Date(2026, 11, 7, 12).getTime();
  const tue = new Date(2026, 11, 8, 12).getTime();
  const prevSun = new Date(2026, 11, 6, 12).getTime();
  E.noteActivity("doe-interaction", 2, mon);
  const imp = E.importCourse({ title: "甲课", text: "# 甲章\n\n原文一句。\n\n原文二句。" });
  assert(imp.ok);
  const id = imp.course.id;
  const ap = E.applyExtraction(id, [
    { title: "甲一", quote: "原文一句。", conclusion: "结论一", question: "问一", hints: ["a", "b", "c"] },
    { title: "甲二", quote: "原文二句。", conclusion: "结论二", question: "问二", hints: ["d", "e", "f"] }
  ], { sectionId: "all", model: "mock-chat" });
  assert(ap.ok, ap.error || "");
  E.noteActivity(id, 1, tue);
  E.noteActivity(id, 9, prevSun);

  const s = E.startLesson(id, now - 10000);
  s.completedAt = now - 3600000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.kps.kp2.state = "review";
  s.reviews = [
    { id: "r1", kpId: "kp1", kpTitle: "甲一", interval: 2, due: now + DAY, status: "pending", lastGrade: "remember", lastReviewAt: now - 1000 },
    { id: "r2", kpId: "kp2", kpTitle: "甲二", interval: 1, due: now + DAY, status: "pending", lastGrade: "forgot", lastReviewAt: now - 2000 },
    { id: "r3", kpId: "kp1", kpTitle: "甲一", interval: 3, due: now + 3 * DAY, status: "pending", lastGrade: "fuzzy", lastReviewAt: prevSun }
  ];
  s.evidence = [
    { kpId: "kp1", verdict: "wrong", ts: now - 100, answer: "x" },
    { kpId: "kp1", verdict: "partial", ts: now - 200, answer: "y" },
    { kpId: "kp2", verdict: "wrong", ts: now - 300, answer: "z" },
    { kpId: "kp1", verdict: "wrong", ts: prevSun, answer: "旧" },
    { kpId: "kp1", verdict: "correct", ts: now - 50, answer: "ok" },
    { kpId: "kp1", stepId: "kp1s1", answer: "独立答对", verdict: "correct", mode: "self", independent: true, hintLevel: 0, wasExplained: false, ts: prevSun },
    { kpId: "kp1", stepId: "review", answer: "隔日复习", verdict: "correct", mode: "review", independent: true, ts: now - 40 }
  ];
  E.save(s);

  const rep = E.weeklyReport(now);
  assert.equal(rep.since, new Date(2026, 11, 7, 0, 0, 0, 0).getTime(), "周口径本地周一");
  assert.equal(rep.days, 2, "本周一/二有活动，上周日不计");
  assert.equal(rep.steps, 3);
  assert.equal(rep.completed.length, 1);
  assert.equal(rep.completed[0].id, id);
  assert.equal(rep.completed[0].title, "甲课");
  assert.equal(rep.mastered, 1, "kp1 已推导");
  assert.equal(rep.review, 1, "kp2 待复习");
  assert.deepEqual(rep.flashcards, { total: 2, remember: 1, fuzzy: 0, forgot: 1 }, "本周两张、三档分布");
  assert.equal(rep.stuck.length, 2);
  assert.equal(rep.stuck[0].kpId, "kp1");
  assert.equal(rep.stuck[0].count, 2, "按知识点聚合本周错误");
  assert.equal(rep.stuck[1].kpId, "kp2");
  assert.equal(rep.stuck[1].count, 1);
  assert.equal(rep.hasData, true);
  assert(rep.stuck.every(x => x.title), "卡点带知识点标题");

  const tpl = E.weeklyTemplate(rep);
  ["同修了 2 天", "完成 1 门课", "累计掌握 1 个知识点", "1 个待复习", "复习闪卡 2 张", "甲一"].forEach(x =>
    assert(tpl.includes(x), "模板缺：" + x));
});

t("周报：本周零活动但历史有掌握点 → 空状态，不触发 LLM 寄语", async () => {
  const f = mockFetch(() => reply("不应调用"));
  const env = loadEngine({ fetch: f });
  const E = env.E;
  const now = new Date(2026, 11, 11, 12).getTime();
  const id = importedCourse(E, "旧课");
  const s = E.startLesson(id, now - 30 * DAY);
  s.completedAt = now - 30 * DAY;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.reviews = [{ id: "old", kpId: "kp1", kpTitle: "甲", interval: 30,
    due: now + DAY, status: "pending", lastGrade: "remember", lastReviewAt: now - 30 * DAY }];
  s.evidence = [];
  E.save(s);

  const rep = E.weeklyReport(now);
  assert.equal(rep.mastered, 0, "历史 derived 缺独立/隔日证据，不再冒充掌握");
  assert.equal(rep.review, 0);
  assert.equal(rep.hasData, false, "历史掌握点不算本周数据");
  const note = await E.weeklyNote(rep);
  assert.equal(note.source, "template");
  assert.equal(note.empty, true);
  assert(note.text.includes("本周还没有同修记录"));
  assert.equal(f.calls.length, 0, "空周不请求 LLM 寄语");
});

t("导师寄语：未配置/调用失败/空回复回退模板，成功用 LLM 正文；prompt 含真实数字与铁律", async () => {
  const rep = {
    hasData: true, days: 3, completed: [{ title: "甲课" }], mastered: 2, review: 1,
    flashcards: { total: 4, remember: 2, fuzzy: 1, forgot: 1 },
    stuck: [{ title: "甲一", count: 2 }, { title: "甲二", count: 1 }]
  };
  const none = loadEngine({ role: false });
  const tpl = await none.E.weeklyNote(rep);
  assert.equal(tpl.source, "template");
  assert(tpl.text.includes("同修了 3 天"));
  assert(tpl.text.includes("复习闪卡 4 张（记得 2 / 模糊 1 / 忘了 1）"));
  assert.equal(none.ctx.fetch, undefined, "未配置不发请求");

  const fail = mockFetch(() => Promise.reject(new Error("down")));
  const bad = loadEngine({ fetch: fail });
  const fb = await bad.E.weeklyNote(rep);
  assert.equal(fb.source, "template");
  assert.equal(fb.fallback, true);
  assert(fb.text.includes("同修了 3 天"));

  const empty = mockFetch(() => reply(""));
  const envEmpty = loadEngine({ fetch: empty });
  const ge = await envEmpty.E.weeklyNote(rep);
  assert.equal(ge.source, "template");
  assert.equal(ge.fallback, true);

  const ok = mockFetch(() => reply("这一周你走了 3 天，先捋顺甲一，再开新章。"));
  const env = loadEngine({ fetch: ok });
  const r = await env.E.weeklyNote(rep);
  assert.equal(r.source, "llm");
  assert.equal(r.text, "这一周你走了 3 天，先捋顺甲一，再开新章。");
  const prompt = ok.calls[0].prompt;
  ["学习周报寄语", "学习天数】3", "完成课程】甲课", "累计掌握知识点】2", "复习闪卡】4 张",
    "甲一（2 次）", "不得编造"].forEach(x => assert(prompt.includes(x), "prompt 缺：" + x));
  assert.equal(JSON.stringify(ok.calls[0].body).includes("sk-test-secret"), false);
});

t("周报页：空状态不编造；有数据时数字/三档/Top 上屏，动态文本转义，入口已接", async () => {
  const env = loadEngine({ role: false });
  const page = loadPage(env.E, env.V, env.store);
  const now = Date.now();
  page.showStudyWeekly();
  for(let i = 0; i < 6; i++) await Promise.resolve();
  const emptyHtml = page.view.innerHTML;
  ["本周学习周报", "学习天数", "完成课程（0）", "本周还没有同修记录",
    "本周还没有完成整门课", "本周没有复习闪卡记录", "本周没有记下卡住点"].forEach(x =>
    assert(emptyHtml.includes(x), "空周报缺：" + x));

  const E = env.E;
  const id = importedCourse(E, "<img onerror=alert(1)>甲课", [{
    title: "<b>甲一</b>", quote: "原文一句。", conclusion: "结论", question: "问", hints: ["a", "b", "c"]
  }]);
  E.noteActivity(id, 3, now);
  const s = E.startLesson(id, now - 10000);
  s.completedAt = now - 1000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.reviews = [{ id: "r1", kpId: "kp1", kpTitle: "<b>甲一</b>", interval: 2, due: now + DAY,
    status: "pending", lastGrade: "remember", lastReviewAt: now - 500 }];
  s.evidence = [{ kpId: "kp1", verdict: "wrong", ts: now - 600, answer: "卡住" }];
  E.save(s);
  page.showStudyWeekly();
  for(let i = 0; i < 6; i++) await Promise.resolve();
  const html = page.view.innerHTML;
  ["学习周报", "本周复习 1 张", "记得 1", "模糊 0", "忘了 0", "卡住点 Top", "导师寄语"]
    .forEach(x => assert(html.includes(x), "有数据周报缺：" + x));
  assert(!html.includes("本周还没有同修记录"), "有数据时不显示空状态");
  assert(html.includes("&lt;img onerror=alert(1)&gt;甲课"), "课程名转义");
  assert(!html.includes("<img onerror"), "不允许未转义 HTML");

  const studySrc = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["showStudyWeekly", "ND_STUDY.weeklyReport", "ND_STUDY.weeklyNote", "weeklyTemplate", "esc(x.title)", "原著课"]
    .forEach(x => assert(studySrc.includes(x), "页面缺：" + x));
  const shelf = fs.readFileSync(WWW + "/js/app_shelf.js", "utf8");
  assert(shelf.includes("studyShelfCardHTML()"));
  const css = fs.readFileSync(WWW + "/study.css", "utf8");
  [".bw-coread", ".study-coread", ".study-chapter", ".study-origin", ".study-weekly", ".study-week-stat"]
    .forEach(x => assert(css.includes(x), "样式缺：" + x));
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
