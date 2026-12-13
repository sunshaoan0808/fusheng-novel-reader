/* P0-04 回归：短课次范围 / 首问续课 / 持久对话 / 暂停恢复 / 未落盘边界。
 * 先红后绿：实现前应因 selectedKpIds / pause / messages / runCompletedAt 缺失失败。 */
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
  if(o.store !== null) ctx.localStorage = o.store || mkStore();
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage };
}
function loadPage(E, store, V){
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, ND_STUDY_SVG: V || {}, esc, icon: () => "",
    view: { innerHTML: "" }, titleEl: { textContent: "" }, subEl: { textContent: "" },
    document: { body: { classList: { toggle(){}, remove(){} } } }, setNav: () => {}, __backAction: null };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for(const f of ["rp/escutil.js", "rp/study_visual.js", "js/app_study.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  return ctx;
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);
const HOUR = 3600000;

t("短课次：只选 1 个 KP，走完只结束本次 run，不伪造整章完成；复习只排本次范围", async () => {
  const { E } = loadEngine();
  const s0 = E.start(1000, "doe-interaction", { selectedKpIds: ["kp1"] });
  assert.deepEqual(s0.selectedKpIds, ["kp1"]);
  assert.equal(E.progress().total, 2, "本次范围只有 kp1 的两步");
  let r = await E.answer("-4", 1001);
  assert.equal(r.ok, true);
  r = await E.answer("依赖 B 的取值", 1002);
  assert.equal(r.ok, true);
  const s = E.load();
  assert(s.runCompletedAt > 0, "本次 run 应结束");
  assert.equal(s.completedAt, 0, "整章仍有 kp2/kp3，不能标记整课完成");
  assert.equal(s.phase, "done");
  assert(s.reviews.length > 0);
  assert(s.reviews.every(x => x.kpId === "kp1"), "复习只排本次选中的课点");
  assert.equal(E.progress().done, E.progress().total);
});

t("短课次结束后可继续整章剩余点：新 run 只选剩余 KP，走完最后一点才算整章完成", async () => {
  const { E } = loadEngine();
  E.start(1000, "doe-interaction", { selectedKpIds: ["kp1"] });
  await E.answer("-4", 1001);
  await E.answer("依赖 B 的取值", 1002);
  const old = E.load();
  assert(old.runCompletedAt && !old.completedAt);
  const un = E.unfinishedLesson();
  assert(un && un.id === "doe-interaction" && un.remaining === 2, "剩余知识点仍可续");
  const next = E.continueRemaining(2000, "doe-interaction");
  assert.deepEqual(next.selectedKpIds, ["kp2", "kp3"]);
  assert.equal(next.previousRunId, old.lessonRunId);
  assert.equal(next.evidence.length, 0, "新 run 从干净证据开始");
  assert(E.archivesFor("doe-interaction").some(a => a.lessonRunId === old.lessonRunId), "旧 run 可追溯");

  for(const [i, answer] of ["4", "5", "不平行", "8", "2", "2"].entries())
    assert.equal((await E.answer(answer, 2100 + i)).ok, true, "剩余点 " + answer);
  const fin = E.load();
  assert(fin.runCompletedAt > 0 && fin.completedAt > 0, "最后一个剩余点走完才把整章标完成");
  assert.equal(E.remainingKpsOf(fin).length, 0, "跨 run 覆盖范围不重复计入剩余");
  assert.equal(E.unfinishedLesson(), null, "整章完成后不再出现在续课列表");
});

t("首问未答也进续课；暂停保存暂停点且不冒充完成", async () => {
  const { E, store } = loadEngine();
  E.start(2000);
  const un = E.unfinishedLesson();
  assert(un && un.id === "doe-interaction", "刚开课、首问未答也要能续");
  assert.equal(un.done, 0);

  const p = E.pause(2000 + 2 * HOUR);
  assert.equal(p.ok, true);
  assert.equal(p.runStatus, "paused");
  assert.equal(p.pausePoint.stepId, "kp1s1");
  assert(p.pausePoint.prompt.includes("变化量"));
  const s = E.load();
  assert.equal(s.completedAt, 0, "暂停不改课程完成");
  assert(s.activeDurationMs > 0 && s.activeDurationMs <= 5 * 60 * 1000,
    "后台两小时只按有界活跃时长计，不能把挂机算投入");

  const again = loadEngine({ store });
  const back = again.E.resume(2000 + 3 * HOUR);
  assert.equal(back.lessonRunId, s.lessonRunId, "重启后仍回到同一课次");
  assert.equal(back.runStatus, "paused");
  assert.equal(back.pausePoint.stepId, "kp1s1");
});

t("中途下课：保存暂停点与复盘状态，不冒充整章完成", async () => {
  const { E } = loadEngine();
  E.start(2500);
  await E.answer("0", 2501);
  const r = await E.takeBreak(null, 2502);
  assert.equal(r.paused, true, "下课要落下暂停点");
  const s = E.load();
  assert.equal(s.completedAt, 0);
  assert.equal(s.runStatus, "paused");
  assert.equal(s.pausePoint.stepId, "kp1s1", "答错后仍停在原问");
  assert(s.reviewChat && s.reviewChat.status, "复盘状态单独记录");
});

t("持久对话：两轮刷新后同问、原答、导师问题与判定都在", async () => {
  const { E, store } = loadEngine();
  E.start(3000);
  let r = await E.answer("0", 3001);
  assert.equal(r.verdict, "wrong");
  let s = E.load();
  assert.equal(s.kpIndex, 0);
  assert.equal(s.stepIndex, 0, "答错停在同问");
  const first = s.messages.filter(m => m.role === "user")[0];
  assert(first && first.answer === "0", "用户原话入消息");
  assert(first.question.includes("变化量"), "导师问题随消息保留");
  assert(s.messages.some(m => m.role === "judge" && m.verdict === "wrong"), "判定入消息");

  let again = loadEngine({ store });
  s = again.E.resume(3002);
  assert.equal(s.stepIndex, 0, "刷新后回到同一问");
  assert(s.messages.some(m => m.role === "user" && m.answer === "0"));
  assert(s.messages.some(m => m.role === "judge" && m.verdict === "wrong"));

  r = await again.E.answer("-4", 3003);
  assert.equal(r.ok, true);
  again = loadEngine({ store });
  s = again.E.resume(3004);
  assert.equal(s.stepIndex, 1, "答对后推进到下一问");
  assert.equal(s.messages.filter(m => m.role === "user").length, 2, "两轮原答都在");
  assert(s.messages.some(m => m.role === "judge" && m.verdict === "correct"));
});

t("未落盘：无 storage 时明确 durableSaved=false，重启无法恢复本次 run", async () => {
  const { E } = loadEngine({ store: null });
  E.start(4000);
  const r = await E.answer("-4", 4001);
  assert.equal(r.ok, true);
  assert.equal(r.durableSaved, false, "无持久层不得报已落盘");
  const oldRun = E.load().lessonRunId;
  const again = loadEngine({ store: null });
  assert.equal(again.E.load(), null, "内存新进程没有旧进度");
  const fresh = again.E.resume(4002);
  assert.notEqual(fresh.lessonRunId, oldRun, "重启只能开新 run，不能假装恢复");
  assert.equal(fresh.evidence.length, 0);
});

t("页面：对话流显示原答与判定；草稿按 run 隔离，切课不串", async () => {
  const { E, store } = loadEngine();
  E.start(5000);
  await E.answer("0", 5001);
  E.importCourse({ title: "甲课", text: "# 章\n\n甲的原文一句。" });
  const imp = E.importCourse({ title: "乙课", text: "# 章\n\n乙的原文一句。" });
  const ap = E.applyExtraction(imp.course.id, [{
    title: "乙点", quote: "乙的原文一句。", conclusion: "结论", question: "乙问？", hints: ["a", "b", "c"]
  }], { sectionId: "sec1", model: "mock" });
  assert(ap.ok, ap.error);

  const page = loadPage(E, store, E);
  page.renderStudy();
  let html = page.view.innerHTML;
  assert(html.includes("导师问："), "历史里要有导师问题");
  assert(html.includes("你说：0"), "历史里要有用户原答");
  assert(html.includes("✘ 先别急"), "历史里要有判定");

  page.__studyDraftSet("DOE 的草稿");
  E.setLesson(imp.course.id);
  E.start(6000);
  page.__studyDraftSet("乙课的草稿");
  page.renderStudy();
  assert(page.view.innerHTML.includes("乙课的草稿"));
  assert(!page.view.innerHTML.includes("DOE 的草稿"), "切课不能把别课草稿带进来");

  E.setLesson("doe-interaction");
  page.renderStudy();
  assert(page.view.innerHTML.includes("DOE 的草稿"), "切回原课仍保留自己的草稿");
  assert(!page.view.innerHTML.includes("乙课的草稿"));
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
