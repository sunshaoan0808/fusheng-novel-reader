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
ctx.window = ctx;
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/preset.js", "utf8"), ctx, { filename: "rp/preset.js" });
vm.runInContext(fs.readFileSync(WWW + "/rp/cardimport.js", "utf8"), ctx, { filename: "rp/cardimport.js" });
const CI = vm.runInContext("RP_CARDIMPORT", ctx);
const APP = fs.readFileSync(WWW + "/app.js", "utf8");
let pass = 0, fail = 0;
const t = (name, ok) => { if (ok) pass++; else { fail++; console.log("FAIL:", name); } };

t("cardconv 测试骨架可加载 normalizeTavern", !!CI && typeof CI.normalizeTavern === "function");

const raw = {
  name: "模板卡",
  description: "身份 <% if (x) { %>污染<% } %> 保留",
  personality: "冷静",
  first_mes: "你好 <% evil() %>",
  alternate_greetings: ["备选 {{#if foo}}污染{{/if}}"],
  scenario: "场景",
  character_book: {entries: [
    {name: "InitVar", content: "<% ignored %>角色状态:\n  好感度: 10"},
    {name: "变量更新规则", content: "变量更新规则:\n  好感度:\n    0~20: 低"},
    {name: "普通条目", content: "世界书 <% bad %> 正文"}
  ]},
  extensions: {
    regex_scripts: [
      {scriptName: "prompt", findRegex: "/秘密/g", replaceString: "公开", placement: [2], minDepth: 0, maxDepth: 3},
      {scriptName: "world-info", findRegex: "x", replaceString: "y", placement: [3]},
      {scriptName: "mixed", findRegex: "u", replaceString: "v", placement: [1, 2, 6]}
    ],
    tavern_helper: {scripts: [{content: "initvar('角色状态.亲密度', 5);\\nsetvar('角色状态.亲密度', 6);"}]},
    unknown_widget: {enabled: true}
  }
};
const card = CI.normalizeTavern(raw);
const report = card.conversionReport;
t("报告随卡保存", !!report && report.version === 1 && Array.isArray(report.discarded));
t("description 模板剥离", card.fields.core_identity.indexOf("<%") < 0 && card.fields.core_identity.indexOf("身份") >= 0);
t("greeting 模板剥离", card.greeting.indexOf("<%") < 0);
t("alternate greeting 模板剥离", card.altGreetings[0].indexOf("{{#") < 0);
t("worldbook 模板剥离", card.worldbook.every(e => !String(e.content).match(/<%|{{#/)));
t("regex 保留原生 placement", card.regexScripts.length === 2 && card.regexScripts[0].placement[0] === 2
  && card.regexScripts[1].placement.indexOf(1) >= 0 && card.regexScripts[1].placement.indexOf(2) >= 0);
t("regex 记录 unsupported placement", report.discarded.some(x => x.source === "regex_scripts[1]" && /placement/.test(x.reason))
  && report.discarded.some(x => x.source === "regex_scripts[2]" && /placement/.test(x.reason)));
t("regex depth 转换有记录", report.converted.some(x => x.source === "regex_scripts[0]" && /depth/.test(x.reason)));
const htmlCard = CI.normalizeTavern({name: "恶意状态栏", extensions: {regex_scripts: [
  {scriptName: "unsafe-html", findRegex: "/STATUS/g", replaceString: '<details onclick="alert(1)"><summary>状态</summary><script>alert(2)</script><img src="https://evil.example/pixel.png" onerror="alert(3)"><a href="javascript:alert(4)">点我</a></details>', placement: [2]},
  {scriptName: "safe-html", findRegex: "/SAFE/g", replaceString: '<details class="status"><summary>状态</summary><span style="color:#999">正常</span></details>', placement: [2]},
  {scriptName: "ejs-html", findRegex: "/EJS/g", replaceString: '<b>保留 <% evil() %></b>', placement: [2]}
]}});
const unsafeHtmlRule = htmlCard.regexScripts[0].replaceString;
t("regex 状态栏 HTML 清除脚本/事件/危险链接", !/<script|onclick|onerror|javascript:/i.test(unsafeHtmlRule));
t("regex 清除会自动请求的外部图片 URL", !/https:\/\/evil\.example/i.test(unsafeHtmlRule) && !/<img[^>]+src=/i.test(unsafeHtmlRule));
t("regex HTML 清洗可报告", htmlCard.conversionReport.discarded.some(x => x.source === "regex_scripts[0].replaceString"));
t("regex 合法状态栏 HTML 保留", /<details[^>]*class="status"/.test(htmlCard.regexScripts[1].replaceString)
  && /<span[^>]*style="color:#999"/.test(htmlCard.regexScripts[1].replaceString));
t("regex EJS 替换内容剥离并报告", !/<%/.test(htmlCard.regexScripts[2].replaceString)
  && htmlCard.conversionReport.templateStrips.some(x => x.path === "regex_scripts[2].replaceString"));
t("MVU 初值进入原生 vars", card.vars.initial["角色状态.好感度"] === 10 && card.vars.initial["角色状态.亲密度"] === 5);
t("MVU 更新规则进入原生 vars", card.vars.updateRules.some(x => /好感度/.test(x.text))
  && card.vars.updateRules.some(x => /setvar/.test(x.text)));
t("未知 extension 有原因", report.discarded.some(x => x.source === "extensions.unknown_widget"));
t("tavern_helper JS 未执行且有报告", report.discarded.some(x => x.source === "extensions.tavern_helper" && /JavaScript/.test(x.reason)));
t("报告文本可见", /已丢弃：/.test(CI.conversionReportText(card)) && /unknown_widget/.test(CI.conversionReportText(card)));
t("UI 显示每张卡的转换报告", /function importedCardReportHTML/.test(APP + fs.readFileSync(__dirname + "/../www/js/app_shelf.js", "utf8")) && /conversionReportText\(card\)/.test(APP + fs.readFileSync(__dirname + "/../www/js/app_shelf.js", "utf8")));

t("无 MVU 卡不虚报缺失", CI.normalizeTavern({name: "普通卡"}).conversionReport.missing.length === 0);

console.log(`cardconv: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
