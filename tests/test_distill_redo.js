/* 指定重蒸纯函数回归 (2026-11-28): buildRedoGuidance 组装 + mergeRedoneFields
 * 字段级合并 —— 只替换被勾字段、新值为空不覆盖、分层替换后重导顶层。 */
const fs = require("fs");
const vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const rp = f => fs.readFileSync(WWW + "/rp/" + f, "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

const mem = new Map();
const sb = {
  localStorage: {
    getItem: k => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: k => mem.delete(k),
  },
  console, Date, Math, JSON, RegExp, Object, Array, String, Number,
  parseInt, parseFloat, setTimeout, clearTimeout, Promise, Map, Set,
};
const ctx = vm.createContext(sb);
sb.window = sb; sb.globalThis = sb;
vm.runInContext(rp("distill_ui.js"), ctx, { filename: "distill_ui.js" });
const U = sb.DISTILL_UI;

const g = U.buildRedoGuidance("性格太扁平", ["core_traits", "soul_goal"]);
t("guidance 含理由", g.includes("性格太扁平"));
t("guidance 含被勾字段", g.includes("core_traits") && g.includes("soul_goal"));
t("guidance 含证据约束", g.includes("不要为了迎合理由而编造"));
const g2 = U.buildRedoGuidance("", null);
t("无理由整人重蒸 guidance 成立", g2.includes("重蒸要求") && !g2.includes("重点重做"));

const old = {
  core_identity: "旧身份", core_traits: "旧性格", soul_goal: "旧追求",
  early: { core_traits: "早性格", core_identity: "旧身份" },
  mid: { core_traits: "中性格" },
  late: { core_traits: "晚性格", soul_goal: "旧追求" },
};
const entry = { fields: {
  core_identity: "新身份", core_traits: "新性格", soul_goal: "",
  early: { core_traits: "新早性格", core_identity: "新身份" },
  mid: { core_traits: "新中性格", core_identity: "新身份" },
  late: { core_traits: "新晚性格", core_identity: "新身份", soul_goal: "" },
} };
const m = U.mergeRedoneFields(old, entry, ["core_traits"]);
t("被勾字段分层替换", m.early.core_traits === "新早性格" && m.mid.core_traits === "新中性格" && m.late.core_traits === "新晚性格");
t("被勾字段顶层重导（late 优先）", m.core_traits === "新晚性格");
t("未勾字段保留旧值", m.core_identity === "旧身份" && m.early.core_identity === "旧身份" && m.soul_goal === "旧追求");
const m2 = U.mergeRedoneFields(old, entry, ["soul_goal"]);
t("新值为空的被勾字段保留旧值", m2.soul_goal === "旧追求" && m2.late.soul_goal === "旧追求");
t("原对象不被改动", old.core_traits === "旧性格" && old.mid.core_traits === "中性格");

/* ---- 重蒸/补蒸接线静态检查 (审计残留 #14/#15) ---- */
const src = rp("distill_ui.js");
function sliceFn(startMark, endMark){
  const a = src.indexOf(startMark);
  if(a < 0) return "";
  const b = src.indexOf(endMark, a + startMark.length);
  return src.slice(a, b < 0 ? undefined : b);
}
const redoBody = sliceFn("async function startRedo(", "async function startUpgrade(");
const upgBody = sliceFn("async function startUpgrade(", "function openCharacter(");
t("#14 重蒸成功后同步包档位", /setPkgCharMode\(R\.pkgId, R\.name/.test(redoBody));
t("#14 档位同步在产出判定之后", redoBody.indexOf("setPkgCharMode(R.pkgId, R.name") > redoBody.indexOf("if(!entry)"));
t("#15 重蒸清 ledger| 抽取断点", /indexOf\("ledger\|"\) === 0/.test(redoBody));
t("#15 补蒸清 ledger| 抽取断点", /indexOf\("ledger\|"\) === 0/.test(upgBody));
t("#15 重蒸仍清本人 synth| 断点", /endsWith\("\|" \+ R\.name\)/.test(redoBody));
t("#15 补蒸仍清本人 synth| 断点", /endsWith\("\|" \+ name\)/.test(upgBody));

console.log(`test_distill_redo: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
