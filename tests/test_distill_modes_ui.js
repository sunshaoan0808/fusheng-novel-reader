/* 分级蒸馏 UI 纯函数回归（2026-12-03）：默认分级口径与包 meta 档位读取。
 * 默认口径：发现 importance（1-10 戏份分）>=7 精蒸、其余粗蒸，边界 7 算精蒸。
 * getPkgCharMode：只有 meta 里明确记 batch 才是粗蒸；老包无 distillModes
 * 字段、无此人记录、pkg 为 null 一律按 full（向后兼容，老包零变化）。
 * 整文件加载 distill_ui.js（假 DOM 最小集）+ 真 distill_package.js。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const mem = new Map();
const localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  key: i => Array.from(mem.keys())[i] || null,
  get length() { return mem.size; },
  clear: () => mem.clear()
};
function mkEl() {
  return { innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {},
    firstElementChild: { style: {} },
    addEventListener: function () {},
    classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: () => false },
    querySelectorAll: () => [], querySelector: () => null, closest: () => null };
}
const sb = {
  localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
  parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
  document: {
    getElementById: () => null,
    querySelectorAll: () => [], querySelector: () => null,
    addEventListener: function () {}, createElement: () => mkEl(),
  },
};
const ctx = vm.createContext(sb);
sb.window = sb; sb.globalThis = sb;
vm.runInContext(rp("distill_package.js"), ctx, { filename: "distill_package.js" });
vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
const UI = sb.DISTILL_UI, PKG = sb.DISTILL_PACKAGE;
t("模块加载成功", !!UI && !!PKG);

/* 默认分级（2026-12-22 配额对齐：按排序位次 前1-3 full / 第4-15 batch / 第16+ skeleton） */
const modes = UI.defaultCharModes([
  { name: "主角一", importance: 10 }, { name: "主角二", importance: 9 },
  { name: "主角三", importance: 7 }, { name: "配角", importance: 6 },
  { name: "路人", importance: 1 }, { name: "无分", importance: 0 }, { name: "缺分" },
]);
t("前3名默认精蒸", modes["主角一"] === "full" && modes["主角二"] === "full" && modes["主角三"] === "full");
t("第4名起默认粗蒸/速写", modes["配角"] === "batch");
t("第5名默认粗蒸/速写", modes["路人"] === "batch");
t("★0/缺失（第6-7名）默认粗蒸", modes["无分"] === "batch" && modes["缺分"] === "batch");
const modes20 = UI.defaultCharModes(Array.from({length: 18}, (_, i) => ({ name: "位" + (i + 1), importance: 20 - i })));
t("第16+名默认骨架 skeleton", modes20["位15"] === "batch" && modes20["位16"] === "skeleton" && modes20["位18"] === "skeleton");
t("空名单得空表", Object.keys(UI.defaultCharModes([])).length === 0 &&
  Object.keys(UI.defaultCharModes(null)).length === 0);

/* 金字塔硬配额：只限制本轮蒸馏，候选名单仍完整保留 */
const pyramidChars = [
  { name: "甲", importance: 10, count: 2 }, { name: "乙", importance: 9, count: 8 },
  { name: "丙", importance: 8, count: 7 }, { name: "丁", importance: 7, count: 6 },
  { name: "戊", importance: 6, count: 5 }, { name: "己", importance: 5, count: 4 },
  { name: "庚", importance: 4, count: 3 }, { name: "辛", importance: 3, count: 2 },
  { name: "壬", importance: 2, count: 1 }, { name: "癸", importance: 1, count: 1 },
];
const pyramidSelected = Object.fromEntries(pyramidChars.map(c => [c.name, true]));
const pyramidModes = Object.fromEntries(pyramidChars.map(c => [c.name, "full"]));
const pyramid = UI.pyramidQuota(pyramidChars, pyramidSelected, pyramidModes);
t("金字塔主角最多3人", pyramid.lead.length === 3 && pyramid.lead.join("") === "甲乙丙");
t("金字塔配角速写最多12人", pyramid.supporting.length === 7 && pyramid.omitted.length === 0);
t("配额不丢候选", pyramid.run.length === 10 && pyramid.modes.丁 === "batch");
const manyChars = Array.from({length: 20}, (_, i) => ({name: "人" + i, importance: 20 - i, count: 20 - i}));
const manySelected = Object.fromEntries(manyChars.map(c => [c.name, true]));
const manyModes = Object.fromEntries(manyChars.map(c => [c.name, "batch"]));
const many = UI.pyramidQuota(manyChars, manySelected, manyModes);
t("配角超额保留为候选", many.lead.length === 0 && many.supporting.length === 12 && many.omitted.length === 8);
t("全精按钮遵守主角上限", Object.values(UI.pyramidModesFor(manyChars, manySelected, "full"))
  .filter(v => v === "full").length === 3);
t("配额提示说明超额候选", /超出配额 8 人/.test(UI.pyramidHintText(manyChars, manySelected, manyModes)));

/* 档位读取（向后兼容） */
t("null 包按精蒸", UI.getPkgCharMode(null, "甲") === "full");
t("无 distillModes 字段按精蒸", UI.getPkgCharMode({ id: "p" }, "甲") === "full");
t("记了 batch 才是粗蒸", UI.getPkgCharMode({ distillModes: { "甲": "batch" } }, "甲") === "batch");
t("记了 full 是精蒸", UI.getPkgCharMode({ distillModes: { "甲": "full" } }, "甲") === "full");
t("别人是 batch 不影响本人", UI.getPkgCharMode({ distillModes: { "乙": "batch" } }, "甲") === "full");
t("脏值按精蒸", UI.getPkgCharMode({ distillModes: { "甲": "weird" } }, "甲") === "full");

/* 真包往返：createPackage → 写 meta 档位 → getPackage 读回 */
const pkg = PKG.createPackage("测试书");
pkg.characters = [{ name: "甲", aliases: [], importance: 9 }, { name: "乙", aliases: [], importance: 4 }];
PKG.updatePackage(pkg);
t("新建包默认无 distillModes", !("distillModes" in (PKG.getPackage(pkg.id) || {})));
pkg.distillModes = { "乙": "batch" };
PKG.updatePackage(pkg);
const back = PKG.getPackage(pkg.id);
t("档位经 meta 往返", UI.getPkgCharMode(back, "乙") === "batch" && UI.getPkgCharMode(back, "甲") === "full");

/* 删包要连 char_backups 分区一起清（DATA_KEYS 已登记） */
PKG.saveData(pkg.id, "char_backups", { "乙": { card: { name: "乙" }, mode: "batch", ts: 1 } });
PKG.deletePackage(pkg.id);
t("删包清 char_backups", PKG.getData(pkg.id, "char_backups") === null);
t("删包清 meta", PKG.getPackage(pkg.id) === null);

console.log(`test_distill_modes_ui: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
