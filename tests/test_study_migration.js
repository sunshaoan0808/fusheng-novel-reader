/* P0-03 回归：幂等迁移 / 影子校验 / 坏 JSON 备份 / 孤儿进度 / 重抽版本 / 重学归档。
 * 先红后绿：实现前应因 manifest / recoverable / archivesFor / lessonRunId 缺失失败。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(){
  const m = {};
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; }, _m: m };
}
function loadEngine(store){
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return vm.runInContext("ND_STUDY", ctx);
}
function withStoreGuard(store, predicate){
  const origSet = store.setItem.bind(store);
  store.setItem = (k, v) => { if(predicate(k, v)) throw new Error("injected write failure"); origSet(k, v); };
  return () => { store.setItem = origSet; };
}
const legacyRaw = JSON.stringify({
  version: 1, startedAt: 1000, updatedAt: 1001, completedAt: 0,
  kpIndex: 1, stepIndex: 0, phase: "ask",
  kps: {
    kp1: { state: "derived", hints: 1, attempts: 2, explained: true, verified: true },
    kp2: { state: "asking", hints: 0, attempts: 0, explained: false, verified: false }
  },
  evidence: [{ id: "ev1", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "-4", verdict: "correct", mode: "self", ts: 1001 }],
  lastExplain: null, afterCard: null, reviews: []
});
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

t("v1 DOE：影子迁移到 v2，旧键原样保留，runId 稳定且只提交一次", () => {
  const store = mkStore();
  store.setItem("nd_study_v1", legacyRaw);
  const E = loadEngine(store);
  const s = E.load();
  assert(s, "旧进度能读到");
  assert.equal(s.lessonId, "doe-interaction");
  assert.equal(s.evidence[0].answer, "-4", "旧原答不丢");
  assert(s.lessonRunId && s.lessonRunId.indexOf("legacy-doe-interaction-1000") === 0, s.lessonRunId);
  assert.equal(store.getItem("nd_study_v1"), legacyRaw, "旧键保留");
  assert(store.getItem(E.KEY_PREFIX + "doe-interaction"), "目标键已写");
  const m1 = JSON.parse(store.getItem(E.MIGRATION_MANIFEST_KEY));
  assert(m1 && m1.migrations, "manifest 已提交");
  const n1 = Object.keys(m1.migrations).length;
  const s2 = E.load();
  assert.equal(s2.lessonRunId, s.lessonRunId, "重复读取不得换 runId");
  const m2 = JSON.parse(store.getItem(E.MIGRATION_MANIFEST_KEY));
  assert.equal(Object.keys(m2.migrations).length, n1, "重复启动不重复提交迁移");
  assert.equal(Object.keys(store._m).filter(k => k.indexOf("nd_study_migration_shadow:") === 0).length, 0, "影子已清理");
});

t("v2 未完首问：补 lessonRunId 并落盘，首问状态不丢", () => {
  const store = mkStore();
  const raw = JSON.stringify({
    version: 2, lessonId: "doe-interaction", startedAt: 2000, updatedAt: 2001,
    completedAt: 0, kpIndex: 0, stepIndex: 0, phase: "ask",
    kps: { kp1: { state: "asking", hints: 0, attempts: 0, explained: false, verified: false } },
    evidence: [], reviews: []
  });
  store.setItem("nd_study_v2:doe-interaction", raw);
  const E = loadEngine(store);
  const s = E.load();
  assert.equal(s.kps.kp1.state, "asking", "首问状态保留");
  assert(s.lessonRunId, "应补 runId");
  assert(JSON.parse(store.getItem("nd_study_v2:doe-interaction")).lessonRunId === s.lessonRunId, "runId 应落盘");
});

t("坏 JSON：原串不改，只备份一次并登记 recovery", () => {
  const store = mkStore();
  const bad = "{坏掉的课程库";
  store.setItem("nd_study_courses", bad);
  const E = loadEngine(store);
  const list = E.lessons();
  assert.equal(list.length, 1, "只读到内置课");
  assert.equal(store.getItem("nd_study_courses"), bad, "坏原串不能被覆盖");
  const rec = E.recoverable();
  assert.equal(rec.corrupt.length, 1);
  const entry = rec.corrupt[0];
  assert(entry.backupKey && store.getItem(entry.backupKey) === bad, "备份可读且内容一致");
  E.lessons();
  assert.equal(E.recoverable().corrupt.length, 1, "同一源摘要不重复备份");
});

t("孤儿进度：登记但不自动删除", () => {
  const store = mkStore();
  const raw = JSON.stringify({ lessonId: "ghost", startedAt: 1, kps: {}, evidence: [], reviews: [] });
  store.setItem("nd_study_v2:ghost", raw);
  const E = loadEngine(store);
  const rec = E.recoverable();
  assert(rec.orphans.indexOf("ghost") >= 0, "孤儿应可见");
  assert.equal(store.getItem("nd_study_v2:ghost"), raw, "不得自动删除");
});

t("影子写失败：旧库仍可读、manifest 不提交，恢复后重试成功", () => {
  const store = mkStore();
  store.setItem("nd_study_v1", legacyRaw);
  const heal = withStoreGuard(store, k => k.indexOf("nd_study_migration_shadow:") === 0);
  const E = loadEngine(store);
  const s = E.load();
  assert(s && s.evidence[0].answer === "-4", "迁移失败也要能读旧课");
  assert.equal(store.getItem(E.KEY_PREFIX + "doe-interaction"), null, "失败时不得留下半提交目标");
  assert.equal(store.getItem(E.MIGRATION_MANIFEST_KEY), null, "失败时不得提交 manifest");
  heal();
  const s2 = E.load();
  assert.equal(s2.lessonRunId, s.lessonRunId, "重试沿用同一 legacy runId");
  assert(store.getItem(E.KEY_PREFIX + "doe-interaction"), "恢复后目标写入");
  assert(JSON.parse(store.getItem(E.MIGRATION_MANIFEST_KEY)).migrations, "恢复后提交 manifest");
});

t("提交前杀进程：目标已写但 manifest 缺失，重启重做且不重复", () => {
  const store = mkStore();
  store.setItem("nd_study_v1", legacyRaw);
  const heal = withStoreGuard(store, k => k === "nd_study_migration_manifest_v1");
  const E = loadEngine(store);
  E.load();
  assert(store.getItem(E.KEY_PREFIX + "doe-interaction"), "目标可能已写");
  assert.equal(store.getItem(E.MIGRATION_MANIFEST_KEY), null, "manifest 未提交");
  heal();
  const s = E.load();
  const m = JSON.parse(store.getItem(E.MIGRATION_MANIFEST_KEY));
  assert(m && m.migrations, "重启后补提交");
  assert.equal(Object.keys(m.migrations).length, 1, "同一迁移只记一次");
  assert.equal(s.evidence[0].answer, "-4", "数据不丢");
});

t("重抽：kpVersion+1，旧进度归档可追，失败不覆盖旧进度", () => {
  const store = mkStore();
  const E = loadEngine(store);
  const text = "# 章\n\n原文一句。";
  const imp = E.importCourse({ title: "甲课", text });
  const id = imp.course.id;
  const item = { title: "点一", quote: "原文一句。", conclusion: "结论一", question: "问题一", hints: ["a", "b", "c"] };
  assert.equal(E.applyExtraction(id, [item], {}).ok, true);
  E.startLesson(id, 1000);
  const s = E.load();
  s.evidence.push({ id: "ev-old", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "旧原答", verdict: "correct", mode: "self", ts: 1001 });
  E.save(s);
  const oldRun = E.load().lessonRunId;
  const bad = E.applyExtraction(id, [{ title: "坏", quote: "不存在的句子", conclusion: "x", question: "q", hints: [] }], {});
  assert.equal(bad.ok, false, "引文不命中应拒绝");
  assert(store.getItem(E.KEY_PREFIX + id), "失败时旧进度保留");
  const re = E.applyExtraction(id, [Object.assign({}, item, { title: "点一·新" })], {});
  assert.equal(re.ok, true, re.error || "");
  const course = E.lessonById(id);
  assert.equal(course.kpVersion, 1, "重抽生成新版本");
  const arch = E.archivesFor(id);
  assert.equal(arch.length, 1, "旧进度应归档一次");
  const old = JSON.parse(store.getItem(arch[0].archiveKey));
  assert.equal(old.lessonRunId, oldRun);
  assert.equal(old.evidence[0].answer, "旧原答", "旧原答可追");
  assert.equal(store.getItem(E.KEY_PREFIX + id), null, "新版本不再沿用旧进度");
});

t("重学：新 runId，旧证据与复习进归档", () => {
  const store = mkStore();
  const E = loadEngine(store);
  E.start(1000);
  let s = E.load();
  s.evidence.push({ id: "ev-reset", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "重学前的原话", verdict: "wrong", mode: "self", ts: 1001 });
  s.reviews.push({ id: "r1", kpId: "kp1", interval: 1, due: 2000, status: "pending" });
  E.save(s);
  const oldRun = E.load().lessonRunId;
  const next = E.reset();
  assert(next && next.lessonRunId, "重学应有新 runId");
  assert.notEqual(next.lessonRunId, oldRun, "不得复用旧 runId");
  const arch = E.archivesFor("doe-interaction");
  assert.equal(arch.length, 1, "旧 run 应归档");
  const old = JSON.parse(store.getItem(arch[0].archiveKey));
  assert.equal(old.lessonRunId, oldRun);
  assert.equal(old.evidence[0].answer, "重学前的原话");
  assert.equal(old.reviews[0].id, "r1", "旧复习可追");
  assert.equal(E.load().evidence.length, 0, "新 run 从干净证据开始");
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
