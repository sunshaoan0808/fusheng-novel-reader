"use strict";
const assert = require('assert');
const vm = require('vm');
const fs = require('fs');
const makeEnv = require('./lib_toolenv');
const cases = {};
function env(){ return makeEnv({pre:['scope.js','memory.js','agent_relations.js']}); }
function load(E,f){ vm.runInContext(fs.readFileSync(f,'utf8'),E.ctx,{filename:f}); }
const pair={runId:'r1',charName:'甲'};
cases[1]=async()=>{
  for(const raw of ['{bad','{}']){
    const E=env(), R=E.ctx.AGENT_RELATIONS, k='nd_rel_dyn_r1__char__%E7%94%B2';
    E.store[k]=raw;
    const result=R.proposeChange('r1','甲',{a:'C',b:'D',summary:'新关系',evidence:'原文'},{transcript:'原文'});
    assert.equal(result.ok,false,'bad read must reject proposal');
    assert.equal(R.setLock('r1','X','Y',false,'甲'),false);
    assert.equal(E.store[k],raw);
  }
  const E=env(), R=E.ctx.AGENT_RELATIONS;
  E.ctx.localStorage.getItem=()=>{throw Error('SecurityError');};
  assert.equal(R.setLock('r1','X','Y',true,'甲'),false);
  assert.equal(Object.keys(E.store).length,0);
};
(async()=>{ const ids=process.argv.slice(2).length?process.argv.slice(2):Object.keys(cases); for(const id of ids){await cases[id](); console.log('PASS audit9b #'+id);} })().catch(e=>{console.error(e);process.exitCode=1;});
