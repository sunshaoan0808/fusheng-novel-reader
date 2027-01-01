/* P2 长字段入库截断放宽：20k → 60k（description/greeting/worldbook 等），raw 副本仍限 20k。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const ctx = { console, TextDecoder,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  atob: s => Buffer.from(String(s), "base64").toString("binary"),
  btoa: s => Buffer.from(String(s), "binary").toString("base64") };
ctx.window = ctx; vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/preset.js", "utf8"), ctx, { filename: "preset.js" });
vm.runInContext(fs.readFileSync(WWW + "/rp/cardimport.js", "utf8"), ctx, { filename: "cardimport.js" });
const CI = vm.runInContext("RP_CARDIMPORT", ctx);

const longDesc = "描".repeat(30000), longGreet = "开".repeat(40000), longWb = "设".repeat(30000);
const card = CI.normalizeTavern({
  name: "长字段卡",
  description: longDesc,
  first_mes: longGreet,
  character_book: { entries: [{ name: "长世界书", content: longWb }] }
});
t("description 30k 不截到 20k", card.fields.core_identity.length === 30000);
t("first_mes 40k 不截到 20k", card.greeting.length === 40000);
t("世界书条目 30k 不截到 20k", card.worldbook[0].content.length === 30000);
t("raw 副本仍限 20k 防爆库", card.raw.description.length === 20000);

const huge = CI.normalizeTavern({ name: "超长卡", description: "x".repeat(70000) });
t("超过 60k 仍按新上限截断", huge.fields.core_identity.length === 60000);
t("普通短字段不受影响", CI.normalizeTavern({ name: "短", description: "短描述" }).fields.core_identity === "短描述");

console.log(`test_card_long_fields: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
