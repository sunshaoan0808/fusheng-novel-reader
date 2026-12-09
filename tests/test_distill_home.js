/* 蒸馏入口改版回归 (2026-11-28 用户口径): 点「蒸馏」先落主页(上传+剧本包),
 * 蒸馏中不被进度页劫持; 进度在主页下方成条, 点条进详情; prog 双写两处,
 * 人在哪一页都实时刷; 完成落点按所在页分流(详情页->完成页, 主页->原地刷新)。
 * 上一版 show() 蒸馏中强制 step4 的行为必须消失。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const src = rp("distill_ui.js");
function fnBody(name) {
  const i = src.indexOf("function " + name + "(");
  if (i < 0) return "";
  const j = src.indexOf("\nfunction ", i + 10);
  return src.slice(i, j < 0 ? undefined : j);
}
t("show() 不再把蒸馏中用户拽进进度页", !/S\.step = 4/.test(fnBody("show")));
t("show() 蒸馏中落主页(step 0)", /S\.step = 0/.test(fnBody("show")));
t("openProgress 存在且进 step 4", /S\.step = 4/.test(fnBody("openProgress")));
t("openProgress 接回阶段与进度快照", /restoreStages\(\)/.test(fnBody("openProgress")) && /paintProg\(r\)/.test(fnBody("openProgress")));
t("paintProg 双写详情与主页条", /d_msg/.test(fnBody("paintProg")) && /d_strip_msg/.test(fnBody("paintProg")) && /d_strip_bar/.test(fnBody("paintProg")));
t("主页含进度条渲染(按 run 列表)", /runStripsHtml\(\)/.test(src) && /var RUNS = \{\}/.test(src));
t("进度条整条可点进详情", /data-dact="openProgress"/.test(fnBody("runStripHtml")));
t("点击分发接了 openProgress(带包 id)", /case "openProgress": openProgress\(d\.did\)/.test(src));
t("两处 prog() 都走 paintProg(run)", (src.match(/paintProg\(run\)/g) || []).length >= 2);
t("完成落点按所在页分流", /S\.viewPkgId === run\.pkgId && S\.step === 4\)\{ S\.step = 5; render\(\); \}/.test(src) && /else if\(S\.step === 0\)\{ render\(\); \}/.test(src));
t("详情页蒸馏中有返回主页按钮", /返回主页（蒸馏继续在后台跑）/.test(src));
t("开跑注册独立 run 上下文", /RUNS\[run\.pkgId\] = run/.test(src));
t("同包重复开跑被拦下去看现有 run", /if\(RUNS\[S\.pkg\.id\]\)\{ openProgress\(S\.pkg\.id\); return; \}/.test(src));
t("落卡按包 id 不读全局 pkg", /function saveCardFor\(pkgId, ch, entry\)/.test(src) && /saveCharacterCard\(pkgId, ch, card\)/.test(src));
t("会话按包多条存储", /nd_distill_sessions/.test(src) && /function writeSessionFor/.test(src));
t("运行中的包禁止删除", /if\(RUNS\[pkgId\]\)\{ rpToast\("这个剧本包正在蒸馏中/.test(src));
t("重蒸与整本同包互斥", /if\(RUNS\[R\.pkgId\]\)\{ rpToast\("这个剧本包正在蒸馏中，等它跑完再来重蒸"\)/.test(src));

/* 行为: 假 DOM 下 show() 落主页, 上传区与剧本包列表都在 */
const mem = new Map();
function mkEl() {
  return { innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {},
    firstElementChild: { style: {} },
    addEventListener: function () {}, classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: () => false },
    querySelectorAll: () => [], querySelector: () => null, closest: () => null };
}
const view = mkEl();
const sb = {
  localStorage: {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  },
  document: {
    getElementById: id => (id === "view" ? view : null),
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener: function () {}, createElement: () => mkEl(),
  },
  DISTILL_PACKAGE: {
    listPackages: () => [{ id: "pkg1", novel: "测试书", created: 1 }],
    listCharacterCards: () => [{ name: "甲", hasCard: true }, { name: "乙", hasCard: true }],
  },
  console, Date, Math, JSON, RegExp, Object, Array, String, Number,
  parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
};
const ctx = vm.createContext(sb);
sb.window = sb; sb.globalThis = sb;
vm.runInContext(src, ctx, { filename: "distill_ui.js" });
const U = sb.DISTILL_UI;
t("api 导出 openProgress", typeof U.openProgress === "function");
U.show();
t("show() 渲染出上传区", view.innerHTML.indexOf("d_file") >= 0);
t("show() 渲染出已有剧本包", view.innerHTML.indexOf("已有剧本包") >= 0 && view.innerHTML.indexOf("测试书") >= 0);
t("未蒸馏时主页无进度条", view.innerHTML.indexOf("d_strip_msg") < 0);

console.log(`test_distill_home: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
