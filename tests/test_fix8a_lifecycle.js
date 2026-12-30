const {setup,assert}=require('./test_fix8a_storage');
for(const raw of ['', '{bad','null']){
 const {E,store}=setup();E.start(1000);const key=E.KEY_PREFIX+E.currentLesson().id;
 store.setItem(key,raw);assert.equal(E.resume(1001),null,'corrupt progress must not auto-start');assert.equal(store.getItem(key),raw);
}
{
 const {E,store}=setup();E.start(1000);const key=E.KEY_PREFIX+E.currentLesson().id, old=store.getItem(key), get=store.getItem;
 store.getItem=k=>{if(k===key)throw Error('SecurityError');return get(k);};
 assert.equal(E.resume(1001),null,'read failure must not return cached/fresh session');assert.equal(E.start(1002),null);
 store.getItem=get;assert.equal(store.getItem(key),old);
}
for(const action of ['start','reset']){
 const {E,store}=setup();E.start(1000);const key=E.KEY_PREFIX+E.currentLesson().id, old=store.getItem(key), set=store.setItem;
 store.setItem=(k,v)=>{if(k!==key)throw Error('archive quota');set(k,v);};
 const r=E[action](1002);assert(r && r.ok===false,action+' must reject archive failure');
 assert.equal(store.getItem(key),old,action+' must preserve old progress');
}
{
 const {E,store}=setup();E.start(1000);const key=E.KEY_PREFIX+E.currentLesson().id;
 store.setItem(key,'{bad');assert.equal(E.reset().ok,false);assert.equal(store.getItem(key),'{bad');
}
{
 const {E,store}=setup();E.start(1000);const key=E.KEY_PREFIX+E.currentLesson().id, old=store.getItem(key);
 store.removeItem=()=>{throw Error('delete denied');};
 assert.equal(E.reset().ok,false);assert.equal(store.getItem(key),old);
}
console.log('fix8a corrupt/read lifecycle PASS');
