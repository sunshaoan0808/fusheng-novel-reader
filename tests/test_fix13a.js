const fs=require('fs'),vm=require('vm'),assert=require('assert');
const mode=process.argv[2]||'checkin';
function env(file){const data={};let fail=false;const c={console,Date,Math,JSON,localStorage:{getItem:k=>data[k]??null,setItem(k,v){if(fail)throw Error('quota');data[k]=String(v);}},window:{}};c.window=c;vm.createContext(c);vm.runInContext(fs.readFileSync(file,'utf8'),c);return {c,data,reject:v=>fail=v};}
if(mode==='checkin'){
 const e=env('www/rp/checkin.js'),a=vm.runInContext('RP_CHECKIN',e.c);
 for(const raw of ['{broken','[]','null','{"bad":1}']){e.data.nd_checkin_v1=raw;assert.strictEqual(a.checkin().ok,false,raw);assert.strictEqual(e.data.nd_checkin_v1,raw);}
 delete e.data.nd_checkin_v1;e.reject(true);assert.strictEqual(a.checkin().ok,false);assert.strictEqual(a.hasToday(),false);e.reject(false);assert.strictEqual(a.checkin().isNew,true);assert.strictEqual(a.total(),1);assert.strictEqual(a.checkin().isNew,false);
}
console.log('PASS fix13a',mode);
