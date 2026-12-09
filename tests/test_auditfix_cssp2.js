/* aibox 审计 P2 修复回归（style.css 批）: 选项按下样式去重统一、警告色随主题红、
 * reduced-motion 补收消息与推剧情弹窗、角色头图底纹弱化为质感层。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const css = fs.readFileSync(WWW + "/style.css", "utf8");
t("optbtn 按下冲突规则已合并", !css.includes("rgba(201,162,39,.25)") && css.includes("background:color-mix(in srgb, var(--gold) 25%, transparent)"));
t("警告色不再写死浅粉", css.includes(".hint.warn{ color:color-mix(in srgb, var(--red) 72%, var(--ink)); }") && css.includes(".badge.warn{ color:color-mix(in srgb, var(--red) 72%, var(--ink));"));
t("reduced-motion 补收", css.includes(".pushmask, .pushcard{animation:none;}"));
t("char-hero 底纹弱化", css.includes("opacity:.22") && css.includes("radial-gradient(120% 130% at 50% 0%"));
console.log(`\ncssp2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
