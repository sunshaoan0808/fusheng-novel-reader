// 角色页打磨锁：角色详情页(ui42) + 卡网格/详情页(style) 的字号与呼吸感
// 每项都锁新值并断言旧值已消失（旧值回归即红）
const fs = require('fs'), path = require('path');
const WWW = process.env.WWW_DIR || path.join(__dirname, '..', 'www');
const ui42 = fs.readFileSync(path.join(WWW, 'ui42.css'), 'utf8');
const css = fs.readFileSync(path.join(WWW, 'style.css'), 'utf8');
let p = 0, f = 0;
const t = (n, c, d) => { c ? (p++, console.log('  PASS ' + n)) : (f++, console.log('  FAIL ' + n + (d ? '  [' + d + ']' : ''))); };
// 取一条规则块（选择器后允许空白，块体内不允许再出现花括号）
const rule = (src, sel) => {
  const m = src.match(new RegExp(sel + '\\s*\\{[^{}]*\\}'));
  return m ? m[0] : '';
};
const has = (s, sub) => s.indexOf(sub) >= 0;

const name = rule(ui42, '\\.chx-name');
t('.chx-name 字号 32px', has(name, 'font-size:calc(32px'), name.slice(0, 90));
t('.chx-name 旧值 30px 已消失', !has(name, 'calc(30px'));

const chxTag = rule(ui42, '\\.chx-tag');
t('.chx-tag 内边距 6px 12px', has(chxTag, 'padding:6px 12px'), chxTag.slice(0, 90));
t('.chx-tag 旧值 2px 10px 已消失', !has(chxTag, 'padding:2px 10px'));

const body = rule(css, '\\.charbody');
t('.charbody 内边距 12px', has(body, 'padding:12px'), body.slice(0, 80));
t('.charbody 旧值 10px 10px 10px 已消失', !has(body, 'padding:10px 10px 10px'));

const coverN = rule(css, '\\.covermeta\\s+\\.n');
t('.covermeta .n 字号 20px', has(coverN, 'font-size:calc(20px'), coverN.slice(0, 80));
t('.covermeta .n 旧值 18px 已消失', !has(coverN, 'calc(18px'));

const grid = rule(css, '\\.chargrid');
t('.chargrid 间距 16px', has(grid, 'gap:16px'), grid.slice(0, 90));
t('.chargrid 旧值 gap:12px 已消失', !has(grid, 'gap:12px'));

const chip = rule(css, '\\.tagchip');
t('.tagchip 字号 12px', has(chip, 'font-size:calc(12px'), chip.slice(0, 90));
t('.tagchip 内边距 5px 12px', has(chip, 'padding:5px 12px'));
t('.tagchip 旧字号 11px 已消失', !has(chip, 'calc(11px'));
t('.tagchip 旧内边距 2px 10px 已消失', !has(chip, 'padding:2px 10px'));

console.log('rolepage_polish42: ' + p + ' pass, ' + f + ' fail');
process.exit(f ? 1 : 0);
