const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const src = f => fs.readFileSync(path.join(__dirname, '../www', f), 'utf8');
const app = src('app.js');

for (const scenario of ['shared', 'body read', 'outside recent', 'enumeration', 'index read', 'remove denied', 'sole']) {
  test(`delete traverse: ${scenario}`, async () => {
    const data = new Map(), resets = [], notices = [];
    let badKey;
    const localStorage = {
      get length(){ if(scenario === 'enumeration') throw Error('enumeration'); return data.size; },
      key: i => [...data.keys()][i] ?? null,
      getItem(k){ if(k === badKey){ badKey = undefined; throw Error('read'); } return data.get(k) ?? null; },
      setItem: (k,v) => data.set(k,v),
      removeItem(k){ if(scenario === 'remove denied' && k === 'nd_trav_A') throw Error('remove'); data.delete(k); }
    };
    const put = (id, plotrunId) => localStorage.setItem('nd_trav_' + id, JSON.stringify({id,plotrunId}));
    put('A', 'P');
    const ids = ['A'];
    if(['shared','body read','outside recent'].includes(scenario)) put('B', 'P');
    if(scenario === 'outside recent') for(let i=0;i<19;i++){ put('F'+i, null); ids.push('F'+i); }
    if(['shared','body read'].includes(scenario)) ids.push('B');
    localStorage.setItem('nd_trav_list', JSON.stringify(ids));
    if(scenario === 'body read') badKey = 'nd_trav_B';
    if(scenario === 'index read') badKey = 'nd_trav_list';
    const ctx = vm.createContext({window:{}, localStorage, console:{warn(){}}, uiConfirm:async()=>true,
      showTraverse(){}, RP_WARN:{saveFail:(...args)=>notices.push(args)}, RP_PLOTRUN:{reset:id=>resets.push(id)}});
    vm.runInContext(src('rp/traverse.js'), ctx);
    vm.runInContext(app.slice(app.indexOf('window.travDelSession ='), app.indexOf('window.travMode =')), ctx);
    await ctx.window.travDelSession('A');
    assert.deepEqual(resets, scenario === 'sole' ? ['P'] : []);
    const blocked = ['remove denied','index read'].includes(scenario);
    assert.equal(data.has('nd_trav_A'), blocked);
    if(blocked) assert.equal(data.get('nd_trav_list'), JSON.stringify(ids));
    assert.equal(notices.length, ['body read','enumeration','index read','remove denied'].includes(scenario) ? 1 : 0);
  });
}
