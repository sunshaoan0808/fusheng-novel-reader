/* 同修 v14 回归（2026-12-11）：引用胶囊 + 追问五段式 prompt + 课堂弱进度 + 气泡旁白。
 * 覆盖：气泡内嵌胶囊与原文弹窗上下条、无引文不占位、转义；
 * 主讲/判分 prompt 的五段式约束句、脚本台词不受影响；
 * 精力格默认收起/展开/常显持久化、DOE 两张 SVG 不受影响；
 * 旁白标记解析与无标记原样回退。LLM 全部 mock，不触真实端点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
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
    return Promise.resolve(handler(body.messages[0].content, body));
  }
  f.calls = calls;
  return f;
}
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: ctx.ND_STUDY, V: ctx.ND_STUDY_SVG, store, ctx };
}
function loadPage(E, V, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, esc,
    jq: s => String(s).replace(/'/g, "\\'"), icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null,
    RP_HB: { getCfg: () => ({}), saveCfg(){} } };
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
const ITEMS = [
  { title: "自变量", quote: "自变量由研究者主动改变。", conclusion: "研究者主动改变的量叫自变量。",
    question: "谁由研究者主动改变？", hints: ["看原文第二句。", "注意主动改变。", "它和因变量相对。"] },
  { title: "对照组", quote: "对照组不接受处理。", conclusion: "不接受处理的一组叫对照组。",
    question: "哪一组不接受处理？", hints: ["看第二章。", "对照组三个字。", "它用来排除其他解释。"] }
];
function seedImported(E, items, material){
  const course = E.importCourse({ title: "书架教材", text: material || MATERIAL }).course;
  const ap = E.applyExtraction(course.id, items || ITEMS, { sectionId: "all", model: "mock-chat" });
  assert.equal(ap.ok, true, ap.error || "");
  const s = E.startLesson(course.id, NOW);
  assert(s, "导入课应能开课");
  return course;
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };
const NOW = new Date(2026, 11, 11, 12).getTime();

t("引用胶囊：导师气泡内嵌、无引文不占位；弹窗含全文出处并支持上下条", async () => {
  const env = loadEngine({ role: false });
  seedImported(env.E);
  const page = loadPage(env.E, env.V, env.store);
  page.renderStudy();
  const ui = page.view.innerHTML;
  assert.equal((ui.match(/class="study-cite"/g) || []).length, 1, "当前气泡只挂一个胶囊");
  assert(ui.includes("第一章 变量"), "胶囊标章节");
  assert(!ui.includes('class="study-quote"'), "引文卡降级进弹窗，不再单独占屏");

  page.studyOpenCite();
  let pop = page.view.innerHTML;
  ["study-cite-pop", "原文引文 · 第一章 变量", "「自变量由研究者主动改变。」", "出处：书架教材", "1/2"]
    .forEach(s => assert(pop.includes(s), "弹窗缺：" + s));
  page.studyCiteStep(1);
  pop = page.view.innerHTML;
  ["对照组不接受处理。", "第二章 对照", "2/2"].forEach(s => assert(pop.includes(s), "下一条缺：" + s));
  page.studyCiteStep(1);
  assert(page.view.innerHTML.includes("2/2"), "末条不越界");
  page.studyCiteStep(-1);
  assert(page.view.innerHTML.includes("1/2"), "可回上一条");
  page.studyCloseCite();
  assert(!page.view.innerHTML.includes("study-cite-pop"), "关闭后弹窗移除");

  /* 当前课点没有引文时，即使别的课点有，也不许借用别条胶囊。 */
  const raw = JSON.parse(env.store.getItem("nd_study_courses"));
  const cur = raw.filter(c => c.id === env.E.currentLesson().id)[0];
  cur.kps[1].quote = "";
  env.store.setItem("nd_study_courses", JSON.stringify(raw));
  const s2 = env.E.load(); s2.kpIndex = 1; env.E.save(s2);
  page.renderStudy();
  assert(!page.view.innerHTML.includes("study-cite"), "当前课点无引文不借用别条");

  const doe = loadEngine({ role: false });
  doe.E.startLesson("doe-interaction", NOW);
  const doePage = loadPage(doe.E, doe.V, doe.store);
  doePage.renderStudy();
  assert(!doePage.view.innerHTML.includes("study-cite"), "无逐字引文时不渲染胶囊、不占位");
});

t("引用胶囊：恶意引文/标题进弹窗与精力格前统一转义", async () => {
  const evilQuote = "<script>alert(1)</script>";
  const material = "# 第一章 变量\n\n" + evilQuote + " 是原文。";
  const item = { title: '<img src=x onerror="alert(1)">', quote: evilQuote,
    conclusion: "结论", question: "问题？", hints: ["a", "b", "c"] };
  const env = loadEngine({ role: false });
  seedImported(env.E, [item], material);
  const page = loadPage(env.E, env.V, env.store);
  page.renderStudy();
  const collapsed = page.view.innerHTML;
  assert(!collapsed.includes("<img src=x"), "精力格 title 不得注入标签");
  assert(!collapsed.includes("<script>alert(1)</script>"), "气泡正文不得注入脚本");
  page.studyToggleKpMap();
  assert(!page.view.innerHTML.includes("<img src=x"), "展开地图不得注入标签");
  page.studyOpenCite();
  const pop = page.view.innerHTML;
  assert(!pop.includes("<script>alert(1)</script>"), "弹窗引文必须转义");
  assert(pop.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "弹窗保留转义后的引文");
});

t("追问五段式：主讲/判分 prompt 锁关键约束句；脚本台词不受影响", async () => {
  const { E } = loadEngine({ role: false });
  E.start(NOW);
  const seq = "设问 → 让学生自推翻 → 命名推理方法 → 迁移新例 → 留悬念";
  const tutor = E.buildTutorPrompt(E.load(), {});
  [seq, "不得跳段或一次问完", "自推翻", "命名推理方法", "迁移新例", "留悬念", "*动作*"]
    .forEach(s => assert(tutor.includes(s), "主讲 prompt 缺：" + s));
  assert(!tutor.includes("不要引号、旁白"), "允许约定旁白标记后不得再禁止旁白");
  const judge = E.buildJudgePrompt(E.load(), "我的答案");
  [seq, "判分只对当前段负责，不得跳段", "留悬念段不判分", "不得提前揭晓"]
    .forEach(s => assert(judge.includes(s), "判分 prompt 缺：" + s));
  assert(!tutor.includes("五段式追问（判分口径"), "主讲不串判分口令");

  const r = await E.tutorLine(E.load(), undefined, { mode: "script" });
  assert.equal(r.source, "script");
  assert(r.text.includes("第 1 课点"), "脚本台词仍走原脚本");
  assert(!r.text.includes("五段式"), "脚本台词不被 prompt 规则污染");
  assert.equal(E.currentPrompt(E.load()), r.text.replace(/^第 1 课点 · [^。]+。你先自己推，我不替你说答案：/, ""), "脚本台词保持原问题");
});

t("弱进度：默认一行精力格，点击展开完整地图，常显开关跨页保持", async () => {
  const env = loadEngine({ role: false });
  env.E.startLesson("doe-interaction", NOW);
  const page = loadPage(env.E, env.V, env.store);
  page.renderStudy();
  const folded = page.view.innerHTML;
  assert(folded.includes("study-kpmin"), "有一行精力格");
  assert.equal((folded.match(/class="study-cell/g) || []).length, 3, "精力格按知识点数量");
  assert(folded.includes("第 1/3 课点"), "有课点步数暗示");
  assert(!folded.includes('class="study-kps"'), "完整地图默认收起");
  assert(folded.includes("sv-line"), "DOE 交互图不受弱进度影响，仍常显");
  assert(!folded.includes("sv-map"), "收起态不渲染知识点地图");

  page.studyToggleKpMap();
  const open = page.view.innerHTML;
  assert(open.includes('class="study-kps"'), "点击展开完整地图");
  assert(open.includes("主效应 vs 交互") && open.includes("L9 自由度"), "展开后列出全部知识点");
  assert(open.includes("收起"), "展开态可再收起");

  page.studyToggleKpAlways();
  assert.equal(env.store.getItem("nd_study_kpmap_always"), "1", "常显写 localStorage");
  assert(page.view.innerHTML.includes("常显开"), "开关状态可见");
  const page2 = loadPage(env.E, env.V, env.store);
  page2.renderStudy();
  assert(page2.view.innerHTML.includes('class="study-kps"'), "常显跨页面/跨课保持展开");
  page2.studyToggleKpAlways();
  assert.equal(env.store.getItem("nd_study_kpmap_always"), null, "可恢复默认弱进度");
  assert(!page2.view.innerHTML.includes('class="study-kps"'), "恢复后重新收起");
});

t("弱进度：DOE 自由度图仍常显；导入课的知识点地图随开关展开", async () => {
  const env = loadEngine({ role: false });
  env.E.startLesson("doe-interaction", NOW);
  const s = env.E.load();
  s.kpIndex = 2; s.stepIndex = 0; s.phase = "ask";
  env.E.save(s);
  const page = loadPage(env.E, env.V, env.store);
  page.renderStudy();
  const dof = page.view.innerHTML;
  assert.equal((dof.match(/class="sv-cell/g) || []).length, 8, "DOE 自由度图 8 格仍常显");
  assert(!dof.includes('class="study-kps"'), "弱进度收起不影响 DOE 图示");

  const imp = loadEngine({ role: false });
  seedImported(imp.E);
  const impPage = loadPage(imp.E, imp.V, imp.store);
  impPage.renderStudy();
  assert(!impPage.view.innerHTML.includes("sv-map"), "导入课地图默认收起");
  impPage.studyToggleKpMap();
  assert(impPage.view.innerHTML.includes("sv-map"), "展开后渲染完整地图");
  assert(impPage.view.innerHTML.includes("节点颜色表示掌握状态"), "展开后恢复地图说明");
});

t("气泡旁白：*动作* 标记拆分斜体行与正文；无标记原样回退并转义", async () => {
  const env = loadEngine();
  env.E.startLesson("doe-interaction", NOW);
  const p = env.E.parseSpeech("*放下茶盏*\n先说说，B 低时 A 升一档变多少？");
  assert.equal(p.narration, "放下茶盏");
  assert.equal(p.text, "先说说，B 低时 A 升一档变多少？");
  assert.deepEqual(env.E.parseSpeech("先说结论。"), { narration: "", text: "先说结论。" }, "无标记原样");
  assert.deepEqual(env.E.parseSpeech("**重点**先看这里"), { narration: "", text: "**重点**先看这里" }, "加粗不当旁白");
  assert.equal(env.E.parseSpeech("*只有旁白*").narration, "", "没有正文不拆，避免吞台词");

  const page = loadPage(env.E, env.V, env.store);
  const step = env.E.currentStep(env.E.load());
  page.__studyUI.tutorKey = step.id + ":" + env.E.load().phase;
  page.__studyUI.tutorText = "*压低声音*\n先说结论。";
  page.renderStudy();
  const html = page.view.innerHTML;
  assert(html.includes('<div class="study-narr"><em>压低声音</em></div>'), "旁白独立斜体行");
  assert(html.includes('<div class="study-q"') && html.includes("先说结论。"), "正文与旁白分离");
  assert(!html.includes("*压低声音*"), "标记不残留");

  page.__studyUI.tutorText = "*<img src=x onerror=1>*\n再说一句。";
  page.renderStudy();
  assert(!page.view.innerHTML.includes("<img src=x"), "旁白必须转义");
  assert(page.view.innerHTML.includes("&lt;img src=x onerror=1&gt;"), "保留转义后的旁白");

  page.__studyUI.tutorText = "没有标记的台词。";
  page.renderStudy();
  const plain = page.view.innerHTML;
  assert(!plain.includes("study-narr"), "无标记不渲染旁白行");
  assert(plain.includes("没有标记的台词。"), "无标记原样显示正文");
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
