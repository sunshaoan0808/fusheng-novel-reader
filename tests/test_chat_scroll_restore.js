/* 对话滚动修复回归：renderChat 读取旧 scrollTop 必须在 const log 初始化之后
 * （否则 TDZ 被 catch 吞掉，__prevScrollTop 恒为 0，重建后回顶/回第一条）。 */
const fs = require('fs');
const src = fs.readFileSync('www/js/app_prefs.js', 'utf8');
let pass = 0, fail = 0;
const t = (n, c) => { c ? pass++ : (fail++, console.log('FAIL:', n)); };
const iLog = src.indexOf('function renderChat(forceBottom, opts)');
const iConst = src.indexOf('const log = $("#chatlog");', iLog);
const iRead = src.indexOf('__prevScrollTop = log.scrollTop;', iLog);
t('renderChat 存在', iLog >= 0);
t('log 先初始化', iConst > iLog);
t('scrollTop 在 log 初始化后读取', iRead > iConst);
t('非贴底恢复锚点且保留 scrollTop 兜底', src.indexOf('if(!stick){', iConst) > iConst &&
  src.indexOf('__chatAnchorRestore(log, __anchorBefore)', iConst) > iConst &&
  src.indexOf('if(!restored && Number.isFinite(__topBefore)) log.scrollTop = __topBefore;', iConst) > iConst);
console.log(`chat_scroll_restore: ${pass} pass, ${fail} fail`);
process.exit(fail ? 1 : 0);
