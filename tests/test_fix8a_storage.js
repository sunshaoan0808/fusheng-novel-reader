const assert = require('assert');
const vm = require('vm');
const {loadStudyFiles} = require('./study_files');
function setup(){
  const data = {};
  const store = {getItem:k=>k in data?data[k]:null, setItem:(k,v)=>{data[k]=String(v);}, removeItem:k=>{delete data[k];}, key:i=>Object.keys(data)[i]||null, get length(){return Object.keys(data).length;}};
  const ctx={console,JSON,Math,Date,Promise,setTimeout:()=>0,clearTimeout(){},localStorage:store};
  ctx.window=ctx;ctx.globalThis=ctx;vm.createContext(ctx);loadStudyFiles(ctx,'www');
  return {E:ctx.ND_STUDY,store,data,ctx};
}
module.exports={setup,assert};
if(require.main===module){
 const {E,store}=setup();E.start(1000);const key=E.KEY_PREFIX+E.currentLesson().id;
 const set=store.setItem;store.setItem=()=>{throw Error('quota');};E.pause(1001);
 store.setItem=set;const other=JSON.parse(store.getItem(key));other.selectedKpIds=['external'];store.setItem(key,JSON.stringify(other));
 const r=E.reopenLesson(E.currentLesson().id,1002);
 assert(r && r.lastSave && r.lastSave.durableSaved,'explicit reopen must escape dirty conflict');
 assert.equal(JSON.parse(store.getItem(key)).lessonRunId,r.lessonRunId);
 console.log('fix8a dirty explicit recovery PASS');
}
