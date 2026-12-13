// 同修页 CSS 打磨锁：标题 22px、书架卡 16px/18px、头部 8/14、loading 12/14+12px、书架副标题 15px
// 旧值回潮必须变红（旧 19px / 12px / 14px / 4px 0 10px / 7px 10px / 9px / 14px）
const fs = require('fs'), path = require('path');
const WWW = path.join(__dirname, '..', 'www');
const st = fs.readFileSync(path.join(WWW, 'study.css'), 'utf8');
let p = 0, f = 0;
const t = (n, c) => { c ? (p++, console.log('  PASS ' + n)) : (f++, console.log('  FAIL ' + n)); };
const has = (s, sub) => s.indexOf(sub) >= 0;

// —— 新值 ——
t('.study-title 22px', has(st, 'font-size:calc(22px * var(--fs))') && /\.study-title\{[^}]*calc\(22px/.test(st));
t('.study-shelf padding 16px', /\.study-shelf\{[^}]*padding:16px/.test(st));
t('.study-shelf border-radius 18px', /\.study-shelf\{[^}]*border-radius:18px/.test(st));
t('.study-head margin 8px 0 14px', has(st, '.study-head{ margin:8px 0 14px; }'));
t('.study-loading padding 12px 14px', /\.study-loading\{[^}]*padding:12px 14px/.test(st));
t('.study-loading border-radius 12px', /\.study-loading\{[^}]*border-radius:12px/.test(st));
t('.study-shelf-n 15px', has(st, '.study-shelf-n{ font-size:calc(15px * var(--fs));'));

// —— 旧值不许回潮（同块内精确匹配）——
t('旧 .study-title 19px 已消失', !/\.study-title\{[^}]*calc\(19px/.test(st));
t('旧 .study-shelf padding 12px 已消失', !/\.study-shelf\{(?:(?!\})[\s\S])*padding:12px/.test(st));
t('旧 .study-shelf radius 14px 已消失', !/\.study-shelf\{(?:(?!\})[\s\S])*border-radius:14px/.test(st));
t('旧 .study-head margin 已消失', !/\.study-head\{[^}]*margin:4px 0 10px/.test(st));
t('旧 .study-loading padding 已消失', !/\.study-loading\{[^}]*padding:7px 10px/.test(st));
t('旧 .study-loading radius 已消失', !/\.study-loading\{[^}]*border-radius:9px/.test(st));
t('旧 .study-shelf-n 14px 已消失', !/\.study-shelf-n\{[^}]*calc\(14px/.test(st));

console.log('study_css_polish: ' + p + ' pass, ' + f + ' fail');
process.exit(f ? 1 : 0);
