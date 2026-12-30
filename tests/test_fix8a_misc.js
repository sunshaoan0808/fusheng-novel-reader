const {setup,assert}=require('./test_fix8a_storage');
let failures=0;function t(n,f){try{f();console.log('PASS',n);}catch(e){failures++;console.error('FAIL',n,e.message);}}
t('crew must not start',()=>{const {E}=setup();const r=E.setCrew({});assert.equal(r.ok,false);assert.equal(E.load(),null);});
t('suspended counts',()=>{const {E}=setup();const s=E.start(1000);s.reviews=[{id:'r',kpId:'kp1',status:'pending',due:1000,suspended:true}];E.save(s);assert.equal(E.reviewCount(2000,E.load()),0);assert.equal(E.nextReview(2000,E.load()),null);});
t('pause quota must fail',()=>{const {E,store}=setup();E.start(1000);store.setItem=()=>{throw Error('quota');};assert.equal(E.pause(2000).ok,false);});
if(failures)process.exitCode=1;
