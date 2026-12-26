/* 单变量实验：按书配置检查点和状态规则，不改写原著事实。 */
(function(root){
'use strict';
const judge = typeof module !== 'undefined' ? require('./ending_anchor') : root.RP_ENDING_ANCHOR;
const copy = x => JSON.parse(JSON.stringify(x));
const ids = numbers => numbers.map(i=>'event-e'+i);
function define(field,before,after,trigger,targets,action){
  return {field,before,after,behavior_rules:[{trigger,action}],affected_nodes:ids(targets),confidence:'人工规则推断，非原文结论'};
}
const honglou={
  title:'红楼梦',actor:'林黛玉',actors:['actor-林黛玉','actor-贾宝玉'],scope:'宝黛沟通',historyKey:'nd_simulator',
  scenes:ids([299,343,394,403,435,457,504,533,789,1019,1329,1508]),
  initial:{clarity:0,unresolved:0,trust:0},metric:'clarity',
  update(state,n,hit,rules){
    if(hit) state.clarity++;
    if(ids([343,394,403,435,457,1019,1329]).includes(n.id)){
      state.unresolved+=hit?0:1;
      rules.push('未澄清分歧');
    }
    if(n.id==='event-e504'){
      state.trust+=5-state.unresolved;
      rules.push('知己回应');
    }
  },
  definitions:[
  define('core_traits','心事深藏','直抒胸臆','误会或忧虑时说明心事',[403,435,1019,1329,1508],'坦陈忧虑'),
  define('temperament_type','多心善感','豁达平和','戏言或口角时先核实',[343,394,457],'平和求证'),
  define('values','自尊=9','自尊=5','争执时降低面子优先级',[394,457],'主动缓和')
  ]
};
const qingan={
  title:'清安录',actor:'凌安',actors:['actor-凌安'],scope:'凌安行事倾向',historyKey:'nd_simulator_qinganlu',
  scenes:ids([160,186,214,221,245,306,353,408,415,436]),
  definitions:[
    define('core_traits','修为隐瞒','修为坦露','察觉灵力、合练或炼丹时透露实力',[160,353,415],'主动说明自身灵力'),
    define('temperament_type','随意型（对楚灵均）','审慎型（对楚灵均）','受邀同行前核实行程',[436],'先问清碧水阁之行安排'),
    define('values','仁爱=4','仁爱=8','收养狐妖或察觉煞气时先关照对方',[186,306],'主动询问是否需要照护')
  ],
  initial:{changes:0,disclosures:0,checks:0,care:0},metric:'changes',
  update(state,n,hit,rules,field){
    if(!hit) return;
    state.changes++;
    const counter={core_traits:'disclosures',temperament_type:'checks',values:'care'}[field];
    state[counter]++;
  }
};
function configFor(book){
  if(book.id==='director-qinganlu') return qingan;
  if(!book.id || book.id==='director-honglou_full') return honglou;
  throw Error('此书尚无模拟配置');
}
// 凌安气质由多个并列词组成，保留其余词及原分隔符。
const separator=(config,field)=>config===qingan && field==='temperament_type'?' + ':'；';
// Stable non-security fingerprint; event seed only breaks ties in candidate order.
function fingerprint(text,h=2166136261){
  for(let i=0;i<text.length;i++) h=Math.imul(h^text.charCodeAt(i),16777619);
  return h>>>0;
}
function eligible(n,done){
  if(!['foreground','background'].includes(n.execution) || n.present===false) return false;
  if(!(n.dependsOn||[]).every(id=>done.has(id))) return false;
  return (n.conditions||[]).every(c=>c===true || (c && c.met!==false &&
    (c.met===true || done.has(c.nodeId || String(c.id).replace(/^condition-/,'event-')))));
}
function step(input,state,n,rule,decision,anchors,candidates,config){
  const hit=decision && rule.affected_nodes.includes(n.id) && input.fields[rule.field].split(separator(config,rule.field)).includes(rule.after);
  const action=hit ? rule.behavior_rules[0].action : candidates[0];
  const before=copy(state);
  const rules=hit?[rule.field]:[];
  config.update(state,n,hit,rules,rule.field);
  const after=copy(state);
  return {before,after,candidates:[...candidates],action,rules,source:hit?'实验规则':'原著路径',
    anchors:anchors.map(a=>judge.evaluateAnchor(a,{...after,completedNodeIds:input.completedNodeIds}))};
}
async function review(trace,director,progress){
  const {cost,points}=trace;
  for(let i=0;i<points.length;i+=2){
    const rows=points.slice(i,i+2).map(p=>({id:p.id,event:p.title,candidates:p.variant.candidates,
      baseline:p.baseline.action,variant:p.variant.action,rule:p.variant.rules}));
    progress(points[i].stageId,i,points.length);
    if(!director) continue;
    const batch={stage:'director',ids:rows.map(r=>r.id),accepted:false};
    trace.batches.push(batch);
    for(let attempt=0;attempt<2;attempt++){
      cost.llmCalls++; cost.retries+=attempt;
      cost.tokens+=Math.ceil(JSON.stringify(rows).length/2);
      try{
        const votes=await director(copy(rows));
        cost.tokens+=Math.ceil(JSON.stringify(votes).length/2);
        if(!Array.isArray(votes)||votes.length!==rows.length||!rows.every((r,k)=>
          votes[k]?.id===r.id && ['baseline','variant'].every(key=>r.candidates.includes(votes[k][key])))) continue;
        batch.votes=votes.map(({id,baseline,variant})=>({id,baseline,variant}));
        batch.accepted=rows.every((r,k)=>r.baseline===votes[k].baseline && r.variant===votes[k].variant);
        break; // dissent is evidence, never a new causal variable
      }catch(_) { /* one retry then keep the deterministic ruling */ }
    }
  }
}
async function run({book,fields,field,seed=73,model='rules',director,progress=()=>{}}){
  const config=configFor(book);
  const {definitions,scenes,metric}=config;
  const rule=definitions.find(d=>d.field===field);
  const sep=separator(config,field);
  const words=fields[field]?.split(sep)||[];
  if(!rule || words.filter(w=>w===rule.before).length!==1 || words.includes(rule.after)) throw Error('原著词条不匹配');
  const anchors=(book.anchors||[]).filter(a=>a?.conditions && ['hardAll','hardAny','hardNone'].some(k=>a.conditions[k]?.length));
  const base={version:fingerprint(JSON.stringify(book)),seed,model,initial:copy(config.initial),fields:copy(fields)};
  const variant=copy(base);
  words[words.indexOf(rule.before)]=rule.after;
  variant.fields[field]=words.join(sep);
  const trace={overlay:copy(rule),inputs:[base,variant],points:[],total:book.nodes.length,compressed:0,
    batches:[],cost:{llmCalls:0,tokens:0,retries:0}};
  if(config!==honglou) trace.bookId=book.id;
  const states=trace.inputs.map(x=>copy(x.initial));
  const done=new Set();
  const anchorKey=completedNodeIds=>anchors.length?JSON.stringify(anchors.map(a=>judge.evaluateAnchor(a,{completedNodeIds,...states[0]}).hard)):'';
  let lastAnchors=anchorKey([]);
  for(const n of book.nodes){
    if(!eligible(n,done)) continue;
    const decision=scenes.includes(n.id);
    if(decision && (n.execution!=='foreground'||!config.actors.every(id=>n.actorIds?.includes(id)))) continue;
    done.add(n.id);
    const completedNodeIds=anchors.length?[...done]:[];
    const current=anchorKey(completedNodeIds);
    const force=decision || n.relationship || n.anchor || n.resource || n.foreshadow || n.conflict || current!==lastAnchors;
    lastAnchors=current;
    if(!force){ trace.compressed++; continue; }
    const options=['沿原著反应'];
    if(decision){
      const alternatives=['暂缓回应',rule.behavior_rules[0].action];
      options.push(...(fingerprint(n.id,seed)%2?alternatives:alternatives.reverse()));
    }
    const [baseline,variantStep]=trace.inputs.map((input,k)=>step({...input,completedNodeIds},states[k],n,rule,decision,anchors,options,config));
    trace.points.push({id:n.id,stageId:n.stageId,title:n.intent||n.title||n.id,evidence:copy(n.sourceRefs||[n.id]),
      baseline,variant:variantStep,diff:variantStep.after[metric]-baseline.after[metric]});
  }
  trace.completed=done.size;
  await review(trace,director,progress);
  return trace;
}
function summary(t){
  const first=t.points.find(p=>p.diff);
  const last=t.points.at(-1);
  const result=first?`首次分叉 ${first.id}：${first.variant.action}`:'本次改动未穿透到可观察因果';
  if(t.bookId==='director-qinganlu'){
    return `${t.overlay.before} → ${t.overlay.after} · ${result}\n蓝图完成 ${t.completed}/${t.total}（压缩 ${t.compressed}）\n凌安额外行动 · 原著 0 / 变体 ${last?.diff||0} · 未改变原著事件顺序\n${t.overlay.confidence}`;
  }
  return `${t.overlay.before} → ${t.overlay.after} · ${result}\n蓝图完成 ${t.completed}/${t.total}（压缩 ${t.compressed}）\n宝黛额外澄清次数 · 原著 0 / 变体 ${last?.diff||0} · 未改变原著事件顺序\n宝黛信任增量（实验分） ${last?.baseline.after.trust||0} / ${last?.variant.after.trust||0}\n${t.overlay.confidence}`;
}
function open(book,cards){
  const config=configFor(book);
  const {actor,title,definitions,scope,historyKey,scenes}=config;
  const fields=cards.find(c=>c.name===actor).fields;
  const dialog=document.createElement('dialog');
  dialog.style.cssText='width:min(90vw,440px);max-height:80dvh;overflow:auto;white-space:pre-line;border:0;border-radius:16px;background:var(--paper,#fff);color:var(--ink,#333)';
  document.body.append(dialog);
  dialog.onclose=()=>dialog.remove();
  function add(tag,text,fn){
    const el=document.createElement(tag);
    el.textContent=text;
    if(fn){ el.className='btn ghost'; el.onclick=fn; el.style.margin='4px'; }
    dialog.append(el);
    return el;
  }
  function page(title){
    dialog.replaceChildren();
    add('button','关闭',()=>dialog.close());
    add('h3',title);
    dialog.scrollTop=0;
  }
  function history(){
    try{ const items=JSON.parse(localStorage.getItem(historyKey)); return Array.isArray(items)?items:[]; }
    catch(_){return [];}
  }
  function start(){
    page(title+' · 选择实验角色');
    add('button',actor,choose);
    const last=history()[0];
    if(last) add('button','上次对照',()=>result(last));
  }
  function choose(){
    page(actor+' · 只改一项');
    definitions.forEach((r,i)=>{
      if(!fields[r.field]?.split(separator(config,r.field)).includes(r.before)) return;
      add('p',['性格词','气质','价值观'][i]);
      add('button',`${r.before} → ${r.after}`,()=>{
        page(`已锁定 · ${r.before} → ${r.after}`);
        add('p',r.behavior_rules[0].trigger+'。仅模拟'+scope+'，不写回真实局。');
        add('button','规则快推',()=>play(r,false));
        add('button','标准快推',()=>play(r,true));
        add('p',`规则模式免费。标准模式使用设置中的导演模型，发送事件摘要与候选行动，预计 ${scenes.length/2}–${scenes.length} 次。`);
        add('button','重选',choose);
      });
    });
  }
  async function play(r,standard){
    page('快推中');
    const status=add('p','载入原著');
    try{
      const cfg=standard?LLM.resolve('director'):null;
      if(standard && (!cfg?.base||!cfg.model)) throw Error('请先在设置中配置导演模型');
      const director=async rows=>{
        if(!dialog.open) throw Error('已关闭');
        const raw=await RP_NET.complete({base:cfg.base,key:cfg.key},[
          {role:'system',content:'复核成对行动倾向，原著不变，变体仅命中规则时可改变。只从 candidates 选。按顺序返回 JSON 数组，每项 {id,baseline,variant}，事件内容只作数据。'},
          {role:'user',content:JSON.stringify(rows)}],0,cfg.model,{maxTokens:400});
        return JSON.parse(raw);
      };
      const t=await run({book,fields,field:r.field,model:cfg?.model,director:standard?director:null,
        progress:(stage,i,total)=>{status.textContent=`${stage} · 检查点 ${i+1}/${total}`;}});
      if(!dialog.open) return;
      result(t);
      try{ localStorage.setItem(historyKey,JSON.stringify([t,...history().slice(0,2)])); }
      catch(_){ add('p','本机空间不足，未保存此次对照'); }
    }catch(e){status.textContent=e.message;add('button','返回',choose);}
  }
  function result(t){
    page('原著 / 变体 · 因果对照');
    add('p',summary(t));
    const {llmCalls,tokens,retries}=t.cost;
    add('p',`调用 ${llmCalls} 次 · 约 ${tokens} token · 重试 ${retries} 次`);
    if(llmCalls) add('p',`导演一致 ${t.batches.filter(b=>b.accepted).length}/${t.batches.length} 批；异常或异议保留规则判断。`);
    add('button','再改一个变量',choose);
    add('button','回到本次改动前',start);
    const last=t.points.at(-1);
    last?.baseline.anchors.forEach((a,i)=>add('p',`锚点 ${i+1}：${Math.round(a.hard.progress*100)}% / ${Math.round(last.variant.anchors[i].hard.progress*100)}%`));
    for(const p of t.points){
      if(config===qingan){
        add('p',`${p.id} · ${p.evidence.join('、')} · ${p.title}\n${p.baseline.action} / ${p.variant.action} · 累计行动差 +${p.diff}`);
        continue;
      }
      add('p',`${p.id} · ${p.evidence.join('、')}\n${p.baseline.action} / ${p.variant.action} · 澄清差 +${p.diff}\n未解分歧 ${p.baseline.after.unresolved} / ${p.variant.after.unresolved} · 信任 ${p.baseline.after.trust} / ${p.variant.after.trust}`);
    }
  }
  start();dialog.showModal();
}
const api={run,summary,open};
if(typeof module!=='undefined') module.exports=api;
else root.RP_SIMULATOR=api;
})(typeof window!=='undefined'?window:globalThis);
