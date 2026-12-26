const assert = require('assert/strict');
const {experiment,sandbox,passes,macro}=require('./k18_replay');
(async()=>{
  const {baseline:b,degraded:d,rollback:r}=await experiment();
  assert.deepEqual(r,b);
  assert(passes(b) && !passes(d));
  assert(d.directorF1<.85 && d.anchorF1<.85 && d.bandErrors>0);
  assert.equal(b.runs,10);
  assert.equal(b.turns,200);
  assert.equal(b.repairs,10);
  assert(b.changes>0);
  assert.equal(macro([[0,1],[1,1]],[0,1]),1/3);
  const C=sandbox().RP_CALIBRATION;
  assert.throws(()=>C.configure({version:'bad',absenceSoftMs:1}));
  assert.equal(C.current,C.defaults);
  const review={location:1,support:.95,highFpr:.049,agreement:.9,repeatAlerts:0};
  function closed(g){assert(!g.autoCard && !g.autoAdvance);}
  closed(b.gate);
  closed(C.gate(b,review));
  closed(C.gate(b,undefined,true));
  closed(C.gate(d,review,true));
  for(const patch of [{directorF1:.849},{anchorF1:.849},{anchorFpr:.051},{traceRate:.99},
    {idempotencyViolations:1},{offlineAdvances:1},{stageErrors:1},{unjustified:1},{anchorFpr:NaN}])
    closed(C.gate({...b,...patch},review,true));
  for(const patch of [{location:.99},{support:.94},{highFpr:.05},{agreement:null},{repeatAlerts:1}])
    closed(C.gate(b,{...review,...patch},true));
  const ok=C.gate({...b,directorF1:.85,anchorF1:.85,anchorFpr:.05},review,true);
  assert(ok.autoCard && ok.autoAdvance);
  console.log('K18 replay, negative control, rollback and release gate passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
