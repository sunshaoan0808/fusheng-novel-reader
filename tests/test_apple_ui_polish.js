/* 剧本包/书架页 Apple 风打磨回归：runbanner 加大、圆角走 --r-xl、书架卡圆角、
 * .spec 纵向留白、书封标题字号。只锁目标块，防止波及其他选择器。
 * 可用 UI_CSS=<path> 指定样式表（用于验证旧样式必须变红）。 */
const fs = require("fs");
const CSS = process.env.UI_CSS || ((fs.existsSync("assets/www/style.css")) ? "assets/www/style.css" : "www/style.css");
const css = fs.readFileSync(CSS, "utf8");

let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log("FAIL:", n)); };

// 取 `sel{...}` 整块（含嵌套媒体查询外的首层规则，按花括号配平）
function block(sel) {
  const re = new RegExp("(^|[\\s,}])" + sel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\{", "g");
  let m;
  while ((m = re.exec(css))) {
    let i = m.index + m[0].length, depth = 1;
    while (i < css.length && depth) {
      if (css[i] === "{") depth++;
      else if (css[i] === "}") depth--;
      i++;
    }
    return css.slice(m.index + m[0].length, i - 1);
  }
  return null;
}

const rb = block(".runbanner") || "";
t(".runbanner 块存在", rb.length > 0);
t(".runbanner aspect-ratio 16/7 (P1-7)", /aspect-ratio:16\/7/.test(rb) && !/\bheight:(138|152)px\b/.test(rb));
t(".runbanner 圆角走 --r-xl", /border-radius:var\(--r-xl\)/.test(rb) && !/border-radius:14px/.test(rb));
t(".runbanner margin-bottom 16px", /margin-bottom:16px/.test(rb) && !/margin-bottom:12px/.test(rb));

const bw = block(".bw-card") || "";
t(".bw-card 块存在", bw.length > 0);
t(".bw-card 圆角 --r-xl", /border-radius:var\(--r-xl\)/.test(bw) && !/border-radius:var\(--r\)/.test(bw));

const sp = block(".spec") || "";
t(".spec padding 12px 4px", /padding:12px 4px/.test(sp) && !/padding:10px 4px/.test(sp));
t(".spec 圆角保持 --r-m", /border-radius:var\(--r-m\)/.test(sp));

const ct = block(".card .t") || "";
t(".card .t 字号 17px", /font-size:calc\(17px \* var\(--fs\)\)/.test(ct) && !/calc\(16px \* var\(--fs\)\)/.test(ct));

// 未被波及的相邻规则
t(".spec .v 字号未动", /\.spec \.v\{font-size:calc\(14px \* var\(--fs\)\)/.test(css));
t(".bw-card:active 仍在", css.includes(".bw-card:active{transform:var(--press-lg)"));

console.log(`\napple-ui-polish: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
