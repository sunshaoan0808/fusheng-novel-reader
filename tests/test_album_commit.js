const test=require('node:test'), assert=require('node:assert/strict');
function setup(){
 const ls={raw:null,n:0,getItem(){return this.raw},setItem(k,v){if(++this.n===this.fail)throw Error('quota');this.raw=v}};
 const ctx={localStorage:ls};require('vm').runInNewContext(require('fs').readFileSync(__dirname+'/../www/rp/album.js','utf8'),ctx);
 return [ctx.RP_ALBUM,ls];
}
for(const bad of ['{','null','{}','io'])test(bad,()=>{
 const [a,l]=setup();l.raw=bad;if(bad==='io')l.getItem=()=>{throw Error('io')};
 assert.ok(!a.create('new'));assert.equal(l.n,0);assert.equal(l.raw,bad);
});
test('refused rename',()=>{const [a,l]=setup(),id=a.create('old').id;l.fail=2;assert.ok(!a.rename(id,'new'));assert.equal(a.get(id).name,'old')});
test('partial import',()=>{const [a,l]=setup();l.fail=3;
 const r=a.importData({kind:'album',album:{},cards:['a','b'].map(name=>({ref:{runId:'x',name}}))});
 assert.equal(r.added,1);assert.equal(r.skipped,1);assert.equal(a.get(r.albumId).cards.length,1);
});
