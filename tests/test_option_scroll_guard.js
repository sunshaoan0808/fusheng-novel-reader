/* 选项回合滚动护栏：防延迟配图/回填把 scrollTop 归零，且用户手势立即释放。 */
const fs=require('fs'); let pass=0,fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log('FAIL:',n));};
const pl=fs.readFileSync('www/js/app_plotline.js','utf8');
const pr=fs.readFileSync('www/js/app_prefs.js','utf8');
t('选项护栏函数存在', pl.includes('function __optGuardStart(ms)') && pl.includes('window.__optionScrollGuardStop = __optGuardStop'));
t('点击选项启动护栏并重置用户滚动标记', /window\.__optionUserScrolled = false;[\s\S]*?__optGuardStart\(60000\)/.test(pl));
t('选项结束不缩短长锁', pl.includes('Math.max(window.__optionPinUntil || 0, Date.now() + 30000)'));
t('护栏监听 touchmove/wheel 用户手势释放', pl.includes('log.addEventListener("touchmove", onMove') && pl.includes('__optionUserScrolled = true; __optGuardStop()'));
t('renderChat pin 受用户滚动标记影响', pr.includes('!window.__optionUserScrolled && ((window.__forceBottomUntil'));
t('renderChat 贴底后补钉 rAF/短延时', pr.includes('setTimeout(__repin, 120)') && pr.includes('setTimeout(__repin, 420)'));
console.log(`option_scroll_guard: ${pass} pass, ${fail} fail`); process.exit(fail?1:0);
