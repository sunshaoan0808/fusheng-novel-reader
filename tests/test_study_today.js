/* P0-08 回归：今日切片（最多三张展示/积压数正确）、共享五卡预算、课程导师身份、
 * 首问可续、顺延/缩范围/归档重开不删证据。先红后绿。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadEngine(o){
  o = o || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){} };
  ctx.localStorage = o.store || mkStore();
  ctx.window = ctx; ctx.globalThis = ctx;
  if(o.data) ctx.__DATA__ = o.data;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage, ctx };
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
function importedCourse(E, title){
  const imp = E.importCourse({ title: title, text: "# 甲章\n\n原文一句。\n\n原文二句。\n\n原文三句。\n\n原文四句。" });
  assert(imp.ok, imp.error);
  const ap = E.applyExtraction(imp.course.id, [
    { title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"] },
    { title: "乙", quote: "原文二句。", conclusion: "结论乙", question: "问乙", hints: ["a", "b", "c"] },
    { title: "丙", quote: "原文三句。", conclusion: "结论丙", question: "问丙", hints: ["a", "b", "c"] },
    { title: "丁", quote: "原文四句。", conclusion: "结论丁", question: "问丁", hints: ["a", "b", "c"] }
  ], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
function addReviews(E, lessonId, kpIds, now){
  const s = E.readSession(lessonId);
  kpIds.forEach((kpId, i) => {
    s.reviews.push({
      id: "rv-" + lessonId + "-" + kpId + "-" + i, kpId: kpId, kpTitle: kpId,
      interval: 1, due: now - 1000, status: "pending", createdAt: now - 5000
    });
  });
  E.save(s);
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);
const NOW = new Date(2026, 2, 7, 12).getTime();

t("今日切片：最多展示三条，积压数真实；两课共享五卡预算且都排得进", () => {
  const data = { index: [{ run_id: "run-a", novel: "书甲", characters: ["林冲"] }] };
  const { E } = loadEngine({ data });
  E.startLesson("doe-interaction", NOW);
  assert.equal(E.setCourseTutor("doe-interaction", { name: "林冲" }).ok, true);
  const id = importedCourse(E, "乙课");
  E.startLesson(id, NOW + 10);
  /* 两课共 7 张到期：预算只排 5 张，另一条课仍要出现。 */
  addReviews(E, "doe-interaction", ["kp1", "kp2", "kp3"], NOW);
  addReviews(E, id, ["kp1", "kp2", "kp3", "kp4"], NOW);

  const slice = E.getTodaySlice({ now: NOW, minuteBudget: 20 });
  assert.equal(slice.shown.length, 3, "展示最多三条");
  assert.equal(slice.tasks.length, slice.total, "tasks 即完整积压");
  assert.equal(slice.reviewsDue, 7, "到期总数不被预算截断");
  assert.equal(slice.reviewsPlanned, 5, "全局五卡预算");
  assert.equal(slice.reviewsRemaining, 2, "余卡保留，不伪造清零");
  assert(slice.total >= 9, "两节课次 + 7 张复习都算积压");
  const lessonTasks = slice.tasks.filter(x => x.kind === "lesson");
  assert.equal(lessonTasks.length, 2, "两门未完成课程都进切片");
  const reviewTasks = slice.planned.filter(x => x.kind === "review");
  assert.equal(reviewTasks.length, 5, "复习任务按预算截断");
  assert(new Set(reviewTasks.map(x => x.target.courseId)).size === 2, "两课共享预算且都排得进");
  const doe = lessonTasks.filter(x => x.target.courseId === "doe-interaction")[0];
  assert.equal(doe.tutor.name, "林冲", "导师取本课身份，不用全局当前导师");
  assert.equal(doe.status, "open");
  ["taskId", "kind", "target", "dueLocalDate", "priority", "reason", "status", "revision", "estimatedMinutes"]
    .forEach(k => assert(Object.prototype.hasOwnProperty.call(slice.shown[0], k), "切片字段缺：" + k));
});

t("首问未答也进切片；顺延改变待办但链接仍能回目标", () => {
  const { E } = loadEngine();
  E.startLesson("doe-interaction", NOW);
  let slice = E.getTodaySlice({ now: NOW });
  const task = slice.tasks.filter(x => x.kind === "lesson")[0];
  assert(task && task.target.courseId === "doe-interaction");
  assert(task.reason.includes("第一问") || task.reason.includes("还没答"), "首问卡住也要能续");
  assert.equal(task.target.lessonRunId, E.readSession("doe-interaction").lessonRunId, "深链带课次身份");

  const d = E.deferLesson("doe-interaction", 1, NOW);
  assert.equal(d.ok, true);
  assert.equal(d.deferredUntil, E.reviewDueAt(NOW, 1));
  slice = E.getTodaySlice({ now: NOW + 1000 });
  assert(!slice.shown.some(x => x.kind === "lesson"), "顺延后不再推这一节");
  assert(!slice.tasks.some(x => x.kind === "lesson" && x.status === "open"), "开放待办移除");
  assert(slice.deferred.some(x => x.target.courseId === "doe-interaction"), "顺延任务单独列出，链接可返回");
  assert.equal(E.readSession("doe-interaction").completedAt, 0, "顺延不伪造完成");
  assert.equal(E.setLesson("doe-interaction"), true, "深链目标仍可打开");
});

t("缩范围只改本次 selectedKpIds；归档重开保留旧课次证据", async () => {
  const { E } = loadEngine();
  const id = importedCourse(E, "丙课");
  const old = E.startLesson(id, NOW);
  const shrink = E.shrinkLessonScope(id, ["kp1"], NOW);
  assert.equal(shrink.ok, true);
  assert.deepEqual(E.readSession(id).selectedKpIds, ["kp1"], "压缩本次范围");
  assert.equal(E.readSession(id).evidence.length, 0);

  let s = E.readSession(id);
  s.evidence.push({ id: "ev-old", kpId: "kp1", answer: "旧原话", verdict: "correct", mode: "self", ts: NOW });
  E.save(s);
  const reopened = E.reopenLesson(id, NOW + 10);
  assert(reopened && reopened.lessonRunId !== old.lessonRunId, "重开是新课次");
  assert.equal(reopened.evidence.length, 0);
  const archives = E.archivesFor(id);
  assert(archives.some(a => a.lessonRunId === old.lessonRunId), "旧课次进归档，证据可追溯");
  assert.equal(E.readSession(id).completedAt, 0);
});

t("书架切片：只渲染三项，显示剩余积压与顺延/缩范围/重开入口", () => {
  const data = { index: [{ run_id: "run-a", novel: "书甲", characters: ["林冲"] }] };
  const { E, store } = loadEngine({ data });
  E.startLesson("doe-interaction", NOW);
  E.setCourseTutor("doe-interaction", { name: "林冲" });
  const id = importedCourse(E, "乙课");
  E.startLesson(id, NOW + 10);
  addReviews(E, "doe-interaction", ["kp1", "kp2", "kp3"], NOW);
  addReviews(E, id, ["kp1", "kp2", "kp3", "kp4"], NOW);
  const page = loadPage(E, store);
  const html = page.studyShelfCardHTML();
  assert((html.match(/class="study-today-cont"/g) || []).length <= 3, "最多三条主待办");
  assert(html.includes("还有"), "显示剩余积压入口");
  assert(html.includes("studyDeferTask"), "顺延由用户选择");
  assert(html.includes("studyShrinkTask"), "缩范围由用户选择");
  assert(html.includes("studyReopenTask"), "归档重开由用户选择");
  assert(html.includes("到期复习 7 张") || html.includes("复习 7"), "积压数真实");
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
