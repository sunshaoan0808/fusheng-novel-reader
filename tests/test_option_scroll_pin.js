/* 点选项滚动锁定回归：独立长锁 + 程序化滚动标记，避免流式跟随判定把钉底当成用户上滑。 */
const fs=require('fs'); let pass=0,fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log('FAIL:',n));};
const pl=fs.readFileSync('www/js/app_plotline.js','utf8');
const pr=fs.readFileSync('www/js/app_prefs.js','utf8');
const pk=fs.readFileSync('www/js/app_picker.js','utf8');
t('pickOption 设置独立 optionPinUntil', /window\.__optionPinUntil = Date\.now\(\) \+ 60000/.test(pl));
t('pickOption finally 全量重渲并保留钉底', pl.includes('window.scrollChatToBottom({all:true})'));
t('renderChat 尊重 optionPinUntil', pr.includes('window.__optionPinUntil && Date.now() < window.__optionPinUntil'));
t('renderChat 贴底标记程序化滚动', pr.includes('streamFollowMarkProgrammatic(log)'));
t('scrollChatToBottom 只延长不缩短', pk.includes('Math.max(window.__forceBottomUntil || 0, Date.now() + 2500)'));
t('历史回复折叠阈值 180 字', pr.includes('_st.body.length > 180 || !!_st.cardHTML'));
console.log(`option_scroll_pin: ${pass} pass, ${fail} fail`); process.exit(fail?1:0);
