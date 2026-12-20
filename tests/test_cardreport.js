/* sapiD: 统一转换报告/诊断/导出/UI 适配回归。 */
const fs = require("fs"), vm = require("vm"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
function loadCtx(){
  const ctx = {
    console, TextDecoder,
    localStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    atob: s => Buffer.from(String(s), "base64").toString("binary"),
    btoa: s => Buffer.from(String(s), "binary").toString("base64")
  };
  ctx.window = ctx; ctx.globalThis = ctx;
  vm.createContext(ctx);
  for (const f of ["rp/preset.js", "rp/cardformat.js", "rp/cardimport.js", "rp/cardreport.js"]) {
    vm.runInContext(fs.readFileSync(path.join(WWW, f), "utf8"), ctx, { filename: f });
  }
  return ctx;
}
let ctx;
try { ctx = loadCtx(); } catch(e){ console.log("LOAD FAIL:", e.message); process.exit(1); }
const CF = ctx.RP_CARDFORMAT, CI = ctx.RP_CARDIMPORT, CR = ctx.RP_CARDREPORT;
const APP = fs.readFileSync(WWW + "/app.js", "utf8");
let pass = 0, fail = 0;
const t = (name, ok, detail) => { if (ok) pass++; else { fail++; console.log("FAIL:", name, detail === undefined ? "" : detail); } };
const VALID = ["converted", "degraded", "stripped", "rejected", "manual"];

t("RP_CARDREPORT 已加载", !!CR && typeof CR === "object");
if (!CR) { console.log(`cardreport: ${pass} pass, ${fail} fail`); process.exit(1); }

const fixture = n => fs.readFileSync(path.join("tests/fixtures/cardinput", n), "utf8");
const v2 = CF.parseCardInput(fixture("v2.json"));
const baseCard = CI.normalizeTavern(Object.assign({}, v2.data, { __cardformatReport: v2.report }));

const raw = {
  name: "诊断卡",
  description: "身份 <% if (x) { %>残留<% } %> 文本",
  first_mes: "开场",
  alternate_greetings: ["备选 {{#if x}}污染{{/if}}"],
  scenario: "场景",
  character_book: { entries: [
    { name: "InitVar", content: "角色状态:\n  好感度: 10" },
    { name: "变量更新规则", content: "变量更新规则:\n  好感度:\n    0~20: 低" },
    { name: "普通条目", content: "世界书 <% bad %> 正文" }
  ]},
  extensions: {
    regex_scripts: [
      { scriptName: "unsafe-html", findRegex: "/STATUS/g", replaceString: '<details onclick="alert(1)"><script>x</script></details>', placement: [2] },
      { scriptName: "safe", findRegex: "/SAFE/g", replaceString: "<span>ok</span>", placement: [2] },
      { scriptName: "ejs", findRegex: "/EJS/g", replaceString: "<b>保留 <% evil() %></b>", placement: [2] }
    ],
    unknown_widget: { enabled: true }
  }
};
const convCard = CI.normalizeTavern(raw);

const rep = CR.buildCardReport(convCard);
t("buildCardReport 返回统一 v2 报告", rep && rep.version === 2 && VALID.indexOf(rep.status) >= 0 &&
  Array.isArray(rep.entries) && rep.counts);
t("每条目状态合法且可定位 path/source/reason", rep.entries.length > 0 && rep.entries.every(e =>
  VALID.indexOf(e.status) >= 0 && typeof e.path === "string" && e.path.length > 0 &&
  typeof e.source === "string" && e.source.length > 0 && typeof e.reason === "string" && e.reason.length > 0));
t("conversionReport 五类映射为统一状态",
  rep.entries.some(e => /extensions\.unknown_widget/.test(e.path) && e.status === "stripped") &&
  rep.entries.some(e => /description/.test(e.path) && e.status === "stripped") &&
  rep.entries.some(e => /character_book\.entries\[2\]\.content/.test(e.path) && e.status === "stripped") &&
  rep.entries.some(e => /regex_scripts\[0\]\.replaceString/.test(e.path) && e.status === "stripped"));
t("counts 与 entries 精确一致", VALID.every(s => rep.counts[s] === rep.entries.filter(e => e.status === s).length));
t("总体状态按 rejected>manual>degraded>stripped>converted 聚合", rep.status === "stripped", rep.status);

const merged = CR.buildCardReport(baseCard);
t("合并 inputReport 与 conversionReport", merged.entries.some(e => /extensions\.foo/.test(e.path)) &&
  merged.entries.every(e => VALID.indexOf(e.status) >= 0));
const manualRep = CR.buildCardReport({ inputReport: CF.parseCardInput({ spec: "chara_card_v2", spec_version: "3.0", data: { name: "冲突" } }).report, conversionReport: CI.normalizeTavern({ name: "冲突" }).conversionReport });
t("inputReport 的 manual 优先于转换项", manualRep.status === "manual" && manualRep.entries.some(e => e.status === "manual" && e.path));

const sum = CR.summarize(rep);
t("summarize 提供状态/计数/摘要/路径数", sum && sum.status === rep.status && sum.total === rep.entries.length &&
  sum.counts && typeof sum.text === "string" && /stripped|已剥离/.test(sum.text) && sum.pathCount >= 1);
t("摘要文本包含各项计数", /已转换/.test(sum.text) && /降级/.test(sum.text) && /剥离/.test(sum.text) && /拒绝/.test(sum.text) && /待人工/.test(sum.text));

const found = CR.findByPath(rep, "extensions.unknown_widget");
t("按输入路径可定位条目", Array.isArray(found) && found.length === 1 && found[0].reason.length > 0);
const idx = CR.getPathIndex(rep);
t("路径索引覆盖全部条目", idx && Object.keys(idx).length >= 1 && Array.isArray(idx["extensions.unknown_widget"]));

const exJson = CR.exportReport(rep, { format: "json" });
const parsed = JSON.parse(exJson);
t("JSON 导出稳定且保留 path/source/reason", parsed.version === 2 && parsed.status === rep.status &&
  parsed.entries.length === rep.entries.length && parsed.entries.every(e => e.path && e.source && e.reason));
t("同一输入导出字节稳定", exJson === CR.exportReport(CR.buildCardReport(convCard), { format: "json" }));
const exText = CR.exportReport(rep, { format: "text" });
const exMd = CR.exportReport(rep, { format: "markdown" });
t("text 导出含状态/路径/原因", /stripped/.test(exText) && exText.indexOf("extensions.unknown_widget") >= 0 && exText.indexOf("未知") >= 0);
t("markdown 导出含摘要表与条目", /^#.*转换报告/m.test(exMd) && /extensions\.unknown_widget/.test(exMd) &&
  /已剥离|stripped/.test(exMd) && /\|/.test(exMd));

const rejected = CF.parseCardInput("{bad json");
const rejRep = CR.normalizeReport(rejected);
t("兼容 parseCardInput 结果对象", rejRep.status === "rejected" && rejRep.entries.some(e => e.status === "rejected" && e.path === "input"));
const legacy = CR.fromConversionReport(CI.normalizeTavern({ name: "纯旧卡" }).conversionReport);
t("旧卡 conversionReport 适配为空 converted 报告", legacy.version === 2 && legacy.status === "converted");

t("UI 使用统一报告与导出", /RP_CARDREPORT/.test(APP) && /buildCardReport/.test(APP) &&
  /exportReport/.test(APP) && /cardReportCopy/.test(APP) && /path/.test(APP));

console.log(`cardreport: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
