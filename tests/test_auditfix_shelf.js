/* aibox 审计 P1 修复回归 (两处, app_ui.js):
 * (a) showPenWait 无条件滚底打断回看 -> 插入前 chatNearBottom 守卫, 标记只随真滚动打;
 * (b) shelfLastChat 摘要裸露 scene/ooc 协议 -> 先经 stripAssistantBody 剥离再清洗截断。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_ui.js", "utf8");
const pw = src.slice(src.indexOf("function showPenWait"), src.indexOf("window.showPenWait"));
t("等待态插入前判定贴底", pw.indexOf("chatNearBottom") > 0 && pw.indexOf("chatNearBottom") < pw.indexOf("insertAdjacentHTML"));
t("滚底在 stick 分支内", /if\(stick\)\{[\s\S]*?scrollTop = log\.scrollHeight/.test(pw));
const sl = src.slice(src.indexOf("function shelfLastChat"), src.indexOf("window.resumeLastChat"));
t("摘要走 stripAssistantBody 剥离", sl.includes("stripAssistantBody(m, idx, idx === h.length - 1)"));
t("剥空后往前找上一条", sl.includes("剥空后继续往前找"));
t("兜底对 AI 句也剥协议", sl.includes('_last.role === "assistant" ? stripSnip(_last, h.length - 1)'));
t("孤立字段名用白名单(非通配)", sl.includes("(地点|天气|时间|人物|在场|场景)"));
console.log(`\nshelf: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
