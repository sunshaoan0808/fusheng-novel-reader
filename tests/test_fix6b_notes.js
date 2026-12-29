const {env}=require('./test_fix6b_storage'),fs=require('fs'),vm=require('vm'),assert=require('assert');
const {M,faults}=env();for(const type of ['sum','iron']){
 const save=t=>type==='sum'?M.saveChatSummary('r','甲',t):M.saveIronLaw('r','甲',null,t),get=()=>type==='sum'?M.getChatSummary('r','甲'):M.getIronLaw('r','甲',null);
 save('旧文');faults.write=type==='sum'?'nd_chatsum_r_甲':'nd_ironlaw_r_甲';assert.equal(save('新文').ok,false);assert.equal(get(),'旧文');
 const input={value:'新文'},toasts=[],c={window:{},document:{getElementById:()=>input},DETAIL:{runId:'r',name:'甲'},RP:{findCard:()=>({})},RP_MEM:M,chatsumCount(){},ironlawCount(){},rpToast:t=>toasts.push(t)};vm.createContext(c);
 const src=fs.readFileSync('www/js/app_saves.js','utf8'),fn=type==='sum'?'saveChatSumUI':'saveIronLawUI',start=src.indexOf(`window.${fn} =`);vm.runInContext(src.slice(start,src.indexOf('\n};',start)+3),c);c.window[fn]();assert(toasts[0].includes('未保存'));assert.equal(input.value,'新文');
 faults.write=null;const r=save('长'.repeat(2100));assert(r.ok&&r.truncated);assert.equal(get().length,type==='sum'?1000:2000);assert(save('').ok);assert.equal(get(),'');
}console.log('manual notes: pass');
