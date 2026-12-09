/* aibox 审计 P1 修复回归: 首屏图标不再后注入跳变——icons.js 与导航/顶栏图标注入
 * 排在 data.js 之前, 顶栏灯泡只注入一次。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const html = fs.readFileSync(WWW + "/index.html", "utf8");
t("icons.js 在 data.js 之前", html.indexOf('src="icons.js"') < html.indexOf('src="data.js"'));
t("顶栏灯泡只注入一次", (html.match(/getElementById\("tbasst"\)\.innerHTML/g) || []).length === 1);
t("导航图标注入仍在", html.includes('querySelectorAll("#mainnav button[data-ico]")'));
console.log(`\nfirstpaint: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
