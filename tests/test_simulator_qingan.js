const test=require('node:test');
const assert=require('node:assert/strict');
const sim=require('../www/rp/simulator');
global.window={__DATA__:{runs:{},rp_cards:{}}};
require('../www/data/run_qinganlu');
require('../www/data/worldcard_qinganlu');
const book=window.__WORLDCARD_qinganlu.directorDefinitions[0];
const fields=window.__DATA__.rp_cards.qinganlu.find(c=>c.name==='凌安').fields;
for(const [field,hits] of Object.entries({core_traits:[160,353,415],temperament_type:[436],values:[186,306]})){
  test(`凌安 ${field}`,async()=>{
    const t=await sim.run({book,fields,field});
    assert.equal(t.points.length,10);
    assert.equal(t.cost.llmCalls,0);
    assert.deepEqual(t.inputs[1].fields,{...fields,[field]:fields[field].replace(t.overlay.before,t.overlay.after)});
    assert.deepEqual(t.points.filter(p=>p.baseline.action!==p.variant.action).map(p=>p.id),hits.map(i=>'event-e'+i));
    for(const p of t.points) assert.ok(book.nodes.find(n=>n.id===p.id).actorIds.includes('actor-凌安'));
    assert.equal(t.points.at(-1).diff,hits.length);
    assert.doesNotMatch(sim.summary(t),/宝黛|信任/);
  });
}
