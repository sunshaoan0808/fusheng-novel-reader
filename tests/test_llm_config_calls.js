const fs=require('fs'),vm=require('vm'),assert=require('assert');
(async()=>{
 const data={nd_llm_providers_v1:JSON.stringify([{id:'p',name:'only-provider',base:'https://assigned/v1',key:'assigned-key',models:['assigned-model']}]),nd_llm_roles_v1:JSON.stringify({chat:{pid:'p',model:'assigned-model'}}),nd_api_profiles:JSON.stringify([{name:'follow',base:'',key:'',model:''},{name:'blocked',base:'https://foreign/v1',key:'',model:'x'}])};
 const calls=[],nodes={};let generated;
 const c={console,URL,setTimeout,clearTimeout,localStorage:{getItem:k=>data[k]||null,setItem:(k,v)=>data[k]=String(v),removeItem:k=>delete data[k]},document:{getElementById:k=>nodes[k]||null,createElement:()=>({})},rpToast:(m,a)=>calls.push({notice:m,action:a}),uiMessage:()=>{},uiConfirm:async()=>true,RP:{findCard:()=>({name:'actor'})},RP_SOUL_GEN:{generate:async(card,cfg)=>{generated=cfg;return {ok:true};}},RP_NET:{complete:()=>{}},fetch:async(url,opts)=>{calls.push({url,opts});return {ok:true,json:async()=>({data:[{id:'model-a'},{id:'model-b'}]})};}};c.window=c;vm.createContext(c);
 for(const f of ['llm_roles','llm','soul_config'])vm.runInContext(fs.readFileSync(f === 'soul_config' && process.env.LLM_SOUL_BASELINE ? process.env.LLM_SOUL_BASELINE : 'www/rp/'+f+'.js','utf8'),c);
 await c.RP_SOUL_CFG.testProfile('follow');assert.equal(calls.find(x=>x.url).url,'https://assigned/v1/chat/completions');assert.equal(calls.find(x=>x.url).opts.headers.Authorization,'Bearer assigned-key');
 await c.RP_SOUL_CFG.genSoulUI('run','actor');assert.equal(generated.base,'https://assigned/v1');assert.equal(generated.model,'assigned-model');
 const count=calls.filter(x=>x.url).length;await c.RP_SOUL_CFG.testProfile('blocked');assert.equal(calls.filter(x=>x.url).length,count);assert.ok(calls.find(x=>x.action));
 vm.runInContext(fs.readFileSync('www/js/app_quickcfg.js','utf8'),c);
 nodes.qc_base={value:'https://new'};nodes.qc_key={value:'new-key'};nodes.qc_model={value:''};nodes.qc_key_err={};nodes.qc_models={appendChild(o){(this.options ||= []).push(o);}};
 await c.quickCfgDiscover();assert.equal(nodes.qc_base.value,'https://new/v1');assert.equal(nodes.qc_model.value,'model-a');assert.equal(nodes.qc_models.options.length,2);assert.equal(calls.at(-1).opts.headers.Authorization,'Bearer new-key');
 console.log('S1 provider-only test/generation, blocked profile and quick discovery: 11 assertions passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
