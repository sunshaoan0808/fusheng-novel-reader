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

/* 世界书：对象/数组两种容器、键、顺序、开关和未知字段都要可追踪。 */
const wb = C.convertWorldbook({entries: {
  late: {name: "后条目", content: "后文", insertion_order: 20, keys: "乙, 丙", disable: true},
  first: {name: "前条目", content: "前文", insertion_order: 3, keysecondary: ["暗号"], constant: true,
    extensions: {author_only: true}}
}});
t("世界书按 insertion_order 稳定排序", wb.items.length === 2 && wb.items[0].name === "前条目" && wb.items[1].name === "后条目");
t("世界书字段映射", wb.items[0].keysecondary[0] === "暗号" && wb.items[1].key.join("|") === "乙|丙" && wb.items[1].enabled === false);
t("世界书未知字段有路径报告", wb.report.entries.some(e => e.path === "character_book.entries.first.extensions.author_only" && e.status === "manual"));
const emptyWb = C.convertWorldbook({entries: [{name: "空", content: ""}]});
t("空世界书条目安全剥离", emptyWb.items.length === 0 && emptyWb.report.entries.some(e => e.status === "stripped"));

console.log(`cardconvert worldbook: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
