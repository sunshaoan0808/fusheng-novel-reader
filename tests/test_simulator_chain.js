const test=require('node:test');
const assert=require('node:assert/strict');
const sim=require('../www/rp/simulator');
global.window={__DATA__:{runs:{},rp_cards:{}}};
for(const id of ['honglou_full','qinganlu']){
  require('../www/data/run_'+id);
  require('../www/data/worldcard_'+id);
  const book=window['__WORLDCARD_'+id].directorDefinitions[0];
  const fields=window.__DATA__.rp_cards[id].find(c=>c.name===(id==='honglou_full'?'林黛玉':'凌安')).fields;
  for(const field of ['core_traits','temperament_type','values']) test(`chain ${id} ${field}`,async()=>{
    const original=JSON.stringify([book,fields]);
    const t=await sim.run({book,fields,field});
    assert.ok(t.points.some(p=>p.variant.branch?.taken && !p.baseline.branch?.taken));
    const fork=t.points.find(p=>p.variant.branch?.taken && !p.baseline.branch?.taken);
    assert.notEqual(fork.baseline.event,fork.variant.event);
    // 改道不再执行原著口角的未解增量，避免跳过事件却继续结算。
    if(id==='honglou_full'){
      assert.ok(!fork.variant.rules.includes('未澄清分歧'));
      assert.equal(fork.variant.after.unresolved,fork.variant.before.unresolved-1);
    }
    assert.ok(fork.variant.branch.checks.every(c=>Object.hasOwn(c,'actual') && Object.hasOwn(c,'value')));
    assert.ok(t.points.every(p=>p.baseline.reaction?.actor && p.variant.reaction?.actor));
    assert.ok(t.points.some(p=>Object.entries(p.variant.reaction.delta).some(([key,value])=>
      value!==0 && p.variant.after[key]-p.variant.reaction.before[key]===value)));
    assert.ok(t.terminal.baseline.state && t.terminal.variant.state);
    assert.notEqual(t.terminal.baseline.direction,t.terminal.variant.direction);
    assert.match(sim.summary(t),/状态分叉/);
    assert.match(sim.summary(t),/派生判定/);
    assert.deepEqual(t,await sim.run({book,fields,field}));
    assert.equal(t.cost.llmCalls,0);
    assert.equal(JSON.stringify([book,fields]),original);
  });
}
test('terminal evaluates existing hard condition groups against each branch state',async()=>{
  const book=window.__WORLDCARD_honglou_full.directorDefinitions[0];
  const fields=window.__DATA__.rp_cards.honglou_full.find(c=>c.name==='林黛玉').fields;
  const t=await sim.run({book:{...book,anchors:[{id:'state',conditions:{hardAll:[{type:'value',path:'clarity',op:'>=',value:2}],hardNone:[{type:'value',path:'trust',op:'<',value:2}]}}]},fields,field:'values'});
  assert.equal(t.terminal.kind,'原有锚点条件');
  assert.equal(t.terminal.baseline.anchors[0].hard.progress,0);
  assert.equal(t.terminal.variant.anchors[0].hard.progress,1);
});
