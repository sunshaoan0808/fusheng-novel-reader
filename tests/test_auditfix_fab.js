/* aibox 审计 P1 修复回归（悬浮球 FAB 四处, index.html 内联脚本）:
 * 恢复位置 x 也夹回屏内、顶界按 chatlog 实测（不写死 220）、resize 夹回、滚动让位单一所有权。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const html = fs.readFileSync(WWW + "/index.html", "utf8");
t("恢复位置夹 x", html.includes("var cx = Math.max(0, Math.min(window.innerWidth - 48, pos.x));"));
t("顶界实测 topLimit", html.includes("function topLimit(){") && html.includes('document.getElementById("chatlog")'));
t("拖拽用实测顶界", html.includes("dragTopLim = topLimit();") && html.includes("clamp(oy + dy, dragTopLim, window.innerHeight - 48)"));
t("resize 夹回可见区", html.includes('window.addEventListener("resize", function(){'));
t("window scroll 让位已删（单一所有权）", !html.includes("awayTimer") && !html.includes('addEventListener("scroll", function(){\n    if(fab.classList.contains("pinned"))'));
console.log(`\nfab: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
