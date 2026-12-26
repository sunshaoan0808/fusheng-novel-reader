const assert = require('node:assert/strict');
const test = require('node:test');
global.RP_ENDING_ANCHOR = require('../www/rp/ending_anchor');
global.RP_ENDING_JUDGE = require('../www/rp/ending_judge');
const E = require('../www/rp/ending_flow');
const mem = new Map();
global.localStorage = {getItem:k=>mem.get(k),setItem:(k,v)=>mem.set(k,v)};
const run = id=>({id,runId:'book',completedNodeIds:['n'],waitRounds:99});
const offer = s=>E.offer(s,{final:true});
test('qualified is not a settlement, even after many rounds',async()=>{
  const s=run('a'); await offer(s); assert.equal(s.ending.status,'qualified'); assert.deepEqual(E.album(),[]);
});
test('no early fallback or false pass on missing node',async()=>{
  const s=run('b'); await E.offer(s,{}); assert.ok(!s.ending);
  s.endingAnchors=[{id:'x',conditions:{hardAll:[{type:'node',id:'missing'}]}}];
  await offer(s); assert.equal(s.ending.direction,'open');
});
test('replay keeps progress',async()=>{
  const s=run('c'); await offer(s); E.choose(s,'continue'); assert.ok(!s.ending); assert.deepEqual(s.completedNodeIds,['n']);
});
test('switch drops current and offers fallback',async()=>{
  const s=run('d'); await offer(s); E.choose(s,'switch'); await offer(s); assert.equal(s.ending.direction,'open');
});
test('no save means no rollback',async()=>{
  const s=run('e'); await offer(s); const before=JSON.stringify(s); assert.equal(E.choose(s,'back'),false); assert.equal(JSON.stringify(s),before);
});
test('confirm once per playthrough, gallery survives fresh run',async()=>{
  for(const id of ['p1','p2']){
    const s=run(id); await offer(s); assert.ok(E.choose(s,'confirm')); assert.equal(s.ending.status,'settled'); assert.ok(!E.choose(s,'confirm'));
  }
  assert.equal(E.album()[0].count,2); assert.equal(E.album()[0].playthrough,'p2'); assert.ok(E.album()[0].time);
});
test('broken facts excluded from prompt and fallback, keep valid ledger and relation',async()=>{
  const s=run('f'); s.branch={active:true,brokenAnchors:[{refId:'bad',label:'旧婚约'}],invalidatedEventIds:['lost']};
  s.narrativeLedger={events:['bad','lost','ok'].map(id=>({status:'achieved',event_id:id,target_id:id,evidence_spans:[{quote:id==='ok'?'渡江':'旧婚约'}]}))};
  await E.offer(s,{final:true,relations:[{name:'甲',favor:60}]}); E.choose(s,'confirm');
  for(const text of [E.prompt(s.ending),E.fallback(s.ending)]){
    assert.doesNotMatch(text,/旧婚约|bad|lost/); assert.match(text,/渡江/); assert.match(text,/甲/);
  }
});
test('only one soft candidate, no implicit approval',async()=>{
  const s=run('g'); let calls=0;
  s.endingAnchors=['a','b'].map(id=>({id,direction:'canon',conditions:{hardAll:[{type:'node',id:'n'}],soft:[{type:'text',text:'渡江'}]}}));
  await E.offer(s,{judge:async()=>{calls++;return {}},transcript:'渡江',roundKey:'g'});
  assert.equal(calls,1); assert.ok(!s.ending);
});
