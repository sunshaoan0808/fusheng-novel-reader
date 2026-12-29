const {env}=require('./test_fix6b_storage'),assert=require('assert');
(async()=>{for(const apex of [false,true])for(const decision of ['confirmed','ignored']){
 const {M,store}=env(apex);M.save('r','甲',M.parseState3(JSON.stringify({profile:[{text:'秘密契约',relationship:{stage:'恋人'}},'甲喜欢茶']}),{}));
 let resolve;const history=Array.from({length:100},(_,i)=>({mid:'m'+i,role:'user',content:'早安'}));
 const p=M.maybeAnalyze('r','甲',history,{},()=>new Promise(r=>resolve=r),'',true);
 while(!resolve)await Promise.resolve();
 const id=M.get('r','甲').pending[0].id;assert(M.review('r','甲',[id],decision));const reviewed=store.nd_mem2_r_甲;
 resolve(JSON.stringify({profile:['新画像']}));const result=await p;
 assert.equal(store.nd_mem2_r_甲,reviewed,'stale analysis must not overwrite review');assert.equal(result.analyzed,false);
 const fresh=env(apex,store).M;assert.equal(fresh.get('r','甲').pending.length,0);assert.equal(fresh.get('r','甲').reviewed.length,1);
 assert.equal(fresh.renderBudgeted('r','甲',5000,{}).text.includes('秘密契约'),decision==='confirmed');
 }console.log('analysis concurrent review: 4 pass');})().catch(e=>{console.error(e);process.exit(1);});
