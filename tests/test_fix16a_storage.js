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
        s.NDFILE = {SUPPORTED: () => true, getItemSync(){throw Error('FILE_READ_FAIL');}};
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
async function a2(){
  for(const mode of ['read','json','shape','late','legacy']){
    const {s,data,writes,faults,load} = sandbox();
    const run = mode === 'legacy' ? 'imported' : 'book';
    const key = 'nd_lore_'+run;
    const before = mode === 'json' ? '{bad' : mode === 'shape' ? '{}' : '[{"title":"旧条目","content":"不可丢失"}]';
    data.set(key,before); data.set('nd_lorekeeper_count_'+run,'3');
    faults.read = k => k === key && (mode === 'read' || mode === 'legacy');
    load('rp/scope.js'); load('rp/agent_lorekeeper.js');
    let result;
    try{
      result = await s.AGENT_LOREKEEPER.onReply(run,'甲',[],async()=>{
        if(mode === 'late') faults.read = k => k === key;
        return '[{"title":"新条目","content":"新事实"}]';
      },{});
    }catch(e){ result = {added:0}; }
    assert.equal(result.added,0,mode+' must fail closed');
    assert.equal(data.get(key),before);
    assert.equal(writes.filter(k => k.startsWith('nd_lore_')).length,0);
  }
  // Re-read after the model returns, preserving concurrent additions.
  const {s,data,load} = sandbox();
  data.set('nd_lorekeeper_count_book','3'); load('rp/scope.js'); load('rp/agent_lorekeeper.js');
  const r = await s.AGENT_LOREKEEPER.onReply('book','甲',[],async()=>{
    data.set('nd_lore_book','[{"title":"并发","content":"保留"}]');
    return '[{"title":"新条目","content":"新事实"}]';
  },{});
  assert.equal(r.added,1);
  assert.equal(JSON.parse(data.get('nd_lore_book')).length,2);
}
async function a3(){
  const {s,data,faults,load} = sandbox();
  data.set('nd_lorekeeper_count_book','3'); data.set('nd_lore_book','[]');
  faults.write = k => k === 'nd_lore_book';
  load('rp/scope.js'); load('rp/agent_lorekeeper.js');
  const r = await s.AGENT_LOREKEEPER.onReply('book','甲',[],async()=> '[{"title":"新条目","content":"新事实"}]',{});
  assert.equal(r.added,0); assert.equal(r.error,'write_failed');
  assert.equal(data.get('nd_lore_book'),'[]');
  assert.equal(s.AGENT_LOREKEEPER.setLore('book','甲',[]),false);
  faults.write = () => false;
  assert.equal(s.AGENT_LOREKEEPER.setLore('book','甲',[]),true);
  data.set('nd_lorekeeper_count_book','3');
  const ok = await s.AGENT_LOREKEEPER.onReply('book','甲',[],async()=> '[{"title":"新条目","content":"新事实"}]',{});
  assert.equal(ok.added,1); assert.equal(JSON.parse(data.get('nd_lore_book'))[0].title,'新条目');
}
function a4(){
  for(const mode of ['pool','field','read','json','badfield','ok']){
    const {s,data,faults,load} = sandbox();
    const key = 'nd_cardevo_book_甲';
    const original = JSON.stringify([{field:mode === 'badfield' ? '__proto__' : 'core_traits',newVal:'新性格',status:'pending'}]);
    data.set(key,mode === 'json' ? '{bad' : original);
    faults.write = k => mode === 'pool' ? k === key : mode === 'field' && k.startsWith('nd_cardfield_');
    faults.read = k => mode === 'read' && k === key;
    load('rp/agent_cardevo.js');
    const messages = [];
    s.CHAT = {runId:'book',name:'甲'}; s.uiMessage = (...a) => messages.push(a.join(' / '));
    load('js/app_character.js'); s.showCardEvo = () => {};
    s.acceptCardEvo(0);
    const failed = ['pool','read','json','badfield'].includes(mode);
    assert.equal(messages.length > 0, failed, mode+' feedback');
    if(failed) assert.equal(data.get(key),mode === 'json' ? '{bad' : original);
    else assert.equal(JSON.parse(data.get(key))[0].status,'accepted');
    // Execute the real chat consumer, not a hand-written approximation.
    s.runId = 'book'; s.name = '甲'; s.card = {fields:{core_traits:'原性格'}};
    const chat = fs.readFileSync('www/rp/chat.js','utf8');
    const start = chat.indexOf('  /* Card Evolution:');
    const end = chat.indexOf('  /* S-6 按卡温度', start);
    assert.ok(start > 0 && end > start);
    vm.runInContext(chat.slice(start,end),s);
    assert.equal(s.card.fields.core_traits,failed ? '原性格' : '新性格',mode+' prompt');
    assert.equal([...data.keys()].some(k => k.startsWith('nd_cardfield_')),false);
  }
  const {s,data,faults,load} = sandbox(); load('rp/agent_cardevo.js');
  const key = 'nd_cardevo_book_甲';
  data.set(key,'[{"field":"core_traits","newVal":"新性格","status":"pending"}]');
  faults.write = k => k === key;
  assert.equal(s.AGENT_CARDEVO.accept('book','甲',0),null);
  assert.equal(s.AGENT_CARDEVO.reject('book','甲',0),null);
  assert.equal(JSON.parse(data.get(key))[0].status,'pending');
  faults.write = () => false;
  assert.equal(s.AGENT_CARDEVO.reject('book','甲',0).status,'rejected');
}
function bundled(){
  const text = fs.readFileSync('www/startup.js','utf8');
  for(const file of ['rp/agent_lorekeeper.js','rp/agent_cardevo.js']){
    const marker = '/* STARTUP: '+file+' */\n';
    const start = text.indexOf(marker) + marker.length;
    const end = text.indexOf('\n;\n\n/* STARTUP:',start);
    assert.ok(start >= marker.length && end > start);
    assert.equal(text.slice(start,end).trim(),fs.readFileSync('www/'+file,'utf8').trim(),file+' startup parity');
  }
}
const cases = {a1,a2,a3,a4,bundled};
(async()=>{for(const name of process.argv.slice(2).length ? process.argv.slice(2) : Object.keys(cases)){
  await cases[name](); console.log('PASS '+name);
}})().catch(e=>{console.error(e);process.exitCode=1;});
