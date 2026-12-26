const test = require('node:test');
const assert = require('node:assert/strict');
global.window={__DATA__:{runs:{},rp_cards:{}}};
require('../www/data/run_honglou_full');
require('../www/data/worldcard_honglou_full');
const book=window.__WORLDCARD_honglou_full.directorDefinitions[0];
const fields=window.__DATA__.rp_cards.honglou_full.find(c=>c.name==='林黛玉').fields;
const run=(opts={})=>require('../www/rp/simulator').run({book,fields,field:'core_traits',seed:73,...opts});
test('real canon, single token, deterministic independent branches',async()=>{
  const before=JSON.stringify([fields,book]);
  for(const field of ['core_traits','temperament_type','values']){
    const t=await run({field});
    assert.deepEqual(t,await run({field}));
    const [a,b]=t.inputs;
    assert.notEqual(a.initial,b.initial);
    assert.equal(a.fields[field].replace(t.overlay.before,t.overlay.after),b.fields[field]);
    assert.deepEqual({...b,fields:{...b.fields,[field]:a.fields[field]}},a);
    assert.equal(t.completed,2038);
    assert.equal(t.cost.llmCalls,0);
    assert.ok(t.points.some(p=>p.diff && p.variant.rules.length && p.evidence.length));
  }
  assert.equal(JSON.stringify([fields,book]),before);
  await assert.rejects(run({field:'moral_bottom_line'}));
  await assert.rejects(run({field:['core_traits','values']}));
});
test('earlier clarification changes later mutual trust, not just the count',async()=>{
  const t=await run();
  const p=t.points.find(x=>x.id==='event-e504');
  assert.ok(p.variant.before.unresolved<p.baseline.before.unresolved);
  assert.ok(p.variant.after.trust>p.baseline.after.trust);
  assert.ok(p.variant.rules.includes('知己回应'));
});
test('gates, compression, forced points, anchor and honest null result',async()=>{
  const nodes=[{id:'x',execution:'background'}, {id:'y',execution:'background',dependsOn:['x'],relationship:true},
    {...book.nodes[343],actorIds:[]},{...book.nodes[394],conditions:[false],dependsOn:[]},
    {...book.nodes[457],dependsOn:['missing'],conditions:[]}];
  const t=await run({book:{nodes,anchors:[{id:'a',conditions:{hardAll:[{type:'node',nodeId:'y'}]}}]}});
  assert.equal(t.completed,2); assert.equal(t.compressed,1);
  assert.equal(t.points[0].baseline.anchors[0].hard.progress,1);
  const saved=JSON.stringify(t);
  assert.match(require('../www/rp/simulator').summary(t),/未穿透/);
  assert.equal(JSON.stringify(t),saved);
});
test('paired director batches, retries and untrusted votes cannot change state',async()=>{
  let calls=0;
  const t=await run({model:'mock',director:async rows=>{
    if(++calls===1) throw Error('offline');
    return rows.map(r=>({id:r.id,baseline:r.baseline,variant:r.variant}));
  }});
  assert.equal(calls,7);assert.equal(t.cost.retries,1);assert.ok(t.cost.tokens>0);
  assert.equal(t.batches.length,6);assert.ok(t.batches.every(b=>b.accepted));
  const bad=await run({director:async()=>[{id:'fake'}]});
  assert.deepEqual(bad.points,t.points);
  assert.equal(t.points.length,12);
  for(const p of t.points) assert.ok(p.baseline.before && p.variant.after && p.variant.candidates.length && p.variant.source && p.evidence.length);
});
