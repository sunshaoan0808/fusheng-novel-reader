/* P0-10 回归：heartbeat 共享今日切片、绑定 task/导师、确认送达才 ack。
 * 先红后绿：实现前没有 reminderCandidate/ackReminder/reconcileReminders，
 * runCheck 会在模型成功后立刻 markReminded（早于聊天历史写盘）。
 * 覆盖：跨导师同日总量去重 / need=false 与失败不吃额度 / 历史写失败不 ack /
 * 消息已存 ack 失败重启不重发 / 延期撤销候选 / 安静与关闭 / 导师绑定 / 旧骰子回归。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const DAY = 86400000;
const NOW = new Date(2026, 11, 13, 12).getTime();

function mkStore() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for (const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
}
function load(opts) {
  opts = opts || {};
  const store = opts.store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {},
    localStorage: store };
  if (opts.withHbDeliver) {
    ctx.hist = opts.hist || [];
    ctx.getHist = () => ctx.hist.slice();
    ctx.getHistSafe = ctx.getHist;
    ctx.saveHist = opts.saveHist || ((k, h) => { ctx.hist = h; return { ok: true, durableSaved: true }; });
    ctx.chatHistKey = () => "orig";
    ctx.renderChat = () => {};
    ctx.rpToast = () => {};
    ctx.document = { body: { classList: { remove() {}, add() {} }, appendChild() {} },
      addEventListener() {}, getElementById: () => null, querySelector: () => null, createElement: () => ({}) };
    ctx.navigator = { userAgent: "node" };
  }
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  const files = [...STUDY_FILES, "rp/heartbeat.js"];
  if (opts.withHbDeliver) files.push("js/app_chat_settings.js");
  for (const f of files) vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return { E: ctx.ND_STUDY, HB: ctx.RP_HB, ctx, store };
}
/* 一门已完成的导入课 + 一张到期复习卡；tutor 用课程默认讲师字段，不依赖经典收录。 */
function seedReviewCourse(env, title, tutor, due) {
  const { E, store } = env;
  const imp = E.importCourse({ title: title, text: "# 章\n\n" + title + "原文一句。" });
  assert(imp.ok, imp.error);
  const ap = E.applyExtraction(imp.course.id, [{
    title: title + "点", quote: title + "原文一句。", conclusion: "结论", question: "你怎么理解？", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);
  const id = imp.course.id;
  const s = E.startLesson(id, NOW - 5000);
  s.completedAt = NOW - 1000;
  s.phase = "done";
  s.reviews = [{
    id: "rev-" + id, kpId: "kp1", kpTitle: title + "点", interval: 1,
    due: due == null ? NOW - 1000 : due, status: "pending", createdAt: NOW - 1000
  }];
  E.save(s);
  const list = JSON.parse(store.getItem(E.COURSES_KEY));
  const c = list.filter(x => x.id === id)[0];
  c.tutor = tutor;
  store.setItem(E.COURSES_KEY, JSON.stringify(list));
  return { id, courseId: id, reviewId: s.reviews[0].id };
}

let pass = 0, fail = 0;
const tests = [];
const t = (name, fn) => tests.push([name, fn]);
const face = n => (n - 0.5) / 10;

t("候选读共享切片：绑定 taskId/导师/reminderId，决策阶段不 ack", () => {
  const env = load();
  const seeded = seedReviewCourse(env, "甲课", "林黛玉");
  const cand = env.E.reminderCandidate({ now: NOW });
  assert.equal(cand.ok, true, JSON.stringify(cand));
  assert(cand.taskId.indexOf("review:") === 0, "来自今日切片的复习任务");
  assert.equal(cand.tutor.name, "林黛玉", "绑定本课导师");
  assert(cand.reminderId && cand.messageId, "稳定 reminder/message id");
  assert(cand.text.indexOf("到期复习") >= 0 && cand.text.indexOf("约 1 分钟") >= 0, cand.text);
  assert.equal(env.E.remindedToday(NOW), false, "只候选不算送达");
  const rec = env.E.reminderById(cand.reminderId);
  assert(rec && rec.status === "queued", "账本先记 queued");
  assert.equal(rec.taskId, cand.taskId);
  assert.equal(seeded.courseId, rec.target.courseId);
});

t("两导师同日到期：总量只一条可行动消息；次日恢复", () => {
  const env = load();
  seedReviewCourse(env, "甲课", "林黛玉");
  seedReviewCourse(env, "乙课", "吴用");
  const first = env.E.reminderCandidate({ now: NOW });
  assert.equal(first.ok, true);
  const ack = env.E.ackReminder(first.reminderId, { now: NOW, messageId: "m1" });
  assert.equal(ack.ok, true);
  assert.equal(env.E.remindedToday(NOW), true);
  const second = env.E.reminderCandidate({ now: NOW });
  assert.equal(second.ok, false);
  assert.equal(second.skipped, "daily", "不因换导师绕过同日总量");
  const nextDay = env.E.reminderCandidate({ now: NOW + DAY });
  assert.equal(nextDay.ok, true, "跨本地日后恢复候选");
});

t("导师绑定：当前会话角色不是本课导师时不硬塞", () => {
  const env = load();
  seedReviewCourse(env, "甲课", "吴用");
  const wrong = env.E.reminderCandidate({ now: NOW, roleName: "林黛玉" });
  assert.equal(wrong.ok, false);
  assert.equal(wrong.skipped, "tutor-mismatch");
  const right = env.E.reminderCandidate({ now: NOW, roleName: "吴用" });
  assert.equal(right.ok, true);
  assert.equal(right.tutor.name, "吴用");
});

t("runCheck：need=false / 调用失败 / 解析失败都不吃当天额度", async () => {
  const env = load();
  seedReviewCourse(env, "甲课", "林黛玉");
  const base = { charName: "林黛玉", roleName: "林黛玉", hist: [], now: NOW,
    dice: true, rng: () => face(10) };
  let r = await env.HB.runCheck(Object.assign({}, base, { complete: async () => '{"need":false,"message":""}' }));
  assert.equal(r.ok, true);
  assert.equal(r.need, false);
  assert.equal(env.E.remindedToday(NOW), false, "角色沉默不 ack");
  assert.equal(env.E.reminderCandidate({ now: NOW }).ok, true, "候选仍可用");

  r = await env.HB.runCheck(Object.assign({}, base, { complete: async () => { throw new Error("down"); } }));
  assert.equal(r.ok, false);
  assert.equal(env.E.remindedToday(NOW), false, "调用失败不 ack");

  r = await env.HB.runCheck(Object.assign({}, base, { complete: async () => "不是 JSON" }));
  assert.equal(r.ok, false);
  assert.equal(env.E.remindedToday(NOW), false, "解析失败不 ack");

  let prompt = "";
  r = await env.HB.runCheck(Object.assign({}, base, {
    complete: async (cfg, ms) => { prompt = ms[0].content; return '{"need":true,"message":"回来看看那张卡"}'; }
  }));
  assert.equal(r.ok, true);
  assert(r.reminderId, "成功返回 reminderId 交消费方 ack");
  assert(prompt.indexOf("到期复习") >= 0, "同修摘要进了 prompt");
  assert.equal(env.E.remindedToday(NOW), false, "runCheck 不再提前 ack");
});

t("历史写盘失败：不 ack、不计送达", () => {
  const env = load({ withHbDeliver: true, hist: [], saveHist: () => ({ ok: false, durableSaved: false }) });
  const seeded = seedReviewCourse(env, "甲课", "林黛玉");
  const cand = env.E.reminderCandidate({ now: NOW, roleName: "林黛玉" });
  assert.equal(cand.ok, true);
  const ok = env.ctx.hbDeliver({ key: "orig" }, {
    ok: true, need: true, message: "回来看看那张卡", type: "study", die: 10,
    reminderId: cand.reminderId, messageId: cand.messageId, taskId: cand.taskId, tutor: cand.tutor
  });
  assert.equal(ok, false, "写盘失败不算投递");
  assert.equal(env.E.remindedToday(NOW), false);
  assert.equal(env.E.reminderById(cand.reminderId).status, "queued");
  assert.equal(seeded.courseId, cand.task.target.courseId);
});

t("历史写成功才 ack；同 reminderId 重投不重复落历史", () => {
  const env = load({ withHbDeliver: true, hist: [] });
  seedReviewCourse(env, "甲课", "林黛玉");
  const cand = env.E.reminderCandidate({ now: NOW, roleName: "林黛玉" });
  const r = { ok: true, need: true, message: "回来看看那张卡", type: "study", die: 10,
    reminderId: cand.reminderId, messageId: cand.messageId, taskId: cand.taskId, tutor: cand.tutor };
  assert.equal(env.ctx.hbDeliver({ key: "orig" }, r), true);
  assert.equal(env.E.remindedToday(NOW), true, "落盘后 ack");
  assert.equal(env.E.reminderById(cand.reminderId).status, "acked");
  assert.equal(env.ctx.hist.length, 1);
  assert.equal(env.ctx.hist[0].hbReminderId, cand.reminderId);
  assert.equal(env.ctx.hbDeliver({ key: "orig" }, r), true, "重复投递幂等");
  assert.equal(env.ctx.hist.length, 1, "不追加第二条");
});

t("消息已存 ack 失败：重启读历史补 ack，不重发", () => {
  const env = load();
  seedReviewCourse(env, "甲课", "林黛玉");
  const cand = env.E.reminderCandidate({ now: NOW, roleName: "林黛玉" });
  const hist = [{ role: "assistant", proactive: true, content: "回来看看那张卡", ts: NOW,
    hbReminderId: cand.reminderId, hbMessageId: cand.messageId }];
  assert.equal(env.E.remindedToday(NOW), false, "ack 未写");
  const inj = env.HB.studyInjection(NOW, { history: hist, roleName: "林黛玉" });
  assert.equal(inj.text, "", "回读历史后不重发");
  assert.equal(inj.skipped, "daily");
  assert.equal(env.E.reminderById(cand.reminderId).status, "acked");
  assert.equal(env.E.reconcileReminders(hist, NOW), 0, "重复回读幂等");
});

t("延期撤销候选：旧账本条目失效，不再提醒", () => {
  const env = load();
  const seeded = seedReviewCourse(env, "甲课", "林黛玉");
  const cand = env.E.reminderCandidate({ now: NOW });
  assert.equal(cand.ok, true);
  env.E.deferReview(seeded.courseId, seeded.reviewId, NOW);
  const after = env.E.reminderCandidate({ now: NOW });
  assert.equal(after.ok, false, "延期后不在 planned");
  assert.equal(after.skipped, "empty");
  assert.equal(env.E.reminderById(cand.reminderId).status, "invalidated");
});

t("安静时段/提醒关闭：不请求同修文案", () => {
  const env = load();
  seedReviewCourse(env, "甲课", "林黛玉");
  env.HB.saveCfg(Object.assign(env.HB.getCfg(), { studyRemind: true }));
  const quiet = env.HB.studyInjection(NOW, { quiet: true });
  assert.equal(quiet.text, "");
  assert.equal(quiet.skipped, "quiet");
  env.HB.saveCfg(Object.assign(env.HB.getCfg(), { studyRemind: false }));
  assert.equal(env.HB.studyInjection(NOW).skipped, "off");
  assert.equal(env.E.remindedToday(NOW), false, "开关关不消耗额度");
});

t("旧剧情骰子回归：非同修类型不读同修，掷空不调用模型", async () => {
  const env = load();
  seedReviewCourse(env, "甲课", "林黛玉");
  const dice = env.HB.rollDice(() => face(6));
  assert.equal(dice.type, "promise");
  let called = 0;
  const r = await env.HB.runCheck({
    charName: "林黛玉", roleName: "林黛玉", hist: [], now: NOW,
    dice: true, rng: () => face(2),
    complete: async () => { called++; return '{"need":true,"message":"不该出现"}'; }
  });
  assert.equal(r.send, false);
  assert.equal(called, 0);
  assert.equal(r.die, 2);
});

(async () => {
  for (const [name, fn] of tests) {
    try { await fn(); pass++; console.log("ok -", name); }
    catch (e) { fail++; console.log("FAIL:", name, "—", e && e.message || e); }
  }
  console.log(`heartbeat_ledger: ${pass} pass, ${fail} fail`);
  process.exit(fail ? 1 : 0);
})();
