const assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const kv=new Map(), cfg={key:'test'}, book={outline_md:'# 大纲标记',foreshadowing:[{hook:'伏笔标记',setup_chunk:'ch009'}]};
const A={runId:'A',spoiler:{stageIdx:0,chunkMax:1}}, B={...A,runId:'B'};
let rpCfg={directorStyle:'old'};
const c={console,setTimeout,clearTimeout,__DATA__:{runs:{A:book,B:book}},
  localStorage:{getItem:k=>kv.get(k)??null,setItem:(k,v)=>kv.set(k,v),removeItem:k=>kv.delete(k)},
  RP_DIRECTOR:{STYLES:{slowburn:{name:'慢热'}}}, getRpCfg:()=>rpCfg,saveRpCfg:v=>{rpCfg=v;}};
c.window=c;vm.createContext(c);
vm.runInContext(fs.readFileSync('www/rp/assistant.js','utf8'),c);
const asst=c.ASSISTANT, main=asst.currentSessionId(), llm=async()=> '完成。';
function chat(ctx,...calls){return asst.chat('请处理',cfg,llm,ctx,{callChatEx:async()=>calls.length?{calls:[calls.shift()]}:{text:'完成。'}});}
(async()=>{
  const {get_outline:ol,search_foreshadow:fs}=asst._tools;
  assert.match(ol.run({},A),/防剧透/);
  assert.match(ol.run({runId:'B'},A),/大纲标记/);
  assert.doesNotMatch(fs.run({},A),/伏笔标记/);
  assert.match(fs.run({runId:'B'},A),/伏笔标记/);
  assert.equal(asst.explainSpoiler(A,{runId:'B',chapter:9,total:12}).evidence.locked,false);
  await asst.chat('不怕剧透',null,llm,A);
  assert.equal(asst.isSpoilerUnlocked(A),true);
  assert.match(ol.run({},A),/大纲标记/);
  assert.match(ol.run({},B),/防剧透/);
  let sys;
  await asst.chat('你好',cfg,llm,B,{callChatEx:async(_cfg,msgs)=>{sys=msgs[0].content;return {text:'完成。'};}});
  assert.doesNotMatch(sys,/用户已明确不介意剧透/);
  await chat(A,{name:'make_plan',args:{steps:['主会话计划']}});
  assert.equal(asst.getPlan().steps[0].text,'主会话计划');
  assert.ok((await chat(A,{name:'director_set_style',args:{style:'slowburn'}})).pending);
  assert.ok((await asst.execPending(null,llm,A)).undoLabel);
  assert.equal(asst.undoDepth(),1);
  const s=asst.newSession('另一会话');
  assert.match(ol.run({},A),/防剧透/);
  assert.equal(asst.getPlan(),null);
  assert.equal(asst.undoDepth(),0);
  await chat(A,{name:'make_plan',args:{steps:['另一会话计划']}});
  assert.ok(asst.switchSession(main));
  assert.equal(asst.getPlan().steps[0].text,'主会话计划');
  assert.equal(asst.undoDepth(),1);
  assert.match(ol.run({},A),/大纲标记/);
  await asst.chat('不怕剧透',null,llm,B);
  asst.clearHistory(A);
  assert.match(ol.run({},A),/防剧透/);
  assert.match(ol.run({},B),/大纲标记/);
  assert.ok(asst.switchSession(s.id));
  assert.equal(asst.getPlan().steps[0].text,'另一会话计划');
  assert.equal(asst.undoDepth(),0);
  assert.match(ol.run({},B),/防剧透/);
  console.log('asst_spoiler_scope: cross-book, unlock/clear, plan and undo isolation pass');
})().catch(e=>{console.error(e);process.exitCode=1;});
