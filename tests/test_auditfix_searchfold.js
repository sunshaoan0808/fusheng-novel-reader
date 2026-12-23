/* aibox 审计 P1 修复回归: 搜索跳转命中折叠长文时高亮被截断看不见 ->
 * 跳转前 ensureHitUnfolded 置内存展开标记（P2-1 起不写历史）+ scrollToHit DOM 兜底。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
t("ensureHitUnfolded 已定义", src.includes("function ensureHitUnfolded(){"));
const __fnBody = (src.slice(src.indexOf("function ensureHitUnfolded(){"), src.indexOf("window.chatSearchInput")) || "");
t("历史走 getHist 不直读 localStorage", __fnBody.includes("getHist(k)") && !__fnBody.includes("localStorage.getItem"));
t("展开只记内存不写历史", __fnBody.includes("window.__searchUnfold.add(") && !__fnBody.includes("saveHist(k, h)"));
t("ghost 与已展开跳过", src.includes("if(!m || m.ghost || m.foldOpen) return;"));
t("两入口在 renderChat 前调用", src.includes("if(SEARCH.cur >= 0) ensureHitUnfolded();\nrenderChat(false, {noAnim:true});") && src.includes("ensureHitUnfolded();\nrenderChat(false, {noAnim:true});\nupdateSearchBar();\nscrollToHit();"));
t("scrollToHit 有 DOM 兜底展开", src.includes('el.querySelector(".foldable.collapsed")'));
console.log(`\nsearchfold: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
