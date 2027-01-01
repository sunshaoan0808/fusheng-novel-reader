/* 段评面板放大不超界：缩放后用视口反推布局宽高上限，并允许长串换行。 */
const fs=require('fs'); let pass=0,fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log('FAIL:',n));};
const js=fs.readFileSync('www/js/app_pcomments.js','utf8'), css=fs.readFileSync('www/style.css','utf8');
t('含视口适配函数', js.indexOf('function _fitPanel(panel)')>=0);
t('打开面板后调用适配', js.indexOf('_fitPanel(panel);\n    return panel;')>=0);
t('适配按缩放反推 maxWidth/maxHeight', js.indexOf('availW / sc')>=0 && js.indexOf('availH / sc')>=0);
t('resize 重新适配', js.indexOf('window.addEventListener("resize"')>=0 && js.indexOf('_fitCurrentPanel')>=0);
t('段评面板长串可换行', /\.pc-panel \.pc-sheet\{[\s\S]*?overflow-wrap:anywhere/.test(css));
console.log(`pcomments_fit: ${pass} pass, ${fail} fail`); process.exit(fail?1:0);
