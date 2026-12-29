const test=require('node:test'), assert=require('node:assert/strict'), vm=require('vm');
const src=require('fs').readFileSync(__dirname+'/../www/js/app_prefs.js','utf8');
function setup(){
 const key='nd_chat_A_n', disk={[key]:[{mid:'m',revisionId:'r'}]}, calls=[];
 const c={console, addEventListener(_,fn){c.fire=fn}, getHist(k){assert.equal(k,key);return structuredClone(disk[k])},
 saveHist(k,h){calls.push(k);disk[k]=h}, chatHistKey:()=> 'B',renderChat(){calls.push('render')},RP_IMGSTORE:{store(x){calls.push('blob');return x}}};
 c.window=c;c.getHistSafe=c.getHist;
 vm.runInNewContext(src.slice(src.indexOf('try{ window.addEventListener("rp-cgimg"')).split('else put(d.img);')[0]+'else put(d.img); }catch(e){throw e} }); }catch(e){throw e}',c);
 return {c,key,disk,calls,detail:{runId:'A',name:'n',mid:'m',img:'data:image/png;base64,x'}};
}
for(const mode of ['edit','delete','error','append','switch']) test(mode,async()=>{
 const {c,key,disk,calls,detail}=setup();let release;
 c.shrinkImgForStore=()=>new Promise(r=>release=r);c.fire({detail});detail.mid='other';
 if(mode==='edit')disk[key][0].revisionId='r2';
 if(mode==='delete')disk[key]=[];
 if(mode==='error')c.getHist=()=>{throw Error('io')};
 if(mode==='append'){disk[key].push({mid:'new'});c.chatHistKey=()=>key}
 release('small');await new Promise(setImmediate);
 assert.deepEqual(calls,mode==='append'?['blob',key,'render']:mode==='switch'?['blob',key]:[]);
 if(mode==='append')assert.equal(disk[key][1].mid,'new');
});
