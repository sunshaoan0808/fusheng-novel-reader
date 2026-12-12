/* S4 findCard 分流回归：蒸馏包/内置书的配角 (cast) 取卡。
 * 覆盖：_char_ 查不到时查 cast、别名命中、薄卡形状含 fields 且 tier:"supporting"、
 *       查不到仍 null、老包无 cast 不还魂、内置书 rp_cards tier 透传 + run_data.cast。 */
const fs = require("fs");
const vm = require("vm");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const store = {};
const localStorage = {
  getItem: (k) => (k in store ? store[k] : null),
  setItem: (k, v) => { store[k] = String(v); },
  removeItem: (k) => { delete store[k]; },
  key: (i) => Object.keys(store)[i] || null,
  get length() { return Object.keys(store).length; },
};
const ctx = { console, localStorage, JSON, Object, Array, String, Number, Math, Date, RegExp };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync("www/rp/distill_package.js", "utf8"), ctx);
vm.runInContext(fs.readFileSync("www/rp/chat.js", "utf8"), ctx);

const P = ctx.DISTILL_PACKAGE;
function fc(r, n){ return vm.runInContext("RP.findCard(" + JSON.stringify(r) + "," + JSON.stringify(n) + ")", ctx); }
const CAST = {
  v: 1,
  members: [
    { name: "配角", aliases: ["小配"], tier: "supporting", brief: "账房先生", voice: "慢条斯理",
      traits: "精明", redline: "绝不改账", lines: ["账目没错。"], evidence: "ok" },
    { name: "龙套", aliases: [], tier: "supporting", brief: "", voice: "", evidence: "thin" },
  ],
};

/* ---- 蒸馏包 ---- */
const pkg = P.createPackage("测试书");
pkg.characters = [{ name: "甲", aliases: [] }, { name: "配角", aliases: ["小配"] }, { name: "龙套", aliases: [] }];
P.updatePackage(pkg);
P.saveCharacterCard(pkg.id, "甲", { name: "甲", _distill: { core_identity: "主角" } });
P.saveData(pkg.id, "cast", CAST);
const runId = "distill_" + pkg.id;

const lead = fc(runId, "甲");
t("重点角色仍走 _char_ 卡", !!lead && lead.fields.core_identity === "主角");
t("重点角色不被标 supporting", !lead || lead.tier !== "supporting");

const sup = fc(runId, "配角");
t("配角返回薄卡", !!sup && sup.name === "配角");
t("配角 tier 为 supporting", !!sup && sup.tier === "supporting");
t("配角形状含 fields", !!sup && !!sup.fields && typeof sup.fields === "object");
t("配角 brief 映射到 core_identity", !!sup && sup.fields.core_identity === "账房先生");
t("配角 voice 映射到 speech_style", !!sup && sup.fields.speech_style === "慢条斯理");
t("配角台词进 exampleDialogue", !!sup && sup.exampleDialogue.indexOf("账目没错") >= 0);
t("配角薄卡 thin=false", !!sup && sup.thin === false);

const alias = fc(runId, "小配");
t("别名命中配角", !!alias && alias.name === "配角" && alias.tier === "supporting");

const thin = fc(runId, "龙套");
t("evidence:thin 标记 thin=true", !!thin && thin.thin === true);

t("查不到的人仍返回 null", fc(runId, "查无此人") === null);

/* ---- 老包：无 cast 分区，不还魂 ---- */
const oldPkg = P.createPackage("老书");
oldPkg.characters = [{ name: "乙", aliases: [] }];
P.updatePackage(oldPkg);
P.saveCharacterCard(oldPkg.id, "乙", { name: "乙", _distill: { core_identity: "老主角" } });
t("老包重点卡正常", fc("distill_" + oldPkg.id, "乙").fields.core_identity === "老主角");
t("老包无 cast 查配角返回 null", fc("distill_" + oldPkg.id, "配角") === null);

/* ---- 内置书 ---- */
ctx.__DATA__ = {
  rp_cards: {
    r1: [{ name: "甲", fields: { core_identity: "内置主角" }, tier: "lead" }],
    r2: [{ name: "乙", fields: { core_identity: "无档主角" } }],
  },
  runs: {
    r1: { novel: "书一", cast: CAST },
    r2: { novel: "书二" },
  },
};
const bLead = fc("r1", "甲");
t("内置书重点卡可读", !!bLead && bLead.fields.core_identity === "内置主角");
t("内置书 rp_cards tier 透传", !!bLead && bLead.tier === "lead");
const bSup = fc("r1", "配角");
t("内置书 run_data.cast 取到配角", !!bSup && bSup.tier === "supporting" && bSup.fields.core_identity === "账房先生");
t("内置书配角别名可命中", fc("r1", "小配").name === "配角");
t("内置书查不到仍 null", fc("r1", "无名") === null);
t("无 cast 的旧内置书查配角 null", fc("r2", "配角") === null);
const oldLead = fc("r2", "乙");
t("无 tier 的旧内置卡照旧可读", !!oldLead && oldLead.fields.core_identity === "无档主角");

console.log(`cast_card: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
