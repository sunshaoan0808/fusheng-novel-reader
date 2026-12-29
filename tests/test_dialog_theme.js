const assert = require('node:assert/strict');
const fs = require('node:fs');
for (const file of ['js/app_plotline.js', 'rp/simulator.js', 'rp/chatarc.js']) {
  const source = fs.readFileSync(`${__dirname}/../www/${file}`, 'utf8');
  assert.ok(!/var\(\s*--(?:fg|paper)\b/.test(source), `${file}: 未定义的弹窗主题变量`);
  assert.ok(/background:var\(--bg2?,[^)]+\);color:var\(--ink,/.test(source), `${file}: 弹窗底色与文字应跟随主题`);
}
