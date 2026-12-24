/* 剧情连续性接线：sendTraverse 生成后走 sceneContinuityCheck 并重写一次；prompt 注入上一轮终场状态。 */
const fs=require('fs'); let pass=0,fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log('FAIL:',n));};
const chat=fs.readFileSync('www/rp/chat.js','utf8');
const trav=fs.readFileSync('www/rp/traverse.js','utf8');
t('sendTraverse 调用 sceneContinuityCheck', chat.includes('RP_TRAVERSE.sceneContinuityCheck') && chat.includes('continuityFromHistory'));
t('连续性命中触发重写', chat.includes('_oocRewrite || _contHit') && chat.includes('场景连续性穿帮'));
t('重写遵守一次限制/原格式', chat.includes('保留剧情推进，仍按原格式输出正文与 <ws>'));
t('buildMessages 注入上一轮终场状态', trav.includes('function continuityBriefForHistory(history)') && trav.includes('上一轮终场状态'));
t('连续性函数已导出', trav.includes('sceneContinuityCheck: sceneContinuityCheck') && trav.includes('continuityFromHistory: _continuityPrevFromHistory'));
console.log(`scene_continuity_wire: ${pass} pass, ${fail} fail`); process.exit(fail?1:0);
