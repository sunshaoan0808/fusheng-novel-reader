/* 同修 v13 回归（2026-12-11）：课后群聊复盘。
 * 覆盖：完成自动触发与同一次完成只发一轮、中途下课守卫、编组人数分支、
 * LLM 失败/漏引原话的模板回退、群聊里接追问的轻量判分（证据+复习卡）、
 * 开关关不发、无群聊降级、消息入口与页面接线。LLM 全部 mock，不触真实端点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES, readStudyAll } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;
const ROLE = { base: "https://llm.test/v1", key: "sk-test-secret", model: "mock-chat", provider: "MockProv" };
const RUN = "run1";
const TUTOR = "吴用";
const CLASSIC_LIST = [
  { pkgId: "pkg-shuihu", name: "吴用", novel: "水浒传" },
  { pkgId: "pkg-shuihu", name: "林冲", novel: "水浒传" },
  { pkgId: "pkg-shuihu", name: "鲁智深", novel: "水浒传" },
  { pkgId: "pkg-shuihu", name: "萧让", novel: "水浒传" }
];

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
  return {
    list: () => CLASSIC_LIST.slice(),
    buildPersonaText: (pkgId, name) => "身份：" + name + "；性格：沉稳。",
    persona: () => null
  };
}
function loadEngine(o){
  o = o || {};
  const store = o.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  if(o.role !== false) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? (o.role || ROLE) : null) };
  if(o.classics !== false) ctx.ND_CLASSICS = classics();
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/llm.js", "utf8"), ctx);
  for(const f of [...STUDY_FILES, "rp/study_visual.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: ctx.ND_STUDY, V: ctx.ND_STUDY_SVG, store, ctx };
}
function loadPage(E, V, store, HB){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V,
    esc, jq: s => String(s).replace(/'/g, "\\'"), icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null,
    RP_HB: HB || { getCfg: () => ({}), saveCfg(){} } };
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
function seedWorld(store, runId){
  store.setItem("nd_world_v1", JSON.stringify({ runId: runId || RUN, name: "水浒世界", at: 1 }));
}
function seedGroup(E, store, members){
  const key = E.reviewGroupKey(RUN, members);
  store.setItem(key, JSON.stringify([{ role: "assistant", speaker: members[0], content: "群聊里先聊着。", ts: 1000 }]));
  E.registerGroupChat(RUN, members);
  return key;
}
function fakeCard(){
  return {
    conclusion: "A 的效果随 B 的取值改变，这就是交互。",
    stuckPoints: ["主效应 vs 交互：卡在「2」"],
    nextPromise: "下次同修：再用一组数据验一次。",
    variants: [], kps: []
  };
}
function seedCompleted(E, now, opts){
  opts = opts || {};
  const s = E.startLesson("doe-interaction", now - 10000);
  s.completedAt = now - 5000;
  s.phase = "done";
  s.kpIndex = 2;
  s.stepIndex = 0;
  s.evidence = [{
    id: "ev_seed", kpId: "kp1", stepId: "s1", question: "A 的效果取决于什么？",
    answer: "依赖 B 的取值", verdict: "correct", mode: "ask", ts: now - 9000
  }];
  s.kps.kp1.state = "derived";
  s.kps.kp2.state = "derived";
  s.kps.kp3.state = "derived";
  s.reviews = [{
    id: "rev_doe_interaction_kp1_1", kpId: "kp1", kpTitle: "主效应 vs 交互",
    interval: 1, due: now + DAY, status: "pending", createdAt: now - 5000
  }];
  s.afterCard = fakeCard();
  E.save(s);
  if(opts.crew) E.setCrew(opts.crew, now - 4000);
  return s;
}
function storeHist(store, key){
  const raw = store.getItem(key);
  return raw ? JSON.parse(raw) : [];
}

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };
const NOW = new Date(2026, 11, 11, 12).getTime();

t("完成自动触发：导师先复述并引原话，同一次完成只发一轮", async () => {
  const env = loadEngine({ role: false });
  const E = env.E;
  seedWorld(env.store);
  const members = [TUTOR, "林冲"];
  const key = seedGroup(E, env.store, members);
  E.start(NOW);
  E.setCrew({ sparring: "pkg-shuihu|林冲" }, NOW);
  await finish(E, NOW + 10);
  await E.reviewSettled();
  const h = storeHist(env.store, key);
  const rid = E.reviewChatOf("doe-interaction");
  assert(rid && rid.status === "posted", "完成后落 posted：" + (rid && rid.status));
  const msgs = h.filter(m => m && m.studyReview && m.studyReview.roundId === rid.roundId);
  assert.equal(msgs.length, 2, "导师+陪练各一条");
  assert.equal(msgs[0].speaker, TUTOR);
  assert.equal(msgs[1].speaker, "林冲");
  assert(msgs[0].content.includes("「"), "导师用「」引用户原话");
  const evAnswers = E.load().evidence.map(e => e.answer).filter(Boolean);
  assert(evAnswers.some(a => msgs[0].content.includes("「" + a + "」")),
    "导师逐字引用本节证据原话：" + msgs[0].content);
  assert(msgs[0].content.includes("？"), "导师结尾追问一个迁移问题");
  assert(msgs[0].studyEntry && msgs[0].studyEntry.lesson.id === "doe-interaction", "导师消息带入课程入口");
  assert(!msgs[1].studyEntry, "只有导师消息挂入口");
  assert(msgs[1].content.includes(TUTOR), "陪练接导师的话");

  const before = h.length;
  const again = await E.reviewAfterClass("doe-interaction", NOW + 11);
  assert.equal(again.skipped, "already", "同一次完成重复调用被守卫");
  assert.equal(storeHist(env.store, key).length, before, "不重复发第二轮");
});

t("编组人数分支：无编组只有导师，有陪练/考官/记录员依次接话", async () => {
  const solo = loadEngine({ role: false });
  seedWorld(solo.store);
  seedGroup(solo.E, solo.store, [TUTOR, "林冲"]);
  seedCompleted(solo.E, NOW);
  const r1 = await solo.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r1.status, "posted");
  assert.equal(r1.messages.length, 1, "无编组只有导师");
  assert.equal(r1.messages[0].studyReview.role, "tutor");

  const crewEnv = loadEngine({ role: false });
  seedWorld(crewEnv.store);
  seedGroup(crewEnv.E, crewEnv.store, [TUTOR, "林冲", "鲁智深", "萧让"]);
  seedCompleted(crewEnv.E, NOW, {
    crew: { sparring: "pkg-shuihu|林冲", examiner: "pkg-shuihu|鲁智深" }
  });
  const r2 = await crewEnv.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r2.status, "posted");
  assert.equal(r2.messages.length, 3, "导师+陪练+考官");
  assert.deepEqual(r2.messages.map(m => m.studyReview.role), ["tutor", "sparring", "examiner"]);
  assert.deepEqual(r2.messages.map(m => m.speaker), [TUTOR, "林冲", "鲁智深"]);
  assert(r2.messages[1].content.includes(TUTOR), "陪练接导师");
  assert(r2.messages[2].content.includes("林冲"), "考官接陪练，不各说各话");

  const recEnv = loadEngine({ role: false });
  seedWorld(recEnv.store);
  seedGroup(recEnv.E, recEnv.store, [TUTOR, "林冲", "鲁智深", "萧让"]);
  seedCompleted(recEnv.E, NOW, {
    crew: { sparring: "pkg-shuihu|林冲", examiner: "pkg-shuihu|鲁智深", recorder: "pkg-shuihu|萧让" }
  });
  const r3 = await recEnv.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r3.messages.length, 4, "记录员也接一句");
  assert.equal(r3.messages[3].studyReview.role, "recorder");
  assert.equal(r3.messages[3].speaker, "萧让");

  /* 角色不在群里就不冒充进群；导师不在群里则该书群不算复盘目标。 */
  const outsider = loadEngine({ role: false });
  seedWorld(outsider.store);
  seedGroup(outsider.E, outsider.store, ["林冲", "鲁智深"]);
  seedCompleted(outsider.E, NOW);
  const r4 = await outsider.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r4.skipped, "no-group", "导师不在群里不硬发");
});

t("群键反解：成员名带下划线也能从现有群聊键找回成员", () => {
  const env = loadEngine({ role: false });
  seedWorld(env.store);
  const members = ["吴用", "林_冲"];
  const key = env.E.reviewGroupKey(RUN, members);
  env.store.setItem(key, JSON.stringify([{ role: "assistant", speaker: "林_冲", content: "在。", ts: 5 }]));
  const groups = env.E.bagGroupsOf(RUN);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].key, key);
  assert.deepEqual(groups[0].members.slice().sort(), members.slice().sort());
});

t("模板回退：无 LLM、LLM 失败、漏引原话都回退模板且照样连发", async () => {
  const none = loadEngine({ role: false });
  seedWorld(none.store);
  const key0 = seedGroup(none.E, none.store, [TUTOR, "林冲"]);
  seedCompleted(none.E, NOW, { crew: { sparring: "pkg-shuihu|林冲" } });
  const r0 = await none.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r0.source, "template");
  assert.equal(r0.messages.length, 2);
  assert(r0.messages[0].content.includes("依赖 B 的取值"), "模板也逐字带原话");
  assert.equal(none.ctx.fetch, undefined, "无 LLM 不发请求（也没有 fetch 可发）");
  assert.equal(storeHist(none.store, key0).filter(m => m.studyReview).length, 2);

  const down = loadEngine({ fetch: mockFetch(() => Promise.reject(new Error("down"))) });
  seedWorld(down.store);
  const key1 = seedGroup(down.E, down.store, [TUTOR, "林冲"]);
  seedCompleted(down.E, NOW, { crew: { sparring: "pkg-shuihu|林冲" } });
  const r1 = await down.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r1.source, "template");
  assert(r1.messages[0].content.includes("依赖 B 的取值"));
  assert.equal(down.E.reviewChatOf("doe-interaction").fallback, true);
  assert.equal(storeHist(down.store, key1).filter(m => m.studyReview).length, 2);

  const noQuote = loadEngine({ fetch: mockFetch(() => reply(JSON.stringify({
    messages: [
      { role: "tutor", text: "你这一节推得不错，换个场景你会怎么用？" },
      { role: "sparring", text: "我接吴用这句：这个法子稳。" }
    ]
  }))) });
  seedWorld(noQuote.store);
  seedGroup(noQuote.E, noQuote.store, [TUTOR, "林冲"]);
  seedCompleted(noQuote.E, NOW, { crew: { sparring: "pkg-shuihu|林冲" } });
  const r2 = await noQuote.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r2.source, "template", "漏引用户原话必须回退");
  assert.equal(noQuote.E.reviewChatOf("doe-interaction").fallback, true);
});

t("LLM 生成：JSON 多角色按序落群聊，导师引原话且追问被记为复盘线程", async () => {
  const f = mockFetch(prompt => {
    assert(prompt.includes("课后群聊复盘生成器"), "复盘 prompt 标记");
    assert(prompt.includes("依赖 B 的取值"), "prompt 带学生原话");
    assert(prompt.includes("必须接上一位的话"), "prompt 有互相接话约束");
    return reply(JSON.stringify({
      messages: [
        { role: "tutor", text: "你刚才说「依赖 B 的取值」，这一步抓住了交互的关键。换个场景：如果样本量翻倍，你会先看哪一处？" },
        { role: "sparring", text: "我接吴用这句：你这套先找变量的路子，换到别的数据也站得住。" }
      ]
    }));
  });
  const env = loadEngine({ fetch: f });
  seedWorld(env.store);
  const key = seedGroup(env.E, env.store, [TUTOR, "林冲"]);
  seedCompleted(env.E, NOW, { crew: { sparring: "pkg-shuihu|林冲" } });
  const r = await env.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r.source, "llm");
  assert.equal(r.messages.length, 2);
  assert(r.messages[0].content.includes("样本量翻倍"));
  const th = env.E.reviewThreadForGroup(RUN, [TUTOR, "林冲"]);
  assert(th, "复盘线程可被群聊找到");
  assert.equal(th.kpId, "kp1");
  assert(th.question.includes("样本量翻倍"), "追问从句末抽出：" + th.question);
  assert.equal(th.awaiting, true);
  assert(storeHist(env.store, key).some(m => m.studyEntry && m.studyEntry.review === true));
});

t("群聊回复判分：答对记证据并推进复习卡，线程只接一条，普通聊天不被劫持", async () => {
  const base = loadEngine({ role: false });
  seedWorld(base.store);
  seedGroup(base.E, base.store, [TUTOR, "林冲"]);
  seedCompleted(base.E, NOW);
  const posted = await base.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(posted.status, "posted");

  const f = mockFetch(prompt => {
    if(prompt.includes("群聊里追问学生一个迁移问题")){
      assert(prompt.includes("【导师的迁移追问】"), "判分 prompt 带追问");
      assert(prompt.includes("依赖 B 的取值") || prompt.includes("【原知识点结论】"), "判分带上原结论");
      return reply(JSON.stringify({ verdict: "correct", feedback: "答得对，这就是把结论搬了个场景。", hint: "" }));
    }
    return reply("{}");
  });
  const env = loadEngine({ store: base.store, fetch: f });
  const th = env.E.reviewThreadForGroup(RUN, [TUTOR, "林冲"]);
  assert(th, "有等待回答的复盘线程");
  const r = await env.E.reviewAnswer("doe-interaction", "样本翻倍后先看交互项会不会跟着变", NOW + 10);
  assert.equal(r.handled, true);
  assert.equal(r.verdict, "correct");
  assert.equal(r.judgeSource, "llm");
  assert.equal(r.reply.speaker, TUTOR, "导师接话");
  assert(r.reply.content.includes("答得对"));
  assert(r.reply.studyEntry && r.reply.studyEntry.lesson.id === "doe-interaction");
  const s = env.E.load();
  const ev = s.evidence.filter(e => e.mode === "review");
  assert.equal(ev.length, 1, "答对记入证据");
  assert.equal(ev[0].kpId, "kp1");
  assert.equal(ev[0].verdict, "correct");
  const card = s.reviews.filter(x => x.kpId === "kp1")[0];
  assert.equal(card.lastResult, "correct", "客观结果单独记录");
  assert.equal(card.lastGrade, undefined, "客观结果不冒充自评");
  assert.equal(card.interval, 3, "客观正确走统一阶梯 1→3");
  assert.equal(card.due, env.E.reviewDueAt(NOW + 10, 3));
  assert.equal(env.E.reviewThreadForGroup(RUN, [TUTOR, "林冲"]), null, "答完线程关闭");
  const r2 = await env.E.reviewAnswer("doe-interaction", "再说一句", NOW + 11);
  assert.equal(r2.handled, false, "关闭后同修不接管普通群聊");
});

t("群聊回复判分：答错只记证据不改复习卡；无 LLM 明确未判", async () => {
  const base = loadEngine({ role: false });
  seedWorld(base.store);
  seedGroup(base.E, base.store, [TUTOR, "林冲"]);
  seedCompleted(base.E, NOW);
  await base.E.reviewAfterClass("doe-interaction", NOW);

  const wrong = loadEngine({ store: base.store, fetch: mockFetch(() => reply(JSON.stringify({
    verdict: "wrong", feedback: "还没接住，先回去看结论。", hint: ""
  }))) });
  const r = await wrong.E.reviewAnswer("doe-interaction", "不知道", NOW + 10);
  assert.equal(r.verdict, "wrong");
  const s = wrong.E.load();
  assert.equal(s.evidence.filter(e => e.mode === "review").length, 1);
  const card = s.reviews.filter(x => x.kpId === "kp1")[0];
  assert.equal(card.interval, 1, "答错重置为 1 天");
  assert.equal(card.lastResult, "wrong", "客观答错单独记录");
  assert.equal(card.lastGrade, undefined);
  assert.equal(card.due, wrong.E.reviewDueAt(NOW + 10, 1), "答错也有下次排期");
  assert(r.reply.content.includes("没接住"));

  const base2 = loadEngine({ role: false });
  seedWorld(base2.store);
  seedGroup(base2.E, base2.store, [TUTOR, "林冲"]);
  seedCompleted(base2.E, NOW);
  await base2.E.reviewAfterClass("doe-interaction", NOW);
  const noLLM = loadEngine({ store: base2.store, role: false });
  const r2 = await noLLM.E.reviewAnswer("doe-interaction", "我的想法", NOW + 10);
  assert.equal(r2.handled, true, "无 LLM 也收下回复，不卡住群聊");
  assert.equal(r2.verdict, "unjudged");
  assert.equal(r2.judgeSource, "none");
  assert.equal(noLLM.E.load().reviews[0].lastGrade, undefined, "未判不动复习卡");
});

t("中途下课：不发完成卡、按本次开课只发一轮", async () => {
  const env = loadEngine({ role: false });
  seedWorld(env.store);
  const key = seedGroup(env.E, env.store, [TUTOR, "林冲"]);
  env.E.start(NOW);
  const r = await env.E.takeBreak(undefined, NOW + 5);
  assert.equal(r.status, "posted");
  assert.equal(env.E.load().completedAt, 0, "中途下课不把课标成完成");
  const h = storeHist(env.store, key).filter(m => m.studyReview);
  assert(h.length >= 1, "发了复盘");
  const before = h.length;
  const r2 = await env.E.takeBreak(undefined, NOW + 6);
  assert.equal(r2.skipped, "already");
  assert.equal(storeHist(env.store, key).filter(m => m.studyReview).length, before, "同一次课不重发");
});

t("开关关：默认开，关掉后不往群聊发，落 off 状态", async () => {
  const env = loadEngine({ role: false });
  seedWorld(env.store);
  const key = seedGroup(env.E, env.store, [TUTOR, "林冲"]);
  seedCompleted(env.E, NOW);
  assert.equal(env.E.reviewChatOn(), true, "默认开");
  env.E.setReviewChatOn(false);
  const r = await env.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r.skipped, "off");
  assert.equal(storeHist(env.store, key).filter(m => m.studyReview).length, 0, "不发消息");
  assert.equal(env.E.reviewChatOf("doe-interaction").status, "off");
  env.E.setReviewChatOn(true);
  assert.equal(env.E.reviewChatOn(), true);
});

t("无群聊降级：不报错不发消息，落到导师本地课后卡", async () => {
  const env = loadEngine({ role: false });
  seedWorld(env.store);
  seedCompleted(env.E, NOW);
  const r = await env.E.reviewAfterClass("doe-interaction", NOW);
  assert.equal(r.skipped, "no-group");
  assert.equal(env.E.reviewChatOf("doe-interaction").status, "inbox");
  assert.equal(env.E.afterInboxFor("doe-interaction").length, 1, "无群也留一条本地导师留言");
  const s = env.E.load();
  assert(s.afterCard && s.afterCard.conclusion, "课后卡照旧生成");
});

t("消息入口与页面接线：入口转义、开关默认开、下课按钮与发送钩子存在", () => {
  const env = loadEngine({ role: false });
  const C = loadPage(env.E, env.V, env.store);
  const entry = C.studyMsgEntryHTML({
    review: true,
    lesson: { id: "doe-interaction');alert(1)//", title: "<img src=x onerror=alert(1)>" }
  });
  assert(entry.includes("showStudyReview()"), "闪卡入口");
  assert(entry.includes("复习闪卡"));
  assert(entry.includes("回到课程「&lt;img src=x onerror=alert(1)&gt;」"), "课程名转义");
  assert(!entry.includes("<img src=x"), "不输出未转义 HTML");
  assert(entry.includes("doe-interaction\\'"), "课程 id 走 jq 双上下文转义");
  assert.equal(C.studyMsgEntryHTML({}), "");

  const html = C.studyCoursesHTML();
  assert(html.includes("课后群聊复盘：开"), "默认开且可见");
  C.studyToggleReviewChat();
  assert.equal(env.E.reviewChatOn(), false, "开关写入同修键");
  assert(C.studyCoursesHTML().includes("课后群聊复盘：关"));
  assert(typeof C.studyTakeBreak === "function", "中途下课入口存在");

  const s = env.E.start(NOW);
  s.completedAt = NOW;
  s.phase = "done";
  s.afterCard = fakeCard();
  s.reviewChat = { status: "posted", thread: { tutorName: "<b>吴用</b>" } };
  env.E.save(s);
  const doneHTML = C.studyDoneHTML(env.E.load());
  assert(doneHTML.includes("课后复盘已发到这本书的群聊"), "完成页显示去向");
  assert(doneHTML.includes("&lt;b&gt;吴用&lt;/b&gt;"), "导师名转义");

  const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  ["reviewThreadForGroup", "reviewAnswer", "studyReviewGroupReply", "registerGroupChat"].forEach(x =>
    assert(plot.includes(x), "app_plotline 缺：" + x));
  const group = fs.readFileSync(WWW + "/js/app_group.js", "utf8");
  const shelf = fs.readFileSync(WWW + "/js/app_shelf.js", "utf8");
  assert(group.includes("registerGroupChat"), "进群登记");
  assert(shelf.includes("registerGroupChat"), "建群登记");
  const study = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["studyToggleReviewChat", "studyTakeBreak", "课后群聊复盘"].forEach(x =>
    assert(study.includes(x), "app_study 缺：" + x));
  const engine = readStudyAll(WWW);
  ["queueReviewChat", "reviewChatOn", "reviewThreadForGroup", "reviewAnswer", "study-review-chat"].forEach(x =>
    assert(engine.includes(x), "study 引擎缺：" + x));
  assert(engine.includes("if(L.goalType !== \"habit\") queueReviewChat(L.id, now);"), "完成流程排队发复盘");
  const idx = fs.readFileSync(WWW + "/index.html", "utf8");
  assert(idx.indexOf("rp/study.js") > 0 && idx.indexOf("rp/heartbeat.js") > 0, "加载顺序未变");
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
