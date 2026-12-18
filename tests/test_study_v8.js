/* 同修 v8 回归（2026-12-11）：学习者画像。
 * 覆盖：跨课聚合数字夹具 / 样本不足不生成结论 / 主讲与判分 prompt 阈值注入 /
 * 用户原话不进入画像与 prompt / 寄语 LLM 回退与缓存 / 画像页空态与转义。
 * 所有 LLM 调用都 mock，不触真实端点。 */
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
    const prompt = body.messages[0].content;
    calls.push({ url, opts, body, prompt });
    return Promise.resolve(handler(prompt, body));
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
  return { E: vm.runInContext("ND_STUDY", ctx), V: vm.runInContext("ND_STUDY_SVG", ctx), store, ctx };
}
function loadPage(E, V, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, esc, jq: s => String(s).replace(/'/g, "\\'"),
    icon: () => "", view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}
async function microtasks(n){
  for(let i = 0; i < (n || 8); i++) await Promise.resolve();
}
function hourAt(now, h){
  const d = new Date(now);
  d.setHours(h, 0, 0, 0);
  return d.getTime();
}
function setKps(E, list){
  const s = E.load();
  Object.keys(list).forEach(id => {
    s.kps[id] = {
      state: list[id].state || "new",
      hints: list[id].hints || 0,
      attempts: list[id].attempts || 1,
      explained: !!list[id].explained,
      verified: false
    };
  });
  E.save(s);
  return E.load();
}
function importedOneKp(E){
  const imp = E.importCourse({ title: "单点课", text: "# 甲章\n\n原文一句。" });
  assert(imp.ok, "导入应成功");
  const ap = E.applyExtraction(imp.course.id, [{
    title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock-chat" });
  assert(ap.ok, "成课应成功：" + (ap.error || ""));
  return imp.course.id;
}
/* 3 个知识点 + 4 张自评闪卡 + 卡住点 + 3 个活跃日。 */
function seedProfile(E, now){
  E.start(now);
  const s = E.load();
  s.kps.kp1 = { state: "derived", hints: 0, attempts: 3, explained: false, verified: true };
  s.kps.kp2 = { state: "hinted", hints: 2, attempts: 2, explained: true, verified: true };
  s.kps.kp3 = { state: "review", hints: 0, attempts: 1, explained: false, verified: false };
  s.reviews = [
    { id: "r1", kpId: "kp1", kpTitle: "主效应 vs 交互", interval: 2, due: now + DAY, status: "pending", lastGrade: "remember", lastReviewAt: hourAt(now, 9) },
    { id: "r2", kpId: "kp1", kpTitle: "主效应 vs 交互", interval: 3, due: now + 2 * DAY, status: "pending", lastGrade: "remember", lastReviewAt: hourAt(now, 14) },
    { id: "r3", kpId: "kp2", kpTitle: "2×2 表读交互", interval: 1, due: now + DAY, status: "pending", lastGrade: "fuzzy", lastReviewAt: hourAt(now, 20) },
    { id: "r4", kpId: "kp3", kpTitle: "L9 自由度", interval: 1, due: now - 1, status: "pending", lastGrade: "forgot", lastReviewAt: hourAt(now, 21) }
  ];
  s.evidence = [
    { kpId: "kp1", stepId: "kp1s1", question: "q", answer: "学生的秘密原话ABC", verdict: "wrong", mode: "self", ts: hourAt(now, 9) },
    { kpId: "kp1", stepId: "kp1s1", question: "q", answer: "x", verdict: "partial", mode: "self", ts: hourAt(now, 10) },
    { kpId: "kp1", stepId: "kp1s2", question: "q", answer: "x", verdict: "wrong", mode: "self", ts: hourAt(now, 14) },
    { kpId: "kp2", stepId: "kp2s1", question: "q", answer: "y", verdict: "wrong", mode: "self", ts: hourAt(now, 20) },
    { kpId: "kp2", stepId: "kp2s2", question: "q", answer: "ok", verdict: "correct", mode: "self", ts: hourAt(now, 11) },
    { kpId: "kp1", stepId: "kp1s1", question: "q", answer: "独立答对", verdict: "correct", mode: "self", independent: true, hintLevel: 0, wasExplained: false, ts: now - 2 * DAY },
    { kpId: "kp1", stepId: "review", question: "q", answer: "隔日复习", verdict: "correct", mode: "review", independent: true, ts: now - DAY }
  ];
  s.updatedAt = now;
  E.save(s);
  E.noteActivity("doe-interaction", 1, hourAt(now, 9));
  E.noteActivity("doe-interaction", 1, now - DAY);
  E.noteActivity("doe-interaction", 1, now - 2 * DAY);
  return E.load();
}
function highDerive(E){
  return setKps(E, {
    kp1: { state: "derived" }, kp2: { state: "derived" }, kp3: { state: "derived" }
  });
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };
const NOW = new Date(2026, 11, 11, 12).getTime();

t("画像聚合：总知识点/已掌握/待复习/提示层级/卡住点/闪卡/节奏/最近课程全部来自真实夹具", () => {
  const { E } = loadEngine({ role: false });
  seedProfile(E, NOW);
  const p = E.learnerProfile(NOW);
  assert.equal(p.enough, true);
  assert.equal(p.minKps, 3);
  assert.equal(p.sampleKps, 3);
  assert.equal(p.totalKps, 3);
  assert.equal(p.mastered, 1, "kp1 derived；kp3 已到期归待复习");
  assert.equal(p.due, 1, "kp3 有到期复习卡");
  assert.equal(p.totalHints, 2);
  assert.equal(p.avgHintLevel, 0.7, "2 级提示 / 3 个知识点");
  assert.equal(p.selfDerived, 1);
  assert.equal(p.selfDeriveRate, 0.333);

  assert.equal(p.stuck.length, 2);
  assert.equal(p.stuck[0].kpId, "kp1");
  assert.equal(p.stuck[0].title, "主效应 vs 交互");
  assert.equal(p.stuck[0].count, 3, "wrong+partial 按知识点聚合");
  assert.equal(p.stuck[1].kpId, "kp2");
  assert.equal(p.stuck[1].count, 1);

  assert.equal(p.flashcards.total, 4);
  assert.equal(p.flashcards.remember, 2);
  assert.equal(p.flashcards.fuzzy, 1);
  assert.equal(p.flashcards.forgot, 1);
  assert.equal(p.flashcards.forgettingRate, 0.25);

  assert.equal(p.activity.activeDays, 3);
  assert.equal(p.activity.streak, 3);
  assert.equal(p.activity.peakLabel, "上午");
  assert.equal(p.activity.slots.morning, 4, "9/10/11 点作答 + 9 点复习");
  assert.equal(p.activity.slots.afternoon, 4, "下午作答 + 两条掌握夹具证据");
  assert.equal(p.activity.slots.evening, 3);

  assert.equal(p.recentCourses.length, 1);
  assert.equal(p.recentCourses[0].id, "doe-interaction");
  assert.equal(p.recentCourses[0].due, 1);
  assert(p.signals.some(x => x.includes("生活化类比")), "卡住点触发类比优先");
  assert(p.summary.includes("3 个知识点"), "代码侧摘要来自统计");
  assert.notEqual(p.summary.slice(-2), "。。", "模板句末不重复标点");
});

t("样本不足：<3 个知识点明确标记，不给结论，也不注入主讲/判分 prompt", async () => {
  const env = loadEngine({ role: false });
  const E = env.E;
  const empty = E.learnerProfile(NOW);
  assert.equal(empty.enough, false);
  assert.equal(empty.sampleKps, 0);
  assert(empty.reason.includes("样本不足"));
  assert.deepEqual(empty.signals, []);
  assert.equal(empty.summary, "");
  assert.equal(E.learnerPromptBlock(empty), "");

  const id = importedOneKp(E);
  E.startLesson(id, NOW);
  const p = E.learnerProfile(NOW);
  assert.equal(p.enough, false, "1 个知识点仍不足");
  assert.equal(p.sampleKps, 1);
  assert.deepEqual(p.signals, []);
  const s = E.load();
  assert(!E.buildTutorPrompt(s, {}).includes("学习者画像"), "不足时主讲 prompt 不注入");
  assert(!E.buildJudgePrompt(s, "当前作答").includes("学习者画像"), "不足时判分 prompt 不注入");
  const note = await E.profileNote(p);
  assert.equal(note.source, "template");
  assert.equal(note.insufficient, true);
  assert(note.text.includes("样本还不足"));
  assert.equal(env.ctx.fetch, undefined, "样本不足不发 LLM 请求");
});

t("prompt 阈值：自推率高→少提示多追问；偏低→分层；遗忘率高→回顾；卡住点→类比", () => {
  const high = loadEngine({ role: false }).E;
  high.start(NOW);
  highDerive(high);
  const hp = high.learnerProfile(NOW);
  const hb = high.learnerPromptBlock(hp);
  ["自己推导率 100%（偏高）", "少给提示", "多追问", "【教学调整】"].forEach(x =>
    assert(hb.includes(x), "高自推画像缺：" + x));

  const low = loadEngine({ role: false }).E;
  low.start(NOW);
  setKps(low, {
    kp1: { state: "hinted", hints: 2, explained: true },
    kp2: { state: "hinted", hints: 2, explained: true },
    kp3: { state: "hinted", hints: 2, explained: true }
  });
  const lb = low.learnerPromptBlock(low.learnerProfile(NOW));
  ["自己推导率 0%（偏低）", "提示要分层", "平均提示层级 2 级（偏高）", "先扶一步"].forEach(x =>
    assert(lb.includes(x), "低自推画像缺：" + x));

  const forget = loadEngine({ role: false }).E;
  forget.start(NOW);
  highDerive(forget);
  const fs = forget.load();
  fs.reviews = [
    { id: "a", kpId: "kp1", status: "pending", due: NOW + DAY, lastGrade: "forgot", lastReviewAt: NOW },
    { id: "b", kpId: "kp1", status: "pending", due: NOW + DAY, lastGrade: "forgot", lastReviewAt: NOW },
    { id: "c", kpId: "kp2", status: "pending", due: NOW + DAY, lastGrade: "forgot", lastReviewAt: NOW },
    { id: "d", kpId: "kp2", status: "pending", due: NOW + DAY, lastGrade: "forgot", lastReviewAt: NOW },
    { id: "e", kpId: "kp3", status: "pending", due: NOW + DAY, lastGrade: "remember", lastReviewAt: NOW }
  ];
  forget.save(fs);
  const fb = forget.learnerPromptBlock(forget.learnerProfile(NOW));
  ["闪卡遗忘率 80%（偏高）", "回顾式提问", "先问上次的结论"].forEach(x =>
    assert(fb.includes(x), "高遗忘画像缺：" + x));

  const stuck = loadEngine({ role: false }).E;
  seedProfile(stuck, NOW);
  const sb = stuck.learnerPromptBlock(stuck.learnerProfile(NOW));
  ["常卡在「主效应 vs 交互」", "生活化类比", "主效应 vs 交互（3 次）"].forEach(x =>
    assert(sb.includes(x), "卡点画像缺：" + x));

  const s = stuck.load();
  assert(stuck.buildTutorPrompt(s, {}).includes("【学习者画像"), "足够样本时主讲 prompt 注入");
  assert(stuck.buildJudgePrompt(s, "当前作答").includes("【学习者画像"), "足够样本时判分 prompt 注入");
});

t("防泄露：画像与 prompt 只含统计量，不出现 evidence.answer 原话", async () => {
  const f = mockFetch(() => reply("你最近在上午学得最多，先把卡点换个情境说说。"));
  const { E } = loadEngine({ fetch: f });
  seedProfile(E, NOW);
  const p = E.learnerProfile(NOW);
  assert(!JSON.stringify(p).includes("学生的秘密原话"), "画像对象不含原话");
  const block = E.learnerPromptBlock(p);
  assert(!block.includes("学生的秘密原话"), "注入块不含原话");
  assert(!E.buildTutorPrompt(E.load(), {}).includes("学生的秘密原话"), "主讲 prompt 不含原话");
  assert(!E.buildJudgePrompt(E.load(), "这是当前作答XYZ").includes("学生的秘密原话"), "判分 prompt 不含历史原话");
  assert(E.buildJudgePrompt(E.load(), "这是当前作答XYZ").includes("这是当前作答XYZ"), "当前这步的答案仍按 v2 规则带上");

  const prompt = E.buildProfilePrompt(p);
  assert(!prompt.includes("学生的秘密原话"), "寄语 prompt 不含原话");
  ["【总知识点】3", "【自己推导率】33%", "【卡住点 Top】主效应 vs 交互（3 次）", "不得编造", "学生原话"].forEach(x =>
    assert(prompt.includes(x), "寄语 prompt 缺：" + x));

  const r = await E.profileNote(p);
  assert.equal(r.source, "llm");
  const sent = f.calls[0].prompt;
  assert(!sent.includes("学生的秘密原话"), "实际发给 LLM 的只有统计");
  assert.equal(JSON.stringify(f.calls[0].body).includes("sk-test-secret"), false, "Key 不得进 body");
});

t("导师寄语：未配置/失败/空回复回退模板；成功写缓存，清空只清缓存不动进度", async () => {
  const none = loadEngine({ role: false });
  seedProfile(none.E, NOW);
  const p0 = none.E.learnerProfile(NOW);
  const tpl = await none.E.profileNote(p0);
  assert.equal(tpl.source, "template");
  assert(tpl.text.includes("3 个知识点"));
  assert(tpl.text.includes("遗忘率 25%"));
  assert.equal(none.ctx.fetch, undefined, "未配置不发请求");

  const fail = mockFetch(() => Promise.reject(new Error("down")));
  const bad = loadEngine({ fetch: fail });
  seedProfile(bad.E, NOW);
  const fb = await bad.E.profileNote(bad.E.learnerProfile(NOW));
  assert.equal(fb.source, "template");
  assert.equal(fb.fallback, true);

  const empty = mockFetch(() => reply(""));
  const envEmpty = loadEngine({ fetch: empty });
  seedProfile(envEmpty.E, NOW);
  const ge = await envEmpty.E.profileNote(envEmpty.E.learnerProfile(NOW));
  assert.equal(ge.source, "template");
  assert.equal(ge.fallback, true);

  const ok = mockFetch(() => reply("你在上午学得最稳，下一步把卡点换个情境再说一遍。"));
  const env = loadEngine({ fetch: ok });
  seedProfile(env.E, NOW);
  const p = env.E.learnerProfile(NOW);
  const r1 = await env.E.profileNote(p, { now: NOW });
  assert.equal(r1.source, "llm");
  assert.equal(r1.text, "你在上午学得最稳，下一步把卡点换个情境再说一遍。");
  const r2 = await env.E.profileNote(p);
  assert.equal(r2.cached, true, "同统计同模型走缓存");
  assert.equal(ok.calls.length, 1, "缓存命中不重复请求");

  const before = env.E.load();
  assert.equal(before.kps.kp1.state, "derived");
  const cl = env.E.clearProfile();
  assert.equal(cl.ok, true);
  assert(cl.cleared.includes(env.E.PROFILE_NOTE_KEY));
  assert(cl.note.includes("课程进度不受影响"));
  assert.equal(env.store.getItem(env.E.PROFILE_NOTE_KEY), null, "只删寄语缓存");
  assert(env.E.load().kps.kp1.state, "课程进度仍在");
  assert.equal(env.E.learnerProfile(NOW).totalKps, 3, "统计实时派生，清缓存后不变");
  const r3 = await env.E.profileNote(p, { now: NOW });
  assert.equal(r3.source, "template", "P1-01 画像每日 1 次：同日清缓存重生成走模板");
  assert.equal(ok.calls.length, 1, "同日第二次不发请求");
  const r4 = await env.E.profileNote(p, { now: NOW + 86400000, refresh: true });
  assert.equal(r4.source, "llm", "次日恢复生成");
  assert.equal(ok.calls.length, 2);
});

t("画像页：空状态/有数据上屏/转义/入口接线", async () => {
  const emptyEnv = loadEngine({ role: false });
  const emptyPage = loadPage(emptyEnv.E, emptyEnv.V, emptyEnv.store);
  emptyPage.showStudyProfile();
  await microtasks(8);
  const emptyHtml = emptyPage.view.innerHTML;
  ["我的画像", "样本不足", "至少 3 个知识点", "先把一门课走完", "去同修"].forEach(x =>
    assert(emptyHtml.includes(x), "空画像缺：" + x));
  assert(!emptyHtml.includes("导师寄语"), "样本不足不显示结论式寄语");

  const env = loadEngine({ role: false });
  seedProfile(env.E, NOW);
  const page = loadPage(env.E, env.V, env.store);
  page.showStudyProfile();
  await microtasks(8);
  const html = page.view.innerHTML;
  ["我的画像", "总知识点", "已掌握", "待复习", "自己推导率", "33%", "平均提示层级",
    "卡住点 Top", "主效应 vs 交互", "闪卡三档", "记得 2", "遗忘率 25%", "学习节奏",
    "最近课程", "导师寄语", "清空画像缓存", "画像口径"].forEach(x =>
    assert(html.includes(x), "有数据画像缺：" + x));
  assert(html.includes("课程进度不受影响"), "清空口径写清");

  const p = env.E.learnerProfile(NOW);
  p.stuck[0].title = "<img src=x onerror=alert(1)>";
  p.recentCourses[0].title = "<b>坏标题</b>";
  page.__studyProfileUI.profile = p;
  page.__studyProfileUI.note = "<script>alert(1)</script>";
  page.__studyProfileUI.loadingNote = false;
  page.renderStudyProfile();
  const xss = page.view.innerHTML;
  assert(xss.includes("&lt;img src=x onerror=alert(1)&gt;"), "卡点标题转义");
  assert(xss.includes("&lt;b&gt;坏标题&lt;/b&gt;"), "课程名转义");
  assert(xss.includes("&lt;script&gt;alert(1)&lt;/script&gt;"), "寄语转义");
  assert(!xss.includes("<img src=x"), "不得输出未转义 HTML");

  assert(page.studyCoursesHTML().includes("showStudyProfile"), "同修页入口已接");
  /* P0-r1：画像/周报从书架移到同修「手札」根页。 */
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  assert(router.includes("showStudyProfile") && router.includes("showStudyWeekly"), "手札根页接周报/画像");
  assert(!page.studyShelfCardHTML().includes("我的画像"), "书架不再挂画像入口");
  const src = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["showStudyProfile", "ND_STUDY.learnerProfile", "ND_STUDY.profileNote", "studyProfileClear"]
    .forEach(x => assert(src.includes(x), "app_study 缺：" + x));
  const css = fs.readFileSync(WWW + "/study.css", "utf8");
  [".study-profile", ".study-profile-grid", ".study-profile-note", ".study-profile-empty"]
    .forEach(x => assert(css.includes(x), "样式缺：" + x));
});

(async () => {
  for(const [name, fn] of tests){
    await fn();
    n++;
    console.log("ok - " + name);
  }
  console.log("PASS: " + n + " 项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
