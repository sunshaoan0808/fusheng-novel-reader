/* audit8B-02: 真 showChars + filterChars，假时钟复现迟到任务跨页写入。 */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const src = fs.readFileSync('www/js/app_shelf.js', 'utf8');
const show = src.slice(src.indexOf('function showChars(){'), src.indexOf('/* B8 群聊成员来源'));
const filter = src.slice(src.indexOf('function debounce('), src.indexOf('window.openChar ='));
function fixture(){
  let next = 0, timers = new Map(), nodes = {};
  const ctx = {
    window:{}, console, RUN:{profiles:[{name:'甲'},{name:'乙'}]}, icon:()=>'',
    charList:items=>items.map(p=>p.name).join(','), $:id=>nodes[id] || null,
    setTimeout:fn=>{timers.set(++next, fn); return next;}, clearTimeout:id=>timers.delete(id),
    view:{set innerHTML(_html){nodes = {'#q':{value:''}, '#clist':{innerHTML:ctx.charList(ctx.RUN.profiles)}};}},
  };
  vm.createContext(ctx); vm.runInContext(show + filter, ctx);
  const draw = ()=>vm.runInContext('showChars()', ctx);
  const input = kw=>{nodes['#q'].value=kw; ctx.window.filterChars(kw);};
  const flush = ()=>{const todo=[...timers.values()]; timers.clear(); todo.forEach(fn=>fn());};
  draw();
  return {ctx, draw, input, flush, node:id=>nodes[id], leave:()=>{nodes={};}};
}
let pass=0, fail=0;
function test(name, fn){try{fn(); pass++;}catch(e){fail++;console.log('FAIL:', name, e.message);}}
test('同 RUN 重建后空输入与全量列表不被旧关键字覆盖', ()=>{
  const f=fixture(); f.input('甲'); f.draw(); f.flush();
  assert.strictEqual(f.node('#q').value, ''); assert.strictEqual(f.node('#clist').innerHTML, '甲,乙');
});
test('换 RUN 且重建列表不受旧任务影响', ()=>{
  const f=fixture(); f.input('甲'); f.ctx.RUN={profiles:[{name:'丙'}]}; f.draw(); f.flush();
  assert.strictEqual(f.node('#clist').innerHTML, '丙');
});
test('节点未换但 RUN 已换也不得写入', ()=>{
  const f=fixture(); f.input('甲'); f.ctx.RUN={profiles:[{name:'丙'}]}; f.flush();
  assert.strictEqual(f.node('#clist').innerHTML, '甲,乙');
});
test('离页无节点不抛异常、不写旧节点', ()=>{
  const f=fixture(), old=f.node('#clist'); f.input('甲'); f.leave(); f.flush();
  assert.strictEqual(old.innerHTML, '甲,乙');
});
test('同页连续输入仅最新关键字生效', ()=>{
  const f=fixture(); f.input('甲'); f.input('乙'); f.flush();
  assert.strictEqual(f.node('#clist').innerHTML, '乙');
});
test('输入值被直接清空时旧任务失效', ()=>{
  const f=fixture(); f.input('甲'); f.node('#q').value=''; f.flush();
  assert.strictEqual(f.node('#clist').innerHTML, '甲,乙');
});
test('正常单次输入与清空均过滤正确', ()=>{
  const f=fixture(); f.input('甲'); f.flush(); assert.strictEqual(f.node('#clist').innerHTML,'甲');
  f.input(''); f.flush(); assert.strictEqual(f.node('#clist').innerHTML,'甲,乙');
});
console.log(`filterchars: ${pass} pass, ${fail} fail`); process.exit(fail ? 1 : 0);
