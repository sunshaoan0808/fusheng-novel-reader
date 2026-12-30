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
  // 分歧积累至清虚观口角前：一次澄清且未解不超过三次才改道。
  gates:{'event-e457':{conditions:[{path:'clarity',op:'>=',value:1},{path:'unresolved',op:'<=',value:3}],
    event:'先说明疑虑，暂缓摔玉剪穗（模拟改道）',delta:{unresolved:-1}}},
  terminal:{label:'误会消解走向',otherwise:'分歧仍存走向',conditions:[
    {path:'clarity',op:'>=',value:2},{path:'unresolved',op:'<=',value:4},{path:'trust',op:'>=',value:2}]},
  counterparts:Object.fromEntries(ids([299,343,394,403,435,457,504,533,789,1019,1329,1508]).map(id=>[id,
    {actor:'贾宝玉',baseline:'沿原著沟通，未新增澄清',variant:'听取心事，愿意解释',delta:{trust:1}}])),
  update(state,n,hit,rules,field,rerouted){
    if(hit) state.clarity++;
    if(!rerouted && ids([343,394,403,435,457,1019,1329]).includes(n.id)){
      state.unresolved+=hit?0:1;
      if(!hit) rules.push('未澄清分歧');
    }
    // 知己回应的信任变化在 reaction 阶段记账。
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
  initial:{changes:0,disclosures:0,checks:0,care:0,rapport:0},metric:'changes',
  gates:{
    'event-e214':{conditions:[{path:'disclosures',op:'>=',value:1}],event:'出门前先向母亲说明灵力准备（模拟改道）',delta:{rapport:1}},
    'event-e221':{conditions:[{path:'care',op:'>=',value:1}],event:'告别时先商量小狐照护（模拟改道）',delta:{rapport:1}},
    'sim-qingan-invitation-response':{conditions:[{path:'checks',op:'>=',value:1}],event:'核实行程后再答复邀约（模拟后续）',delta:{rapport:1}}
  },
  followup:{after:'event-e436',id:'sim-qingan-invitation-response',title:'邀约答复（模拟后续，非原著新增事件）'},
  terminal:{label:'沟通准备充分走向',otherwise:'沟通准备不足走向',conditions:[
    {path:'changes',op:'>=',value:1},{path:'rapport',op:'>=',value:2}]},
  // 对象及反应均为人工关系规则；单人节点只推演随后告知，不伪称现场对白。
  counterparts:{
    'event-e160':{actor:'凌清寒（随后告知，模拟）',baseline:'未新增灵力说明',variant:'听取儿子的灵力说明',delta:{rapport:1}},
    'event-e186':{actor:'小狐',baseline:'接受收养，未新增照护询问',variant:'接受照护关切',delta:{rapport:1}},
    'event-e214':{actor:'凌清寒',baseline:'同意出门',variant:'听取准备后同意出门',delta:{}},
    'event-e221':{actor:'凌清寒',baseline:'母子告别',variant:'听取照护安排后告别',delta:{}},
    'event-e245':{actor:'苏清婉',baseline:'结伴，奴印问题未解',variant:'结伴，奴印问题未解',delta:{}},
    'event-e306':{actor:'苏清婉',baseline:'坦言煞气残留',variant:'接受照护询问',delta:{rapport:1}},
    'event-e353':{actor:'苏清婉',baseline:'合力运功',variant:'听取灵力说明后配合',delta:{rapport:1}},
    'event-e408':{actor:'苏清婉（丹房同行）',baseline:'陪同炼丹',variant:'陪同炼丹',delta:{}},
    'event-e415':{actor:'苏清婉',baseline:'接受灵力',variant:'听取灵力说明后接受',delta:{rapport:1}},
    'event-e436':{actor:'楚灵均',baseline:'提出同行邀约',variant:'回应行程核实',delta:{rapport:1}},
    'sim-qingan-invitation-response':{actor:'楚灵均',baseline:'等待邀约答复（模拟）',variant:'按核实后的行程继续商量（模拟）',delta:{}}
  },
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
function checksFor(conditions,state){
  return conditions.map(c=>({...c,actual:state[c.path],met:judge.evaluateCondition({type:'value',...c},state)}));
}
function applyDelta(state,delta){
  Object.entries(delta).forEach(([key,value])=>{state[key]+=value;});
}
function step(input,state,n,rule,decision,anchors,candidates,config){
  const hit=decision && rule.affected_nodes.includes(n.id) && input.fields[rule.field].split(separator(config,rule.field)).includes(rule.after);
  const before=copy(state);
  const gate=config.gates[n.id];
  const checks=gate?checksFor(gate.conditions,before):[];
  const taken=!!gate && checks.every(c=>c.met);
  const branch=gate?{taken,checks,delta:taken?copy(gate.delta):{},reason:checks.map(c=>`${c.path}=${c.actual} ${c.op} ${c.value}：${c.met?'满足':'未满足'}`).join('；')}:null;
  const event=taken?gate.event:(n.intent||n.title||n.id);
  const action=taken?gate.event:(hit ? rule.behavior_rules[0].action : candidates[0]);
  const rules=hit?[rule.field]:[];
  config.update(state,n,hit,rules,rule.field,taken);
  if(taken){ applyDelta(state,gate.delta); rules.push('状态门改道'); }
  const reactionRule=config.counterparts[n.id];
  let reaction=null;
  if(reactionRule){
    const reactionBefore=copy(state);
    const delta=hit?copy(reactionRule.delta):{};
    if(config===honglou && n.id==='event-e504'){
      delta.trust=5-state.unresolved;
      rules.push('知己回应');
    }
    applyDelta(state,delta);
    const label=config===honglou && n.id==='event-e504'?
      (delta.trust>0?'知己回应，既有澄清使信任增进':'知己回应，未解分歧抵消信任增量'):
      (hit||taken)?reactionRule.variant:reactionRule.baseline;
    reaction={actor:reactionRule.actor,label,
      source:'人工关系规则推断，非原著对白',before:reactionBefore,delta,after:copy(state)};
  }
  const after=copy(state);
  return {before,after,candidates:[...candidates,...(taken?[action]:[])],action,event,branch,reaction,rules,
    source:taken?'状态分叉（模拟）':hit?'实验规则':'原著路径',
    anchors:anchors.map(a=>judge.evaluateAnchor(a,{...after,completedNodeIds:input.completedNodeIds}))};
}
function terminal(states,anchors,completedNodeIds,config){
  const kind=anchors.length?'原有锚点条件':'状态阈值派生判定（非原著结局）';
  const results=states.map(state=>{
    const evaluated=anchors.map(a=>judge.evaluateAnchor(a,{...state,completedNodeIds}));
    const checks=checksFor(config.terminal.conditions,state);
    return {state:copy(state),anchors:evaluated,checks:anchors.length?[]:checks,
      direction:anchors.length?`锚点达成 ${evaluated.filter(a=>a.hardPass).length}/${anchors.length}`:
        checks.every(c=>c.met)?config.terminal.label:config.terminal.otherwise};
  });
  return {kind,baseline:results[0],variant:results[1]};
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
    if(config.followup?.after===n.id){
      const extra={...config.followup,stageId:n.stageId};
      const pair=trace.inputs.map((input,k)=>step({...input,completedNodeIds},states[k],extra,rule,false,anchors,['等待邀约答复（模拟）'],config));
      trace.points.push({id:extra.id,stageId:n.stageId,title:extra.title,evidence:copy(n.sourceRefs||[n.id]),
        simulated:true,baseline:pair[0],variant:pair[1],diff:pair[1].after[metric]-pair[0].after[metric]});
    }
  }
  trace.completed=done.size;
  trace.terminal=terminal(states,anchors,[...done],config);
  await review(trace,director,progress);
  return trace;
}
function summary(t){
  const first=t.points.find(p=>p.diff);
  const fork=t.points.find(p=>p.baseline.branch?.taken!==p.variant.branch?.taken);
  const result=first?`首次行动差异 ${first.id}：${first.variant.action}`:'本次改动未穿透到可观察因果';
  const chain=fork?`状态分叉 ${fork.id}：原著 ${fork.baseline.event} / 变体 ${fork.variant.event}\n原因：原著 ${fork.baseline.branch.reason} / 变体 ${fork.variant.branch.reason}`:'未出现状态分叉';
  const ending=t.terminal?`${t.terminal.kind}：${t.terminal.baseline.direction} / ${t.terminal.variant.direction}`:'旧记录未含终局判定';
  return `${t.overlay.before} → ${t.overlay.after} · ${result}\n${chain}\n蓝图完成 ${t.completed}/${t.total}（压缩 ${t.compressed}）\n${ending}\n${t.overlay.confidence}`;
}
function open(book,cards){
  const config=configFor(book);
  const {actor,title,definitions,scope,historyKey,scenes}=config;
  const fields=cards.find(c=>c.name===actor).fields;
  const dialog=document.createElement('dialog');
  dialog.style.cssText='width:min(90vw,440px);max-height:80dvh;overflow:auto;white-space:pre-line;border:0;border-radius:16px;background:var(--bg2,#171411);color:var(--ink,#ece4d3)';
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
  function readHistory(){
    const raw=localStorage.getItem(historyKey);
    if(raw===null) return [];
    const items=JSON.parse(raw);
    if(!Array.isArray(items)) throw Error('对照历史无效');
    return items;
  }
  function start(){
    page(title+' · 选择实验角色');
    add('button',actor,choose);
    try{
      const last=readHistory()[0];
      if(last) add('button','上次对照',()=>result(last));
    }catch(_){ /* 首页仍可继续快推；保存时重新读取，不用空列表覆盖。 */ }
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
      const save=()=>localStorage.setItem(historyKey,JSON.stringify([t,...readHistory().slice(0,2)]));
      try{ save(); }
      catch(_){
        add('p','无法保存对照历史，未保存此次对照；结果仍可查看。');
        add('button','重试保存',()=>{
          try{ save(); }
          catch(_){ return; }
          result(t);
        });
      }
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
    const endings=t.terminal;
    if(endings){
      add('p',`终局走向对照 · ${endings.kind}\n原著 ${endings.baseline.direction} / 变体 ${endings.variant.direction}`);
      endings.baseline.anchors.forEach((a,i)=>add('p',`锚点 ${a.id}：${Math.round(a.hard.progress*100)}% / ${Math.round(endings.variant.anchors[i].hard.progress*100)}%`));
      add('p',`终局状态 · 原著 ${JSON.stringify(endings.baseline.state)} / 变体 ${JSON.stringify(endings.variant.state)}`);
      if(endings.variant.checks.length) add('p',`走向阈值：${endings.variant.checks.map(c=>`${c.path} ${c.op} ${c.value}`).join('；')}`);
    }
    for(const p of t.points){
      add('p',`${p.id} · ${p.evidence.join('、')} · ${p.title}\n事件：${p.baseline.event||p.title} / ${p.variant.event||p.title}\n行动：${p.baseline.action} / ${p.variant.action}\n状态：${JSON.stringify(p.baseline.after)} / ${JSON.stringify(p.variant.after)}`);
      if(p.baseline.branch) add('p',`节点门：原著 ${p.baseline.branch.reason} / 变体 ${p.variant.branch.reason}`);
      if(p.baseline.reaction){
        add('p',`对方反应：${p.baseline.reaction.actor}\n${p.baseline.reaction.label} / ${p.variant.reaction.label}\n反应状态增量：${JSON.stringify(p.baseline.reaction.delta)} / ${JSON.stringify(p.variant.reaction.delta)}\n${p.variant.reaction.source}`);
      }
    }
  }
  start();dialog.showModal();
}
const api={run,summary,open};
if(typeof module!=='undefined') module.exports=api;
else root.RP_SIMULATOR=api;
})(typeof window!=='undefined'?window:globalThis);
