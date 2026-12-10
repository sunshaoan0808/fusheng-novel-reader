/* kimi 审计 I4 修复回归: 长文展开态原先只在 DOM, 重渲染即缩回;
 * 改为 m.foldOpen 持久化 (renderChat 读、foldToggle 写回)。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const menu = fs.readFileSync(WWW + "/js/app_msgmenu.js", "utf8");
t("renderChat 读 m.foldOpen/搜索内存集", /const foldOpen = needFold && \(m\.foldOpen === true \|\|/.test(prefs));
t("collapsed 类随 foldOpen", prefs.includes('needFold?(" foldable"+(foldOpen?"":" collapsed")):""'));
t("按钮文案随状态且传 idx", prefs.includes("foldToggle(this,${jq(idx)})") && prefs.includes('foldOpen ? "收起" : "展开全文"'));
t("foldToggle 写回 foldOpen 并 saveHist", /foldToggle = \(btn, idx\)=>\{[\s\S]*?m\.foldOpen = true[\s\S]*?saveHist\(k, h\)/.test(menu));
t("收起删字段(缺省即折叠)", menu.includes("if(collapsed) delete m.foldOpen;"));
console.log(`\ni4: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
