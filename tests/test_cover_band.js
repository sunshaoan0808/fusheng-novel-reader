// 人物卡封面回归（2026-12-06 真机实报）：
// 1) 封面顶部阴影带——.charcover::after(1166 暗角内阴影)与 .charcover:after(底部渐变)
//    是同一伪元素被合并，inset:0 的 top 覆盖了 bottom，46px 底部渐变被钉到顶部成带。
//    修法：整套封面暗角/内阴影移除，只留底部渐隐。
// 2) 人物截断——封面曾是 186px 定高横条，1:2 全身立绘被 object-fit:cover 切到腰部。
//    修法：封面改 aspect-ratio:1/2 按立绘原比例展示。
// 3) app_ui.js 预加载清单里的水浒图扩展名须与 charimg.js 注册表一致（jpg）。
const fs = require('fs');
let pass = 0, fail = 0;
function ok(cond, msg) { if (cond) { pass++; } else { fail++; console.log('FAIL:', msg); } }
const css = fs.readFileSync('www/style.css', 'utf8');
ok(!/inset 0 14px 26px/.test(css), '封面顶部内阴影带（inset 0 14px 26px）必须移除');
ok(!/\.charcover::after\s*\{[^}]*inset:\s*0/.test(css), '.charcover::after 不得再用 inset:0 全铺（会与底部渐变规则合并错位）');
const cover = css.match(/\.charcover\{[^}]*\}/);
ok(!!cover, '.charcover 规则存在');
ok(cover && /aspect-ratio:\s*1\s*\/\s*2/.test(cover[0]), '.charcover 应按立绘原比例 aspect-ratio:1/2');
ok(cover && !/height:\s*186px/.test(cover[0]), '.charcover 不得再定高 186px（全身立绘被切腰）');
const ui = fs.readFileSync('www/js/app_ui.js', 'utf8');
ok(!/charimg\/shuihu\/\w+\.(png|gif)/.test(ui), 'app_ui.js 预加载清单不得再引用已删除的水浒 png/gif');
console.log(`cover_band: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
