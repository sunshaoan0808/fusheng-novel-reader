/* 沉浸态叠层/悬浮球回归：不再有上下遮罩带，情景条固定在底栏上方，小助手彻底隐藏。 */
"use strict";
const fs = require("fs"), path = require("path");
const css = fs.readFileSync(path.join(__dirname, "..", "www", "style.css"), "utf8");
const ui = fs.readFileSync(path.join(__dirname, "..", "www", "ui42.css"), "utf8");
let pass = 0, fail = 0;
const t = (n, ok) => { if(ok) pass++; else { fail++; console.log("FAIL:", n); } };
t("沉浸态 bgshade 去遮罩带", /body\.chatmode\.immersive \.chatbg \.bgshade\{\s*background:none !important;/.test(css));
t("沉浸态小助手彻底隐藏", /body\.chatmode\.immersive #asst_fab\{\s*display:none !important;/.test(css));
t("情景条固定在底栏上方", /body\.chatmode #scenbar\.scenbar\{[\s\S]*?position:fixed;[\s\S]*?bottom:calc\(var\(--chatbar-fixed-h,116px\) \+ env\(safe-area-inset-bottom\) \+ 6px\)/.test(ui));
t("chatlog 底部预留两栏高度", /body\.chatmode #chatlog\{[\s\S]*?padding-bottom:calc\(var\(--chatbar-fixed-h,116px\) \+ 60px \+ env\(safe-area-inset-bottom\)\)/.test(ui));
console.log(`immersive_layers: ${pass} pass, ${fail} fail`);
if(fail) process.exit(1);
