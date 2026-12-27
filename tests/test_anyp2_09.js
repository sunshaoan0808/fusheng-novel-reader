const {env,assert}=require('./anyp2_helpers.cjs');
(async()=>{let previews=0,snaps=0,verifies=0;
const c=env(['rp/toolreg.js','rp/commands.js','rp/assistant.js']);
c.RP_COMMANDS.register({id:'fixture_hook',summary:()=> 'write',run:()=> 'done',preview:()=> (previews++,[{label:'x',before:'a',after:'b'}]),snap:()=> (snaps++,{type:'fixture'}),verify:()=> (verifies++,'verified')});
const A=c.ASSISTANT;const r=await A.chat('change',{key:'k'},async()=>'<tool>{"name":"fixture_hook","args":{}}</tool>',{},{});assert(r.pending);assert.equal(previews,1);const out=await A.execPending({},async()=>'',{},{});assert.equal(snaps,1);assert.equal(verifies,1);assert(out.undoLabel);console.log('P2-09 pass');})().catch(e=>{console.error(e);process.exit(1)});
