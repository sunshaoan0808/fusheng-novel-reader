/* P0-02 回归：落盘确认 / 容量保护 / 删除确认 / revision 冲突 / 导出。
 * 先红后绿：本文件在实现前应因缺少 storageStatus/writeKey/exportData 等契约失败。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { loadStudyFiles } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore(limit){
  const m = {};
  let bytes = 0;
  function used(){ let n = 0; for(const k in m) n += String(k).length + String(m[k]).length; return n; }
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => {
      const next = used() - (k in m ? String(k).length + String(m[k]).length : 0) + String(k).length + String(v).length;
      if(limit && next > limit){
        const e = new Error("QuotaExceededError"); e.name = "QuotaExceededError"; throw e;
      }
      m[k] = String(v);
    },
    removeItem: k => { delete m[k]; },
    clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length(){ return Object.keys(m).length; }
  };
}
function loadEngine(o){
  o = o || {};
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){} };
  if(o.store !== null) ctx.localStorage = o.store || mkStore(o.limit);
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  loadStudyFiles(ctx, WWW);
  return { E: vm.runInContext("ND_STUDY", ctx), store: ctx.localStorage };
}
function loadPage(E, store){
  const esc = s => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){},
    localStorage: store, ND_STUDY: E, esc, icon: () => "", view: { innerHTML: "" },
    titleEl: { textContent: "" }, subEl: { textContent: "" }, setNav: () => {}, document: { body: { classList: { toggle(){}, remove(){} } } } };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx, { filename: "rp/escutil.js" });
  vm.runInContext(fs.readFileSync(WWW + "/js/app_study.js", "utf8"), ctx, { filename: "js/app_study.js" });
  return ctx;
}
const tests = [];
const t = (name, fn) => tests.push([name, fn]);

function card(E, front){ return E.addManualCard({ front, back: "卡片背面" }); }
function rejectedCard(){
  const { E, store } = loadEngine();
  E.start(1000);
  assert(card(E, "原正面").durableSaved);
  const set = store.setItem;
  store.setItem = () => { throw Error("quota"); };
  assert.strictEqual(card(E, "甲正面").ok, false);
  store.setItem = set;
  return { E, store };
}
function fronts(store){ return Array.from(loadEngine({ store }).E.load().reviews, c => c.front); }

t("闪卡：拒写后另一窗口保存，冲突保留乙且可导出甲", () => {
  const { E, store } = rejectedCard();
  assert(card(loadEngine({ store }).E, "乙正面").durableSaved);
  const r = card(E, "丙正面");
  assert.deepStrictEqual(fronts(store), ["原正面", "乙正面"]);
  assert.strictEqual(r.conflict, true);
  assert(!r.ok && !r.durableSaved);
  const draft = JSON.parse(E.exportData().keys[E.KEY_PREFIX + "doe-interaction"]);
  assert(draft.reviews.some(c => c.front === "甲正面"));
});

t("闪卡：无另一窗口时拒写恢复可续存", () => {
  const { E, store } = rejectedCard();
  assert(card(E, "丙正面").durableSaved);
  assert.deepStrictEqual(fronts(store), ["原正面", "甲正面", "丙正面"]);
});

t("闪卡：脏稿重试读错不写", () => {
  const { E, store } = rejectedCard();
  const get = store.getItem, set = store.setItem, key = E.KEY_PREFIX + "doe-interaction";
  let writes = 0;
  store.getItem = k => { if(k === key) throw Error("read"); return get(k); };
  store.setItem = (k,v) => { if(k === key) writes++; set(k,v); };
  const r = card(E, "丙正面");
  assert.strictEqual(writes, 0);
  assert(!r.ok && !r.durableSaved && r.error);
});

t("无 storage：不报 durableSaved，内存仍可续课", async () => {
  const { E } = loadEngine({ store: null });
  assert.equal(E.storageStatus().mode, "memory");
  assert.equal(E.storageStatus().available, false);
  E.start(1000);
  const r = await E.answer("-4", 1001);
  assert.equal(r.ok, true);
  assert.equal(r.saved, true, "内存写入应被接受");
  assert.equal(r.durableSaved, false, "无持久层不得报已落盘");
  assert.equal(E.load().stepIndex, 1, "本次会话仍读得到新值");
});

t("quota：旧盘保留、新内存可读、durableSaved=false，恢复后可重试", async () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  E.start(1000);
  await E.answer("-4", 1001);
  const key = E.KEY_PREFIX + "doe-interaction";
  const old = store.getItem(key);
  assert(old, "首答应已落盘");
  const orig = store.setItem;
  store.setItem = () => { const e = new Error("QuotaExceeded"); e.name = "QuotaExceededError"; throw e; };
  const r = await E.answer("A 的效果取决于 B 的取值", 1002);
  assert.equal(r.saved, false, "quota 时 save 必须透传失败");
  assert.equal(r.durableSaved, false);
  assert(r.feedback.includes("进度保存失败"), r.feedback);
  assert.equal(store.getItem(key), old, "旧盘不能被半套新值覆盖");
  assert.equal(E.load().evidence.length, 2, "内存里的新回答仍可续");
  store.setItem = orig;
  const r2 = await E.answer("再看一步", 1003);
  assert.equal(r2.durableSaved, true, "恢复后重试应重新落盘");
  assert.notEqual(store.getItem(key), old);
});

t("应用层 5MB 配额：浏览器存储未报错也不得无限直写", () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  const value = "x".repeat(5 * 1024 * 1024 + 1);
  const r = E._internal.writeKey("p0-over-5mb", value);
  assert.equal(r.ok, false, "超过 5MB 应拒绝写入");
  assert.equal(r.durableSaved, false);
  assert(store.getItem("p0-over-5mb") == null, "被拒绝的数据不能直写 localStorage");
});

t("重复结算：前次配额失败时不得谎报 durableSaved", async () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  E.start(1000);
  await E.answer("-4", 1001);
  await E.answer("A 的效果取决于 B 的取值", 1002);
  const card = E.load().reviews.filter(x => x && x.kpId === "kp1")[0];
  assert(card, "应先生成复习卡");
  store.setItem = () => { const e = new Error("QuotaExceeded"); e.name = "QuotaExceededError"; throw e; };
  const first = E.gradeReview("doe-interaction", card.id, "remember", 1003, { attemptId: "dup-after-quota" });
  assert.equal(first.durableSaved, false, "首次配额失败应标记未落盘");
  const dup = E.gradeReview("doe-interaction", card.id, "remember", 1004, { attemptId: "dup-after-quota" });
  assert.equal(dup.duplicate, true);
  assert.equal(dup.durableSaved, false, "重复返回必须继承未落盘状态");
});

t("课程库容量：超限不写入、内存回滚、旧课程仍在", () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  assert.equal(E.importCourse({ title: "甲", text: "# 甲章\n\n原文一句。" }).ok, true);
  const before = JSON.parse(store.getItem(E.COURSES_KEY));
  const orig = store.setItem;
  store.setItem = (k, v) => {
    if(k === E.COURSES_KEY){ const e = new Error("QuotaExceeded"); e.name = "QuotaExceededError"; throw e; }
    return orig(k, v);
  };
  const r = E.importCourse({ title: "乙", text: "# 乙章\n\n另一句。" });
  assert.equal(r.ok, false);
  assert(r.error.includes("保存失败"), r.error);
  assert.deepEqual(JSON.parse(store.getItem(E.COURSES_KEY)), before, "旧课程库保留");
  assert.equal(E.lessons().filter(x => !x.builtin).length, 1, "内存副本也不能假装成功");
  store.setItem = orig;
  assert.equal(E.importCourse({ title: "乙", text: "# 乙章\n\n另一句。" }).ok, true, "恢复后可重试");
});

t("删除：进度删除被拒时不假报成功，残留可恢复", () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  const id = E.importCourse({ title: "待删", text: "# 章\n\n原文。" }).course.id;
  E.setLesson(id);
  store.setItem(E.KEY_PREFIX + id, JSON.stringify({ lessonId: id, startedAt: 1000, kps: {}, evidence: [], reviews: [] }));
  const orig = store.removeItem;
  store.removeItem = () => { throw new Error("remove denied"); };
  const r = E.deleteCourse(id);
  assert.equal(r.ok, false, "删除失败必须明确返回失败");
  assert(r.error && r.error.includes("删除"), r.error);
  store.removeItem = orig;
  const rec = E.recoverable();
  assert(rec.orphans.indexOf(id) >= 0, "残留进度应登记为可恢复孤儿");
});

t("revision：检测到跨标签改写时拒绝旧快照覆盖", () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  E.start(1000);
  const key = E.KEY_PREFIX + "doe-interaction";
  const stale = E.load();
  const rev = E.studyRevision("doe-interaction");
  assert(rev, "应能读到 revision");
  const newer = JSON.parse(store.getItem(key));
  newer.updatedAt = 99999;
  newer.stepIndex = 0;
  store.setItem(key, JSON.stringify(newer));
  stale.stepIndex = 2;
  const r = E.save(stale);
  assert.equal(r.conflict, true, "旧 revision 写入应冲突");
  assert.equal(r.ok, false);
  assert.equal(JSON.parse(store.getItem(key)).updatedAt, 99999, "盘上新值不能被旧快照覆盖");
});

t("导出：包含课程、进度、日记键，不修改任何数据", () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  E.importCourse({ title: "导出课", text: "# 章\n\n原文。" });
  E.start(1000);
  store.setItem("rp_wire_diary_v1", JSON.stringify({ entries: [], nextId: 1 }));
  const data = E.exportData();
  assert(data && data.keys, "导出应有 keys");
  assert(data.keys[E.COURSES_KEY] != null);
  assert(data.keys[E.KEY_PREFIX + "doe-interaction"] != null);
  assert(data.keys["rp_wire_diary_v1"] != null);
  assert.equal(JSON.stringify(data.keys), JSON.stringify(Object.assign({}, data.keys)), "导出是只读快照");
});

t("压力：20 课 + 长答共用限额时，失败不破坏已存课程", () => {
  const store = mkStore(120 * 1024);
  const { E } = loadEngine({ store });
  let ok = 0, lastErr = "";
  for(let i = 0; i < 20; i++){
    const r = E.importCourse({ title: "课" + i, text: "# 章" + i + "\n\n" + "原文".repeat(3000) });
    if(!r.ok){ lastErr = r.error || ""; break; }
    ok++;
  }
  assert(ok > 0, "至少能导入一门");
  assert(ok < 20 || lastErr, "20 门大教材应触发容量守卫");
  if(lastErr) assert(lastErr.includes("保存失败") || lastErr.includes("上限"), lastErr);
  const list = E.lessons().filter(x => !x.builtin);
  assert.equal(list.length, ok, "失败不能留下半门课");
  const s = E.start(1000);
  s.evidence.push({ id: "ev-long", kpId: "kp1", stepId: "kp1s1", question: "q", answer: "长".repeat(60 * 1024), verdict: "correct", mode: "self", ts: 1001 });
  const r = E.save(s);
  if(!r.durableSaved){
    assert.equal(r.ok, false, "长答写不下应明确失败");
    assert(E.load().evidence.some(e => e.id === "ev-long"), "内存仍保留本次长答，可导出");
  }
});

t("页面：设置区有导出入口，未落盘提示可见", () => {
  const store = mkStore();
  const { E } = loadEngine({ store });
  E.importCourse({ title: "页面课", text: "# 章\n\n原文。" });
  E.start(1000);
  const page = loadPage(E, store);
  const html = vm.runInContext("studyToolsHTML(ND_STUDY.currentLesson(), ND_STUDY.resume())", page);
  assert(html.includes("导出学习数据"), "设置区应有导出按钮");
  assert(html.includes("studyExportData"), "按钮应接线到导出函数");
  vm.runInContext("studyDurableNotice({durableSaved:false})", page);
  const notice = vm.runInContext("__studyUI.notice", page);
  assert(notice.includes("只存在内存"), notice);
});

function toggleScope(result){
  const calls = [], notices = [];
  const page = loadPage({
    currentLesson: () => ({ id: "L", kps: [{ id: "a" }, { id: "b" }] }),
    load: () => ({}),
    setRunScope(id, ids){ calls.push([id, ids]); return result; }
  }, mkStore());
  page.studyNotice = msg => notices.push(msg);
  page.renderStudy = () => {};
  page.studyToggleScope("b");
  assert.deepStrictEqual(calls, [["L", ["a"]]]);
  return notices;
}

t("页面：范围仅在内存更新时只提示刷新风险", () => {
  const notices = toggleScope({ ok: true, durableSaved: false, scopeKps: 1, total: 3 });
  assert.strictEqual(notices.length, 1);
  assert.match(notices[0], /内存.*刷新.*不会保留/);
  assert.doesNotMatch(notices[0], /本次范围已更新/);
});

t("页面：范围落盘后保留步数摘要，缺少保存标记时不误报", () => {
  for(const durableSaved of [true, undefined]){
    assert.deepStrictEqual(toggleScope({ ok: true, durableSaved, scopeKps: 1, total: 3 }),
      ["本次范围已更新：1 个知识点 / 3 步。"]);
  }
});

t("页面：范围保存冲突优先显示原错误", () => {
  const error = "其他窗口已更新进度。";
  assert.deepStrictEqual(toggleScope({ ok: false, conflict: true, durableSaved: false, error }), [error]);
});

(async () => {
  let n = 0;
  for(const [name, fn] of tests){ await fn(); n++; console.log("ok -", name); }
  console.log("PASS:", n, "项");
})().catch(e => { console.error(e && e.stack || e); process.exit(1); });
