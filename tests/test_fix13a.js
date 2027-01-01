const fs=require('fs'),vm=require('vm'),assert=require('assert');
const mode=process.argv[2]||'checkin';
function env(file){const data={};let fail=false;const c={console,Date,Math,JSON,localStorage:{getItem:k=>data[k]??null,setItem(k,v){if(fail)throw Error('quota');data[k]=String(v);}},window:{}};c.window=c;vm.createContext(c);vm.runInContext(fs.readFileSync(file,'utf8'),c);return {c,data,reject:v=>fail=v};}
if(mode==='checkin'){
 const e=env('www/rp/checkin.js'),a=vm.runInContext('RP_CHECKIN',e.c);
 for(const raw of ['{broken','[]','null','{"bad":1}']){e.data.nd_checkin_v1=raw;assert.strictEqual(a.checkin().ok,false,raw);assert.strictEqual(e.data.nd_checkin_v1,raw);}
 delete e.data.nd_checkin_v1;e.reject(true);assert.strictEqual(a.checkin().ok,false);assert.strictEqual(a.hasToday(),false);e.reject(false);assert.strictEqual(a.checkin().isNew,true);assert.strictEqual(a.total(),1);assert.strictEqual(a.checkin().isNew,false);
}
if(mode==='ambient'){
 const e=env('www/rp/ambient.js'),a=vm.runInContext('RP_AMBIENT',e.c),now=new Date(2026,5,1,12).getTime();
 for(const raw of ['{broken','[]','null','{"chars":[]}']){e.data.nd_ambient_v1=raw;a.openAbsence('k',now);a.markSent('c',now);assert.strictEqual(e.data.nd_ambient_v1,raw);assert.strictEqual(a.eligibility('k','c',now,99,1e12).ok,false);assert.strictEqual(a.lettersEligible('k','c',now,99,1e12).ok,false);}
 delete e.data.nd_ambient_v1;assert.strictEqual(a.openAbsence('k',now),0);assert.strictEqual(a.eligibility('k','c',now,99,1e12).ok,true);
}
if(mode==='ngplus'){
 const src=fs.readFileSync('www/js/app_plotline.js','utf8');const part=src.slice(src.indexOf('window.ngPlusRestart ='),src.indexOf('/* K16'));
 let unlocked=0,started=0;const c={console,window:{},RP_PLOTRUN:{listStages:()=>[]},rpToast(){},achvUnlock(){unlocked++},plotlineStart(){started++}};vm.createContext(c);vm.runInContext(part,c);c.window.ngPlusRestart('missing');assert.strictEqual(unlocked,0);assert.strictEqual(started,0);c.RP_PLOTRUN.listStages=()=>[{id:'s'}];c.window.ngPlusRestart('book');assert.strictEqual(unlocked,1);assert.strictEqual(started,1);
}
console.log('PASS fix13a',mode);
