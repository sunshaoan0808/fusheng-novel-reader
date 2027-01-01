const {setup,assert}=require('./test_fix8a_storage');
const {page}=require('./test_fix8a_ui');
const cases={};
function fixture(){const x=setup();x.E.start(1000);x.L=x.E.currentLesson();return x;}
function conflict(x){const {E,store,L}=x,set=store.setItem;store.setItem=()=>{throw Error('quota');};E.pause(1002);store.setItem=set;const key=E.KEY_PREFIX+L.id,d=JSON.parse(store.getItem(key));d.external=true;set(key,JSON.stringify(d));}
cases['9']=()=>{const {E,L}=fixture();E.addManualCard({front:'光合作用',back:'答案'},1001);const b=E.addManualCard({front:'光反应',back:'答案'},1002).card;const r=E.updateManualCard(L.id,b.id,{front:'光 合\n作用'},1003);assert(r.card.suspended);assert(r.card.quality.reasons.includes('duplicate'));};
cases['10']=()=>{const {E,L}=fixture(),s=E.load(),kp=L.kps[0],base='rev_'+L.id+'_'+kp.id+'_';s.reviews=[{id:base+'2',kpId:kp.id,status:'graduated',kpVersion:1}];s.kpVersion=2;E.save(s);const card=E.ensureReviewCard(s,L,kp,2000);assert.notEqual(card.id,base+'2');E.save(s);E.removeCard(L.id,card.id);assert(E.load().reviews.some(r=>r.id===base+'2'));};
cases['6']=async()=>{const {E,L}=fixture();const c=E.addManualCard({front:'题',back:'答',standard:'标准'},1001).card;E.gradeReview(L.id,c.id,'forgot',2000);let s=E.load();s.reviews[0].due=2001;E.save(s);await E.answerReviewCard(L.id,c.id,'标准',2002,{attemptId:'signal'}); // no model leaves unjudged; exercise public scheduler directly
s=E.load();E.applyReviewSchedule(s.reviews[0],'correct',3000);assert.equal(s.reviews[0].lastGrade,undefined);E.applyReviewSchedule(s.reviews[0],'remember',4000);assert.equal(s.reviews[0].lastResult,undefined);};
(async()=>{let failed=0;for(const n of process.argv.slice(2).length?process.argv.slice(2):Object.keys(cases)){try{await cases[n]();console.log('PASS audit13a-'+n);}catch(e){failed++;console.error('FAIL audit13a-'+n,e.stack);}}if(failed)process.exitCode=1;})();
