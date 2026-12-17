/* UI-FIX P1-1 回归：沉浸栏位同步切换占位，视觉层不参与 display 离散过渡。 */
"use strict";
const fs = require("fs");
const picker = fs.readFileSync("www/js/app_picker.js", "utf8");
const css = fs.readFileSync("www/style.css", "utf8");
let pass = 0, fail = 0;
function t(name, ok){ ok ? pass++ : (fail++, console.log("FAIL:", name)); }

const setBars = picker.slice(picker.indexOf("function setBars("), picker.indexOf("/* v41 沉浸态细输入条"));
t("栏位切换保留同步 display 契约", /el\.style\.display\s*=\s*barsVisible/.test(setBars) && /bar\.style\.transform\s*=\s*barsVisible/.test(setBars) && !/bar\.style\.display/.test(setBars));
t("隐藏前测量流高度", setBars.indexOf("__immPadMeasure(allBars)") < setBars.indexOf("el.style.display = barsVisible"));
t("隐藏切换使用 no-anchor 同步补偿", /noanchor/.test(picker) && /__immPadApply\(logEl, pad\.top, pad\.bottom\)/.test(setBars));
t("不再用 transitionend 作为栏位完成条件", !/__immPadSchedule\(|transitionend/.test(setBars));
t("不再用固定延时补偿栏位高度", !/__immPadTimer|setTimeout\(fire/.test(setBars));
const cssRules = css.replace(/\/\*[\s\S]*?\*\//g, "");
t("栏位 CSS 不过渡 display", !/transition:[^;{}]*display|display[^;{}]*transition:/.test(cssRules));
t("顶部视觉只过渡 transform/opacity", /body\.chatmode \.chathead,[\s\S]*?transition:transform[\s\S]*?opacity/.test(css));
t("聊天日志保留沉浸安全区变量", /--imm-pad-top/.test(css) && /--imm-pad-bottom/.test(css));

console.log(`ui fix p1-1: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
