/* K16: qualification belongs to the playthrough; discoveries belong to the library. */
var RP_ENDING_FLOW = (function(){
  const key = 'nd_ending_gallery_v1';
  const list = x => Array.isArray(x) ? x : [];
  function album(){
    const raw=localStorage.getItem(key);
    if(raw==null) return [];
    let rows; try{rows=JSON.parse(raw);}catch(e){}
    if(!Array.isArray(rows) || rows.some(x=>!x || typeof x!=='object' || Array.isArray(x))) throw Error('结局图鉴损坏，请备份后修复或恢复存档');
    return rows;
  }

  function exclusions(s){
    const branch = s.branch || {}, broken = list(branch.brokenAnchors);
    const ids = new Set(list(branch.invalidatedEventIds));
    const labels = [];
    for(const b of broken){
      if(!b) continue;
      if(typeof b==='string') ids.add(b);
      for(const id of [b.refId,b.nodeId,b.eventId,b.id,...list(b.eventIds)]) if(id) ids.add(id);
      labels.push(...[typeof b==='string' && b,b.label,b.fact,b.title,b.text].filter(Boolean));
    }
    return {ids, safe:text=>typeof text==='string' && text && !labels.some(x=>text.includes(x))};
  }
  function facts(s, relations, findings){
    const {ids,safe} = exclusions(s), lines=[];
    for(const e of list(s.narrativeLedger && s.narrativeLedger.events).slice(-40)){
      if(e.status!=='achieved' || e.needs_confirmation || !e.event_id || ids.has(e.event_id) || ids.has(e.target_id)) continue;
      const quote=list(e.evidence_spans).map(x=>x.quote).find(safe);
      if(quote) lines.push(`〔${e.event_id}〕${quote.slice(0,180)}`);
    }
    for(const r of list(relations)) if(safe(r.name) && Number.isFinite(r.favor)) lines.push(`${r.name} · 好感 ${r.favor}`);
    for(const f of list(findings)) if(safe(f.evidence)) lines.push('锚点见证：'+f.evidence.slice(0,180));
    return lines.filter(safe).slice(-12);
  }
  async function offer(s,o){
    if(s.ending && s.ending.status==='settled') return;
    const previous=s.ending;
    if(previous && (o.manual || s.endingCommit)) return previous;
    const A=RP_ENDING_ANCHOR, defaults=A.defaultAnchors(), {ids,safe}=exclusions(s);
    const branch=!!(s.branch && (s.branch.active || s.branch.state==='branch' || ids.size || list(s.branch.brokenAnchors).length));
    const progress=list(s.completedNodeIds).filter(id=>!ids.has(id));
    const pool=list(o.anchors || s.endingAnchors).filter(a=>a && !a.fallback).slice(0,3);
    // Skeletons have no authored conditions. Never rank them as unconditional wins.
    if(!pool.length && o.final && progress.length){
      pool.push(defaults[branch ? 2 : 0]);
      const close=list(o.relations).find(r=>r.favor>=80 && safe(r.name));
      if(close){
        const rel=defaults[1]; rel.title+=' · '+close.name;
        rel.conditions.soft=[{type:'text',text:close.name+'与玩家明确确认了彼此的关系'}];
        pool.push(rel);
      }
    }
    if(o.manual || o.final || s.endingSkipped?.length) pool.push(defaults[3]);
    const state=Object.assign({},s,{completedNodeIds:progress,relations:o.relations});
    // The candidate and its save timestamp are outputs, not new evidence.
    delete state.ending;
    delete state.updatedAt;
    const ranked=A.rankAnchors(pool,state).filter(a=>a.evaluation.hardPass && !ids.has(a.id) &&
      (o.final || a.fallback || a.evaluation.hard.total || a.conditions.soft.length) &&
      !(branch && a.direction==='canon') && (a.fallback || !list(s.endingSkipped).includes(a.id)));
    let findings=[];
    let inconclusiveFailure=false;
    for(const a of ranked){
      if(a.conditions.soft.length){
        if(o.manual || a!==ranked.find(x=>x.conditions.soft.length)){
          if(previous?.id===a.id) return previous;
          continue;
        }
        const result=await RP_ENDING_JUDGE.judgeNear([a],state,o.transcript,o);
        if(result.status!=='qualified'){
          /* A judge/network failure is inconclusive. Let a later candidate,
           * especially the unconditional open epilogue, run and preserve an
           * already qualified ending for a retry. */
          if(['judge-error','stale-state','busy','timeout','confirmation-error','confirmation-invalid','confirmation-unavailable','unavailable'].includes(result.reason))
            inconclusiveFailure=true;
          continue;
        }
        if(!result.findings.every(f=>safe(f.evidence))) continue;
        findings=result.findings;
      }
      s.ending={status:'qualified',id:a.id,title:safe(a.title)?a.title:'本线尾声',direction:a.direction,
        facts:facts(s,o.relations,findings),fallback:a.fallback};
      return s.ending;
    }
    if(previous && !inconclusiveFailure && pool.some(a=>a.id===previous.id)) delete s.ending;
  }
  function choose(s,action){
    const e=s.ending;
    if(!e || e.status!=='qualified') return false;
    if(action==='continue' || action==='switch'){
      if(action==='switch'){
        if(e.fallback) return false;
        s.endingSkipped=list(s.endingSkipped).concat(e.id);
      }
      delete s.ending;
      return true;
    }
    const intent=prepare(s);
    if(action!=='confirm' || !intent) return false;
    discover(s,intent);
    s.ending=intent.entry;
    return true;
  }
  function prepare(s,summary=null,novel=''){
    const e=s.ending;
    if(!e || !RP_ENDING_ANCHOR.transition(e,{type:'confirm',confirmed:true}).settled) return null;
    const id=JSON.stringify([s.id,e.id]);
    return {id, summary, novel, entry:{...e,status:'settled',time:Date.now(),commitId:id}};
  }
  function discover(s,intent){
    const e=intent.entry, rows=album(), old=rows.find(x=>x.book===s.runId && x.id===e.id);
    const plays=list(old && old.plays);
    const entry={...e,book:s.runId,playthrough:s.id,plays:plays.includes(s.id)?plays:plays.concat(s.id)};
    entry.count=entry.plays.length;
    if(!plays.includes(s.id)) localStorage.setItem(key,JSON.stringify([entry,...rows.filter(x=>x!==old)]));
    return entry;
  }
  // Constrain generation to extractive montage: model cannot insert new facts.
  function chapterPrompt(e){
    if(e.status!=='settled') return '';
    return '仅按本分支已结算事实编排终章，排除 brokenAnchors 和失效事件，禁止补写原著。只返回按叙事顺序排列的事实下标 JSON 数组（从0开始）：'+JSON.stringify(e.facts);
  }
  function fallback(e,order){
    if(e.status!=='settled') return '';
    const lines=e.facts;
    const valid=Array.isArray(order) && order.length===lines.length && new Set(order).size===lines.length && order.every(i=>Number.isInteger(i)&&i>=0&&i<lines.length);
    return ['终章 · '+e.title,...(valid?order.map(i=>lines[i]):lines),'这一程，到这里收笔。'].join('\n\n');
  }
  return {offer,choose,prepare,discover,album,chapterPrompt,fallback};
})();
if(typeof module!=='undefined' && module.exports) module.exports=RP_ENDING_FLOW;
