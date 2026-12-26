const fs=require('fs'),vm=require('vm'),assert=require('assert');
for(const apex of [false,true]){
 const data={},c={getRpCfg:()=>({leanmem:true,apex}),localStorage:{getItem:k=>data[k],setItem(k,v){if(c.bad)throw Error();data[k]=v}}};
 c.window=c;vm.createContext(c);
 for(const file of ['apex','memory','soul_mem'])vm.runInContext(fs.readFileSync(`www/rp/${file}.js`,'utf8'),c);
 const history=[{mid:'a',role:'assistant',content:'已修复漏洞'}];
 const M=vm.runInContext('RP_MEM',c), get=()=>M.get('r','甲'), prompt=()=>M.renderBudgeted('r','甲',5000,{history}).text;
 const raw=JSON.stringify({profile:[{text:'秘密契约',relationship:{stage:'恋人'}},'甲喜欢茶'],event:[{topic:'补丁',state:'已修复漏洞',sourceMsgId:'a'}],record:['助手已完成部署'],facts:[{cat:'关系',text:'双方已订婚'}]});
 const st=M.parseState3(raw,{},null,{sources:history});
 assert(!/秘密契约|修复漏洞|订婚|完成部署/.test(M.buildAnalysisPrompt3('甲','',st,'',history)));
 assert(M.save('r','甲',st));assert(prompt().includes('甲喜欢茶'));
 assert(!/秘密契约|修复漏洞|订婚|完成部署/.test(prompt()));
 const ids=get().pending.map(x=>x.id);assert.equal(ids.length,4);
 c.bad=true;assert(!M.review('r','甲',ids,'confirmed'));assert.equal(get().pending.length,4);c.bad=false;
 const ignore=get().pending.find(x=>x.entry.gist).id;
 assert(M.review('r','甲',[ignore],'ignored'));
 assert(M.review('r','甲',ids.filter(x=>x!==ignore),'confirmed'));
 assert(prompt().includes('秘密契约')&&prompt().includes('修复漏洞')&&prompt().includes('订婚'));
 assert(!M.buildAnalysisPrompt3('甲','',get(),'',[]).includes('完成部署'));
 assert.equal(get().pending.length,0);
 console.log('ok review',apex);
 const rows={profile3:[{text:'甲喜欢茶'},{text:'甲不喜欢咖啡'},{text:'乙喜欢茶'}],event3:[{state:'甲不喜欢茶'},{state:'甲不是学生'},{state:'甲不是学生'},{state:'甲不是不喜欢茶'}]};
 const snapshot=JSON.stringify(rows);
 assert.equal(c.RP_SOUL_MEM.detectConflicts(null,rows).length,1);
 assert.equal(JSON.stringify(rows),snapshot);
}
