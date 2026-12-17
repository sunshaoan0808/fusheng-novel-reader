/* aibox 审计 P1 CSS 批修复回归: 浅色主题系列 / #live 渐隐 / #tobottom 锚点与配色 /
 * 状态色走主题 / 头图遮罩 / 折叠 mask 按距 / 字号跟 --fs / 热区 44px / ctadock 口径。 */
const fs = require("fs");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };
const css = fs.readFileSync(WWW + "/style.css", "utf8");
const picker = fs.readFileSync(WWW + "/js/app_picker.js", "utf8");
t("浅色沉浸遮罩规则在位", css.includes('html[data-theme="xuanzhi"] body.chatmode.immersive .chatbg .bgshade'));
t("immhint 走主题变量", css.includes("background:color-mix(in srgb, var(--nav-bg) 90%, transparent); border:1px solid color-mix(in srgb, var(--gold) 30%, transparent);"));
t("我方气泡金色混实底", css.includes("background:color-mix(in srgb, var(--gold) 16%, var(--nav-bg))"));
t("浅色气泡文字阴影覆盖在位", css.includes('html[data-theme="qiuxiang"] body.chatmode .bubble'));
t("#live 渐隐已弱化(无 55% 全淡)", !css.includes("#live{\n  -webkit-mask-image:linear-gradient(to bottom,#000 55%,transparent 100%);") && css.includes("rgba(0,0,0,.8) 100%)"));
t("foldbody mask 按固定距离", css.includes("#000 116px,transparent 210px"));
t("foldtxt mask 按行距", css.includes("calc(1.75em * 5),transparent calc(1.75em * 6)"));
t("#tobottom bottom 走 --chatbar-fixed-h (P1-8)", css.includes("bottom:calc(var(--chatbar-fixed-h,116px) + env(safe-area-inset-bottom) + 12px)"));
t("ResizeObserver 写 --chatbar-fixed-h (P1-8)", picker.includes('setProperty("--chatbar-fixed-h"'));
t("ctxwarn 走主题混色", css.includes(".ctxwarn{font-size:calc(12px * var(--fs));color:color-mix(in srgb, var(--gold) 75%, var(--ink))"));
t("memstatus 三态走主题混色", css.includes(".memstatus.fail{color:color-mix(in srgb,var(--danger) 75%,var(--ink))"));
t("golden-hero 遮罩随 --bg", css.includes("color-mix(in srgb,var(--bg) 58%,transparent)"));
t("pushcard 字号跟 --fs", css.includes(".pushcard .pt{font-size:calc(16px * var(--fs))") && css.includes(".stageava{display:inline-flex;align-items:center;justify-content:center;width:calc(20px * var(--fs))"));
t("热区: vhead/linkbtn 伪元素 44px", css.includes(".vhead button::after, .linkbtn::after") && css.includes("height:44px; transform:translate(-50%,-50%)"));
t("热区: dm-seg 段自带圆角+min-width", css.includes(".dm-seg span:first-child{ border-radius:999px 0 0 999px; }") && css.includes("min-width:44px"));
t("ctadock 对齐 --nav-h+72", css.includes("margin:22px -14px calc(-72px - var(--nav-h))"));
console.log(`\ncss: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
