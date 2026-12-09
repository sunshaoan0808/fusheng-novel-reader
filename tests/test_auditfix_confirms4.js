/* aibox 审计 P1 修复回归（confirm 第四组·distill_ui + 全仓收官）:
 * 蒸馏 UI 13 处确认全换 uiConfirm；全仓裸 confirm 仅剩 app_saves 的说明注释。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const dui = fs.readFileSync(WWW + "/rp/distill_ui.js", "utf8");
t("distill_ui uiConfirm 覆盖 13 处", (dui.match(/await uiConfirm\(/g) || []).length >= 13);
const files = [WWW + "/app.js"];
const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".js") && e.name !== "data.js") files.push(p); });
walk(WWW + "/js"); walk(WWW + "/rp");
let bare = 0;
for (const f of files) fs.readFileSync(f, "utf8").split("\n").forEach(ln => {
  const st = ln.trim();
  if (st.startsWith("//") || st.startsWith("*") || st.startsWith("/*")) return;
  const m = ln.replace(/uiConfirm\(/g, "").match(/(?<![A-Za-z.])confirm\(/g);
  if (m) bare += m.length;
});
t("全仓裸 confirm 清零（注释除外）", bare === 0);
console.log(`\nconfirms4: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
