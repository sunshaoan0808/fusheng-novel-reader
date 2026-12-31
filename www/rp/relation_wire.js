/* Browser adapters only. K2 is the single persisted transaction for K8–K11. */
var RP_RELATION_WIRE = (function(){
  'use strict';
  const U = RP_RELATION_UPDATER, A = RP_RELATION_ATTRIBUTION, N = RP_NARRATIVE_LEDGER;
  function safely(fn){
    try { fn(); } catch(e){ console.warn('relation wire', e.message); }
  }
  const key = (run,name)=>'rp_relation_seen_v1:'+JSON.stringify([run,name]);
  function touch(run,name){
    if(!run || !name) return;
    safely(()=>{
      const k=key(run,name), now=Date.now();
      if(!(Number(localStorage.getItem(k))>=now)) localStorage.setItem(k,String(now));
    });
  }
  const pendingKey = (run,name)=>'rp_relation_pending_v1:'+JSON.stringify([run,name]);
  const pendingMemory = new Map();
  function pending(run,name){
    const k=pendingKey(run,name);
    if(pendingMemory.has(k)) return pendingMemory.get(k);
    const raw=localStorage.getItem(k), list=raw==null?[]:JSON.parse(raw);
    if(!Array.isArray(list)) throw Error('关系补算队列读取失败');
    pendingMemory.set(k,list); return list;
  }
  function savePending(run,name,list){
    pendingMemory.set(pendingKey(run,name),list);
    localStorage.setItem(pendingKey(run,name),JSON.stringify(list));
  }
  function pendingCount(run,name){
    try{ return pending(run,name).length; }catch(e){ return -1; }
  }
  function notify(e){
    console.warn('relation wire',e.message);
    if(typeof rpToast==='function') rpToast('关系结算未保存，将在下次进入聊天或回复时补算');
  }
  function flush(run,name){
    let list=pending(run,name);
    while(list.length){
      const item=list[0];
      advance(run,name,item.id,item.user,item.reply);
      list=list.slice(1); savePending(run,name,list);
      touch(run,name);
    }
  }
  function enter(run,name,history){
    if(!run || !name) return;
    try{ flush(run,name); }catch(e){ notify(e); return; }
    safely(()=>{
      const now=Date.now(), seen=Number(localStorage.getItem(key(run,name)));
      let from=Number.isFinite(seen)?seen:0;
      for(const m of history){
        if(m && !m.ghost && Number.isFinite(m.ts) && m.ts<=now) from=Math.max(from,m.ts);
      }
      if(from>0 && now-from>U.clockDefaults.absenceNoImpactMs){
        const store=RP_RELATION_STATE.createStore(), s=store.load(run,name);
        // The K2 write may have succeeded even if the subsequent seen write failed.
        if(!s.absence_ledger.some(a=>a.name===name && a.from_real===from)){
          const id='return:'+from;
          store.save(run,name,U.settleAbsence(s,{id,source:{event_id:id},target_id:name,from_real:from,to_real:now}));
        }
      }
      touch(run,name);
    });
  }

  // Only direct speech acts; no sentiment guesses from narration or quoted hypotheticals.
  function attribute(s,name,id,user,reply){
    const ledger=A.empty();
    ledger.events=s.impact_event.filter(r=>r.name===name && r.attribution?.input).map(r=>r.attribution);
    const last=ledger.events.slice().reverse().find(e=>e.refusal?.boundary_id==='pressure');
    const input={id,source_event_id:'speech:'+id,target_id:name,dimensions:['mood','guard'],
      chapter_id:'chat',story_clock:s.story_clock,semantic_confirmed:true};
    let message=reply;
    if(/^(?:请)?(?:别|不要)(?:再)?逼我[。！!]*$/.test(reply.content.trim())){
      Object.assign(input,{category:'refusal',reason_code:'pressure',reason:'明确拒绝：不要再逼我',
        refusal:{boundary_id:'pressure',trigger_action:'施压',refusal_type:'boundary',severity:1,
          protected_goal:'自主决定',cooldown:1,repair_conditions:[{id:'withdraw',description:'撤回要求，停止施压'}],player_reaction:'none'}});
    }else if(last && last.repair_status!=='recorded' && /^(?:我)?(?:收回|撤回)(?:刚才的)?要求[，,]?(?:不再逼你)?[。！!]*$/.test(user.content.trim())){
      message=user;
      Object.assign(input,{category:'positive',action:'repair',refusal_id:last.refusal_id,reason_code:last.reason_code,
        reason:last.reason,player_reaction:'changed_action',satisfied_conditions:['withdraw']});
    }else if(/^我(?:已经|已)?背叛了你[。！!]*$/.test(user.content.trim())){
      message=user;
      Object.assign(input,{category:'betrayal',reason_code:'betrayal',reason:'亲口承认背叛'});
    }else if(/^谢谢你[。！!]*$/.test(reply.content.trim())){
      Object.assign(input,{category:'positive',reason_code:'thanks',reason:'对方明确表达感谢'});
    }else return null;
    const mid=String(message.mid || message.id || id+':'+message.role);
    const messages=[{id:mid,content:message.content}];
    const origin=N.append(N.empty(),{event_id:input.source_event_id,turn_id:id,message_ids:[mid],target_id:name,
      status:'achieved',evidence_spans:[{message_id:mid,quote:message.content}]},messages);
    return A.append(ledger,input,origin,messages);
  }
  function advance(run,name,id,user,reply){
    const store=RP_RELATION_STATE.createStore();
    let s=store.load(run,name);
    if(s.events.some(e=>e.id==='k10:clock:'+id)) return;
    const clock={id,source:{event_id:id},story_clock:s.story_clock+1};
    s=U.advanceStoryClock(s,clock);
    const ledger=user && attribute(s,name,id,user,reply);
    if(ledger){
      const event=ledger.events[ledger.events.length-1];
      s=A.applyToRelation(s,ledger,id);
      const update=Object.assign({},event,{elapsed:1});
      if(event.action==='repair') update.repair_type='boundary';
      s=U.settle(s,update);
    }else if(s.relations[name]?.mood){
      s=U.regress(s,Object.assign({target_id:name,elapsed:1},clock));
    }
    store.save(run,name,s);
  }
  function turn(run,name,h){
    const reply=h[h.length-1], user=h[h.length-2];
    if(!run || !name || user?.role!=='user' || !reply?.content || !user.content) return;
    const mid=reply.mid || reply.id || reply.ts;
    if(!mid) return;
    try{
      const id='chat:'+mid, list=pending(run,name);
      if(!list.some(item=>item.id===id)){
        // Persist intent before settlement; keep the in-memory copy if quota blocks the queue too.
        savePending(run,name,list.concat([{id,user:JSON.parse(JSON.stringify(user)),reply:JSON.parse(JSON.stringify(reply))}]));
      }
      flush(run,name);
    }catch(e){ notify(e); }
  }
  function node(run,plot,nodeId,names){
    for(const name of new Set(names || [])) safely(()=>advance(run,name,'plot:'+JSON.stringify([plot,nodeId])));
  }
  return {enter,touch,turn,node,pendingCount};
})();
