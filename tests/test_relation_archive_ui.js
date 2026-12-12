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

console.log(`relation_archive_ui: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
