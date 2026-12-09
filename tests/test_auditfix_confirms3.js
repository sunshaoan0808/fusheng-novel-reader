/* aibox 审计 P1 修复回归（confirm 第三组·app.js）: 设置保存 http 警告合并为一次、
 * 其余 19 处全换 uiConfirm（inline 两处抽成命名函数），app.js 裸 confirm 清零。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const app = fs.readFileSync(WWW + "/app.js", "utf8");
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
t("app.js 裸 confirm 清零", !/(?<![A-Za-z.])confirm\(/.test(app.replace(/uiConfirm\(/g, "")));
t("http 警告合并（_httpWarned 守卫）", app.includes("let _httpWarned = false;") && app.includes("if(!_httpWarned && typed"));
t("saveCfgUI 已 async", app.includes("window.saveCfgUI = async ()=>{"));
t("writer 两命名函数在分段", prefs.includes("window.writerAbandon = async (id)=>{") && prefs.includes("window.writerDelCustom = async (id)=>{"));
t("设置页清空按钮直调 clearChat（其自带 uiConfirm）", app.includes('onclick="clearChat()">清空聊天记录</button>'));
console.log(`\nconfirms3: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
