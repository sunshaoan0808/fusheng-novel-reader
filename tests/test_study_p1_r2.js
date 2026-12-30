/* P1-r2（2026-12-14）：费曼复述 / 错题本 / 闪卡三来源与抽样验证 /
 * 动态计划偏差重规划与中断恢复 / FSRS 离线评估与影子间隔 / 导师学科视角层。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { loadStudyFiles } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;
const NOW = new Date(2026, 11, 14, 10).getTime();

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadEngine(o){
  o = o || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: o.store || mkStore() };
  if(o.role) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? o.role : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  if(o.cards){
    vm.runInContext(fs.readFileSync(WWW + "/data/classic_tutors/index.js", "utf8"), ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/classic_tutors.js", "utf8"), ctx);
  }
  loadStudyFiles(ctx, WWW);
  return { E: vm.runInContext("ND_STUDY", ctx), ctx, store: ctx.localStorage };
}
function reply(obj){
  const content = typeof obj === "string" ? obj : JSON.stringify(obj);
  return { ok: true, status: 200, json: async () => ({ choices: [{ message: { content } }] }) };
}
function mockFetch(handler){
  const calls = [];
  const f = function(url, opts){
    const body = JSON.parse(opts.body);
    calls.push({ url, body, opts });
    return Promise.resolve(handler(body.messages[0].content, calls.length));
  };
  f.calls = calls;
  return f;
}
function importedCourse(E, title, n){
  const text = "# 章\n\n" + title + "原文一句。\n\n" + title + "原文二句。";
  const imp = E.importCourse({ title, text });
  assert(imp.ok, imp.error);
  const items = [];
  for(let i = 0; i < (n || 2); i++){
    items.push({
      title: title + "点" + (i + 1),
      quote: i ? title + "原文二句。" : title + "原文一句。",
      conclusion: "结论" + (i + 1), question: "问" + (i + 1) + "？", hints: ["a", "b", "c"]
    });
  }
  const ap = E.applyExtraction(imp.course.id, items, { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
function answerOfExpect(expect){
  if(!expect) return "我的回答";
  if(expect.type === "number") return String((expect.values || [expect.value])[0]);
  if(expect.type === "keywords") return ((expect.all || expect.any || [])[0]) || "依赖它的取值";
  return "我的回答";
}
function seedReviews(E, courseId, list){
  const s = E.startLesson(courseId, NOW - 10 * DAY);
  assert(s, "开课失败");
  s.reviews = list.map((r, i) => Object.assign({
    id: "rev-" + courseId + "-" + (i + 1), kpId: "kp" + (i + 1), kpTitle: "点" + (i + 1),
    interval: 1, due: NOW - DAY, status: "pending", createdAt: NOW - 10 * DAY
  }, r));
  E.save(s);
  return s;
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("访问：冷启动读错不写，恢复后中断提示仍在", () => {
  const { E, store } = loadEngine();
  E.studyVisit(NOW);
  assert(E.studyVisit(NOW + 10 * DAY).interrupted);
  const key = E.PLAN_KEY, get = store.getItem, set = store.setItem, before = get(key);
  assert(JSON.parse(before).interruptedAt);
  let writes = 0;
  store.getItem = k => { if(k === key) throw Error("read"); return get(k); };
  store.setItem = (k,v) => { if(k === key) writes++; set(k,v); };
  const cold = loadEngine({ store }).E;
  const r = cold.studyVisit(NOW + 11 * DAY);
  assert.strictEqual(writes, 0);
  assert.strictEqual(get(key), before);
  assert(!r.ok && r.error && !r.durableSaved);
  store.getItem = get;
  const retry = cold.studyVisit(NOW + 11 * DAY);
  assert(retry.ok && retry.interrupted && retry.daysAway === 1);
});
t("访问：首次建键", () => {
  const { E, store } = loadEngine();
  const r = E.studyVisit(NOW);
  assert(r.ok && r.durableSaved && !r.error);
  assert.strictEqual(JSON.parse(store.getItem(E.PLAN_KEY)).lastVisit, NOW);
});
t("访问：拒写如实返回", () => {
  const { E, store } = loadEngine();
  store.setItem = () => { throw Error("quota"); };
  const r = E.studyVisit(NOW);
  assert.strictEqual(r.ok, false);
  assert(r.error && !r.durableSaved);
});
t("访问：解析失败不覆盖", () => {
  const { E, store } = loadEngine();
  store.setItem(E.PLAN_KEY, "{");
  const r = E.studyVisit(NOW);
  assert.strictEqual(store.getItem(E.PLAN_KEY), "{");
  assert(!r.ok && r.error && !r.durableSaved);
});

t("导师学科视角层：历史卡按卡内 lens；只进教学/出题 prompt，不进判分", () => {
  const { E } = loadEngine({ cards: true });
  E.startLesson("doe-interaction", NOW);
  const set = E.setCourseTutor("doe-interaction", "historical:feynman");
  assert.equal(set.ok, true, set.error);
  const p = E.tutorPersonaFor(E.lessonById("doe-interaction"));
  assert.equal(p.name, "费曼");
  const lens = E.subjectLensOf(p);
  assert.equal(lens.subject, "物理学方法");
  assert(lens.evidenceStandard.includes("可检验"), lens.evidenceStandard);
  assert(lens.signatureQuestions.length >= 2);
  assert.equal(lens.source, "card");
  const tutor = E.buildTutorPrompt(E.load(), {});
  assert(tutor.includes("【学科视角】"), "主讲 prompt 应带学科视角");
  assert(tutor.includes("物理学方法"));
  assert(tutor.includes("不改变判分标准"));
  const judge = E.buildJudgePrompt(E.load(), "我的答案");
  assert(!judge.includes("【学科视角】"), "判分不注入学科视角，防止换导师改口径");
  assert(judge.includes("判定标准与导师无关"));
  /* 小说导师/默认导师也有一层通用视角，不抛错。 */
  E.setCourseTutor("doe-interaction", "");
  const fallback = E.subjectLensOf(E.tutorPersonaFor(E.lessonById("doe-interaction")));
  assert.equal(fallback.subject, "通用");
  assert(fallback.evidenceStandard.includes("例子"));
});

t("费曼复述无模型：原答存为待判、缺口自检、独立性与掌握都不升级、同 attempt 幂等", async () => {
  const { E } = loadEngine({ role: false });
  E.startLesson("doe-interaction", NOW);
  const before = E.load().evidence.length;
  const masteryBefore = E.masteryOf("doe-interaction", "kp1", NOW);
  const r = await E.submitTeachback("doe-interaction",
    "B 低的时候 A 升高，结果掉了 4。比如两个班对比，说明了条件效果，但超过这张表就不成立。",
    NOW + 1, { attemptId: "tb-1" });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.verdict, "unjudged");
  assert.equal(r.pendingJudge, true);
  assert.equal(r.judgeSource, "none");
  assert(r.missing.length > 0, "无模型也要给出可自检的缺口");
  assert(r.retellPrompt && r.retellPrompt.indexOf("只重讲") === 0);
  const s = E.load();
  assert.equal(s.evidence.length, before + 1);
  const ev = s.evidence[s.evidence.length - 1];
  assert.equal(ev.mode, "teachback");
  assert.equal(ev.evidenceType, "teachback");
  assert.equal(ev.independent, false, "复述不能冒充独立作答");
  assert.equal(ev.wasExplained, true);
  assert.equal(ev.pendingJudge, true);
  assert.equal(E.masteryOf("doe-interaction", "kp1", NOW), masteryBefore, "复述不升级掌握");
  const again = await E.submitTeachback("doe-interaction", "另一段复述", NOW + 2, { attemptId: "tb-1" });
  assert.equal(again.duplicate, true);
  assert.equal(E.load().evidence.length, before + 1, "同 attempt 不重复写证据");
  const empty = await E.submitTeachback("doe-interaction", "   ", NOW + 3);
  assert.equal(empty.ok, false);
});

t("费曼复述有模型：correct 但仍有缺口降为 partial；缺口与判定版本落账", async () => {
  const f = mockFetch(() => reply({ verdict: "correct", missing: ["缺一个边界"], feedback: "讲得清楚，但边界没说。" }));
  const { E } = loadEngine({ role: { base: "https://mock.test/v1", key: "sk-test", model: "mock" }, fetch: f });
  E.startLesson("doe-interaction", NOW);
  const r = await E.submitTeachback("doe-interaction",
    "B 低时 A 升一档，结果少了 4；比如做实验时换一张表，结论可能就变了。",
    NOW + 1, { attemptId: "tb-llm" });
  assert.equal(r.ok, true, r.error);
  assert.equal(r.verdict, "partial", "有缺口不得判满");
  assert(r.missing.includes("缺一个边界"));
  assert.equal(f.calls.length, 1);
  assert(f.calls[0].body.messages[0].content.includes("费曼复述"), "prompt 应说明复述任务");
  const ev = E.load().evidence.slice(-1)[0];
  assert.equal(ev.judgeSource, "llm");
  assert(ev.judgements.length >= 1);
  assert(ev.missingCriteria.includes("缺一个边界"));
});

t("错题本：自动入册、同点同版本同错因合并、错因分类、待判排除", async () => {
  const { E } = loadEngine({ role: false });
  E.startLesson("doe-interaction", NOW);
  const wrong = await E.answer("-5", NOW + 1);
  assert.equal(wrong.verdict, "wrong");
  await E.answer("-6", NOW + 2);
  let s = E.load();
  /* 待判证据不得入册。 */
  s.evidence.push({ id: "pending-1", kpId: "kp1", kpVersion: 0, stepId: "kp1s1",
    answer: "待判", verdict: "unjudged", pendingJudge: true, mode: "self", ts: NOW + 3 });
  E.save(s);
  let book = E.wrongbook(NOW + 4);
  assert.equal(book.total, 1, "同一知识点/版本/错因只一条");
  const e1 = book.entries[0];
  assert.equal(e1.kpId, "kp1");
  assert.equal(e1.count, 2, "两次错答合并在同一条");
  assert.equal(e1.kind, "value");
  assert.equal(e1.status, "open");
  assert.equal(book.open, 1);
  /* 方向相反单独归类。 */
  await E.answer("4", NOW + 5);
  book = E.wrongbook(NOW + 6);
  const direction = book.entries.filter(x => x.kind === "direction")[0];
  assert(direction, "应识别方向相反");
  assert.equal(direction.count, 1);
  assert.equal(book.byKind.value, 1);
  assert.equal(book.byKind.direction, 1);
  /* 旧证据没有 misconceptionKind 时也能读取分类。 */
  s = E.load();
  s.evidence.push({ id: "legacy-1", kpId: "kp1", kpVersion: 0, stepId: "kp1s2",
    answer: "跟 B 无关", verdict: "wrong", mode: "self", ts: NOW + 7 });
  E.save(s);
  book = E.wrongbook(NOW + 8);
  assert(book.entries.some(x => x.kind === "concept"), "关键词否定应归概念混淆");
});

t("错题换例重练：两次不同本地日独立答对才归档；同日重复不算", async () => {
  const { E } = loadEngine({ role: false });
  E.startLesson("doe-interaction", NOW);
  await E.answer("4", NOW + 1); /* 方向相反 */
  const entry = E.wrongbook(NOW + 2).entries[0];
  assert.equal(entry.kind, "direction");
  const r1 = E.retryWrongEntry(entry.id, NOW + 3);
  assert.equal(r1.ok, true, r1.error);
  assert.equal(r1.retry.lessonId, "doe-interaction");
  assert(r1.retry.question.includes("换个例子"));
  assert.equal(answerOfExpect(r1.retry.expect), "4", "换例应把方向反过来");
  const s1 = await E.submitWrongRetry(r1.retry.lessonId, r1.retry.id, "4", NOW + 4);
  assert.equal(s1.verdict, "correct", s1.feedback);
  assert.equal(s1.resolved, false, "第一次答对还不能归档");
  assert.equal(s1.entry.retryDays.length, 1);
  /* 同一天再换一例答对：仍只有一个本地日。 */
  const r2 = E.retryWrongEntry(entry.id, NOW + 5);
  const s2 = await E.submitWrongRetry(r2.retry.lessonId, r2.retry.id, "4", NOW + 6);
  assert.equal(s2.resolved, false);
  assert.equal(s2.entry.retryDays.length, 1);
  /* 隔日独立再答对：归档。 */
  const r3 = E.retryWrongEntry(entry.id, NOW + DAY + 1);
  const s3 = await E.submitWrongRetry(r3.retry.lessonId, r3.retry.id, "4", NOW + DAY + 2);
  assert.equal(s3.verdict, "correct");
  assert.equal(s3.resolved, true, "两个不同本地日独立答对应归档");
  assert.equal(s3.entry.status, "resolved");
  const ev = E.load().evidence.filter(x => x.retryOf === entry.id);
  assert.equal(ev.length, 3);
  assert(ev.every(x => x.mode === "retry" && x.reExample === true && x.independent === true));
  /* 待判的重练不归档。 */
  const r4 = E.retryWrongEntry(entry.id, NOW + 2 * DAY);
  assert.equal(r4.ok, true);
});

t("闪卡三来源：课堂卡带版本、手写卡无标准只自评、错题卡可换例", async () => {
  const { E } = loadEngine({ role: false });
  const cid = importedCourse(E, "闪卡课", 2);
  E.startLesson(cid, NOW - 1000);
  let s = E.load();
  const L = E.lessonById(cid);
  const kp = L.kps[0];
  const classroom = E.ensureReviewCard(s, L, kp, NOW);
  E.save(s);
  assert.equal(classroom.source, "classroom");
  assert(classroom.contentVersion && classroom.contentVersion.indexOf("c") === 0);
  assert(classroom.front && classroom.back);
  let decks = E.deckOverview(NOW);
  assert(decks.decks.some(d => d.deckId === cid && d.classroom === 1));

  const manual = E.addManualCard({ lessonId: cid, front: "手写正面", back: "手写背面" }, NOW);
  assert.equal(manual.ok, true, manual.error);
  assert.equal(manual.card.source, "manual");
  const selfOnly = await E.answerReviewCard(cid, manual.card.id, "我的回答", NOW + 1);
  assert.equal(selfOnly.ok, false);
  assert.equal(selfOnly.selfOnly, true, "无标准手写卡只能自评");
  const graded = E.gradeReview(cid, manual.card.id, "remember", NOW + 2);
  assert.equal(graded.ok, true, graded.error);
  assert.equal(graded.state, "manual");
  const cards = E.deckCardsOf(cid, NOW + 3);
  assert(cards.some(c => c.id === manual.card.id && c.source === "manual" && c.sourceLabel === "手写"));

  const updated = E.updateManualCard(cid, manual.card.id, { standard: "标准答案" }, NOW + 4);
  assert.equal(updated.ok, true, updated.error);
  assert.notEqual(updated.card.contentVersion, manual.card.contentVersion, "改标准答案要升版本");
  const withStd = E.addManualCard({ lessonId: cid, front: "带标准正面", back: "带标准背面", standard: "标准答案" }, NOW + 5);
  assert.equal(withStd.ok, true, withStd.error);
  const judged = await E.answerReviewCard(cid, withStd.card.id, "标准答案", NOW + 6);
  assert.equal(judged.pendingJudge, true, "无模型时开放判分先存待判");
  assert.equal(judged.verdict, "unjudged");

  /* 错题卡：从错题本一键入卡，自带换例题面与冻结规则。 */
  const doe = E.startLesson("doe-interaction", NOW + 10) ? "doe-interaction" : "";
  assert(doe);
  await E.answer("4", NOW + 11);
  const entry = E.wrongbook(NOW + 12).entries[0];
  const mc = E.addMistakeCard(entry.id, NOW + 13);
  assert.equal(mc.ok, true, mc.error);
  assert.equal(mc.card.source, "mistake");
  assert.equal(mc.card.entryId, entry.id);
  assert(mc.card.front.includes("换个例子"));
  const again = E.addMistakeCard(entry.id, NOW + 14);
  assert.equal(again.duplicate, true, "同一错题不重复建待复习卡");
  const mist = await E.answerReviewCard("doe-interaction", mc.card.id, answerOfExpect(mc.card.expect), NOW + 15);
  assert.equal(mist.verdict, "correct", mist.feedback);
  assert.equal(mist.card.source, "mistake");
  /* 同 kpId 的错题卡不能被课堂建卡顺手改成课堂原问。 */
  const Ld = E.lessonById("doe-interaction");
  const sNow = E.load();
  const freshClassroom = E.ensureReviewCard(sNow, Ld, Ld.kps[0], NOW + 16);
  E.save(sNow);
  assert.equal(freshClassroom.source, "classroom");
  assert.notEqual(freshClassroom.id, mc.card.id, "课堂卡不能用错题卡顶替");
  assert.equal(E.readSession("doe-interaction").reviews.filter(r => r.id === mc.card.id)[0].front,
    mc.card.front, "错题卡题面不被课堂建卡覆盖");
  /* 错题卡的版本按冻结的换例题算，抽样不得把它误判成旧版本。 */
  const sampled = E.sampleVerify("doe-interaction", { ratio: 1, now: NOW + 16 });
  const mItem = sampled.items.filter(x => x.cardId === mc.card.id)[0];
  assert(mItem && mItem.status === "ok", JSON.stringify(mItem));
  assert(!(mItem.reasons || []).includes("stale"), "错题卡不因课堂题面不同而判旧版本");
});

t("闪卡抽样验证：题面泄题/版本过旧会暂停并退出到期队列；修复后恢复", () => {
  const { E } = loadEngine({ role: false });
  const cid = importedCourse(E, "抽样课", 2);
  E.startLesson(cid, NOW - 1000);
  let s = E.load();
  const L = E.lessonById(cid);
  const card = E.ensureReviewCard(s, L, L.kps[0], NOW);
  card.due = NOW - 1;
  card.contentVersion = "c-old";
  E.save(s);
  const leak = E.addManualCard({ lessonId: cid, front: "答案是五个自由度", back: "五个自由度", standard: "五个自由度" }, NOW);
  assert.equal(leak.ok, true, leak.error);
  const beforeDue = E.dueReviewCards(NOW).length;
  assert(beforeDue >= 1);
  const rep = E.sampleVerify(cid, { ratio: 1, now: NOW + 1 });
  assert.equal(rep.ok, true, rep.error);
  assert.equal(rep.bad >= 2, true, JSON.stringify(rep.items));
  const stale = rep.items.filter(x => x.cardId === card.id)[0];
  assert(stale && stale.reasons.includes("stale"));
  const leakItem = rep.items.filter(x => x.cardId === leak.card.id)[0];
  assert(leakItem && leakItem.reasons.includes("leak"));
  const after = E.deckCardsOf(cid, NOW + 2);
  assert.equal(after.filter(c => c.suspended).length >= 2, true);
  assert(!E.dueReviewCards(NOW + 3).some(c => c.id === leak.card.id), "暂停卡不得进入到期队列");
  const repaired = E.repairCard(cid, card.id, NOW + 4);
  assert.equal(repaired.ok, true, repaired.error);
  const fixed = E.deckCardsOf(cid, NOW + 5).filter(c => c.id === card.id)[0];
  assert.equal(fixed.suspended, false);
  assert.equal(fixed.contentVersion, fixed.currentVersion);
  /* 手写卡泄题需要改题面，不能靠「修复」假装通过。 */
  const manualRepair = E.repairCard(cid, leak.card.id, NOW + 6);
  assert.equal(manualRepair.ok, false, "未改题面不得解除暂停");
  const removed = E.removeCard(cid, leak.card.id, NOW + 7);
  assert.equal(removed.ok, true);
});

t("计划偏差：落后 3 天发建议；接受才升 revision 并裁剪今日路线；有冷却", () => {
  const { E } = loadEngine({ role: false });
  const cid = importedCourse(E, "计划课", 2);
  seedReviews(E, cid, [{ due: NOW - 4 * DAY }, { due: NOW - 1 * DAY }]);
  const dev = E.planDeviation(NOW);
  assert.equal(dev.behindDays >= 3, true, JSON.stringify(dev));
  assert.equal(dev.needsReplan, true);
  const prop = E.proposePlanChange(NOW);
  assert.equal(prop.ok, true);
  assert(prop.proposal && prop.proposal.revision === dev.revision);
  const rawPlanned = E.getTodaySlice({ now: NOW, ignorePlan: true }).planned;
  assert(rawPlanned.length > 1);
  const accepted = E.acceptPlan(prop.proposal.revision, NOW + 1);
  assert.equal(accepted.ok, true, accepted.error);
  const planned = E.getTodaySlice({ now: NOW + 2 });
  const deferredIds = accepted.plan.deferTaskIds;
  assert.deepStrictEqual(Array.from(planned.planned, t => t.taskId), Array.from(rawPlanned.filter(t => !deferredIds.includes(t.taskId)), t => t.taskId), "只顺延承诺的任务，不按位置截断");
  assert.equal(!!planned.planApplied, rawPlanned.some(t => deferredIds.includes(t.taskId)));
  /* 顺延项在全部待办里仍可点回原处，并显示为 deferred。 */
  assert.equal(planned.tasks.some(t => t.status === "deferred"), rawPlanned.some(t => deferredIds.includes(t.taskId)));
  assert.equal(E.readPlan().revision, accepted.plan.revision);
  /* 掌握与 due 不被计划改写。 */
  const s = E.readSession(cid);
  assert.equal(s.reviews[0].due, NOW - 4 * DAY);
  const cool = E.proposePlanChange(NOW + 3);
  assert.equal(cool.cooldown, true);
  assert.equal(E.acceptPlan(prop.proposal.revision, NOW + 4).conflict, true, "旧 revision 不接受");
  const cleared = E.clearPlan(NOW + 5);
  assert.equal(cleared.ok, true);
  assert(E.getTodaySlice({ now: NOW + 6 }).planned.length > 1);
});

t("中断恢复：离开 7 天可选两问诊断；接受不补作业、不改掌握", () => {
  const { E } = loadEngine({ role: false });
  const cid = importedCourse(E, "恢复课", 2);
  seedReviews(E, cid, [{ due: NOW - DAY }, { due: NOW - 2 * DAY }]);
  E.studyVisit(NOW - 10 * DAY);
  const visit = E.studyVisit(NOW);
  assert.equal(visit.daysAway, 10);
  assert.equal(visit.interrupted, true);
  const rec = E.recoveryPlan(NOW + 1);
  assert.equal(rec.interrupted, true);
  assert.equal(rec.daysAway, 10);
  assert.equal(rec.tasks.length, 2);
  assert(rec.tasks[0].target && rec.tasks[0].target.courseId);
  const masteryBefore = E.masteryOf(cid, "kp1", NOW + 2);
  const accepted = E.acceptRecovery(NOW + 2);
  assert.equal(accepted.ok, true, accepted.error);
  assert.equal(E.recoveryPlan(NOW + 3).accepted, true);
  assert.equal(E.masteryOf(cid, "kp1", NOW + 4), masteryBefore, "恢复不改变掌握等级");
  /* 接受后下一次跨日到访结束中断横幅，不再反复提示上次离开天数。 */
  const nextDay = E.studyVisit(NOW + DAY + 2);
  assert.equal(nextDay.interrupted, false);
  assert.equal(E.recoveryPlan(NOW + DAY + 3).interrupted, false);
  /* 不足 7 天不触发。 */
  const fresh = loadEngine({ role: false }).E;
  fresh.studyVisit(NOW - 3 * DAY);
  assert.equal(fresh.studyVisit(NOW).interrupted, false);
});

t("FSRS：离线评估给出校准对比；影子不改实际 due；上线入口继续关闭", async () => {
  const { E } = loadEngine({ role: false });
  const cid = importedCourse(E, "间隔课", 2);
  seedReviews(E, cid, [{ due: NOW - DAY }]);
  /* 用真实排期写入 history：隔天一次、记得/忘了交替。 */
  for(let i = 0; i < 14; i++){
    const card = E.readSession(cid).reviews[0];
    E.gradeReview(cid, card.id, i % 3 === 0 ? "forgot" : "remember", NOW + i * DAY);
  }
  const ev = E.fsrsEvaluate();
  assert.equal(ev.ok, true);
  assert.equal(ev.insufficient, false, JSON.stringify(ev));
  assert(ev.samples >= 4);
  assert(typeof ev.fsrs.brier === "number" && typeof ev.baseline.brier === "number");
  assert(typeof ev.fsrs.logLoss === "number");
  assert(typeof ev.recommend === "boolean");
  assert(ev.burden && ev.burden.reviews === ev.samples);
  assert.equal(E.fsrsRetrievability(0, 5), 1);
  assert(E.fsrsRetrievability(5, 5) < E.fsrsRetrievability(1, 5));
  const cardBefore = JSON.parse(JSON.stringify(E.readSession(cid).reviews[0]));
  const shadow = E.fsrsShadow(NOW + 20 * DAY);
  assert.equal(shadow.dueCards >= 1, true, JSON.stringify(shadow));
  assert(shadow.items[0].fsrsInterval >= 1);
  const cardAfter = E.readSession(cid).reviews[0];
  assert.equal(cardAfter.due, cardBefore.due, "影子计算不得改实际 due");
  /* FSRS 回放从 history.intervalBefore 起步；改动当前 interval 不得把同一历史再累计一次。 */
  const seeded = E.readSession(cid);
  seeded.reviews.push({ id: "shadow-history", kpId: "kp2", kpTitle: "点2", status: "pending",
    due: NOW - 1, interval: 7, createdAt: NOW - 10 * DAY,
    history: [
      { at: NOW - 10 * DAY, signal: "remember", intervalBefore: 1, intervalAfter: 3 },
      { at: NOW - 6 * DAY, signal: "forgot", intervalBefore: 3, intervalAfter: 1 },
      { at: NOW - 2 * DAY, signal: "remember", intervalBefore: 1, intervalAfter: 3 }
    ] });
  E.save(seeded);
  const shadowA = E.fsrsShadow(NOW).items.filter(x => x.reviewId === "shadow-history")[0];
  const mutated = E.readSession(cid);
  mutated.reviews.filter(x => x.id === "shadow-history")[0].interval = 60;
  E.save(mutated);
  const shadowB = E.fsrsShadow(NOW).items.filter(x => x.reviewId === "shadow-history")[0];
  assert.equal(shadowA.fsrsInterval, shadowB.fsrsInterval,
    "影子间隔只由历史回放决定，不受当前固定阶梯 interval 重复初始化影响");
  const gate = E.applyFSRS(NOW);
  assert.equal(gate.ok, false);
  assert.equal(gate.reason, "shadow-only");
  assert.equal(E.setFSRSMode("shadow", NOW).mode, "shadow");
  assert.equal(E.fsrsStatus(NOW).mode, "shadow");
  assert(E.fsrsStatus(NOW).shadow, "开启后给出影子摘要");
  assert.equal(E.setFSRSMode("bogus", NOW).mode, "off");
});

(async () => {
  let pass = 0;
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ console.log("FAIL - " + name + ": " + (e && e.stack || e)); process.exitCode = 1; }
  }
  console.log((process.exitCode ? "FAIL" : "PASS") + ": " + pass + "/" + tests.length + " 项");
})();
