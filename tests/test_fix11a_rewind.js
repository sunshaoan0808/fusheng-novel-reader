const fs=require('fs'),vm=require('vm'),assert=require('assert');
const src=fs.readFileSync('www/js/app_saves.js','utf8');
const code=src.slice(src.indexOf('window.rewindMsg ='),src.indexOf('window.renameSaveSlot ='));
async function run(fail){
 const history=[{role:'assistant',mid:'a',ts:Date.now(),content:'anchor'},{role:'assistant',mid:'b',ts:Date.now(),scene:{img:'data:image/png;base64,eA=='},cgImg:'old',cgImgStatus:'valid'}];
 const before=JSON.stringify(history), data={};let saved;
 const ctx={console,Date,CHAT:{mode:'single',runId:'r',name:'n'},getHist:()=>history.slice(),chatHistKey:()=> 'k',snapRewindIdx:(h,i)=>i,rewindCheck:()=>({ok:true}),uiConfirm:async()=>true,rpToast:()=>{},uiMessage:()=>{},savesKey:()=> 's',readSavesForUpdate:()=>({ok:true,list:[],raw:null}),getBranchSrc:()=>({}),currentSingleSnap:()=>null,RP_MEM:{get:()=>null},getPlot:()=>null,savesStoreSet:(k,v)=>{if(fail)throw Error('quota');data[k]=v;},savesStoreGet:k=>data[k],undoSaveSnapshot:()=>'',restoreStateForRewind:()=>({restored:false}),saveHist:(k,h)=>{saved=h;},setBranchSrc:()=>{},renderChat:()=>{},RP_SCENEIMG:{invalidateMessageImages:m=>{delete m.scene.img;delete m.cgImg;m.cgImgStatus='invalid';}}};ctx.window=ctx;
 vm.createContext(ctx);vm.runInContext(code,ctx);await ctx.rewindMsg(0);
 assert.equal(JSON.stringify(history),before,'P0-01 shared history mutated');
 if(!fail){const branch=JSON.parse(data.s)[0];assert.equal(branch.history[0].cgImg,'old');assert.ok(branch.history[0].scene.img);assert.equal(saved.length,1);}
}
(async()=>{await run(false);await run(true);console.log('P0-01: 2 cases pass');})().catch(e=>{console.error(e);process.exit(1)});
