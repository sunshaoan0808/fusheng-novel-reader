/* aibox 审计 P1 修复回归: 原生 alert 全量清扫（quick-opus55 分类、主线落地）——
 * 一般通知走 rpToast、关键失败（备份/存档）走 uiMessage、兜底 alert 仅剩注释与两处刻意保留。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const files = [WWW + "/app.js"];
const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".js") && e.name !== "data.js") files.push(p); });
walk(WWW + "/js"); walk(WWW + "/rp");
let bare = 0;
for (const f of files) {
  const lines = fs.readFileSync(f, "utf8").split("\n");
  lines.forEach(ln => {
    const st = ln.trim();
    if (st.startsWith("//") || st.startsWith("*") || st.startsWith("/*")) return;
    if (ln.includes("try{ alert(msg); }")) return;              /* settingsToast 兜底 */
    if (ln.includes("else alert(") && ln.includes("操作失败")) return; /* distill 失败上报兜底 */
    const m = ln.match(/(?<![A-Za-z.])alert\(/g);
    if (m) bare += m.length;
  });
}
t("裸 alert 已清零（兜底除外）", bare === 0);
const saves = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");
t("存档关键失败走 uiMessage", saves.includes('uiMessage("存档失败"') && saves.includes('uiMessage("自动备份失败"'));
const ch = fs.readFileSync(WWW + "/js/app_character.js", "utf8");
t("重开备份失败走 uiMessage", ch.includes('uiMessage("自动备份失败"'));
console.log(`\nalerts: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
