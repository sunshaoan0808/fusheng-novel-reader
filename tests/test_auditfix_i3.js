/* kimi 审计 I3 接线守卫: segDefaultType 存在且 chatSegHTML 四处默认点都走它,
 * baseType 无引号时跟随 segDefaultType。行为断言在 test_ui42_seg。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_ui.js", "utf8");
t("segDefaultType 已定义且读 nd_seg_default_v1", src.includes("function segDefaultType(){") && src.includes('localStorage.getItem("nd_seg_default_v1")'));
t("无记号整段走 defT", src.includes('if(!hasMark) return `<div class="seg seg-${defT}">${html}</div>`;'));
t("gap 走 defT", src.includes("push(defT, gap)"));
t("tail 走 defT", src.includes("push(defT, tail)"));
t("空 blocks 兜底走 defT", src.includes('if(!blocks.length) return `<div class="seg seg-${defT}">${html}</div>`;'));
t("baseType 无引号时跟随 defT", src.includes('const baseType = hasQuote ? "nar" : defT;'));
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const appjs = fs.readFileSync(WWW + "/app.js", "utf8");
t("设置页入口在位(segdefaultbox)", appjs.includes('id="segdefaultbox"') && appjs.includes("segDefaultCardsHTML()"));
t("setSegDefaultUI 写同一配置键", prefs.includes('localStorage.setItem("nd_seg_default_v1"'));
console.log(`\ni3: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
