/* P0-07 回归：三入口统一复习排期 / 本地日界 / 自评与客观分离 / 短课不清旧卡。
 * 先红后绿：实现前应因缺少 scheduler / reviewDueAt / ensureReviewCard 失败。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;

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
  return function(url, opts){
    const body = JSON.parse(opts.body);
    return Promise.resolve(handler(body.messages[0].content));
  };
}
function loadEngine(o){
  o = o || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){} };
  if(o.store !== null) ctx.localStorage = o.store || mkStore();
  if(o.role) ctx.LLM_ROLES = { resolve: role => (role === "chat" ? o.role : null) };
  if(o.fetch) ctx.fetch = o.fetch;
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage };
}
function importedCourse(E, title, tutor, items){
  const imp = E.importCourse({
    title: title || "甲课",
    text: "# 甲章\n\n原文一句。\n\n原文二句。",
    tutor: tutor
  });
  assert(imp.ok, "导入应成功");
  const ap = E.applyExtraction(imp.course.id, (items || [{
    title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"]
  }]).map(function(it, i){
    return Object.assign({}, it, { quote: i === 0 ? "原文一句。" : (it.quote === "原文一句。" ? "原文二句。" : it.quote) });
  }), { sectionId: "sec1", model: "mock-chat" });
  assert(ap.ok, "成课应成功：" + (ap.error || ""));
  return imp.course.id;
}
function correctRule(rule){
  if(!rule) return "";
  if(rule.type === "number") return String((rule.values || [rule.value])[0]);
  if(rule.type === "keywords"){
    if(rule.relation) return "依赖 " + rule.relation + " 的取值";
    if(rule.all && rule.all.length) return rule.all[0];
    if(rule.any && rule.any.length) return rule.any[0];
  }
  return "我的回答";
}
function seedCompleted(E, id, now, review){
  const s = E.startLesson(id, now - 10000);
  s.completedAt = now - 5000;
  s.phase = "done";
  const first = Object.keys(s.kps)[0];
  s.kps[first].state = "derived";
  s.reviews = [Object.assign({
    id: "rev_" + id + "_" + first + "_1", kpId: first, kpTitle: "甲",
    interval: 1, due: now - 1000, status: "pending", createdAt: now - 5000
  }, review || {})];
  E.save(s);
  return s;
}
function expectedDue(now, days){
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + days);
  return d.getTime();
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("复习排期：1/3/7/16/35 固定阶梯（P1-07），到期按本地日界而不是裸加 24 小时", () => {
  const { E } = loadEngine({ role: false });
  const now = new Date(2026, 2, 7, 12, 30).getTime();
  assert.equal(E.reviewDueAt(now, 1), expectedDue(now, 1), "本地次日零点");
  assert.equal(E.reviewDueAt(now, 3) - E.reviewDueAt(now, 1), 2 * DAY, "三个日历日之间仍是 2×24h");
  assert.deepEqual(E.REVIEW_LADDER, [1, 3, 7, 16, 35]);
  assert.equal(E.nextReviewInterval(1, "correct"), 3);
  assert.equal(E.nextReviewInterval(3, "correct"), 7);
  assert.equal(E.nextReviewInterval(7, "correct"), 16);
  assert.equal(E.nextReviewInterval(16, "correct"), 35);
  assert.equal(E.nextReviewInterval(35, "correct"), 35, "末档不再延长");
  assert.equal(E.nextReviewInterval(21, "correct"), 35, "旧档 21 懒迁移进 35，不直接毕业");
  assert.equal(E.nextReviewInterval(21, "fuzzy"), 21, "旧档 21 模糊保持");
  assert.equal(E.nextReviewInterval(21, "forgot"), 1);
  assert.equal(E.nextReviewInterval(40, "correct"), 40, "旧档 40 保留");
  assert.equal(E.nextReviewInterval(60, "correct"), 60, "旧档 60 保留（上限）");
  assert.equal(E.nextReviewInterval(7, "partial"), 7, "部分成立保持短间隔，不推进");
  assert.equal(E.nextReviewInterval(7, "wrong"), 1, "答错重置 1 天");
});

t("DST：跨春季调时仍按本地日历日到期，不是裸加 24 小时", () => {
  const old = process.env.TZ;
  process.env.TZ = "America/New_York";
  try{
    const { E } = loadEngine({ role: false });
    const mar7 = new Date(2026, 2, 7, 12).getTime();
    const mar8 = new Date(2026, 2, 8, 12).getTime();
    assert.notEqual(new Date(mar7).getTimezoneOffset(), new Date(mar8).getTimezoneOffset(), "夹具确实跨过调时");
    assert.equal(E.reviewDueAt(mar8, 1) - E.reviewDueAt(mar7, 1), 23 * 3600000,
      "3 月 8 日到 9 日的本地日界只有 23 小时");
  } finally {
    process.env.TZ = old;
  }
});

t("三入口同排期：markReviewDone / gradeReview / 群聊客观正确都走同一 scheduler", async () => {
  const { E } = loadEngine({ role: false });
  const now = new Date(2026, 2, 7, 12).getTime();
  const id = importedCourse(E);
  seedCompleted(E, id, now);
  const rid = E.load().reviews[0].id;
  const mark = E.markReviewDone(rid, now);
  assert.equal(mark.interval, 3);
  assert.equal(mark.due, expectedDue(now, 3), "1→3 且按本地日界到期");

  let s = E.load();
  s.reviews[0].interval = 1; s.reviews[0].due = now - 1;
  E.save(s);
  const grade = E.gradeReview(id, rid, "remember", now);
  assert.equal(grade.interval, 3, "自评记得同样推进一级");
  assert.equal(grade.due, expectedDue(now, 3));

  /* 客观入口：群聊复盘答对，同样 1→3，不另造一套翻倍规则。 */
  const base = loadEngine({ role: false });
  const store = base.store;
  store.setItem("nd_world_v1", JSON.stringify({ runId: "run-x" }));
  store.setItem("nd_group_run-x_吴用", JSON.stringify([{ mid: "m1", role: "assistant", speaker: "吴用", content: "复盘", ts: now }]));
  store.setItem("nd_study_groups_run-x", JSON.stringify([{ key: "nd_group_run-x_吴用", members: ["吴用"], ts: now }]));
  const cid = importedCourse(base.E);
  const s2 = seedCompleted(base.E, cid, now);
  s2.reviewChat = {
    token: "done:" + s2.completedAt, status: "posted",
    thread: { roundId: "round-1", token: "done:" + s2.completedAt, runId: "run-x", groupKey: "nd_group_run-x_吴用",
      kpId: "kp1", kpTitle: "甲", question: "换个场景？", tutorName: "吴用", awaiting: true, status: "ready" }
  };
  base.E.save(s2);
  const role = { base: "https://llm.test/v1", key: "sk-test", model: "mock", provider: "Mock" };
  const env = loadEngine({
    store: store, role: role,
    fetch: mockFetch(() => reply(JSON.stringify({ verdict: "correct", feedback: "对", hint: "" })))
  });
  const r = await env.E.reviewAnswer(cid, "我的迁移回答", now + 5);
  assert.equal(r.handled, true, "复盘回答被接管：" + JSON.stringify(r));
  assert.equal(r.verdict, "correct");
  const card = env.E.load().reviews[0];
  assert.equal(card.interval, 3, "客观正确也 1→3，三入口一致");
  assert.equal(card.due, expectedDue(now + 5, 3));
  assert.equal(card.lastGrade, undefined, "客观结果不冒充自评");
  assert.equal(card.lastResult, "correct", "客观结果单独记录");
});

t("同 attempt 重复提交不重复改排期；自评只改排期不升掌握", () => {
  const { E } = loadEngine({ role: false });
  const now = new Date(2026, 2, 7, 12).getTime();
  const id = importedCourse(E);
  seedCompleted(E, id, now);
  const rid = E.load().reviews[0].id;
  const a = E.gradeReview(id, rid, "remember", now, { attemptId: "att-1" });
  assert.equal(a.interval, 3);
  const b = E.gradeReview(id, rid, "remember", now + 1, { attemptId: "att-1" });
  assert.equal(b.skipped, "dup", "同一 attempt 重放直接跳过");
  assert.equal(b.interval, 3, "不重复推进");
  assert.equal(E.masteryOf(id, "kp1", now + 2), "historical", "自评不升级掌握");

  const m1 = E.markReviewDone(rid, now + 10, { attemptId: "legacy-1" });
  assert.equal(m1.interval, 7);
  const m2 = E.markReviewDone(rid, now + 11, { attemptId: "legacy-1" });
  assert.equal(m2.skipped, "dup");
  assert.equal(m2.interval, 7);
});

t("KP 完成即入队：短课走完一个点就有复习卡，结束本次 run 不清既有 reviews", async () => {
  const role = { base: "https://llm.test/v1", key: "sk-test", model: "mock", provider: "Mock" };
  const { E } = loadEngine({
    role: role,
    fetch: mockFetch(() => reply(JSON.stringify({ verdict: "correct", feedback: "", hint: "" })))
  });
  const items = [
    { title: "甲", quote: "原文一句。", conclusion: "结论甲", question: "问甲", hints: ["a", "b", "c"] },
    { title: "乙", quote: "原文二句。", conclusion: "结论乙", question: "问乙", hints: ["a", "b", "c"] }
  ];
  const id = importedCourse(E, "短课", null, items);
  E.startLesson(id, 1000, { selectedKpIds: ["kp1"] });
  let s = E.load();
  let r = await E.answer(correctRule(E.currentRule(s)), 1001);
  assert.equal(r.kpDone, true, "单步 KP 走完");
  s = E.load();
  assert(s.runCompletedAt > 0, "本次短课只选 kp1，已结束");
  assert(s.reviews.some(x => x.kpId === "kp1"), "KP 完成立即进入复习队列，不等整章 complete");

  s.reviews.push({ id: "keep-me", kpId: "other", kpTitle: "旧卡", interval: 7, due: 12345, status: "pending", createdAt: 1 });
  E.save(s);
  E.continueRemaining(2000, id);
  s = E.load();
  r = await E.answer(correctRule(E.currentRule(s)), 2001);
  s = E.load();
  assert.equal(s.reviews.filter(x => x.id === "keep-me").length, 1, "短课结束不能清掉既有复习卡");
  assert.equal(s.reviews.filter(x => x.kpId === "kp1").length, 1, "同一 KP 不重复建卡");
});

t("部分/错误都有排期；未判不动卡；自评不改课堂状态", () => {
  const { E } = loadEngine({ role: false });
  const now = new Date(2026, 2, 7, 12).getTime();
  const id = importedCourse(E);
  seedCompleted(E, id, now, { interval: 7, due: now - 1 });
  const rid = E.load().reviews[0].id;
  let r = E.gradeReview(id, rid, "fuzzy", now);
  assert.equal(r.interval, 7, "模糊保持间隔不推进");
  assert.equal(r.due, expectedDue(now, 7));
  r = E.gradeReview(id, rid, "forgot", now);
  assert.equal(r.interval, 1);
  assert.equal(r.due, expectedDue(now, 1));

  const s = E.load();
  s.reviews[0].interval = 3; s.reviews[0].due = now - 1;
  E.save(s);
  const r2 = E.gradeReview(id, rid, "remember", now);
  assert.equal(r2.interval, 7);
  assert.equal(r2.state, "derived", "自评不把课堂状态改成掌握");
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
