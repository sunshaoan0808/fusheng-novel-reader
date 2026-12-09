/* aibox 审计 P1 修复回归: PIN/锁屏流程原生弹窗清零——wipe 两道 uiConfirm(带 z 顶层)、
 * pinSet/pinChangeDo 改 rpToast、pinRemoveUI 走 uiPrompt 密码掩码;
 * uiPrompt 新增 type/inputmode/maxlength 向后兼容 opts; cfDialog 支持 opts.z。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const prefs = fs.readFileSync(WWW + "/js/app_prefs.js", "utf8");
const saves = fs.readFileSync(WWW + "/js/app_saves.js", "utf8");
const pinSeg = prefs.slice(prefs.indexOf("const wipe"), prefs.indexOf("/* ============ P1-4"));
t("PIN 段无原生 confirm/prompt/alert", !/\bconfirm\(|\bprompt\(|\balert\(/.test(pinSeg.replace(/uiConfirm|uiPrompt/g, "")));
t("wipe 异步两道 uiConfirm 且带 z:130", (pinSeg.match(/uiConfirm\(/g) || []).length === 2 && (pinSeg.match(/\{z:130\}/g) || []).length === 2);
t("pinRemoveUI 用 uiPrompt 密码掩码", prefs.includes('type:"password", inputmode:"numeric", maxlength:4'));
t("cfDialog 支持 opts.z", saves.includes("if(opts.z) ov.style.zIndex = opts.z;"));
t("uiConfirm 透传 z", saves.includes("z: (opts && opts.z) || 0"));
t("uiPrompt 扩展三 opts 且缺省不产出", saves.includes('const ty = (!ml && opts.type)') && saves.includes('const mx = (!ml && opts.maxlength != null)'));
console.log(`\npinui: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
