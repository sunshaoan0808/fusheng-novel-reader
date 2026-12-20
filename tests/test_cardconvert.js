/* sapiB 转换器骨架：先固定公共 API 与结果形状。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const ctx = {console};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/cardconvert.js", "utf8"), ctx, {filename: "rp/cardconvert.js"});
const C = ctx.RP_CARDCONVERT;
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", name); } };

t("转换器可加载", !!C && C.VERSION === 1);
t("五类转换入口存在", ["convertWorldbook", "convertPromptSlots", "convertOpenings", "convertMacros", "convertQuickReplies"]
  .every(k => typeof C[k] === "function"));
const out = C.convert({name: "骨架卡"});
t("统一结果有五类输出", out && Array.isArray(out.worldbook) && Array.isArray(out.promptSlots) &&
  Array.isArray(out.openings) && Array.isArray(out.macros) && Array.isArray(out.quickReplies));
t("统一结果带可追踪报告", out && out.report && Array.isArray(out.report.entries) && out.report.counts.converted === 0);

console.log(`cardconvert skeleton: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
