const assert = require('assert'), fs = require('fs'), vm = require('vm');
const src = fs.readFileSync('www/js/app_character.js','utf8');
const start = src.indexOf('const _detailBar =');
const block = src.slice(start,src.indexOf('__scrollKeepEnd(__kp);',start));
let frames=[], reads=0, bound=0;
const on={offsetLeft:80}, bar={isConnected:true,querySelector:()=>on,
 get scrollWidth(){reads++;return 300;},clientWidth:100,offsetLeft:0,scrollLeft:0};
let current=bar;
const ctx={view:{querySelector:()=>current},requestAnimationFrame:f=>frames.push(f),
 bindEdgeFade:()=>bound++,console};
vm.createContext(ctx); vm.runInContext(block,ctx);
assert.equal(reads,0); frames.shift()(); assert.equal(reads,0,'first frame has no geometry work');
frames.shift()(); assert.equal(reads,1); assert.equal(bar.scrollLeft,64); assert.equal(bound,1);
vm.runInContext(block.replaceAll('_detailBar','_detailBar2').replaceAll('_detailGeometry','_detailGeometry2'),ctx);
current=null; frames.shift()(); frames.shift()();
assert.equal(reads,1,'stale detail never reads geometry'); assert.equal(bound,1);
console.log('perf2_detail: 7 pass, 0 fail');
