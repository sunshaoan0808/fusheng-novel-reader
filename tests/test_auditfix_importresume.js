/* aibox 审计 P1 修复回归: 导入卡续玩口径统一（hub 原地可达单聊续玩与穿越续玩）
 * 与内部 ID 直显清扫（选书/选幕/穿越世界列表不再露 run_id）。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const app = fs.readFileSync(WWW + "/app.js", "utf8") + fs.readFileSync(WWW + "/js/app_shelf.js", "utf8"); /* 导入卡 hub/穿越入口已迁 app_shelf.js */
t("导入卡 hub 有聊天续玩", app.includes("chatWith('imported','${jq(c.name)}')"));
t("导入卡 hub 有穿越续玩", app.includes("recents.find(t=>t.worldKind === \"card\" && t.worldId === c.id)") && app.includes("继续穿越"));
t("穿越世界列表不露 run_id", !app.includes('sub:"蒸馏世界 · "+r.run_id'));
t("选幕/金路选书不露 run_id", !app.includes('${esc(r.run_id)} · <span class="badge">有世界卡</span>') && !app.includes('<div class="meta">${esc(r.run_id)}${resumable'));
console.log(`\nimportresume: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
