/* kimi 审计 I2 修复回归 (2026-12-09, quick-opus55 出方案): ghost 失败消息原先顶着
 * 角色头像/名牌以角色身份呈现报错; 改为 renderChat 提前 return 的系统警示条。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const src = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const gi = src.indexOf("if(m.ghost){");
const wi = src.indexOf("const mtype");
t("ghost 提前 return 在 who 计算之前", gi > 0 && wi > gi);
t("ghost 条保留 smsg id 供搜索定位", src.includes('class="ghostnote') && src.includes('id="smsg-${idx}"'));
t("ghost 条保留重试/删除", /if\(m\.ghost\)\{[\s\S]*?retryGhost\(\$\{jq\(idx\)\}\)[\s\S]*?delMsgAsk\(\$\{jq\(idx\)\}\)/.test(src));
t("旧 ghostbar extra 分支已删", !src.includes("失败提示: 工具条直接常显"));
t("lastAI 分支改为独立 if(未断链)", src.includes('if(m.role==="assistant" && idx===lastAI){') && !src.includes('} else if(m.role==="assistant" && idx===lastAI){'));
t("ghost 文案原文 esc 直出", src.includes("${esc(m.content)}"));
console.log(`\ni2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
