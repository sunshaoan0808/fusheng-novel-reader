/* kimi 审计 I5 修复回归: #msgtip 原为流内元素, 出现/消失顶动正文且不跟随沉浸隐藏;
 * 改为绝对定位浮层 (锚 #view 既有定位祖先), DOM 仍留在聊天 view 内。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const css = fs.readFileSync(WWW + "/style.css", "utf8");
const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
const mi = css.indexOf(".msgtip{");
const mrule = mi >= 0 ? css.slice(mi, css.indexOf("}", mi)) : "";
t(".msgtip 改为绝对定位", mrule.includes("position:absolute"));
t(".msgtip 不占布局: 无 margin 顶动写法", !mrule.includes("margin:6px auto"));
t("沉浸时隐藏规则在位", css.includes("body.immersive .msgtip{ opacity:0; visibility:hidden; }"));
t(".chatwrap 未被加 position(保护 #tobottom 锚点)", !/\.chatwrap\{position:relative/.test(css));
t("showMsgToolsTip 仍在 view 内插入(insertBefore scenbar)", core.includes('bar.parentNode.insertBefore(el, bar);'));
t("一次性口径与 2.4s 自消未动", core.includes("nd_msgtools_tip") && core.includes("}, 2400);"));
console.log(`\ni5: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
