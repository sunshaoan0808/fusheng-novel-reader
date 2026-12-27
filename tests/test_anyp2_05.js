const {env,assert}=require('./anyp2_helpers.cjs');let seen=[]; const history=[];
const c=env(['rp/toolreg.js','rp/tools_ext.js'],{NAV:'chat',CHAT:{mode:'single',runId:'A',name:'x'},RP_MEM:{get:()=>({profile3:[]}),sourceHistory:()=>history,getFacts:(s,h)=>(seen.push(h),{auto:[],manual:[]}),factsChars:(s,h)=>(seen.push(h),0),delFact:()=>{}}});
c.RP_TOOLREG.get('memory_get').run({name:'x',runId:'A'},{}); assert(seen.every(x=>x===history));seen=[];
c.RP_TOOLREG.get('memory_delete_fact').run({id:'1',name:'x',runId:'A'},{});assert(seen.length&&seen.every(x=>x===history));console.log('P2-05 pass');
