const assert = require('node:assert/strict');
const vm = require('node:vm');
const test = require('node:test');
const src = file => require('fs').readFileSync(`${__dirname}/../www/${file}.js`, 'utf8');
function env(){
  const data = {}, notices = [];
  const notify = text => notices.push(text);
  const ctx = vm.createContext({data, notices, console, rpToast:notify, rpToastOnce:notify,
    uiConfirm:async()=>true, renderLoreList(){}, esc:String,
    localStorage:{getItem:k=>data[k]??null,setItem:(k,v)=>data[k]=v,removeItem:k=>delete data[k]}});
  ctx.window = ctx;
  ctx.run = code => vm.runInContext(code,ctx);
  ctx.load = (...files)=>files.forEach(file=>ctx.run(src('rp/'+file)));
  ctx.handler = (file,name)=>{
    const code = src(file), start = code.indexOf('window.'+name+' =');
    assert(start>=0);
    ctx.run(code.slice(start,code.indexOf('\n};',start)+3));
  };
  return ctx;
}
function editor(){
  const c = env();
  c.load('scope','lorebook');
  c.run(src('js/app_lore'));
  c.renderLoreList = ()=>{};
  return c;
}
test('2 damaged custom card snapshot blocks delete and create',()=>{
  const c = env(); c.load('cardwriter');
  const w = c.run('RP_WRITER');
  for(const bad of ['{','null','{}']){
    c.data.nd_custom_chars = bad;
    assert.throws(()=>w.delCustom('x'));
    assert.throws(()=>w.quickFinish('new',{fields:{}}));
    assert.equal(c.data.nd_custom_chars,bad);
  }
});
test('1 damaged lore snapshot blocks delete',async()=>{
  const c = editor();
  for(const bad of ['{','{}','null']){
    c.data.nd_lore_r = bad;
    await c.loreDel('r',0);
    assert.equal(c.data.nd_lore_r,bad);
    assert.match(c.notices.pop(),/读取失败/);
  }
});
test('6 inactive gates preserve their settings',()=>{
  const c = editor(), L = c.RP_LOREBOOK;
  const book = L.importST({entries:[{key:['剑'],content:'谱',secondary_keys:['火'],selective:false,probability:0,useProbability:false}]});
  assert.equal(L.match(book,'剑').length,1);
  const out = Object.values(L.exportST(book).entries)[0];
  assert.equal(out.selective,false);
  assert.equal(out.useProbability,false);
  assert.equal(out.probability,0);
  assert.equal(out.keysecondary[0],'火');
});
test('7 embedded book survives card round trip',()=>{
  const c = editor(); c.load('cardimport','cardexport');
  const ci = c.run('RP_CARDIMPORT');
  const card = ci.normalizeTavern({name:'甲',description:'乙',character_book:{name:'书',scan_depth:5,token_budget:800,recursive_scanning:true,
    entries:[{id:0,keys:['剑'],content:'谱',position:'before_char',depth:3,comment:'备注',use_regex:true,extensions:{vendor:1}}]}});
  const data = c.RP_CARDEXPORT.buildTavernCard(card).data;
  const back = ci.normalizeTavern(data), e = back.worldbook[0];
  assert.equal(e.placement,'personality');
  assert.equal(e.placementPosition,'before');
  assert.equal(e.depth,3);
  assert.equal(e.comment,'备注');
  assert.equal(e.extensions.vendor,1);
  assert.equal(e.extensions.use_regex,true);
  assert.equal(data.character_book.entries[0].id,0);
  assert.deepEqual(back.bookMeta,card.bookMeta);
});
test('8 ST placement around core, author and history',()=>{
  const c = editor(); c.load('prompt');
  const worldbook = c.RP_LOREBOOK.importST({entries:['before_char','before_an','after_an',4].map((position,i)=>({constant:true,content:'SLOT'+i,position,depth:1}))});
  const {messages} = c.run('RP_PROMPT').buildMessages({name:'甲',fields:{core_identity:'CORE'},creatorNotes:'AUTHOR'},
    {worldbook,history:[{role:'user',content:'FIRST'},{role:'assistant',content:'LAST'}]}, {maxContext:8192,response:512});
  const text = messages.map(m=>m.content).join('\n');
  assert.match(text,/SLOT0[^]*【核心人设】/);
  assert.match(text,/SLOT1[^]*AUTHOR[^]*SLOT2/);
  assert.match(text,/FIRST[^]*SLOT3[^]*LAST/);
});
test('9 ST classic positions and standard extension fields',()=>{
  const L = editor().RP_LOREBOOK;
  const e = Object.values(L.exportST([{content:'x',depth:5,probability:30,case_sensitive:true}]).entries)[0];
  assert.equal(e.position,4);
  assert.equal(e.extensions.depth,5);
  assert.equal(e.extensions.probability,30);
  assert.equal(e.extensions.case_sensitive,true);
  assert.equal(e.extensions.group_override,false);
});
test('10 ST snake case group override',()=>{
  const L = editor().RP_LOREBOOK;
  const entry = {content:'x',extensions:{group_override:true}};
  assert.equal(L.importST({entries:[entry]})[0].prioritizeInclusion,true);
  entry.groupOverride = false;
  assert.equal(L.importST({entries:[entry]})[0].prioritizeInclusion,false);
});
test('11 edit keeps fields not exposed by the form',()=>{
  const c = editor();
  c.data.nd_lore_r = JSON.stringify([{id:'a',extensions:{use_regex:true},keyMatchPriority:7}]);
  c.$ = id=>({value:id==='#l_content'?'edited':'',checked:true});
  c.loreSave('r',0);
  const [e] = JSON.parse(c.data.nd_lore_r);
  assert.equal(e.content,'edited');
  assert.equal(e.keyMatchPriority,7);
  assert.equal(e.extensions.use_regex,true);
});
test('12 download failure must not emit success toast',()=>{
  const c = editor();
  const code = src('js/app_foreshadow');
  const start = code.indexOf('function downloadJson');
  c.run(code.slice(start,code.indexOf('\n}',code.indexOf('\n}', code.indexOf('finally{',start))+2)+2));
  c.copyText = ()=>{};
  c.Blob = class {constructor(){throw Error('denied');}};
  c.data.nd_lore_r = JSON.stringify([{content:'x'}]);
  c.exportStLore('r');
  assert.match(c.notices.at(-1),/下载失败/);
  assert.ok(!c.notices.some(t=>t.includes('已导出')));
});
test('3 failed import commit stops achievement and gap fill',async()=>{
  const c = env(); let advanced = 0;
  c.RP_CARDIMPORT = {fromFile:()=>({name:'甲',fields:{}}),missingGapfillKeys:()=>['a','b']};
  c.RP_IMPORTFLOW = {fromCard:()=>({ok:true}),stageSummary:()=>null,
    storeFlow:f=>Object.assign(f,{stored:false,storeError:'quota'})};
  c.achvUnlock = c.cardGapfillPrompt = ()=>advanced++;
  c.handler('app','travImportFile');
  await c.travImportFile({files:[{}]});
  assert.equal(advanced,0);
  assert.match(c.notices.pop(),/导入失败.*quota/);
});
test('4 rejected write keeps session and mirrors intact',()=>{
  const c = env(); c.load('cardwriter'); let mirrors = 0;
  c.RP_STORE = {cacheSet:()=>mirrors++,syncBig:()=>mirrors++};
  c.data.nd_custom_chars = '[]';
  c.data.nd_cw_w1 = JSON.stringify({id:'w1',card:{fields:{}}});
  c.localStorage.setItem = ()=>{throw Error('quota');};
  assert.throws(()=>c.run(`RP_WRITER.finish('w1','甲','书')`),/quota|保存失败/);
  assert.ok(c.data.nd_cw_w1);
  assert.equal(mirrors,0);
});
test('5 export selects by id even when names collide',async()=>{
  const c = env(); c.load('cardwriter');
  c.data.nd_custom_chars = JSON.stringify([{id:'a',name:'b'},{id:'b',name:'甲'}]);
  let selected;
  c.RP_CARDEXPORT = {exportAndShare:card=>{selected=card.id;return {shared:true};}};
  c.handler('js/app_saves','exportCard');
  await c.exportCard('b');
  assert.equal(selected,'b');
});
