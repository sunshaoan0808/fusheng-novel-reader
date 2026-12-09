/* aibox 审计 P2 修复回归（index + chat_core 批）: 悬浮球 click 无障碍兜底、
 * 历史读取失败有重试入口、壁纸标题去 emoji 与 icon 体系一致、抽屉图标不重复。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const html = fs.readFileSync(WWW + "/index.html", "utf8");
const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
t("FAB 有 click 兜底且去重", html.includes('fab.addEventListener("click"') && html.includes("lastPtrOpen = Date.now();"));
t("读失败有重试按钮", core.includes('onclick="showChat()">重试</button>'));
t("壁纸标题去 emoji", core.includes('title:"聊天壁纸"') && core.includes('title:"全局壁纸"'));
t("抽屉图标不重复", core.includes('icon("masks")} 我的人设') && core.includes('icon("bookmark")} 世界书管理'));
console.log(`\nindexcorep2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
