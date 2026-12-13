// 小字可读性锁：关键处下限 12px（审计成片 11px 只修关键处，装饰性 11px 保持）
const fs = require('fs'), path = require('path');
const WWW = path.join(__dirname, '..', 'www');
const css = fs.readFileSync(path.join(WWW, 'style.css'), 'utf8');
const st = fs.readFileSync(path.join(WWW, 'study.css'), 'utf8');
let p = 0, f = 0;
const t = (n, c) => { c ? (p++, console.log('  PASS ' + n)) : (f++, console.log('  FAIL ' + n)); };
const has = (s, sub) => s.indexOf(sub) >= 0;

t('#mainnav button 12px', has(css, 'min-height:46px; min-width:48px;\n  font-size:calc(12px * var(--fs));'));
t('.bw-meta 12px', has(css, '.bw-meta{font-size:calc(12px * var(--fs));'));
t('.msg .who 12px', has(css, '.msg .who{font-size:calc(12px * var(--fs));'));
t('.badge 保留 11px + 600', has(css, '.badge{display:inline-block; font-size:calc(11px * var(--fs)); font-weight:600;'));
t('.tagchip 已升 12px + 600', has(css, '.tagchip{display:inline-block; font-size:calc(12px * var(--fs)); font-weight:600;') && !has(css, '.tagchip{display:inline-block; font-size:calc(11px'));
t('.study-foot 12px', has(st, '.study-foot{\n  margin-top:14px; font-size:calc(12px * var(--fs));'));
t('.study-shelf-k 12px', has(st, '.study-shelf-k{ font-size:calc(12px * var(--fs));'));
t('.study-model 12px', has(st, '.study-model{ font-size:calc(12px * var(--fs));'));
t('SVG 标注无 10px 残留', !/\.sv-[a-z-]+\{[^}]*font-size:10px/.test(st));
// 原 10px 的六处：ser/pred/legtxt/lost/dofnote/map-state（val/bracket-t 本已是 11px）
['sv-ser','sv-pred','sv-legtxt','sv-lost','sv-dofnote','sv-map-state'].forEach(k =>
  t('SVG 标注 ' + k + ' 11px', new RegExp('\\.' + k + '\\{[^}]*font-size:11px').test(st)));
console.log('legible_small: ' + p + ' pass, ' + f + ' fail');
process.exit(f ? 1 : 0);
