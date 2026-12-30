const {setup,assert}=require('./test_fix8a_storage');const {page}=require('./test_fix8a_ui');
(async()=>{for(const mode of ['quota','conflict']){
 const {E,store}=setup();E.start(1000);await E.answer('4',1001);const entry=E.wrongbook(1002).entries[0];const retry=E.retryWrongEntry(entry.id,1003).retry;
 const set=store.setItem,key=E.KEY_PREFIX+E.currentLesson().id;
 store.setItem=()=>{throw Error('quota');};
 if(mode==='conflict'){E.pause(1004);store.setItem=set;const disk=JSON.parse(store.getItem(key));disk.external=true;set(key,JSON.stringify(disk));}
 const r=await E.submitWrongRetry(retry.lessonId,retry.id,'0',1005,{attemptId:'retrytest'});
 assert.equal(r.ok,false);assert(r.error);assert(!/原答已保存/.test(r.feedback||''));assert.equal(!!r.conflict,mode==='conflict');
 console.log('PASS retry '+mode);
}
{
 const {ctx:c,E}=page();E.start(1000);const card=E.addManualCard({front:'front',back:'back',standard:'标准'},1001).card;
 const store=c.localStorage,set=store.setItem,key=E.KEY_PREFIX+E.currentLesson().id;store.setItem=()=>{throw Error('quota');};E.pause(1002);store.setItem=set;let raw=JSON.parse(store.getItem(key));raw.external=true;set(key,JSON.stringify(raw));
 const r=await E.answerReviewCard(E.currentLesson().id,card.id,'标准',1003,{attemptId:'objective'});assert.equal(r.ok,false);assert(r.error);console.log('PASS objective save failure');
}
{
 const {ctx:c,E}=page();E.start(1000);c.openStudy('settings',{courseId:E.currentLesson().id});c.studyRouteCrewPick('sparring','ghost|甲');c.openStudy('courses');assert.equal(c.STUDY_NAV.crewDraft,null);c.openStudy('settings',{courseId:E.currentLesson().id});c.studyRouteCrewSave();assert(!E.load().crew);console.log('PASS abandoned crew draft');
}
})().catch(e=>{console.error(e);process.exitCode=1;});
