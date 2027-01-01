const assert = require('assert/strict');
const fs = require('fs');
const vm = require('vm');
function sandbox(){
  const data = new Map(), writes = [];
  const faults = {read: () => false, write: () => false};
  const s = {console: {log(){}, warn(){}}, setTimeout: () => 0, clearTimeout(){},
    localStorage: {
      getItem(k){ if(faults.read(k)) throw Error('READ_FAIL'); return data.has(k) ? data.get(k) : null; },
      setItem(k,v){ if(faults.write(k)) throw Error('QUOTA'); writes.push(k); data.set(k,String(v)); },
      removeItem(k){ writes.push(k); data.delete(k); }
    }};
  s.window = s; s.globalThis = s;
  vm.createContext(s);
  const load = p => vm.runInContext(fs.readFileSync('www/'+p,'utf8'),s,{filename:p});
  return {s,data,writes,faults,load};
}
function a1(){
  for(const ctx of [{}, {worldKind:'book',worldId:'book'}]){
    for(const kind of ['copy','file']){
      const {s,data,writes,load} = sandbox();
      const key = 'nd_asst_memory_v1'+(ctx.worldKind ? '::book::book' : '');
      if(kind === 'copy') data.set('nd_idbcopied_'+key,'1');
      else {
        data.set('nd_fileidx_'+key,'1');
        s.NDFILE = {available: () => true, getItemSync(){throw Error('FILE_READ_FAIL');}};
      }
      load('rp/store.js'); load('rp/assistant.js');
      assert.throws(() => s.RP_STORE.getSyncStrict(key));
      assert.throws(() => s.ASSISTANT.memLoad(ctx), /HIST_NOT_WARMED|FILE_READ_FAIL|file unavailable/);
      for(const tool of ['remember','forget_memory']){
        assert.throws(() => s.ASSISTANT._tools[tool].run({text:'新记忆'},ctx));
      }
      assert.equal(writes.length,0,'failed reads must not write');
      s.RP_STORE.cacheSet(key, '["旧记忆"]');
      assert.equal(s.ASSISTANT.memLoad(ctx)[0],'旧记忆');
      s.ASSISTANT._tools.remember.run({text:'新记忆'},ctx);
      assert.deepEqual(JSON.parse(data.get(key)),['旧记忆','新记忆']);
    }
  }
  // Local authoritative copy must continue to outrank an older store cache.
  const {s,data,load} = sandbox(); load('rp/store.js'); load('rp/assistant.js');
  s.RP_STORE.cacheSet('nd_asst_memory_v1','["陈旧"]');
  data.set('nd_asst_memory_v1','["当前"]');
  assert.equal(s.ASSISTANT.memLoad({})[0],'当前');
}
const cases = {a1};
(async()=>{for(const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases)){
  await cases[name](); console.log('PASS '+name);
}})().catch(e=>{console.error(e);process.exitCode=1;});
