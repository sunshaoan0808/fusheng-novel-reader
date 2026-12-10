/* 前端复审残留修复回归（2026-12-10 HEAD 4d31432）：P1-1..P2-4 逐条断言。
 * 以源码字符串断言为主（与既有 auditfix 系列同风格），不依赖 DOM。
 * 行为断言见各自专项：P1-6 -> test_ui42_seg；P2-1 -> test_auditfix_i4 / searchfold。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = p => fs.readFileSync(WWW + "/" + p, "utf8");
const prefs = rd("js/app_prefs.js");
const app = rd("app.js");
const chara = rd("js/app_character.js");
const plot = rd("js/app_plotline.js");
const ui = rd("js/app_ui.js");
const rundata = rd("js/app_rundata.js");
const roles = rd("rp/llm_roles.js");
const dui = rd("rp/distill_ui.js");

/* P1-1 采样锁解绑恢复用户原值 */
t("P1-1 绑定时记原值", prefs.includes("t.__preLockVal === undefined") && prefs.includes("tp.__preLockVal === undefined"));
t("P1-1 解绑时恢复原值", prefs.includes("t.value = t.__preLockVal") && prefs.includes("tp.value = tp.__preLockVal"));
t("P1-1 预设回填行仍在", prefs.includes("t.value = pp.temperature != null ? pp.temperature : rc.temperature;"));

/* P1-2 预设 id 属性转义 */
t("P1-2 option value 走 esc(p.id)", prefs.includes('<option value="${esc(p.id)}"') && !prefs.includes('<option value="${p.id}"'));

/* P1-3 原生 confirm 清零 */
t("P1-3 llm_roles.remove 走 uiConfirm", roles.includes("window.uiConfirm") && !roles.includes("window.confirm"));
t("P1-3 distill_ui 无 typeof confirm 守卫", !dui.includes('typeof confirm === "function"'));

/* P1-4 开聊读历史失败中止并提示，不清史 */
t("P1-4 读史失败中止并提示", /try\{ old = getHist\(k\); \}\s*catch\(e\)\{ uiMessage\(/.test(chara));

/* P1-5 重发截断前留快照，失败回滚 */
t("P1-5 retryGhost 快照+失败回滚", /retryGhost[\s\S]*?const snapshot = h\.slice\(\);[\s\S]*?if\(ok === false\) rollback\(\);/.test(plot));

/* P1-6 baseType 无引号时跟随 defT */
t("P1-6 baseType 无引号用 defT", ui.includes('const baseType = hasQuote ? "nar" : defT;'));

/* P2-1 搜索展开只存内存，不写历史 */
const __ensure = prefs.slice(prefs.indexOf("function ensureHitUnfolded(){"), prefs.indexOf("window.chatSearchInput"));
t("P2-1 搜索展开写内存集且不写历史", __ensure.includes("window.__searchUnfold.add(") && !__ensure.includes("saveHist(k, h)"));
t("P2-1 渲染查内存集", /const foldOpen = needFold && \(m\.foldOpen === true \|\|/.test(prefs));

/* P2-2 开发术语清理 */
t("P2-2 无「暂无管线开场白」", !app.includes("暂无管线开场白"));
t("P2-2 无「管线执行 worldcard」", !rundata.includes("管线执行 worldcard"));
t("P2-2 无「剧情线 event_dag」/「因果事件 DAG」", !chara.includes("剧情线 event_dag") && !chara.includes("因果事件 DAG"));

/* P2-4 锁屏全角逗号 */
t("P2-4 PIN 错误全角逗号", prefs.includes("PIN 错误，还剩"));

console.log(`\nfix_residual: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
