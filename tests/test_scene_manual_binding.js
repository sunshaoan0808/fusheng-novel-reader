const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const read = path => require('node:fs').readFileSync(path, 'utf8');

function fixture() {
  const nodes = {v_prompt:{value:'A'}, v_img:{}, v_gen:{}, v_save:{style:{}}};
  const hist = [{mid:'m', revisionId:'r1', role:'assistant', scene:{place:'桥'}}];
  const f = {hist, nodes, cold:JSON.stringify(hist), writes:[], stored:[], issued:[], notices:[], generated:[]};
  const ctx = vm.createContext({console, CHAT:{mode:'single', runId:'A', name:'甲'},
    chatHistKey:()=>ctx.CHAT.runId, getHist:k=>k==='A'?hist:[], getHistSafe:k=>k==='A'?hist:[],
    saveHist(k,h){ f.writes.push(k); if(!f.reject) f.cold=JSON.stringify(h); return {ok:!f.reject}; },
    getCfg:()=>({}), getRpCfg:()=>({}), renderChat(){}, capChatImgs(){},
    rpToast:s=>f.notices.push(s), esc:String, escH:String,
    document:{body:{appendChild(){}}, createElement:()=>({querySelector:s=>nodes[s.slice(1)], remove(){f.closed=true;}})},
    Image:class {set src(url){this.onload();}}, shrinkImgForStore:async url=>url,
    RP_IMGSTORE:{store:url=>'ref'+f.stored.push(url)}, RP_IMAGEPACK:{issue:item=>f.issued.push(item)}
  });
  ctx.window=ctx;
  vm.runInContext(read('www/rp/sceneimg.js'),ctx);
  ctx.RP_SCENEIMG={...vm.runInContext('RP_SCENEIMG',ctx), buildPrompt:()=> 'A', channelOf:()=>'',
    generate:async (_,__,p)=>{ f.generated.push(p); return 'https://img/'+p; },
    shouldAutoScene:()=>true, autoSceneImage:async args=>{f.args=args; return 'https://img/A';}};
  const src=read('www/js/app_rundata.js');
  vm.runInContext(src.slice(src.indexOf('function __sceneRunId(')),ctx);
  return Object.assign(f,{ctx, open:()=>ctx.sceneImgForm(0), gen:()=>nodes.v_gen.onclick(), save:()=>nodes.v_save.onclick()});
}
module.exports=fixture;

if(require.main===module){
  for(const change of ['replace','revise']) test(change+' during compression',async()=>{
    const f=fixture(); f.open(); await f.gen();
    f.ctx.shrinkImgForStore=async url=>{
      if(change==='replace') f.hist[0]={mid:'other',revisionId:'r1',scene:{}};
      else f.hist[0].revisionId='r2';
      return url;
    };
    await f.save();
    assert.deepEqual([f.hist[0].scene.img,f.stored.length,f.issued.length,f.writes.length],[undefined,0,0,0]);
  });
  test('prompt follows generation',async()=>{
    const f=fixture(); f.open(); await f.gen(); f.nodes.v_prompt.value='B'; await f.save();
    assert.deepEqual([f.hist[0].scene.imgPrompt,f.issued[0].prompt],['A','A']);
  });
  test('moved original',async()=>{
    const f=fixture(); f.open(); await f.gen(); f.hist.unshift({mid:'new',scene:{}}); await f.save();
    assert.equal(f.hist[0].scene.img,undefined);
    assert.equal(f.hist[1].scene.boundRevisionId,'r1');
    assert.equal(f.hist[1].scene.img,'ref1');
  });
  test('later request wins',async()=>{
    const f=fixture(); f.open(); let release;
    f.ctx.RP_SCENEIMG.generate=()=>new Promise(resolve=>{release=resolve;});
    const old=f.gen(); const finish=release;
    f.nodes.v_prompt.value='B'; const next=f.gen(); release('https://img/B'); await next;
    finish('https://img/A'); await old; await f.save();
    assert.deepEqual(f.stored,['https://img/B']);
  });
}
