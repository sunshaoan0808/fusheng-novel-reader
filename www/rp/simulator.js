/* 红楼梦 · 宝黛沟通实验。事件顺序取原 DAG；只模拟沟通倾向，不改写原著事实。 */
(function(root){
'use strict';
const judge = typeof module !== 'undefined' ? require('./ending_anchor') : root.RP_ENDING_ANCHOR;
const copy = x => JSON.parse(JSON.stringify(x));
const ids = numbers => numbers.map(i=>'event-e'+i);
const scenes = ids([299,343,394,403,435,457,504,533,789,1019,1329,1508]);
function define(field,before,after,trigger,targets,action){
  return {field,before,after,behavior_rules:[{trigger,action}],affected_nodes:ids(targets),confidence:'人工规则推断，非原文结论'};
}
const definitions = [
  define('core_traits','心事深藏','直抒胸臆','误会或忧虑时说明心事',[403,435,1019,1329,1508],'坦陈忧虑'),
  define('temperament_type','多心善感','豁达平和','戏言或口角时先核实',[343,394,457],'平和求证'),
  define('values','自尊=9','自尊=5','争执时降低面子优先级',[394,457],'主动缓和')
];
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
function step(input,state,n,rule,decision,anchors,candidates){
  const hit=decision && rule.affected_nodes.includes(n.id) && input.fields[rule.field].split('；').includes(rule.after);
  const action=hit ? rule.behavior_rules[0].action : candidates[0];
  const before=copy(state);
  // Index measures opportunities taken to clarify, not real favor or an ending score.
  if(hit) state.clarity++;
  const after=copy(state);
  return {before,after,candidates:[...candidates],action,rules:hit?[rule.field]:[],source:hit?'实验规则':'原著路径',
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
  const rule=definitions.find(d=>d.field===field);
  const words=fields[field]?.split('；')||[];
  if(!rule || words.filter(w=>w===rule.before).length!==1 || words.includes(rule.after)) throw Error('原著词条不匹配');
  const anchors=(book.anchors||[]).filter(a=>a?.conditions && ['hardAll','hardAny','hardNone'].some(k=>a.conditions[k]?.length));
  const base={version:fingerprint(JSON.stringify(book)),seed,model,initial:{clarity:0},fields:copy(fields)};
  const variant=copy(base);
  words[words.indexOf(rule.before)]=rule.after;
  variant.fields[field]=words.join('；');
  const trace={overlay:copy(rule),inputs:[base,variant],points:[],total:book.nodes.length,compressed:0,
    batches:[],cost:{llmCalls:0,tokens:0,retries:0}};
  const states=trace.inputs.map(x=>copy(x.initial));
  const done=new Set();
  const anchorKey=completedNodeIds=>anchors.length?JSON.stringify(anchors.map(a=>judge.evaluateAnchor(a,{completedNodeIds,...states[0]}).hard)):'';
  let lastAnchors=anchorKey([]);
  for(const n of book.nodes){
    if(!eligible(n,done)) continue;
    const decision=scenes.includes(n.id);
    if(decision && (n.execution!=='foreground'||!['actor-林黛玉','actor-贾宝玉'].every(id=>n.actorIds?.includes(id)))) continue;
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
    const [baseline,variantStep]=trace.inputs.map((input,k)=>step({...input,completedNodeIds},states[k],n,rule,decision,anchors,options));
    trace.points.push({id:n.id,stageId:n.stageId,title:n.intent||n.title||n.id,evidence:copy(n.sourceRefs||[n.id]),
      baseline,variant:variantStep,diff:variantStep.after.clarity-baseline.after.clarity});
  }
  trace.completed=done.size;
  await review(trace,director,progress);
  return trace;
}
function summary(t){
  const first=t.points.find(p=>p.diff);
  const last=t.points.at(-1);
  const result=first?`首次分叉 ${first.id}：${first.variant.action}`:'本次改动未穿透到可观察因果';
  return `${t.overlay.before} → ${t.overlay.after} · ${result}\n蓝图完成 ${t.completed}/${t.total}（压缩 ${t.compressed}）\n宝黛额外澄清次数 · 原著 0 / 变体 ${last?.diff||0} · 未改变原著事件顺序\n${t.overlay.confidence}`;
}
const api={run,summary};
if(typeof module!=='undefined') module.exports=api;
else root.RP_SIMULATOR=api;
})(typeof window!=='undefined'?window:globalThis);
