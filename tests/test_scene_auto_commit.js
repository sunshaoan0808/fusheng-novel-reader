const test=require('node:test'),assert=require('node:assert/strict');
const src=require('fs').readFileSync(__dirname+'/../www/js/app_rundata.js','utf8');
const tick=()=>new Promise(setImmediate);
function setup(){
 const h=['a','b'].map(mid=>({mid,role:'assistant',revisionId:'1',scene:{place:mid}})),calls=[],requests=[],gates=[];
 const c={console,AbortController,CHAT:{},__sceneChatKey:()=>'A',__sceneRunId:()=>'',__scenePresentNames:()=>[],__sceneClassicStyle:()=>'',__sceneExclState:()=>'',__sceneExclMap:()=>({}),__sceneAppearance:()=>'',getHist:()=>h,getHistSafe:()=>h,
 RP_SCENEIMG:{revisionIdOf:m=>m.revisionId,shouldAutoScene(k,s){gates.push(s.place);return true},autoSceneImage(o){requests.push(o);return 'https://img'}},
 RP_IMGSTORE:{store(s){calls.push('blob');return s}},capChatImgs(){calls.push('cap')},saveHist(k){calls.push(k);return {ok:true}}};
 c.window=c;
 const vm=require('vm');
 vm.runInNewContext(src.slice(src.indexOf('function __sceneMergePrev'),src.indexOf('function __sceneFallbackFor')),c);
 vm.runInNewContext(src.slice(src.indexOf('function __saveSceneHistory')),c);
 return {c,h,calls,requests,gates};
}
test('latest only, finite timeout, retry without snapshot writes',async()=>{
 const {c,h,calls,gates,requests}=setup();
 c.RP_SCENEIMG.autoSceneImage=o=>{requests.push(o);return null};
 c.autoSceneImgsAfterSend('A',h,0);await tick();
 assert.deepEqual(gates,['b']);assert.deepEqual(calls,[]);assert.ok(requests[0].timeoutMs>0);
 c.autoSceneImgsAfterSend('A',h,0);await tick();assert.deepEqual(gates,['b','b']);
});
for(const mode of ['cancel','abort','edit','delete','switch'])test(mode,async()=>{
 const {c,h,calls}=setup();let release;c.shrinkImgForStore=()=>new Promise(r=>release=r);c.__sceneAutoSeq.A=1;
 const p=c.__runSceneAutoImg('A','a',h[0].scene,h[0],{_autoToken:1});await tick();
 if(mode==='cancel')c.__sceneAutoSeq.A++;if(mode==='abort')c.__sceneAutoAbort.A.abort();
 if(mode==='edit')h[0].revisionId='2';if(mode==='delete')h.shift();c.chatHistKey=()=> 'B';
 release('https://img');await p;assert.deepEqual(calls,mode==='switch'?['blob','cap','A']:[]);
});
