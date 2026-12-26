const test=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const source=require('node:fs').readFileSync(require.resolve('../www/js/app_shelf.js'),'utf8');
for(const id of ['qinganlu','honglou_full','shuihu_full']) test(`剧情线入口 ${id}`,async()=>{
  const view={}, cards=[id];
  let opened;
  const RP_SIMULATOR={open:(...args)=>opened=args};
  const ctx={RUN:{run_id:id},view,RP_SIMULATOR,skeletonHTML:()=>'',_dagCache:{[id]:{nodes:[{}]}},
    window:{scrollTo(){},RP_SIMULATOR,__DATA__:{rp_cards:{[id]:cards}}},loadWorldcard:async key=>({directorDefinitions:[key]})};
  vm.runInNewContext(source.slice(source.indexOf('async function openStorySimulator'),source.indexOf('function loadEventCal')),ctx);
  ctx.showStoryline();
  assert.equal(view.innerHTML.includes('单变量模拟器'),id!=='shuihu_full');
  if(id!=='shuihu_full'){
    await ctx.openStorySimulator({isConnected:true});
    assert.deepEqual(opened,[id,cards]);
  }
});
