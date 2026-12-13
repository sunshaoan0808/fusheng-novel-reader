/* UI 审计 M1 回归（存在性断言）：
 * 沉浸态细输入条 #immstrip 必须跟随壁纸亮度 body.bars-light —— 深色主题 + 浅色壁纸时
 * 反转成浅底深字，与 ui42.css 的 html[data-light="1"] 覆盖同口径。
 * 断言的是「新规则存在且位于基态之后（同权重可覆盖）」，旧代码无此规则必然失败。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, msg) => { c ? pass++ : (fail++, console.log("FAIL:", n, msg || "")); };
const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
const ui42 = fs.readFileSync(path.join(WWW, "ui42.css"), "utf8");

const baseIdx = css.indexOf("body.chatmode.immersive .immstrip{");
const lightIdx = css.indexOf("body.chatmode.bars-light .immstrip{");
t("基态 immstrip 规则在", baseIdx >= 0);
t("bars-light immstrip 规则在", lightIdx >= 0);
t("bars-light 规则位于基态之后（同权重可覆盖）", lightIdx >= 0 && lightIdx > baseIdx);
t("bars-light 细条是浅底", /body\.chatmode\.bars-light \.immstrip\{[^}]*background:(rgba\(250,246,235,\.88\)|var\(--bar-paper-light\))/.test(css) && /--bar-paper-light:rgba\(250,246,235,\.88\)/.test(css));
t("bars-light 细条是深字", /body\.chatmode\.bars-light \.immstrip\{[^}]*color:(#3a3226|var\(--bar-ink-light-2\))/.test(css) && /--bar-ink-light-2:#3a3226;/.test(css));
t("bars-light 细条金边", /body\.chatmode\.bars-light \.immstrip\{[^}]*border-color:(rgba\(120,95,40,\.28\)|var\(--bar-line-light-paper\))/.test(css) && /--bar-line-light-paper:rgba\(120,95,40,\.28\)/.test(css));
t("bars-light 前往按钮转深金", /body\.chatmode\.bars-light \.immstrip \.immstrip-go\{[^}]*color:var\(--gold-deep\)/.test(css));
t("主题明暗覆盖仍在（ui42）", ui42.indexOf('html[data-light="1"] body.chatmode.immersive .immstrip{') >= 0);
t("基态固定浅字未被改动", /body\.chatmode\.immersive \.immstrip\{[^}]*color:#ddd5bf/.test(css));

console.log(`test_ui_fix_m1: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
