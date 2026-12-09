/* aibox 审计 P1 修复回归（confirm 第一组）: 存档加载/回溯/删除、剧情回退/重生/重试、
 * 编辑重生成、专辑删除、换开场重开、原文删除全部走 uiConfirm, 宿主随之 async 化。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const saves = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");
t("loadSaveSlot async+uiConfirm", saves.includes("window.loadSaveSlot = async (id)=>{") && saves.includes('await uiConfirm("加载存档"'));
t("rewindMsg async+uiConfirm", saves.includes("window.rewindMsg = async (idx)=>{") && saves.includes('await uiConfirm("回溯到这条消息？"'));
t("delSaveSlot async+uiConfirm", saves.includes("window.delSaveSlot = async (id)=>{") && saves.includes('await uiConfirm("删除存档"'));
const plot = fs.readFileSync(WWW + "/js/app_plotline.js", "utf8");
t("plotline 三处走 uiConfirm", (plot.match(/await uiConfirm\(/g) || []).length >= 3);
const mm = fs.readFileSync(WWW + "/js/app_msgmenu.js", "utf8");
t("editMsgSave 走 uiConfirm", mm.includes('await uiConfirm("保存并重生成？"'));
const ch = fs.readFileSync(WWW + "/js/app_character.js", "utf8");
t("chatWithOpening async+uiConfirm", ch.includes("window.chatWithOpening = async (runId, name, idx)=>{") && ch.includes('await uiConfirm("确定重开？"'));
console.log(`\nconfirms1: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
