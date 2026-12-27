const {env,assert}=require('./anyp2_helpers.cjs');
let saved; const c=env(['rp/commands.js'],{getCfg:()=>({asstBackup:'old'}),LLM:{resolve:r=>({model:r==='assistBackup'?'new-backup':'main'})},getRpCfg:()=>({}),saveRpCfg:x=>saved=x});
const run=(id,a)=>c.RP_COMMANDS.get(id).run(a||{},{});
assert.match(run('set_config',{scope:'rp',key:'memPoolRatio',value:'garbage'}),/必须|格式/); assert.equal(saved,undefined);
run('set_config',{scope:'rp',key:'memPoolRatio',value:'3/2/1'}); assert.equal(saved.memPoolRatio,'3/2/1');
assert.match(run('get_config'),/new-backup/); console.log('P2-01 pass');
