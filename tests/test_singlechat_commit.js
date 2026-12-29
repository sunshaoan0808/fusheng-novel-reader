// Run inside the full app VM from test_editmsg (no network).
module.exports=async ({run,t,ctx,store,HKEY,els,localStorage,mkEl})=>{
  const original=store[HKEY], set=localStorage.setItem;
  const seed=JSON.stringify([{role:'user',mid:'u',content:'same',mtype:'narr',speaker:'test'},
    {role:'assistant',mid:'a',content:'old',candidates:['old']}]);
  const RP=run('RP'), rp=RP.send;
  let requests=0,stop=false;
  RP.send=async(id,name,text,o)=>{
    if(!o.reuseUser) o.history.push({mid:'newU',role:'user',content:text});
    if(await o.onPush()===false) return {failed:true,history:o.history};
    requests++;
    if(stop){ run('abortStreaming()'); return {aborted:true,history:o.history}; }
    o.history.push({mid:'b',role:'assistant',content:'answer'});
    return {history:o.history};
  };
  els.chat_in=mkEl(); els.editbox.value='changed';
  for(const failAt of [1,2]){
    store[HKEY]=seed; requests=0; let writes=0;
    localStorage.setItem=(k,v)=>{ if(k===HKEY && ++writes>=failAt) throw Error('quota'); set(k,v); };
    if(failAt===1){
      await run('editMsgSave(1)');
      const a=run('getHist(chatHistKey())[1]');
      t('拒写不污染缓存',a.content==='old' && a.candidates[0]==='old'); writes=0;
    }
    els.chat_in.value='draft';
    const result=await run('sendChat()');
    t('拒写'+failAt,result===false && requests===failAt-1 && JSON.parse(store[HKEY]).length===failAt+1);
    t('恢复'+failAt,els.chat_in.value===(failAt===1?'draft':'answer'));
  }
  localStorage.setItem=set;
  stop=true;
  for(const op of ['editMsgSave(0)','regenMsgAt(1)','retryGhost(1)']){
    const raw=store[HKEY]=op.startsWith('retry')?seed.replace('"mid":"a"','"ghost":true,"mid":"a"'):seed;
    const count=requests;
    const snapshots=[];
    localStorage.setItem=(k,v)=>{if(k===HKEY)snapshots.push(v);set(k,v);};
    await run(op);
    t('停止不截断'+op,requests===count+1 && store[HKEY]===raw && !snapshots.length);
  }
  localStorage.setItem=set;
  stop=false; store[HKEY]=seed;
  await run('regenMsgAt(1)');
  const h=JSON.parse(store[HKEY]);
  t('只替换回复',h.length===2 && h[0].mid==='u' && h[0].speaker==='test' && h[1].mid==='b');
  const prevStore=ctx.RP_STORE;
  let release;
  ctx.RP_STORE={SUPPORTED:()=>true,getSync:k=>store[k],syncBig:(k,v)=>new Promise(resolve=>{
    release=()=>{store[k]=v;resolve(true);};
  })};
  localStorage.setItem=(k,v)=>{if(k===HKEY)throw Error('quota');set(k,v);};
  store[HKEY]=seed; requests=0;
  const sending=run('sendChatText("async")');
  await new Promise(setImmediate);
  t('等待首写',requests===0 && !!release);
  release(); await new Promise(setImmediate);
  t('等待回复落盘',requests===1 && JSON.parse(store[HKEY]).length===3);
  release(); t('异步确认成功',await sending && JSON.parse(store[HKEY]).length===4);
  ctx.RP_STORE=prevStore; localStorage.setItem=set;
  RP.send=rp; store[HKEY]=original;
};
if(require.main===module) require('./test_editmsg');
