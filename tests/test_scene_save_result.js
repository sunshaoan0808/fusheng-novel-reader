const test=require('node:test');
const assert=require('node:assert/strict');
const fixture=require('./test_scene_manual_binding');

test('failed association remains retryable',async()=>{
  const f=fixture(); const original=f.cold;
  f.open(); await f.gen(); f.reject=true; await f.save();
  assert.equal(f.cold,original);
  assert.ok(!f.closed && !f.notices.some(s=>s.includes('已挂')));
  assert.match(f.notices.join(''),/保存失败.*重试/);
  assert.equal(f.nodes.v_save.style.display,'');
  const ref='ref1'; assert.equal(f.hist[0].scene.img,undefined);
  f.reject=false; await f.save();
  assert.equal(JSON.parse(f.cold).find(x=>x.mid==='m').scene.img,ref);
  assert.deepEqual([f.generated.length,f.stored.length,f.issued.length,f.writes.length],[1,1,1,2]);
  assert.ok(f.closed && f.notices.filter(s=>s.includes('已挂')).length===1);
});
test('auto failure is observable without interrupting chat',async()=>{
  const f=fixture(); f.reject=true;
  assert.equal(f.ctx.autoSceneImgsAfterSend('A',f.hist),undefined);
  await new Promise(setImmediate);
  assert.equal(f.hist[0].scene.__autoPending,undefined);
  assert.equal(f.hist[0].scene.__autoSaveFailed,true);
  assert.equal(JSON.parse(f.cold)[0].scene.img,undefined);
  assert.ok(f.notices.some(s=>s.includes('自动配图保存失败')));
});
