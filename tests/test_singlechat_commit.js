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
