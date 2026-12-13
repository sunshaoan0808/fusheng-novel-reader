const fs = require("fs");
/* F-R1 退路 UI: 正则替换页须有「停用全部正则脚本」开关, 写 nd_regex_off,
   与 www/rp/chat.js applyRegex 的读取口径一致(=== "1" 全停)。 */
let fail = 0;
function ok(cond, msg){ console.log((cond ? "PASS " : "FAIL ") + msg); if(!cond) fail++; }
const lore = fs.readFileSync("www/js/app_lore.js", "utf8");
const chat = fs.readFileSync("www/rp/chat.js", "utf8");
ok(chat.includes('getItem("nd_regex_off") === "1"'), "chat.js 读取 nd_regex_off 全停");
ok(lore.includes("停用全部正则脚本"), "正则页有停用全部开关文案");
ok(/setItem\("nd_regex_off"/.test(lore), "开关写 nd_regex_off");
ok(lore.includes("regexOffToggle"), "开关接线 regexOffToggle");
process.exit(fail ? 1 : 0);
