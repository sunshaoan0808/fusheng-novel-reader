/* aibox 审计 P1 修复回归: 单聊钉住主题壁纸时暗度/模糊全链生效——
 * 解析层带 opts、渐变绘制层吃 filter、编辑器对主题壁纸条目也出滑杆且预览可实时调。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const core = fs.readFileSync(WWW + "/js/app_chat_core.js", "utf8");
t("解析层渐变带 opts", core.includes('return {type:"gradient", id:tspec.id, opts:own};'));
t("解析层图片带 opts", core.includes('return {type:"img", url:tspec.url, opts:own, themePack:!!tspec.pack};'));
t("渐变绘制吃 filter", core.includes('layer.style.filter = wallFilterCSS(r.opts || {});'));
t("编辑器主题壁纸也出滑杆", core.includes('${(cur || (o && o.wpTheme)) ? `<div class="field"><label>暗度'));
t("主题壁纸预览挂 id 与 filter", core.includes('<div id="wall_preview" style="height:180px;border-radius:8px;background:${sw};filter:${wallFilterCSS(o)};'));
console.log(`\nwalldim: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
