/* aibox 审计 P0 修复回归 (2026-12-09): 世界状态页随身物品是对象 {name,durability,uses},
 * 旧渲染 esc(对象) 显示 [object Object], 且 st.items 缺失时读 .length 抛错整页白。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/app.js", "utf8");
t("物品渲染走 (st.items||[]) 兜底", src.includes("(st.items||[]).map(i=>{"));
t("旧写法 esc(i) 直出对象已消失", !src.includes('st.items.map(i=>`<div class="kvline">${esc(i)}</div>`)'));
t("旧写法 st.items.length 无守卫已消失", !src.includes("${st.items.length?"));
t("名称兼容 string 与对象 name", src.includes('typeof i==="string"?i:((i&&i.name)||"")'));
console.log(`\naibox2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
