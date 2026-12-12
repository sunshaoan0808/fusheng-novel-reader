/* 回归（2026-12-03 用户实报「点一下正文会缩小一下然后弹回来」）：
 * .bubble 是所有消息正文的容器，它曾挂 :active{transform:scale(.985)} 的
 * 按钮式按压反馈——真机点按正文即整段文字缩 1.5% 再弹回。
 * headless 浏览器不给触摸长按派 :active（实测 active 链为空），无法行为复现，
 * 故以静态断言钉住：.bubble 不许再有 :active transform，transition 不许带 transform。 */
const fs = require("fs");
const css = fs.readFileSync(__dirname + "/../www/style.css", "utf8");
let pass = 0, fail = 0;
const t = (name, cond) => { cond ? pass++ : fail++; console.log((cond ? "  ok: " : "  FAIL: ") + name); };
t("无 .bubble:active 缩放规则", !/\.bubble:active\s*\{[^}]*scale/.test(css));
t(".bubble transition 不含 transform", !/\.bubble\{[^}]*transition:[^;}]*transform/.test(css));
t("按钮类按压反馈仍在（.btn:active 未误伤）", /\.btn:active\{transform:var\(--press-sm\)/.test(css));
console.log(`bubble_press: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
