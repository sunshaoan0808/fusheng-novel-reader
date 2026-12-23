/* 同修 v6 回归（2026-12-11）：heartbeat 同修摘要接入。
 * dueSummary（到期复习/未完课程/连续天数/今日已学，纯读空安全）、
 * 注入条件（有/无状态、同日复习去重、开关关）、prompt 口吻约束、
 * 主动消息里的闪卡/续课入口接线与转义。LLM 全部 mock，不触真实端点。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES, readStudyAll } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadFull(){
  const store = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of [...STUDY_FILES, "rp/heartbeat.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: ctx.ND_STUDY, V: ctx.ND_STUDY_SVG, HB: ctx.RP_HB, store, ctx };
}
function loadPage(E, V, store, HB){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V, RP_HB: HB, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { remove(){} } } }, setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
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
function importedCourse(E, title){
  const imp = E.importCourse({ title: title || "甲课", text: "# 甲章\n\n原文一句。" });
  assert(imp.ok, "导入应成功");
  const ap = E.applyExtraction(imp.course.id, [{
    title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock-chat" });
  assert(ap.ok, "成课应成功：" + (ap.error || ""));
  return imp.course.id;
}
function seedCompleted(E, id, now, due){
  const s = E.startLesson(id, now - 10000);
  s.completedAt = now - 5000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.reviews = [{
    id: "rev_" + id + "_kp1_1", kpId: "kp1", kpTitle: "甲",
    interval: 1, due: due == null ? now - 1000 : due, status: "pending", createdAt: now - 5000
  }];
  s.evidence = [];
  E.save(s);
  return s;
}
/* 一门未完的内置课 + 一门已完成的导入课（带 1 张到期卡）+ 连续 3 天活动。 */
async function seedStudyState(E, now){
  E.start(now);
  const r = await E.answer("-4", now + 1000);
  assert(r.ok, "内置课第一步应命中");
  const id = importedCourse(E, "甲课");
  seedCompleted(E, id, now, now - 1000);
  E.setLesson("doe-interaction");
  E.noteActivity("doe-interaction", 1, now - 2 * DAY);
  E.noteActivity("doe-interaction", 1, now - DAY);
  E.noteActivity("doe-interaction", 1, now);
  return { importedId: id };
}

const NOW = new Date(2026, 11, 11, 12).getTime(); /* 周五，测试内固定时间 */

let n = 0;
const tests = [];
const t = (name, fn) => { tests.push([name, fn]); };

t("dueSummary：无数据/坏数据返回空摘要，不抛错", () => {
  const { E, store } = loadFull();
  let s = E.dueSummary(NOW);
  assert.equal(s.due, 0);
  assert.equal(s.unfinished, null);
  assert.equal(s.streak, 0);
  assert.equal(s.todayStudied, false);
  assert.equal(s.hasData, false);
  assert.equal(E.remindedToday(NOW), false);

  store.setItem(E.ACTIVITY_KEY, "{坏数据");
  store.setItem(E.COURSES_KEY, "not-json");
  store.setItem(E.REMIND_KEY, "2000-01-01");
  s = E.dueSummary(NOW);
  assert.equal(s.due, 0);
  assert.equal(s.unfinished, null);
  assert.equal(s.streak, 0);
  assert.equal(s.todayStudied, false);
  assert.equal(E.remindedToday(NOW), false, "旧日期不算今天");
});

t("dueSummary：到期复习/未完课程名+步/连续天数/今日已学，且不切当前课", async () => {
  const { E } = loadFull();
  await seedStudyState(E, NOW);
  const activeBefore = E.currentLesson().id;
  const s = E.dueSummary(NOW);
  assert.equal(s.due, 1, "跨课收集到 1 张到期卡");
  assert(s.unfinished, "有未完课程");
  assert.equal(s.unfinished.id, "doe-interaction");
  assert.equal(s.unfinished.title, "DOE 交互作用");
  assert.equal(s.unfinished.step, 1, "与书架口径一致：已走 1/8 步");
  assert.equal(s.unfinished.total, 8);
  assert.equal(s.streak, 3, "连续 3 天");
  assert.equal(s.todayStudied, true);
  assert.equal(s.hasData, true);
  assert.equal(E.currentLesson().id, activeBefore, "dueSummary 只读，不切课");
});

t("studyStreak：今日未学但昨日学过，连续纪录仍延续", () => {
  const { E } = loadFull();
  E.noteActivity("doe-interaction", 1, NOW - DAY);
  E.noteActivity("doe-interaction", 1, NOW - 2 * DAY);
  const s = E.dueSummary(NOW);
  assert.equal(s.todayStudied, false);
  assert.equal(s.streak, 2);
  assert.equal(s.due, 0);
  assert.equal(s.unfinished, null);
});

t("heartbeat 注入：读共享切片选一条可行动任务并绑定 reminderId", async () => {
  const { E, HB, store } = loadFull();
  await seedStudyState(E, NOW);
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: true }));
  const inj = HB.studyInjection(NOW);
  /* P0-10：不再把到期复习和未完课程拼成清单，只选优先级最高的一条。 */
  assert(inj.text.includes("未完课程") && inj.text.includes("DOE 交互作用"), "选未完课程这一条");
  assert(inj.text.includes("接着这一问"), "给可行动的一步");
  assert.equal(inj.due, 0, "本次候选不是复习");
  assert.equal(inj.pendingDue, 0, "决策阶段没有待消耗的到期数");
  assert.equal(inj.unfinished.id, "doe-interaction");
  assert(inj.reminderId && inj.taskId.indexOf("lesson:") === 0, "绑定稳定 task/reminder");
  assert.equal(inj.tutor.name, E.defaultTutorName(), "绑定本课导师");
  assert.equal(E.remindedToday(NOW), false, "仅决策不 ack");
  assert.equal(store.getItem(E.REMIND_KEY), null, "守卫要等真正投递才落盘");
  assert.equal(HB.getCfg().studyRemind, true);
});

t("heartbeat 注入：同日总量去重；到期只剩复习时也只一条", async () => {
  const { E, HB } = loadFull();
  await seedStudyState(E, NOW);
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: true }));
  const first = HB.studyInjection(NOW);
  assert(first.text.includes("未完课程"));
  assert.equal(E.remindedToday(NOW), false, "决策阶段不 ack");
  const retry = HB.studyInjection(NOW);
  assert.equal(retry.reminderId, first.reminderId, "未送达前重试复用同 reminderId");
  E.markReminded(NOW); /* 模拟聊天历史落盘后的 ack */
  assert.equal(HB.studyInjection(NOW).text, "", "同日总量后不再注入第二条");

  const dueOnly = loadFull();
  seedCompleted(dueOnly.E, importedCourse(dueOnly.E, "乙课"), NOW, NOW - 1);
  dueOnly.HB.saveCfg(Object.assign(dueOnly.HB.getCfg(), { studyRemind: true }));
  const card = dueOnly.HB.studyInjection(NOW);
  assert(card.text.includes("到期复习") && card.text.includes("约 1 分钟"), "复习候选写清一步与分钟");
  dueOnly.E.markReminded(NOW);
  assert.equal(dueOnly.HB.studyInjection(NOW).text, "", "同日不再注入");
});

t("heartbeat 注入：无同修状态或开关关时完全不注入", async () => {
  const empty = loadFull();
  empty.HB.saveCfg(Object.assign(empty.HB.getCfg(), { studyRemind: true }));
  assert.equal(empty.HB.studyInjection(NOW).text, "");
  assert(!empty.HB.renderPrompt(["a"], "玩家：你好", "林黛玉").includes("同修"),
    "无状态时 prompt 不出现同修块");

  const { E, HB } = loadFull();
  await seedStudyState(E, NOW);
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: false }));
  assert.equal(HB.studyInjection(NOW).text, "", "开关关闭不注入");
  assert.equal(E.remindedToday(NOW), false, "开关关闭不消耗日期守卫");
});

t("prompt：注入块要求角色自己口吻、不许数字清单/催促说教", async () => {
  const { E, HB } = loadFull();
  await seedStudyState(E, NOW);
  const inj = HB.studyInjection(NOW);
  const p = HB.renderPrompt(["角色是否会主动开启话题"], "玩家：你好", "林黛玉", inj.text);
  ["同修状态", "你自己的口吻自然带一句", "不许报数字清单", "不许催促式说教", "若此刻不适合提，可以完全不提"]
    .forEach(s => assert(p.includes(s), "prompt 缺约束：" + s));
  assert(p.includes(inj.text), "prompt 带本次候选那一条");
  const base = HB.renderPrompt(["角色是否会主动开启话题"], "玩家：你好", "林黛玉");
  assert(!base.includes("同修"), "studyText 为空时保持旧 prompt");
});

t("runCheck：回传 reminderId/taskId/导师；决策不 ack，送达后才 ack", async () => {
  const { E, HB } = loadFull();
  await seedStudyState(E, NOW);
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: true }));
  let prompts = [];
  const complete = async (cfg, ms) => {
    prompts.push(ms[0].content);
    return '{"need":true,"message":"忙完记得回来接着这一问"}';
  };
  const r = await HB.runCheck({ charName: "林黛玉", hist: [{ role: "user", content: "你好", ts: 1 }],
    now: NOW, complete: complete });
  assert(r.ok && r.need);
  assert(prompts[0].includes("未完课程"), "首次 runCheck 注入一条可行动任务");
  assert(r.reminderId && r.taskId, "回传账本身份");
  assert(r.study && r.study.unfinished && r.study.unfinished.id === "doe-interaction", "回传入口信息");
  assert.equal(E.remindedToday(NOW), false, "runCheck 不提前 ack");

  const r2 = await HB.runCheck({ charName: "林黛玉", hist: [{ role: "user", content: "你好", ts: 1 }],
    now: NOW, complete: complete });
  assert.equal(r2.reminderId, r.reminderId, "未送达重试复用同 reminderId");
  assert(prompts[1].includes("未完课程"), "仍未送达可继续生成");
  E.ackReminder(r.reminderId, { now: NOW, messageId: r.messageId });
  const r3 = await HB.runCheck({ charName: "林黛玉", hist: [{ role: "user", content: "你好", ts: 1 }],
    now: NOW, complete: complete });
  assert.equal(r3.study, null, "当天已送达后不再注入");
  assert(!prompts[2].includes("未完课程"), "prompt 不再带同修摘要");
});

t("runCheck：LLM 失败/角色沉默不消耗额度，历史落盘后才 ack", async () => {
  const { E, HB } = loadFull();
  await seedStudyState(E, NOW);
  HB.saveCfg(Object.assign(HB.getCfg(), { studyRemind: true }));
  const base = { charName: "林黛玉", hist: [{ role: "user", content: "你好", ts: 1 }], now: NOW };

  let r = await HB.runCheck(Object.assign({}, base, { complete: async () => { throw new Error("down"); } }));
  assert.equal(r.ok, false);
  assert.equal(E.remindedToday(NOW), false, "调用失败不 ack");

  r = await HB.runCheck(Object.assign({}, base, { complete: async () => "不是 JSON" }));
  assert.equal(r.ok, false);
  assert.equal(E.remindedToday(NOW), false, "解析失败不 ack");

  r = await HB.runCheck(Object.assign({}, base, { complete: async () => '{"need":false,"message":""}' }));
  assert.equal(r.ok, true);
  assert.equal(r.need, false);
  assert.equal(E.remindedToday(NOW), false, "角色选择沉默不 ack");

  r = await HB.runCheck(Object.assign({}, base, { complete: async () => '{"need":true,"message":"回来接着这一问"}' }));
  assert.equal(r.ok, true);
  assert(r.study && r.study.unfinished, "成功后回传入口信息");
  assert.equal(E.remindedToday(NOW), false, "模型成功仍等聊天历史写盘");
  const ack = E.ackReminder(r.reminderId, { now: NOW, messageId: r.messageId });
  assert.equal(ack.ok, true);
  assert.equal(E.remindedToday(NOW), true, "确认送达后才 ack");
});

t("消息入口：闪卡/续课按钮可达且转义，开关默认开、可关", async () => {
  const { E, V, HB, store } = loadFull();
  await seedStudyState(E, NOW);
  const page = loadPage(E, V, store, HB);
  const entry = page.studyMsgEntryHTML({
    due: 2,
    unfinished: { id: "import-x');alert(1)//", title: "<img src=x onerror=alert(1)>", step: 1, total: 3 }
  });
  assert(entry.includes("showStudyReview()"), "闪卡入口");
  assert(entry.includes("复习闪卡 · 2 张"));
  assert(entry.includes("studyOpenLesson("), "续课入口");
  assert(entry.includes("&lt;img src=x onerror=alert(1)&gt;"), "课程名 HTML 转义");
  assert(!entry.includes("<img src=x"), "不输出未转义 HTML");
  assert(entry.includes("import-x\\'"), "课程 id 走 jq 双上下文转义");
  assert.equal(page.studyMsgEntryHTML(null), "");

  const on = page.studyCoursesHTML();
  assert(on.includes("角色提醒我复习：开"), "默认开");
  page.studySetHbRemind(false);
  assert.equal(HB.getCfg().studyRemind, false, "开关写入 heartbeat 配置");
  assert(page.studyCoursesHTML().includes("角色提醒我复习：关"), "关闭后可见");
  page.studySetHbRemind(true);
  assert.equal(HB.getCfg().studyRemind, true);
});

t("页面接线：主动消息带 studyEntry，渲染层挂入口", () => {
  const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
  assert(plot.includes("msg.studyEntry = r.study"), "主动消息写入入口字段");
  const pref = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
  assert(pref.includes("studyMsgEntryHTML(m.studyEntry)"), "渲染层消费入口字段");
  const study = fs.readFileSync(WWW + "/js/app_study.js", "utf8");
  ["studyMsgEntryHTML", "studySetHbRemind", "studyToggleHbRemind", "角色提醒我复习"]
    .forEach(s => assert(study.includes(s), "app_study 缺：" + s));
  const hb = fs.readFileSync(WWW + "/rp/heartbeat.js", "utf8");
  ["studyInjection", "reminderCandidate", "studyRemind"].forEach(s => assert(hb.includes(s), "heartbeat 缺：" + s));
  const studySrc = readStudyAll(WWW);
  ["nd_study_reminders", "ackReminder", "reconcileReminders"].forEach(s => assert(studySrc.includes(s), "study 缺：" + s));
  const idx = fs.readFileSync(WWW + "/index.html", "utf8");
  assert(idx.indexOf("rp/study.js") > 0 && idx.indexOf("rp/heartbeat.js") > 0, "加载顺序未变");
});

(async () => {
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
