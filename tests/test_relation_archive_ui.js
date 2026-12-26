/* 关系档案 UI（2026-12-12）：角色页/收录架共用只读视图。
 * 覆盖：四张档案卡（好感/约定/共同经历/学习记录）都渲染；
 * 所有用户数据走 esc，恶意文本不能变成标签/事件；返回路径可回角色页/收录架。 */
const fs = require("fs"), vm = require("vm"), assert = require("assert");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";

function mkStore() {
  const m = {};
  return {
    getItem: k => (k in m ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    key: i => Object.keys(m)[i] || null,
    get length() { return Object.keys(m).length; }
  };
}
const store = mkStore();
const ctx = { console, JSON, Math, Date, Promise, setTimeout: () => 0, clearTimeout() {},
  localStorage: store, document: { body: { classList: { remove(){} } } },
  scrollTo(){}, view: { innerHTML: "" }, titleEl: { innerHTML: "", textContent: "" },
  subEl: { textContent: "" }, __backAction: null };
ctx.window = ctx; ctx.globalThis = ctx;
ctx.icon = () => "";
ctx.esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
vm.createContext(ctx);
for (const f of ["rp/escutil.js", "js/app_relation.js"])
  vm.runInContext(fs.readFileSync(WWW + "/" + f, "utf8"), ctx, { filename: f });

const evil = '"><img src=x onerror=alert(1)>';
ctx.RP_RELARCHIVE = {
  collect: () => ({
    runId: "r1", name: "林黛玉",
    favor: { value: 63, level: 3, levelName: "亲近" },
    promises: [{ text: "桥头见" + evil, topic: "灯会", ts: 1 }],
    experiences: [{ text: "一起看灯" + evil, kind: "誓言" + evil, ts: 1 }],
    study: {
      courses: [{ id: "c1", title: "灯谜" + evil, pct: 50, done: 3, total: 6, completed: false, due: 1, goalType: "creative" }],
      done: 3, total: 6, due: 1, streak: 4, todayStudied: true, lastDay: "2026-12-12", diaryCount: 1
    },
    counts: { promises: 1, experiences: 1, studyCourses: 1 },
    hasAny: true
  })
};

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

t("短记仅用当前档案，引用账本不代写，角色或存档不符不显示", () => {
  const html = ctx.renderRelationArchiveBody("r1", "林黛玉");
  assert(html.includes("生成关系短记"));
  const note = html.split("生成关系短记")[1].split("</details>")[0];
  for(const x of ["林黛玉", "亲近", "我还记得", "一起看灯", "桥头见", "&lt;img"]) assert(note.includes(x), x);
  assert(!/你说|你想|<img/.test(note));
  assert(!ctx.renderRelationArchiveBody("r2", "林黛玉").includes("生成关系短记"));
  assert(!ctx.renderRelationArchiveBody("r1", "吴用").includes("生成关系短记"));
});

t("四张档案卡齐全", () => {
  const html = vm.runInContext("renderRelationArchiveBody('r1','林黛玉')", ctx);
  ["关系档案", "好感", "约定", "共同经历", "学习记录", "亲近", "桥头见", "一起看灯", "灯谜"].forEach(s =>
    assert(html.indexOf(s) >= 0, "缺：" + s));
  assert(html.indexOf("63") >= 0 && html.indexOf("4 天") >= 0, "数值展示");
});

t("所有动态文本都转义，恶意串不能变成标签/事件", () => {
  const html = vm.runInContext("renderRelationArchiveBody('r1','林黛玉')", ctx);
  assert(html.indexOf("<img src=x") < 0, "不能出现裸 img");
  assert(!/<img[^>]*onerror/i.test(html), "不能形成事件属性");
  assert(html.indexOf("&lt;img") >= 0, "应保留转义后的可见文本");
});

t("角色页接线：详情 Tab 有「关系档案」，并调用共用只读视图", () => {
  const ch = fs.readFileSync(WWW + "/js/app_character.js", "utf8");
  assert(ch.indexOf('["relation","关系档案"]') >= 0, "详情页缺少关系档案 Tab");
  assert(ch.indexOf("renderRelationArchiveBody(runId, nm)") >= 0, "Tab 未调用共用视图");
});

t("收录架入口可打开完整页并回收录架", () => {
  let backCalled = 0;
  ctx.distillBackToPackages = () => { backCalled++; };
  vm.runInContext("openRelationArchive('r1','林黛玉','packages')", ctx);
  assert(ctx.view.innerHTML.indexOf("关系档案") >= 0);
  assert(ctx.titleEl.innerHTML.indexOf("关系档案") >= 0);
  vm.runInContext("relationArchiveBack()", ctx);
  assert.equal(backCalled, 1, "返回回收录架");
});

t("编年史：分章 Markdown、分章封顶、关键对白与好感档位", () => {
  const raw = {
    name: "林黛玉",
    favor: { value: 63, level: 3, levelName: "亲近" },
    promises: Array.from({ length: 10 }, (_, i) => ({ text: "约定" + i, topic: "灯会", ts: 1000 + i })),
    experiences: [
      { text: "初见时在潇湘馆借书", kind: "初见", ts: 100 },
      { text: "一起看灯", kind: "事件", ts: 200 },
      { text: "因误会争吵后和解", kind: "关系", impact: "更信任", ts: 300 },
      ...Array.from({ length: 12 }, (_, i) => ({ text: "日常" + i, kind: "事件", ts: 400 + i }))
    ],
    study: { courses: [{ title: "灯谜" }], sessions: [], done: 3, total: 6, due: 1, lastDay: "2026-12-12" }
  };
  const hist = [
    { role: "user", content: "你明天还来吗？", ts: 1000 },
    { role: "assistant", content: "嗯，桥头见，别忘了。", ts: 2000 },
    { role: "user", content: "好", ts: 3000 }
  ];
  const doc = ctx.buildRelationChronicle(raw, hist, { now: 5000 });
  const md = doc.markdown;
  assert(md.indexOf("# 关系编年史 · 林黛玉") === 0);
  ["## 好感档位变更点", "## 一、初遇", "## 二、升温", "## 三、转折", "## 四、当下", "## 关键对白摘引"].forEach(s =>
    assert(md.indexOf(s) >= 0, "缺章节：" + s));
  assert(md.indexOf("当下档位：亲近（63/100）") >= 0, "好感档位");
  assert(md.indexOf("更信任") >= 0 && md.indexOf("误会") >= 0, "转折点");
  assert(md.indexOf("桥头见") >= 0 && md.indexOf("你明天还来吗") >= 0, "关键对白摘引");
  assert(md.indexOf("另有") >= 0, "升温章应有封顶省略提示");
  assert.equal(doc.chapters.chujian, 1);
  assert.equal(doc.chapters.zhuanzhe, 1);
  const shengwen = md.split("## 二、升温")[1].split("## 三、转折")[0];
  assert((shengwen.match(/^- /gm) || []).length <= 8, "升温章条目不超过 8 条");
  assert(doc.quotes >= 1 && doc.sparse === false);
});

t("编年史：数据稀疏给空态，不编造内容", () => {
  const doc = ctx.buildRelationChronicle({}, [], { now: 5000 });
  assert.equal(doc.sparse, true);
  assert(doc.markdown.indexOf("只有骨架") >= 0);
  assert(doc.markdown.indexOf("还没有被记下来的事") >= 0);
});

t("编年史：generateRelationChronicle 下载 .md、稀疏时给空态、不调 LLM", () => {
  let dl = null;
  ctx.downloadRaw = (name, text, mime) => { dl = { name, text, mime }; };
  const slot = { innerHTML: "" };
  ctx.document.getElementById = id => (id === "rel-chron-slot" ? slot : null);
  let toast = "";
  ctx.rpToast = m => { toast = m; };
  ctx.RP_RELARCHIVE = { collectRaw: () => ({
    name: "林黛玉", favor: { value: 63, levelName: "亲近" },
    promises: [{ text: "桥头见", topic: "灯会", ts: 1000 }],
    experiences: [{ text: "初见借书", kind: "初见", ts: 100 }],
    study: { courses: [], sessions: [], done: 0, total: 0, due: 0, lastDay: "" }
  }) };
  vm.runInContext("REL_ARCHIVE = { runId: 'r1', name: '林黛玉' };", ctx);
  ctx.getHistSafe = () => [{ role: "assistant", content: "明天桥头见，别忘了？", ts: 2000 }];
  const r = ctx.generateRelationChronicle();
  assert(r.ok === true && r.sparse === false);
  assert(dl && /\.md$/.test(dl.name) && dl.mime.indexOf("markdown") >= 0, "下载 .md");
  assert(dl.text.indexOf("# 关系编年史 · 林黛玉") === 0);
  assert(slot.innerHTML.indexOf("已生成") >= 0);
  assert(toast.indexOf("已生成") >= 0);
  assert(ctx.window.__relChronLast && ctx.window.__relChronLast.markdown === dl.text);
  // 稀疏空态
  dl = null; slot.innerHTML = "";
  ctx.RP_RELARCHIVE = { collectRaw: () => ({ name: "林黛玉", favor: null, promises: [], experiences: [], study: { courses: [], sessions: [] } }) };
  ctx.getHistSafe = () => [];
  const r2 = ctx.generateRelationChronicle();
  assert(r2.ok === false && r2.sparse === true && r2.markdown === "");
  assert(dl === null, "稀疏时不下载");
  assert(slot.innerHTML.indexOf("太少") >= 0, "空态提示");
  const src = fs.readFileSync(WWW + "/js/app_relation.js", "utf8");
  const seg = src.slice(src.indexOf("function buildRelationChronicle"), src.indexOf("function renderRelationArchiveBody"));
  assert(!/RP_LLM|callLLM|fetch\(|XMLHttpRequest/.test(seg), "编年史不调 LLM/网络");
});

console.log(`relation_archive_ui: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
