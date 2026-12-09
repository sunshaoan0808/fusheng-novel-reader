/* aibox 审计 P1 修复回归: 外观刷新口径统一（主题/字体/字号局部重绘保滚动）、
 * 模型面板不再自动聚焦弹键盘、主题壁纸预览与色块口径一致（image 用自身 url）。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const app = fs.readFileSync(WWW + "/app.js", "utf8");
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
t("三卡区有局部刷新容器", app.includes('id="themecardsbox"') && app.includes('id="fontscalebox"') && app.includes('id="fontcardsbox"'));
t("setThemeUI 局部刷新", prefs.includes('getElementById("themecardsbox")'));
t("setFontUI 局部刷新", prefs.includes('getElementById("fontcardsbox")'));
t("setFontScale 局部刷新", prefs.includes('getElementById("fontscalebox")'));
t("模型面板不自动聚焦", !core.includes('getElementById("mp_manual"); if(i && i.focus) i.focus(); }, 80)'));
t("壁纸预览 image 用自身 url", core.includes('twp.kind === "image" && twp.url ? `url("${twp.url}") center/cover`'));
console.log(`\nappear: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
