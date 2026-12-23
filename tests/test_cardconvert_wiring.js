/* sapiB 接线：内容转换层 (RP_CARDCONVERT) 接到真实导入入口。
 * 只读取转换结果里的报告与产出, 不改动 normalizeTavern 既有字段映射。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (name, ok, detail) => {
  if (ok) pass++; else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); }
};

const ctx = {
  console, TextDecoder,
  localStorage: {getItem: () => null, setItem() {}, removeItem() {}},
  atob: s => Buffer.from(String(s), "base64").toString("binary"),
  btoa: s => Buffer.from(String(s), "binary").toString("base64")
};
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ["cardformat.js", "cardconvert.js", "lorebook.js", "cardimport.js"]) {
  vm.runInContext(fs.readFileSync(`${WWW}/rp/${f}`, "utf8"), ctx, {filename: f});
}
const CF = ctx.RP_CARDFORMAT, CC = ctx.RP_CARDCONVERT, CI = ctx.RP_CARDIMPORT;

t("转换器命名空间可用", !!CC && CC.VERSION === 1 && typeof CC.convert === "function");
t("导入器暴露内容转换接口", typeof CI.convertCardContent === "function" &&
  typeof CI.contentReportText === "function");

const card = JSON.parse(fs.readFileSync("tests/fixtures/cardconvert/full-card.json", "utf8"));
const conv = CI.convertCardContent(card);
t("转换整卡产出五类", conv && conv.worldbook.length === 2 && conv.openings.length === 3 &&
  conv.promptSlots.length === 3 && conv.quickReplies.length === 4 && conv.report.entries.length > 0);

/* 真实导入路径: 解析 -> normalizeTavern, 归档内容转换报告供 UI 显示。 */
const parsed = CI.parseCardInput(card);
const norm = CI.normalizeTavern(parsed.data);
t("真实导入保留内容转换报告", norm && norm.contentReport && norm.contentReport.entries.length > 0 &&
  norm.contentReport.counts.converted > 0);
t("内容转换报告可读文本", typeof CI.contentReportText(norm) === "string" &&
  /已转换/.test(CI.contentReportText(norm)) && /\[converted\]/.test(CI.contentReportText(norm)) &&
  /\[manual\]/.test(CI.contentReportText(norm)));
t("导入字段映射未回退", norm.name === "华山旧事" && norm.worldbook.length === 2 &&
  norm.greeting.indexOf("{{char}}") >= 0 && norm.systemPrompt.indexOf("{{char}}") >= 0);
t("未知扩展仍在既有报告里可追踪", Array.isArray(norm.conversionReport.discarded) &&
  norm.conversionReport.discarded.some(d => String(d.source || "").indexOf("unknown_pack") >= 0));

/* 没有转换层时降级: 报告为空而不是抛错 */
const empty = CI.convertCardContent(null);
t("空输入安全", empty && empty.report && empty.report.entries.length === 0);
const weird = CI.convertCardContent({data: {name: "无内容"}});
t("无内容卡安全", weird && weird.report.counts.converted === 0 && weird.worldbook.length === 0);

/* UI 接线: 导入卡列表同时展示内容转换汇总。 */
const APP = fs.readFileSync(`${WWW}/app.js`, "utf8") + fs.readFileSync(`${WWW}/js/app_shelf.js`, "utf8"); /* importedCardReportHTML 已迁 app_shelf.js */
t("UI 展示内容转换报告", /function importedCardReportHTML/.test(APP) &&
  /card\.contentReport/.test(APP) && /contentReportText\(card\)/.test(APP));

console.log(`cardconvert_wiring: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
