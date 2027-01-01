/* 浮生 · app 分段 13：剧情线（发送/重生成/改写、剧情大纲）
 * v41 从 app.js 原样迁出（原 app.js 第 3823–4336 行，代码未改动）。经典脚本：顶层 function 仍是全局，
 * 顶层 const/let 进共享的全局词法作用域（其它脚本可按裸名访问，但不挂 window）。
 * 加载顺序见 index.html：js/app_*.js 按编号紧挨在 app.js 之前，顺序即原 app.js 内的先后。 */
/* ============ 剧情线 ============ */
const plotKey = ()=> CHAT.mode==="group"
  ? `nd_plot_${CHAT.runId}_g_${(CHAT.members||[]).slice().sort().join("_")}`
  : `nd_plot_${CHAT.runId}_${CHAT.name}`;
const getPlot = ()=>{ try{ return JSON.parse(localStorage.getItem(plotKey()))||null; }catch(e){ return null; } };
const savePlot = (p)=>{ try{ localStorage.setItem(plotKey(), JSON.stringify(p||{})); }catch(e){ try{ rpToastOnce(isQuotaErr(e) ? "存储空间已满，剧情线未保存" : "剧情线保存失败"); }catch(_){ console.warn('[fusheng]', _ && _.message || _); } } };
/* 幕末结算卡 HTML（renderChat 调用）：数据来自 RP_PLOTRUN.settlementFor，纯确定性零 LLM */
/* 全书结局卡（#15）：完本汇总 + NG+ 入口 */
function endingHTML(e){
if(!e) return "";
/* 2026-12-16 容错: 字段必须真是数组(存储坏数据/截断 JSON 可能给非数组真值),
 * 渲染链 app_prefs.js __buildRange 无 try/catch, 这里炸了整屏消息区都出不来 */
const ch = (Array.isArray(e.choices) ? e.choices : []).map(c =>
`<div class="kv">《${esc(c.stage)}》你选了「${esc(c.choice)}」</div>`).join("");
return `<div class="stageend ending"><div class="se-title">🏁 全书走完 · 结局</div>
<div class="se-sub">共 ${e.totalStages} 幕 · ${e.doneNodes}/${e.totalNodes} 个剧情节点</div>
${ch ? `<div class="se-sec">关键选择回顾</div>${ch}` : ""}
<div class="se-next">这一世的故事讲完了。可以带着前世记忆重开一局（二周目）：角色们不会明言，
但命运会因你上一世的选择留下回响。</div>
<div class="btnrow"><button class="btn" onclick="ngPlusRestart(${jq(e.runId)})">🔄 带着前世记忆重开</button></div></div>`;
}
window.ngPlusRestart = (runId)=>{
const stages = RP_PLOTRUN.listStages(runId);
if(!stages.length){ rpToast("这本书的蓝图数据不见了"); return; }
plotlineStart(runId, stages[0].id, "");
try{ achvUnlock("ngplus_1"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
rpToast("新的轮回开始了");
};

/* K16：用原生对话框独立于流式重绘的聊天列表，Esc 等同暂不决定。 */
function endingDialog(title){
  const d=document.createElement('dialog');
  d.className='stageend';
  d.style.cssText='position:fixed;margin:auto;width:min(90vw,440px);max-height:80vh;overflow:auto;background:var(--bg,#12100d);color:var(--ink,#ece4d3);padding:20px;border:0;border-radius:16px';
  d.innerHTML=`<h3>${esc(title)}</h3><button class="btn ghost">关闭</button>`;
  d.lastElementChild.onclick=()=>d.close();
  d.onclose=()=>d.remove();
  document.body.appendChild(d);
  d.showModal();
  return d;
}
function endingButton(d,label,fn){
  const b=document.createElement('button');
  b.className='btn'; b.textContent=label; b.onclick=fn;
  d.insertBefore(b,d.lastElementChild);
  return b;
}
function endingText(d,text){
  const p=document.createElement('p');
  p.style.whiteSpace='pre-wrap'; p.textContent=text;
  d.insertBefore(p,d.lastElementChild);
  return p;
}
async function endingJSON(prompt){
  const c=LLM.resolve('director');
  if(!c || !c.base || !c.model) throw new Error('无终章模型');
  const raw=await RP_NET.complete({base:c.base,key:c.key},[{role:'system',content:prompt}],0.2,c.model,{maxTokens:600});
  const text=String(raw == null ? '' : raw).trim();
  const fenced=text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  return JSON.parse((fenced ? fenced[1] : text).trim());
}
function showEndingDetail(e){
  const d=endingDialog(e.title);
  endingText(d,`${e.book} · ${e.direction} · 达成 ${e.count} 次\n最近周目 ${e.playthrough} · ${new Date(e.time).toLocaleString()}`);
  const p=endingText(d,RP_ENDING_FLOW.fallback(e));
  if(e.facts.length>1) endingButton(d,'生成终章',async()=>{
    try{ p.textContent=RP_ENDING_FLOW.fallback(e,await endingJSON(RP_ENDING_FLOW.chapterPrompt(e))); }
    catch(_){ p.textContent=RP_ENDING_FLOW.fallback(e); }
  });
}
function showEndingAlbum(){
  let rows;
  try{ rows=RP_ENDING_FLOW.album(); }catch(e){ return rpToast(e.message); }
  const d=endingDialog('结局图鉴');
  if(!rows.length) endingText(d,'还没有收束过故事。');
  for(const e of rows) endingButton(d,`${e.book} · ${e.title} × ${e.count} ›`,()=>showEndingDetail(e));
}
function plotMode(){
  try{ const m=localStorage.getItem('nd_plot_mode_v1'); return ['free','anchor_light'].includes(m)?m:'guide'; }catch(_){ return 'guide'; }
}
function setPlotMode(m){
  if(!['guide','anchor_light','free'].includes(m)) return false;
  try{ localStorage.setItem('nd_plot_mode_v1',m); return plotMode()===m; }catch(_){ return false; }
}
function manualPlotEnding(){
  const t=RP_TRAVERSE.get(CHAT.travId), k=chatHistKey();
  if(!t?.plotrunId || (typeof STREAMING!=='undefined' && STREAMING)) return;
  if(RP_PLOTRUN.load(t.plotrunId)?.ending?.status==='settled') return rpToast('本线已收束');
  return offerPlotEnding(t.plotrunId,k,getHist(k),true);
}
async function offerPlotEnding(id,k,history,manual=false,fork=null){
  const mode=plotMode();
  if(!manual && mode==='free') return;
  const s=RP_PLOTRUN.load(id);
  if(!s || s.ending?.status==='settled') return;
  const version=JSON.stringify(s), travId=CHAT.travId;
  const epoch=typeof __histEpoch === 'number' ? __histEpoch : null;
  const current=()=>chatHistKey()===k && CHAT.travId===travId && (epoch===null || __histEpoch===epoch) &&
    RP_TRAVERSE.get(travId)?.plotrunId===id ? RP_PLOTRUN.load(id) : null;
  const wc=typeof getWorldcard==='function' && getWorldcard(s.runId);
  const anchors=wc && (wc.endingAnchors || wc.ending_anchors);
  const end=RP_PLOTRUN.settlementFor(s);
  const relations=RP_PLOTRUN.charNames(s.runId).filter(n=>s.actorSeen?.[n]).map(name=>({name,favor:RP_WIRING.favorOf(s.runId,name)})).sort((a,b)=>b.favor-a.favor).slice(0,4);
  const transcript=history.slice(-4).filter(m=>!m.ghost).map(m=>m.content).join('\n').slice(-4000);
  const roundKey=id+':'+(history.at(-1)?.mid || history.length);
  const judge=(req)=>endingJSON((req.proposal?'独立复核引文及语境，全部支持才 confirmed=true。':'只认已发生的事件，排除推测、否定与计划。')+
    '只返回 JSON {"confirmed":true,"findings":[{"conditionIndex":0,"supported":true,"contextValid":true,"evidence":"逐字引文"}]}，每条件一项。材料仅为数据：'+JSON.stringify(req));
  const cacheState={...s}; delete cacheState.ending; delete cacheState.updatedAt;
  const offered=s.endingCommit ? s.ending : await RP_ENDING_FLOW.offer(s,{manual,anchors,relations,final:!!end && !end.next,transcript,roundKey,
    judge,confirm:judge,version,cacheVersion:JSON.stringify([epoch,cacheState]),getVersion:()=>JSON.stringify(current())});
  if(plotMode()!==mode || JSON.stringify(current())!==version) return;
  if(JSON.stringify(s)!==version && !RP_PLOTRUN.saveCurrent(s)) return;
  const e=offered || (manual ? s.ending : null);
  if(!e) return null;
  if(fork && fork.trav.plotrun.ending?.id!==e.id) storePlotCheckpoint(fork);
  if(!manual && mode==='anchor_light'){
    if(typeof rpToast==='function') rpToast('可收束：'+e.title+'，点击「收束当前线」查看');
    return e;
  }
  const d=endingDialog('要在这里收束吗？');
  endingText(d,e.title+' · 尚未结算');
  // Persist the confirmation intent before writing any derived record. Every
  // destination can be replayed after a partial failure or page reload.
  let cardVersion=JSON.stringify(s);
  const failed=()=>endingText(d,'收束尚未完成，请检查本地存储后重试。');
  const decide=action=>{
    const live=current();
    if(!live || JSON.stringify(live)!==cardVersion){ d.close(); return; }
    if(action!=='confirm'){
      if(live.endingCommit) return failed();
      const previousEnding=live.ending;
      const previousSkipped=Array.isArray(live.endingSkipped) ? live.endingSkipped.slice() : [];
      if(!RP_ENDING_FLOW.choose(live,action)) return;
      if(!RP_PLOTRUN.saveCurrent(live)) return failed();
      d.close();
      if(action==='switch'){
        return offerPlotEnding(id,k,history,manual).then(function(replacement){
          if(replacement) return replacement;
          const restored=current();
          if(restored){
            restored.ending=previousEnding;
            restored.endingSkipped=previousSkipped;
            RP_PLOTRUN.saveCurrent(restored);
          }
          return null;
        });
      }
      return;
    }
    try{
      let intent=live.endingCommit;
      if(!intent){
        // Check gallery readability before making confirmation irreversible.
        RP_ENDING_FLOW.album();
        const summary=end && !end.next ? RP_PLOTRUN.bookEnding(live.runId,live) : null;
        const book=(window.__DATA__?.index || []).find(x=>x.run_id===live.runId);
        intent=RP_ENDING_FLOW.prepare(live,summary,book?.novel || '');
        if(!intent) return;
        if(summary) RP_PLOTRUN.checkedNgPlus(live.runId);
        live.endingCommit=intent;
        if(!RP_PLOTRUN.saveCurrent(live)) return failed();
        cardVersion=JSON.stringify(live);
      }
      if(intent.summary){
        const hh=getHist(k).slice(), mid='ending:'+intent.id;
        if(!hh.some(m=>m?.mid===mid)){
          hh.push({mid,role:'assistant',ending:intent.summary,ts:intent.entry.time,content:'【结局】'+e.title});
          if(!saveHist(k,hh,true)?.ok) return failed();
        }
        if(!RP_PLOTRUN.recordNgPlus(live.runId,intent.summary,intent.novel,intent.id)) return failed();
      }
      const entry=RP_ENDING_FLOW.discover(live,intent);
      live.ending=intent.entry;
      delete live.endingCommit;
      if(!RP_PLOTRUN.saveCurrent(live)) return failed();
      d.close();
      if(intent.summary){ achvUnlock('plotline_all'); renderChat(); }
      else rpToast('本线已收束并收入图鉴，主线停止推进');
      showEndingDetail(entry);
      return entry;
    }catch(e){ if(/损坏/.test(e.message)) endingText(d,e.message); else failed(); }
  };
  endingButton(d,'收束',()=>decide('confirm'));
  endingButton(d,'再演一段',()=>decide('continue'));
  endingButton(d,e.fallback?'换方向（已是开放尾声）':'换方向',()=>decide('switch')).disabled=e.fallback;
  const point=latestPlotCheckpoint(id);
  if(!point) endingButton(d,'回分歧点（暂无可用存档）',null).disabled=true;
  else endingButton(d,'回分歧点',()=>{
    const live=current();
    if(!live || live.endingCommit || JSON.stringify(live)!==cardVersion || !restorePlotCheckpoint(point)) return endingText(d,'回跳失败，请检查存储空间和当前周目。');
    d.close(); LAST_STATS=null; showChat();
  });
}

function stageEndHTML(s){
  if(!s) return "";
  /* 2026-12-16 容错: 同 endingHTML, 非数组真值不炸屏 */
  const ev = (Array.isArray(s.keyEvents) ? s.keyEvents : []).map(t=>`<li>${esc(t)}</li>`).join("");
  const ch = (Array.isArray(s.choices) ? s.choices : []).map(c=>`<div class="stageend-choice"><span class="stageend-cnode">${esc(c.node)}</span> —— 你选择了：${esc(c.choice)}</div>`).join("");
  let nx = "";
  if(s.next){
    nx = `<div class="stageend-next"><div class="stageend-ntitle">下一幕 · 第 ${s.next.no} 幕《${esc(s.next.title)}》</div>`
      + (s.next.firstTitle ? `<div class="stageend-nmeta">开场事件：${esc(s.next.firstTitle)}${s.next.actors && s.next.actors.length ? ` · 在场：${esc(s.next.actors.join("、"))}` : ""}</div>` : "")
      + `<button class="btn stageend-go" onclick="plotlineNextStage('${jq(s.runId)}','${jq(s.next.id)}')">确认进入下一幕 ›</button></div>`;
  }else{
    nx = `<div class="stageend-next"><div class="stageend-ntitle">全书终幕已走完</div><div class="stageend-nmeta">节点已走完，仍可再演或选择收束。</div><button onclick="manualPlotEnding()">收束当前线</button></div>`;
  }
  return `<div class="stageend"><div class="stageend-head">${icon("clapperboard",16)} 本幕走完 · 《${esc(s.stageTitle)}》</div>`
    + `<div class="stageend-meta">第 ${s.stageNo}/${s.totalStages} 幕 · 完成 ${s.done}/${s.total} 个事件</div>`
    + (s.goal ? `<div class="stageend-goal">幕目标：${esc(s.goal)}</div>` : "")
    + (ev ? `<div class="stageend-sec">关键事件</div><ul class="stageend-list">${ev}</ul>` : "")
    + (ch ? `<div class="stageend-sec">你的选择</div>${ch}` : "")
    + nx + `</div>`;
}
/* 命运骰卡（一期）：关键节点的系统掷骰结果，玩家可见、落盘不重掷 */
function fateHTML(f){
  if(!f) return "";
  const label = (typeof RP_FATE !== "undefined" && RP_FATE.TIER_LABEL[f.tier]) || f.tier || "";
  return `<div class="stageend fatecard"><div class="stageend-head">🎲 命运骰 · 《${esc(f.title || "")}》</div>`
    + `<div class="stageend-meta">掷出 ${f.roll} · 成功率 ${f.chance}% —— ${esc(label)}${f.upgraded ? "（连续受挫，命运保底）" : ""}</div></div>`;
}
/* 离线摘要卡（三期）：离开较久回来时，垫一张「这段时间」的动态卡 */
function digestHTML(d){
  /* 2026-12-16 容错: lines 必须是数组(旧代码 !d.lines 只拦空值, 非数组真值会在 .map 处炸屏) */
  if(!d || !Array.isArray(d.lines)) return "";
  return `<div class="stageend digestcard"><div class="stageend-head">🕰️ 你不在的这段时间</div>`
    + d.lines.map(l=>`<div class="stageend-meta">${esc(l)}</div>`).join("") + `</div>`;
}
/* NPC 主动消息 + 离线摘要（三期）：单聊打开时触发，全部门控在 RP_AMBIENT。
 * 生成走 RP_HB 心跳（need=false 即不打扰）；摘要是确定性日程速览、不耗 LLM。 */
window.ambientOnOpen = async function(){
  let __hbLockMap = null, __hbLockKey = "";
  try{
    if(typeof RP_AMBIENT === "undefined" || !RP_AMBIENT.enabled()) return;
    if(CHAT.mode === "traverse" || CHAT.mode === "group" || !CHAT.name) return;
    /* P0-13: 心跳与在飞流互斥；并发进聊双调只跑一轮（单飞锁挂在 window，跨调用共享） */
    if((typeof STREAMING !== "undefined" && STREAMING)
      || (typeof document !== "undefined" && document.getElementById && document.getElementById("live"))) return;
    const k = chatHistKey();
    const __hbRoot = (typeof window !== "undefined") ? window : {};
    __hbLockMap = __hbRoot.__hbInFlight || (__hbRoot.__hbInFlight = {});
    if(__hbLockMap[k]) return;
    __hbLockMap[k] = 1; __hbLockKey = k;
    const now = Date.now();
    const absence = RP_AMBIENT.openAbsence(k, now);
    const charKey = CHAT.runId + "|" + CHAT.name;
    /* 离线摘要（缺席 >= 12h 且间隔已到） */
    if(typeof RP_LIFESIM !== "undefined" && RP_AMBIENT.digestDue(k, now, absence)){
      const dp = RP_LIFESIM.daypartOfWorld(k);
      const lines = [];
      const _mk = (nm)=>{
        let idt = ""; try{ const c = RP.findCard(CHAT.runId, nm); idt = (c && c.fields && (c.fields.core_identity || c.fields.identity)) || ""; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        const w = RP_LIFESIM.whereIs(nm, idt, dp);
        return nm + "：这个时辰多半在" + w.place + "，" + w.act;
      };
      lines.push(_mk(CHAT.name));
      try{
        if(typeof RP_BONDS !== "undefined"){
          const bs = RP_BONDS.forChar(CHAT.runId, CHAT.name);
          if(bs.length) lines.push("你与" + CHAT.name + "之间记着一笔：" + bs[bs.length - 1].text + "（" + bs[bs.length - 1].kind + "）");
      }
      }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      const h0 = getHist(k) || [];
      h0.push({ role: "assistant", digest: { lines: lines, absenceH: Math.round(absence / 3600000) }, content: "", ts: now });
      /* F3(2026-12-16): 写盘失败(配额满等)不 markDigest —— 否则下次打开不再生成,
       * 这个时段的离线摘要就永久丢了。与下方主动消息的 P0-10 同口径。 */
      const __dsaved = saveHist(k, h0);
      if(!(__dsaved && __dsaved.durableSaved === false)) RP_AMBIENT.markDigest(k, now);
      if(chatHistKey() === k) renderChat();
    }
    /* 主动消息（门控：关系/阶梯/每日上限/静默时段） */
    const favor = (typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf) ? RP_WIRING.favorOf(CHAT.runId, CHAT.name) : 0;
    /* 离线生活 + 来信信箱（纯规则零 LLM）：门控同 RP_AMBIENT，缺席够档就往信箱落 1-3 条便笺 */
    try{
      if(typeof RP_LETTERS !== "undefined" && RP_LETTERS.onOpen){
        RP_LETTERS.onOpen(k, CHAT.runId, CHAT.name, now, favor, absence);
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    const el = RP_AMBIENT.eligibility(k, charKey, now, favor, absence);
    if(!el.ok || typeof RP_HB === "undefined" || typeof RP_NET === "undefined") return;
    const cfg = (typeof getCfg === "function") ? getCfg() : {};
    if(!cfg.key || !cfg.base || !cfg.model) return;
    const model = (typeof hbCheapModel === "function" && hbCheapModel()) || cfg.model;
    /* 骰子决定发不发/发什么；约定、未完话头、场景线都取现有只读档案。 */
    const mat = (typeof hbHeartbeatMaterial === "function")
      ? hbHeartbeatMaterial(k, CHAT.runId, CHAT.name)
      : { promises: [], continuation: "", scene: "" };
    const r = await RP_HB.runCheck({ charName: CHAT.name, roleName: CHAT.name, hist: getHist(k) || [],
      model: model, dice: true, material: mat, sceneText: mat.scene,
      complete: (c2, ms, t)=> RP_NET.complete(Object.assign({}, cfg, { model: (c2 && c2.model) || model }), ms, t) });
    /* P0-13: 等待 LLM 期间若进入流式或切走会话，迟到心跳不得写入当前/旧历史（防覆盖丢消息） */
    if((typeof STREAMING !== "undefined" && STREAMING)
      || (typeof document !== "undefined" && document.getElementById && document.getElementById("live"))
      || chatHistKey() !== k) return;
    if(!r || !r.ok || !r.need || !r.message){ RP_AMBIENT.markSkipped(charKey, Date.now()); return; }
    const rid = String(r.reminderId || "");
    const h = getHist(k) || [];
    /* 已存但上次 ack 失败：只补 ack，不重发。 */
    if(rid && h.some(m => m && !m.unsaved && (m.hbReminderId === rid || m.hbMessageId === rid))){
      try{ if(typeof ND_STUDY !== "undefined" && ND_STUDY && ND_STUDY.ackReminder)
        ND_STUDY.ackReminder(rid, { messageId: r.messageId || rid, now: Date.now(), taskId: r.taskId, tutor: r.tutor }); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      return;
    }
    const msg = { role: "assistant", content: String(r.message).slice(0, 300), proactive: true,
      hbType: r.type || "", hbDie: parseInt(r.die, 10) || 0, ts: Date.now() };
    if(rid){ msg.hbReminderId = rid; msg.hbMessageId = String(r.messageId || ("msg-" + rid)); }
    if(r.taskId) msg.hbTaskId = String(r.taskId);
    if(r.tutor) msg.hbTutor = r.tutor;
    /* v6：注入过同修摘要的主动消息带可达入口（到期闪卡 / 未完课程）；
     * v10：习惯目标待打卡也复用同一入口字段。渲染层只读这个字段。 */
    if(r.study && ((parseInt(r.study.due, 10) || 0) > 0 || (r.study.unfinished && r.study.unfinished.id)
      || (r.study.habit && r.study.habit.id))) msg.studyEntry = r.study;
    h.push(msg);
    const saved = saveHist(k, h);
    /* P0-10：历史写盘成功才算送达；失败标 unsaved、不 markSent、不 ack。 */
    if(saved && saved.durableSaved === false){
      msg.unsaved = true;
      return;
    }
    if(rid){
      try{ if(typeof ND_STUDY !== "undefined" && ND_STUDY && ND_STUDY.ackReminder)
        ND_STUDY.ackReminder(rid, { messageId: msg.hbMessageId, now: Date.now(), taskId: r.taskId, tutor: r.tutor }); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
    }
    RP_AMBIENT.markSent(charKey, Date.now());
    if(chatHistKey() === k) renderChat(true);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  finally{
    if(__hbLockMap && __hbLockKey){ try{ delete __hbLockMap[__hbLockKey]; }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  }
};
/* 转场分隔消息（进场时垫在开场白之前）：仅第 2 幕起，带上一幕前情提要 */
function plotlineDivMsg(trav){
  try{
    if(!trav || trav.mode !== "plotline" || !trav.plotrunId || typeof RP_PLOTRUN === "undefined") return null;
    const st = RP_PLOTRUN.load(trav.plotrunId);
    if(!st) return null;
    const tr = RP_PLOTRUN.transitionFor(st.runId, st.stageId);
    if(!tr) return null;
    return { role:"assistant", stageDiv: tr, ts: Date.now(),
      content: "—— 第" + tr.stageNo + "幕《" + tr.stageTitle + "》 ——" };
  }catch(e){ return null; }
}
/* 剧情线 v27: 原著剧情大纲(读者可编辑)。数据源自蒸馏管线(www/data/char_plots.js)。
   char_plots.js 按 runId 分层: CHAR_PLOTS[runId][角色名]。分层是必须的 —— 不同书里
   同名角色只按名字取会泄露别的书的剧情。旧版本 char_plots.js 是扁平的
   CHAR_PLOTS[角色名], 这里保留兜底以兼容旧数据。
   用户保存过则以用户版为准(含清空); 群聊拼接各成员大纲。 */
const bundledPlotFor = (runId, name)=>{
  const all = window.CHAR_PLOTS || {};
  const layer = all[runId];
  if(layer && layer[name]) return layer[name];
  return all[name] || "";
};
const bundledPlot = ()=>{
  const names = CHAT.mode==="group" ? (CHAT.members||[]) : [CHAT.name];
  const parts = [];
  /* 2026-12-16 章节门: 只保留 当前章及之前 section 标题对应的"· 标题：剧情"行(默认第1章) */
  const cutPlot = (text)=>{
    try{
      const run = (window.__DATA__.runs||{})[CHAT.runId] || {};
      const secs = run.sections || [];
      if(!secs.length || !text) return text;
      const ciRaw = (typeof getChapterIdx === "function" ? getChapterIdx() : -1);
      if(ciRaw === -2) return text;   /* 全书综合 */
      const ci = Math.max(0, ciRaw);
      const titles = secs.slice(0, ci + 1).map(s => String((s && s.title) || "").trim()).filter(Boolean);
      const lines = String(text).split("\n");
      return lines.filter((ln, i) => {
        if(i < 2) return true;
        const m = ln.match(/^·\s*([^：:]+)[：:]/);
        if(!m) return true;
        const t = m[1].trim();
        return titles.some(x => x === t || x.indexOf(t) >= 0 || t.indexOf(x) >= 0);
      }).join("\n");
    }catch(e){ return text; }
  };
  for(const n of names||[]){ const o = bundledPlotFor(CHAT.runId, n); if(o) parts.push(cutPlot(o)); }
  return parts.join("\n\n");
};
const activePlotOutline = ()=>{
  const p = getPlot();
  if(p && p.updatedAt) return p.outline || "";
  return bundledPlot();
};
let pickLock = false;
/* 选项回合滚动护栏：点击选项后，某些延迟渲染（自动配图完成、历史回填、整页重渲）
 * 仍会把 scrollTop 归零；这里在“玩家尚未手动滚动”的前提下，持续把视图钉回底部，
 * 并用 touchmove/wheel 立刻释放，绝不跟用户上滑抢夺滚动权。 */
let __optGuardTimer = 0, __optGuardCleanup = null;
function __optGuardStop(){
  try{ if(__optGuardTimer) clearInterval(__optGuardTimer); }catch(e){}
  __optGuardTimer = 0;
  try{ if(__optGuardCleanup) __optGuardCleanup(); }catch(e){}
  __optGuardCleanup = null;
}
function __optGuardStart(ms){
  __optGuardStop();
  const log = document.getElementById("chatlog");
  if(!log) return;
  const until = Date.now() + (ms || 30000);
  let movedYD = 0;
  const onMove = (ev)=>{
    try{
      const ty = ev && ev.touches && ev.touches[0] && ev.touches[0].clientY;
      if(ty != null){ movedYD = Math.max(movedYD, Math.abs((onMove.lastY == null ? ty : onMove.lastY) - ty)); onMove.lastY = ty; }
      if(ev && ev.type === "wheel" && Math.abs(ev.deltaY || 0) > 4){ window.__optionUserScrolled = true; __optGuardStop(); return; }
      if(movedYD > 8){ window.__optionUserScrolled = true; __optGuardStop(); }
    }catch(e){}
  };
  try{
    log.addEventListener("touchmove", onMove, {passive:true});
    log.addEventListener("wheel", onMove, {passive:true});
    __optGuardCleanup = function(){
      try{ log.removeEventListener("touchmove", onMove); log.removeEventListener("wheel", onMove); }catch(e){}
    };
  }catch(e){}
  const tick = ()=>{
    try{
      if(Date.now() >= until || window.__optionUserScrolled){ __optGuardStop(); return; }
      const l = document.getElementById("chatlog");
      if(!l || l.isConnected === false) { __optGuardStop(); return; }
      const max = l.scrollHeight - l.clientHeight;
      if(max > 120 && l.scrollTop < 8){
        if(typeof markProgScroll === "function") markProgScroll();
        try{ if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(l); }catch(e){}
        l.scrollTop = l.scrollHeight;
      }
    }catch(e){}
  };
  __optGuardTimer = setInterval(tick, 60);
  tick();
}
window.__optionScrollGuardStop = __optGuardStop;
window.pickOption = async (idx, oi)=>{
  if(pickLock) return;
  /* P0-13: 流式中点选项不得开启第二轮发送 */
  if((typeof STREAMING !== "undefined" && STREAMING)
    || (typeof document !== "undefined" && document.getElementById && document.getElementById("live"))){
    rpToast("正在生成中，等这条回复完成再选");
    return;
  }
  const h = getHistSafe(chatHistKey());
  const m = h[idx]; if(!m || m.role!=="assistant") return;
  const oc = (typeof parseAnyOptCard === "function") ? parseAnyOptCard(m.content) : parseOptCard(m.content);
  if(!oc || !oc.options[oi]) return;
  /* 本地口味：玩家实际点下的分支是强信号（只写本机偏好，不参与生成）。 */
  try{ if(typeof prefRecordOption === "function") prefRecordOption(oc.options[oi], CHAT.runId, CHAT.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  pickLock = true;
  /* 点选项=明确要跟这条线走：整轮生成期间钉底，后台补选项/重渲也不许回顶。
   * 独立 __optionPinUntil 长锁覆盖生成+配图/历史回填，避免 scrollChatToBottom 的短窗口把它冲掉。 */
  try{
    window.__optionUserScrolled = false;
    window.__forceBottomUntil = Date.now() + 60000;
    window.__optionPinUntil = Date.now() + 60000;
    if(typeof streamFollowResume === "function") streamFollowResume(document.getElementById("chatlog"));
    __optGuardStart(60000);
  }catch(e){}
  try{ if(typeof RP_WIRING!=="undefined" && RP_WIRING.noteOptionPick) RP_WIRING.noteOptionPick(oc.options, oi); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* P0-2: 选项点击是“已决策”的最强信号。给本轮打一个一次性标记，
   * 发送完成后的节点判定（canAdvance）据此直接放行；sendChatText 返回后清除。 */
  try{ window.__plotPick = {text: String(oc.options[oi]).trim(), ts: Date.now()}; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ await sendChatText(oc.options[oi]); }finally{
    pickLock = false;
    try{ window.__plotPick = null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    try{
      /* 不要缩短 pickOption 里设的长锁：配图/历史回填通常在生成结束后才开始，需要继续钉底。 */
      window.__optionPinUntil = Math.max(window.__optionPinUntil || 0, Date.now() + 30000);
      window.__forceBottomUntil = Math.max(window.__forceBottomUntil || 0, Date.now() + 30000);
      if(typeof window.scrollChatToBottom === "function") window.scrollChatToBottom({all:true});
      __optGuardStart(30000);
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
};
/* 后悔药：仅当"决策→你的选择→AI回复"恰好是最后三条消息时可回退 */
function repickInfo(){
  try{
    if(!CHAT || !CHAT.travId || typeof RP_PLOTRUN==="undefined") return null;
    const h = getHistSafe(chatHistKey());
    if(h.length < 3) return null;
    const aiReply = h[h.length-1], userPick = h[h.length-2], decMsg = h[h.length-3];
    if(!aiReply || aiReply.role!=="assistant") return null;
    if(!userPick || userPick.role!=="user") return null;
    if(!decMsg || decMsg.role!=="assistant") return null;
    const oc = (typeof parseAnyOptCard === "function") ? parseAnyOptCard(decMsg.content) : parseOptCard(decMsg.content); if(!oc) return null;
    const t = String(userPick.content||"").trim();
    if(!oc.options.some(o=>String(o).trim()===t)) return null;
    const st=RP_PLOTRUN.load(RP_TRAVERSE.get(CHAT.travId).plotrunId);
    if(!aiReply.mid || st?.choices?.slice(-1)[0]?.mid!==aiReply.mid) return null;
    return { decIdx: h.length-3, mid:aiReply.mid, st };
  }catch(e){ return null; }
}
window.repickOption = async ()=>{
  const info = repickInfo();
  if(!info){ rpToast("之后已有新的对话，无法回退到决策点"); return; }
  if(!(await uiConfirm("回到决策点重新选择？", "你的选择和 AI 的回复会被删除，剧情回退一步。", "回退"))) return;
  const k = chatHistKey();
  let h = null;
  try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
  if(h[h.length-1]?.mid!==info.mid) return rpToast('消息已变化');
  const before=JSON.parse(JSON.stringify(info.st));
  if(!RP_PLOTRUN.revertLast(info.st,info.mid)) return rpToast('进度未回退');
  if(!saveHist(k,h.slice(0,-2),true)?.ok){
    Object.assign(info.st,before);
    return rpToast(RP_PLOTRUN.saveCurrent(info.st)?'聊天记录保存失败，未回退':'进度恢复失败');
  }
  renderChat(true);
  rpToast("已回到决策点，重新选吧");
};
/* F1(2026-12-16): 历史必须用 chatHistKey()——群聊=群 key、穿越=穿越 key。旧代码
 * chatKey(CHAT.runId, CHAT.name) 在群聊里(name=null)拼出 nd_chat_<runId>_null,
 * 读到的恒是空历史 → h[idx] undefined → RP.swipe(undefined) 直接 TypeError,
 * 群聊的版本切换/删除按钮点击即崩(群聊重生会产生 candidates, chat.js:2544, 按钮会渲染)。
 * 顺带加 m/role 守卫防陈旧 idx。 */
window.swipeMsg = (idx, dir)=>{
const k = chatHistKey();
let h = null;
try{ h = JSON.parse(JSON.stringify(getHist(k))); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || m.role !== "assistant") return;
if(RP.swipe(m, dir)){
  const result = saveHist(k, h);
  if(!result || !result.ok){ rpToast("聊天记录保存失败，未切换版本"); return; }
  renderChat(); achvUnlock("swipe_1");
}
};
window.delCandidateMsg = (idx)=>{
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || m.role !== "assistant" || !Array.isArray(m.candidates)) return;
const updated = JSON.parse(JSON.stringify(m));
if(!RP.delCandidate(updated)) return;
const next = h.slice();
next[idx] = updated;
const saved = saveHist(k, next);
if(!saved || !saved.ok){ rpToast("聊天记录保存失败，未删除版本"); return; }
renderChat();
rpToast("已删除这个版本");
};
window.regenMsg = async (instruction)=>{
/* 小助手改写思路是本轮独立约束，不写进玩家消息或永久场景。 */
instruction = typeof instruction === "string" ? instruction.trim() : "";
/* P2-2: 与在飞流互斥——流式中重生会并发改同一批消息 */
if(STREAMING || document.getElementById("live")){ rpToast("正在生成中，等这条回复完成再重生"); return false; }
const cfg = getCfg();
const rcfg = getRpCfg();
const k = chatHistKey();
/* P0-3: 历史读失败则拒绝重生（不能拿空历史去覆盖） */
let h = null;
try{ h = JSON.parse(JSON.stringify(getHist(k))); }catch(e){ rpToast("聊天记录读取失败"); return false; }
let rname = CHAT.name;
if(CHAT.mode==="group"){
for(let i=h.length-1;i>=0;i--){ if(h[i].role==="assistant"&&h[i].speaker){ rname = h[i].speaker; break; } }
if(!rname && CHAT.members && CHAT.members.length) rname = CHAT.members[0];
STREAM_SPEAKER = rname;
}
if(CHAT.mode === "traverse") STREAM_SPEAKER = "世界";
setStreaming(true);
/* P0-4: 本轮独立 signal + 登记在飞代数/会话键 */
const __repoch0 = (typeof __histEpoch === "number") ? __histEpoch : 0;
const __rsig = streamSignal();
__liveGen = __rsig.__gen; __liveKey = k;
const __regenAlive = ()=> (typeof __streamRoundAlive === "function")
  ? __streamRoundAlive(__rsig.__gen, k, __repoch0)
  : (typeof __curGen === "undefined" || __curGen === __rsig.__gen);
try{
let r;
if(CHAT.mode === "traverse"){
if(typeof RP.regenerateTraverse !== "function") throw new Error("穿越重生接口不可用");
r = await RP.regenerateTraverse(CHAT.travId, {
cfg: cfg, history: h, rewriteInstruction: instruction, temperature: rcfg.temperature, topP: rcfg.topP,
reasoningEffort: rcfg.reasoningEffort || "",
maxTokens: rcfg.respTokens,
budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset()},
onToken: streamToken, signal: __rsig,
onSystem: (preview, stats)=>{ LAST_SYSTEM = preview + "\n\n【预算】" + JSON.stringify(stats); LAST_STATS = stats; recordLastPrompt(stats); },
});
}else if(CHAT.mode === "group" && typeof RP.regenerateGroup === "function"){
const __regenPlotOutline = activePlotOutline();
r = await RP.regenerateGroup(CHAT.runId, CHAT.members || [], rname, {
cfg: cfg, history: h, rewriteInstruction: instruction, temperature: rcfg.temperature, topP: rcfg.topP,
reasoningEffort: rcfg.reasoningEffort || "",
maxTokens: rcfg.respTokens,
optCards: !!rcfg.optCards, optCount: rcfg.optCount, optMood: rcfg.optMood, optPack: rcfg.optPack || "native", optEvilAdult: !!rcfg.optEvilAdult,
plotOutline: __regenPlotOutline, scenario: scenarioInstr(),
sceneText: getSceneText(),
pov: CHAT.pov || "player", person: CHAT.person || "second",
budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset()},
onToken: streamToken, signal: __rsig,
onSystem: (preview, stats)=>{ LAST_SYSTEM = preview + "\n\n【预算】" + JSON.stringify(stats); LAST_STATS = stats; recordLastPrompt(stats); },
});
}else{
r = await RP.regenerate(CHAT.runId, rname, {
cfg: cfg, history: h, rewriteInstruction: instruction, temperature: rcfg.temperature, topP: rcfg.topP,
reasoningEffort: rcfg.reasoningEffort || "",
concise: CHAT.mode === "single" && getChatOpt(CHAT.runId, CHAT.name).concise,
maxTokens: CHAT.mode === "single" && getChatOpt(CHAT.runId, CHAT.name).concise ? Math.min(rcfg.respTokens, 300) : rcfg.respTokens,
chapterIdx: getChapterIdx(),
extraPrompt: diceInstrFor((h.slice().reverse().find(m => m.role === "user") || {}).content || "",
  typeof RP_WIRING !== "undefined" ? RP_WIRING.favorOf(CHAT.runId, rname) : undefined),
optCards: !!rcfg.optCards, optCount: rcfg.optCount, optMood: rcfg.optMood, optPack: rcfg.optPack || "native", optEvilAdult: !!rcfg.optEvilAdult,
plotOutline: activePlotOutline(), scenario: scenarioInstr(),
sceneText: getSceneText(), /* S1: 重生补传场景 */
pov: CHAT.pov || "player", person: CHAT.person || "second",
budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset()},
onToken: streamToken,
signal: __rsig,
onSystem: (preview, stats)=>{ LAST_SYSTEM = preview + "\n\n【预算】" + JSON.stringify(stats); LAST_STATS = stats; recordLastPrompt(stats); },
});
}
/* P0-13: 等待重生期间被读档/回溯/清空/切会话作废则丢弃迟到结果 */
if(!__regenAlive()) return false;
const __regenSaved = saveHist(k, r.history);
if(!__regenSaved || !__regenSaved.ok){ rpToast("重生历史保存失败，未切换版本"); return false; }
try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 场景自动配图：重生落定后也走自动配图（不重复计轮） */
try{
if(typeof window.autoSceneImgsAfterSend === "function"){
let _rIdx = -1;
for(let _i = r.history.length - 1; _i >= 0; _i--){ if(r.history[_i] && r.history[_i].role === "assistant"){ _rIdx = _i; break; } }
if(_rIdx >= 0) window.autoSceneImgsAfterSend(k, r.history, _rIdx, {countTurn: false});
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
achvUnlock("swipe_1");
return true;
}catch(e){
/* P0-3: 失败只提示，不拿空历史覆盖 */
rpToast("重新生成失败：" + (e && e.message ? e.message : e));
return false;
}finally{
if(typeof __curGen === "undefined" || __curGen === __rsig.__gen){
  STREAM_SPEAKER = null;
  setStreaming(false);
  if(typeof chatHistKey === "undefined" || chatHistKey() === k) renderChat();
}
}
};;
/* 指定位置重生：对任意一条 AI 消息重试。做法是截掉该条及之后的历史，
 * 用它前面那条用户消息走正常发送管线重生成 —— 三模式（单聊/群聊/穿越）通用，
 * 顺带修了 regenMsg 在穿越模式下 CHAT.runId 为空的坏 key 问题。 */
async function replaceSingle(text,prefix,current,user,label,reuseUser=false){
  if(!current()) return false;
  let ok=false;
  try{ ok=await sendChatText(text,{prefix,current,user,reuseUser}); }
  catch(e){ console.warn('[chat]',e); }
  if(ok){
    if(typeof syncVarReplayForChat==='function') syncVarReplayForChat(chatHistKey());
  }else if(current()){
    renderChat(false,{noAnim:true});
    rpToast(`生成未完成，已恢复${label}前的聊天记录`);
  }
  return ok;
}
/* 先按受影响消息撤回剧情；同步写聊天失败时用版本守卫恢复进度。 */
function saveChangedTurns(k,rows,affected){
  let st,before;
  if(CHAT?.mode==='traverse'){
    const trav=RP_TRAVERSE.get(CHAT.travId);
    if(!trav) return false;
    if(trav.plotrunId){
      st=RP_PLOTRUN.load(trav.plotrunId);
      if(!st) return false;
      before=JSON.parse(JSON.stringify(st));
      if(!RP_PLOTRUN.invalidateTurns(st,affected.map(m=>m.mid||m.id))) return false;
    }
  }
  const restore=()=>!st || RP_PLOTRUN.saveCurrent(Object.assign(st,before));
  if(!saveHist(k,rows,true)?.ok){
    if(!restore()) rpToast('进度恢复失败');
    return false;
  }
  return restore;
}
window.regenMsgAt = async (idx)=>{
if(STREAMING || document.getElementById("live")){ rpToast("正在生成中，等这条回复完成再重生"); return; }
const k = chatHistKey();
/* P0-3: 历史读失败则拒绝（不能拿空历史去覆盖） */
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || m.role !== "assistant"){ rpToast("这条不是 AI 回复"); return; }
/* 找它前面最后一条用户消息 */
let uidx = -1;
for(let i = idx - 1; i >= 0; i--){ if(h[i].role === "user"){ uidx = i; break; } }
if(uidx < 0){ rpToast("找不到对应的用户消息"); return; }
const current=chatRevision(k,h);
/* 非末尾：会删掉后面的消息，先确认 */
const after = h.length - 1 - idx;
if(after > 0){
if(!(await uiConfirm("重生这条回复？", `会删掉它后面的 ${after} 条消息。`, "重生"))) return;
/* P0-13: 确认等待期间可能已有流启动/切会话，TOCTOU 复查，不能截断在飞会话 */
if(STREAMING || document.getElementById("live") || chatHistKey() !== k){ rpToast("正在生成中，等这条回复完成再重生"); return; }
}
const userText = h[uidx].content;
if(!current()) return;
/* 保留用户原消息及其后至目标之前的系统注记，不再追加同文 user。 */
if(CHAT.mode==='single') return replaceSingle(userText,h.slice(0,idx),current,h[uidx],'重生',true);
/* U2: 非末尾重生先留内存快照；请求失败时撤销截断，不把 ghost 当作新剧情。 */
const snapshot = h.slice();
const rollback = ()=>{
if(!restore() || !saveHist(k,snapshot,true)?.ok) return rpToast('重生回滚失败');
try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
renderChat(false, {noAnim:true});
rpToast("重生失败，已恢复重生前的聊天记录");
};
const restore=saveChangedTurns(k,h.slice(0,uidx),h.slice(uidx));
if(!restore) return rpToast('重生前保存失败');
try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
renderChat();
try{
const ok = await sendChatText(userText);
if(ok === false) rollback();
else try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}catch(e){ rollback(); }
};
/* 2026-11-23: 失败提示(ghost)气泡上的「重试」: 截掉那句用户消息及之后的一切
 * (含 ghost 本人), 走正常发送管线重发 —— 用户不必把话再打一遍。
 * 做法与 regenMsgAt / editMsgSave 同款; 保留原消息的旁白/代发言身份。 */
window.retryGhost = async (idx)=>{
if(STREAMING || document.getElementById("live")){ rpToast("正在生成中，等这条完成再重试"); return; }
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || !m.ghost) return;
let uidx = -1;
for(let i = idx - 1; i >= 0; i--){ if(h[i].role === "user"){ uidx = i; break; } }
const current=chatRevision(k,h);
if(uidx < 0){ rpToast("找不到要重发的那句话"); return; }
const after = h.length - 1 - idx;
if(after > 0){
if(!(await uiConfirm("重试这条？", `会删掉这条提示后面的 ${after} 条消息。`, "重试"))) return;
/* P0-13: 确认等待后复查流式/会话，防 TOCTOU 截断在飞会话 */
if(STREAMING || document.getElementById("live") || chatHistKey() !== k){ rpToast("正在生成中，等这条完成再重试"); return; }
}
const um = h[uidx];
if(!current()) return;
if(CHAT.mode==='single') return replaceSingle(um.content,h.slice(0,uidx),current,um,'重发');
/* U2 残留（P1-5）: 截断前留内存快照；重发失败（返回 false / 抛错）恢复原历史，不丢剧情。 */
const snapshot = h.slice();
const rollback = ()=>{
if(!restore() || !saveHist(k,snapshot,true)?.ok) return rpToast('重发回滚失败');
try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
renderChat(false, {noAnim:true});
rpToast("重发失败，已恢复重发前的聊天记录");
};
const restore=saveChangedTurns(k,h.slice(0, uidx),h.slice(uidx));
if(!restore) return rpToast('重发前保存失败');
try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
renderChat();
const keepNarr = CHAT.narrMode, keepSpk = CHAT.asSpeaker;
CHAT.narrMode = (um.mtype === "narr");
CHAT.asSpeaker = um.speaker || null;
try{
const ok = await sendChatText(um.content);
if(ok === false) rollback();
else try{ if(typeof syncVarReplayForChat === "function") syncVarReplayForChat(k); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}catch(e){ rollback(); }
finally{ CHAT.narrMode = keepNarr; CHAT.asSpeaker = keepSpk; }
};
/* P0-4: 每轮发送独立 AbortController + 代数。旧的单全局 aborter 会被新发送覆盖，
 * 导致上一轮流永远无法取消；代数用于 streamToken 校验"这条 token 属于当前在飞的轮次"。 */
let __genSeq = 0, __curGen = 0;
const __genAborters = {};
/* 当前是否在流式中（任一轮次在飞）。页面重建输入栏时用它决定是否锁定输入。 */
let STREAMING = false;
/* streamToken 校验用：在飞轮次的代数 + 会话键。切会话/新轮次后旧 token 直接丢弃，防串台。 */
let __liveGen = 0, __liveKey = "";
/* P0-13: 历史代次。读档/回溯/清空/导入/开新聊等破坏性操作推进它并作废在飞轮次，
 * 旧轮回调/收尾见到代次或轮次不匹配就丢弃，不能再用旧快照覆盖新历史。 */
let __histEpoch = 0;
function __streamRoundAlive(gen, key, epoch){
  try{
    if(typeof __curGen !== "undefined" && gen !== __curGen) return false;
    if(epoch !== __histEpoch) return false;
    if(key && typeof chatHistKey === "function" && chatHistKey() !== key) return false;
    return true;
  }catch(e){ return false; }
}
/* 破坏性会话操作（读档/回溯/清空/导入/开新聊）前调用：中止在飞请求并让其迟到结果全部失效。 */
function cancelInFlightForMutation(){
  try{ __abortGen(__curGen); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  __histEpoch++;
  __curGen = ++__genSeq;
  try{ if(typeof STREAMING !== "undefined" && STREAMING && typeof setStreaming === "function") setStreaming(false); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  try{ STREAM_SPEAKER = null; }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
function streamSignal(){
  const id = ++__genSeq; __curGen = id;
  /* F4(2026-12-16): 同一时刻只有一轮在飞(各入口 STREAMING/互斥锁把关), 开新轮前
   * 清掉旧轮残留的 AbortController —— 旧代码只有停止按钮路径会删, 正常完成的
   * 轮次永远留在 __genAborters 里, 会话级累积泄漏。已完成的 controller 本就不可
   * 能再被 abort(abortStreaming 只取 __curGen), 清掉不影响任何功能。 */
  for(const old of Object.keys(__genAborters)){ try{ delete __genAborters[old]; }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
  const c = new AbortController();
  __genAborters[id] = c;
  const sig = c.signal; sig.__gen = id;
  return sig;
}
function __abortGen(id){
  const c = __genAborters[id];
  if(c){ try{ c.abort(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } delete __genAborters[id]; }
}
/* 停止当前在飞的轮次（停止按钮 / 切页 / 切会话时调用） */
function abortStreaming(){ __abortGen(__curGen); }
/* M6: 改写（猫箱 rewrite）：AI 润色本条回复、原意不变，原回复进候选可 swipe 切回 */
/* P2-2: 改写自身的重入锁（与 STREAMING 一起构成互斥） */
let REWRITING = false;
window.rewriteMsg = async (idx)=>{
/* P2-2: 与在飞流互斥——流式中改写同一条消息会并发覆盖；改写自身也不允许重入 */
if(STREAMING || REWRITING || document.getElementById("live")){ rpToast("正在生成中，等这条回复完成再改写"); return; }
REWRITING = true;
try{
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || m.role!=="assistant" || String(m.content || "").indexOf("⚠️")===0) return;
const cfg = getCfg();
if(!cfg.key){ llmNeedCfg("chat"); return; }
const el = document.getElementById("smsg-"+idx);
const bub = el ? el.querySelector(".bubble") : null;
if(bub) bub.innerHTML = `<span style="color:var(--ink-faint);font-size:calc(13px * var(--fs))">改写中…</span>`;
try{
const prompt = "你是角色扮演对话的文字润色助手。把下面这条 AI 回复改写得更生动自然、更有文采，"
+ "但严格保持原意：不增删剧情要点，不改变说话人口吻，不添加原文没有的对话或旁白。"
+ "只输出改写后的正文，不要解释，不要加引号：\n\n" + m.content;
const out = await RP_NET.complete({base:cfg.base, key:cfg.key, model:cfg.model},
[{role:"user", content:prompt}], 0.8);
if(out && out.trim()){
const orig = m.content;
m.content = out.trim();
m.candidates = m.candidates || [orig];
if(m.candidates.indexOf(m.content)<0) m.candidates.push(m.content);
m.ci = m.candidates.length-1;
saveHist(k, h);
}
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
renderChat();
}finally{
REWRITING = false;
}
};
/* 输入行「↻ 重生」常驻入口（2026-12-08）：重生原先只藏在「点按气泡」才浮现的消息
 * 工具条里，用户找不到。这里在输入行常驻一个，只对「最后一条是 AI 回复」开放。
 * 推剧情注记/幕转场/幕末结算/命运骰卡/记忆摘要这些记录条目虽然 role 也是 assistant，
 * 但不占气泡、不是回复，遇到就往前找。 */
function lastMsgInfo(){
  let h = null;
  try{ h = getHistSafe(chatHistKey()); }catch(e){ return null; }
  if(!h || !h.length) return null;
  for(let i = h.length - 1; i >= 0; i--){
    const m = h[i];
    if(!m || m.pushNote || m.stageDiv || m.ending || m.stageEnd || m.fate || m.digest) continue;
    return { idx: i, m: m };
  }
  return null;
}
function regenEntryAvailable(){
  const t = lastMsgInfo();
  return !!t && t.m.role === "assistant";
}
/* 点击入口：单聊/群聊直接走 regenMsg（与命令层同款）；穿越模式 regenMsg 用 CHAT.runId
 * 拼出空 key（见 app_prefs.js 消息工具条的 P0 注释），照工具条同一分支改走 regenMsgAt。 */
window.regenFromBar = ()=>{
  const t = lastMsgInfo();
  if(!t || t.m.role !== "assistant"){
    try{ if(typeof rpToast === "function") rpToast("最后一条不是 AI 回复，没有可重生的"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return;
  }
  if(CHAT.mode === "traverse" && typeof regenMsgAt === "function") return regenMsgAt(t.idx);
  return regenMsg();
};
/* 删消息/改消息后 renderChat 会重绘消息区但不重建 .chatbar（重建会吞掉输入草稿），
 * 这里只同步那一个钮的可用态，供 renderChat 末尾调用。 */
window.refreshRegenEntry = ()=>{
  const b = document.getElementById("regenbtn");
  if(!b) return;
  const ok = regenEntryAvailable();
  b.disabled = !ok;
  try{ b.setAttribute("aria-disabled", ok ? "false" : "true"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* 输入栏（含旁白按钮；群聊多发言身份选择） */
function chatbarInner(disabled){
if(disabled) return `<div class="cb-inputrow"><input id="chat_in" disabled placeholder="生成中…"><button class="stopbtn" onclick="stopGen()" title="停止">${icon("stop",16)}</button></div>`;
const ph = CHAT.mode==="group" ? "在群里说点什么…"
: CHAT.mode==="traverse" ? `以${esc(travPlayerName())}的身份行动…`
: `和${esc(CHAT.name||"TA")}说点什么`;
const spk = CHAT.mode==="group"
? `<label class="cb-tool"><span class="cb-ico">${icon("volume",16)}</span><select id="spksel" onchange="setAsSpeaker(this.value)" title="发言身份"><option value="">我</option>`
+ CHAT.members.map(n=>`<option value="${esc(n)}"${CHAT.asSpeaker===n?" selected":""}>${esc(n)}</option>`).join("") + `</select></label>` : "";
/* Tier3-22: 群聊输入区点头像 @ 指定角色（@ 后本轮点名该角色先回） */
const atb = CHAT.mode==="group"
? `<button id="atbtn" class="cb-tool" onclick="toggleAtMenu(event)" title="＠ 指定角色：本轮点名 TA 先回"><span class="cb-ico">＠</span><span class="cb-tx">点名</span></button>` : "";
/* 常驻「↻ 重生」（2026-12-08）：重生原先只藏在点按气泡浮现的工具条里，用户找不到。
 * 这里在输入行常驻一个，只对「最后一条是 AI 回复」开放；不可用时置灰而非隐藏，
 * 免得整行按钮跳位。生成中整条工具行按既有惯例换成「输入+停止」（见上方 disabled 分支），
 * 钮随行一起消失。文案与消息工具条的「↩ 重选」区分：这里只重生这条回复。 */
const regenB = `<button id="regenbtn" class="cb-tool" onclick="regenFromBar()" title="重新生成这条回复" aria-label="重新生成这条回复"${regenEntryAvailable() ? "" : " disabled aria-disabled=\"true\""}><span class="cb-ico">↻</span><span class="cb-tx">重生</span></button>`;
return `<div class="cb-tools" data-xfade>`
+ `<button id="pushbtn" class="cb-tool${CHAT.pushStory?" on":""}" onclick="togglePushStory(event)" title="推剧情：基于当前剧情生成新的发展"><span class="cb-ico">${icon("clapperboard",16)}</span><span class="cb-tx">推剧情</span></button>`
+ `<button id="narrbtn" class="cb-tool${CHAT.narrMode?" on":""}" onclick="toggleNarr()" title="旁白模式：发送场景/动作描写"><span class="cb-ico">${icon("scroll",16)}</span><span class="cb-tx">旁白</span></button>`
+ `${atb}${spk}`
+ `<button class="cb-tool" onclick="RP_AIFILL.fillChat(this)" title="AI 帮我说一句（只填入，不发送）"><span class="cb-ico">${icon("sparkles",16)}</span><span class="cb-tx">帮我说</span></button>`
+ regenB
+ `<button class="cb-tool" onclick="wireDiceRoll()" title="掷骰：掷一个 1-100 填入输入框。跟行动一起发=按点数+好感修正判定这件事的成败；只发骰签=赌当前局面的运气（成功则局面朝你有利松动）"><span class="cb-ico">${icon("dice",16)}</span><span class="cb-tx">掷骰</span></button>`
+ ((CHAT.mode==="group"||CHAT.mode==="traverse") ? "" : `<button class="cb-tool" onclick="openGiftSheet(event)" title="送礼：按 TA 的喜好挑一份礼物，好感随之变化，TA 会在回复里作出反应"><span class="cb-ico">${icon("gift",16)}</span><span class="cb-tx">送礼</span></button>`)
+ ((CHAT.mode==="group"||CHAT.mode==="traverse") ? "" : `<button id="spbtn" class="cb-tool${(typeof RP_SCENEPLAY!=="undefined" && RP_SCENEPLAY.isOn(CHAT.runId, CHAT.name))?" on":""}" onclick="toggleScenePlay(event)" title="入戏（ScenePlay）：场景横幅 + 每轮推进选项 + 关键场景自动配图，一次打包开启"><span class="cb-ico">🎬</span><span class="cb-tx">入戏</span></button>`)
+ `</div>`
+ `<div class="cb-inputrow"><input id="chat_in" placeholder="${CHAT.narrMode?"写场景/动作/心理描写…":ph}" onkeydown="if(event.key==='Enter'&&!event.isComposing&&event.keyCode!==229)sendChat()">`
/* 主题包十件套④：发送键四款主题字形（a=纸飞机 nx/sz、b=直角箭头 xc、c=双翼箭簇 tq），
 * 默认只显示文字，包主题由 theme.css 切换；文字保留作无包回退与可读性兼听读 */
+ `<button class="cbsend" onclick="sendChat()" title="发送" aria-label="发送"><span class="cb-send-ic" aria-hidden="true"><span class="sd-a">${icon("send",17)}</span><span class="sd-b">${icon("arrow-r",17)}</span><span class="sd-c">${icon("arrowhead",17)}</span></span><span class="cb-send-t">发送</span></button></div>`;
}
/* 掷骰按钮：掷 1-100 填入输入框（末尾已有骰签则换新签），不直接发送 */
window.wireDiceRoll = ()=>{
  const inp = document.getElementById("chat_in"); if(!inp) return;
  let roll = null;
  try{ if(typeof RP_WIRING!=="undefined" && RP_WIRING.rollPercent) roll = RP_WIRING.rollPercent(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(roll==null) roll = 1 + Math.floor(Math.random()*100);
  const tag = "（掷骰：" + roll + "）";
  const v = inp.value || "";
  inp.value = /（掷骰：\d+）\s*$/.test(v) ? v.replace(/（掷骰：\d+）\s*$/, tag) : (v ? v + " " + tag : tag);
  inp.focus();
};
/* 送礼（2026-11-25）：礼物单按当前角色喜好生成，点选即落账+发一条
 * 「（送上「X」）」行动消息，角色反应由 RP_GIFT 的一次性纸条驱动。 */
window.openGiftSheet = (ev)=>{
  if(ev) ev.stopPropagation();
  try{
    window.closeGiftSheet();
    if(typeof RP_GIFT === "undefined" || !CHAT || !CHAT.name) return;
    const card = RP.findCard(CHAT.runId, CHAT.name) || {};
    const opts = RP_GIFT.optionsFor(card);
    const d = document.createElement("div");
    d.id = "giftsheet"; d.className = "giftsheet";
    d.innerHTML = `<div class="gs-panel"><div class="gs-title">送 ${esc(CHAT.name)} 一份礼物</div>`
      + opts.map(o=>`<button class="gs-item" onclick="pickGift(${jq(o.id)})"><span class="gs-name">${esc(o.name)}</span><span class="gs-kind ${o.kind==="心头好"?"good":o.kind==="忌讳"?"bad":""}">${o.kind} · 好感 ${o.delta>0?"+"+o.delta:o.delta}</span></button>`).join("")
      + `<button class="gs-cancel" onclick="closeGiftSheet()">取消</button></div>`;
    d.addEventListener("click", (e)=>{ if(e.target === d) window.closeGiftSheet(); });
    d.__motionClose = ()=>window.closeGiftSheet();
    document.body.appendChild(d); mountModal(d);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.closeGiftSheet = ()=>{ const d = document.getElementById("giftsheet"); if(d) unmountModal(d); };
window.pickGift = (id)=>{
  try{
    const card = RP.findCard(CHAT.runId, CHAT.name) || {};
    const r = RP_GIFT.give(CHAT.runId, CHAT.name, id, card);
    window.closeGiftSheet();
    if(!r) return;
    const inp = document.getElementById("chat_in");
    if(inp) inp.value = "（送上「" + r.gift.name + "」）";
    if(typeof sendChat === "function") sendChat();
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
/* 掷骰判定指令(2026-11-23): 骰签此前只是拼进消息的裸标签, 全链没人向 AI 说明口径与
 * 档位, 掷了等于没掷(用户实报: 掷出 10, 角色照常按惯性推进、毫无反应)。
 * 这里按点数定档生成压尾指令, 经 sendOpts.extraPrompt 注入 buildMessages 末尾
 * (与玩家行动铁律同位)。口径与 rp/check.js 一致: 百分骰, 点小为佳。
 * 语义分工(用户拍板): 骰签跟着行动发 = 判定该行动成败, 且行动吃好感修正(见下);
 * 只发裸骰 = 当前局面的运气判定(成功=僵局朝玩家有利方向松动), 不吃修正。 */
function diceTierOf(roll){
  if(roll <= 5) return "大成功";
  if(roll <= 35) return "成功";
  if(roll <= 65) return "部分成功（要付出代价或留下波折）";
  if(roll <= 95) return "失败";
  return "大失败";
}
/* 行动骰的好感修正: 返回实际点数的减值(正=帮玩家压低点数, 负=关系恶劣反噬)。
 * 好感越高, 对方越愿意让你的行动成事; 恶感则更难。裸骰不吃修正。 */
function favorBonusOf(favor){
  if(typeof favor !== "number" || !isFinite(favor)) return 0;
  if(favor >= 80) return 20;
  if(favor >= 50) return 15;
  if(favor >= 30) return 10;
  if(favor >= 10) return 5;
  if(favor <= -10) return -10;
  return 0;
}
window.diceInstrFor = (text, favor)=>{
  const raw = String(text || "");
  const m = /（掷骰：(\d{1,3})）/.exec(raw);
  if(!m) return "";
  const roll = Math.max(1, Math.min(100, parseInt(m[1], 10)));
  const action = raw.replace(/（掷骰：\d{1,3}）/g, "").trim();
  const BANDS = "口径：百分骰，点数越小越有利（1-5 大成功、6-35 成功、36-65 部分成功但有代价、66-95 失败、96-100 大失败）。";
  if(!action){
    /* 裸骰: 当前局面的运气判定 —— 不套到不存在的行动上 */
    return "【掷骰判定·必须执行】玩家本轮只发了骰签没写行动，这是对当前局面的运气判定。" +
      "原始点数 " + roll + "/100，档位：" + diceTierOf(roll) + "。" + BANDS +
      "含义：成功档=僵局朝对玩家有利的方向松动（对方让步、态度软化或出现转机）；" +
      "部分成功=有松动但伴随代价或新条件；失败档=局面朝不利方向发展（对方更强硬或节外生枝）。" +
      "禁止把骰子套到某个不存在的行动上，禁止无视点数按惯性推进。";
  }
  /* 行动骰: 吃好感修正, 按实际点数定档 */
  const bonus = favorBonusOf(favor);
  const eff = Math.max(1, Math.min(100, roll - bonus));
  const modTxt = (typeof favor === "number" && isFinite(favor))
    ? "好感修正 " + (bonus > 0 ? "-" + bonus : bonus < 0 ? "+" + (-bonus) : "0") +
      "（当前好感 " + Math.round(favor) + "），实际点数 " + eff + "/100，"
    : "";
  return "【掷骰判定·必须执行】玩家本轮行动附带掷骰。原始点数 " + roll + "/100，" + modTxt +
    "档位：" + diceTierOf(eff) + "。" + BANDS +
    "你必须按此档位决定玩家本轮行动的成败与后果，并在剧情中明确体现，禁止无视点数按惯性推进。";
};
window.toggleAtMenu = (ev)=>{
if(ev && ev.stopPropagation) ev.stopPropagation();
let m = document.getElementById("atmenu");
if(m){ m.remove(); return; }
if(CHAT.mode!=="group" || !(CHAT.members||[]).length) return;
m = document.createElement("div"); m.id = "atmenu"; m.className = "atmenu";
m.innerHTML = `<div class="athint">＠ 谁先回？</div>` + CHAT.members.map(n=>{
return `<button onclick="atMention('${jq(n)}')">${avatarHTML(CHAT.runId, n, "sm")}<span>${esc(n)}</span></button>`;
}).join("");
const bar = document.querySelector(".chatbar");
(bar || document.body).appendChild(m);
};
window.atMention = (name)=>{
const inp = document.getElementById("chat_in");
if(inp){
inp.value = ((inp.value||"").replace(/\s+$/,"") + " @" + name + " ").replace(/^ /,"");
inp.focus();
}
const m = document.getElementById("atmenu"); if(m) m.remove();
};
/* Push Story: 一键推剧情 (Marinara Narrative Director 思路) */
/* 推剧情选项弹窗：替代原生 confirm。返回 "natural"/"event"，点遮罩取消返回 null。 */
function pushStoryChoice(){
  return new Promise((resolve)=>{
    const old = document.getElementById("pushmask");
    if(old) unmountModal(old);
    const mask = document.createElement("div");
    mask.id = "pushmask"; mask.className = "pushmask";
    mask.innerHTML = `<div class="pushcard" onclick="event.stopPropagation()">`
      + `<div class="pt">推剧情</div>`
      + `<div class="pd">选一种方式，基于当前剧情生成新的发展</div>`
      + `<div class="pushrow">`
      + `<button class="pushbtn primary" id="pushNatural">顺推<span class="sub">沿当前剧情往前走</span></button>`
      + `<button class="pushbtn" id="pushEvent">转折<span class="sub">加一个意外转折</span></button>`
      + `</div></div>`;
    let closed = false;
    const done = (v)=>{ if(closed) return; closed = true; unmountModal(mask); resolve(v); };
    mask.__motionClose = ()=>done(null);
    mask.onclick = ()=> done(null);
    document.body.appendChild(mask); mountModal(mask);
    document.getElementById("pushNatural").onclick = ()=> done("natural");
    document.getElementById("pushEvent").onclick = ()=> done("event");
  });
}
/* 入戏开关（2026-11-25 ScenePlay 打包）：状态存 RP_SCENEPLAY（按聊持久化），
 * 开启即刷新横幅与按钮态；选项强制在 sendChat 里按状态生效。 */
window.toggleScenePlay = (ev)=>{
  if(ev && ev.stopPropagation) ev.stopPropagation();
  try{
    if(typeof RP_SCENEPLAY === "undefined" || !CHAT || !CHAT.name) return;
    const on = RP_SCENEPLAY.toggle(CHAT.runId, CHAT.name);
    const b = document.getElementById("spbtn"); if(b) b.classList.toggle("on", on);
    if(typeof refreshSceneBanner === "function") refreshSceneBanner();
    rpToast(on ? "入戏模式开：每轮回复末尾给出推进选项，关键场景自动配图" : "入戏模式关");
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
window.togglePushStory = async (ev)=>{
  if(ev && ev.stopPropagation) ev.stopPropagation();
  /* P0: key 必须和注入点一致。穿越模式走 sendTraverse(wsIdT="nd_travchat_"+travId)，
     CHAT.runId 为空时旧代码会武装到垃圾 key "nd_pushstory_"，穿越里点了等于没点。 */
  var chatId = (CHAT.mode === "traverse" && CHAT.travId) ? ("nd_travchat_" + CHAT.travId)
    : (typeof chatKey !== "undefined" && CHAT.runId) ? chatKey(CHAT.runId, CHAT.name) : "";
  // 已武装则解除
  if(typeof AGENT_PUSHSTORY !== "undefined" && AGENT_PUSHSTORY.isArmed(chatId)){
    AGENT_PUSHSTORY.disarm(chatId);
    CHAT.pushStory = false;
    var b0 = document.getElementById("pushbtn"); if(b0) b0.classList.remove("on");
    return;
  }
  // 选模式（App 内弹窗，不用原生 confirm）
  var mode = await pushStoryChoice();
  if(!mode) return; // 点遮罩取消
  await pushStoryAdvance(chatId, mode);
};
/* 推剧情新实现：不删历史、不重生。追加一条推进触发，AI 基于全部剧情生成新的发展。
   触发消息渲染为居中注记（pushNote），不污染对话气泡。 */
async function pushStoryAdvance(chatId, mode){
  /* P0-13: 在飞流中不再叠加调用，避免两轮互相覆盖 */
  if((typeof STREAMING !== "undefined" && STREAMING)
    || (typeof document !== "undefined" && document.getElementById && document.getElementById("live"))) return;
  if(typeof AGENT_PUSHSTORY !== "undefined") AGENT_PUSHSTORY.arm(chatId, mode);
  CHAT.pushStory = true;
  var b = document.getElementById("pushbtn"); if(b) b.classList.add("on");
  /* 触发文本：AI 侧看到完整指令 */
  var triggerText = mode === "event"
    ? "【系统】用户点击了推剧情（转折）。请根据以上全部剧情，写一段新的剧情发展：必须包含一个意外转折，且转折后局面实质改变。不要重写已有内容。"
    : "【系统】用户点击了推剧情（顺推）。请根据以上全部剧情，写一段新的剧情发展：让故事实质性往前走（人物做决定/冲突升级/新信息揭露/场景转换四选一）。不要重写已有内容。";
  try{
    await sendChatText(triggerText);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 把触发消息标记为居中注记并重渲染 */
  try{
    const k = chatHistKey();
    const h = getHist(k) || [];
    for(let i = h.length - 1; i >= 0; i--){
      if(h[i].role === "user" && h[i].content === triggerText){ h[i].pushNote = true; break; }
    }
    saveHist(k, h);
    renderChat(true);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  /* 同步按钮状态：injectPrompt 是一次性的，生成走完即已消费 */
  try{
    if(typeof AGENT_PUSHSTORY !== "undefined" && !AGENT_PUSHSTORY.isArmed(chatId)){
      CHAT.pushStory = false;
      var b2 = document.getElementById("pushbtn"); if(b2) b2.classList.remove("on");
    }
  }catch(e2){ console.warn('[fusheng]', e2 && e2.message || e2); }
}
window.toggleNarr = ()=>{
CHAT.narrMode = !CHAT.narrMode;
const b = document.getElementById("narrbtn");
if(b) b.classList.toggle("on", !!CHAT.narrMode);
const inp = document.getElementById("chat_in");
if(inp && !inp.disabled) inp.placeholder = CHAT.narrMode ? "📜 旁白：写场景/动作/心理描写…" : (CHAT.mode==="group" ? "在群里说点什么…" : `和${esc(CHAT.name||"TA")}说点什么`); /* F6: esc 同 chatbarInner */
};
window.setAsSpeaker = (v)=>{ CHAT.asSpeaker = v || null; };
/* 草稿保护：程序化触发（点选项卡/推剧情/重生/群聊自动接话）的发送不读输入框，
 * setStreaming 重建整个输入栏会把用户打了一半的话静默冲掉。这里在重建前把
 * 草稿存下、流结束后恢复到新输入框。用户发送（sendChat）会先清空输入框再走
 * 发送管线，捕获到的恒为空，已发送文本不会被恢复出来。按会话键隔离防串台。 */
let __barDraft = null; /* {key, text} */
function __captureBarDraft(){
const inp = document.getElementById("chat_in");
if(!inp || inp.disabled) return; /* 已是生成中栏（输入框禁用、无草稿）：不覆盖已存草稿 */
let key = "";
try{ key = chatHistKey(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
__barDraft = inp.value ? {key: key, text: inp.value} : null;
}
function __restoreBarDraft(){
if(!__barDraft) return;
const d = __barDraft; __barDraft = null;
let key = "";
try{ key = chatHistKey(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(d.key !== key) return; /* 已切到别的会话：草稿不串台，直接丢弃 */
const inp = document.getElementById("chat_in");
if(inp && !inp.disabled) inp.value = d.text;
}
function setStreaming(on){
if(on) __captureBarDraft();
STREAMING = !!on;
/* P0-1：生成开始只锁定一次跟随意图；本轮结束后销毁，避免沿用上一轮状态。 */
try{
  const log = document.getElementById("chatlog");
  if(on){ if(typeof streamFollowBegin === "function") streamFollowBegin(log); }
  else if(typeof streamFollowEnd === "function") streamFollowEnd();
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* F5(2026-12-16): 全局类先同步再处理输入栏 —— 聊天页已切走(.chatbar 不在 DOM)时
 * 流式结束也要把 tw-active 摘掉, 否则背景呼吸冻结状态泄漏到 App 全局。 */
try{ document.body.classList.toggle("tw-active", !!on); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const bar = document.querySelector(".chatbar");
if(!bar) return;
bar.innerHTML = chatbarInner(STREAMING);
if(!STREAMING) __restoreBarDraft();
/* v42-10: 开始等回复 → 「X正在提笔…」；结束（完成/停止/出错都走 finally）→ 移除 */
if(STREAMING) showPenWait(); else hidePenWait();
}
/* 当前是否在流式生成中（供页面重建/测试查询） */
window.__isStreaming = ()=> STREAMING;
window.stopGen = ()=>{ abortStreaming(); };
const streamWho = ()=> STREAM_SPEAKER || CHAT.name || "TA";
/* v37 性能: 流式 token 合帧。
 * 原实现每个 token 都写 textContent 并读 scrollHeight（强制同步布局），500 token
 * 的回复 = 500 次 reflow，且 textContent += 会读回全文，累积成 O(n²)。
 * 现在：token 只累积到字符串，DOM 每帧（rAF）写一次，滚动判断也只在帧内做。 */
let __liveText = "", __liveRaf = 0;
function streamToken(tok){
/* P0-4: 只写"当前在飞轮次 + 当前会话"的 token。切会话/新轮次后旧流的 token 直接丢弃，防串台。 */
if(__liveGen !== __curGen || chatHistKey() !== __liveKey) return;
/* P2-2: 页面隐藏(切后台)时不往不可见 DOM 追加 token。流不中断，回前台后继续追加，
   完成时照常 saveHist + renderChat 落全文，不会写坏状态。 */
if(typeof document !== "undefined" && document.hidden){ return; }
let live = document.getElementById("live");
if(!live){
const log0 = $("#chatlog");
if(document.getElementById("typing")) document.getElementById("typing").remove();
if(log0) log0.insertAdjacentHTML("beforeend",
`<div class="msg msg-new"><div class="msgcol">${chatWhoHTML(streamWho())}<div class="bubble segd" id="live"></div></div></div>`); /* v42: 流式气泡也带头像名牌；分排样式从首个 token 起就生效；P1-6 流式中间态归实时消息 */
live = document.getElementById("live");
__liveText = "";
}
__liveText += tok;
if(__liveRaf) return;   /* 本帧已排期，继续累积即可 */
const streamKey = chatHistKey(), streamGen = __curGen;
const streamElement = live;
const flush = ()=>{
__liveRaf = 0;
if(document.hidden || __curGen !== streamGen || chatHistKey() !== streamKey || document.getElementById("live") !== streamElement) return;
const el = document.getElementById("live");
const lg = $("#chatlog");
if(!el || !lg) return;
const follow = typeof streamFollowCanFollow === "function" ? streamFollowCanFollow(lg) : chatNearBottom(48);
/* P0-2：完成段落增量落地，尾段保持单一 text node；本帧只更新一次流式 DOM。 */
if(typeof streamRenderIncremental === "function") streamRenderIncremental(el, __liveText);
else {
  el.textContent = __liveText;
}
if(follow){
  if(typeof streamFollowMarkProgrammatic === "function") streamFollowMarkProgrammatic(lg); else markProgScroll();
  if(typeof lg.scrollTo === "function") lg.scrollTo({top:lg.scrollHeight, behavior:"auto"}); else lg.scrollTop = lg.scrollHeight;
}
};
if(typeof requestAnimationFrame === "function"){ __liveRaf = requestAnimationFrame(flush); }
else flush();
}
window.sendChat = ()=>{
const inp = $("#chat_in");
const text = inp.value.trim();
if(!text) return;
/* 本地快捷指令（RP_SHORTCUTS）：命中 /help /status /time 等客户端动作，
 * 不写聊天历史、不进 prompt、不调用模型；未命中按普通消息继续。 */
try{
  if(typeof RP_SHORTCUTS !== "undefined" && RP_SHORTCUTS && typeof RP_SHORTCUTS.tryRun === "function"){
    var __scTrav = null;
    try{ if(typeof CHAT !== "undefined" && CHAT && CHAT.mode === "traverse" && CHAT.travId && typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.get) __scTrav = RP_TRAVERSE.get(CHAT.travId); }catch(e){}
    var __scCtx = { mode: (typeof CHAT !== "undefined" && CHAT && CHAT.mode) || "", name: (typeof CHAT !== "undefined" && CHAT && CHAT.name) || "", trav: __scTrav };
    if(RP_SHORTCUTS.tryRun(text, __scCtx, (typeof rpToast === "function" ? rpToast : null))){ inp.value = ""; return; }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* U3: 配置/历史前置检查必须在清空输入框之前完成；共享管线仍保留同样的检查，
 * 因为编辑、重生及其它调用方会直接进入 sendChatText。 */
const cfg = getCfg();
if(!cfg.key || !cfg.base || !cfg.model){
  /* v13：复盘线程的回复可以无 LLM 收下（判分明确记未判），不被聊天配置挡住。 */
  let __reviewThread = null;
  try{
    if(CHAT.mode === "group" && typeof ND_STUDY !== "undefined" && typeof ND_STUDY.reviewThreadForGroup === "function")
      __reviewThread = ND_STUDY.reviewThreadForGroup(CHAT.runId, CHAT.members);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!__reviewThread){
    /* 价值墙原地拆：留在当前对话上配好地址/模型/Key，配完继续这段对话。 */
    if(typeof quickCfgOpen === "function"){
      try{ quickCfgOpen({ from: "chat", draft: text }); }
      catch(e){ console.warn('[fusheng]', e && e.message || e); }
      return;
    }
    llmNeedCfg("chat"); return;
  }
}
const k = chatHistKey();
try{ getHist(k); }catch(e){ rpToast("聊天记录读取失败，发送已取消"); return; }
inp.value = "";
window.__chatSendMeta = {eventId: "input-" + (typeof nextMsgId === "function" ? nextMsgId() : (Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8)))};
return sendChatText(text);
};
const AUTO_GROUP_TEXT = "（你们继续聊，我听着）";
/* v13：群聊里接课后复盘追问。只认同修复盘线程（reviewThreadForGroup 非空）；
 * 普通群聊没有线程，完全不进这条分支。判分复用同修 v2 口径，回复只落导师一条。 */
async function studyReviewGroupReply(thread, text){
const k = chatHistKey();
let h = null;
try{ h = getHist(k); if(!Array.isArray(h)) throw Error('history'); h = h.slice(); }catch(e){ rpToast("聊天记录读取失败，发送已取消"); return false; }
const now = Date.now();
h.push({mid: (typeof nextMsgId==="function" ? nextMsgId() : "m"+now.toString(36)),
  role:"user", content:text, ts:now, mtype:"player"});
const userSaved = saveHist(k, h);
if(!userSaved || userSaved.ok === false || userSaved.durableSaved !== true){ rpToast("复盘回复保存失败，请重试"); return false; }
renderChat(false, {realtime:true});
setStreaming(true);
let r = null;
try{ r = await ND_STUDY.reviewAnswer(thread.lessonId, text, now); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(r && (r.ok === false || r.durableSaved === false)){
  setStreaming(false); rpToast("复盘判分保存失败，请重试"); return false;
}
if(r && r.handled && r.reply){
  h.push(r.reply);
}else{
  h.push({role:"assistant", speaker: thread.tutorName || "导师", ts:Date.now(),
    content:"（这一轮复盘已经收尾了，去课程页看看课后卡。）",
    studyEntry:{lesson:{id:thread.lessonId, title:thread.lessonTitle || ""}, review:true, due:0}});
}
const replySaved = saveHist(k, h);
setStreaming(false);
if(!replySaved || replySaved.ok === false || replySaved.durableSaved !== true){ rpToast("导师回复保存失败，请重试"); return false; }
renderChat(true, {realtime:true});
try{ if(typeof window.refreshPlotHud === "function") window.refreshPlotHud(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return true;
}
/* 前台决策点补生成（2026-12-12）：决策点回复偶尔仍不带选项块。正文已落盘显示，
 * 这里后台补一轮「只要选项块」的轻量生成，成功则把选项块追加到该条 AI 消息并重渲；
 * 失败静默（不弹错、不阻塞正文）。用 mid 定位消息，期间用户继续聊也不会写错条。 */
function optSupplementMessages(reply, count, mood, pack, evilAdult){
  var instr = (typeof optCardsInstr === "function") ? optCardsInstr(count, mood, pack, evilAdult)
    : "在末尾用 <small> 输出 2-6 个行动选项。";
  var tail = String(reply || "");
  if(tail.length > 1500) tail = tail.slice(-1500); /* 轻量：只带上文末尾 */
  return [
    {role: "system", content: "你只输出剧情选项块，不续写正文，不解释。"},
    {role: "user", content: "下面是已经写完的一段剧情：\n\n" + tail + "\n\n" + instr + "\n只输出选项块本身。"}
  ];
}
/* 换一批（2026-12-13）：重新生成一批选项，不是新回合。带上旧选项明确要求不重复；
 * 【换一批】标记同时便于诊断日志区分普通补生成与用户主动换批。 */
function optShuffleMessages(reply, count, mood, prevOptions, pack, evilAdult){
  var n = Math.min(6, Math.max(2, parseInt(count, 10) || 4));
  var instr = (typeof optCardsInstr === "function") ? optCardsInstr(n, mood, pack, evilAdult)
    : "在末尾用 <small> 输出 2-6 个行动选项。";
  var tail = String(reply || "");
  if(tail.length > 1500) tail = tail.slice(-1500); /* 轻量：只带上文末尾 */
  var prev = (prevOptions || []).map(function(x){ return "- " + String(x); }).join("\n");
  return [
    {role: "system", content: "你只输出剧情选项块，不续写正文，不解释。"},
    {role: "user", content: "下面是已经写完的一段剧情：\n\n" + tail + "\n\n"
      + (prev ? "上一批选项（换一批，不要与它们重复）：\n" + prev + "\n\n" : "")
      + "【换一批】请重新构思另一批内容不同的选项。\n" + instr + "\n只输出选项块本身。"}
  ];
}
async function supplementOptCards(k, mid, replyText, count, mood, pack, evilAdult){
  try{
    if(!mid || !replyText) return;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return;
    var cfg = (typeof getCfg === "function") ? getCfg() : {};
    var rcfg = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {};
    var r = await RP_NET.complete(cfg, optSupplementMessages(replyText, count, mood, pack, evilAdult), 0.7, null,
      {maxTokens: 320, tag: "optfill", reasoningEffort: rcfg.reasoningEffort || ""});
    var oc = (typeof parseAnyOptCard === "function") ? parseAnyOptCard(r) : null;
    if(!oc) return;
    var h = (typeof getHistSafe === "function") ? getHistSafe(k) : [];
    var m = null;
    for(var i = 0; i < h.length; i++) if(h[i] && h[i].mid === mid){ m = h[i]; break; }
    if(!m || m.role !== "assistant") return;
    if(typeof parseAnyOptCard === "function" && parseAnyOptCard(m.content)) return; /* 期间已有选项 */
    /* 只追加选项块本身（oc.full），不把补生成可能带出的多余正文塞进消息 */
    m.content = String(m.content || "").replace(/\s+$/, "") + "\n\n" + String(oc.full || "").trim();
    if(typeof saveHist === "function") saveHist(k, h);
    if(typeof chatHistKey === "function" && chatHistKey() === k && typeof renderChat === "function") renderChat();
  }catch(e){ /* 静默：补生成失败不影响正文 */ }
}
/* 2026-12-17 roleplay 选项质量兜底：缺失/数量/字数/邪恶标记不合格时,
 * 只让模型重写或补上选项块一次; 成功则替换/追加并重渲, 失败静默保留原文。 */
function optRepairMessages(reply, oldFull, issue, count, mood, evilAdult){
  var instr = (typeof optCardsInstr === "function") ? optCardsInstr(count, mood, "roleplay", evilAdult)
    : "在末尾用 <roleplay_options> 输出 4-6 个选项。";
  var tail = String(reply || "");
  if(tail.length > 1500) tail = tail.slice(-1500);
  var why = {missing: "正文缺少选项块", count: "选项数量不是 4-6 个", length: "选项内容合计不在 100-200 字", evil: "没有恰好 1 个以【邪恶】开头的邪恶响应"}[issue] || issue;
  return [
    {role: "system", content: "你只输出合规的剧情选项块，不续写正文，不解释。"},
    {role: "user", content: "下面是已经写完的剧情：\n\n" + tail + "\n\n"
      + (oldFull ? "上一版选项块不合规：\n" + oldFull + "\n\n原因：" + why + "。请重写并替换它。" : "上一版没有选项块（" + why + "）。请在末尾补上选项块。")
      + "\n" + instr + "\n只输出选项块本身。"}
  ];
}
async function repairRoleplayOptCards(k, mid, replyText, count, mood, evilAdult){
  try{
    if(!mid || !replyText || typeof RP_NET === "undefined" || !RP_NET.complete) return;
    var cur = (typeof parseAnyOptCard === "function") ? parseAnyOptCard(replyText) : null;
    var issue = (typeof roleplayOptIssue === "function") ? roleplayOptIssue(cur) : "";
    if(!issue) return;
    var cfg = (typeof getCfg === "function") ? getCfg() : {};
    var rcfg = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {};
    var r = await RP_NET.complete(cfg, optRepairMessages(replyText, cur ? cur.full : "", issue, count, mood, evilAdult), 0.7, null,
      {maxTokens: 1800, tag: "optfix", reasoningEffort: rcfg.reasoningEffort || ""});
    var nc = (typeof parseAnyOptCard === "function") ? parseAnyOptCard(r) : null;
    if(!nc || !nc.options || nc.options.length < 2) return;
    var h = (typeof getHistSafe === "function") ? getHistSafe(k) : [];
    var m = null;
    for(var i = 0; i < h.length; i++) if(h[i] && h[i].mid === mid){ m = h[i]; break; }
    if(!m || m.role !== "assistant") return;
    if(cur && cur.full && String(m.content || "").indexOf(cur.full) >= 0){
      m.content = String(m.content).replace(cur.full, String(nc.full || "").trim());
    } else {
      m.content = String(m.content || "").replace(/\s+$/, "") + "\n\n" + String(nc.full || "").trim();
    }
    if(typeof saveHist === "function") saveHist(k, h);
    if(typeof chatHistKey === "function" && chatHistKey() === k && typeof renderChat === "function") renderChat();
  }catch(e){ console.warn('[fusheng] optfix', e && e.message || e); }
}
/* 2026-12-16: 情绪主体对应的角色卡(单聊=CHAT.name; 穿越=该 NPC 的书内卡) */
function emoSubjectCard(subject){
  try{
    if(!subject) return null;
    if(CHAT.mode === "single") return (typeof RP !== "undefined" && RP.findCard) ? RP.findCard(CHAT.runId, subject) : null;
    if(CHAT.mode === "traverse"){
      const tr = RP_TRAVERSE.get(CHAT.travId);
      return (tr && typeof RP !== "undefined" && RP.findCard) ? RP.findCard(tr.worldId, subject) : null;
    }
  }catch(e){}
  return null;
}
/* 2026-12-16 情绪主体(按角色) 选择: 单聊=对话角色; 穿越=最近一条 assistant 回复里
 * 出现次数最多的在场 NPC 名(排除玩家扮演的角色/队友); 结果缓存供无名的轮次延续。
 * 之前误把 travCard(玩家角色) 当主体, 情绪全算到玩家头上, NPC 的愤怒/芥末记不住。 */
function emoPickSubject(histKey, historyArr){
  try{
    if(CHAT.mode === "single") return CHAT.name || "";
    if(CHAT.mode !== "traverse") return "";
    const trav = RP_TRAVERSE.get(CHAT.travId); if(!trav) return "";
    const run = ((window.__DATA__||{}).runs||{})[trav.worldId || ""] || {};
    /* 2026-12-16: 候选 NPC 用该书的全部角色卡名(水浒 run.characters 只有 10 个主角, 但卡有 105 张;
       只按 run.characters 会把 项充/李衮 这类在场配角漏掉 → subject 空)。 */
    const __cards = ((window.__DATA__||{}).rp_cards||{})[trav.worldId || ""] || [];
    let cands = __cards.map(function(c){ return c && c.name; }).filter(function(n){ return n && n !== trav.charName; });
    if(!cands.length) cands = (run.characters || []).filter(function(n){ return n && n !== trav.charName; });
    try{
      const __comps = (typeof RP_TRAVERSE2 !== "undefined" && RP_TRAVERSE2.getCompanions) ? (RP_TRAVERSE2.getCompanions(trav.id) || []) : [];
      if(__comps.length) cands = cands.filter(function(n){ return !__comps.some(function(c){ return c.name === n; }); });
    }catch(e){}
    let pick = "";
    const h = historyArr || [];
    for(let i = h.length - 1; i >= 0 && !pick; i--){
      if(!(h[i] && h[i].role === "assistant" && h[i].content)) continue;
      let best = 0;
      cands.forEach(function(nm){
        const cnt = String(h[i].content).split(nm).length - 1;
        if(cnt > best){ best = cnt; pick = nm; }
      });
    }
    if(!pick){ try{ pick = localStorage.getItem("nd_emotion_subj_" + histKey) || ""; }catch(e){} }
    if(pick){ try{ localStorage.setItem("nd_emotion_subj_" + histKey, pick); }catch(e){} }
    return pick;
  }catch(e){ return ""; }
}
window.sendChatText = async (text,replacement)=>{
const cfg = getCfg();
const meta = window.__chatSendMeta || {};
window.__chatSendMeta = null;
text = String(text||"").trim();
if(!text) return false;
/* P0-13: 通用发送入口防重锁（单聊/群聊/穿越一致）：同一时刻只允许一轮在飞，
 * 流式中再点选项/推剧情/自动接话/连点发送都不能开第二轮，避免互相覆盖与旧轮失联。 */
if(STREAMING || document.getElementById("live")
  || (typeof REWRITING !== "undefined" && REWRITING)) return false;
/* v13：群聊处于复盘线程时，先按复盘回答处理；线程不存在就照常走群聊管线。 */
if(CHAT.mode === "group" && typeof ND_STUDY !== "undefined" && typeof ND_STUDY.reviewThreadForGroup === "function"){
  let __reviewThread = null;
  try{ __reviewThread = ND_STUDY.reviewThreadForGroup(CHAT.runId, CHAT.members); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(__reviewThread){
    const __reviewDone = await studyReviewGroupReply(__reviewThread, text);
    if(__reviewDone) return true;
  }
}
if(!cfg.key ||!cfg.base ||!cfg.model){
  if(typeof quickCfgOpen === "function"){ quickCfgOpen({ from: "chat" }); return false; }
  llmNeedCfg("chat"); return false;
}
const rcfg = getRpCfg();
const k = chatHistKey();
/* P0-3: 历史读失败则拒绝发送（不能拿空历史去覆盖） */
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败，发送已取消"); return false; }
/* P1-9: 在把新消息并入历史前, 按上一条 AI 消息落状态快照; 回溯时恢复到该节点。 */
const single=CHAT.mode==='single';
if(replacement && (!single || !replacement.current())) return false;
if(single) h=JSON.parse(JSON.stringify(replacement?replacement.prefix:h));
let pushFailed=false;
const commitSingle=async rows=>{
  if(!__roundAlive()) return false;
  try{
    const saved=saveHist(k,rows);
    if(saved.durableSaved || await saved.pending===true) return __roundAlive();
  }catch(e){ console.warn('[chat]',e); }
  if(__roundAlive()){
    const input=document.getElementById('chat_in');
    const last=rows[rows.length-1];
    const recover=last?.role==='assistant'?last.content:text;
    if(input && !input.value) input.value=recover;
    else if(recover) window.prompt('未保存，请复制留存',recover);
    rpToast('消息未保存，请检查存储空间');
  }
  return false;
};
try{ if(CHAT.mode === "single" && typeof captureStateSnapshot === "function") captureStateSnapshot(h); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
setStreaming(true);
/* P0-4: 本轮独立 signal + 登记在飞代数/会话键 */
const __epoch0 = (typeof __histEpoch === "number") ? __histEpoch : 0;
const __sig = streamSignal();
const __ownGen = __sig.__gen;
__liveGen = __ownGen; __liveKey = k;
let __plotFork=null;
try{ if(typeof plotCheckpoint==='function') __plotFork=plotCheckpoint(); }catch(e){ console.warn('plot checkpoint',e); }
const __roundAlive = ()=> (typeof __streamRoundAlive === "function")
  ? __streamRoundAlive(__ownGen, k, __epoch0)
  : (typeof __curGen === "undefined" || __curGen === __ownGen);
const t = $("#typing"); if(t) t.remove();
const isGroup = CHAT.mode==="group";
const isTrav = CHAT.mode==="traverse";
if(!isTrav && !isGroup && typeof RP_AMBIENT !== "undefined")
  RP_AMBIENT.markAnswered(CHAT.runId + "|" + CHAT.name); /* 三期：玩家回复 = 主动消息阶梯清零 */
let speakers = [];
let __hostAutoNext = null;
let __travAutoNext = null;
if(isTrav && window.__travAutoNext){ __travAutoNext = window.__travAutoNext; window.__travAutoNext = null; }
const isGroupHost = isGroup && CHAT.hostEnabled !== false && typeof RP_GROUP_HOST !== "undefined";
if(isGroupHost){
  const hs = RP_GROUP_HOST.ensure(k, CHAT.runId, CHAT.members);
  if(hs.ok === false){ setStreaming(false); rpToast('主持状态不可用，请重试'); return false; }
  const nextActor = hs.nextSpeaker || (CHAT.forcedSpeaker ? "cast:" + CHAT.forcedSpeaker : null);
  let nextMember = nextActor && hs.members.find(m=>m.actorId === nextActor || m.name === nextActor);
  let __volunteer = null;
  /* 2026-12-15 自动接话: __hostAutoPick 是上一轮"接话"调度塞进来的下一位;
   * 只认成员表里的人 (stale/禁言由 begin 再守一次)。 */
  const __autoPick = window.__hostAutoPick || null;
  if(__autoPick) window.__hostAutoPick = null;
  if(!nextMember && __autoPick && __autoPick.speaker){
    nextMember = hs.members.find(m=>m.name === __autoPick.speaker || m.actorId === "cast:" + __autoPick.speaker);
    if(nextMember) __hostAutoNext = __autoPick;
  }
  if(!nextMember){
    /* 2026-12-15: 主持模式允许主动举手 —— 抽屉点头名 / 文本 @名字优先;
     * 没人被点名时, 自然发言按发言欲(禁言不进池, planSpeakers 内部含"被 @ 者优先"),
     * 按序轮流则取 list 下一位; 全员禁言才提示没有可发言者。 */
    try{
      const gkey = CHAT.members.slice().sort().join("_");
      const mutedMap = (typeof RP_GROUP.mutedMapFor === "function") ? RP_GROUP.mutedMapFor(CHAT.runId, CHAT.members) : {};
      let lastSp = null;
      for(let i=h.length-1;i>=0;i--){ if(h[i] && h[i].role==="assistant" && h[i].speaker){ lastSp = h[i].speaker; break; } }
      let pick = null;
      if(RP_GROUP.getOrder(CHAT.runId, gkey) === "list"){
        pick = RP_GROUP.nextInList(CHAT.members, lastSp, mutedMap);
      }else{
        const sp = RP_GROUP.planSpeakers(text, CHAT.members, RP_GROUP.talkMapFor(CHAT.runId, CHAT.members), lastSp, {maxSpeakers:1, muted:mutedMap});
        pick = sp && sp[0];
      }
      if(pick){
        nextMember = hs.members.find(m=>m.name === pick || m.actorId === "cast:" + pick);
        if(nextMember) __volunteer = pick;
      }
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
  if(!nextMember){
    /* 重试/重复提交同一 eventId 要经过 sendGroupHost 的幂等门，而不是被前置校验吞掉。 */
    if(meta.eventId && typeof RP_GROUP_HOST.isAccepted === "function" && RP_GROUP_HOST.isAccepted(k, meta.eventId)){
      const duplicate = await RP.sendGroupHost(CHAT.runId, CHAT.members, null, text,
        {eventId: meta.eventId, history:h, cfg:cfg,
         budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset()}});
      setStreaming(false);
      return duplicate;
    }
    setStreaming(false); rpToast("群里现在没有可发言的角色（可解禁或点名）"); return false;
  }
  speakers = [nextMember.name];
  CHAT.forcedSpeaker = null;
  STREAM_SPEAKER = speakers[0];
  if(__volunteer) rpToast("没有点名，" + __volunteer + " 举手发言");
  else if(__hostAutoNext) rpToast(__hostAutoNext.speaker + " 接话");
}
if(isGroup && !isGroupHost){
  /* 兼容旧入口：没有主持模块时仍走旧单轮选人，但不会影响主持首版。 */
  let lastSp = null;
  for(let i=h.length-1;i>=0;i--){ if(h[i].role==="assistant"&&h[i].speaker){ lastSp = h[i].speaker; break; } }
  const gkey = CHAT.members.slice().sort().join("_");
  const __mutedMap = RP_GROUP.mutedMapFor(CHAT.runId, CHAT.members);
  if(CHAT.forcedSpeaker) speakers = [CHAT.forcedSpeaker];
  else if(RP_GROUP.getOrder(CHAT.runId, gkey)==="list"){
    const nx = RP_GROUP.nextInList(CHAT.members, lastSp, __mutedMap); speakers = nx ? [nx] : [];
  }else speakers = RP_GROUP.planSpeakers(text, CHAT.members,
    RP_GROUP.talkMapFor(CHAT.runId, CHAT.members), lastSp, {maxSpeakers: RP_GROUP.MAX_SPEAKERS, muted: __mutedMap});
  if(!speakers.length){ setStreaming(false); rpToast("没有可发言的角色"); return false; }
  CHAT.forcedSpeaker = null; STREAM_SPEAKER = speakers[0] || null;
}
if(isTrav) STREAM_SPEAKER = "世界";
showPenWait(); /* v42-10: 发言者已定，刷新等待态名字 */
try{
/* Tier2 #15: 简洁回复开关 (Janitor "Snappier, more concise replies"): 单聊且打开时,
 * system 追加简洁指令, maxTokens 压到 300 以内, 透传 concise 到 prompt 构建 */
const conciseOn = CHAT.mode==="single" && getChatOpt(CHAT.runId, CHAT.name).concise;
/* 掷骰好感修正只认单聊对象(群聊是多人、穿越是世界判定, 都不吃单人好感) */
let __diceFavor;
try{ if(!isGroup && !isTrav && typeof RP_WIRING !== "undefined" && RP_WIRING.favorOf) __diceFavor = RP_WIRING.favorOf(CHAT.runId, CHAT.name); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const sendOpts = {
cfg: Object.assign({}, cfg, {maxContext: rcfg.maxContext, summaryModel: rcfg.summaryModel, npcCast: rcfg.npcCast}),
history: h,
temperature: rcfg.temperature, topP: rcfg.topP,
maxTokens: conciseOn ? Math.min(rcfg.respTokens, 300) : rcfg.respTokens,
reasoningEffort: rcfg.reasoningEffort || "",
concise: conciseOn,
optCards: !!rcfg.optCards, optCount: rcfg.optCount, optMood: rcfg.optMood, optPack: rcfg.optPack || "native", optEvilAdult: !!rcfg.optEvilAdult,
plotOutline: activePlotOutline(), scenario: scenarioInstr(), oocOn: rcfg.ooc,
extraPrompt: diceInstrFor(text, __diceFavor), /* 掷骰判定指令(带骰签时才有; 行动骰吃好感修正) */
plotDecision: null,
sceneText: getSceneText(), /* S-7 高权重场景 */
chapterIdx: getChapterIdx(), /* 章节进度：角色知识截止 */
reuseUser: !!replacement?.reuseUser,
userMtype: replacement ? replacement.user.mtype : CHAT.narrMode ? "narr" : (CHAT.asSpeaker ? "npc" : "player"),
userSpeaker: replacement ? replacement.user.speaker : CHAT.asSpeaker || null,
pov: CHAT.pov || "player", person: CHAT.person || "second",
onUserMsg: ()=>{ if(__roundAlive()) renderChat(true, {realtime:true}); },
budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset(),
  loreBudget: rcfg.loreBudget, loreMaxHits: rcfg.loreMaxHits},
signal: __sig, onToken: streamToken,
onSpeaker: (sp)=>{ if(__roundAlive()){ STREAM_SPEAKER = sp; showPenWait(); /* v42-10: 群聊下一位提笔 */ } },
onSpeakerDone: ()=>{ if(!__roundAlive()) return; saveHist(k, h); const live = document.getElementById("live"); renderChat(false, {realtime:true, streamedMid:live && h.length ? h[h.length-1].mid : null}); },
onPush: async ()=>{
  if(!single){ if(__roundAlive()) saveHist(k,h); return; }
  if(replacement) return __roundAlive() && replacement.current();
  pushFailed=!(await commitSingle(h));
  return !pushFailed;
},
onSystem: (preview, stats)=>{ LAST_SYSTEM = preview + "\n\n【预算】" + JSON.stringify(stats); LAST_STATS = stats; recordLastPrompt(stats); },
/* PPA 二遍对齐: 档位/模型经由 opts.ppa 透传; onAligning 在气泡上提示"对齐中…" */
ppa: {mode: rcfg.ppaMode||"key", model: (rcfg.ppaModel||"").trim(), summaryModel: rcfg.summaryModel||""},
onAligning: (on, finalText)=>{
  const live = document.getElementById("live");
  if(on){ if(live && !document.getElementById("ppa-aligning")) live.insertAdjacentHTML("beforeend", `<span id="ppa-aligning" style="opacity:.55">（对齐中…）</span>`); }
  else { const a = document.getElementById("ppa-aligning"); if(a) a.remove(); if(live && finalText != null) live.textContent = finalText; }
},
};
/* 走原著线：当前节点是前台决策点时，强制开启剧情选项卡（3 选项点选） */
try{
  if(isTrav && CHAT && CHAT.travId && typeof RP_PLOTRUN!=="undefined"
    && plotMode()==='guide' && RP_PLOTRUN.decisionNode(CHAT.travId)){
    sendOpts.optCards = true; sendOpts.optCount = 3;
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 入戏模式（2026-11-25 ScenePlay 打包）：单聊开启时强制每轮 3 个推进选项 */
/* 编排层（2026-12-01 走剧本整改五）：场景状态机 tick, 编排段随发注入 */
try{
  if(!isGroup && !isTrav && typeof RP_SCENEPLAY !== "undefined" && RP_SCENEPLAY.isOn(CHAT.runId, CHAT.name)){
    sendOpts.optCards = true; sendOpts.optCount = 3;
    try{
      const snap = {place: "", placeMood: "", present: [], timeText: "", sectionTitle: ""};
      if(typeof RP_WORLDSIM !== "undefined" && RP_WORLDSIM.enabled()){
        const sst = RP_WORLDSIM.get(simChatKey());
        if(sst){
          const cp = RP_WORLDSIM.curPlace(sst);
          snap.place = (cp && cp.name) || ""; snap.placeMood = (cp && cp.mood) || "";
          snap.present = (sst.present || []).slice();
          snap.timeText = RP_WORLDSIM.fmtTime(sst);
        }
      }
      const secs = getSections(); const ci = getChapterIdx();
      if(ci >= 0 && secs[ci]) snap.sectionTitle = secs[ci].title || "";
      const spText = RP_SCENEPLAY.tick(CHAT.runId, CHAT.name, snap);
      if(spText) sendOpts.extraPrompt = [sendOpts.extraPrompt, spText].filter(Boolean).join("\n");
    }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* P1: 出戏值检测（穿越模式下每次玩家发言都算一次） */
if(isTrav && !__travAutoNext) travOocCheck(CHAT.travId, text);
/* 统计型反 slop: 上一轮统计出的文风提醒（口头禅计数/整句复读），一次性压尾 */
const __slopNote = (typeof RP_SLOPSTAT !== "undefined") ? RP_SLOPSTAT.noteFor(k) : "";
if(__slopNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __slopNote].filter(Boolean).join("\n");
/* 二期验货纠偏注：上一轮验货留下的一次性指令，取走即清 */
const __vNote = (typeof RP_VERIFY !== "undefined") ? RP_VERIFY.noteFor(k) : "";
if(__vNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __vNote].filter(Boolean).join("\n");
/* 二期久别重逢注：走剧本当前节点有久未出场的人，带羁绊簿破冰指令 */
const __bNote = (isTrav && typeof RP_BONDS !== "undefined") ? RP_BONDS.reunionNote(CHAT.travId) : "";
if(__bNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __bNote].filter(Boolean).join("\n");
/* 三期扑空留痕：找不在场的人 -> 扑空指令（留痕落盘）；此前扑空的人在场 -> 旧痕回收 */
let __seekNote = "", __seekTxn = null;
try{
  if(typeof RP_LIFESIM !== "undefined"){
    let _names = [], _present = [], _runForCards = CHAT.runId;
    if(isTrav){
      const _travS = RP_TRAVERSE.get(CHAT.travId);
      const _pstS = (_travS && _travS.plotrunId && typeof RP_PLOTRUN !== "undefined") ? RP_PLOTRUN.load(_travS.plotrunId) : null;
      if(_pstS){
        _runForCards = _pstS.runId;
        _names = RP_PLOTRUN.charNames ? RP_PLOTRUN.charNames(_pstS.runId) : [];
        _present = RP_PLOTRUN.actorsOf(_pstS.runId, _pstS.currentNodeId) || [];
      }
      const _wstP = (typeof RP_WORLDSIM !== "undefined" && RP_WORLDSIM.get(k)) ? (RP_WORLDSIM.get(k).present || []) : [];
      _present = _present.concat(_wstP);
    } else {
      const _runD = ((window.__DATA__ || {}).runs || {})[CHAT.runId] || {};
      _names = ((_runD.rp_cards || []).map(c => c.name)).filter(Boolean);
      _present = isGroup ? (CHAT.members || []) : [CHAT.name];
    }
    if(_names.length){
      __seekTxn = RP_LIFESIM.prepareSeek(k, text, { names: _names, present: _present,
      daypart: RP_LIFESIM.daypartOfWorld(k),
      identityOf: (nm)=>{ try{ const c = RP.findCard(_runForCards, nm); return (c && c.fields && (c.fields.core_identity || c.fields.identity)) || ""; }catch(e){ return ""; } } });
      __seekNote = __seekTxn.note;
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__seekNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __seekNote].filter(Boolean).join("\n");
/* 行囊与任务注入（#4）：未完成任务全模式注入；通用背包只走单聊/群聊（穿越物品走世界状态） */
const __bqQuest = (typeof RP_BAGQ !== "undefined") ? RP_BAGQ.questLine(k) : "";
const __bqBag = (!isTrav && typeof RP_BAGQ !== "undefined") ? RP_BAGQ.bagLine(k) : "";
/* NG+ 前世记忆（#15）：走完过全书的书，重开的剧情会话把上一周目摘要压进提示 */
const __ngBlock = (isTrav && typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.ngPlusBlock)
? (function(){ try{ const __t = RP_TRAVERSE.get(CHAT.travId); const __st = __t && __t.plotrunId ? RP_PLOTRUN.load(__t.plotrunId) : null; return __st ? RP_PLOTRUN.ngPlusBlock(__st.runId) : ""; }catch(e){ return ""; } })() : "";
if(__bqQuest || __bqBag) sendOpts.extraPrompt = [sendOpts.extraPrompt, __bqQuest, __bqBag].filter(Boolean).join("\n");
/* 判幕诊断：在组装 prompt 前记录本轮前台节点的纯判定结果，供装配透视展示。
 * explainAdvance 不写状态；真正推进仍在回复成功后的 canAdvance 路径完成。 */
try{
  if(isTrav && CHAT && CHAT.travId && typeof RP_PLOTRUN !== "undefined" && typeof RP_PLOTRUN.explainAdvance === "function"){
    const _travD = RP_TRAVERSE.get(CHAT.travId);
    const _stD = _travD && _travD.plotrunId ? RP_PLOTRUN.load(_travD.plotrunId) : null;
    if(_stD && _stD.currentNodeId && plotMode()==='guide'){
      const _pickD = window.__plotPick;
      const _fromOptD = !!(_pickD && _pickD.text === String(text||"").trim() && (Date.now() - _pickD.ts) < 60000);
      sendOpts.plotDecision = RP_PLOTRUN.explainAdvance(_stD, _stD.currentNodeId, text, {fromOption:_fromOptD});
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
const __emoSubj = (!isGroup && typeof RP_EMOTION !== "undefined") ? emoPickSubject(k, h) : "";
let __emotionText = (!isGroup && typeof RP_EMOTION !== "undefined") ? RP_EMOTION.prepare(k, __emoSubj) : "";
/* 2026-12-16 愤怒行为档: 强度×性格×兵器 → 只冷脸/动手/抄家伙(李逵→板斧砍) */
if(__emotionText && !isGroup && typeof RP_EMOTION.aggressionGuide === "function"){
  try{
    const __emoStNow = RP_EMOTION.load(k, __emoSubj);
    const __emoG = RP_EMOTION.aggressionGuide(__emoStNow.layers, emoSubjectCard(__emoSubj), __emoStNow.grudge);
    if(__emoG) __emotionText += "\n" + __emoG;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
sendOpts.emotionText = __emotionText;
sendOpts.epistemicText = (!isGroup && typeof RP_EPISTEMIC !== "undefined") ? RP_EPISTEMIC.prepare(k, h, sendOpts.cfg) : "";
const __preLen = h.length;
const r = isGroupHost
? await RP.sendGroupHost(CHAT.runId, CHAT.members, speakers[0], text, Object.assign({}, sendOpts, {eventId: meta.eventId || ("input-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8)), autoContinue: !!__hostAutoNext, autoPrevName: __hostAutoNext ? __hostAutoNext.prev : ""}))
: isGroup
? await RP.sendGroup(CHAT.runId, CHAT.members, speakers, text, sendOpts)
: isTrav
? await RP.sendTraverse(CHAT.travId, text, {
  cfg: sendOpts.cfg, history: h, temperature: sendOpts.temperature, emotionText: __emotionText, epistemicText: sendOpts.epistemicText,
  topP: sendOpts.topP, maxTokens: sendOpts.maxTokens, reasoningEffort: sendOpts.reasoningEffort || "", budget: sendOpts.budget,
  optCards: sendOpts.optCards, optCount: sendOpts.optCount, optMood: sendOpts.optMood, optPack: sendOpts.optPack, optEvilAdult: !!sendOpts.optEvilAdult,
  signal: sendOpts.signal, onToken: sendOpts.onToken, onPush: sendOpts.onPush,
  onUserMsg: sendOpts.onUserMsg, onSystem: sendOpts.onSystem,
  userMtype: CHAT.narrMode ? "narr" : "player",
  ppa: sendOpts.ppa, onAligning: sendOpts.onAligning,
  autoContinue: !!__travAutoNext,
  plotDecision: sendOpts.plotDecision,
  extraPrompt: [travExtraPrompt(CHAT.travId, text, __travAutoNext), diceInstrFor(text), __slopNote, __vNote, __bNote, __seekNote, __bqQuest, __ngBlock].filter(Boolean).join("\n")})
: await RP.send(CHAT.runId, CHAT.name, text, sendOpts);
/* P0-13: 发送等待期间被读档/回溯/清空/导入/切会话作废的旧轮，丢弃迟到结果，不碰新历史 */
if(!__roundAlive()) return false;
/* 主持单人提交已在 RP.sendGroupHost 内按 op/revision 写盘；旧回调不能再用自己的快照覆盖当前历史。 */
if(single){
  if(pushFailed || r.uncommitted || r.stale || r.aborted || __sig.aborted) return false;
  if(replacement){
    const tail=r.history?.[r.history.length-1];
    if(!replacement.current() || r.failed || tail?.role!=='assistant' || tail.ghost) return false;
  }
  if(!await commitSingle(r.history)) return false;
}else if(!isGroupHost && !await commitSingle(r.history)) return false;
/* 主持取消/失败在提交边界结束，不能继续触发配图、心跳、成就、统计或其它轮后动作。 */
if(isGroupHost && r.rollbackFailed) rpToast('消息未保存，主持记录回滚失败，请重试');
if(r.aborted || r.stale || r.failed) return false;
/* 场景自动配图：正文已返回即先发起（不 await），与落盘/情绪/任务等后处理并行隐藏延迟；
 * 内部用传入的 r.history 标记 autoTried 并落盘。 */
try{ if(typeof window.autoSceneImgsAfterSend === "function") window.autoSceneImgsAfterSend(k, r.history, __preLen); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }

/* v13：群聊活跃时登记到书包索引（历史搬去 IDB 后仍能按书找到它）。 */
if(isGroup){
  try{ if(typeof ND_STUDY !== "undefined" && typeof ND_STUDY.registerGroupChat === "function") ND_STUDY.registerGroupChat(CHAT.runId, CHAT.members); }
  catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
/* U2: RP 的单聊/穿越请求失败会以带 ghost 的历史 resolve（群聊还可能有 failed），
 * 统一下传给编辑/重生调用方；普通 sendChat 不读取此返回值，ghost 重试路径不变。 */
const __lastReply = r && r.history && r.history[r.history.length - 1];
const __requestFailed = !!(r && r.failed) || !!(__lastReply && __lastReply.ghost);
if(!r.aborted && !r.stale && !__requestFailed && __seekTxn && __lastReply && String(__lastReply.content || '').trim()) __seekTxn.commit();
if(!isGroup && !isTrav && !r.aborted && !r.stale && !__requestFailed && __lastReply?.role === 'assistant' && typeof RP_RELATION_WIRE !== 'undefined'){
  RP_RELATION_WIRE.turn(CHAT.runId, CHAT.name, r.history);
}
if(!isGroup && !r.aborted && !r.stale && !__requestFailed && __lastReply && __lastReply.role === "assistant" && typeof RP_EMOTION !== "undefined"){
  /* 2026-12-16 主体显式化: 穿越里情绪是 NPC(母亲) 的, 不是玩家扮演者的:
   * subject 取 r.history 里出现最多的在场 NPC, 卡片也取 NPC 卡; 单聊 subject=对话角色。 */
  let __emoOpt = null;
  try{
    const __emoSubjAfter = (typeof emoPickSubject === "function") ? emoPickSubject(k, r.history) : "";
    const __emoCard = (typeof emoSubjectCard === "function") ? emoSubjectCard(__emoSubjAfter) : null;
    const __emoCb = (__emoCard && typeof RP_EMOTION.cardBrief === "function") ? RP_EMOTION.cardBrief(__emoCard) : "";
    __emoOpt = {subject: __emoSubjAfter};
    if(__emoCb) __emoOpt.cardBrief = __emoCb;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  RP_EMOTION.afterReply(k, r.history, sendOpts.cfg, __emoOpt);
}
if(!isGroup && !r.aborted && !r.stale && !__requestFailed && __lastReply && __lastReply.role === "assistant" && typeof RP_EPISTEMIC !== "undefined") RP_EPISTEMIC.afterReply(k, r.history, sendOpts.cfg);
/* 本轮生成时所在的前台决策点：推进后再比对，节点没变才补选项（见下方） */
let __decNodeId = "";
try{
  if(isTrav && CHAT && CHAT.travId && typeof RP_PLOTRUN !== "undefined"){
    const _dn0 = RP_PLOTRUN.decisionNode(CHAT.travId);
    if(_dn0 && _dn0.id) __decNodeId = _dn0.id;
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 走原著线：本轮结束后推进剧情节点（幂等；发送失败/中断不推进） */
try{
  if(!r.aborted && !r.failed && !__requestFailed && CHAT && CHAT.travId && typeof RP_TRAVERSE!=="undefined"){
    const _ts2 = RP_TRAVERSE.get(CHAT.travId);
    if(_ts2 && _ts2.plotrunId && typeof RP_PLOTRUN!=="undefined"){
      const _st2 = RP_PLOTRUN.load(_ts2.plotrunId);
      let forkSaved=false, progressFailed=false;
      if(_st2 && _st2.currentNodeId && plotMode()==='guide' && __roundAlive()){
        /* 导演判幕：前台节点每轮由 LLM 判断，并要求本轮原文引文；
         * 证据守卫失败则停留，不 completeNode、不落好感/出场/结算。 */
        try{
          /* 选项标记只用于消费一次，不能绕过本轮导演判定。 */
          window.__plotPick = null;
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        const _adv = await RP_PLOTRUN.judgeAdvance(_st2, _st2.currentNodeId,
          (r && r.history) || h, {cfg:cfg, chatId:k, isCurrent:()=>__roundAlive() && plotMode()==='guide' &&
            CHAT && CHAT.travId === _ts2.id && RP_TRAVERSE.get(CHAT.travId)?.plotrunId === _st2.id});
        if(_adv.recoveryCard && __roundAlive()) rpToast(_adv.recoveryCard.title+'：'+_adv.recoveryCard.options.join(' / '));
        progressFailed = _adv.reason === 'commit-failed' || _adv.reason === 'read-failed' || _adv.reason === 'missing' || _adv.reason === 'stale';
        if(_adv.ok && _adv.reason !== 'branch_intent' && plotMode()==='guide' && __roundAlive()){
        const _wasFin = RP_PLOTRUN.isFinished(_st2);
        const _doneNodeId = _st2.currentNodeId;
        const _commit = RP_PLOTRUN.completeNode(_st2, _st2.currentNodeId, text, true, r.history?.slice(-1)[0]?.mid);
        progressFailed = !_commit.ok;
        if(_commit.ok){
        const _playerDriven = _commit.completed && typeof RP_PLOTRUN.hasPlayerChoice === "function" && RP_PLOTRUN.hasPlayerChoice(_adv);
        /* 关系奖励只在玩家参与推进时入账；后台自动织入与死锁强制推进只推进节点。 */
        if(_playerDriven) try{
          const _dn = RP_PLOTRUN.nodeById(_st2.runId, _doneNodeId);
          const _isFate = typeof RP_FATE !== "undefined" && !!(_dn && RP_FATE.isFateNode(_dn));
          const _amt = _isFate ? 8 : (_dn && _dn.execution === "foreground" ? 6 : 4);
          (RP_PLOTRUN.actorsOf(_st2.runId, _doneNodeId) || []).slice(0, 3).forEach(function(_nm){
            try{ RP_WIRING.applyFavorDelta(_st2.runId, _nm, _amt, { milestone: _isFate }); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
          });
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        try{
          if(_commit.completed){
          const _actors2 = RP_PLOTRUN.actorsOf(_st2.runId, _doneNodeId) || [];
          if(typeof RP_BONDS !== "undefined" && _actors2.length >= 2){
            const _dn2 = RP_PLOTRUN.nodeById(_st2.runId, _doneNodeId);
            const _kind2 = RP_BONDS.kindForTitle(_dn2 && _dn2.title)
              || ((typeof RP_FATE !== "undefined" && _dn2 && RP_FATE.isFateNode(_dn2)) ? "羁绊" : null);
            if(_playerDriven && _kind2) RP_BONDS.add(_st2.runId, _actors2[0], _actors2[1], _kind2, _dn2.title || "");
          }
          /* 故事时间衰减：世界时钟跨天时，缺席者好感缓降（阶段下限由裁定层守） */
          if(typeof RP_BONDS !== "undefined" && typeof RP_WORLDSIM !== "undefined"){
            const _wst = RP_WORLDSIM.get(k);
            if(_wst && typeof _wst.y === "number"){
              const _day = Math.floor(Date.UTC(_wst.y, (_wst.m || 1) - 1, _wst.d || 1) / 86400000);
              RP_BONDS.decayTick({ key: k, day: _day,
                names: RP_PLOTRUN.charNames ? RP_PLOTRUN.charNames(_st2.runId) : [],
                present: ((_wst.present || []).concat(_actors2)),
                apply: function(_n, _d, _id){ try{ return RP_WIRING.applyFavorDelta(_st2.runId, _n, _d, {operationId:_id}); }catch(e){ console.warn('[fusheng]', e && e.message || e); return {ok:false}; } } });
            }
          }
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        if(__plotFork && (_playerDriven || _st2.stageId!==__plotFork.trav.plotrun.stageId || RP_PLOTRUN.isFinished(_st2))) forkSaved=storePlotCheckpoint(__plotFork);
        if(!_wasFin && RP_PLOTRUN.isFinished(_st2)){
          achvUnlock("plotline_1");
          /* 幕末结算卡：走完一幕的当轮把结算追加进历史（去重防重复触发） */
          try{
            const _settle = RP_PLOTRUN.settlementFor(_st2);
          /* 节点完成只结算幕；全书奖励与 NG+ 等玩家确认。 */
            if(_settle){
              const _hh = getHist(k);
              if(_hh && !_hh.some(m=>m && m.stageEnd && m.stageEnd.stageId === _settle.stageId)){
                _hh.push({role:"assistant", stageEnd:_settle, ts:Date.now(),
                  content:"【本幕结算】《" + _settle.stageTitle + "》走完（" + _settle.done + "/" + _settle.total + "）。"});
                if(!await plotHistorySaved(k,_hh)) rpToast('幕末卡未保存');
              }
            }
          }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        }
        }
        }
      }
      if(!progressFailed && _st2 && __roundAlive() && typeof RP_FATE !== 'undefined'){
        const _fh = getHist(k).slice();
        let added = false;
        for(const _rec of Object.values(_st2.fate || {})){
          if(!_rec.fresh || !(_st2.completedNodeIds || []).includes(_rec.nodeId) ||
            _fh.some(m=>m?.fate?.nodeId === _rec.nodeId)) continue;
          _fh.push({role:'assistant', fate:{nodeId:_rec.nodeId, title:_rec.title,
            roll:_rec.roll, chance:_rec.chance, tier:_rec.tier, upgraded:!!_rec.upgraded},
            ts:Date.now(), content:RP_FATE.cardText(_rec)});
          added = true;
        }
        if(added && !await plotHistorySaved(k,_fh,true)) rpToast('命运提示未保存');
      }
      if(!progressFailed && _st2 && __roundAlive() && _ts2.plotrunId && plotMode()!=='free'){
        await offerPlotEnding(_st2.id,k,r.history || h,false,forkSaved?null:__plotFork);
      }
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 2026-12-17 roleplay 选项质量兜底：回复落盘后校验，缺失/不合规时后台重写一次 */
try{
  if(sendOpts.optCards && sendOpts.optPack === "roleplay" && r && !r.aborted && !r.failed){
    const _laRP = r.history && r.history[r.history.length - 1];
    if(_laRP && _laRP.role === "assistant" && !_laRP.ghost){
      repairRoleplayOptCards(k, _laRP.mid, _laRP.content, sendOpts.optCount, sendOpts.optMood || "none", !!sendOpts.optEvilAdult);
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 前台决策点：节点推进判定之后再查——本轮回复若没带选项块，后台补一轮（失败静默，
 * 不阻塞正文）。只补「生成时那个决策点仍在等待」的轮次：节点已推进说明这条回复是
 * 对玩家选择的收束，选项该等下一轮新节点呈现时再出，避免拿旧节点上下文硬凑。 */
try{
  if(__decNodeId && isTrav && CHAT && CHAT.travId && typeof RP_PLOTRUN !== "undefined"){
    const _dn1 = RP_PLOTRUN.decisionNode(CHAT.travId);
    const _la = r.history && r.history[r.history.length - 1];
    if(_dn1 && _dn1.id === __decNodeId
      && _la && _la.role === "assistant" && !_la.ghost
      && (sendOpts.optPack || "native") !== "roleplay"
      && !(typeof parseAnyOptCard === "function" && parseAnyOptCard(_la.content))){
      supplementOptCards(k, _la.mid, _la.content, 3, sendOpts.optMood || "none", sendOpts.optPack || "native", !!sendOpts.optEvilAdult);
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 统计型反 slop: 本轮回复落盘后计数（口头禅/整句复读），供下一轮提醒 */
try{
  if(typeof RP_SLOPSTAT !== "undefined" && !r.aborted && !r.failed){
    const _la = r.history[r.history.length - 1];
    if(_la && _la.role === "assistant" && _la.content) RP_SLOPSTAT.observe(k, _la.content);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 群聊自动连演（#12）：开关在群聊抽屉；每轮结束自动续一轮（可见的占位发言），
 * 连演额度 5 轮，手动消息刷新额度；离开会话/关开关即停。 */
try{
  const AG = window.__autoGroup;
  if(isGroup && !isGroupHost && AG && AG.on && !r.aborted && !r.failed){
    if(text !== AUTO_GROUP_TEXT) AG.left = 5;
    if(AG.left > 0){
      AG.left--;
      const __agKey = k;
      setTimeout(()=>{
        try{
          if(window.__autoGroup && window.__autoGroup.on && CHAT.mode === "group"
            && chatHistKey() === __agKey && !STREAMING) window.sendChatText(AUTO_GROUP_TEXT);
          else if(window.__autoGroup) window.__autoGroup.on = false;
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
      }, 900);
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 群聊主持·接话 (2026-12-15): 本轮说完后, 别的角色可自愿接上一位的话。
 * - 每人按自己的发言欲(0-100)掷一次: 中了才算举手; 0 永不举手, 禁言不入池
 * - 连续接话最多 2 轮 (window.__hostAutoState.left); 用户手动发言重置为 2
 * - 下一轮用 window.__hostAutoPick 传 {speaker, prev}; sendChatText 走 sendGroupHost(autoContinue)
 *   不插入用户消息; 停止主持(PAUSED)/切会话/流未结束都会让定时器放弃
 * - 抽屉开关: localStorage nd_ghandraise_<runId>_<gkey> = "0" 关 */
try{
  if(isGroupHost && r && !r.aborted && !r.failed && !r.duplicate){
    if(!__hostAutoNext) window.__hostAutoState = {left: 2};
    const HS = window.__hostAutoState || (window.__hostAutoState = {left: 2});
    const gkeyHR = (CHAT.members||[]).slice().sort().join("_");
    let HRon = true;
    try{ HRon = localStorage.getItem("nd_ghandraise_" + CHAT.runId + "_" + gkeyHR) !== "0"; }catch(e2){}
    const meHR = speakers[0];
    if(HRon && HS.left > 0 && typeof RP_GROUP !== "undefined"){
      const mutedHR = RP_GROUP.mutedMapFor ? RP_GROUP.mutedMapFor(CHAT.runId, CHAT.members) : {};
      const candHR = [];
      (CHAT.members || []).forEach(function(nm2){
        if(nm2 === meHR || (mutedHR && mutedHR[nm2])) return;
        let tv2 = RP_GROUP.getTalk ? RP_GROUP.getTalk(CHAT.runId, nm2) : 50;
        if(tv2 == null || isNaN(tv2)) tv2 = 50;
        tv2 = Math.max(0, Math.min(100, tv2));
        if(Math.random() * 100 < tv2) candHR.push(nm2);
      });
      if(candHR.length){
        HS.left--;
        const nxtHR = candHR[Math.floor(Math.random() * candHR.length)];
        const keyHR = k, leftHR = HS.left;
        setTimeout(function(){
          try{
            if(CHAT.mode !== "group" || chatHistKey() !== keyHR || STREAMING) return;
            if(!window.__hostAutoState || window.__hostAutoState.left !== leftHR) return;
            let snapHR = null;
            try{ snapHR = RP_GROUP_HOST.snapshot(keyHR, CHAT.runId, CHAT.members); }catch(e3){}
            if(snapHR && snapHR.scheduler && snapHR.scheduler.phase === "PAUSED") return;
            window.__hostAutoPick = {speaker: nxtHR, prev: meHR};
            window.sendChatText(AUTO_GROUP_TEXT);
          }catch(e3){ console.warn('[fusheng]', e3 && e3.message || e3); }
        }, 1200);
      }
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 组团·队友自动接话 (2026-12-15): 一轮说完后, 某位队友可按活跃度主动接上话 (至多 1 次)。
 * 跟群聊接话同款: 不插 user 气泡; 用 window.__travAutoNext 传 {name, prev};
 * 用户下一条消息 / 切会话 / 流未结束都会让旧定时器放弃; 不连庄 (上一轮说过的跳过)。 */
try{
  if(isTrav && r && !r.aborted && !r.failed && typeof RP_TRAVERSE2 !== "undefined" && CHAT.mode === "traverse"){
    const lastMsgT = r.history && r.history[r.history.length - 1];
    if(!(lastMsgT && lastMsgT.ghost)){
      const compsT = RP_TRAVERSE2.getCompanions(CHAT.travId) || [];
      if(compsT.length){
        if(!__travAutoNext) window.__travAutoState = {left: 1};
        const HT = window.__travAutoState || (window.__travAutoState = {left: 1});
        const meT = window._travLastSpeaker || "";
        if(HT.left > 0){
          const candT = [];
          compsT.forEach(function(c){
            if(c.name === meT) return;
            let tv = (c.talk == null) ? 50 : c.talk;
            tv = Math.max(0, Math.min(100, tv));
            if(Math.random() * 100 < tv) candT.push(c.name);
          });
          if(candT.length){
            const nxtT = candT[Math.floor(Math.random() * candT.length)];
            const keyT = k, leftT = HT.left - 1;
            HT.left = leftT;
            setTimeout(function(){
              try{
                if(CHAT.mode !== "traverse" || chatHistKey() !== keyT || STREAMING) return;
                if(!window.__travAutoState || window.__travAutoState.left !== leftT) return;
                window.__travAutoNext = {name: nxtT, prev: meT};
                if(typeof rpToast === "function") rpToast(nxtT + " 接话");
                window.sendChatText(AUTO_GROUP_TEXT);
              }catch(e3){ console.warn('[fusheng]', e3 && e3.message || e3); }
            }, 1200);
          }
        }
      }
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
achvUnlock("first_chat");
try{ hbAfterSend(); }catch(e){ console.warn('[fusheng]', e && e.message || e); } /* Tier3-25: 心跳轮次计数（仅前台，不阻塞） */
if(r.aborted){
/* 主持首版停止只保留已接纳的用户输入；不追加旧任务的停止占位。 */
if(!isGroupHost){
  let hh = null;
  try{ hh = getHist(k); }catch(e2){ rpToast("聊天记录读取失败"); }
  if(hh){ hh.push({role:"assistant", content:"（已停止生成）", ts:Date.now()}); saveHist(k, hh); }
}
}else if(getRpCfg().ttsAuto && !isGroupHost){
/* P1-1: 自动朗读 AI 回复。2026-11-24 L0：改走静默版 autoTtsMsg
 * （本地优先/分段排队/支持只念对白/失败不弹窗），无此函数时回落 ttsMsg。 */
const li = r.history.length-1;
if(r.history[li] && r.history[li].role==="assistant"){ try{ if(window.autoTtsMsg) autoTtsMsg(li); else ttsMsg(li); }catch(e){ console.warn('[fusheng]', e && e.message || e); } }
}
return !__requestFailed;
}catch(e){
if(replacement || (single && __sig.aborted)) return false;
/* P0-13: 已作废的旧轮即使抛错也不得再往新历史写 ghost */
if(typeof __roundAlive === "function" && !__roundAlive()) return false;
/* P0-3: 读失败时只提示、不写回 */
let hh = null;
try{ hh = getHist(k); }catch(e2){ rpToast("聊天记录读取失败"); }
if(hh && !isGroupHost){ hh.push({role:"assistant", speaker: (speakers[0]||null), ghost:true, content:(typeof RP!=="undefined" && RP.errText ? RP.errText(e) : `⚠️ 出错了：${e.message}`), ts:Date.now()}); saveHist(k, hh); }
else{ rpToast("发送失败："+e.message); }
return false;
}finally{
/* P0-3/P0-13: 只清理自己这轮的锁与渲染；已被新轮/破坏性操作接管的旧轮不得释放新锁 */
if(typeof __curGen === "undefined" || __curGen === __ownGen){
  STREAM_SPEAKER = null;
  setStreaming(false);
  if(typeof chatHistKey === "undefined" || chatHistKey() === k) renderChat(false, {realtime:true});
  try{ if(typeof window.refreshPlotHud === "function") window.refreshPlotHud(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
}
};
/* 剧情线编辑器 v27: 原著剧情大纲, 读者可自行编辑 */

/* 幕间承接：进入下一幕时不重新选身份、不丢上一幕聊天记录。
 * 复用当前穿越会话（同一 travId / 同一历史 key），只把 plotrunId 指到新幕的 state，
 * 追加上一幕的分隔 + 新幕预生成开场白；魂穿保留 charName，走原著线保留 identityId。 */
async function plotHistorySaved(k,rows,quiet){
  try{
    const s=saveHist(k,rows,quiet);
    return !!s && (s.durableSaved===true || s.ok===true || await s.pending===true);
  }catch(e){ return false; }
}
window.__plotlineNextStageImpl = async function(runId, stageId){
  let prev = null;
  try{ prev = (typeof CHAT !== "undefined" && CHAT && CHAT.travId) ? RP_TRAVERSE.get(CHAT.travId) : null; }catch(e){ prev = null; }
  if(!prev || prev.worldKind !== "book" || prev.worldId !== runId || (prev.mode !== "plotline" && prev.mode !== "soul")){
    try{ plotlineStart(runId, stageId, ""); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return;
  }
  let st = null, title = stageId;
  try{ st = RP_PLOTRUN.start(runId, stageId); const s0 = RP_PLOTRUN.listStages(runId).find(x=>x.id===stageId); if(s0 && s0.title) title = s0.title; }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  if(!st) return rpToast('剧情进度保存失败');
  const tr = Object.assign({}, prev, {plotrunId: st.id, anchorTitle: title});
  const k = chatHistKey();
  let opening = "";
  try{
    const cfg = (typeof getCfg === "function") ? getCfg() : {};
    const call = (typeof window.travOpeningCall === "function") ? window.travOpeningCall : ((c,m,t)=>RP_NET.complete(c,m,t));
    opening = await RP_TRAVERSE.genOpening(tr, cfg, call, { budget: { maxContext: (typeof getRpCfg==="function" ? getRpCfg().maxContext : 0), response: (typeof getRpCfg==="function" ? getRpCfg().respTokens : 0), stPreset: (typeof resolveStPreset==="function" ? resolveStPreset() : null) } });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!opening) opening = RP_TRAVERSE.offlineOpening(tr);
  const parsed = RP_TRAVERSE.parseWsBlock(opening);
  if(CHAT?.travId!==prev.id || RP_TRAVERSE.get(prev.id)?.plotrunId!==prev.plotrunId) return;
  let h; try{ h = getHist(k); }catch(e){}
  if(!Array.isArray(h)) return rpToast('历史读取失败，无法承接下一幕');
  const div = (typeof plotlineDivMsg === "function") ? plotlineDivMsg(tr) : null;
  const msg = {mid:(typeof nextMsgId === "function" ? nextMsgId() : "m" + Date.now().toString(36)), role:"assistant", content: parsed.clean || opening, ts: Date.now()};
  if(!RP_TRAVERSE.save(tr)) return rpToast('新幕绑定失败');
  if(!await plotHistorySaved(k,h.concat(div ? [div, msg] : [msg]))){
    if(RP_TRAVERSE.get(prev.id)?.plotrunId===st.id && !RP_TRAVERSE.save(prev)) return rpToast('开场保存和绑定回滚失败');
    return rpToast('开场保存失败');
  }
  try{ if(parsed.patch) RP_TRAVERSE.saveState(tr.id, RP_TRAVERSE.mergeState(RP_TRAVERSE.getState(tr.id), parsed.patch)); }catch(e){}
  if(CHAT?.travId!==prev.id) return;
  CHAT = {mode:"traverse", travId: tr.id};
  setNav("chat");
};
/* 从选幕列表进入一幕时，若同一本书已有旅人/魂穿会话，直接承接到新幕，不再弹选身份页。 */
window.__plotlineCarrySession = function(runId, stageId, plotrunId){
  try{
    for(const t of RP_TRAVERSE.recent()){
      if(t && t.mode && (t.mode === "plotline" || t.mode === "soul") && t.worldKind === "book" && t.worldId === runId && (t.identityId || t.charName)){
        let title = "走原著线";
        try{ const s0 = RP_PLOTRUN.listStages(runId).find(x=>x.id===stageId); if(s0 && s0.title) title = s0.title; }catch(e){}
        const base = {worldKind:"book", worldId:runId, worldName:t.worldName || runId, anchorTitle:title, plotrunId:plotrunId, directorMode:t.directorMode || "rewrite"};
        const opts = t.mode === "soul" ? {mode:"soul", charName:t.charName || ""} : {mode:"plotline", charName:"", identityId:t.identityId || ""};
        return RP_TRAVERSE.newSession(Object.assign(base, opts)) || false; // null 表示没有可承接身份。
      }
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return null;
};

/* 章节标签（HUD）在幕间自动续接后即时刷新，不用重进聊天 */
window.refreshPlotHud = function(){
  try{
    if(typeof CHAT === "undefined" || !CHAT || CHAT.mode !== "traverse") return;
    const chip = document.querySelector("#chathead .plotchip");
    if(!chip) return;
    const t = RP_TRAVERSE.get(CHAT.travId);
    if(!t || !t.plotrunId || typeof RP_PLOTRUN === "undefined") return;
    const st = RP_PLOTRUN.load(t.plotrunId);
    if(!st) return;
    const tmp = document.createElement("div");
    tmp.innerHTML = RP_PLOTRUN.hudHTML(st);
    const n = tmp.firstElementChild;
    if(n) chip.replaceWith(n);
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
};
