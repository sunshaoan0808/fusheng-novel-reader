const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('vm'), fs=require('fs');
function setup(){
 const db=new Map(), c=vm.createContext({console,localStorage:{getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v),removeItem:k=>db.delete(k)},CHAT:{mode:'traverse',travId:'t',runId:'b'},chatHistKey:()=> 'h',getHist:()=>[],saveHist(){},getPlot:()=>null,savePlot(){},RP_TRAVERSE:{get:()=>({mode:'plotline',plotrunId:c.id}),getState:()=>({}),saveState(){}},k:'h',r:{history:[]},__roundAlive:()=>true,__plotFork:null,__requestFailed:false,cfg:{},h:[]});
 c.window=c;
 for(const f of ['rp/plotrun','rp/ending_anchor','rp/ending_judge','rp/ending_flow','js/app_saves','js/app_plotline']) vm.runInContext(fs.readFileSync('www/'+f+'.js','utf8'),c);
 const s=c.RP_PLOTRUN.start('b','s'); c.id=s.id; s.currentNodeId='n'; c.RP_PLOTRUN.save(s);
 return c;
}
test('pre-choice rewind restores plot, favor, variables and both ledgers; replay charges once',()=>{
 const c=setup(), db=c.localStorage, put=(k,v)=>db.setItem(k,JSON.stringify(v));
 function event(n){put('rp_wire_favor_v1',{'b|A':{value:n}});put('rp_adjudicate_v1',{'b|A':{pending:n}});put('rp_adjudicate_trav_v1',{t:{pending:n}});put('nd_rp_vars_v1::trav:t::',{n});}
 event(1);const snap=c.plotCheckpoint();c.storePlotCheckpoint(snap);event(7);const s=c.RP_PLOTRUN.load(c.id);s.completedNodeIds.push('n');c.RP_PLOTRUN.save(s);
 assert.ok(c.restorePlotCheckpoint(c.latestPlotCheckpoint(c.id)));assert.deepEqual(c.plotCheckpoint(),snap);
 event(JSON.parse(db.getItem('rp_wire_favor_v1'))['b|A'].value+6);assert.equal(JSON.parse(db.getItem('rp_wire_favor_v1'))['b|A'].value,7);
});
test('reset isolates anchors, cache and rewind, not gallery',()=>{
 const c=setup(), s=c.RP_PLOTRUN.load(c.id);s.ending={status:'settled'};s.branch={brokenAnchors:['x']};c.RP_PLOTRUN.save(s);c.localStorage.setItem('nd_ending_gallery_v1','gallery');let cleared=0;c.RP_ENDING_JUDGE.clearCache=()=>cleared++;
 c.RP_PLOTRUN.reset(c.id);const next=c.RP_PLOTRUN.start('b','s');assert.ok(cleared);assert.ok(!next.ending&&!next.branch?.brokenAnchors?.length);assert.equal(c.localStorage.getItem('nd_ending_gallery_v1'),'gallery');assert.ok(!c.latestPlotCheckpoint(next.id));
});
test('real post-send block: 20 free rounds then manual, light, guide',async()=>{
 const c=setup(); let director=0,soft=0,cards=0,offers=0;
 c.RP_PLOTRUN.judgeAdvance=async()=>{director++;return {ok:false}};c.RP_ENDING_JUDGE.judgeNear=()=>soft++;c.endingDialog=()=>{cards++;return {}};c.endingText=()=>{};c.endingButton=()=>({});
 const offer=c.offerPlotEnding;c.offerPlotEnding=(...a)=>{offers++;return offer(...a)};
 const src=fs.readFileSync('www/js/app_plotline.js','utf8').split('/* 走原著线：本轮结束后')[1].split('*/').slice(1).join('*/');
 const round=()=>vm.runInContext('(async()=>{'+src.slice(0,src.indexOf('\n}catch(e)'))+'\n}catch(e){throw e}})()',c);
 for(const mode of ['guide','anchor_light','free']){c.setPlotMode(mode);assert.equal(c.plotMode(),mode)}
 for(let i=0;i<20;i++)await round();assert.deepEqual([director,soft,cards,offers],[0,0,0,0]);
 await c.manualPlotEnding();assert.equal(cards,1);assert.equal(soft,0);c.setPlotMode('anchor_light');await round();assert.deepEqual([director,offers],[0,2]);c.setPlotMode('guide');await round();assert.equal(director,1);
});
