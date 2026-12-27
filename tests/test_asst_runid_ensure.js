const assert = require('node:assert/strict'), fs = require('node:fs'), vm = require('node:vm');
const cfg = {key:'test'}, A = {runId:'A'}, run = {
  novel:'乙书', characters:['乙','丙'], outline_md:'# 大纲标记',
  worldbook:[{title:'世界书标记'}], relations:[{source_character:'乙', target_character:'丙', relationship_summary:'关系标记'}],
  arcs:[{character:'乙',arc_start:'弧光标记'}],
};
function boot(){
  const calls=[], kv=new Map(), stages=[{id:'s',title:'幕标记',description:'梗概标记',resumable:true,plotrunId:'p'}];
  const c={console, CHAT:{}, setTimeout, clearTimeout,
    __DATA__:{index:[{run_id:'A'},{run_id:'B'}],runs:{A:{novel:'甲书',characters:['甲']}}},
    localStorage:{getItem:k=>kv.get(k)??null,setItem:(k,v)=>kv.set(k,v),removeItem:k=>kv.delete(k)},
    RP:{findCard:(r,n)=>r==='B'&&c.__DATA__.runs.B&&n==='乙' ? {name:n,fields:{core_identity:'角色标记',appearance_feature:'短发'}} : null},
    getWorldcard:r=>c.__DATA__.runs[r]&&{directorDefinitions:[{stages}]},
    RP_PLOTRUN:{listStages:r=>c.__DATA__.runs[r]?stages:[],load:()=>({runId:'B', stageId:'s',currentNodeId:'n'}),nodeById:()=>({title:'节点标记'}),progress:()=>({done:0,total:1})},
    RP_SCENEIMG:{generate:async()=> 'https://example.test/portrait.png'},
    Image:class {set src(_url){this.onload();}},
    RP_LAZY:{ensureGroup:async()=>{},ensureRun:async r=>{if(c.__DATA__.runs[r]) return; calls.push(r); await Promise.resolve(); c.__DATA__.runs[r]={...run};},
      ensureRunFs:async (r,f)=>{calls.push(`${r}:${f}`); c.__DATA__.runs[r][f]=[{hook:'伏笔标记'}];}},
  };
  c.window=c; vm.createContext(c);
  for(const name of ['toolreg','commands','tools_ext','assistant']) vm.runInContext(fs.readFileSync(`www/rp/${name}.js`,'utf8'),c);
  return {c,calls,asst:c.ASSISTANT};
}
const llm = async()=> '完成。';
function hooks(...calls){return {callChatEx:async()=>calls.length?{calls:[calls.shift()]}:{text:'完成。'}};}
async function read(asst,name,args,ctx=A){
  await asst.chat('执行检索',cfg,llm,ctx,hooks({name,args}));
  return JSON.stringify(asst.getHistory());
}
(async()=>{
  for(const [name,args,needle] of [
    ['get_character',{name:'乙'},/角色标记/], ['search_worldbook',{},/世界书标记/], ['get_relations',{},/关系标记/],
    ['get_plot_progress',{},/幕标记/], ['get_stage_detail',{stage:1},/梗概标记/], ['get_current_scene',{},/节点标记/],
    ['get_outline',{},/大纲标记/], ['search_foreshadow',{},/伏笔标记/], ['get_arc',{name:'乙'},/弧光标记/],
  ]){
    const {asst,calls}=boot();
    assert.match(await read(asst,name,{runId:'B',...args}),needle,name);
    assert.deepEqual(calls,name==='search_foreshadow'?['B','B:foreshadowing']:['B'],name);
  }
  for(const [name,need,args,needle] of [
    ['group_start',{name:'list_characters',args:{}},{members:['乙','丙']},/已开《乙书》群聊/],
    ['image_portrait',{name:'get_character',args:{name:'无'}},{name:'乙'},/立绘已生成/],
  ]){
    const {asst,calls}=boot();
    const result=await asst.chat('执行操作',cfg,llm,A,hooks(need,{name,args:{runId:'B',...args}}));
    assert.ok(result.pending,name+' '+JSON.stringify(asst.getHistory()));
    assert.deepEqual(calls,[],name+' waits for confirmation');
    assert.match((await asst.execPending(null,llm,A)).text,needle,name);
    assert.deepEqual(calls,['B'],name);
  }
  {
    const {asst,calls}=boot();
    await asst.chat('伏笔',cfg,llm,{runId:'B'},hooks());
    assert.deepEqual(calls,['B','B:foreshadowing']);
    assert.match(JSON.stringify(asst.getHistory()),/伏笔标记/);
  }
  {
    const {asst,c,calls}=boot();
    assert.match(await read(asst,'get_outline',{runId:'custom'}),/没有这本书的数据/);
    assert.match(await read(asst,'get_outline',{runId:'imported'}),/没有这本书的数据/);
    assert.deepEqual(calls,[]);
    c.RP_LAZY.ensureRun=async()=>{throw new Error('模拟加载失败');};
    assert.match(await read(asst,'get_outline',{runId:'B'}),/模拟加载失败/);
  }
  console.log('asst_runid_ensure: 9 read + 2 confirmed write + prefetch/non-distilled/error pass');
})().catch(e=>{console.error(e);process.exitCode=1;});
