// 聊天页打磨锁：消息间距 / 提示条 / 顶栏名字号 / 气泡行高
// 每项都锁新值并断言旧值已消失（旧值回归即红）
const fs = require('fs'), path = require('path');
const WWW = process.env.WWW_DIR || path.join(__dirname, '..', 'www');
const css = fs.readFileSync(path.join(WWW, 'style.css'), 'utf8');
const ui42 = fs.readFileSync(path.join(WWW, 'ui42.css'), 'utf8');
let p = 0, f = 0;
const t = (n, c, d) => { c ? (p++, console.log('  PASS ' + n)) : (f++, console.log('  FAIL ' + n + (d ? '  [' + d + ']' : ''))); };
// 取一条规则块（选择器后允许空白，块体内不允许再出现花括号）
const rule = (src, sel) => {
  const m = src.match(new RegExp(sel + '\\s*\\{[^{}]*\\}'));
  return m ? m[0] : '';
};
const has = (s, sub) => s.indexOf(sub) >= 0;

// 1) #chatlog 消息间距 12px -> 16px（基础块，flex:1 那条；沉浸式补丁另算）
const log = rule(css, '#chatlog');
t('#chatlog 间距 16px', has(log, 'gap:16px'), log.slice(0, 110));
t('#chatlog 旧值 gap:12px 已消失', !has(log, 'gap:12px'));
t('#chatlog 仍是纵向 flex 流', has(log, 'flex-direction:column') && has(log, 'overflow-y:auto'));

// 2) .hint 呼吸感：padding 10px 12px -> 12px 14px，圆角 r-s -> r
const hint = rule(css, '\\.hint');
t('.hint 内边距 12px 14px', has(hint, 'padding:12px 14px'), hint.slice(0, 110));
t('.hint 旧内边距 10px 12px 已消失', !has(hint, 'padding:10px 12px'));
t('.hint 圆角 var(--r)', has(hint, 'border-radius:var(--r)'), hint.slice(0, 110));
t('.hint 旧圆角 var(--r-s) 已消失', !has(hint, 'border-radius:var(--r-s)'));

// 3) 顶栏角色名字号 16px -> 17px
const cname = rule(css, '\\.chathead\\s+\\.cname');
t('.cname 字号 17px', has(cname, 'font-size:calc(17px'), cname.slice(0, 120));
t('.cname 旧字号 16px 已消失', !has(cname, 'font-size:calc(16px'));

// 4) 气泡行高 25px -> 27px（segd 旁白行高 24px 不在此列，不动）
const bubble = rule(ui42, '#chatlog\\s+\\.bubble');
t('.bubble 行高 27px', has(bubble, 'line-height:calc(27px'), bubble.slice(0, 120));
t('.bubble 旧行高 25px 已消失', !has(bubble, 'line-height:calc(25px'));

console.log('chatpage_polish: ' + p + ' pass, ' + f + ' fail');
process.exit(f ? 1 : 0);
