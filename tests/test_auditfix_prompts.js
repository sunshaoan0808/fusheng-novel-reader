/* aibox 审计 P1 修复回归: 原生 prompt 全量换 uiPrompt（13 处）——
 * 宿主函数随之 async 化，裸 prompt 仅剩注释。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const files = [WWW + "/app.js"];
const walk = d => fs.readdirSync(d, { withFileTypes: true }).forEach(e => { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else if (e.name.endsWith(".js") && e.name !== "data.js") files.push(p); });
walk(WWW + "/js"); walk(WWW + "/rp");
let bare = 0;
for (const f of files) fs.readFileSync(f, "utf8").split("\n").forEach(ln => {
  const st = ln.trim();
  if (st.startsWith("//") || st.startsWith("*") || st.startsWith("/*")) return;
  if (ln.includes("prompt(键规则") || ln.includes("prompt(不执行")) return; /* 散文/界面文案，非调用 */
  const m = ln.match(/(?<![A-Za-z.])prompt\(/g);
  if (m) bare += m.length;
});
t("裸 prompt 已清零（注释除外）", bare === 0);
const app = fs.readFileSync(WWW + "/app.js", "utf8");
t("showATasks/saveWriterChar 已 async+uiPrompt", app.includes("window.showATasks = async (name)=>{") && app.includes("async function saveWriterChar(id){") && app.includes('await uiPrompt("给这个角色起个名字"'));
const saves = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");
t("存档改名走 uiPrompt", saves.includes('await uiPrompt("重命名存档"'));
console.log(`\nprompts: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
