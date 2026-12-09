/* aibox 审计 P1 修复回归: 导入卡走原著线同卡同幕续玩（不再每次新建会话）
 * 与开发术语清扫（管线黑话/P1 期数 badge/talkativeness 英文参数名）。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const app = fs.readFileSync(WWW + "/app.js", "utf8");
t("卡线先找已有会话再新建", app.includes('t.worldKind === "card" && t.worldId === cardId && t.anchorTitle === a'));
t("管线黑话已清", !app.includes("管线执行 worldcard 阶段"));
t("P1 期数 badge 已清", !app.includes('<span class="badge">P1</span>'));
t("talkativeness 改活跃度", !app.includes("talkativeness") && app.includes("活跃度 ${c.talk==null?50:c.talk}"));
console.log(`\ncardresume: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
