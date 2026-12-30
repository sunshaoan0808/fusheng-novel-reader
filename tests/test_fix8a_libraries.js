const {setup,assert}=require('./test_fix8a_storage');const fs=require('fs'),vm=require('vm');
let failed=0;
function check(name,fn){try{fn();console.log('PASS',name);}catch(e){failed++;console.error('FAIL',name,e.message);}}
for(const raw of ['{bad','[]']){
 check('exam '+raw,()=>{const {ctx,store}=setup();vm.runInContext(fs.readFileSync('www/rp/study_exam.js','utf8'),ctx);store.setItem('nd_rp_study_exam_v1',raw);const r=ctx.RP_STUDY_EXAM.recordAttempt({lessonId:'x'},{percent:100,passed:true});assert.equal(r.persisted,false);assert.equal(store.getItem('nd_rp_study_exam_v1'),raw);});
 check('plan '+raw,()=>{const {E,store}=setup();store.setItem('nd_study_plan_v1',raw);const r=E.clearPlan();assert.equal(r.ok,false);assert.equal(store.getItem('nd_study_plan_v1'),raw);});
}
check('courses',()=>{const {E,store}=setup();store.setItem('nd_study_courses','{bad');const r=E.importCourse({title:'test',text:'这是测试教材正文，不能覆盖原来的课程库。'});assert.equal(r.ok,false);assert.equal(store.getItem('nd_study_courses'),'{bad');});
if(failed)process.exitCode=1;
