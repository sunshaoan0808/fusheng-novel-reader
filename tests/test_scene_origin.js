const test=require('node:test');
const assert=require('node:assert/strict');
const fixture=require('./test_scene_manual_binding');

for(const mode of ['same','switch','group']) test(mode,async()=>{
  const f=fixture();
  const {ctx,hist,writes}=f;
  let release;
  ctx.runReady=()=>false;
  ctx.RP_LAZY={ensureRun:()=>new Promise(resolve=>{release=resolve;})};
  ctx.RP_IMGLOOK={loadExcl:k=>k,excludedFor:k=>[k]};
  ctx.portraitCardFor=(run,name)=>({fields:{appearance_feature:run+name}});
  ctx.RP_SCENEIMG.characterAnchor=c=>c.fields.appearance_feature;
  if(mode==='group') Object.assign(ctx.CHAT,{mode:'group',members:['甲']});
  assert.equal(ctx.autoSceneImgsAfterSend('A',hist),undefined);
  assert.equal(hist[0].scene.__autoPending,true);
  if(mode==='switch') Object.assign(ctx.CHAT,{runId:'B',name:'乙'});
  if(mode==='group') ctx.CHAT.members.splice(0,1,'乙');
  release(); await new Promise(setImmediate);
  assert.deepEqual(writes,['A']); // 仅提交最终图片，不预写调用方历史
  assert.deepEqual([...f.args.scene.present],['甲']);
  assert.equal(f.args.appearance.甲,'A甲');
  assert.deepEqual([...f.args.exclusions.甲],['A']);
});
test('unknown source',async()=>{
  const f=fixture(); f.ctx.CHAT.runId='B'; f.ctx.autoSceneImgsAfterSend('A',f.hist);
  await new Promise(setImmediate);
  assert.deepEqual(f.writes,[]); assert.equal(f.args,undefined);
});
