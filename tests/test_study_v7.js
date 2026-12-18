/* 同修 v7 回归（2026-12-11）：多角色课堂。
 * 编组存取/续课保留/无收录降级；陪练触发与不揭晓 prompt；
 * 考官变式题生成、LLM 失败回退模板、判分记录与不回退知识点；
 * 记录员日记署名；页面编组头像/角色徽标与无编组 v6 路径。LLM 全部 mock。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };
const CREW = { sparring: "pkg-shuihu|林冲", examiner: "pkg-shuihu|鲁智深", recorder: "pkg-shuihu|吴用" };
const CLASSIC_LIST = [
  { pkgId: "pkg-shuihu", name: "吴用", novel: "水浒传" },
  { pkgId: "pkg-shuihu", name: "林冲", novel: "水浒传" },
  { pkgId: "pkg-shuihu", name: "鲁智深", novel: "水浒传" }
];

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
function classics(o){
  o = o || {};
  const list = o.list || CLASSIC_LIST;
  return {
    list: () => list.slice(),
    buildPersonaText: (pkgId, name) => "身份：" + name + "（" + pkgId + "）；性格：沉稳。",
    persona: () => o.persona || null
  };
}
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.classics !== false) ctx.ND_CLASSICS = classics(o.classicsOpts || {});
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
function correctRule(rule){
  if(!rule) return "";
  if(rule.type === "number") return String((rule.values || [rule.value])[0]);
  if(rule.type === "keywords"){
    if(rule.relation) return "依赖 " + rule.relation + " 的取值";
    if(rule.all && rule.all.length) return rule.all[0];
    if(rule.any && rule.any.length) return rule.any[0];
  }
  if(rule.type === "open" || rule.type === "output") return "我的理解";
  return "";
}
async function finish(E, now){
  let guard = 0;
  while(!E.load().completedAt && guard++ < 40){
    const s = E.load();
    const r = await E.answer(correctRule(E.currentRule(s)), now + guard);
    assert(r.ok || r.exam, "自动作答应命中：" + E.currentPrompt(s));
  }
  assert(guard < 40, "课程应在 40 步内走完");
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };
const NOW = new Date(2026, 11, 11, 12).getTime();

t("编组存取：只收经典收录角色，写进课程进度，续课原样保留", () => {
  const env = loadEngine();
  const E = env.E;
  E.start(NOW);
  const r = E.setCrew(CREW, NOW);
  assert.equal(r.ok, true);
  assert.equal(r.stored, true);
  assert.deepEqual(r.rejected, []);
  const g = E.crewOf(E.load());
  assert(g, "有编组");
  assert.equal(g.tutor.role, "主讲");
  assert.equal(g.sparring.name, "林冲");
  assert.equal(g.sparring.role, "陪练");
  assert.equal(g.examiner.name, "鲁智深");
  assert.equal(g.examiner.role, "考官");
  assert.equal(g.recorder.name, "吴用");
  assert.equal(g.recorder.role, "记录员");
  assert(g.sparring.text.includes("身份：林冲"), "人设从卡数据组装");

  const raw = JSON.parse(env.store.getItem(E.KEY_PREFIX + "doe-interaction"));
  assert.equal(raw.crew.sparring.name, "林冲", "编组落在本课进度里");
  assert.equal(raw.crew.examiner.pkgId, "pkg-shuihu");

  const E2 = loadEngine({ store: env.store }).E;
  const g2 = E2.crewOf(E2.resume(NOW));
  assert(g2 && g2.sparring && g2.examiner, "换引擎续课仍保留编组");
  assert.equal(g2.sparring.name, "林冲");
});

t("编组降级：不在经典收录里的角色被拒绝、不报错；无收录时只有主讲", () => {
  const env = loadEngine();
  const E = env.E;
  E.start(NOW);
  const bad = E.setCrew({ sparring: "pkg-shuihu|不存在的人" }, NOW);
  assert.equal(bad.ok, true);
  assert.equal(bad.stored, false);
  assert.deepEqual(bad.rejected, ["陪练"]);
  assert.equal(E.crewOf(E.load()), null);
  assert.deepEqual(E.crewMembers(E.load()), []);

  const none = loadEngine({ classics: false });
  none.E.start(NOW);
  const r = none.E.setCrew({ sparring: CREW.sparring, examiner: CREW.examiner }, NOW);
  assert.equal(r.ok, true, "无收录也不抛错");
  assert.equal(r.stored, false);
  assert.equal(r.classics, 0);
  assert.equal(none.E.crewOf(none.E.load()), null, "只有主讲");
  assert.equal(none.E.classicOptions().length, 0);
  assert.equal(typeof none.E.buildSparringPrompt(none.E.load(), {}), "string", "无编组也不会崩");
  assert.equal(none.E.buildSparringPrompt(none.E.load(), {}), "");
});

t("陪练：只在答错/卡住后触发；prompt 带本人人设与不揭晓约束；失败静默跳过", async () => {
  let calls = 0, judged = 0;
  const f = mockFetch(prompt => {
    if(prompt.includes("判定学生这一步")){
      judged++;
      return reply(JSON.stringify({ verdict: judged === 1 ? "wrong" : "correct", feedback: "判分", hint: "" }));
    }
    if(prompt.includes("陪练")){ calls++; return reply("我觉得像做菜：盐多盐少，味道确实不一样。"); }
    return reply("{}");
  });
  const env = loadEngine({ fetch: f });
  const E = env.E;
  E.start(NOW);
  E.setCrew({ sparring: CREW.sparring }, NOW);

  const wrong = await E.answer("我猜是 +1", NOW + 1);
  assert.equal(wrong.verdict, "wrong");
  assert.equal(wrong.sparringNeeded, true, "答错触发陪练");
  assert.equal(wrong.sparring.name, "林冲");
  assert.equal(wrong.sparring.role, "陪练");
  const p = E.buildSparringPrompt(E.load(), { answer: "我猜是 +1", verdict: "wrong" });
  ["林冲", "陪练", "绝不直接说出标准结论", "不得", "生活化的类比", "典型错误", "不冒充主讲"].forEach(x =>
    assert(p.includes(x), "陪练 prompt 缺：" + x));
  assert(p.includes("我猜是 +1"), "带上学生原话");

  const sp = await E.sparringLine(E.load(), NOW + 2, { answer: "我猜是 +1", verdict: "wrong" });
  assert.equal(sp.source, "llm");
  assert.equal(sp.text, "我觉得像做菜：盐多盐少，味道确实不一样。");
  assert.equal(sp.role, "陪练");
  assert.equal(sp.name, "林冲");
  assert.equal(calls, 1);

  const ok = await E.answer("-4", NOW + 3);
  assert.equal(ok.verdict, "correct");
  assert.equal(ok.sparringNeeded, false, "答对不触发陪练");

  const bad = mockFetch(prompt => {
    if(prompt.includes("判定学生这一步")) return reply(JSON.stringify({ verdict: "wrong", feedback: "错", hint: "" }));
    return Promise.reject(new Error("down"));
  });
  const env2 = loadEngine({ fetch: bad });
  env2.E.start(NOW);
  env2.E.setCrew({ sparring: CREW.sparring }, NOW);
  await env2.E.answer("错", NOW + 1);
  const sp2 = await env2.E.sparringLine(env2.E.load(), NOW + 2, { answer: "错", verdict: "wrong" });
  assert.equal(sp2.text, "", "失败静默跳过");
  assert(["fallback", "unconfigured"].includes(sp2.source));

  const leak = loadEngine({ fetch: mockFetch(prompt => {
    if(prompt.includes("判定学生这一步")) return reply(JSON.stringify({ verdict: "wrong", feedback: "错", hint: "" }));
    if(prompt.includes("陪练")) return reply("答案就是 -4 呀。");
    return reply("{}");
  }) });
  leak.E.start(NOW);
  leak.E.setCrew({ sparring: CREW.sparring }, NOW);
  await leak.E.answer("错", NOW + 1);
  const spLeak = await leak.E.sparringLine(leak.E.load(), NOW + 2, { answer: "错", verdict: "wrong" });
  assert.equal(spLeak.text, "", "陪练直接吐标准答案时丢弃");
  assert.equal(spLeak.source, "suppressed");
  assert.equal(leak.E.sparringReveals("-4", leak.E.load()), true);
  assert.equal(leak.E.sparringReveals("先看 10，再减 6，得到 -4", leak.E.load()), true,
    "答案不在首位时也要扫全部数字");
  assert.equal(leak.E.sparringReveals("先看 10，再减 6", leak.E.load()), false);
  assert.equal(leak.E.sparringReveals("像做菜一样，看火候。", leak.E.load()), false);

  const noCrew = loadEngine({ fetch: mockFetch(() => reply("不应调用")) });
  noCrew.E.start(NOW);
  const sp3 = await noCrew.E.sparringLine(noCrew.E.load(), NOW + 1, {});
  assert.equal(sp3.text, "");
  assert.equal(sp3.source, "none");
  assert.equal(noCrew.ctx.fetch.calls.length, 0, "无陪练不发请求");
});

t("考官：知识点通过后出 LLM 变式题；变式题判分不回退知识点，记录进课后卡", async () => {
  const f = mockFetch(prompt => {
    if(prompt.includes("变式题约束")) return reply("变式题：如果 A 的效果整体翻倍，交互会怎么变？");
    if(prompt.includes("考官，负责判定")) return reply(JSON.stringify({ verdict: "wrong", feedback: "考官：还差一步。", hint: "" }));
    if(prompt.includes("判定学生这一步")) return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
    if(prompt.includes("课后日记")) return reply("今天你答了「-4」。");
    return reply("{}");
  });
  const env = loadEngine({ fetch: f });
  const E = env.E;
  E.start(NOW);
  E.setCrew({ examiner: CREW.examiner }, NOW);

  let r = await E.answer("-4", NOW + 1);
  assert.equal(r.examPending, false, "同一知识点中间步骤不考");
  r = await E.answer("依赖 B 的取值", NOW + 2);
  assert.equal(r.examPending, true, "最后一步通过后交考官");
  assert.equal(r.exam.source, "llm");
  assert.equal(r.exam.question, "变式题：如果 A 的效果整体翻倍，交互会怎么变？");
  assert.equal(r.kpDone, true);
  assert.equal(E.load().phase, "exam");
  const examPrompt = f.calls.find(c => c.prompt.includes("变式题约束")).prompt;
  ["换一个情境", "题目不得直接透露标准结论", "不能照抄原问题", "鲁智深"].forEach(x =>
    assert(examPrompt.includes(x), "考官 prompt 缺：" + x));

  const before = E.load();
  assert.equal(before.kps.kp1.state, "derived");
  const e = await E.answer("差不多吧", NOW + 3);
  assert.equal(e.exam, true);
  assert.equal(e.variantPassed, false);
  assert.equal(e.judgeSource, "llm");
  const after = E.load();
  assert.equal(after.kpIndex, 1, "变式题后照常进入下一课点");
  assert.equal(after.kps.kp1.state, "derived", "变式题不过不回退知识点状态");
  assert.equal(after.exams.length, 1);
  assert.equal(after.exams[0].kpId, "kp1");
  assert.equal(after.exams[0].verdict, "wrong");
  assert.equal(after.evidence.filter(x => x.mode === "exam").length, 1, "证据记 mode=exam");

  await finish(E, NOW + 10);
  const card = E.afterCard(E.load());
  assert(card, "课后卡已生成");
  assert.equal(card.variants.length, 3, "三个知识点各记录一道变式题");
  assert(card.variants.every(v => v.passed === false), "全部标注未通过");
  const stuckKps = card.stuckPoints.filter(s => s.startsWith("主效应 vs 交互"));
  assert.equal(stuckKps.length, 0, "变式题不算知识点卡住点");
});

t("考官回退：LLM 出题失败用模板题；无 LLM 时模板题走规则判分并记录", async () => {
  const f = mockFetch(prompt => {
    if(prompt.includes("变式题约束")) return Promise.reject(new Error("生成失败"));
    if(prompt.includes("考官，负责判定")) return reply(JSON.stringify({ verdict: "correct", feedback: "考官：可以", hint: "" }));
    if(prompt.includes("判定学生这一步")) return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
    return reply("{}");
  });
  const env = loadEngine({ fetch: f });
  const E = env.E;
  E.start(NOW);
  E.setCrew({ examiner: CREW.examiner }, NOW);
  await E.answer("-4", NOW + 1);
  const r = await E.answer("依赖 B 的取值", NOW + 2);
  assert.equal(r.examPending, true);
  assert.equal(r.exam.source, "template");
  assert.equal(r.exam.fallback, true);
  assert(r.exam.question.includes("变式题"), "模板题文案");

  const rule = E.currentRule(E.load());
  const ans = correctRule(rule);
  const e = await E.answer(ans, NOW + 3);
  assert.equal(e.variantPassed, true);
  assert.equal(E.load().exams[0].verdict, "correct");
  assert.equal(E.load().exams[0].judgeSource, "llm", "有 LLM 仍由考官判分");

  const none = loadEngine({ role: false });
  none.E.start(NOW);
  none.E.setCrew({ examiner: CREW.examiner }, NOW);
  await none.E.answer("-4", NOW + 1);
  const r2 = await none.E.answer(correctRule(none.E.currentRule(none.E.load())), NOW + 2);
  assert.equal(r2.exam.source, "template");
  const e2 = await none.E.answer(correctRule(none.E.currentRule(none.E.load())), NOW + 3);
  assert.equal(e2.variantPassed, true, "无 LLM 时模板题可由规则判分");
  assert.equal(none.E.load().exams[0].judgeSource, "rule");
  assert.equal(none.E.load().kps.kp1.state, "derived");
});

t("考官坏 JSON：LLM 题退回规则判分并明确计未判，不卡住课程", async () => {
  const f = mockFetch(prompt => {
    if(prompt.includes("变式题约束")) return reply("变式题：请换个情境说说你的理解。");
    if(prompt.includes("考官，负责判定")) return reply("我不会输出 JSON");
    if(prompt.includes("判定学生这一步")) return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
    return reply("{}");
  });
  const env = loadEngine({ fetch: f });
  const E = env.E;
  E.start(NOW);
  E.setCrew({ examiner: CREW.examiner }, NOW);
  await E.answer("-4", NOW + 1);
  await E.answer("依赖 B 的取值", NOW + 2);
  const e = await E.answer("我的理解", NOW + 3);
  assert.equal(e.variantPassed, false);
  assert.equal(E.load().exams[0].verdict, "unjudged");
  assert.equal(E.load().kpIndex, 1, "未判也照常推进");
  assert.equal(E.load().kps.kp1.state, "derived");
});

t("记录员：日记署名记录员并使用其口吻；无记录员仍署名主讲", async () => {
  const f = mockFetch(prompt => {
    if(prompt.includes("课后日记"))
      return reply("今天你把这一课走完了。你说过「-4」，也卡在「2×2 表」上。");
    return reply(JSON.stringify({ verdict: "correct", feedback: "好", hint: "" }));
  });
  const env = loadEngine({ fetch: f });
  const E = env.E;
  E.start(NOW);
  E.setCrew({ recorder: CREW.recorder }, NOW);
  await finish(E, NOW);
  await E.diarySettled();
  const d = E.diaryOf("doe-interaction");
  assert(d, "日记已写");
  assert.equal(d.author.role, "记录员");
  assert.equal(d.author.name, "吴用");
  assert.equal(d.byline, "记录员 · 吴用");
  const entry = JSON.parse(env.store.getItem(E.DIARY_KEY)).entries[0];
  assert(entry.body.includes("—— 记录员 · 吴用"), "LLM 漏署名时强制补上");
  const prompt = f.calls.find(c => c.prompt.includes("课后日记")).prompt;
  ["记录员", "吴用", "不是主讲", "—— 记录员 · 吴用", "身份：吴用"].forEach(x =>
    assert(prompt.includes(x), "记录员日记 prompt 缺：" + x));

  const env2 = loadEngine();
  const E2 = env2.E;
  E2.start(NOW);
  E2.setCrew({ sparring: CREW.sparring }, NOW);
  await finish(E2, NOW);
  await E2.diarySettled();
  const d2 = E2.diaryOf("doe-interaction");
  assert.equal(d2.author.role, "主讲");
  assert.equal(d2.byline, "主讲 · 吴用");
  const entry2 = JSON.parse(env2.store.getItem(E2.DIARY_KEY)).entries[0];
  assert(!entry2.body.includes("记录员"), "没有记录员时不用记录员署名");
  assert(entry2.body.includes("今天，我陪你把"), "v4 主讲模板不变");
});

t("界面：编组退到课程设置；课堂仍按发言者显示气泡", () => {
  const env = loadEngine();
  const E = env.E;
  E.start(NOW);
  E.setCrew(CREW, NOW);
  const page = loadPage(E, env.V, env.store);
  page.renderStudy();
  const html = page.view.innerHTML;
  /* P0-r1：课堂只挂当前问，编组头像/调整入口不再挤占课堂 DOM。 */
  assert(!html.includes("study-crew-bar"), "编组栏退出课堂 DOM");
  assert(html.includes("study-classbar"), "课堂有自己的轻顶栏");
  ["吴用", "主讲"].forEach(x => assert(html.includes(x), "课堂缺：" + x));
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  ["编组（可选）", "studyRouteCrewSave", "陪练", "考官", "记录员"].forEach(x =>
    assert(router.includes(x), "课程设置缺编组：" + x));
  assert(html.includes("study-speaker"), "有编组时气泡标发言者");
  const cur = E.load();
  page.__studyUI.sparringKey = E.currentStep(cur).id + ":" + cur.phase;
  page.__studyUI.sparringText = "陪练先来：像做菜，盐多盐少味道不一样。";
  page.renderStudy();
  const spHTML = page.view.innerHTML;
  assert(spHTML.includes("study-sparring") && spHTML.includes("陪练先来"), "陪练气泡按发言者显示");

  const clean = loadEngine();
  clean.E.start(NOW);
  const page2 = loadPage(clean.E, clean.V, clean.store);
  page2.renderStudy();
  const html2 = page2.view.innerHTML;
  assert(!html2.includes("study-crew"), "无编组不渲染编组栏");
  assert(!html2.includes("study-role"), "无编组不加角色徽标");
  assert(html2.includes('<div class="study-tutor">'), "v6 主讲气泡原样");
});

t("界面：编组退到课程设置；无收录时保存只落主讲且不报错", () => {
  const env = loadEngine();
  const E = env.E;
  E.start(NOW);
  /* P0-r1：课堂不再挂编组面板；编组入口在课程设置路由。 */
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  ["studyRouteCrewPick", "studyRouteCrewSave", "编组（可选）", "经典收录", "陪练", "考官", "记录员"]
    .forEach(x => assert(router.includes(x), "课程设置缺编组：" + x));
  const r1 = E.setCrew({ sparring: CREW.sparring, examiner: CREW.examiner }, NOW);
  assert(r1.ok);
  const g = E.crewOf(E.load());
  assert(g && g.sparring && g.examiner, "保存写进进度");

  const none = loadEngine({ classics: false });
  none.E.start(NOW);
  const r2 = none.E.setCrew({ sparring: CREW.sparring }, NOW);
  assert(r2.ok && !r2.stored, "无收录保存不报错");
  assert.equal(none.E.crewOf(none.E.load()), null, "无收录只落主讲");
});

t("界面：编组姓名转义、考官变式题气泡、无收录不出现编组入口", () => {
  const xss = [{ pkgId: "pkg-x", name: '<img src=x onerror=alert(1)>', novel: "书<书>" }];
  const env = loadEngine({ classicsOpts: { list: xss } });
  const E = env.E;
  E.start(NOW);
  E.setCrew({ sparring: "pkg-x|<img src=x onerror=alert(1)>" }, NOW);
  const page = loadPage(E, env.V, env.store);
  page.renderStudy();
  assert(!page.view.innerHTML.includes("<img"), "编组姓名必须转义");
  const router = fs.readFileSync(WWW + "/js/app_study_router.js", "utf8");
  assert(router.includes("studyRouteEsc(e.name)") && router.includes("studyRouteEsc(e.id)"),
    "课程设置下拉候选必须转义");
  assert(page.studyCrewEntryHTML().includes("编组"), "有收录时有编组入口");

  const s = E.load();
  s.phase = "exam";
  s.exam = { kpId: "kp1", kpTitle: "主效应 vs 交互", question: "变式题：换个问法？", source: "template", fallback: true, askedAt: NOW };
  E.save(s);
  page.__studyUI.helpOpen = true;
  page.renderStudy();
  const html = page.view.innerHTML;
  /* P0-r1：变式题仍单独发问；进度脚注已退出课堂，只留轻顶栏与对话。 */
  assert(html.includes("study-exam"), "考官气泡");
  assert(html.includes("变式题：换个问法？"));
  assert(html.includes("模板变式题"), "回退提示");
  assert(!html.includes("study-foot"), "课堂不再重复进度脚注");
  assert(html.includes('disabled'), "变式题阶段禁用提示/直接讲");

  const none = loadEngine({ classics: false });
  none.E.start(NOW);
  const page2 = loadPage(none.E, none.V, none.store);
  page2.renderStudy();
  assert.equal(page2.studyCrewEntryHTML(), "", "无收录不出现编组入口");
  assert(!page2.view.innerHTML.includes("编组"), "无收录页面与 v6 一致");
});

(async () => {
  for(const [name, fn] of tests){
    await fn();
    n++;
    console.log("ok - " + name);
  }
  console.log("PASS: " + n + " 项");
})().catch(e => { console.error(e); process.exit(1); });
