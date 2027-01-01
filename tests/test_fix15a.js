'use strict';
const fs=require('fs'),vm=require('vm'),assert=require('assert');
function env(){
 const data={},books=new Map(),fault={};
 const c={console:{warn(){}},Promise,Date,Math,setTimeout,clearTimeout,localStorage:{getItem(k){if(fault.read===k)throw Error('read');return data[k]??null;},setItem(k,v){if(fault.write===k)throw Error('quota');data[k]=String(v);},removeItem(k){delete data[k];}},INDEX:[]};
 c.window=c;c.document={};vm.createContext(c);
 c.indexedDB={open(){const rq={};queueMicrotask(()=>{rq.result={transaction(){const tx={objectStore(){return {put(rec){queueMicrotask(()=>{books.set(rec.id,rec);tx.oncomplete();});},delete(id){queueMicrotask(()=>{if(fault.del){tx.error=Error('delete');tx.onerror();}else{books.delete(id);tx.oncomplete();}});},get(id){const r={};queueMicrotask(()=>{r.result=books.get(id);r.onsuccess();});return r;}};}};return tx;}};rq.onsuccess();});return rq;}};
 function load(p){vm.runInContext(fs.readFileSync('www/'+p,'utf8'),c,{filename:p});}
 return {c,data,books,fault,load};
}
const key='nd_shelf_uploads_v1';
async function one(){for(const raw of ['{','{}','"abc"','null']){const e=env();e.load('rp/original_store.js');e.data[key]=raw;await assert.rejects(()=>e.c.RP_ORIG.putUpload('a','text'));assert.equal(e.data[key],raw);assert.equal(e.books.size,0);assert.equal(await e.c.RP_ORIG.retainFileText('a.txt','text'),null);assert.equal(e.books.size,0);}const e=env();e.load('rp/original_store.js');e.fault.read=key;await assert.rejects(()=>e.c.RP_ORIG.putUpload('a','text'));assert.equal(e.books.size,0);}
async function two(){const e=env();e.load('rp/original_store.js');e.fault.write=key;await assert.rejects(()=>e.c.RP_ORIG.putUpload('a','text'));assert.equal(e.books.size,0);assert.equal(await e.c.RP_ORIG.retainFileText('a.txt','text'),null);assert.equal(e.books.size,0);}
async function three(){for(const side of ['write','del']){const e=env();e.load('rp/original_store.js');const rec=await e.c.RP_ORIG.putUpload('a','text');e.fault[side]=side==='write'?key:true;await assert.rejects(()=>e.c.RP_ORIG.removeUpload(rec.id));assert.equal(e.c.RP_ORIG.registry().length,1);assert(e.books.has(rec.id));assert.equal((await e.c.RP_ORIG.ensure(rec.id)).title,'a');delete e.fault[side];await e.c.RP_ORIG.removeUpload(rec.id);assert.equal(e.books.size,0);assert.equal(e.c.RP_ORIG.registry().length,0);}}
const cases={1:one,2:two,3:three};
async function main(){const ids=process.argv.slice(2);for(const id of ids.length?ids:Object.keys(cases)){await cases[id]();console.log('PASS audit14a #'+id);}}
main().catch(e=>{console.error(e);process.exitCode=1;});
