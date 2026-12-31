"use strict";
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const makeEnv = require('./lib_toolenv');
const cases = {};
function env(){ return makeEnv({pre:['scope.js','memory.js','agent_relations.js']}); }
function load(E,f){ vm.runInContext(fs.readFileSync(f,'utf8'),E.ctx,{filename:f}); }
const pair={runId:'r1',charName:'甲'};
cases[1]=async()=>{
  for(const raw of ['{bad','{}']){
    const E=env(), R=E.ctx.AGENT_RELATIONS, k='nd_rel_dyn_r1__char__%E7%94%B2';
    E.store[k]=raw;
    const result=R.proposeChange('r1','甲',{a:'C',b:'D',summary:'新关系',evidence:'原文'},{transcript:'原文'});
    assert.equal(result.ok,false,'bad read must reject proposal');
    assert.equal(R.setLock('r1','X','Y',false,'甲'),false);
    assert.equal(E.store[k],raw);
  }
  const E=env(), R=E.ctx.AGENT_RELATIONS;
  E.ctx.localStorage.getItem=()=>{throw Error('SecurityError');};
  assert.equal(R.setLock('r1','X','Y',true,'甲'),false);
  assert.equal(Object.keys(E.store).length,0);
};
cases[2]=async()=>{
  for(const hot of [false,true]){
    const E=env(), k='nd_mem2_r1_甲';
    if(hot){ E.store[k]=JSON.stringify({short:[],long:'旧记忆'}); vm.runInContext("RP_MEM.get('r1','甲')",E.ctx); }
    E.store[k]='{broken';
    const out=await E.ASST._tools.memory_add_fact.run({text:'喜欢喝茶'},pair);
    assert.match(out,/失败/); assert.equal(E.store[k],'{broken');
    E.ctx.CHAT={mode:'single',runId:'r1',name:'甲'};
    E.ctx.getHistSafe=()=>[{role:'user',content:'茶'}]; E.ctx.chatHistKey=()=> 'h';
    E.ctx.rpToast=t=>{E.toast=t;}; E.ctx.achvUnlock=()=>{}; E.ctx.pinNudge=()=>{};
    load(E,'www/js/app_msgmenu.js'); E.ctx.msgSheet=()=>{};
    E.ctx.pinChatMsg(0); assert.match(E.toast,/失败/); assert.equal(E.store[k],'{broken');
  }
};
cases[3]=async()=>{
  for(const raw of ['{broken','{}','[1]']){
    const E=env(); E.store.nd_asst_memory_v1=raw;
    assert.throws(()=>E.ASST._tools.remember.run({text:'带伞'},{}));
    assert.equal(E.store.nd_asst_memory_v1,raw);
  }
  const E=env(); E.ctx.localStorage.getItem=()=>{throw Error('SecurityError');};
  assert.throws(()=>E.ASST._tools.remember.run({text:'带伞'},{}));
};
cases[4]=async()=>{
  const E=env(), R=E.ctx.AGENT_RELATIONS;
  const stat=[{source_character:'乙',target_character:'甲',relationship_summary:'青梅竹马',type:'positive'}];
  assert.equal(R.setLock('r1','乙','甲',true,'甲'),true);
  const merged=R.merged('r1',stat,'甲');
  assert.equal(merged.length,1); assert.equal(merged[0].relationship_summary,'青梅竹马'); assert.equal(merged[0].type,'positive');
  assert.equal(R.isLocked('r1','乙','甲','甲'),true);
  assert.equal(R.isLocked('r1','甲','乙','甲'),false);
  assert.match(E.REG.get('relations_lock').desc,/方向/);
  const src=fs.readFileSync('www/js/app_character.js','utf8');
  assert(src.includes("jq(r.source_character)")); assert(src.includes("jq(r.target_character)"));
  const legacy=env(); legacy.ctx.AGENT_RELATIONS.setDyn('r1','甲',[{a:'乙',b:'甲',summary:'',type:'neutral',locked:true}]);
  assert.equal(legacy.ctx.AGENT_RELATIONS.merged('r1',stat,'甲')[0].relationship_summary,'青梅竹马','legacy lock placeholder');
  E.ctx.localStorage.setItem=()=>{throw Error('QuotaExceededError');};
  assert.match(await E.ASST._tools.relations_lock.run({a:'乙',b:'甲',locked:false},pair),/失败/);
};
cases[5]=async()=>{
  const E=env(), tool=E.ASST._tools.memory_toggle_pin;
  assert.match(await tool.run({id:'999'},pair),/失败/);
  E.store['nd_mem2_r1_甲']=JSON.stringify({short:[{id:1,pin:true}]});
  E.ctx.localStorage.setItem=()=>{throw Error('QuotaExceededError');};
  assert.match(await tool.run({id:'1'},pair),/失败/);
  assert.equal(JSON.parse(E.store['nd_mem2_r1_甲']).short[0].pin,true);
  E.ctx.localStorage.setItem=(k,v)=>{E.store[k]=String(v);};
  assert.match(await tool.run({id:'1'},pair),/已取消置顶/);
};
cases[6]=async()=>{
  const E=env(); E.ctx.CHAT={mode:'group',runId:'r1'};
  E.ctx.chatHistKey=()=> 'new'; E.ctx.groupKey={legacy:()=> 'old'};
  E.store.old=JSON.stringify([{content:'旧聊天'}]);
  E.ctx.getHist=k=>{if(E.store[k]==null && E.store.old) E.store[k]=E.store.old; return JSON.parse(E.store[k]||'[]');};
  let removed=0; E.ctx.RP_STORE={removeItemAsync:async k=>{await Promise.resolve();delete E.store[k];removed++;}};
  const out=await E.ASST._tools.clear_chat_history.run({},pair);
  assert.equal(E.store.old,undefined); assert.equal(E.ctx.getHist('new').length,0); assert.equal(removed,2); assert.match(out,/已清空/);
  E.ctx.CHAT={mode:'single',runId:'r1',name:'甲'};
  E.ctx.AGENT_RELATIONS.setDyn=()=>false;
  assert.match(await E.ASST._tools.clear_chat_history.run({},pair),/失败/);
};
cases[7]=async()=>{
  const E=env(); for(const f of ['calibration','narrative_ledger','relation_state','relation_attribution','relation_updater','relation_wire']) load(E,'www/rp/'+f+'.js');
  const stateKey='rp_relation_state_v1:'+JSON.stringify(['r1','甲']), seenKey='rp_relation_seen_v1:'+JSON.stringify(['r1','甲']);
  E.store[seenKey]='100'; const set=E.ctx.localStorage.setItem;
  E.ctx.localStorage.setItem=(k,v)=>{if(k===stateKey)throw Error('QuotaExceededError');set(k,v);};
  const h=id=>[{role:'user',content:'你好',mid:'u'+id},{role:'assistant',content:'你好',mid:id}];
  E.ctx.RP_RELATION_WIRE.turn('r1','甲',h('1'));
  assert.equal(E.store[seenKey],'100','failed turn must not touch seen');
  assert.equal(E.ctx.RP_RELATION_WIRE.pendingCount('r1','甲'),1);
  E.ctx.esc=s=>String(s); E.ctx.REL_ARCHIVE={}; load(E,'www/js/app_relation.js');
  assert.match(E.ctx.relPlayerFeedback('r1','甲',{}),/有 1 轮关系变化尚未落账/);
  load(E,'www/rp/relation_wire.js');
  E.ctx.localStorage.setItem=set;
  E.ctx.RP_RELATION_WIRE.turn('r1','甲',h('2'));
  assert.equal(JSON.parse(E.store[stateKey]).story_clock,2);
  assert.equal(E.ctx.RP_RELATION_WIRE.pendingCount('r1','甲'),0);
  E.ctx.RP_RELATION_WIRE.turn('r1','甲',h('2')); assert.equal(JSON.parse(E.store[stateKey]).story_clock,2);
};
async function execute(E,id,args,ctx){
  ctx=ctx||pair; let calls=0;
  const read=E.ASST._tools[id].readReq || ({push_story:['get_plot_progress'],director_inject:['get_chat_transcript']})[id];
  if(read) E.ASST._tools[read[0]].run=()=> '已读取现状';
  // Exercise real read-first/pending/confirmation/UI path.
  const tools=(read && read.length ? [{name:read[0],args:{name:'甲',runId:'r1'}}]:[]).concat([{name:id,args}]);
  const r=await E.ASST.chat('执行工具',{key:'k'},async()=>calls++===0?tools.map(t=>'<tool>'+JSON.stringify(t)+'</tool>').join(''):'继续',ctx,{shouldStop:()=>false});
  assert(r.pending,'must create pending for '+id);
  const labels=[];
  const out=await E.ASST.execPending({},null,ctx,{onTool:(n,t)=>labels.push(t),onToolFail:(n,t)=>labels.push(t)},{double:true});
  return {out,labels};
}
cases[8]=async()=>{
  const rows=[['push_story',{}],['director_inject',{text:'新事件'}],['memory_delete_item',{id:'999'}],['memory_delete_fact',{id:'999'}],['memory_add_fact',{text:'茶'}]];
  for(const [id,args] of rows){
    const E=env();
    E.ASST._tools.memory_get.run=()=> '已读记忆';
    if(id==='memory_add_fact') vm.runInContext("RP_MEM.addFact=()=>({ok:false,err:'over'})",E.ctx);
    const r=await execute(E,id,args); assert(r.labels.some(t=>/执行失败/.test(t)),id+' must report failure'); assert(!r.labels.some(t=>/已执行/.test(t)));
  }
};
cases[9]=async()=>{
  const E=env(); E.store.nd_asst_memory_v1='["茶","伞","书"]';
  const out=E.ASST._tools.forget_memory.run({text:'   '},{});
  assert.equal(E.store.nd_asst_memory_v1,'["茶","伞","书"]'); assert.match(out,/失败|关键词/);
  assert.equal(E.REG.validate('forget_memory',{text:'   '}).ok,false);
};
cases[10]=async()=>{
  for(const mode of ['invalid','throw','failed','ok']){
    const E=env(); E.ASST._tools.get_character.run=()=>{if(mode==='throw') throw Error('read'); return mode==='failed'?{ok:false,message:'读失败'}:'角色卡';};
    let calls=0;
    const r=await E.ASST.chat('改卡',{key:'k'},async()=>calls++===0?
      '<tool>'+JSON.stringify({name:'get_character',args:mode==='invalid'?{}:{name:'甲'}})+'</tool><tool>'+JSON.stringify({name:'edit_card_field',args:{name:'甲',field:'description',value:'新'}})+'</tool>':'结束',pair,{shouldStop:()=>false});
    assert.equal(!!r.pending,mode==='ok',mode+' read gate');
    if(mode!=='ok') assert(E.ASST.getHistory().some(m=>/纪律拦截/.test(m.content)));
  }
  const E=env(); E.ASST._tools.get_plot_progress.run=()=>({ok:false,message:'读失败'});
  E.ASST._tools.get_current_scene.run=()=> '场景';
  let calls=0;
  const r=await E.ASST.chat('看进度后推故事',{key:'k'},async()=>calls++===0?'<tool>{"name":"push_story","args":{}}</tool>':'结束',pair,{shouldStop:()=>false});
  assert(!r.pending,'failed prefetch must not unlock write');
};
cases[11]=async()=>{
  const E=env(); E.store.nd_asst_memory_v1='["茶"]';
  await execute(E,'remember',{text:'伞'},{}); assert.equal(E.ASST.undoDepth(),1);
  const set=E.ctx.localStorage.setItem;
  E.ctx.localStorage.setItem=(k,v)=>{if(k==='nd_asst_memory_v1')throw Error('QuotaExceededError');set(k,v);};
  assert.equal(E.ASST.undoLast(),null); assert.equal(E.ASST.undoDepth(),1); assert.equal(E.store.nd_asst_memory_v1,'["茶","伞"]');
  E.ctx.localStorage.setItem=set; assert(E.ASST.undoLast()); assert.equal(E.ASST.undoDepth(),0); assert.equal(E.store.nd_asst_memory_v1,'["茶"]');
};
cases[12]=async()=>{
  const E=env();
  E.store['nd_mem2_r1_甲']=JSON.stringify({short:[],event3:[{id:1},{id:2},{id:3,perm:true},{id:3,perm:true},{id:4,perm:true,void:true}]});
  assert.match(await E.ASST._tools.memory_get.run({},pair),/永久事件：1 条/);
  E.store['nd_mem2_r1_甲']='{bad'; assert.match(await E.ASST._tools.memory_get.run({},pair),/失败/);
};
(async()=>{ const ids=process.argv.slice(2).length?process.argv.slice(2):Object.keys(cases); for(const id of ids){await cases[id](); console.log('PASS audit9b #'+id);} })().catch(e=>{console.error(e);process.exitCode=1;});
