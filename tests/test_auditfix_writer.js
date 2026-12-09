/* aibox 审计 P1 修复回归: 写卡对话三处（发送防重/不整页重绘/等待泡与失败就地提示）
 * 与队友 talk 原地更新（不再先删后加）。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const app = fs.readFileSync(WWW + "/app.js", "utf8");
const tv2 = fs.readFileSync(WWW + "/rp/traverse2.js", "utf8");
t("sendWriterMsg 防重守卫", prefs.includes("window.__writerBusy"));
t("等待泡与失败就地提示", prefs.includes('id="w_wait"') && prefs.includes("你的话已保留，可直接重发"));
t("成功走 DOM 替换不整页重绘", prefs.includes('w.outerHTML = bub("ai", t); else writerChat(id);'));
t("updateCompanion 已落地并导出", tv2.includes("function updateCompanion(travId, name, patch){") && tv2.includes("updateCompanion: updateCompanion"));
t("travPartyTalk 走原地更新", app.includes("RP_TRAVERSE2.updateCompanion(trav.id, c.name, {talk: nt})"));
console.log(`\nwriter: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
