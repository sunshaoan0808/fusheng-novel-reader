/* UI 审计 M3 回归（存在性断言）：以下交互控件命中区必须 ≥44px。
 * 直接撑盒的用 min-height/min-width/height:44px；不能改视觉的（.recent-pin 20px、
 * .sct-gen ~19px）用 ::after 透明外扩，断言外扩后的有效尺寸 ≥44。
 * 断言的是「新声明存在」，旧代码缺这些声明必然失败。 */
const fs = require("fs"), path = require("path");
const WWW = fs.existsSync("assets/www") ? "assets/www" : "www";
let pass = 0, fail = 0;
const t = (n, c, msg) => { c ? pass++ : (fail++, console.log("FAIL:", n, msg || "")); };
const css = fs.readFileSync(path.join(WWW, "style.css"), "utf8");
const ui42 = fs.readFileSync(path.join(WWW, "ui42.css"), "utf8");

function rule(src, sel){
  const i = src.indexOf(sel);
  if(i < 0) return "";
  const j = src.indexOf("}", i);
  return j < 0 ? "" : src.slice(i, j);
}
const has = (src, sel, re) => new RegExp(re).test(rule(src, sel));

/* 直接撑盒 */
t(".chx-act ≥44", has(ui42, ".chx-act{", "min-height:44px"));
t(".chx-back ≥44 宽", has(ui42, ".chx-back{", "width:44px"));
t(".chx-back ≥44 高", has(ui42, ".chx-back{", "height:44px"));
t("#tbasst ≥44 宽", has(ui42, "#tbasst{", "width:44px"));
t("#tbasst ≥44 高", has(ui42, "#tbasst{", "height:44px"));
t("#tbback ≥44", has(ui42, "#tbback{", "min-height:44px"));
t(".back ≥44", has(css, ".back{ color:var(--gold-soft)", "min-height:44px"));
t("#immstrip ≥44", has(css, "body.chatmode.immersive .immstrip{", "height:44px"));

/* 透明外扩：20px + 2*12 = 44；~19px + 2*13 = 45 */
{
  const pin = rule(ui42, ".recent-pin::after{");
  t(".recent-pin 有 ::after 命中扩展", !!pin);
  const m = pin.match(/inset:\s*(-?\d+)px/);
  t(".recent-pin 外扩 ≥12px（20+24=44）", !!m && Math.abs(parseInt(m[1], 10)) >= 12, pin);
  const gen = rule(ui42, ".scenetpl .sct-gen::after{");
  t(".sct-gen 有 ::after 命中扩展", !!gen);
  const g = gen.match(/inset:\s*(-?\d+)px/);
  t(".sct-gen 外扩 ≥13px（~19+26=45）", !!g && Math.abs(parseInt(g[1], 10)) >= 13, gen);
  t(".sct-gen 自身 relative 定位（::after 锚定）", has(ui42, ".scenetpl .sct-gen{", "position:relative"));
}

console.log(`test_ui_fix_m3: ${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
