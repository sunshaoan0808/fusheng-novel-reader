const {test} = require('node:test');
const assert = require('node:assert/strict');
const sim = require('../www/rp/simulator');
global.window = {__DATA__:{runs:{},rp_cards:{}}};
require('../www/data/run_honglou_full');
require('../www/data/worldcard_honglou_full');
require('../www/data/run_qinganlu');
require('../www/data/worldcard_qinganlu');

for(const [run,actor,key,other] of [
  ['honglou_full','林黛玉','nd_simulator','nd_simulator_qinganlu'],
  ['qinganlu','凌安','nd_simulator_qinganlu','nd_simulator']
]){
  test(`${run}: preserves simulator history on read or write failure, then retries`, async ()=>{
    const data = new Map([[other,'other book history']]), writes = [];
    let fault, dialog;
    global.localStorage = {
      getItem(k){ if(k===key && fault==='read') throw Error('read'); return data.get(k) ?? null; },
      setItem(k,v){ writes.push(k); if(fault==='write') throw Error('write'); data.set(k,v); }
    };
    global.document = {body:{append:el=>{dialog=el;}}, createElement:tag=>({tag,style:{},children:[],
      append(el){this.children.push(el);}, replaceChildren(){this.children=[];}, showModal(){this.open=true;}})};
    const book = window['__WORLDCARD_'+run].directorDefinitions[0];
    const cards = window.__DATA__.rp_cards[run];
    const button = text=>dialog.children.find(el=>el.tag==='button' && el.textContent===text);
    const prepare = ()=>{
      sim.open(book,cards);
      button(actor).onclick();
      dialog.children.find(el=>el.tag==='button' && el.textContent.includes(' → ')).onclick();
      return button('规则快推').onclick;
    };
    await prepare()(); await prepare()();
    const saved = data.get(key);
    assert.equal(JSON.parse(saved).length,2);
    const play = prepare();
    writes.length = 0;
    fault = 'read'; await play();
    const resultVisible = ()=>assert.ok(dialog.children.some(el=>el.tag==='h3' && el.textContent==='原著 / 变体 · 因果对照'));
    const warningVisible = ()=>assert.ok(dialog.children.some(el=>el.textContent.includes('未保存')));
    resultVisible();
    assert.deepEqual(writes,[]);
    assert.equal(data.get(key),saved);
    warningVisible();
    for(const raw of ['[','null','{}']){
      fault = undefined; data.set(key,raw);
      button('重试保存').onclick();
      assert.deepEqual(writes,[]);
      assert.equal(data.get(key),raw);
      warningVisible();
    }
    data.set(key,saved);
    fault = 'write'; button('重试保存').onclick();
    assert.deepEqual(writes,[key]);
    assert.equal(data.get(key),saved); warningVisible();
    fault = undefined; button('重试保存').onclick();
    assert.deepEqual(writes,[key,key]);
    assert.equal(JSON.parse(data.get(key)).length,3);
    assert.equal(data.get(other),'other book history');
    assert.equal(button('重试保存'),undefined);
    resultVisible();
  });
}
