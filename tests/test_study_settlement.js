/* P0-09 回归：收尾事实先落盘、三类成果引用 evidenceId、同一事件只一篇日记/一条消息、
 * 无群落到导师本地课后卡、pending 可重启重试。先红后绿。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; },
    dump: () => m };
}
function loadEngine(o){
  o = o || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){} };
  ctx.localStorage = o.store || mkStore();
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage };
}
function loadPage(E, store){
  const esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: {}, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { toggle(){}, remove(){} } } }, setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/study_visual.js", "js/app_study.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return ctx;
}
function importedCourse(E, title, nKps){
  const imp = E.importCourse({ title: title, text: "# 甲章\n\n原文一句。\n\n原文二句。" });
  assert(imp.ok, imp.error);
  const items = [
    { title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"] },
    { title: "乙", quote: "原文二句。", conclusion: "结论乙", question: "问乙", hints: ["a", "b", "c"] }
  ].slice(0, nKps || 2);
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);
const NOW = new Date(2026, 2, 7, 12).getTime();

t("课后卡三类成果引用 evidenceId；暂停为未完", () => {
  const { E } = loadEngine();
  const id = importedCourse(E, "甲课", 2);
  const s = E.startLesson(id, NOW - 10000);
  s.completedAt = NOW - 1000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.kps.kp2.state = "stuck";
  s.evidence = [
    { id: "ev-self", kpId: "kp1", stepId: "kp1s1", question: "问甲", answer: "自己推出来", verdict: "correct", mode: "self", independent: true, hintLevel: 0, wasExplained: false, ts: NOW - 3000 },
    { id: "ev-taught", kpId: "kp1", stepId: "kp1s1", question: "复述", answer: "听后接住", verdict: "correct", mode: "taught", wasExplained: true, ts: NOW - 2500 },
    { id: "ev-wrong", kpId: "kp2", stepId: "kp2s1", question: "问乙", answer: "答偏了", verdict: "wrong", mode: "self", independent: true, ts: NOW - 2000 },
    { id: "ev-pending", kpId: "kp2", stepId: "kp2s1", question: "问乙", answer: "断网作答", verdict: "unjudged", pendingJudge: true, mode: "self", ts: NOW - 1500 }
  ];
  E.save(s);
  const card = E.buildAfterCard(E.load(), NOW);
  assert(card.eventId, "事件身份稳定存在");
  assert(card.outcomes && card.outcomes.selfDerived.some(x => x.evidenceId === "ev-self"), "自己推出来的点引用证据");
  assert(card.outcomes.taught.some(x => x.evidenceId === "ev-taught"), "听了讲解的另列");
  assert(card.outcomes.unresolved.some(x => x.evidenceId === "ev-wrong"), "未解决引用原答");
  assert(card.outcomes.pending.some(x => x.evidenceId === "ev-pending"), "待判单独列，不算错");
  assert.equal(card.fullCourseComplete, true);

  /* 暂停（本次 run 结束但整章未完）不冒充完成。 */
  const s2 = E.startLesson(id, NOW + 1000);
  s2.runCompletedAt = NOW + 2000;
  s2.selectedKpIds = ["kp1"];
  E.save(s2);
  const partial = E.buildAfterCard(E.load(), NOW + 2000);
  assert.equal(partial.scopeComplete, true, "本次范围结束");
  assert.equal(partial.fullCourseComplete, false, "整章未完不冒充完成");
  assert(partial.eventId !== card.eventId, "不同课次/事件不串");
});

t("同一事件只一篇日记：重复排队与重试不重复落库", async () => {
  const { E, store } = loadEngine();
  const id = importedCourse(E, "乙课", 1);
  const s = E.startLesson(id, NOW - 10000);
  s.completedAt = NOW - 1000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.diary = { completedAt: s.completedAt, at: s.completedAt, status: "pending", entryId: "", source: "" };
  s.evidence = [{ id: "ev-1", kpId: "kp1", answer: "我的原话", verdict: "correct", mode: "self", independent: true, ts: NOW - 2000 }];
  E.save(s);
  await E.queueDiary(id, s.completedAt);
  await E.queueDiary(id, s.completedAt);
  await E.retrySettlement(id, NOW);
  const db = JSON.parse(store.getItem(E.DIARY_KEY));
  assert.equal(db.entries.length, 1, "同一完成事件只写一篇日记");
  const card = E.buildAfterCard(E.load(), NOW);
  assert.equal(db.entries[0].eventId, card.eventId, "日记带同一事件 ID");
  assert.equal(E.load().diary.eventId, card.eventId);
});

t("无群聊：落到导师本地课后卡，重复结算不重复消息", async () => {
  const { E, store } = loadEngine();
  const id = importedCourse(E, "丙课", 1);
  const s = E.startLesson(id, NOW - 10000);
  s.completedAt = NOW - 1000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.evidence = [{ id: "ev-2", kpId: "kp1", answer: "换到新情境我也会先看这一步", verdict: "correct", mode: "self", independent: true, ts: NOW - 2000 }];
  E.save(s);
  const r1 = await E.reviewAfterClass(id, NOW);
  assert.equal(r1.skipped, "no-group");
  const inbox1 = E.afterInboxFor(id);
  assert.equal(inbox1.length, 1, "无群也留一条导师本地课后卡");
  assert(inbox1[0].eventId === E.buildAfterCard(E.load(), NOW).eventId, "消息关联同一事件");
  assert(inbox1[0].text.includes("换到新情境我也会先看这一步"), "引用用户原话");
  await E.reviewAfterClass(id, NOW + 1);
  await E.retrySettlement(id, NOW + 2);
  assert.equal(E.afterInboxFor(id).length, 1, "同一事件只一条消息");
  const raw = JSON.parse(store.getItem(E.AFTER_INBOX_KEY));
  assert.equal(raw.length, 1);
});

t("事实未落盘不永久投递；修复后重试恢复 pending 且仍只一条", async () => {
  const { E, store } = loadEngine();
  const id = importedCourse(E, "丁课", 1);
  const s = E.startLesson(id, NOW - 10000);
  s.completedAt = NOW - 1000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.diary = { completedAt: s.completedAt, at: s.completedAt, status: "pending", entryId: "", source: "" };
  s.evidence = [{ id: "ev-3", kpId: "kp1", answer: "未落盘也要先保住原话", verdict: "correct", mode: "self", independent: true, ts: NOW - 2000 }];
  s.lastSave = { ok: true, durableSaved: false, at: NOW - 1000 };
  E.save(s); /* 落盘内容里仍保留 durableSaved=false 的事实标记 */
  assert.equal(E.load().lastSave.durableSaved, false);

  const setItem = store.setItem.bind(store);
  store.setItem = () => { const e = new Error("quota"); e.name = "QuotaExceededError"; throw e; };
  await E.queueDiary(id, s.completedAt);
  const r = await E.reviewAfterClass(id, NOW);
  assert.equal(r.ok, false, "未落盘不生成永久投递");
  assert.equal(r.reason, "undurable");
  assert.equal(store.getItem(E.DIARY_KEY), null, "没有日记");
  assert.equal(store.getItem(E.AFTER_INBOX_KEY), null, "没有本地课后消息");

  store.setItem = setItem;
  /* 模拟重启：新引擎没有上次会话的内存脏数据，只靠盘上 pending 恢复。 */
  const again = loadEngine({ store });
  const retry = await again.E.retrySettlement(id, NOW);
  assert.equal(retry.ok, true, JSON.stringify(retry));
  assert.equal(again.E.load().diary.status, "written", "pending 日记重试后写成");
  assert.equal(again.E.afterInboxFor(id).length, 1, "本地课后卡重试补投一次");
  await again.E.retrySettlement(id, NOW + 1);
  await again.E.retrySettlement(id, NOW + 2);
  assert.equal(JSON.parse(store.getItem(again.E.DIARY_KEY)).entries.length, 1, "重试不重复日记");
  assert.equal(again.E.afterInboxFor(id).length, 1, "重试不重复消息");
});

t("收尾页显示本地导师课后卡，可展开看原话", () => {
  const { E, store } = loadEngine();
  const id = importedCourse(E, "戊课", 1);
  const s = E.startLesson(id, NOW - 10000);
  s.completedAt = NOW - 1000;
  s.phase = "done";
  s.kps.kp1.state = "derived";
  s.afterCard = E.buildAfterCard(s, NOW);
  E.save(s);
  return E.reviewAfterClass(id, NOW).then(() => {
    const page = loadPage(E, store);
    const html = page.studyDoneHTML(E.load());
    assert(html.includes("导师课后留言"), "无群时显示本地导师留言");
    assert(html.includes("我的原话") === false, "不凭空造原话");
    assert(html.includes("<details") || html.includes("study-inbox"), "课后卡可展开");
    assert(html.includes("自己推出来") || html.includes("本次成果"), "保留三类成果视图");
  });
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
