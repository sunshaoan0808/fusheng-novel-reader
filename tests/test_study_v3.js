/* 同修 v3 回归（2026-12-11）：教材导入 / 知识点抽取守卫 / 多课进度隔离 /
 * 旧 nd_study_v1 兼容迁移 / 大小守卫 / 删除课程 / 通用知识点地图 / 页面接线。
 * LLM 全部 mock，不触真实端点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function quotaStore(){
  const s = mkStore();
  return {
    getItem: s.getItem,
    setItem: (k, v) => {
      if(k === "nd_study_courses"){ const e = new Error("QuotaExceededError"); e.name = "QuotaExceededError"; throw e; }
      s.setItem(k, v);
    },
    removeItem: s.removeItem, clear: s.clear, key: s.key, get length(){ return s.length; }
  };
}
function reply(content){
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}
function mockFetch(handler){
  const calls = [];
  function f(url, opts){
    const body = JSON.parse(opts.body);
    calls.push({ url, opts, body });
    return Promise.resolve(handler(url, opts));
  }
  f.calls = calls;
  return f;
}
const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };

function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){} };
  ctx.localStorage = store;
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: vm.runInContext("ND_STUDY", ctx), V: vm.runInContext("ND_STUDY_SVG", ctx), store, ctx };
}

/* 页面段单独跑：只给书架/同修页需要的全局，验证真实 HTML 输出。 */
function loadPage(E, V, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}

const MATERIAL = [
  "# 第一章 变量",
  "",
  "实验里的变量分为自变量和因变量。自变量由研究者主动改变。",
  "",
  "# 第二章 对照",
  "",
  "对照组不接受处理。对照能排除其他解释。"
].join("\n");

const EXTRACT_ITEMS = [
  { title: "自变量", quote: "自变量由研究者主动改变。", conclusion: "研究者主动改变的量叫自变量。",
    question: "谁由研究者主动改变？", hints: ["看原文第二句。", "注意“主动改变”。", "它和因变量相对。"] },
  { title: "幻觉项", quote: "实验里的变量都会自动改变。", conclusion: "错误结论。",
    question: "错误提问？", hints: ["a", "b", "c"] },
  { title: "缺字段", quote: "实验里的变量分为自变量和因变量。", conclusion: "",
    question: "", hints: ["a", "b", "c"] }
];

function handlerWith(items){
  return (url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    if(p.indexOf("教材知识点抽取器") >= 0) return reply(JSON.stringify(items || EXTRACT_ITEMS));
    if(p.indexOf("你负责判定") >= 0) return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
    return reply("ok");
  };
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("导入：Markdown/空行分段、超长分块、单次大小守卫、写入 nd_study_courses", async () => {
  const store = mkStore();
  const { E } = loadEngine({ store, role: false });
  const r = E.importCourse({ title: "实验设计讲义", text: MATERIAL });
  assert.equal(r.ok, true);
  assert.equal(r.course.status, "raw");
  assert.equal(r.course.kps.length, 0, "导入只存教材，不生成假课");
  assert.equal(r.course.sections.length, 2, "两个 Markdown 标题各成一段");
  assert(r.course.sections[0].title.includes("第一章"));
  assert(r.course.sections[0].text.includes("自变量由研究者主动改变。"));

  const long = "甲".repeat(E.CHUNK_MAX * 2 + 123);
  const r2 = E.importCourse({ title: "长文", text: long });
  assert.equal(r2.ok, true);
  assert(r2.course.sections.length >= 3, "超长文本分块");
  r2.course.sections.forEach(s => assert(s.text.length <= E.CHUNK_MAX, "单块不超过 " + E.CHUNK_MAX + " 字"));

  const too = E.importCourse({ title: "超限", text: "乙".repeat(E.IMPORT_MAX_CHARS + 1) });
  assert.equal(too.ok, false);
  assert(too.error.includes("单次导入上限"));
  assert.equal(E.importCourse({ title: "", text: "正文" }).ok, false);
  assert.equal(E.importCourse({ title: "空", text: "   " }).ok, false);

  const stored = JSON.parse(store.getItem(E.COURSES_KEY));
  assert.equal(stored.length, 2, "只有成功的两门课入库");
});

t("分块：短块 + >4000 字长块同组时保持原文顺序，编号不重复", async () => {
  const { E } = loadEngine({ role: false });
  const short = "短块引言。";
  const long = "长".repeat(E.CHUNK_MAX * 2 + 123);
  const text = short + "\n\n" + long;
  const r = E.importCourse({ title: "同组长短块", text });
  assert.equal(r.ok, true, r.error || "");
  const secs = r.course.sections;
  assert.equal(secs[0].text, short, "短块必须排在最前，不能被长块挤到后面");
  assert.equal(secs.slice(1).map(x => x.text).join(""), long, "长块片段按原顺序拼回");
  assert.equal(secs[0].text + "\n\n" + secs.slice(1).map(x => x.text).join(""), text,
    "短块在前、长块片段在后，拼回去仍是原文顺序");
  assert.equal(secs.length, 4, "1 个短块 + 3 个长块片段");
  const titles = secs.map(x => x.title);
  assert.equal(new Set(titles).size, titles.length, "标题编号不重复");
  titles.forEach((t, i) => assert(t.includes("（" + (i + 1) + "/4）"), "编号顺序：" + t));
  secs.forEach((x, i) => assert.equal(x.id, "sec" + (i + 1)));
});

t("抽取上限：代码层只保留前 8 条，超出计入 dropped.limit", () => {
  const { E } = loadEngine({ role: false });
  const source = Array.from({ length: 10 }, (_, i) => "原文" + i + "。").join("");
  const items = Array.from({ length: 10 }, (_, i) => ({
    title: "点" + i, quote: "原文" + i + "。", conclusion: "结论" + i,
    question: "问" + i, hints: ["a", "b", "c"]
  }));
  const v = E.validateKnowledge(items, source);
  assert.equal(v.items.length, 8, "prompt 写 1~8，代码也必须守住");
  assert.equal(v.dropped.limit, 2, "超出的两条计入上限丢弃");
  assert.equal(v.dropped.kept, 8);
  assert.equal(v.items[7].title, "点7", "保留的是原文顺序前 8 条");
});

t("删课：同步清理该 lessonId 的每日活动，不再计入周统计", () => {
  const { E } = loadEngine({ role: false });
  const now = new Date(2026, 11, 11, 12).getTime();
  const imp = E.importCourse({ title: "待删课", text: "# 章\n\n原文一句。" });
  E.noteActivity(imp.course.id, 4, now);
  assert.equal(E.weekStats(now).steps, 4);
  const del = E.deleteCourse(imp.course.id);
  assert.equal(del.ok, true, del.error || "");
  assert.equal(E.weekStats(now).steps, 0, "删课后活动不再计入");
  const days = E.activity().days;
  assert(!Object.keys(days).some(d => days[d] && days[d][imp.course.id]), "活动记录已清");
});

t("存储守卫：写盘配额失败明确报错，不静默当成功", async () => {
  const { E } = loadEngine({ store: quotaStore(), role: false });
  const r = E.importCourse({ title: "存不下", text: "正文\n\n更多正文" });
  assert.equal(r.ok, false);
  assert(r.error.includes("保存失败"));
  assert.equal(E.lessons().length, 1, "失败后课程库仍只有内置课");
});

t("抽取：JSON 数组解析 + quote 逐字子串守卫 + 空字段丢弃并计数", async () => {
  const f = mockFetch(handlerWith());
  const { E } = loadEngine({ fetch: f });
  const imp = E.importCourse({ title: "实验设计讲义", text: MATERIAL });
  const id = imp.course.id;
  const r = await E.extractKnowledge(id, "sec1");
  assert.equal(r.ok, true);
  assert.equal(r.items.length, 1, "只保留引文能逐字对上的一项");
  assert.equal(r.dropped.quote, 1, "幻觉引文被丢弃并计数");
  assert.equal(r.dropped.fields, 1, "conclusion/question 为空被丢弃并计数");
  assert.equal(r.dropped.total, 3);
  assert.equal(r.items[0].quote, "自变量由研究者主动改变。");
  const prompt = f.calls[0].body.messages[0].content;
  ["只输出一个 JSON 数组", "quote 必须逐字摘", "逐字", "自变量由研究者主动改变。"]
    .forEach(s => assert(prompt.includes(s), "抽取 prompt 缺：" + s));
  assert.equal(JSON.stringify(f.calls[0].body).includes("sk-test-secret"), false, "Key 不进 body");

  const direct = E.validateKnowledge(EXTRACT_ITEMS, "实验里的变量分为自变量和因变量。自变量由研究者主动改变。");
  assert.equal(direct.items.length, 1);
  assert.equal(direct.dropped.quote, 1);
  assert.equal(direct.dropped.fields, 1);
  assert.equal(E.parseKnowledge("```json\n" + JSON.stringify([{ title: "x" }]) + "\n```").length, 1);
  assert.equal(E.parseKnowledge('{"items":[]}'), null, "只认数组，不认对象");
  assert.equal(E.parseKnowledge("不是 JSON"), null);
});

t("抽取范围：全文逐段调用并合并，章节选择只抽该段", async () => {
  const itemsBySource = {
    "第一章": [{ title: "自变量", quote: "自变量由研究者主动改变。", conclusion: "c1", question: "q1", hints: ["a", "b", "c"] }],
    "第二章": [{ title: "对照", quote: "对照组不接受处理。", conclusion: "c2", question: "q2", hints: ["a", "b", "c"] }]
  };
  const f = mockFetch((url, opts) => {
    const p = JSON.parse(opts.body).messages[0].content;
    const hit = Object.keys(itemsBySource).find(k => p.includes(k));
    return reply(JSON.stringify(hit ? itemsBySource[hit] : []));
  });
  const { E } = loadEngine({ fetch: f });
  const id = E.importCourse({ title: "实验设计讲义", text: MATERIAL }).course.id;
  const all = await E.extractKnowledge(id, "all");
  assert.equal(all.ok, true);
  assert.equal(f.calls.length, 2, "全文对两段各调一次");
  assert.equal(all.items.length, 2);
  assert.deepEqual(all.items.map(x => x.sourceTitle), ["第一章 变量", "第二章 对照"]);
  const one = await E.extractKnowledge(id, "sec2");
  assert.equal(one.ok, true);
  assert.equal(f.calls.length, 3, "选章节只多调一次");
  assert.equal(one.items[0].quote, "对照组不接受处理。");
});

t("成课结构：kps/steps 与内置课同构，引文出处、3 条提示、map 图示", async () => {
  const f = mockFetch(handlerWith());
  const { E, V } = loadEngine({ fetch: f });
  const id = E.importCourse({ title: "实验设计讲义", text: MATERIAL }).course.id;
  const r = await E.extractKnowledge(id, "sec1");
  const a = E.applyExtraction(id, r.items, { sectionId: "sec1", model: r.model, dropped: r.dropped });
  assert.equal(a.ok, true);
  const c = E.lessonById(id);
  assert.equal(c.status, "ready");
  assert.equal(c.kps.length, 1);
  const kp = c.kps[0];
  assert.equal(kp.quote, "自变量由研究者主动改变。");
  assert.equal(kp.quoteSource, "第一章 变量");
  assert.equal(kp.conclusion, "研究者主动改变的量叫自变量。");
  assert.equal(kp.hints.length, 3);
  assert.equal(kp.steps.length, 1);
  assert.equal(kp.steps[0].visual, "map");
  assert.equal(kp.steps[0].expect.type, "open");
  assert.equal(kp.steps[0].verify.expect.type, "open");
  assert(c.summary.includes("自变量"));
  assert.equal(E.lessonList().length, 2, "内置课 + 导入课");
  const prog = E.lessonProgress(id);
  assert.equal(prog.status, "ready");
  assert.equal(prog.kps, 1);
  assert.equal(prog.total, 1);

  const svg = V.mapSVG({ lesson: c, session: E.startLesson(id, 1000), now: 1000, animate: false });
  assert.equal((svg.match(/class="sv-map-node/g) || []).length, 1);
  assert(svg.includes("sv-map-asking"));
  assert(svg.includes("is-cur"));
  assert(svg.includes("sv-still"));
});

t("抽取失败与未配置：明确提示，不生成假课", async () => {
  const none = loadEngine({ role: false });
  const id1 = none.E.importCourse({ title: "未配置", text: MATERIAL }).course.id;
  const r1 = await none.E.extractKnowledge(id1, "all");
  assert.equal(r1.ok, false);
  assert.equal(r1.unconfigured, true);
  assert(r1.error.includes("还没设置对话模型"));
  assert.equal(none.E.lessonById(id1).kps.length, 0);

  const bad = loadEngine({ fetch: mockFetch(() => reply("抱歉，没有 JSON")) });
  const id2 = bad.E.importCourse({ title: "坏回复", text: MATERIAL }).course.id;
  const r2 = await bad.E.extractKnowledge(id2, "all");
  assert.equal(r2.ok, false);
  assert(r2.error.includes("没有生成课程") || r2.error.includes("未生成假课"));
  assert.equal(bad.E.lessonById(id2).status, "raw");

  const halluc = loadEngine({ fetch: mockFetch(() => reply(JSON.stringify([
    { title: "假", quote: "原文没有这一句", conclusion: "x", question: "y", hints: ["a", "b", "c"] }
  ]))) });
  const id3 = halluc.E.importCourse({ title: "全幻觉", text: MATERIAL }).course.id;
  const r3 = await halluc.E.extractKnowledge(id3, "sec1");
  assert.equal(r3.ok, false);
  assert(r3.error.includes("未生成假课"));
  assert.equal(r3.dropped.quote, 1);

  const down = loadEngine({ fetch: mockFetch(() => Promise.reject(new Error("down"))) });
  const id4 = down.E.importCourse({ title: "断网", text: MATERIAL }).course.id;
  const r4 = await down.E.extractKnowledge(id4, "sec1");
  assert.equal(r4.ok, false);
  assert(r4.error.includes("LLM 调用失败"));
});

t("旧进度兼容：nd_study_v1 无 lessonId 也读到并发新键，旧键原样保留", async () => {
  const store = mkStore();
  const legacy = {
    version: 1, startedAt: 1000, updatedAt: 1001, completedAt: 0,
    kpIndex: 1, stepIndex: 0, phase: "ask",
    kps: {
      kp1: { state: "derived", hints: 1, attempts: 2, explained: true, verified: true },
      kp2: { state: "asking", hints: 0, attempts: 0, explained: false, verified: false }
    },
    evidence: [{ id: "ev1", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "-4", verdict: "correct", mode: "self", ts: 1001 }],
    lastExplain: null, afterCard: null, reviews: []
  };
  const raw = JSON.stringify(legacy);
  store.setItem("nd_study_v1", raw);
  const { E } = loadEngine({ store, role: false });
  const s = E.load();
  assert(s, "旧 DOE 进度能读到");
  assert.equal(s.lessonId, "doe-interaction");
  assert.equal(s.kpIndex, 1, "进度不丢");
  assert.equal(s.kps.kp1.state, "derived");
  assert.equal(s.evidence.length, 1);
  assert.equal(s.evidence[0].answer, "-4");
  assert(store.getItem("nd_study_v2:doe-interaction"), "迁移写入新键");
  assert.equal(store.getItem("nd_study_v1"), raw, "旧键保留，不破坏原数据");
  assert.equal(E.currentLesson().id, "doe-interaction", "默认仍内置课");
});

t("多课进度隔离：DOE 与导入课各写各的键，互不覆盖", async () => {
  const store = mkStore();
  const f = mockFetch(handlerWith());
  const { E } = loadEngine({ store, fetch: f });
  const id = E.importCourse({ title: "实验设计讲义", text: MATERIAL }).course.id;
  const ex = await E.extractKnowledge(id, "sec1");
  assert.equal(E.applyExtraction(id, ex.items, { sectionId: "sec1", model: ex.model }).ok, true);

  E.setLesson("doe-interaction");
  E.start(1000);
  let r = await E.answer("-4", 1001);
  assert.equal(r.ok, true);

  E.setLesson(id);
  E.start(2000);
  r = await E.answer("研究者主动改变的量叫自变量。", 2001);
  assert.equal(r.ok, true);
  assert.equal(r.complete, true, "导入课只有一个知识点，答对即完成");

  E.setLesson("doe-interaction");
  const doe = E.load();
  assert.equal(doe.stepIndex, 1, "DOE 进度未被导入课覆盖");
  assert.equal(doe.evidence.length, 1);
  assert.equal(doe.completedAt, 0);

  E.setLesson(id);
  const imp = E.load();
  assert(imp.completedAt > 0);
  assert.equal(imp.evidence.length, 1);
  assert(store.getItem(E.KEY_PREFIX + "doe-interaction"));
  assert(store.getItem(E.KEY_PREFIX + id));
  assert.notEqual(store.getItem(E.KEY_PREFIX + "doe-interaction"), store.getItem(E.KEY_PREFIX + id));
  assert.equal(E.lessonProgress("doe-interaction").done, 1);
  assert.equal(E.lessonProgress(id).completed, true);
});

t("删除课程：课程库与进度一起删，内置课不可删，当前课回退内置", async () => {
  const store = mkStore();
  const { E } = loadEngine({ store, role: false });
  const id = E.importCourse({ title: "待删除", text: MATERIAL }).course.id;
  store.setItem(E.KEY_PREFIX + id, JSON.stringify({ lessonId: id }));
  E.setLesson(id);
  assert.equal(E.currentLesson().id, id);
  const r = E.deleteCourse(id);
  assert.equal(r.ok, true);
  assert.equal(E.lessonById(id), null);
  assert.equal(E.currentLesson().id, "doe-interaction");
  assert.equal(JSON.parse(store.getItem(E.COURSES_KEY)).length, 0);
  assert.equal(store.getItem(E.KEY_PREFIX + id), null, "该课进度键删除");
  const b = E.deleteCourse("doe-interaction");
  assert.equal(b.ok, false);
  assert(b.error.includes("不能删除"));
});

t("通用地图：节点按状态着色、连线表顺序、标题转义；DOE 两图不回归", async () => {
  const { V } = loadEngine({ role: false });
  const svg = V.mapSVG({
    lesson: { id: "imp", kps: [{ id: "kp1", title: "甲" }, { id: "kp2", title: "乙" }, { id: "kp3", title: "丙" }] },
    session: { kpIndex: 1, kps: { kp1: { state: "derived" }, kp2: { state: "stuck" }, kp3: { state: "new" } }, reviews: [] },
    now: 1000
  });
  assert.equal((svg.match(/class="sv-map-node/g) || []).length, 3);
  assert(svg.includes("sv-map-derived") && svg.includes("sv-map-stuck") && svg.includes("sv-map-new"));
  assert.equal((svg.match(/class="sv-map-edge/g) || []).length, 2, "3 节点 2 条顺序连线");
  assert.equal((svg.match(/sv-map-arrow/g) || []).length, 2);
  assert(svg.includes("is-cur"));
  const evil = V.mapSVG({ lesson: { kps: [{ id: "k", title: "<img onerror=alert(1)>" }] }, session: null });
  assert.equal(evil.includes("<img"), false, "节点标题转义");
  const evilState = V.mapSVG({
    lesson: { kps: [{ id: "k", title: "t" }] },
    session: { kpIndex: 0, kps: { k: { state: 'x" onload="alert(1)' } } }
  });
  assert.equal(evilState.includes("onload"), false, "未归一化 state 不得进入 class/data-*");
  assert(evilState.includes('data-state="new"'), "白名单外状态回退 new");
  assert(V.interactionSVG({}).includes("不平行 = 有交互"));
  assert.equal((V.dofSVG("interaction").match(/class="sv-cell/g) || []).length, 8);
});

t("页面接线：课程列表/导入表单/抽取预览/删除入口，所有动态文本转义", async () => {
  const store = mkStore();
  const { E, V } = loadEngine({ store, role: false });
  const course = E.importCourse({ title: "书架教材", text: MATERIAL }).course;
  const page = loadPage(E, V, store);

  const shelf = page.studyShelfCardHTML();
  assert.equal((shelf.match(/class="study-shelf-link"/g) || []).length, 1, "书架只有一条续学链接");
  assert(shelf.includes("DOE 交互作用") || shelf.includes("书架教材"), "链接带上下文课程名");
  assert(!shelf.includes("study-shelf-list"), "不再在书架逐课铺卡");
  assert(shelf.includes("openStudy('classroom'") || shelf.includes("studyRouteTaskGo"), "点击直达课堂/第一件事");

  E.setLesson(course.id);
  page.renderStudy();
  const rawUI = page.view.innerHTML;
  ["导入教材", "抽取知识点", "studyExtract", "讲义已导入", "删除"].forEach(s =>
    assert(rawUI.includes(s), "导入课页面缺：" + s));

  page.__studyUI.importing = true;
  page.renderStudy();
  const impUI = page.view.innerHTML;
  ["studyImportTitle", "studyImportText", "type=\"file\"", ".md,.txt", "studyImportSave"].forEach(s =>
    assert(impUI.includes(s), "导入表单缺：" + s));
  assert(impUI.includes('accept=".md,.txt,.epub,text/plain,text/markdown,application/epub+zip"'));
  assert(impUI.includes("value=\"\""), "标题输入转义");

  const applied = E.applyExtraction(course.id, [{
    title: "自变量", quote: "自变量由研究者主动改变。", conclusion: "研究者主动改变的量叫自变量。",
    question: "谁由研究者主动改变？", hints: ["看原文。", "注意主动改变。", "它和因变量相对。"]
  }], { sectionId: "sec1", model: "mock-chat" });
  assert.equal(applied.ok, true);
  page.__studyUI.importing = false;
  page.renderStudy();
  const readyUI = page.view.innerHTML;
  ["study-cite", "第一章 变量", "提交"].forEach(s => assert(readyUI.includes(s), "导入课学习页缺：" + s));
  assert(!readyUI.includes("sv-map"), "v14 弱进度：知识点地图默认收起");
  assert(!readyUI.includes("class=\"study-quote\""), "v14 引文卡不再单独占屏");
  page.studyToggleKpMap();
  const mapUI = page.view.innerHTML;
  ["sv-map", "节点颜色表示掌握状态", "class=\"study-kps\""]
    .forEach(s => assert(mapUI.includes(s), "展开后缺：" + s));
  page.studyOpenCite();
  const citeUI = page.view.innerHTML;
  ["study-cite-pop", "原文引文 · 第一章 变量", "自变量由研究者主动改变。", "出处：书架教材", "1/1"]
    .forEach(s => assert(citeUI.includes(s), "原文弹窗缺：" + s));
  page.studyCloseCite();
  assert(!page.view.innerHTML.includes("study-cite-pop"), "关闭后弹窗移除");

  const src = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["esc(it.quote)", "esc(it.conclusion)", "esc(e.quote)", "esc(e.label || e.source)", "esc(e.source || e.label)",
    "esc(__studyUI.importText)", "esc(__studyUI.importMsg)", "esc(__studyUI.extractMsg)",
    "jq(c.id)"]
    .forEach(s => assert(src.includes(s), "页面缺转义：" + s));
  const css = fs.readFileSync(WWW + "/study.css", "utf8");
  [".study-courses", ".study-import", ".study-preview", ".study-quote", ".sv-map-node", ".study-cite", ".study-kpbar"]
    .forEach(s => assert(css.includes(s), "样式缺：" + s));
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
