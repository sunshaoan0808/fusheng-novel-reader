const fs=require('fs'),vm=require('vm'),assert=require('assert');
const mode=process.argv[2]||'checkin';
function env(file){const data={};let fail=false;const c={console,Date,Math,JSON,localStorage:{getItem:k=>data[k]??null,setItem(k,v){if(fail)throw Error('quota');data[k]=String(v);}},window:{}};c.window=c;vm.createContext(c);vm.runInContext(fs.readFileSync(file,'utf8'),c);return {c,data,reject:v=>fail=v};}
if(mode==='checkin'){
 const e=env('www/rp/checkin.js'),a=vm.runInContext('RP_CHECKIN',e.c);
 for(const raw of ['{broken','[]','null','{"bad":1}']){e.data.nd_checkin_v1=raw;assert.strictEqual(a.checkin().ok,false,raw);assert.strictEqual(e.data.nd_checkin_v1,raw);}
 delete e.data.nd_checkin_v1;e.reject(true);assert.strictEqual(a.checkin().ok,false);assert.strictEqual(a.hasToday(),false);e.reject(false);assert.strictEqual(a.checkin().isNew,true);assert.strictEqual(a.total(),1);assert.strictEqual(a.checkin().isNew,false);
}
if(mode==='ambient'){
 const e=env('www/rp/ambient.js'),a=vm.runInContext('RP_AMBIENT',e.c),now=new Date(2026,5,1,12).getTime();
 for(const raw of ['{broken','[]','null','{"chars":[]}']){e.data.nd_ambient_v1=raw;a.openAbsence('k',now);a.markSent('c',now);assert.strictEqual(e.data.nd_ambient_v1,raw);assert.strictEqual(a.eligibility('k','c',now,99,1e12).ok,false);assert.strictEqual(a.lettersEligible('k','c',now,99,1e12).ok,false);}
 delete e.data.nd_ambient_v1;assert.strictEqual(a.openAbsence('k',now),0);assert.strictEqual(a.eligibility('k','c',now,99,1e12).ok,true);
}
if(mode==='ngplus'){
 const src=fs.readFileSync('www/js/app_plotline.js','utf8');const part=src.slice(src.indexOf('window.ngPlusRestart ='),src.indexOf('/* K16'));
 let unlocked=0,started=0;const c={console,window:{},RP_PLOTRUN:{listStages:()=>[]},rpToast(){},achvUnlock(){unlocked++},plotlineStart(){started++}};vm.createContext(c);vm.runInContext(part,c);c.window.ngPlusRestart('missing');assert.strictEqual(unlocked,0);assert.strictEqual(started,0);c.RP_PLOTRUN.listStages=()=>[{id:'s'}];c.window.ngPlusRestart('book');assert.strictEqual(unlocked,1);assert.strictEqual(started,1);
}
if(mode==='switches'){
 const e=env('www/rp/heartbeat.js'),hb=vm.runInContext('RP_HB',e.c);e.c.RP_HB=hb;e.c.__studyUI={};e.c.renderStudy=()=>{};e.c.studyNotice=()=>{};const src=fs.readFileSync('www/js/app_study.js','utf8');vm.runInContext(src.slice(src.indexOf('function studyHbRemindOn'),src.indexOf('/* 主动消息里的同修入口')),e.c);
 e.data.nd_hb_cfg='{broken';e.c.studySetHbRemind(false);assert.strictEqual(e.data.nd_hb_cfg,'{broken');assert(!e.c.__studyUI.notice.includes('已关闭'));
 delete e.data.nd_hb_cfg;e.reject(true);e.c.studySetHbRemind(false);assert(!e.c.__studyUI.notice.includes('已关闭'));
 e.c.ND_STUDY={setReviewChatOn:()=>({ok:false,durableSaved:false})};e.c.studySetReviewChat(false);assert(!e.c.__studyUI.notice.includes('已关闭'));
}
if(mode==='cards'){
 const e=env('www/rp/cardwriter.js'),a=vm.runInContext('RP_WRITER',e.c);e.data.nd_custom_chars='[{"name":"A"}]';let synced=0;e.c.RP_STORE={cacheSet(){synced++},syncBig(){synced++}};e.reject(true);assert.throws(()=>a.saveCustomChars([{name:'B'}]),/保存失败/);assert.throws(()=>a.quickFinish('B',{fields:{}}),/保存失败/);assert.strictEqual(synced,0);assert.strictEqual(JSON.parse(e.data.nd_custom_chars)[0].name,'A');
}
if(mode==='cancel'){
 const src=fs.readFileSync('www/js/app_plotline.js','utf8');const start=src.indexOf('if(r.aborted || r.stale || r.failed) return false;');assert(start>=0);const boundary=src.slice(start,src.indexOf('/*',start+2));
 for(const r of [{aborted:true},{failed:true},{stale:true}]){const fn=new Function('isGroupHost','r',boundary+';return true;');assert.strictEqual(fn(false,r),false);}
 assert(/return \{history: h, aborted: aborted, failed: failed/.test(fs.readFileSync('www/rp/chat.js','utf8')));
}
if(mode==='group'){
 const e=env('www/rp/group.js'),a=vm.runInContext('RP_GROUP',e.c);e.reject(true);assert.strictEqual(a.setMuted('r','A',true),false);assert.strictEqual(a.setOrder('r','g','list'),false);assert.strictEqual(a.addRel('r','g','A','B','friend'),false);e.reject(false);e.data.nd_grel_r_g='{broken';assert.strictEqual(a.addRel('r','g','C','D','friend'),false);assert.strictEqual(e.data.nd_grel_r_g,'{broken');delete e.data.nd_grel_r_g;assert.strictEqual(a.addRel('r','g','C','D','friend'),true);
}
if(mode==='achievements'){
 const e=env('www/rp/achieve.js'),a=vm.runInContext('RP_ACHV',e.c);e.data.nd_achv='{broken';assert.strictEqual(a.count(),null);assert(a.list().every(x=>x.unlocked===null));assert.strictEqual(e.data.nd_achv,'{broken');
}
if(mode==='traces'){
 const e=env('www/rp/lifesim.js'),a=vm.runInContext('RP_LIFESIM',e.c);e.data.nd_lifesim_v1=JSON.stringify({k:{traces:{B:{text:'旧事'}}}});const before=e.data.nd_lifesim_v1;const p=a.prepareSeek('k','你好',{names:['B'],present:['B']});assert(p.note.includes('旧痕'));assert.strictEqual(e.data.nd_lifesim_v1,before);assert.strictEqual(p.commit(),true);assert(!JSON.parse(e.data.nd_lifesim_v1).k.traces.B);
}
if(mode==='letters'){
 const e=env('www/rp/ambient.js'),a=vm.runInContext('RP_LETTERS',e.c);e.data.nd_letters_v1=JSON.stringify({chats:{k:{list:[{id:'L',text:'hello'}]}}});let hist=[],writes=0;e.c.CHAT={mode:'single',runId:'r',name:'A'};e.c.chatHistKey=()=> 'k';e.c.getHist=()=>hist;e.c.saveHist=(k,h)=>{hist=h;writes++;return {durableSaved:true}};e.reject(true);assert.strictEqual(a.markAccepted('k','L'),false);assert.strictEqual(a.acceptLetter('L'),false);assert.strictEqual(a.acceptLetter('L'),false);assert.strictEqual(hist.length,1);assert.strictEqual(writes,1);
}
if(mode==='groupHeartbeat'){
 const src=fs.readFileSync('www/js/app_chat_settings.js','utf8');const part=src.slice(src.indexOf('function hbTargetChat()'),src.indexOf('function renderHbLog()'));let history=[{role:'user',content:'hi'}];const key='nd_group_v2:'+encodeURIComponent(JSON.stringify(['book_full',['A','B']]));const c={console,Date,CHAT:{mode:'group',runId:'book_full',members:['A','B']},chatHistKey:()=>key,getHist:()=>history,getHistSafe:()=>history,saveHist(k,h){history=h;return {durableSaved:true}}};c.window=c;vm.createContext(c);vm.runInContext(part,c);const t=c.hbTargetChat();assert.strictEqual(t.name,'A');assert.strictEqual(c.hbDeliver(t,{ok:true,need:true,message:'hello'}),true);assert.strictEqual(history.at(-1).speaker,'A');
}
if(mode==='reviewKeys'){
 const src=fs.readFileSync('www/rp/study_settle.js','utf8');const part=src.slice(src.indexOf('function reviewGroupKey('),src.indexOf('function reviewGroupRegKey('));const c={};vm.createContext(c);vm.runInContext(part,c);const key='nd_group_v2:'+encodeURIComponent(JSON.stringify(['book_full',['A_1','B']]));assert.strictEqual(c.reviewGroupKey('book_full',['B','A_1']),key);assert.deepStrictEqual(Array.from(c.reviewMembersOfKey(key,'book_full')),['A_1','B']);assert.strictEqual(c.reviewMembersOfKey(key,'other').length,0);
}
if(mode==='reviewStorage'){
 const src=fs.readFileSync('www/rp/study_settle.js','utf8');const c={console,rawGetKey:()=>null,rawSetKey:()=>{throw Error('must not fallback')},getHist:()=>{throw Error('not warmed')},saveHist:()=>({durableSaved:false})};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('function reviewHistRead('),src.indexOf('/* 群聊建群')),c);assert.strictEqual(c.reviewHistRead('k'),null);assert.strictEqual(c.reviewHistWrite('k',[]),false);
}
if(mode==='recent'){
 const src=fs.readFileSync('www/js/app_chat_settings.js','utf8');const e=env('www/rp/checkin.js');e.c.__DATA__={index:[{run_id:'shuihu_full'}]};vm.runInContext(src.slice(src.indexOf('const LASTCHAT_IDX_KEY'),src.indexOf('function usernameOf()')),e.c);const k='nd_chat_shuihu_full_A_B',h=[{ts:123}];e.c.lastChatIndexUpdate(k,h,JSON.stringify(h));assert.strictEqual(JSON.parse(e.data.nd_lastchat_idx).name,'A_B');e.c.RP_STORE={getSync:()=>JSON.stringify(h)};assert.strictEqual(e.c.lastChatInfo().key,k);
 const g='nd_group_v2:'+encodeURIComponent(JSON.stringify(['shuihu_full',['A_B','C']]));e.c.lastChatIndexUpdate(g,[{ts:456}],JSON.stringify([{ts:456}]));assert.strictEqual(JSON.parse(e.data.nd_lastchat_idx).name,'A_B、C');e.c.RP_STORE.getSync=()=>JSON.stringify([{ts:456}]);assert.strictEqual(e.c.lastChatInfo().runId,'shuihu_full');
}
if(mode==='heartbeatLog'){
 (async()=>{const e=env('www/rp/heartbeat.js'),a=vm.runInContext('RP_HB',e.c);const r=await a.runCheck({charName:'A',complete:async()=>'{"need":true,"message":"hello"}'});assert.strictEqual(a.getCfg().log.at(-1).send,false);assert.strictEqual(a.markDelivered(r.logId),true);assert.strictEqual(a.getCfg().log.at(-1).send,true);})().catch(e=>{console.error(e);process.exitCode=1});
}
if(mode==='notifyReceipt'){
 const src=fs.readFileSync('www/js/app_chat_settings.js','utf8');const c={window:{},localStorage:{getItem:()=>'{"on":true,"lastFired":0}',setItem(){}},NOTIFY_KEY:'k',parseNotifyCfg:()=>({on:true,hours:1,lastFired:0}),lastChatInfo:()=>({name:'A',ts:1}),renderNotifyText:()=>'',usernameOf:()=>'',saveNotifyCfg:()=>true,Date};c.window=c;c.Android={notifyLocal:()=>false};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('window.maybeRecallNotify ='),src.indexOf('/* 原生 onResume')),c);assert.strictEqual(c.maybeRecallNotify(),false);
 assert(fs.readFileSync('android/src/com/ling/novelreader/MainActivity.java','utf8').includes('public boolean notifyLocal('));
}
if(mode==='reviewReply'){
 (async()=>{const src=fs.readFileSync('www/js/app_plotline.js','utf8');let judged=0,history=[];const c={console,Date,chatHistKey:()=> 'k',getHist:()=>history,nextMsgId:()=> 'm1',saveHist:()=>({durableSaved:false}),rpToast(){},ND_STUDY:{reviewAnswer(){judged++}},renderChat(){},setStreaming(){}};vm.createContext(c);vm.runInContext(src.slice(src.indexOf('async function studyReviewGroupReply('),src.indexOf('/* 前台决策点补生成')),c);assert.strictEqual(await c.studyReviewGroupReply({lessonId:'l'},'hello'),false);assert.strictEqual(judged,0);assert.strictEqual(history.length,0);})().catch(e=>{console.error(e);process.exitCode=1});
}
console.log('PASS fix13a',mode);
