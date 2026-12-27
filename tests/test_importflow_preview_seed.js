const assert=require('assert');
let seeds=0,adds=0;
global.RP_VARSADAPTER={createAdapter(){ seeds++; }};
global.RP_CARDIMPORT={add(){adds++;}};
require('../www/rp/importflow.js');
const flow=RP_IMPORTFLOW.fromCard({name:'预览'},{seed:false});
assert(flow.ok);assert.equal(seeds,0);assert.equal(adds,0);
RP_IMPORTFLOW.storeFlow(flow);
assert.equal(seeds,1);assert.equal(adds,1);
