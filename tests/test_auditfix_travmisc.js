/* aibox 审计 P1 修复回归（穿越/场景杂项五处）:
 * 选幕页与魂穿开局的世界卡加载失败态（与无数据分开+重试）、穿越开场等待占位、
 * bodyReroll/世界补完生成防重、场景卡时间人性化、群聊立绘换图不闪。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const app = fs.readFileSync(WWW + "/app.js", "utf8");
const shelf = fs.readFileSync(WWW + "/js/app_shelf.js", "utf8");
const ui = fs.readFileSync(WWW + "/js/app_ui.js", "utf8");
t("选幕页失败态分流", app.includes('wcFailHTML("plotlinePickStage", runId, true)'));
t("魂穿开局失败态分流", app.includes('wcFailHTML("goldenOpening", null, false)'));
t("wcFailHTML 在 app_shelf", shelf.includes("function wcFailHTML(retryFn, retryArg, withBack){"));
t("穿越开场等待占位", app.includes('id="travOpenWait"') && app.includes("rmTravWait();"));
t("bodyReroll 防重", app.includes("window.__bodyRerollBusy") && app.includes("}finally{ window.__bodyRerollBusy = false; }"));
t("世界补完防重（已迁 app_shelf）", shelf.includes("window.__wbGenBusy") && shelf.includes("window.travWorldCompleteGen = async (kind, id)=>{"));
t("场景时间格式化", ui.includes("function fmtTimeAdd(m){") && ui.includes("+${fmtTimeAdd(card.timeAdd)}"));
t("立绘换图等加载完成才换", ui.includes("换图不闪") && !ui.includes('el.dataset.url = url;\n  el.classList.remove("on");'));
console.log(`\ntravmisc: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
