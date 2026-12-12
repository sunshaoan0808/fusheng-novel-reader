/* 关系档案（2026-12-12）：只读聚合已有关系记忆。
 * 覆盖：空态、好感/约定/共同经历/同修记录的聚合、按角色/书过滤、
 * 只读（collect 不写 localStorage）、heartbeat 素材（约定/未完话头/场景线）。
 * 修前红：rp/relation_archive.js 不存在。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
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
function load() {
  const store = mkStore();
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["rp/escutil.js", "rp/memory.js", "rp/apex.js", "rp/bonds.js", "rp/study.js", "rp/relation_archive.js"]) {
    let src = fs.readFileSync(WWW + "/" + f, "utf8");
    if (f === "rp/memory.js") src += "\n;globalThis.RP_MEM = RP_MEM;";
    vm.runInContext(src, ctx, { filename: f });
  }
  ctx.ND_CLASSICS = {
    list: () => [
      { pkgId: "p1", name: "林黛玉", novel: "红楼梦" },
      { pkgId: "p2", name: "吴用", novel: "水浒传" }
    ],
    persona: () => null,
    buildPersonaText: () => ""
  };
  ctx.RP_WIRING = { favorTier: () => ({ value: 63, level: 3, levelName: "亲近" }) };
  return { store, ctx, R: ctx.RP_RELARCHIVE, M: vm.runInContext("RP_MEM", ctx), B: ctx.RP_BONDS, E: ctx.ND_STUDY };
}

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

t("模块导出 collect / heartbeatMaterials", () => {
  const { R } = load();
  assert(R && typeof R.collect === "function" && typeof R.heartbeatMaterials === "function");
});

t("空数据：不抛错，各段为空，hasAny=false", () => {
  const { R } = load();
  const a = R.collect("run-empty", "林黛玉");
  assert.equal(a.promises.length, 0);
  assert.equal(a.experiences.length, 0);
  assert.equal(a.study.courses.length, 0);
  assert.equal(a.hasAny, false);
  assert(a.favor && a.favor.value === 63, "好感来自现有 favorTier");
});

t("聚合：约定来自 event3.agreements，共同经历来自羁绊簿+事件+记录", () => {
  const { R, M, B, ctx } = load();
  const st = {
    migrated3: true, short: [],
    profile3: [],
    event3: [
      { id: 1, topic: "灯会", state: "约好一起去看灯", agreements: "明天酉时在桥头见", kind: "关系", ts: NOW, updatedAt: NOW },
      { id: 2, topic: "躲雨", state: "一起在屋檐下等雨停", kind: "事件", ts: NOW - 1000, updatedAt: NOW - 1000 }
    ],
    record3: [{ id: 3, gist: "一起抄完了一页诗", ts: NOW - 2000 }]
  };
  M.save("run1", "林黛玉", st);
  B.add("run1", "林黛玉", "玩家", "誓言", "一起看过上元灯");
  const a = R.collect("run1", "林黛玉");
  assert.equal(a.promises.length, 1);
  assert(a.promises[0].text.indexOf("桥头") >= 0);
  assert(a.experiences.some(x => x.text.indexOf("上元灯") >= 0), "羁绊簿共同经历");
  assert(a.experiences.some(x => x.text.indexOf("躲雨") >= 0 || x.text.indexOf("屋檐") >= 0), "事件共同经历");
  assert(a.experiences.some(x => x.text.indexOf("抄完") >= 0), "记录共同经历");
  assert.equal(a.counts.promises, 1);
  assert(a.hasAny);
  assert(typeof ctx.RP_MEM.get("run1", "林黛玉").event3[0].agreements === "string");
});

t("同修记录：只收导师是本人或同书的课程，并带进度/到期/最近学习日", () => {
  const { R, E } = load();
  const c1 = E.createGoal({ type: "creative", title: "写灯谜", goal: "写一则灯谜", tutor: "p1|林黛玉" });
  assert(c1.ok, c1.error);
  const c2 = E.createGoal({ type: "prep", title: "备课", goal: "备课", tutor: "p2|吴用" });
  assert(c2.ok, c2.error);
  E.noteActivity(c1.course.id, 2, NOW);
  E.noteActivity(c2.course.id, 1, NOW);
  const a = R.collect("run1", "林黛玉");
  assert.equal(a.study.courses.length, 1, "只收林黛玉的课");
  assert.equal(a.study.courses[0].id, c1.course.id);
  assert(a.study.courses[0].total > 0);
  assert(a.study.lastDay, "有最近学习日");
  assert(a.counts.studyCourses === 1);
});

t("只读：collect 不新增/不改写任何 localStorage 键", () => {
  const { R, M, B, E, store } = load();
  M.save("run1", "林黛玉", {
    migrated3: true, short: [],
    event3: [{ id: 1, topic: "灯会", state: "一起看灯", agreements: "桥头见", ts: NOW }],
    record3: []
  });
  B.add("run1", "林黛玉", "玩家", "誓言", "一起看过灯");
  const c = E.createGoal({ type: "creative", title: "写灯谜", goal: "写灯谜", tutor: "p1|林黛玉" });
  E.noteActivity(c.course.id, 1, NOW);
  const before = JSON.stringify(store._raw);
  R.collect("run1", "林黛玉");
  R.heartbeatMaterials("run1", "林黛玉", [
    { role: "assistant", content: "明天酉时，桥头见？", scene: { place: "潇湘馆", period: "night" }, ts: NOW }
  ]);
  assert.equal(JSON.stringify(store._raw), before, "档案视图只读");
});

t("heartbeat 素材：约定、未完话头、当前场景", () => {
  const { R, M, B } = load();
  M.save("run1", "林黛玉", {
    migrated3: true, short: [],
    event3: [{ id: 1, topic: "灯会", state: "约好一起看灯", agreements: "明天酉时在桥头见", ts: NOW }],
    record3: []
  });
  B.add("run1", "林黛玉", "玩家", "誓言", "一起看过灯");
  const m = R.heartbeatMaterials("run1", "林黛玉", [
    { role: "user", content: "我先走了", ts: NOW - 1000 },
    { role: "assistant", content: "明天酉时，桥头见？", scene: { place: "潇湘馆", period: "night", weather: "rain" }, ts: NOW }
  ]);
  assert(m.promises.join("").indexOf("桥头") >= 0, "约定素材");
  assert(m.continuation.indexOf("桥头见") >= 0, "未完话头素材");
  assert(m.scene.indexOf("潇湘馆") >= 0 && (m.scene.indexOf("night") >= 0 || m.scene.indexOf("夜里") >= 0), "场景线素材");
});

console.log(`relation_archive: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
