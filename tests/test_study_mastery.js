/* P0-06 回归：数值矛盾判分 / 援助历史 / 验证阶段求助 / 掌握底线与统计同口径。
 * 先红后绿：实现前应因 masteryOf / aids / 数值矛盾规则缺失失败。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
}
function loadEngine(o){
  o = o || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: o.store || mkStore() };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage, ctx };
}
function loadPage(E, store, V){
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V || { }, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { toggle(){}, remove(){} } } }, setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/study_visual.js", "js/app_study.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return ctx;
}
function openCourse(E, title){
  const q = title + "的原文一句。";
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + q });
  const ap = E.applyExtraction(imp.course.id, [{
    title: title + "点", quote: q, conclusion: "结论", question: "你怎么理解？", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  return imp.course.id;
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("数值判分：多数字里出现相反结论或否定目标值不能过关", () => {
  const { E } = loadEngine();
  assert.equal(E.judge({ type: "number", values: [-4] }, "-4").ok, true);
  assert.equal(E.judge({ type: "number", values: [-4] }, "10 到 6，变化 -4").ok, true, "过程数字不影响最后结论");
  assert.equal(E.judge({ type: "number", values: [-4] }, "不是 -4，是 1").ok, false);
  assert.equal(E.judge({ type: "number", values: [-4] }, "-4 不对，应该是 1").ok, false);
  assert.equal(E.judge({ type: "number", values: [-4] }, "-4，不是 1").ok, true, "被否定的干扰数字不算结论");
  assert.equal(E.judge({ type: "number", values: [5] }, "答案 5，实际是 3").ok, false);
  assert.equal(E.judge({ type: "number", values: [-4] }, "我先算到 -4，但最后结论是 +1").ok, false,
    "长答案里目标值出现在前、相反结论在后，不能放行");
  assert.equal(E.judge({ type: "number", values: [-4] }, "变化 -4（即 6 - 10）").ok, true,
    "算式/过程数字不是相反结论");
  assert.equal(E.judge({ type: "number", values: [-4] }, "从 10 到 6，变化 -4").ok, true);
});

t("援助留痕：提示/讲解历史跨 step 保留，独立证据不被援助污染", async () => {
  const { E } = loadEngine();
  E.start(1000);
  E.hint(1001);
  E.hint(1002);
  const r = await E.answer("-4", 1003);
  assert.equal(r.ok, true);
  let s = E.load();
  assert.equal(s.kps.kp1.hints, 0, "换步仍清零当前层级");
  assert.equal(s.aids.filter(a => a.stepId === "kp1s1" && a.type === "hint").length, 2, "历史提示不丢");
  assert.equal(s.evidence[0].hintLevel, 2, "证据记录本次援助层级");
  assert.equal(s.evidence[0].independent, false, "用了提示不算独立推导");

  E.explain(1004);
  E.hint(1005);
  s = E.load();
  assert.equal(s.phase, "verify");
  assert.equal(s.aids.filter(a => a.type === "explain").length, 1);
  assert(s.aids.some(a => a.type === "hint" && a.stepId === "kp1s2"), "验证阶段也能求助并留痕");
});

t("讲解后验证失败可求助：hint/explain 不锁死，页面按钮同步可用", async () => {
  const { E, store } = loadEngine();
  E.start(2000);
  E.explain(2001);
  const before = E.load();
  assert.equal(before.phase, "verify");
  const h = E.hint(2002);
  assert.equal(h.ok, true, "验证阶段提示应可用");
  assert(h.text && h.text.length > 0);
  const x = E.explain(2003);
  assert.equal(x.ok, true, "验证阶段可再听讲解");
  assert.equal(E.load().phase, "verify", "重讲后仍停在验证，不跳课");

  const page = loadPage(E, store, E);
  page.renderStudy();
  /* P0-r1：课内只留一个「求助」口；菜单展开后提示/直接讲仍可用且不禁用。 */
  page.__studyUI.helpOpen = true;
  page.renderStudy();
  const html = page.view.innerHTML;
  assert(html.includes('onclick="studyHint()"'));
  assert(!/onclick="studyHint\(\)"[^>]*disabled/.test(html), "页面提示按钮不能与引擎能力相反");
});

t("掌握底线：一次独立课堂 + 隔日独立复习正确才算掌握；自评只改排期", async () => {
  const { E } = loadEngine();
  const id = openCourse(E, "甲课");
  const day1 = new Date(2026, 11, 10, 10).getTime();
  const day2 = day1 + DAY;
  E.startLesson(id, day1);
  let s = E.load();
  s.kps.kp1.state = "derived";
  s.evidence = [{
    id: "ev-cls", kpId: "kp1", stepId: "kp1s1", question: "你怎么理解？", answer: "甲课的理解",
    verdict: "correct", mode: "self", hintLevel: 0, wasExplained: false, independent: true, ts: day1
  }];
  s.reviews = [{ id: "rev1", kpId: "kp1", kpTitle: "甲点", interval: 1, due: day1, status: "pending", createdAt: day1 }];
  E.save(s);
  assert.equal(E.masteryOf(id, "kp1", day1), "classroom", "只有课堂独立正确时是课堂通过");
  assert.equal(E.masteredCount(), 0);

  s = E.load();
  s.evidence.push({
    id: "ev-rev-same", kpId: "kp1", stepId: "review", question: "迁移问", answer: "同日复习",
    verdict: "correct", mode: "review", independent: true, ts: day1 + 1000
  });
  s.reviews[0].interval = 3; s.reviews[0].due = day2;
  E.save(s);
  assert.equal(E.masteryOf(id, "kp1", day1 + 2000), "classroom", "同日复习不满足隔日门槛");

  s = E.load();
  s.evidence.push({
    id: "ev-rev-next", kpId: "kp1", stepId: "review", question: "迁移问", answer: "隔日复习",
    verdict: "correct", mode: "review", independent: true, ts: day2
  });
  s.reviews[0].interval = 7; s.reviews[0].due = day2 + 7 * DAY;
  E.save(s);
  assert.equal(E.masteryOf(id, "kp1", day2 + 1), "mastered");
  assert.equal(E.masteredCount(), 1);

  const g = E.gradeReview(id, "rev1", "remember", day2 + 2);
  assert.equal(g.ok, true);
  s = E.load();
  assert.equal(s.kps.kp1.state, "derived", "自评不改变课堂状态");
  assert.equal(E.masteryOf(id, "kp1", day2 + 3), "mastered", "自评不伪造或抹掉掌握证据");
});

t("掌握口径：倒序复习与跨版本证据都不升级为掌握", () => {
  const { E } = loadEngine();
  const id = openCourse(E, "乙课");
  const day = new Date(2026, 11, 12, 10).getTime();
  E.startLesson(id, day);
  let s = E.load();
  s.kpVersion = 2;
  s.evidence = [
    { id: "cls", kpId: "kp1", stepId: "kp1s1", answer: "课堂独立", verdict: "correct", mode: "self",
      independent: true, hintLevel: 0, wasExplained: false, ts: day, kpVersion: 2 },
    { id: "rev-old", kpId: "kp1", stepId: "review", answer: "补录的旧复习", verdict: "correct", mode: "review",
      independent: true, ts: day - 2 * DAY, kpVersion: 2 },
    { id: "rev-other", kpId: "kp1", stepId: "review", answer: "重抽前版本", verdict: "correct", mode: "review",
      independent: true, ts: day + 2 * DAY, kpVersion: 1 }
  ];
  s.reviews = [];
  E.save(s);
  assert.equal(E.masteryOf(id, "kp1", day + 3 * DAY), "classroom",
    "复习早于课堂或跨知识点版本都不能算隔日独立");

  s = E.load();
  s.evidence.push({ id: "rev-ok", kpId: "kp1", stepId: "review", answer: "隔日独立答对", verdict: "correct",
    mode: "review", independent: true, ts: day + DAY, kpVersion: 2 });
  E.save(s);
  assert.equal(E.masteryOf(id, "kp1", day + DAY + 1), "mastered",
    "课堂之后、同版本、隔日的独立正确才升级");
});

t("历史 derived：没有独立/隔日证据只标历史课堂通过，不冒充掌握", () => {
  const { E } = loadEngine();
  const id = openCourse(E, "乙课");
  E.startLesson(id, 3000);
  const s = E.load();
  s.kps.kp1.state = "derived";
  s.evidence = [];
  E.save(s);
  assert.equal(E.masteryOf(id, "kp1", 3001), "historical");
  assert.equal(E.masteredCount(), 0);
});

t("统计同口径：周报/画像的掌握只数达标证据；unjudged 不进错题与课后卡卡住点", () => {
  const { E } = loadEngine();
  const id = openCourse(E, "丙课");
  const now = new Date(2026, 11, 12, 12).getTime();
  E.startLesson(id, now - 2 * DAY);
  const s = E.load();
  s.kps.kp1.state = "derived";
  s.evidence = [
    { id: "e1", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "独立答对", verdict: "correct", mode: "self", hintLevel: 0, wasExplained: false, independent: true, ts: now - 2 * DAY },
    { id: "e2", kpId: "kp1", stepId: "review", question: "q", answer: "隔日答对", verdict: "correct", mode: "review", independent: true, ts: now - DAY },
    { id: "e3", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "错误原话", verdict: "wrong", mode: "self", ts: now - 300 },
    { id: "e4", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "待判原话", verdict: "unjudged", mode: "self", pendingJudge: true, ts: now - 200 }
  ];
  E.save(s);
  assert.equal(E.masteredCount(), 1, "课堂+隔日复习达标才计入");
  const rep = E.weeklyReport(now);
  assert.equal(rep.mastered, 1, "周报与 masteredCount 同口径");
  assert(rep.stuck.length === 1 && rep.stuck[0].count === 1, "unjudged 不计入错题密度");
  const p = E.learnerProfile(now);
  assert.equal(p.mastered, 1, "画像与周报同口径");
  assert(p.stuck.every(x => !x.title.includes("待判")));
  const card = E.buildAfterCard(s, now);
  assert(card.stuckPoints.some(x => x.includes("错误原话")), "wrong 仍进卡住点");
  assert(!card.stuckPoints.some(x => x.includes("待判原话")), "unjudged 不冒充理解错误");
  assert(card.pendingPoints.some(x => String(x.answer || "").includes("待判原话")), "待判单独列出");
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
