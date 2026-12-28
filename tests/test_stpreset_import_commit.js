const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const read = file => require('fs').readFileSync(__dirname + '/../www/' + file, 'utf8');
const entry = read('app.js').match(/^window\.importStPromptPreset = .*?^};/ms)[0];
const source = JSON.stringify({prompts:[{name:'x',content:'X'}]});

function setup(fail) {
  const state = {fail, cfg:{stPreset:'old'}, binds:[], messages:[], writes:0};
  const store = new Map();
  const ctx = vm.createContext({
    localStorage:{
      getItem:k => store.get(k) || null,
      setItem(k,v){
        if(state.fail === 'list') throw Error('quota');
        if(state.fail === 'discard') return;
        state.writes++;
        store.set(k,v);
      }
    },
    readFileLimited:async f => f.text,
    getRpCfg:() => state.cfg,
    saveRpCfg(c){
      state.binds.push(c.stPreset);
      if(state.fail === 'throw') throw Error('quota');
      if(state.fail !== 'cfg') state.cfg = c;
    },
    renderStPresetSel(){}, rpToast:m => state.messages.push(m)
  });
  ctx.window = ctx;
  vm.runInContext(read('rp/preset.js'),ctx);
  vm.runInContext(entry,ctx);
  state.api = ctx.RP_PRESET;
  state.run = async (text=source) => {
    ctx.importStPromptPreset({files:[{name:'x.json',text}]});
    await new Promise(resolve => setImmediate(resolve));
  };
  return state;
}

test('save returns false on quota', () => {
  const {api} = setup('list');
  assert.equal(api.save(api.parseFile(source,'x').preset),false);
});
for(const fail of ['list','discard']) test(fail + ': no orphan binding', async () => {
  const s = setup(fail);
  await s.run();
  assert.deepEqual([s.binds.length,s.cfg.stPreset === 'old',s.messages.some(m=>/^已导入/.test(m))],[0,true,false]);
  assert.match(s.messages.at(-1),/失败/);
});
test('bind once to readable preset', async () => {
  const s = setup();
  await s.run();
  assert.deepEqual(s.binds,[s.cfg.stPreset]);
  assert.equal(s.api.get(s.cfg.stPreset).prompts[0].content,'X');
  assert.match(s.messages.at(-1),/^已导入/);
});
for(const fail of ['cfg','throw']) test(fail + ': saved but not enabled', async () => {
  const s = setup(fail);
  await s.run();
  assert.ok(s.api.get(s.binds[0]));
  assert.match(s.messages.at(-1),/已保存.*未启用/);
  assert.equal(s.cfg.stPreset,'old');
  assert.ok(!s.messages.some(m=>/^已导入/.test(m)));
});
test('retry only binds existing entry', async () => {
  const s = setup('cfg');
  await s.run();
  s.fail = null;
  await s.run();
  assert.equal(s.writes,1);
  assert.equal(s.cfg.stPreset,s.binds[0]);
  assert.equal(s.binds.length,2);
});
