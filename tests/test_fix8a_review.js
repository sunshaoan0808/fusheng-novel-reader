const {setup,assert}=require('./test_fix8a_storage');
function dirty(){const x=setup(),{E,store}=x;E.start(1000);const c=E.addManualCard({front:'question',back:'answer'},1001).card;const set=store.setItem;store.setItem=()=>{throw Error('quota');};E.pause(1002);store.setItem=set;const key=E.KEY_PREFIX+E.currentLesson().id;const disk=JSON.parse(store.getItem(key));disk.external=true;store.setItem(key,JSON.stringify(disk));return {...x,c};}
(async()=>{let failures=0;for(const [name,fn] of [
 ['sample',({E})=>E.sampleVerify(E.currentLesson().id,{now:2000})],
 ['grade',({E,c})=>E.gradeReview(E.currentLesson().id,c.id,'remember',2000)],
 ['teach',({E})=>E.submitTeachback(E.currentLesson().id,'这是复述的测试答案，说明交互作用与因素取值有关。',2000,{attemptId:'test'})]
]){try{const x=dirty(),r=await fn(x);assert.equal(r.ok,false);assert(r.error&&r.conflict);console.log('PASS',name);}catch(e){failures++;console.error('FAIL',name,e.message);}}if(failures)process.exitCode=1;})().catch(e=>{console.error(e);process.exitCode=1;});
