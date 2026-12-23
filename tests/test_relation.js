/* 关系档案分段 app_relation.js 打磨回归（2026-12-18, polish/relation-qwen）
 * 覆盖三个修复：①详情 Tab 陈态 REL_ARCHIVE 导致编年史生成错角色；
 * ②下载全通道失败仍报"已开始下载"（吞失败）；③a.click() 抛异常泄漏 objectURL/锚点。
 * 旧代码下三条均应为红。 */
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
const ctx = { console, JSON, Math, Date, Promise, setTimeout: fn => { fn(); return 1; }, clearTimeout() {},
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

let pass = 0, fail = 0;
const t = (name, fn) => {
  try { fn(); pass++; }
  catch (e) { fail++; console.log("FAIL:", name, "—", e.message); }
};

/* 通用假数据：非稀疏、可生成 */
function richRaw(name) {
  return { name: name, favor: { value: 63, levelName: "亲近" },
    promises: [{ text: "桥头见", topic: "灯会", ts: 1000 }],
    experiences: [{ text: "初见借书", kind: "初见", ts: 100 }],
    study: { courses: [], sessions: [], done: 0, total: 0, due: 0, lastDay: "" } };
}

t("详情Tab陈态：renderRelationArchiveBody 后生成编年史必须用当前角色", () => {
  const args = [];
  ctx.RP_RELARCHIVE = { collectRaw: (runId, name) => { args.push([runId, name]); return richRaw(name); } };
  ctx.downloadRaw = () => {};
  ctx.getHistSafe = () => [];
  ctx.document.getElementById = () => null;
  // 模拟角色详情页 Tab 直渲（不经 openRelationArchive）：先 A 后 B
  vm.runInContext("renderRelationArchiveBody('rA','A角')", ctx);
  vm.runInContext("renderRelationArchiveBody('rB','B角')", ctx);
  const r = ctx.generateRelationChronicle();
  assert(r.ok === true, "应能生成");
  assert(r.downloaded === true, "downloadRaw 通道成功时应报 downloaded:true");
  assert.deepStrictEqual(args[args.length - 1], ["rB", "B角"],
    "collectRaw 必须收到当前角色 rB/B角（陈态修复前是首次渲染的 rA/A角）");
  assert(r.fileName.indexOf("B角") >= 0, "文件名应含当前角色名，实为 " + r.fileName);
});

t("下载全通道失败：提示必须诚实，不得谎报已开始下载", () => {
  ctx.RP_RELARCHIVE = { collectRaw: () => richRaw("林黛玉") };
  ctx.getHistSafe = () => [];
  const slot = { innerHTML: "" };
  ctx.document.getElementById = id => (id === "rel-chron-slot" ? slot : null);
  ctx.rpToast = () => {};
  // 无 Blob/URL/downloadRaw/copyText：relChronDownload 全通道失败
  delete ctx.downloadRaw;
  const r = ctx.generateRelationChronicle();
  assert(r.ok === true, "文档本体仍算生成成功");
  assert(r.downloaded === false, "全通道失败应报 downloaded:false");
  assert(slot.innerHTML.indexOf("已生成") >= 0, "保留已生成措辞");
  assert(slot.innerHTML.indexOf("开始下载") < 0 || slot.innerHTML.indexOf("失败") >= 0 || slot.innerHTML.indexOf("未能") >= 0,
    "全通道失败时不得谎报已开始下载");
});

t("下载 click 抛异常：objectURL 必须回收、锚点必须移除，并回落 downloadRaw", () => {
  let created = 0, revoked = 0, removed = 0, dl = null;
  ctx.Blob = function (arr, o) { this.arr = arr; this.o = o; };
  ctx.URL = { createObjectURL() { created++; return "blob:x/1"; }, revokeObjectURL() { revoked++; } };
  ctx.document.body.appendChild = () => {};
  ctx.downloadRaw = (name, text, mime) => { dl = { name, text, mime }; };
  ctx.document.createElement = () => ({
    click() { throw new Error("click blocked"); },
    remove() { removed++; }
  });
  ctx.RP_RELARCHIVE = { collectRaw: () => richRaw("林黛玉") };
  ctx.getHistSafe = () => [];
  ctx.document.getElementById = () => null;
  const r = ctx.generateRelationChronicle();
  assert(r.ok === true);
  assert(dl && /\.md$/.test(dl.name), "应回落 downloadRaw");
  assert.equal(created, 1, "建过一次 objectURL");
  assert.equal(revoked, 1, "抛异常也必须 revoke，否则泄漏");
  assert.equal(removed, 1, "抛异常也必须移除挂进 body 的锚点");
});

console.log(`relation_polish: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
