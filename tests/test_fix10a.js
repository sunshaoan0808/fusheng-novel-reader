const test=require('node:test'), assert=require('node:assert/strict'), vm=require('vm');
const src=f=>require('fs').readFileSync(`${__dirname}/../www/${f}.js`,'utf8');
const ui=src('js/app_plotline');
function env(extra={}){
 const db={}, c={console, localStorage:{getItem:k=>db[k]??null,setItem:(k,v)=>db[k]=v},db,...extra};
 c.window=c; vm.createContext(c); c.run=s=>vm.runInContext(s,c); return c;
}
function stage(c){c.run(ui.slice(ui.indexOf('async function plotHistorySaved'),ui.indexOf('/* 从选幕列表')));return c.__plotlineNextStageImpl('r','b');}
function session(){return env({CHAT:{travId:'t'},toast(){},chatHistKey:()=> 'k',getHistSafe:()=>[],getHist:()=>[],writes:0,
 RP_PLOTRUN:{start:()=>({id:'p'}),listStages:()=>[]}, RP_TRAVERSE:{get:()=>({id:'t',mode:'soul',worldKind:'book',worldId:'r'}),save:()=>true,genOpening:async()=> 'hi',parseWsBlock:()=>({})}});}
test('F1 strict read and no navigation after failed write',async()=>{
 for(const failRead of [true,false]){const c=session();if(failRead)c.getHist=()=>{throw Error('IO')};c.saveHist=()=>{c.writes++;return {ok:false}};c.setNav=()=>c.nav=true;await stage(c);assert.equal(c.writes,failRead?0:1);assert.ok(!c.nav);}
});
