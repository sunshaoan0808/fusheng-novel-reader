/* 2026-12-04 聊天配色修订 + 字号/阴影选项回归（静态断言为主，色值实测在 e2e probe）：
 * 1) 顶栏并进纸面：chatmode .chathead 走 --bg 混色 + 金发丝线，不再吃 --barbg-head。
 * 2) 世界条恒深褐：--simbar-bg/ink/dim/gold 四色在位，.simbar 不再用 --barbg-solid/#14110d。
 * 3) 淡字提深：scenetext placeholder opacity 1；simgo .85；aimark 走主题色。
 * 4) emoji 撤除：情景/POV/发言身份全走 icon()，icons.js 有 moon/flame/coffee。
 * 5) cb-tool 面板内专用色 + bars-light 反转 + on 态守卫。
 * 6) 旁白提深：基线 ink 80%、浅色 86%、bars-light #3e2f16。
 * 7) 字号四档：FONT_SCALES 与 index.html 启动白名单同步含 0.9，选项含「小」。
 * 8) 阴影总闸：data-tshadow=off 清单含 body.chatmode .bubble（且 .seg-nar 仍居首，守 test_contrast 正则）。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
const ui42 = fs.readFileSync(path.join(WWW, "ui42.css"), "utf8");
const icons = fs.readFileSync(path.join(WWW, "icons.js"), "utf8");
const chapter = fs.readFileSync(path.join(WWW, "js/app_chapter.js"), "utf8");
const plotline = fs.readFileSync(path.join(WWW, "js/app_plotline.js"), "utf8");
const prefs = fs.readFileSync(path.join(WWW, "js/app_prefs.js"), "utf8");
const indexHtml = fs.readFileSync(path.join(WWW, "index.html"), "utf8");
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

/* 1) 顶栏 */
t("顶栏走纸面 --bg 混色", css.includes("background:color-mix(in srgb, var(--bg) 88%, transparent);"));
t("顶栏不再吃采样色", !css.includes("background:var(--barbg-head"));
t("顶栏金发丝线分隔", css.includes("border-bottom:1px solid color-mix(in srgb, var(--gold-deep) 50%, transparent);"));
t("bars-light 不再翻转顶栏文字", !/bars-light \.chathead/.test(css));

/* 2) 世界条 */
t("世界条四色变量在位", ["--simbar-bg:#2b2119", "--simbar-ink:#f0e5cb", "--simbar-dim:#c9b78f", "--simbar-gold:#e9c979"].every(v => css.includes(v)));
t("simbar 用 --simbar-bg", /\.simbar\{[^}]*background:var\(--simbar-bg\)/.test(css));
t("simbar 不再用采样色/近黑写死", !css.includes("background:var(--barbg-solid") && !css.includes("background:#14110d"));
t("浅色主题 simbar 加深覆盖", css.includes('html[data-theme="xuanzhi"]{ --simbar-bg:#4a3620; }'));
t("simchip 走条内暖米", /\.simchip\{[^}]*color:var\(--simbar-ink\)/.test(css));
t("dirchip 走恒亮金", /\.dirchip\{color:var\(--simbar-gold\)\}/.test(css));

/* 3) 淡字 */
t("场景占位字 opacity 1", css.includes(".scenetext::placeholder{ color:var(--ink-dim); opacity:1; }"));
t("simgo 提深 .85", css.includes(".simgo{margin-left:auto;opacity:.85;color:var(--simbar-dim)}"));
t("aimark 走主题色", /\.aimark\{[^}]*color:var\(--ink-dim\)/.test(css));

/* 4) emoji 撤除 */
t("icons 有 moon/flame/coffee", ['"moon":', '"flame":', '"coffee":'].every(v => icons.includes(v)));
t("情景预设无 emoji 图标", !/icon:"(🌙|🕯|☕|🌧)/.test(chapter) && chapter.includes('icon:"moon"') && chapter.includes('icon:"ws_rain"'));
t("情景 chips 渲染走 icon()", chapter.includes("${icon(s.icon,14)}"));
t("POV 无 emoji", !/icon:"(👤|🎭)/.test(chapter) && chapter.includes("${icon(p.icon,14)}"));
t("发言身份无 emoji", !plotline.includes("🗣️") && plotline.includes('icon("volume",16)'));

/* 5) cb-tool */
t("cb-tool 面板内暖米字", css.includes("body.chatmode .cb-tool{ color:#f0e5cb;"));
t("cb-tool bars-light 反转", css.includes("body.chatmode.bars-light .cb-tool{ color:#2a2013;") || (css.includes("body.chatmode.bars-light .cb-tool{ color:var(--bar-ink-light);") && /--bar-ink-light:#2a2013;/.test(css)));
t("cb-tool on 态守卫", css.includes("body.chatmode .cb-tool.on{ color:var(--on-gold); }"));

/* 6) 旁白 */
t("旁白基线 ink 80%", /\.bubble\.segd \.seg-nar\{\s*\/\*[^*]*\*\/\s*color:color-mix\(in srgb, var\(--ink\) 80%/.test(ui42) || ui42.includes("color:color-mix(in srgb, var(--ink) 80%, transparent); padding:1px 6px 1px 12px;"));
t("旁白浅色 86%", ui42.includes("color:color-mix(in srgb, var(--ink) 86%, transparent);"));
t("旁白 bars-light 提深", ui42.includes("body.chatmode.bars-light .bubble.segd .seg-nar{ color:#3e2f16;"));

/* 7) 字号四档 */
t("FONT_SCALES 含 0.9", prefs.includes("const FONT_SCALES = [0.9, 1, 1.15, 1.3];"));
t("字号选项含小档", prefs.includes('[0.9,"小"],[1,"标准"],[1.15,"大"],[1.3,"特大"]'));
t("index 启动白名单同步", indexHtml.includes("[0.9,1,1.15,1.3].indexOf(_fsv)") );

/* 8) 阴影总闸 */
t("off 总闸含聊天正文", ui42.includes('html[data-tshadow="off"] body.chatmode .bubble,'));
t("off 清单 .seg-nar 仍居首", /html\[data-tshadow="off"\] \.seg-nar,/.test(ui42));

console.log(`chat_color_options: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
