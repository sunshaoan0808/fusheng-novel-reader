/* Execute the real group generator with real classic/ST prompt builders; network is captured. */
const fs = require('fs'), vm = require('vm'), assert = require('assert');
const source = fs.readFileSync(process.env.CHAT_SOURCE || 'www/rp/chat.js','utf8');
const generator = source.slice(source.indexOf('async function genOneSpeaker('), source.indexOf('/* 群聊重生最后一条'));
const injector = source.slice(source.indexOf('function injectTailSystem('), source.indexOf('function injectTailSystem(') + source.slice(source.indexOf('function injectTailSystem(')).indexOf('\n}') + 2);
function context(){
  const ctx = {console, setTimeout, clearTimeout, localStorage:{getItem:()=>null,setItem(){}},window:null};
  ctx.window=ctx; vm.createContext(ctx);
  for(const file of ['lorebook','prompt','preset','group']) vm.runInContext(fs.readFileSync(`www/rp/${file}.js`,'utf8'),ctx);
  Object.assign(ctx, {
    cardOrEmpty:()=>({name:'甲',fields:{core_identity:'掌柜'},postHistoryInstructions:'卡片尾部约束'}),
    findCard:()=>null, varScopeFor:()=> 'scope', stageCardFor:(r,n,c)=>c, stageAutoCtx:()=>({}),
    temporalFor:async()=>null, apexFor:async()=>null, arcTextFor:()=>'', stageTextFor:()=>'',
    promptWorldbook:()=>[], memCtxFor:()=>null, mapHistory:h=>h,
    RP_MEM:{maybeAnalyze:async()=>{},renderPrompt:()=>'',get:()=>({})},
    RP_TASKS:{maybeRun:async()=>{},renderPrompt:()=>''}, RP_PERSONA:{resolve:()=>null,renderText:()=>''},
    buildChapterInstr:()=>'', optCardsInstr:()=> '剧情选项测试指令',
    RP_NET:{complete:async(c,m)=>{ctx.captured=JSON.parse(JSON.stringify(m));return '甲说：好。';}},
    applyRegex:r=>r,getRegex:()=>[],newMsg:(role,content)=>({role,content}),
  });
  vm.runInContext(injector + '\n' + generator,ctx);
  return ctx;
}
const stPreset={name:'ST测试',prompts:[
  {name:'总则',role:'system',content:'ST总则',enabled:true},
  {name:'历史',identifier:'chatHistory',marker:true,enabled:true},
]};
(async()=>{
  let pass=0;
  for(const st of [false,true]) for(const host of [false,true]){
    const ctx=context(); let preview='';
    const opts={hostMode:host,draftOnly:true,stream:false,oocOn:false,wireZones:false,optCards:true,
      autoContinue:true,autoPrevName:'乙',extraPrompt:'本轮掷骰测试约束',
      onSystem:s=>{preview=s;}};
    const budget={maxContext:32768}; if(st) budget.stPreset=stPreset;
    const r=await ctx.genOneSpeaker('r',{novel:'测试书'},['甲','乙'],'甲', '你好', [],opts,budget,{}).catch(e=>{throw e;});
    assert(r.draft);
    const ms=ctx.captured, text=ms.map(m=>m.content).join('\n');
    const boundary=ms.findIndex(m=>m.content.includes('【玩家行动铁律】'));
    assert(boundary >= 0,`ST=${st}, host=${host}: hard boundary lost`);
    assert(text.includes('卡片尾部约束'),'card post-history lost');
    assert(text.includes('本轮掷骰测试约束'),'extra prompt lost');
    assert(text.includes('剧情选项测试指令'),'options lost');
    assert(text.includes('自动接话'),'group instructions absent');
    assert(ms.findIndex(m=>m.content.includes('自动接话')) < boundary,'group instruction must precede hard boundary');
    assert(ms.slice(boundary).every(m=>m.role === 'system'),'boundary remains in trailing system segment');
    assert(preview.includes('【玩家行动铁律】'),'preview must include actual tail');
    if(host) assert(text.includes('主持人手动控场'));
    pass++;
  }
  console.log(`group_prompt_boundary: ${pass} classic/ST × normal/host cases pass`);
})().catch(e=>{console.error(e);process.exitCode=1;});
