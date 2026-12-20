const fs = require('fs'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync('www/js/app_group.js', 'utf8');
function context(value, hostAvailable = true){
  const store = new Map();
  if(value !== undefined) store.set('nd_group_host_r_A_B', value);
  let stale = false;
  const ctx = {console, localStorage:{getItem:k=>store.get(k) ?? null, setItem:(k,v)=>store.set(k,String(v))},
    CHAT:{runId:'r', members:['B','A'], hostEnabled:true}, window:null,
    RP_LAZY:{ensureAllRuns:async()=>{}}, __navToken:()=>0, __navStale:()=>stale,
    exitChat(){}, loadWorldcard(){}, chatHistKey:()=> 'history',
    RP_GROUP:{getOrder:()=> 'natural'}, avatarHTML:()=>'',
    warmFonts:async()=>{stale=true;}, toggleDrawer(){}, showChat(){}, rpToast(){}};
  if(hostAvailable) ctx.RP_GROUP_HOST = {ensure:()=>({scheduler:{phase:'READY'}})};
  ctx.window=ctx; vm.createContext(ctx); vm.runInContext(source,ctx);
  return {ctx,store};
}
(async()=>{
  for(const [saved, expected, available] of [[undefined,true,true],['0',false,true],['1',true,true],[undefined,false,false]]){
    const {ctx}=context(saved,available);
    await ctx.showGroupChat({});
    assert.strictEqual(ctx.CHAT.hostEnabled,expected,`saved=${saved}, host=${available}`);
  }
  const {ctx,store}=context();
  await ctx.showGroupChat({});
  assert.strictEqual(typeof ctx.toggleGroupHostMode,'function','drawer mode switch must be wired');
  ctx.CHAT.forcedSpeaker='A';
  ctx.toggleGroupHostMode();
  assert.strictEqual(ctx.CHAT.hostEnabled,false);
  assert.strictEqual(store.get('nd_group_host_r_A_B'),'0');
  assert.strictEqual(ctx.CHAT.forcedSpeaker,null);
  await ctx.showGroupChat({});
  assert.strictEqual(ctx.CHAT.hostEnabled,false,'re-entry must not force manual mode');
  ctx.toggleGroupHostMode();
  assert.strictEqual(ctx.CHAT.hostEnabled,true);
  assert.strictEqual(store.get('nd_group_host_r_A_B'),'1');
  assert(source.includes('onclick="toggleGroupHostMode()"'),'visible drawer entry');
  const route=fs.readFileSync('www/js/app_plotline.js','utf8');
  assert(route.includes('CHAT.hostEnabled !== false') && /isGroupHost\s*\?\s*await RP\.sendGroupHost/.test(route),'existing dispatch respects selected mode');
  console.log('group_mode: 4 init cases + toggle/re-entry/dispatch pass');
})().catch(e=>{console.error(e);process.exitCode=1;});
