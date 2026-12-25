/* K12 regression: settings contract + read-only player feedback. */
const assert = require('assert'), fs = require('fs'), vm = require('vm');
const State = require('../www/rp/relation_state.js');
const Gate = require('../www/rp/stage_gate.js');
function context(store) {
  const c = {console, localStorage:store, setTimeout(){}, clearTimeout(){}, addEventListener(){}, rpToast(){}, document:{getElementById:()=>null,body:{classList:{remove(){}}}},
    view:{innerHTML:''}, titleEl:{}, subEl:{}, icon:()=>'', scrollTo(){}, RP_STAGE_GATE:Gate,
    esc:s=>String(s == null ? '' : s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;')};
  c.window=c; vm.createContext(c);
  for(const f of ['www/js/app_prefs.js','www/js/app_relation.js']) vm.runInContext(fs.readFileSync(f,'utf8'),c,{filename:f});
  c.settingsToast=()=>{};
  return c;
}
const data = new Map(), store = {getItem:k=>data.has(k)?data.get(k):null, setItem:(k,v)=>data.set(k,String(v))};
let c=context(store), pass=0, fail=0;
function t(n,f){try{f();pass++;console.log('ok - '+n);}catch(e){fail++;console.log('FAIL - '+n+': '+e.message);}}
const plain = x=>JSON.parse(JSON.stringify(x));
t('原著默认、柔和仅改变数值参数且返回副本',()=>{
  assert.equal(c.getRelationDifficulty().mode,'canon');
  const a=plain(c.getRelationDifficulty().parameters); c.setRelationDifficulty('gentle');
  const b=plain(c.getRelationDifficulty().parameters);
  assert.deepEqual(Object.keys(a).sort(),Object.keys(b).sort());
  assert(Object.keys(b).every(k=>typeof b[k]==='number'));
  assert(b.consequenceScale<a.consequenceScale && b.cooldownScale<a.cooldownScale && b.recoveryScale>a.recoveryScale);
  c.getRelationDifficulty().parameters.consequenceScale=999;
  assert.notEqual(c.getRelationDifficulty().parameters.consequenceScale,999);
});
t('设置持久化、非法档拒绝、坏档回退、不触碰关系桶',()=>{
  c=context(store); assert.equal(c.getRelationDifficulty().mode,'gentle');
  const before=[...data]; assert.throws(()=>c.setRelationDifficulty('cheat')); assert.deepEqual([...data],before);
  data.set('nd_relation_difficulty_v1','{bad'); assert.equal(c.getRelationDifficulty().mode,'canon');
  c.setRelationDifficulty('canon'); assert([...data.keys()].every(k=>k==='nd_relation_difficulty_v1'));
});
t('写入失败不能报成功',()=>{
  const bad=context({getItem:()=>null,setItem:()=>{throw Error('quota');}}); let msg='';bad.settingsToast=m=>msg=m;
  assert.equal(bad.setRelationDifficulty('gentle'),false); assert(/失败/.test(msg));
});
t('两档不改变身份/底线、戒备与阶段行为门或已有状态',()=>{
  const input={stage:3, action:'confession', boundaries:[{id:'b',trigger_action:'confession',response:'拒绝',severity:3,protected_goal:'守约'}],mood:0,guard:90};
  const before=JSON.stringify(input), decisions=[];
  for(const mode of ['canon','gentle']){c.setRelationDifficulty(mode);decisions.push(Gate.decide({...input,difficulty:c.getRelationDifficulty()}));}
  assert.deepEqual(decisions[0],decisions[1]);assert.equal(JSON.stringify(input),before);assert.equal(decisions[0].allowed,false);
  for(const stage of [0,1,2,3,4]) for(const action of ['greeting','gift','secret','affectionate_touch','intimate_touch']) {
    const sample={stage,action,mood:0,guard:95,boundaries:[{id:'b',trigger_action:action,protected_goal:'守约'}]};
    const a=Gate.decide({...sample,difficulty:{mode:'canon'}}), b=Gate.decide({...sample,difficulty:{mode:'gentle'}});
    assert.deepEqual(a,b);
  }
});
t('设置真实渲染入口与即时切换 handler',()=>{
  const html=c.relationDifficultySettingsHTML();
  ['关系难度','原著','柔和','setRelationDifficulty(this.value)','角色身份','底线'].forEach(s=>assert(html.includes(s),s));
  const app=fs.readFileSync('www/app.js','utf8'); assert(app.includes('relationDifficultySettingsHTML()'));
  const fold=fs.readFileSync('www/js/app_prefrank.js','utf8'); assert(fold.includes('relation_difficulty:"story"'), '懒渲染深链必须收编难度字段');
  assert(fold.includes('keywords:"关系难度 原著 柔和'), '懒渲染搜索索引必须收编难度');
});
const name='林黛玉',runId='r1',key='rp_relation_state_v1:'+JSON.stringify([runId,name]);
let state=State.migrate({data:{[name]:63}});
state=State.apply(state,{id:'e1',source:{event_id:'n1',kind:'relation_attribution',target_id:name},duration:2,
  changes:[{name,values:{mood:-7,guard:30}}],impact_event:[{id:'i1',name,attribution:{target_id:name,reason:'无视了明确边界 <img src=x>',category:'refusal',action:'refuse',
    refusal:{repair_conditions:[{id:'respect',description:'先停止试探，再履行桥头之约'}]}}}]});
c.RP_RELARCHIVE={collect:()=>({runId,name,favor:{value:63,levelName:'亲近'},counts:{},promises:[],experiences:[],study:{}})};
t('阶段/趋势/原因/可行动建议来自 K2/K8，精确值只进调试',()=>{
  data.set(key,JSON.stringify(state)); const before=[...data];
  const html=c.renderRelationArchiveBody(runId,name), visible=html.split('<details class="rel-debug"')[0];
  ['亲近','趋势','变化原因','无视了明确边界','先停止试探，再履行桥头之约','回暖入口快','重建慢'].forEach(s=>assert(html.includes(s),s));
  assert(!visible.includes('63')&&!visible.includes('-7')&&!visible.includes('aria-valuenow'));
  assert(html.includes('调试')&&html.includes('relation_base')&&html.includes('63'));
  assert(!html.includes('<img src=x>'));assert.deepEqual([...data],before);
});
t('没有来源不猜变化，旧档不迁移、不假装修好了',()=>{
  data.delete(key);const before=[...data], html=c.renderRelationArchiveBody(runId,name);
  assert(html.includes('暂无可追溯变化')&&html.includes('持续'));assert.deepEqual([...data],before);
});
t('缺席先重逢、敌对/背叛不因切档或时间显示恢复',()=>{
  let s=State.apply(state,{id:'e2',source:{event_id:'n2',kind:'absence',target_id:name},changes:[{name,values:{betrayed:true,relation_mode:'hostile'}}],absence_ledger:[{id:'abs',name}]});
  data.set(key,JSON.stringify(s));c.setRelationDifficulty('gentle');const before=data.get(key);
  const html=c.renderRelationArchiveBody(runId,name);assert(html.includes('敌对')&&html.includes('重逢')&&html.includes('不会自动'));
  assert.equal(data.get(key),before);
});
t('人物隔离、损坏状态可见失败且不覆盖',()=>{
  assert(!c.relPlayerFeedback(runId,'薛宝钗',{favor:null}).includes('桥头之约'));
  data.set(key,JSON.stringify({...state,relations:{[name]:{...state.relations[name],mood:'bad'}}}));
  assert(c.relPlayerFeedback(runId,name,{favor:null}).includes('读取失败'));
  data.set(key,'{broken'); const html=c.relPlayerFeedback(runId,name,{favor:null});assert(html.includes('读取失败'));assert.equal(data.get(key),'{broken');
});
console.log(`relation_difficulty: ${pass} pass, ${fail} fail`);if(fail)process.exit(1);
