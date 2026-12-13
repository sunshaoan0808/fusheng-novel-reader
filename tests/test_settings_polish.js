/* 设置页 / 通用卡片 Apple 风留白打磨：poc. 只锁目标块，旧值必须红。
 * 可用 UI_CSS=<path> 指定样式表（用于验证旧样式必须变红）。 */
const fs = require("fs");
const CSS = process.env.UI_CSS || ((fs.existsSync("assets/www/style.css")) ? "assets/www/style.css" : "www/style.css");
const css = fs.readFileSync(CSS, "utf8");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

// 取选择器列表里含 target 的那条首层规则的块体（按花括号配平）
// 先剥注释：注释里的 { 和紧贴选择器的 /* ... */ 都会污染选择器切片。
function ruleBlock(target) {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const re = /([^{}]+)\{/g;
  let m;
  while ((m = re.exec(src))) {
    const sel = m[1].split("}").pop().split(",").map(s => s.trim());
    if (sel.includes(target)) {
      let i = m.index + m[0].length, depth = 1;
      while (i < src.length && depth) {
        if (src[i] === "{") depth++;
        else if (src[i] === "}") depth--;
        i++;
      }
      return src.slice(m.index + m[0].length, i - 1);
    }
  }
  return "";
}

const card = ruleBlock(".card");
t(".card/.setcard 块存在", card.length > 0 && ruleBlock(".setcard").length > 0);
t("卡片 padding 20px（旧 18px）", /\bpadding:20px\b/.test(card) && !/\bpadding:18px\b/.test(card));
t("卡片圆角 --r-xl（旧 --r）", /border-radius:var\(--r-xl\)/.test(card) && !/border-radius:var\(--r\)[;}]/.test(card));
t("卡片 margin-bottom 16px（旧 14px）", /margin-bottom:16px/.test(card) && !/margin-bottom:14px/.test(card));

const lab = ruleBlock(".field label");
t(".field label 块存在", lab.length > 0);
t("label 字号 13px（旧 12px）", /font-size:calc\(13px \* var\(--fs\)\)/.test(lab) && !/font-size:calc\(12px \* var\(--fs\)\)/.test(lab));
t("label 颜色 --ink-dim（旧 --ink-faint）", /color:var\(--ink-dim\)/.test(lab) && !/color:var\(--ink-faint\)/.test(lab));

const inp = ruleBlock(".field input");
t(".field input/select/textarea 块存在", inp.length > 0);
t("输入框 padding 14px（旧 12px 14px）", /\bpadding:14px\b/.test(inp) && !/padding:12px 14px/.test(inp));
t("输入框 min-height 52px", /\bmin-height:52px\b/.test(inp));

const sp = ruleBlock(".spgrp");
t(".spgrp 块存在", sp.length > 0);
t("spgrp margin 24px 0 10px（旧 18px 0 8px）", /margin:24px 0 10px/.test(sp) && !/margin:18px 0 8px/.test(sp));

console.log(`test_settings_polish: ${pass}/${pass + fail}`);
if (fail) process.exit(1);
