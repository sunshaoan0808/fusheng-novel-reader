/* aibox 审计 P1 修复回归（confirm 第二组·分段文件）: 记忆/事实/记录删除、世界书/正则/任务删除、
 * ST 导入清空、删消息、助手清史、心跳检查、大纲清空、清聊天、诊断导出/清空、小说重规划/删除
 * 全部走 uiConfirm（inline onclick 的两处已抽成命名函数）。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const rd = f => fs.readFileSync(WWW + "/js/" + f, "utf8");
const mem = rd("app_memory.js"), lore = rd("app_lore.js"), fore = rd("app_foreshadow.js"),
      cs = rd("app_chat_settings.js"), ch = rd("app_chapter.js"), ai = rd("app_ailog.js");
t("app_memory 五处 uiConfirm+两命名函数", (mem.match(/await uiConfirm\(/g) || []).length >= 5 && mem.includes("window.novelReplanConfirm = async ()=>{") && mem.includes("window.novelDelConfirm = async ()=>{"));
t("app_lore 三处", (lore.match(/await uiConfirm\(/g) || []).length >= 3);
t("app_foreshadow 两处", (fore.match(/await uiConfirm\(/g) || []).length >= 2);
t("app_chat_settings 两处", (cs.match(/await uiConfirm\(/g) || []).length >= 2);
t("app_chapter 两处", (ch.match(/await uiConfirm\(/g) || []).length >= 2);
t("app_ailog 两处", (ai.match(/await uiConfirm\(/g) || []).length >= 2);
t("分段文件裸 confirm 清零", [mem, lore, fore, cs, ch, ai].every(x => !/(?<![A-Za-z.])confirm\(/.test(x.replace(/uiConfirm\(/g, ""))));
console.log(`\nconfirms2: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
