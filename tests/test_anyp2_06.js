const {env,assert,fs}=require('./anyp2_helpers.cjs');
const bad="x&#39;);evil();//\n<>&\"";let box={innerHTML:''}; const c=env(['rp/llm_roles.js'],{document:{getElementById:()=>box}});
c.localStorage.setItem('nd_llm_providers_v1',JSON.stringify([{id:bad,name:'x'}]));c.LLM_ROLES_UI.mount(box);assert(!box.innerHTML.includes("edit('"+bad));
const src=fs.readFileSync('www/js/app_chat_settings.js','utf8');const code=src.slice(src.indexOf('function asstRenderSessions('),src.indexOf('function asstRenderHistory('));
const d=env([],{ASSISTANT:{listSessions:()=>[{id:bad,title:'x'}]},document:{getElementById:()=>box}});require('vm').runInContext(code+';asstRenderSessions();',d);assert(box.innerHTML.includes('&amp;#39;'));assert(!box.innerHTML.includes('\n'));console.log('P2-06 pass');
