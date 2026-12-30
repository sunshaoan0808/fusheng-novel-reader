const {setup,assert}=require('./test_fix8a_storage');
(async()=>{for(const raw of ['{bad','{"entries":{}}']){
 const {E,store}=setup();const s=E.start(1000);s.completedAt=2000;s.phase='done';s.diary={completedAt:2000,at:2000,status:'pending',entryId:'',source:''};E.save(s);
 store.setItem(E.DIARY_KEY,raw);await E.queueDiary(s.lessonId,2000);
 assert.equal(store.getItem(E.DIARY_KEY),raw,'shared diary must remain unchanged');
 assert(Array.from({length:store.length},(_,i)=>store.key(i)).some(k=>/corrupt/.test(k)),'corrupt backup');
}console.log('fix8a diary preservation PASS');})().catch(e=>{console.error(e);process.exitCode=1;});
