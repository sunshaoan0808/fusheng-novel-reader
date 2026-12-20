/* 酒馆卡转换层补强回归：报告、模板清洗、MVU 变量、regex placement/depth。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ctx = {
  console,
  TextDecoder,
  localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
  atob: s => Buffer.from(String(s), "base64").toString("binary"),
  btoa: s => Buffer.from(String(s), "binary").toString("base64")
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/cardimport.js", "utf8"), ctx);
const CI = vm.runInContext("RP_CARDIMPORT", ctx);
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", name); } };

t("cardconv 测试骨架可加载 normalizeTavern", !!CI && typeof CI.normalizeTavern === "function");

console.log(`cardconv: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
