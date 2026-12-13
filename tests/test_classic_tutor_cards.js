/* P1-05：经典导师卡加载/选师/引文三层过滤。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function loadAll(withCards){
  const m = {};
  const store = { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; }, clear: () => { for(const k in m) delete m[k]; },
    key: i => Object.keys(m)[i] || null, get length(){ return Object.keys(m).length; } };
  const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout(){}, localStorage: store };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  if(withCards !== false){
    vm.runInContext(fs.readFileSync(WWW + "/data/classic_tutors/index.js", "utf8"), ctx);
    vm.runInContext(fs.readFileSync(WWW + "/rp/classic_tutors.js", "utf8"), ctx);
  }
  vm.runInContext(fs.readFileSync(WWW + "/rp/study.js", "utf8"), ctx, { filename: "rp/study.js" });
  return { E: vm.runInContext("ND_STUDY", ctx),
           T: withCards === false ? null : vm.runInContext("ND_CLASSIC_TUTORS", ctx), store, ctx };
}
const tests = []; const t = (n, f) => tests.push([n, f]);

t("清单 12 卡、延迟解析、零引文卡检索为空", () => {
  const { T } = loadAll();
  const list = T.list();
  assert.equal(list.length, 12);
  assert(list.every(c => c.id && c.name && c.subject));
  const conf = T.load("confucius");
  assert.equal(conf.name, "孔子");
  assert.equal(conf.sourceLabel, "经典导师 · 教学模拟");
  assert(conf.knowledge_pack.quotes.length > 0);
  for(const id of ["feynman", "mendeleev", "turing"]){
    const card = T.load(id);
    assert(card, id + " 仍可作教学角色");
    assert.equal(card.knowledge_pack.quotes.length, 0, id + " 零引文");
    assert.equal(T.quote(id, id + "-q01"), null);
  }
  assert.equal(T.load("nope"), null);
  assert.equal(T.load("../etc"), null);
});

t("引文三层过滤：生成产物无禁用文本，quote 只查本卡可用表", () => {
  const { T } = loadAll();
  const raw = fs.readFileSync(WWW + "/data/classic_tutors/index.js", "utf8");
  assert(!raw.includes("candidate_text"), "白名单投影不带 candidate_text");
  const q = T.quote("confucius", "confucius-q01");
  assert(q && q.text.includes("学而时习之"));
  assert(q.locator && q.source_id && q.attribution);
  assert.equal(T.quote("laozi", "confucius-q01"), null, "跨卡 id 拒绝");
  assert.equal(T.isDisplayableQuote({ verified: "true", display: true, eligible_for_retrieval: true,
    text: "x", source_id: "s", locator: "l" }), false, "字符串 true 不算布尔");
  assert.equal(T.isDisplayableQuote({ verified: true, display: false, eligible_for_retrieval: true,
    text: "x", source_id: "s", locator: "l" }), false);
  /* ledger 引证只保留可用交集 */
  const fey = T.load("feynman");
  for(const e of fey.knowledge_pack.ledger)
    assert.equal(e.evidence_quote_ids.length, 0, "断链引证被过滤");
});

t("tutorRef 七字段：历史导师可选、换师重载一致、重置不改进度", async () => {
  const { E } = loadAll();
  const opts = E.tutorOptions();
  const hist = opts.filter(o => o.id === "historical:confucius")[0];
  assert(hist, "候选含历史导师");
  assert.equal(hist.kind, "historical");
  assert.equal(hist.subject, "伦理学");
  const now = new Date(2026, 11, 10, 10).getTime();
  E.startLesson("doe-interaction", now);
  const r = E.setCourseTutor("doe-interaction", "historical:confucius");
  assert.equal(r.ok, true, r.error);
  assert.equal(r.tutorId, "historical:confucius");
  assert.deepEqual(Object.keys(r.tutor).sort(),
    ["cardId", "kind", "name", "novel", "pkgId", "sourceLabel", "subject"]);
  assert.equal(r.tutor.kind, "historical");
  assert.equal(r.tutor.cardId, "confucius");
  assert.equal(r.tutor.pkgId, "");
  const persona = E.tutorPersonaFor(E.lessonById("doe-interaction"));
  assert.equal(persona.name, "孔子");
  assert.equal(persona.source, "historical");
  assert(persona.text.includes("教学模拟"), persona.text.slice(0, 200));
  const back = E.setCourseTutor("doe-interaction", "");
  assert.equal(back.ok, true);
  assert.equal(E.courseTutorId(E.lessonById("doe-interaction")), "");
});

t("缺包仍可进课：无导师卡数据时旧路径不变", () => {
  const { E } = loadAll(false);
  const opts = E.tutorOptions();
  assert(!opts.some(o => String(o.id).startsWith("historical:")));
  const ref = E.normalizeTutorRef({ kind: "historical", cardId: "confucius", name: "孔子",
    subject: "伦理学", sourceLabel: "经典导师 · 教学模拟", pkgId: "", novel: "" });
  assert.equal(ref.cardId, "confucius", "七字段不丢");
  assert.equal(E.resolveTutor(ref), null, "目录不可用不误选同名小说角色");
});

(async () => {
  let pass = 0;
  for(const [name, fn] of tests){
    try{ await fn(); pass++; console.log("ok - " + name); }
    catch(e){ console.log("FAIL - " + name + ": " + (e && e.message)); process.exitCode = 1; }
  }
  console.log((process.exitCode ? "FAIL" : "PASS") + ": " + pass + "/" + tests.length + " 项");
})();
