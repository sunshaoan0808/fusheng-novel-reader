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
test('gallery publishes only paired commits',async()=>{
 const {c,detail}=setup();let raw='{"x":"old"}',fail=true,side=0;
 c.localStorage={getItem:()=>null,setItem(){side++}};
 c.RP_STORE={async getItemAsync(){return raw},async setItemAsync(k,v){if(fail)throw Error('quota');raw=v}};
 const send=img=>c.fire({detail:{...detail,img,cgId:'x',viewContext:{excerptTail:img}}});
 send('first');await c.__cgArtWriteChain;assert.equal(side,0);assert.equal(raw,'{"x":"old"}');
 fail=false;send('second');send('third');await c.__cgArtWriteChain;
 const x=JSON.parse(raw).x;assert.equal(x.ref,'third');assert.equal(x.meta.viewContext.excerptTail,'third');
});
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
