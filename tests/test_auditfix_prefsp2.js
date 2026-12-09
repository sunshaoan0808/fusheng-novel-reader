/* aibox 审计 P2 修复回归（app_prefs 批）: 成就 toast 与通用 toast 错层不叠、
 * 自定义主题删除热区放大、锁屏标题改锁图标且标点全角。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const css = fs.readFileSync(WWW + "/style.css", "utf8");
const icons = fs.readFileSync(WWW + "/icons.js", "utf8");
t("成就 toast 错层", prefs.includes("achv-toast achv-toast--achv") && css.includes(".achv-toast--achv{ bottom:152px; }"));
t("删主题热区放大", prefs.includes('padding:8px 10px;margin:-6px -4px'));
t("锁图标已加且标题在用", icons.includes('"lock":') && prefs.includes('icon("lock",18)} 应用已锁定'));
t("标点全角", !prefs.includes("只能清除全部数据, 没有找回途径"));
console.log(`\nprefsp2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
