/* 酒馆卡 <options> 快速回复协议解析回归。 */
const fs = require("fs"), vm = require("vm");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const { appSource } = require("./lib_appsrc.js");
const appSrc = appSource(WWW);
function extract(src, name){
  const re = new RegExp("(?:function\\s+" + name + "|(?:let|const|var)\\s+" + name + "\\s*=\\s*function)\\s*\\(");
  const m = src.match(re); if(!m) throw new Error("not found: " + name);
  const j = src.indexOf("{", m.index); let depth = 0;
  for(let k = j; k < src.length; k++){ if(src[k] === "{") depth++; else if(src[k] === "}"){ depth--; if(!depth) return src.slice(m.index, k + 1); } }
  throw new Error("unbalanced: " + name);
}
const ctx = { console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(WWW + "/rp/escutil.js", "utf8"), ctx);
vm.runInContext("var esc = escH;", ctx);
["parseOptionsCard", "parseOptCard", "parseSuotCard", "parsePlainOptCard", "parseAnyOptCard", "optCardHTML"].forEach(n => {
  vm.runInContext(extract(appSrc, n), ctx);
});
let pass = 0, fail = 0;
const t = (n, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", n); } };
const run = code => vm.runInContext(code, ctx);

const raw = "正文写完。\n<options>\n1. 接过保温杯\n2. 问她当年为什么走\n3. 说自己不渴\n4. 转身去取行李\n5. 装作没听见\n6. 跟她回家\n</options>";
const c = run("parseOptionsCard(" + JSON.stringify(raw) + ")");
t("解析 <options> 管道/换行 + 去编号", !!c && c.options.length === 6 && c.options[0] === "接过保温杯" && c.options[5] === "跟她回家");
const c2 = run("parseOptionsCard('<options>请选择你的下一步行动\\n甲|乙|丙|丁</options>')");
t("带引导语 + | 分隔", !!c2 && c2.intro === "请选择你的下一步行动" && c2.options.length === 4 && c2.options[2] === "丙");
const c3 = run("parseOptionsCard('<options>只有一条</options>')");
t("少于 2 项不返回", c3 === null);
const any = run("parseAnyOptCard(" + JSON.stringify(raw) + ")");
t("parseAnyOptCard 能识别 <options>", !!any && any.options.length === 6);
const html = run("optCardHTML(" + JSON.stringify(any) + ", false, 0)");
t("optCardHTML 渲染 6 项且不丢第 6 项", html.indexOf("接过保温杯") >= 0 && html.indexOf("跟她回家") >= 0 && html.indexOf(">陆<") >= 0);
const xss = run("parseOptionsCard('<options>'+'<img src=x onerror=alert(1)>'+ '|正常选项</options>')");
const h2 = run("optCardHTML(" + JSON.stringify(xss) + ", false, 0)");
t("选项文本 HTML 转义", h2.indexOf("<img") < 0 && h2.indexOf("&lt;img") >= 0);

console.log(`options_card: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
