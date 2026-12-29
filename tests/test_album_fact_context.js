const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('www/js/app_memory.js','utf8');
async function run(){for(const method of ['factDel','memDel','storeDel'])for(const mode of ['role','run','return','version','normal']){
 let resolve,calls=[],renders=0;
 const c={window:{},ALBUM:{runId:'r',name:'甲'},__memPage:'album|r|甲',__albumGeneration:1,RP_MEM:{get:()=>({profile3:[{id:1,text:'甲'}]}),delFact:(...a)=>{calls.push(a);return true;},delItem:(...a)=>{calls.push(a);return true;},voidStoreEntry:(...a)=>{calls.push(a);return true;}},uiConfirm:()=>new Promise(r=>resolve=r),renderAlbum:()=>renders++,rpToast(){}};
 vm.createContext(c);
 if(src.includes('function albumDeleteContext'))vm.runInContext(src.slice(src.indexOf('function albumDeleteContext'),src.indexOf('window.memPin')),c);
 const start=src.indexOf(`window.${method} =`),end=src.indexOf('\n};',start)+3;vm.runInContext(src.slice(start,end),c);
 const p=method==='storeDel'?c.window[method]('profile3',1):c.window[method](1);
 if(mode==='role')c.ALBUM.name='乙';if(mode==='run')c.ALBUM.runId='s';if(mode==='return')c.__albumGeneration++;if(mode==='version')c.RP_MEM.get=()=>({profile3:[{id:1,text:'改过'}]});
 resolve(true);await p;assert.equal(calls.length,mode==='normal'?1:0,`${method} ${mode}`);assert.equal(renders,mode==='normal'?1:0);
 }console.log('album context: 15 pass');}run().catch(e=>{console.error(e);process.exit(1);});
