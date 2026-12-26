const fs = require('fs'), vm = require('vm'), assert = require('assert');
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('ok - ' + name); } catch(e) { fail++; console.log('FAIL - ' + name + ': ' + e.message); } }
const store = {}, messages = [];
const ctx = {console, localStorage:{getItem:k=>store[k] || null,setItem(){throw Error('read-only');}},
  getRpCfg:()=>({leanmem:true}), esc:s=>String(s).replace(/&/g,'&amp;').replace(/"/g,'&quot;').replace(/</g,'&lt;').replace(/'/g,'&#39;'),
  icon:()=>'', rpToast:s=>messages.push(s), JSON, Math, Date, String, Number, Object, Array, Set, parseInt, isFinite,
  document:{getElementById:id=>id==='smsg-0'?{scrollIntoView:()=>{ctx.scrolled=true;}}:null},
  requestAnimationFrame:fn=>fn(), markProgScroll:()=>{}, showChat:async()=>{ctx.shown=true;},
  renderChat:(bottom,opts)=>{ctx.renderOpts=opts;}, chatHistKey:()=> 'live', getHist:()=>ctx.hist};
ctx.window=ctx; vm.createContext(ctx);
for (const f of ['rp/memory.js','js/app_memory.js','rp/relation_archive.js','js/app_relation.js']) vm.runInContext(fs.readFileSync('www/'+f,'utf8'),ctx,{filename:f});
vm.runInContext('var CHAT = {mode:"single",runId:"r",name:"甲"};',ctx);
const m = {mid:'m1',role:'user',content:'桥边见'};
ctx.hist=[m]; const M=vm.runInContext('RP_MEM',ctx);
const ref={msgId:'m1',msgFrom:'m1',msgTo:'m2',stamp:M.sourceStamp(m)};
const entry={src:ref};
const badge=(e,h=[m])=>ctx.memorySourceBadge(e,h,'r','甲');
t('verified badge and reachable Chinese jump',()=>{const html=badge(entry); assert(html.includes('出处已验证')); assert(html.includes('跳回原消息')); assert(html.includes('memorySourceJump(this)'));});
t('invalid badge',()=>assert(badge(entry,[]).includes('出处已失效')));
t('partial source is unverified',()=>assert(badge({src:{msgId:'m1'}},[m]).includes('出处未验证')));
t('legacy hides badge',()=>assert.strictEqual(badge({}),''));
t('other session has no jump',()=>assert(!ctx.memorySourceBadge(entry,[m],'other','甲').includes('memorySourceJump')));
t('live scoped history reader',()=>assert.strictEqual(ctx.memorySourceHistory('r','甲')[0],m));
const button={getAttribute:k=>({'data-source-run':'r','data-source-name':'甲','data-source-ref':JSON.stringify(ref)})[k]};
(async()=>{
  t('aggregate source metadata in collect and collectRaw',()=>{
    store.nd_mem2_r_甲=JSON.stringify({migrated3:true,short:[],profile3:[],event3:[{id:'e',topic:'桥边',agreements:'赴约',src:ref}],record3:[{id:'rec',gist:'对白',src:ref,msg_from:'m1',msg_to:'m2',quoteStatus:'verified',quoteSourceId:'m1'}]});
    for(const method of ['collect','collectRaw']) {const a=ctx.RP_RELARCHIVE[method]('r','甲',{history:[m]}); assert(a.promises[0].src); assert.strictEqual(a.promises[0].sourceStatus,'verified'); assert(a.experiences.every(x=>x.src)); assert(ctx.relPromiseCard(a).includes('出处已验证')); assert(ctx.relExperienceCard(a).includes('跳回原消息'));}
  });
  t('record provenance fields are projected without persistence',()=>{
    const before=store.nd_mem2_r_甲;
    for(const method of ['collect','collectRaw']) {const a=ctx.RP_RELARCHIVE[method]('r','甲',{history:[m]}); const r=a.experiences.find(x=>x.kind==='记录'); assert.strictEqual(r.msg_from,'m1'); assert.strictEqual(r.msg_to,'m2'); assert.strictEqual(r.quoteStatus,'verified'); assert.strictEqual(r.quoteSourceId,'m1'); r.src.msgId='mutated';}
    assert.strictEqual(store.nd_mem2_r_甲,before);
  });
  t('dynamic surviving sources carry read-only metadata',()=>{
    ctx.AGENT_RELATIONS={getDyn:()=>[{a:'甲',b:'乙',summary:'相识',src:ref}]};
    for(const method of ['collect','collectRaw']) {const a=ctx.RP_RELARCHIVE[method]('r','甲',{history:[m]}); const d=a.experiences.find(x=>x.kind==='动态关系'); assert.strictEqual(d.src.msgId,'m1'); assert.strictEqual(d.sourceStatus,'verified'); assert(ctx.relExperienceCard(a).includes('出处已验证'));}
    delete ctx.AGENT_RELATIONS;
  });
  t('button metadata is escaped rather than executable interpolation',()=>{
    const html=badge({src:{...ref,msgId:'\"<script>\'&'}}); assert(!html.includes('<script>')); assert(html.includes('&lt;script>')); assert(html.includes('onclick="memorySourceJump(this)"'));
  });
  t('legacy archive row has no badge',()=>assert(!ctx.relExperienceCard({experiences:[{text:'旧经历'}],runId:'r',name:'甲'}).includes('出处')));
  t('invalid sources still excluded',()=>{for(const method of ['collect','collectRaw']) assert.strictEqual(ctx.RP_RELARCHIVE[method]('r','甲',{history:[]}).experiences.length,0);});
  await tAsync('jump hit unfolds and renders old messages',async()=>{assert.strictEqual(await ctx.memorySourceJump(button),true); assert(ctx.shown&&ctx.scrolled); assert(ctx.__searchUnfold.has('m1')); assert(ctx.renderOpts.all&&ctx.renderOpts.noAnim&&ctx.renderOpts.force);});
  ctx.hist=[]; ctx.shown=false;
  await tAsync('missing source gives honest toast',async()=>{assert.strictEqual(await ctx.memorySourceJump(button),false); assert(messages.pop().includes('原文已不在当前历史')); assert(!ctx.shown);});
  ctx.hist=[{...m,content:'已修改'}];
  await tAsync('edited source gives honest toast',async()=>{assert.strictEqual(await ctx.memorySourceJump(button),false); assert(messages.pop().includes('原文已修改'));});
  ctx.hist=[m]; vm.runInContext('CHAT.runId="other"',ctx);
  await tAsync('cross session rejected even for same message id',async()=>{assert.strictEqual(await ctx.memorySourceJump(button),false); assert(messages.pop().includes('当前会话'));});
  vm.runInContext('CHAT={mode:"traverse",runId:"book",travId:"旅人"}',ctx);
  t('traverse scope matches only its history',()=>{assert(ctx.memorySourceScopeMatches('trav','旅人')); assert(!ctx.memorySourceScopeMatches('book','甲'));});
  vm.runInContext('CHAT={mode:"group",runId:"r",members:["乙","甲"]}',ctx);
  t('group scope includes sorted full membership',()=>{assert(ctx.memorySourceScopeMatches('group:r|%E4%B9%99|%E7%94%B2','甲')); assert(!ctx.memorySourceScopeMatches('group:r|%E7%94%B2','甲'));});
  console.log(`memoa2: ${pass} pass, ${fail} fail`); process.exitCode=fail?1:0;
})();
async function tAsync(name,fn){try{await fn();pass++;console.log('ok - '+name);}catch(e){fail++;console.log('FAIL - '+name+': '+e.message);}}
