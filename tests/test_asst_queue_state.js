const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync(__dirname+'/../www/js/app_chat_settings.js','utf8');
let sent=0, removed=0, cards=0, visible=false;
const c={window:{},document:{getElementById:()=>null},ASSISTANT:{hasPending:()=>false,_pending:()=>({id:1}),displayHistory:()=>[],getPlan:()=>null},asstSay(){},asstCurGreeting(){},asstRenderSessions(){},asstConfirmCard(){cards++},asstSendText:async()=>sent++};
function block(a,b){return src.slice(src.indexOf(a),src.indexOf(b,src.indexOf(a)))}
vm.runInNewContext(block('function asstRenderHistory','window.asstNewSession')+block('var __asstStopFn','function asstSetStopVisible')+block('var __asstBusy =','function asstModelCfg'),c);
c.asstSetStopVisible=v=>visible=v;
c.__asstQueue.push({text:'b',el:{remove(){removed++}}});
for(const r of [{pending:{}},{ask:{}},{stopped:true}]) c.asstDrainQueue(r);
assert.equal(sent,0);
c.window.asstStopRun(); assert.equal(removed,1); assert.equal(c.__asstQueue.length,0);
c.__asstBusy=true; c.asstRenderHistory(); assert(visible);
c.__asstBusy=false; c.asstRenderHistory(); assert.equal(cards,1);
