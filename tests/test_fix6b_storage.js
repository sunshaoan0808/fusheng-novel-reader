const fs=require('fs'),vm=require('vm'),assert=require('assert');
function env(apex=false,store={}){
 const faults={read:null,write:null,writes:[]};
 const c={console:{warn(){}},getRpCfg:()=>({leanmem:true,apex:apex}),localStorage:{getItem(k){if(faults.read===k)throw Error('read');return store[k]??null;},setItem(k,v){faults.writes.push(k);if(faults.write==='*'||faults.write===k)throw Error('write');store[k]=String(v);},removeItem(k){delete store[k];}}};
 vm.createContext(c);for(const f of ['apex','memory'])vm.runInContext(fs.readFileSync(`www/rp/${f}.js`,'utf8'),c);
 return {M:vm.runInContext('RP_MEM',c),c,store,faults};
}
function run(){for(const apex of [false,true]){
 let {M,store,faults}=env(apex);M.addFact('r','甲',{text:'旧事实'});M.addFact('r','乙',{text:'另一人'});
 const key='nd_mem2_r_甲',old=store[key];faults.read=key;faults.writes=[];
 assert.equal(M.addFact('r','甲',{text:'读错'}).ok,false,'read error must fail');assert.equal(store[key],old);assert(!faults.writes.includes(key));
 faults.read=null;M.get('r','甲');faults.write='*';
 assert.equal(M.addFact('r','甲',{text:'幽灵水果'}).ok,false,'write error must fail');assert.equal(store[key],old);assert(!M.renderBudgeted('r','甲',5000,{}).text.includes('幽灵水果'));
 assert(!env(apex,store).M.renderBudgeted('r','甲',5000,{}).text.includes('幽灵水果'));
 const id=M.getFacts(M.get('r','甲')).manual[0].id;
 assert.equal(M.editFact('r','甲',id,{text:'幽灵编辑'}).ok,false);assert.equal(M.delFact('r','甲',id),false);assert.equal(M.setFactPin('r','甲',id,true),false);assert.equal(store[key],old);
 faults.write=null;assert(M.addFact('r','甲',{text:'幽灵水果'}).ok);assert.equal(M.getFacts(M.get('r','甲')).manual.filter(x=>x.text==='幽灵水果').length,1);
 assert(M.addFact('new','空',{text:'首写'}).ok);
 }console.log('fix6b storage: pass');}
if(require.main===module)run();module.exports={env};
