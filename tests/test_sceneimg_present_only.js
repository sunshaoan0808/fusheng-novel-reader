/* 场景配图严格按在场名单：正文摘录里有“我/一家三口”也不能加人；性别是硬约束。 */
const fs=require('fs'),vm=require('vm'); let pass=0,fail=0; const t=(n,c)=>{c?pass++:(fail++,console.log('FAIL:',n));};
const ctx={console}; vm.createContext(ctx); vm.runInContext(fs.readFileSync('www/rp/sceneimg.js','utf8'),ctx); const SI=vm.runInContext('RP_SCENEIMG',ctx);
const p=SI.buildPrompt({present:['妈妈','爸爸'], place:'家中客厅', period:'night', diary:'爸爸坐在桌边刮鱼鳞'},
  {appearance:{'妈妈':'性别：女；年龄：40岁；外貌：…','爸爸':'性别：男；年龄：42岁；外貌：…'}, excerpt:'我们一家三口在客厅吃饭，我坐在母亲对面。'});
t('写明在场人数', p.indexOf('画面人物只有以下2人：妈妈、爸爸')>=0);
t('禁止从摘录加第三人', p.indexOf('不在名单里的也绝不画出来')>=0);
t('性别硬约束', p.indexOf('严禁把男性画成女性')>=0);
const p0=SI.buildPrompt({present:[], place:'街道'}, {});
t('无在场名单时不画人', p0.indexOf('画面中不要出现任何人物')>=0);
console.log(`sceneimg_present_only: ${pass} pass, ${fail} fail`); process.exit(fail?1:0);
