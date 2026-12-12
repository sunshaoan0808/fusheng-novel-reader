/* S5 收录资格 + 升降级回归（2026-12-12）。
 * 负例先红：改动前 classics.toggle 不看 tier（配角也能收录）、distill_ui 无
 * summarizeCardToCast/demoteChar/suggestDemotions。本文件覆盖：
 *   配角不可收录、重点可收录；规则摘要降级写 cast/删卡/改 tier/写 change_log；
 *   整理角色的建议口径（只建议粗蒸且戏份低、跳过收录/小助手）；
 *   老包打开零变化（无 tier 视为 lead、无 cast 不生成）。
 * 整文件加载真 distill_package.js + classics.js + distill_ui.js（假 DOM 最小集）。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const mem = new Map(), idb = new Map();
const localStorage = {
  getItem: k => (mem.has(k) ? mem.get(k) : null),
  setItem: (k, v) => mem.set(k, String(v)),
  removeItem: k => mem.delete(k),
  key: i => Array.from(mem.keys())[i] || null,
  get length() { return mem.size; },
  clear: () => mem.clear()
};
const RP_STORE = {
  getSync: k => (idb.has(k) ? idb.get(k) : (mem.has(k) ? mem.get(k) : null)),
  cacheSet: () => {},
  syncBig: (k, v) => idb.set(k, String(v)),
  removeItemAsync: k => { idb.delete(k); mem.delete(k); },
  hasIdbMark: k => idb.has(k)
};
function mkEl() {
  return { innerHTML: "", textContent: "", style: {}, disabled: false, dataset: {},
    addEventListener: function () {},
    classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: () => false },
    querySelectorAll: () => [], querySelector: () => null, closest: () => null };
}
const sb = {
  localStorage, RP_STORE, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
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
vm.runInContext(rp("classics.js"), ctx, { filename: "classics.js" });
vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
const PKG = sb.DISTILL_PACKAGE, C = sb.ND_CLASSICS, UI = sb.DISTILL_UI;
t("模块加载成功", !!PKG && !!C && !!UI && typeof UI.demoteChar === "function");

/* ---- 造包：甲/丙粗蒸低戏份、乙精蒸高戏份 ---- */
const pkg = PKG.createPackage("测试书");
pkg.characters = [
  { name: "甲", aliases: ["小甲"], importance: 4, count: 3 },
  { name: "乙", aliases: [], importance: 9, count: 30 },
  { name: "丙", aliases: [], importance: 3, count: 2 }
];
pkg.distillModes = { "甲": "batch", "丙": "batch" };
PKG.updatePackage(pkg);
PKG.saveCharacterCard(pkg.id, "甲", {
  name: "甲", description: "账房先生",
  _distill: {
    core_identity: "城里的账房先生，精于算计",
    speech_style: "慢条斯理，爱用数目字",
    core_traits: "精明,谨慎",
    typical_lines: "账目没错。；银钱的事，一分也不能差。",
    ooc_redline: "绝不私吞东家的银子"
  }
});
PKG.saveCharacterCard(pkg.id, "乙", { name: "乙", _distill: { core_identity: "主角", speech_style: "爽利" } });
PKG.saveCharacterCard(pkg.id, "丙", { name: "丙", _distill: { core_identity: "路人" } });

/* ---- 收录资格：配角不可收录（负例，改动前会收录） ---- */
t("配角 tierOf=supporting", C.tierOf(pkg.id, "甲") === "lead"); // 尚未降级
PKG.setCharTier(pkg.id, "甲", "supporting");
t("降级后 tierOf=supporting", C.tierOf(pkg.id, "甲") === "supporting");
t("配角 canCollect=false", C.canCollect(pkg.id, "甲") === false);
t("配角 toggle 拒绝收录", C.toggle(pkg.id, "甲", "测试书") === false && C.list().length === 0);
t("重点 canCollect=true", C.canCollect(pkg.id, "乙") === true);
t("重点 toggle 可收录", C.toggle(pkg.id, "乙", "测试书") === true && C.list().length === 1);
t("再点取消收录", C.toggle(pkg.id, "乙", "测试书") === false && C.list().length === 0);
t("老包无 tier 按 lead 可收录", C.canCollect(pkg.id, "丙") === true);

/* ---- 规则摘要 ---- */
const sum = UI.summarizeCardToCast(PKG.getCharacterCard(pkg.id, "甲"), pkg.characters[0]);
t("摘要 brief 取 core_identity", sum.brief.indexOf("账房先生") >= 0);
t("摘要 voice 取 speech_style", sum.voice.indexOf("慢条斯理") >= 0);
t("摘要 traits", sum.traits.indexOf("精明") >= 0);
t("摘要 redline", sum.redline.indexOf("绝不私吞") >= 0);
t("摘要 lines 最多 3 句", Array.isArray(sum.lines) && sum.lines.length === 2);
t("摘要 evidence=ok", sum.evidence === "ok");
t("摘要 tier=supporting", sum.tier === "supporting");
const thin = UI.summarizeCardToCast({ name: "丁", _distill: { core_identity: "只有身份" } }, { name: "丁" });
t("字段过薄标 thin", thin.evidence === "thin");

/* ---- 降级数据搬运 ---- */
PKG.setCharTier(pkg.id, "甲", "lead"); // 复位, 测 demoteChar 自己改 tier
const r = UI.demoteChar(pkg.id, "甲");
t("demoteChar 成功", r.ok === true);
t("cast 写入甲", PKG.getCast(pkg.id).members.some(m => m.name === "甲"));
t("_char_ 卡已删除", PKG.getCharacterCard(pkg.id, "甲") === null);
t("meta tier=supporting", UI.pkgCharTier(PKG.getPackage(pkg.id), "甲") === "supporting");
const hist = PKG.getData(pkg.id, "change_log") || [];
const last = hist[hist.length - 1] || {};
t("change_log 记降级", last.character === "甲" && last.from === "lead" && last.to === "supporting");
t("重复降级拒绝", UI.demoteChar(pkg.id, "甲").ok === false);
t("无卡角色降级拒绝", UI.demoteChar(pkg.id, "不存在").ok === false);

/* ---- 整理建议口径 ---- */
const pkg2 = PKG.createPackage("整理书");
pkg2.characters = [
  { name: "低分粗蒸", importance: 3, count: 2 },
  { name: "高分粗蒸", importance: 8, count: 9 },
  { name: "低分精蒸", importance: 4, count: 4 },
  { name: "已配角", importance: 2, count: 1, tier: "supporting" },
  { name: "收录者", importance: 3, count: 2 },
  { name: "小助手", importance: 3, count: 2 }
];
pkg2.distillModes = { "低分粗蒸": "batch", "高分粗蒸": "batch", "低分精蒸": "full",
  "收录者": "batch", "小助手": "batch" };
PKG.updatePackage(pkg2);
["低分粗蒸", "高分粗蒸", "低分精蒸", "收录者", "小助手"].forEach(n =>
  PKG.saveCharacterCard(pkg2.id, n, { name: n, _distill: { core_identity: n, speech_style: "平常" } }));
C.toggle(pkg2.id, "收录者", "整理书");
C.setPersona({ pkgId: pkg2.id, name: "小助手", novel: "整理书", text: "x", ts: 1 });
const sug = UI.suggestDemotions(PKG.getPackage(pkg2.id)).map(x => x.name);
t("只建议低分粗蒸", sug.length === 1 && sug[0] === "低分粗蒸");
t("高分粗蒸不降", sug.indexOf("高分粗蒸") < 0);
t("精蒸不降", sug.indexOf("低分精蒸") < 0);
t("收录者不降", sug.indexOf("收录者") < 0);
t("小助手不降", sug.indexOf("小助手") < 0);
t("已是配角不重复建议", sug.indexOf("已配角") < 0);

/* ---- 老包打开零变化 ---- */
const old = PKG.createPackage("老书");
old.characters = [{ name: "老甲", importance: 4, count: 2 }];
PKG.updatePackage(old);
PKG.saveCharacterCard(old.id, "老甲", { name: "老甲", _distill: { core_identity: "老甲", speech_style: "普通" } });
const before = JSON.stringify(PKG.getPackage(old.id));
UI.suggestDemotions(PKG.getPackage(old.id));
t("建议不改数据", JSON.stringify(PKG.getPackage(old.id)) === before);
t("老包无 cast 分区", PKG.getCast(old.id).members.length === 0);
t("老包角色按 lead", UI.pkgCharTier(PKG.getPackage(old.id), "老甲") === "lead");

/* ---- 接线静态检查 ---- */
const dui = rp("distill_ui.js");
t("包详情有重点/群像分区", /重点角色/.test(dui) && /剧本群像/.test(dui));
t("包详情有整理入口", /data-dact="organize"/.test(dui));
t("有升降按钮接线", /data-dact="promoteChar"/.test(dui) && /data-dact="demoteChar"/.test(dui));
t("分发器接了升降/整理", /case "promoteChar"/.test(dui) && /case "demoteChar"/.test(dui) && /case "organize"/.test(dui));
t("升级成功后才落 tier", /await startUpgrade\([\s\S]{0,400}?setCharTier/.test(dui));
t("无卡不显示降级按钮", /c\.hasCard \? `<button class="btn dm-upbtn" data-dact="demoteChar"/.test(dui));
t("角色页配角收录置灰", /isSupChar && !isClassicChar/.test(dui));
t("distill_package 导出 deleteCharacterCard", /deleteCharacterCard: deleteCharacterCard/.test(rp("distill_package.js")));

console.log(`cast_tier: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
