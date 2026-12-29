const assert = require('node:assert/strict');
const fs = require('node:fs'), vm = require('node:vm');
const test = require('node:test');
function fixture(soft=false){
  const mem = new Map(), cards=[], hist='nd_hist_test', gallery='nd_ending_gallery_v1', ng='nd_ngplus_book';
  let deny='', readDeny='', denyWhen=null, active=true, awards=0;
  const ls={getItem:k=>{if(k===readDeny) throw Error('read');return mem.get(k)??null;},setItem:(k,v)=>{if(k===deny || denyWhen?.(k,v)) throw Error('quota');mem.set(k,v);},key:i=>[...mem.keys()][i],get length(){return mem.size;}};
  const c=vm.createContext({console,localStorage:ls,window:{},CHAT:{travId:'t'},chatHistKey:()=>active?hist:'B',
    getWorldcard:()=>({endingAnchors:soft?[{id:'river',conditions:{soft:[{type:'text',text:'渡江'}]}}]:undefined,
      directorDefinitions:[{stages:[{id:'s'}],nodes:[{id:'n',stageId:'s',execution:'background'}]}]}),
    getHist:()=>JSON.parse(ls.getItem(hist)||'[]'),saveHist:(k,h)=>{try{ls.setItem(k,JSON.stringify(h));return {ok:true};}catch(_){return {ok:false};}},
    endingDialog:()=>{const d={buttons:{},close(){this.closed=true;}};cards.push(d);return d;},
    endingText:()=>{},endingButton:(d,label,fn)=>{d.buttons[label]=fn;return {};},latestPlotCheckpoint:()=>null,
    showEndingDetail:()=>{},achvUnlock:()=>awards++,renderChat:()=>{}});
  for(const f of ['ending_anchor','ending_judge','ending_flow','plotrun']) vm.runInContext(fs.readFileSync(`www/rp/${f}.js`,'utf8'),c);
  const src=fs.readFileSync('www/js/app_plotline.js','utf8');
  vm.runInContext(src.slice(src.indexOf('function plotMode('),src.indexOf('function stageEndHTML(')),c);
  const P=c.RP_PLOTRUN, s=P.start('book','s'), key='nd_plotrun_'+s.id;
  if(!soft) P.completeNode(s,'n','已渡江');
  c.RP_TRAVERSE={get:()=>({id:'t',mode:'plotline',plotrunId:s.id})};
  return {P,c,s,key,hist,gallery,ng,cards,mem,get awards(){return awards;},deny:k=>deny=k,denyWhen:fn=>denyWhen=fn,readDeny:k=>readDeny=k,switchAway:()=>active=false,
    offer:()=>c.offerPlotEnding(s.id,hist,[{mid:'m1',content:'已渡江'}],!soft)};
}
test('no actionable card when candidate write fails',async()=>{
  const f=fixture(); f.deny(f.key); await f.offer();
  assert.equal(f.cards.length,0); assert.equal(f.P.load(f.s.id).ending,undefined);
});
for(const target of ['key','gallery','ng','hist']) test('confirmation failure and reentry: '+target,async()=>{
  const f=fixture(); await f.offer(); const d=f.cards.at(-1); assert.ok(d);
  f.deny(f[target]); d.buttons['收束']();
  assert.ok(!d.closed); assert.equal(f.P.load(f.s.id).ending.status,'qualified'); assert.equal(f.awards,0);
  f.deny(''); await f.offer(); const next=f.cards.at(-1);
  next.buttons['收束'](); next.buttons['收束'](); d.buttons['收束']();
  assert.equal(f.P.load(f.s.id).ending.status,'settled'); assert.equal(f.awards,1);
  assert.equal(f.P.ngPlusFor('book').cycle,1); assert.equal(f.c.RP_ENDING_FLOW.album()[0].count,1);
  assert.equal(JSON.parse(f.mem.get(f.hist)).length,1);
});
test('final snapshot rejection: resume after all derived writes',async()=>{
  const f=fixture(); await f.offer();
  f.denyWhen((k,v)=>k===f.key && JSON.parse(v).ending?.status==='settled');
  f.cards.at(-1).buttons['收束']();
  assert.equal(f.P.load(f.s.id).ending.status,'qualified');
  assert.ok(f.P.load(f.s.id).endingCommit); assert.equal(f.awards,0);
  f.denyWhen(null); await f.offer(); f.cards.at(-1).buttons['收束']();
  assert.equal(f.P.load(f.s.id).ending.status,'settled'); assert.equal(f.awards,1);
  assert.equal(f.P.ngPlusFor('book').cycle,1); assert.equal(f.c.RP_ENDING_FLOW.album()[0].count,1);
  assert.equal(JSON.parse(f.mem.get(f.hist)).length,1);
});
test('soft candidate survives same-round UI reentry and original card can confirm',async()=>{
  const f=fixture(true); let calls=0;
  const answer={confirmed:true,findings:[{conditionIndex:0,supported:true,contextValid:true,evidence:'已渡江'}]};
  f.c.endingJSON=async()=>{calls++; if(calls===1) throw Error('temporary'); return answer;};
  await f.offer(); assert.equal(f.cards.length,0);
  await f.offer(); const first=f.cards.at(-1); assert.ok(first);
  const before=f.mem.get(f.key); await f.offer();
  assert.equal(calls,3); assert.equal(f.mem.get(f.key),before);
  first.buttons['收束']();
  assert.equal(f.P.load(f.s.id).ending.status,'settled');
  assert.equal(f.c.RP_ENDING_FLOW.album()[0].count,1);
});
test('gallery read failure and switched session do not confirm',async()=>{
  const f=fixture(); await f.offer(); const d=f.cards.at(-1);
  f.readDeny(f.gallery); d.buttons['收束'](); assert.ok(!d.closed);
  f.readDeny(''); f.switchAway(); d.buttons['收束'](); assert.ok(d.closed);
  assert.equal(f.c.RP_ENDING_FLOW.album().length,0);
});
