/* aibox 审计 P2 修复回归（app_ui 批）: 场景时段/天气中文值不再丢、引号未闭合长段不误判对白、
 * 置顶保横排滚动、收藏按钮与点赞同走 icon 体系。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const ui = fs.readFileSync(WWW + "/js/app_ui.js", "utf8");
const icons = fs.readFileSync(WWW + "/icons.js", "utf8");
t("时段/天气接受中文值", ui.slice(ui.indexOf("时段"), ui.indexOf("时段") + 90).indexOf("A-Za-z") < 0 && ui.slice(ui.indexOf("天气"), ui.indexOf("天气") + 90).indexOf("A-Za-z") < 0);
t("未闭合长引号改判", ui.includes('if(mode === "dlg" && runs.length)') && ui.includes("if(vis > 60) last.t = baseType;"));
t("置顶保滚动", ui.includes('const sl = rr ? rr.scrollLeft : 0;') && ui.includes("rr2.scrollLeft = sl;"));
t("star 图标已加", icons.includes('"star":'));
t("收藏走 icon", ui.includes('${icon("star", 14)} ${st && st.fav ? "已收藏" : "收藏"}'));
console.log(`\nuip2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
