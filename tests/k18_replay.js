// node tests/k18_replay.js [--degraded] > metrics.json
'use strict';
const fs = require('fs'), vm = require('vm'), assert = require('assert/strict');
const gold = require('./fixtures/k18.json');
const day = 86400000;
function sandbox() {
  const memory = new Map();
  let now = 1700000000000;
  const ctx = vm.createContext({Date:class extends Date {static now(){return now;}},
    advance:ms=>{now+=ms;}, console:{warn(...args){throw Error(args.join(' '));}},
    localStorage:{getItem:k=>memory.get(k) ?? null, setItem:(k,v)=>memory.set(k,String(v))}});
  for (const name of ['calibration','narrative_ledger','relation_state','relation_attribution',
    'relation_updater','relation_wire','director','ending_anchor','ending_judge']) {
    vm.runInContext(fs.readFileSync(`${__dirname}/../www/rp/${name}.js`,'utf8'),ctx,{filename:name});
  }
  return ctx;
}
function macro(rows, labels) {
  return labels.reduce((sum,label)=>{
    const tp = rows.filter(([y,p])=>y===label && p===label).length;
    const support = rows.filter(([y])=>y===label).length;
    assert(support>0);
    return sum + 2*tp/(support + rows.filter(([,p])=>p===label).length);
  },0)/labels.length;
}
async function verdicts(c) {
  const D=c.RP_DIRECTOR, J=c.RP_ENDING_JUDGE, director=[], anchor=[];
  J.clearCache();
  for(const [goal,content,status,evidence,supported,label] of gold.director){
    const responses=[{status,evidence},{status,evidence,supported}];
    D._complete=async()=>JSON.stringify(responses.shift());
    const r=await D.judgeNode({id:'n1',goal},[{role:'user',content}],{cfg:{base:'offline',key:'stub'}});
    assert(!r.error, r.reason);
    const prediction=({diverged:'deviated',not_achieved:'not_yet'})[r.status] || r.status;
    director.push([label,prediction,r.reason]); // abstentions remain misses
  }
  for(const [text,transcript,evidence,contextValid,confirmed,label] of gold.anchor){
    const findings=[{conditionIndex:0,evidence,contextValid,supported:true}];
    const conditions={hardAll:[{type:'node',nodeId:'n1'}],soft:[{type:'text',text}]};
    const r=await J.judgeNear([{id:'a',conditions}],{completedNodeIds:['n1']},transcript,{
      judge:async()=>({findings}),confirm:async()=>({confirmed,findings})});
    assert(['confirmed','confirmation-disagreed','evidence-rejected'].includes(r.reason),r.reason);
    anchor.push([label,r.status==='qualified',r.reason]);
  }
  const negatives=anchor.filter(([y])=>!y), fp=negatives.filter(([,p])=>p).length;
  return {directorF1:macro(director,['achieved','not_yet','deviated']),anchorF1:macro(anchor,[true,false]),
    anchorFpr:fp/negatives.length, falsePositives:fp, missed:anchor.filter(([y,p])=>y&&!p).length,director,anchor};
}
function relations(c) {
  const W=c.RP_RELATION_WIRE, R=c.RP_RELATION_STATE, U=c.RP_RELATION_UPDATER;
  const store=R.createStore(), name='甲';
  const m={changes:0,traced:0,idempotencyViolations:0,offlineAdvances:0,stageErrors:0,unjustified:0,
    bandErrors:0,repairs:0,turns:0,runs:gold.runs,seed:gold.seed};
  let seed=gold.seed;
  function exercise(run, action, origins, offline=false) {
    const load=()=>store.load(run,name), before=load();
    action();
    const after=load(), events=after.events.slice(before.events.length);
    action();
    if(JSON.stringify(load())!==JSON.stringify(after)) m.idempotencyViolations++;
    if(offline && after.story_clock!==before.story_clock) m.offlineAdvances++;
    const a=before.relations[name], b=after.relations[name];
    const stage=r=>U.stageIndex(r.relation_base,U.defaults);
    if(JSON.stringify(a.stage)!==JSON.stringify(b.stage) || Math.abs(stage(a)-stage(b))>1) m.stageErrors++;
    if(JSON.stringify(a)!==JSON.stringify(b)) {
      m.changes++;
      const writes=events.filter(e=>e.changes?.length);
      if(writes.length && writes.every(e=>origins.includes(e.source.event_id)) &&
        JSON.stringify(R.replay(before,events).relations)===JSON.stringify(after.relations)) m.traced++;
    }
    return {a,b,events,after};
  }
  for(let i=0;i<gold.runs;i++) {
    const run='run'+i, history=[];
    store.save(run,name,R.migrate({data:{甲:85}}));
    W.touch(run,name);
    for(let turn=0;turn<gold.turns;turn++) {
      if(turn===10) {
        const [days,band]=gold.absence[i%gold.absence.length], from=c.Date.now();
        c.advance(days*day);
        const {after}=exercise(run,()=>W.enter(run,name,history),['return:'+from],true);
        if((after.absence_ledger.at(-1)?.band || 'none')!==band) m.bandErrors++;
      }
      seed=(Math.imul(1664525,seed)+1013904223)>>>0;
      const index=turn<gold.speech.length ? turn : 2+seed%(gold.speech.length-2);
      const [user,reply,expected]=gold.speech[index], mid=`${run}:${turn}`;
      c.advance(1000);
      history.push({mid:'u'+mid,role:'user',content:user},{mid,role:'assistant',content:reply});
      const {a,b,events,after}=exercise(run,()=>W.turn(run,name,history),['chat:'+mid,'speech:chat:'+mid]);
      assert.equal(after.story_clock,turn+1);
      const row=events.flatMap(e=>e.impact_event||[]).find(r=>r.attribution)?.attribution;
      if(expected==='neutral') {
        if(row || b.relation_base<a.relation_base || b.guard>a.guard || b.resentment>a.resentment || b.mood<Math.min(a.mood,0)) m.unjustified++;
      } else if(expected==='repair') {
        assert.equal(row?.repair_status,'recorded');
        assert(events.some(e=>e.source.repair_type==='boundary'));
        m.repairs++;
      } else assert.equal(row?.category,expected);
      m.turns++;
    }
  }
  return {...m,traceRate:m.traced/m.changes};
}
async function replay(c) {
  const C=c.RP_CALIBRATION;
  const metrics={...C.current,...await verdicts(c),...relations(c)};
  return {...metrics,gate:C.gate(metrics)};
}
function passes(m) {
  return m.directorF1>=.85 && m.anchorF1>=.85 && m.anchorFpr<=.05 && m.traceRate===1 &&
    !m.bandErrors && !m.offlineAdvances && !m.idempotencyViolations && !m.stageErrors && !m.unjustified;
}
async function experiment() {
  const c=sandbox(), C=c.RP_CALIBRATION;
  const baseline=await replay(c);
  C.configure(gold.degraded);
  const degraded=await replay(c);
  C.reset();
  return {baseline,degraded,rollback:await replay(c)};
}
module.exports={sandbox,experiment,passes,macro};
if(require.main===module) experiment().then(data=>{
  console.log(JSON.stringify(data,null,2));
  if(!passes(process.argv.includes('--degraded')?data.degraded:data.baseline)) process.exitCode=1;
}).catch(e=>{console.error(e); process.exitCode=1;});
