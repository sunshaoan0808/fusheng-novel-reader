/* 真实命令/宿主/引擎函数行为回归；ASST_REWRITE_OLD=1 从基线读取生产代码。 */
const fs = require('fs'), vm = require('vm'), cp = require('child_process');
const src = p => process.env.ASST_REWRITE_OLD ? cp.execFileSync('git', ['show', 'b9e4c04:'+p], {encoding:'utf8'}) : fs.readFileSync(p,'utf8');
let pass=0, fail=0;
const t=(n,c)=>{c?pass++:fail++; console.log((c?'PASS ':'FAIL ')+n);};
const idea='让她拒绝邀约，独自调查密信';
(async()=>{
  const c={console,CHAT:{name:'她'}, regenMsg:async x=>{c.seen=x; return false;}}; c.window=c;
  vm.createContext(c); vm.runInContext(src('www/rp/commands.js'),c);
  const cmd=c.RP_COMMANDS.list().find(x=>x.id==='chat_regen');
  const out=await cmd.run({instruction:idea});
  t('命令将用户思路传给宿主',c.seen===idea);
  t('命令不把失败报成成功',/失败|未完成/.test(out)&&!out.startsWith('已重生'));
  t('命令描述及确认摘要展示改写思路',cmd.args.includes('instruction')&&cmd.summary({instruction:idea}).includes(idea));
  t('原生工具 schema 暴露 instruction',/chat_regen:.*instruction/.test(src('www/rp/toolreg.js')));

  const state={h:[{role:'user',content:'邀请她同行'},{role:'assistant',content:'旧回复',extraPrompt:'旧骰签'}], opts:null};
  const a={console,STREAMING:false,document:{getElementById:()=>null},CHAT:{mode:'single',runId:'r',name:'她'},
    getCfg:()=>({}),getRpCfg:()=>({}),chatHistKey:()=> 'k', getHist:()=>state.h,
    getChatOpt:()=>({}),setStreaming:()=>{},streamSignal:()=>({}),getChapterIdx:()=>0,
    diceInstrFor:()=> '骰签',activePlotOutline:()=>'',scenarioInstr:()=>'',getSceneText:()=>'',resolveStPreset:()=>'',
    streamToken:()=>{},saveHist:(k,h)=>{state.h=h;},achvUnlock:()=>{},rpToast:()=>{},renderChat:()=>{},
    RP:{regenerate:async(r,n,o)=>{state.opts=o;return {history:o.history};}}};a.window=a;
  vm.createContext(a);const app=src('www/js/app_plotline.js');
  vm.runInContext(app.slice(app.indexOf('window.regenMsg ='),app.indexOf('/* 指定位置重生')),a);
  await a.regenMsg(idea);
  t('宿主透传独立改写指令',state.opts&&state.opts.rewriteInstruction===idea);
  a.RP.regenerate=async()=>{throw Error('离线');};
  t('宿主生成异常返回失败',await a.regenMsg(idea)===false);
  a.STREAMING=true; t('宿主忙碌返回失败',await a.regenMsg(idea)===false);a.STREAMING=false;

  let sent=[],blocked=false,reply='她拒绝邀约，拆开密信。';
  const e={console,window:{__DATA__:{runs:{r:{novel:'书'}}}},synthRunFor:()=>null,cardOrEmpty:()=>({}),cardTempOf:(c,t)=>t,
    RP_MEM:{get:()=>({}),renderPrompt:()=>''},RP_TASKS:{renderPrompt:()=>''},RP_PERSONA:{renderText:()=>'',resolve:()=>({})},
    softPrep:async(ms,n,s,f)=>f(),temporalFor:()=>null,apexFor:()=>null,arcTextFor:()=>'',stageCardFor:(r,n,c)=>c,
    stageAutoCtx:()=>({}),promptWorldbook:()=>[],memCtxFor:()=>({}),stageTextFor:()=>'',mapHistory:h=>h,
    RP_PROMPT:{buildMessages:(c,o)=>({messages:[{role:'system',content:o.extraPrompt},...o.history],stats:{},preview:''})},
    buildChapterInstr:()=>'',RP_NET:{stream:async(c,ms)=>{sent=ms;return reply;}},RP_OOC:{check:()=>blocked}};
  vm.createContext(e);const engine=src('www/rp/chat.js');
  vm.runInContext(engine.slice(engine.indexOf('async function regenerate('),engine.indexOf('\nfunction swipe(')),e);
  const h=[{role:'user',content:'邀请她同行'},{role:'assistant',content:'旧回复',extraPrompt:'旧骰签'}];
  await e.regenerate('r','她',{history:h,rewriteInstruction:idea});
  t('模型 prompt 同时包含用户思路和旧骰签',sent.some(m=>m.content.includes(idea))&&sent.some(m=>m.content.includes('旧骰签')));
  t('成功替换原回复并选中新候选',h[1].content===reply&&h[1].candidates[h[1].ci]===reply&&h[1].candidates[0]==='旧回复');
  blocked=true; let rejected=false;try{await e.regenerate('r','她',{history:h,rewriteInstruction:idea});}catch(x){rejected=true;}
  t('OOC 拒绝不能静默保持旧回复并报成功',rejected&&h[1].content===reply);
  blocked=false;reply=h[1].content;rejected=false;try{await e.regenerate('r','她',{history:h,rewriteInstruction:idea});}catch(x){rejected=true;}
  t('无新内容不能报成功',rejected);
  reply='';rejected=false;try{await e.regenerate('r','她',{history:h,rewriteInstruction:idea});}catch(x){rejected=true;}
  t('空回复不得覆盖旧消息',rejected&&h[1].content==='她拒绝邀约，拆开密信。');
  console.log(`${pass} pass, ${fail} fail`);process.exitCode=fail?1:0;
})().catch(e=>{console.error(e);process.exitCode=1;});
