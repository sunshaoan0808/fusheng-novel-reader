const test=require('node:test'),assert=require('node:assert/strict');
const src=require('fs').readFileSync(__dirname+'/../www/js/app_rundata.js','utf8');
for(const mode of ['fail','invalid','late','close'])test(mode,async()=>{
 const save={style:{}},gen={},box={},queue=[];
 const ov={isConnected:true,querySelector:k=>({'#v_save':save,'#v_gen':gen,'#v_img':box,'#v_prompt':{}}[k])};
 const ctx={ov,cfg:{},escH:String,esc:String,RP_NET:{generateImage:()=>new Promise((resolve,reject)=>queue.push({resolve,reject}))}};
 const start=src.indexOf('document.body.appendChild(ov);',src.indexOf('id="v_save"'));
 require('vm').runInNewContext(src.slice(start+30,src.indexOf('\n};\n};\n\n',start)+4),ctx);
 let p=gen.onclick();queue.shift().resolve('https://old');await p;assert.ok(save.onclick);
 p=gen.onclick();const q=queue.shift();
 if(mode==='late'){const newer=gen.onclick();queue.shift().resolve('https://new');await newer}
 if(mode==='close')ov.isConnected=false;
 if(mode==='fail')q.reject(Error('bad'));else q.resolve(mode==='invalid'?'bad':'https://late');await p;
 if(mode==='late')assert.match(box.innerHTML,/https:\/\/new/);else assert.ok(!save.onclick);
});
