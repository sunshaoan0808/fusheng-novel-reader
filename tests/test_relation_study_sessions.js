/* 关系档案 · 课堂编组记录回归（2026-12-12）。
 * 负例先红：ND_STUDY 没有只读 sessionsFor，关系档案也不聚合编组记录。
 * 覆盖：只读查询（不改任何 localStorage 键）、按角色名过滤（主讲不算编组）、
 *      陪练/考官/记录员角色与课程标题/日期、排序、坏输入降级、
 *      档案聚合 counts.studySessions/hasAny、UI 渲染与 XSS 转义。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const { STUDY_FILES } = require("./study_files");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const NOW = new Date(2026, 11, 12, 20).getTime();

function mkStore() {
  const m = {};
  const st = {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    clear: () => { for (const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
  st._raw = m;
  return st;
}
function loadAll(store) {
  store = store || mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {},
    localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["rp/escutil.js", "rp/memory.js", "rp/apex.js", "rp/bonds.js", ...STUDY_FILES, "rp/relation_archive.js"]) {
    let src = fs.readFileSync(WWW + "/" + f, "utf8");
    if (f === "rp/memory.js") src += "\n;globalThis.RP_MEM = RP_MEM;";
    vm.runInContext(src, ctx, { filename: f });
  }
  ctx.ND_CLASSICS = {
    list: () => [
      { pkgId: "pkg-shuihu", name: "吴用", novel: "水浒传" },
      { pkgId: "pkg-shuihu", name: "林冲", novel: "水浒传" },
      { pkgId: "pkg-shuihu", name: "鲁智深", novel: "水浒传" }
    ],
    persona: () => null,
    buildPersonaText: () => "身份：沉稳。"
  };
  ctx.RP_WIRING = { favorTier: () => ({ value: 40, level: 2, levelName: "点头之交" }) };
  return { ctx, store, E: ctx.ND_STUDY, R: ctx.RP_RELARCHIVE, M: vm.runInContext("RP_MEM", ctx),
    B: ctx.RP_BONDS };
}
function patchUpdated(store, key, ts) {
  const s = JSON.parse(store.getItem(key));
  s.updatedAt = ts;
  store.setItem(key, JSON.stringify(s));
}
function seed(env) {
  const { E, store } = env;
  const g1 = E.createGoal({ type: "prep", title: "灯谜课", tutor: "pkg-shuihu|吴用" }, NOW);
  assert(g1.ok, g1.error);
  assert(E.startLesson(g1.course.id, NOW), "第一课开课");
  const c1 = E.setCrew({ sparring: "pkg-shuihu|林冲", examiner: "pkg-shuihu|鲁智深" }, NOW);
  assert(c1.ok && c1.stored, "第一课编组");
  patchUpdated(store, E.KEY_PREFIX + g1.course.id, NOW - 5000);

  const g2 = E.createGoal({ type: "creative", title: "写灯谜", goal: "写一则灯谜", tutor: "pkg-shuihu|吴用" }, NOW + 1000);
  assert(g2.ok, g2.error);
  assert(E.startLesson(g2.course.id, NOW + 1000), "第二课开课");
  const c2 = E.setCrew({ recorder: "pkg-shuihu|林冲" }, NOW + 1000);
  assert(c2.ok && c2.stored, "第二课编组");
  patchUpdated(store, E.KEY_PREFIX + g2.course.id, NOW);
  return { g1: g1.course, g2: g2.course };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

t("sessionsFor 已导出，空/坏输入返回空数组", () => {
  const { E } = loadAll();
  assert.equal(typeof E.sessionsFor, "function");
  assert.deepEqual(E.sessionsFor(""), []);
  assert.deepEqual(E.sessionsFor(null), []);
  assert.deepEqual(E.sessionsFor("查无此人"), []);
});

t("按角色名聚合编组记录：陪练/考官/记录员，带课程与日期，按最近排序", () => {
  const env = loadAll();
  const { g1, g2 } = seed(env);
  const list = env.E.sessionsFor("林冲");
  assert.equal(list.length, 2, "两门课的编组都算");
  assert.equal(list[0].lessonId, g2.id, "最近更新的排前");
  assert(list[0].roleText.indexOf("记录员") >= 0);
  assert(list[1].lessonId, g1.id);
  assert(list[1].roleText.indexOf("陪练") >= 0);
  assert(list[1].title === "灯谜课");
  assert(/^\d{4}-\d{2}-\d{2}$/.test(list[0].day), "带学习日期");
});

t("只认编组角色：主讲不在 crew 里，不算编组记录", () => {
  const env = loadAll();
  seed(env);
  assert.deepEqual(env.E.sessionsFor("吴用"), []);
});

t("名字首尾空白容忍；同一人多角色合并", () => {
  const env = loadAll();
  const { E, store } = env;
  const g = E.createGoal({ type: "prep", title: "双角色", tutor: "pkg-shuihu|吴用" }, NOW);
  E.startLesson(g.course.id, NOW);
  E.setCrew({ sparring: "pkg-shuihu|林冲", examiner: "pkg-shuihu|林冲" }, NOW);
  patchUpdated(store, E.KEY_PREFIX + g.course.id, NOW);
  const list = E.sessionsFor(" 林冲 ");
  assert.equal(list.length, 1);
  assert(list[0].roleText.indexOf("陪练") >= 0 && list[0].roleText.indexOf("考官") >= 0);
});

t("只读：sessionsFor 不新增/不改写任何 localStorage 键", () => {
  const env = loadAll();
  seed(env);
  const before = JSON.stringify(env.store._raw);
  env.E.sessionsFor("林冲");
  env.E.sessionsFor("吴用");
  assert.equal(JSON.stringify(env.store._raw), before, "查询只读");
});

t("关系档案聚合：study.sessions / counts.studySessions，无课程也有编组记录", () => {
  const env = loadAll();
  seed(env);
  const a = env.R.collect("run1", "林冲");
  assert.equal(a.study.courses.length, 0, "林冲不是主讲、课程也没有书来源");
  assert.equal(a.study.sessions.length, 2);
  assert.equal(a.counts.studySessions, 2);
  assert(a.hasAny, "只有编组记录也算有档案");
  assert(a.study.sessions[0].roleText.indexOf("记录员") >= 0);
});

t("关系档案只读：collect 与 sessionsFor 一起调用仍不改存储", () => {
  const env = loadAll();
  seed(env);
  const before = JSON.stringify(env.store._raw);
  env.R.collect("run1", "林冲");
  assert.equal(JSON.stringify(env.store._raw), before, "档案聚合只读");
});

t("UI：学习记录卡显示课堂编组，恶意标题/角色只输出转义文本", () => {
  const evil = '"><img src=x onerror=alert(1)>';
  const store = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {},
    localStorage: store, document: { body: { classList: { remove() {} } } }, scrollTo() {},
    view: { innerHTML: "" }, titleEl: { innerHTML: "", textContent: "" }, subEl: { textContent: "" } };
  ctx.window = ctx; ctx.globalThis = ctx;
  ctx.icon = () => "";
  ctx.esc = s => String(s == null ? "" : s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  vm.createContext(ctx);
  for (const f of ["rp/escutil.js", "js/app_relation.js"])
    vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });
  ctx.RP_RELARCHIVE = {
    collect: () => ({
      runId: "r1", name: "林冲",
      promises: [], experiences: [],
      study: {
        courses: [],
        sessions: [{
          lessonId: "l1", title: "灯谜" + evil,
          roles: [{ key: "sparring", role: "陪练" + evil }],
          roleText: "陪练" + evil, day: "2026-12-12", completed: false,
          done: 1, total: 4, pct: 25
        }],
        done: 0, total: 0, due: 0, streak: 0, todayStudied: false, lastDay: "", diaryCount: 0
      },
      counts: { promises: 0, experiences: 0, studyCourses: 0, studySessions: 1 },
      hasAny: true
    })
  };
  const html = vm.runInContext("renderRelationArchiveBody('r1','林冲')", ctx);
  assert(html.indexOf("课堂编组") >= 0, "缺少课堂编组段");
  assert(html.indexOf("<img src=x") < 0, "不能出现裸 img");
  assert(!/<img[^>]*onerror/i.test(html), "不能形成事件属性");
  assert(html.indexOf("&lt;img") >= 0, "恶意标题应转义显示");
});

console.log(`relation_study_sessions: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
