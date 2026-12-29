const fs=require('fs'),vm=require('vm'),assert=require('assert');
function env(store={},fault={}){const c={console:{warn(){}},localStorage:{getItem(k){if(fault.read===k)throw Error('read');return store[k]??null;},setItem(k,v){if(fault.write===k || (fault.final&&k==='nd_bonds_v1'&&JSON.parse(v).__meta['r|plot']===12) || (fault.second&&k==='rp_wire_favor_v1'&&JSON.parse(v)['r|乙']?.data?.乙===33))throw Error('write');store[k]=String(v);}}};c.window=c;vm.createContext(c);for(const f of ['status','adjudicate','wiring','bonds'])vm.runInContext(fs.readFileSync(`www/rp/${f}.js`,'utf8'),c);return {W:c.RP_WIRING,B:c.RP_BONDS,store,fault};}
for(const failure of ['rp_wire_favor_v1','nd_bonds_v1','rp_adjudicate_v1','second','read','final']){
 let e=env(),{W,B,store,fault}=e;W.setFavor('r','甲',35);W.setFavor('r','乙',35);
 const tick=(day)=>B.decayTick({key:'r|plot',day,names:['甲','乙'],present:[],apply:(n,d,id)=>W.applyFavorDelta('r',n,d,{operationId:id})});tick(10);
 if(failure==='final')fault.final=true;else if(failure==='second')fault.second=true;else if(failure==='read')fault.read='rp_wire_favor_v1';else fault.write=failure;
 tick(12);if(failure==='rp_wire_favor_v1'||failure==='read')assert.equal(W.favorOf('r','甲'),35,'failed persistence rolls back engine');
 fault.write=null;fault.read=null;fault.second=false;fault.final=false;({W,B}=env(store));tick(12);tick(12);
 assert.equal(W.favorOf('r','甲'),33,failure+'甲 exactly once');assert.equal(W.favorOf('r','乙'),33,failure+'乙 exactly once');assert.equal(JSON.parse(store.nd_bonds_v1).__meta['r|plot'],12);
 ({W,B}=env(store));assert.equal(W.favorOf('r','甲'),33);
}
{
 const {W,B}=env();W.setFavor('r','甲',20);const tick=day=>B.decayTick({key:'floor',day,names:['甲'],apply:(n,d,id)=>W.applyFavorDelta('r',n,d,{operationId:id})});tick(10);assert.equal(tick(12).length,0);assert.equal(W.favorOf('r','甲'),20);
}
{
 let {W,store}=env();W.setFavor('r','甲',39);
 assert(W.applyFavorDelta('r','甲',5,{operationId:'positive'}).ok);
 const raw=store.rp_wire_favor_v1;
 ({W}=env(store));assert(W.applyFavorDelta('r','甲',5,{operationId:'positive'}).duplicate);
 assert.equal(store.rp_wire_favor_v1,raw,'ledger and operation dedup share atomic snapshot');
 assert.equal(JSON.parse(raw)['r|甲'].__ledger.甲,5);
}
console.log('decay transactions: pass');
