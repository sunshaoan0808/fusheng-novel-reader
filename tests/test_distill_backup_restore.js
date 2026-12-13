/* 覆盖前留底 + 恢复上一版回归 (审计发现 #4/#13):
 * 主流程/重蒸/补蒸覆盖旧卡前必须把旧卡写进包内 char_backups (同一人只留
 * 最近一版), 且角色页要有「恢复上一版」入口把旧卡读回来。此前只有补蒸会
 * 备份, 且全仓没有任何读取/恢复入口。
 * 只用 Node vm, 零依赖。 */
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
const sb = {
  localStorage, console, Date, Math, JSON, RegExp, Object, Array, String, Number,
  parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
  document: {
    getElementById: () => null, querySelectorAll: () => [], querySelector: () => null,
    addEventListener: function(){}, createElement: () => ({ style: {}, classList: { add(){}, remove(){} } })
  }
};
const ctx = vm.createContext(sb);
sb.window = sb; sb.globalThis = sb;
vm.runInContext(rp("distill_package.js"), ctx, { filename: "distill_package.js" });
vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
const UI = sb.DISTILL_UI, PKG = sb.DISTILL_PACKAGE;

const pkg = PKG.createPackage("测试书");
pkg.characters = [{ name: "林黛玉", aliases: [], importance: 9 }];
pkg.distillModes = { "林黛玉": "batch" };
PKG.updatePackage(pkg);
const ID = pkg.id;

/* 首次蒸馏 (无旧卡): 不应产生备份 */
const first = UI.saveCardFor(ID, "林黛玉", { fields: { core_identity: "初版身份", core_traits: "初版性格" } });
t("首次落卡成功", first === true);
t("首次无旧卡不产生备份", !(PKG.getData(ID, "char_backups") || {})["林黛玉"]);

/* 把「初版」当作要保护的旧卡, 再跑一次覆盖 */
const oldCard = PKG.getCharacterCard(ID, "林黛玉");
t("旧卡内容正确", oldCard && oldCard.description === "初版身份");

const second = UI.saveCardFor(ID, "林黛玉", { fields: { core_identity: "二版身份", core_traits: "二版性格" } });
t("二次落卡成功", second === true);
t("当前卡已被覆盖为二版", PKG.getCharacterCard(ID, "林黛玉").description === "二版身份");
const b1 = (PKG.getData(ID, "char_backups") || {})["林黛玉"];
t("覆盖前写了 char_backups", !!b1 && !!b1.card);
t("备份保存的是旧卡", b1 && b1.card.description === "初版身份" && b1.card._distill.core_traits === "初版性格");
t("备份记录了旧档位", b1 && b1.mode === "batch");

/* 升级后档位改 full, 再恢复应把档位也还原成 batch */
PKG.updatePackage(Object.assign({}, pkg, { distillModes: { "林黛玉": "full" } }));
t("恢复前档位为 full", UI.getPkgCharMode(PKG.getPackage(ID), "林黛玉") === "full");

/* 恢复上一版 */
const restored = UI.restoreBackupCard(ID, "林黛玉");
t("restoreBackupCard 返回 true", restored === true);
t("恢复后当前卡回到初版", PKG.getCharacterCard(ID, "林黛玉").description === "初版身份");
t("恢复后档位回到 batch", UI.getPkgCharMode(PKG.getPackage(ID), "林黛玉") === "batch");
const b2 = (PKG.getData(ID, "char_backups") || {})["林黛玉"];
t("恢复前把二版另存 (恢复可逆)", b2 && b2.card.description === "二版身份");

/* 再恢复一次: 应回到二版 (可来回切换) */
UI.restoreBackupCard(ID, "林黛玉");
t("再次恢复回到二版", PKG.getCharacterCard(ID, "林黛玉").description === "二版身份");

/* 无备份/无旧卡时返回 false 而不是抛错 */
const emptyPkg = PKG.createPackage("空包");
t("无备份时恢复返回 false", UI.restoreBackupCard(emptyPkg.id, "无名") === false);
t("无旧卡时备份返回 false", UI.backupCharCard(emptyPkg.id, "无名") === false);

/* #11 计数卡: 计数字段/派生字段/字符串"0"都不算实质内容, 全空不建卡且记失败 */
const countPkg = PKG.createPackage("计数卡测试");
countPkg.characters = [{ name: "空壳", aliases: [], importance: 3 }];
PKG.updatePackage(countPkg);
const emptyEntry = { fields: {
  description_count: "0", dialogue_count: "0", thought_count: "0", chunk_count: "0",
  evidence_source: "ch001；ch002", early: {}, mid: {}, late: {}
} };
t("计数卡: 全空不建卡", UI.saveCardFor(countPkg.id, "空壳", emptyEntry) === false);
t("计数卡: 不落空卡", !PKG.getCharacterCard(countPkg.id, "空壳"));
t("计数卡: 标记 empty_fields 蒸馏失败", (emptyEntry.gateFailures || []).some(g => g && g.kind === "empty_fields"));
t("计数卡: 字符串 0 不算实质内容", UI.saveCardFor(countPkg.id, "空壳", { fields: { core_identity: "0" } }) === false);
t("计数卡: 有实质字段仍正常落卡", UI.saveCardFor(countPkg.id, "空壳", { fields: { core_identity: "真身份", chunk_count: "3" } }) === true);

/* 删包要连 ledger / char_backups 分区一起清 */
PKG.saveData(ID, "ledger", { factCount: 1 });
PKG.deletePackage(ID);
t("删包清 ledger 分区", PKG.getData(ID, "ledger") === null);
t("删包清 char_backups 分区", PKG.getData(ID, "char_backups") === null);

console.log(`test_distill_backup_restore: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
