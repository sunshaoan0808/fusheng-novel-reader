/* aibox 审计 P0 修复回归 (2026-12-09): 空历史开局 RP.greeting 无 .catch,
 * 接口失败时用户永远停在空状态、无提示无重试。修法: greetRetry 统一入口
 * (等待占位 + 失败错误气泡/重试 + P1-4 写前再确认保留 + 切聊失效)。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
t("greetRetry 已定义", src.includes("function greetRetry(runId, name, cfg0, novel){"));
t("开局分支走 greetRetry", src.includes("greetRetry(CHAT.runId, CHAT.name, cfg, run.novel);"));
t("裸 .then 无 catch 的旧调用已消失", !src.includes("RP.greeting(CHAT.runId, CHAT.name, cfg, run.novel).then("));
t("greetRetry 内含 .catch", /function greetRetry[\s\S]*?\.catch\(err =>/.test(src));
t("等待占位 greetPending 存在", src.includes('id = "greetPending"') || src.includes('"greetPending"'));
t("错误气泡带重试按钮", src.includes('onclick="greetRetry()"'));
t("P1-4 写前再确认保留在 greetRetry 内", /function greetRetry[\s\S]*?P1-4: 写前再确认/.test(src));
t("切聊失效守卫在位", src.includes("CHAT.runId !== runId || CHAT.name !== name"));
t("占位不写历史: greetRetry 内 saveHist 只出现在成功分支", (src.match(/function greetRetry[\s\S]*?\n}\n/) || [""])[0].split("saveHist").length - 1 === 1);
console.log(`\naibox3: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
