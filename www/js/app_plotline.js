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
try{ achvUnlock("ngplus_1"); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
const stages = RP_PLOTRUN.listStages(runId);
if(!stages.length){ rpToast("这本书的蓝图数据不见了"); return; }
rpToast("新的轮回开始了");
plotlineStart(runId, stages[0].id, "");
};

function stageEndHTML(s){
  if(!s) return "";
  /* 2026-12-16 容错: 同 endingHTML, 非数组真值不炸屏 */
  const ev = (Array.isArray(s.keyEvents) ? s.keyEvents : []).map(t=>`<li>${esc(t)}</li>`).join("");
  const ch = (Array.isArray(s.choices) ? s.choices : []).map(c=>`<div class="stageend-choice"><span class="stageend-cnode">${esc(c.node)}</span> —— 你选择了：${esc(c.choice)}</div>`).join("");
  let nx = "";
  if(s.next){
    nx = `<div class="stageend-next"><div class="stageend-ntitle">下一幕 · 第 ${s.next.no} 幕《${esc(s.next.title)}》</div>`
      + (s.next.firstTitle ? `<div class="stageend-nmeta">开场事件：${esc(s.next.firstTitle)}${s.next.actors && s.next.actors.length ? ` · 在场：${esc(s.next.actors.join("、"))}` : ""}</div>` : "")
      + `<button class="btn stageend-go" onclick="plotlineNextStage('${jq(s.runId)}','${jq(s.next.id)}')">进入下一幕 ›</button></div>`;
  }else{
    nx = `<div class="stageend-next"><div class="stageend-ntitle">全书终幕已走完</div><div class="stageend-nmeta">这本书的原著线到此结束，可以自由聊聊，或回选幕重走一幕。</div></div>`;
  }
  return `<div class="stageend"><div class="stageend-head">${icon("clapperboard",16)} 本幕走完 · 《${esc(s.stageTitle)}》</div>`
    + `<div class="stageend-meta">第 ${s.stageNo}/${s.totalStages} 幕 · 完成 ${s.done}/${s.total} 个事件</div>`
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
  try{
    if(typeof RP_AMBIENT === "undefined" || !RP_AMBIENT.enabled()) return;
    if(CHAT.mode === "traverse" || CHAT.mode === "group" || !CHAT.name) return;
    const k = chatHistKey();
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
    return { decIdx: h.length-3 };
  }catch(e){ return null; }
}
window.repickOption = async ()=>{
  const info = repickInfo();
  if(!info){ rpToast("之后已有新的对话，无法回退到决策点"); return; }
  if(!(await uiConfirm("回到决策点重新选择？", "你的选择和 AI 的回复会被删除，剧情回退一步。", "回退"))) return;
  const k = chatHistKey();
  let h = null;
  try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
  h.splice(h.length-2, 2); /* 删掉"你的选择 + AI回复" */
  saveHist(k, h);
  try{
    const ts = (typeof RP_TRAVERSE!=="undefined") ? RP_TRAVERSE.get(CHAT.travId) : null;
    if(ts && ts.plotrunId && typeof RP_PLOTRUN!=="undefined"){
      const st = RP_PLOTRUN.load(ts.plotrunId);
      if(st) RP_PLOTRUN.revertLast(st);
    }
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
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
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || m.role !== "assistant") return;
if(RP.swipe(m, dir)){ saveHist(k, h); renderChat(); achvUnlock("swipe_1"); }
};
window.delCandidateMsg = (idx)=>{
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return; }
const m = h[idx];
if(!m || m.role !== "assistant") return;
if(RP.delCandidate(m)){ saveHist(k, h); renderChat(); rpToast("已删除这个版本"); }
};
window.regenMsg = async (instruction)=>{
/* 小助手改写思路是本轮独立约束，不写进玩家消息或永久场景。 */
instruction = typeof instruction === "string" ? instruction.trim() : "";
/* P2-2: 与在飞流互斥——流式中重生会并发改同一批消息 */
if(STREAMING || document.getElementById("live")){ rpToast("正在生成中，等这条回复完成再重生"); return false; }
const rcfg = getRpCfg();
const cfg = Object.assign({}, getCfg(), {refusalFallback: rcfg.refusalFallback || ""});
const k = chatHistKey();
/* P0-3: 历史读失败则拒绝重生（不能拿空历史去覆盖） */
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败"); return false; }
let rname = CHAT.name;
if(CHAT.mode==="group"){
for(let i=h.length-1;i>=0;i--){ if(h[i].role==="assistant"&&h[i].speaker){ rname = h[i].speaker; break; } }
if(!rname && CHAT.members && CHAT.members.length) rname = CHAT.members[0];
STREAM_SPEAKER = rname;
}
if(CHAT.mode === "traverse") STREAM_SPEAKER = "世界";
setStreaming(true);
/* P0-4: 本轮独立 signal + 登记在飞代数/会话键 */
const __rsig = streamSignal();
__liveGen = __rsig.__gen; __liveKey = k;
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
optCards: false, optCount: rcfg.optCount, optMood: rcfg.optMood, optPack: rcfg.optPack || "native", optEvilAdult: !!rcfg.optEvilAdult,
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
optCards: false, optCount: rcfg.optCount, optMood: rcfg.optMood, optPack: rcfg.optPack || "native", optEvilAdult: !!rcfg.optEvilAdult,
plotOutline: activePlotOutline(), scenario: scenarioInstr(),
sceneText: getSceneText(), /* S1: 重生补传场景 */
pov: CHAT.pov || "player", person: CHAT.person || "second",
budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset()},
onToken: streamToken,
signal: __rsig,
onSystem: (preview, stats)=>{ LAST_SYSTEM = preview + "\n\n【预算】" + JSON.stringify(stats); LAST_STATS = stats; recordLastPrompt(stats); },
});
}
saveHist(k, r.history);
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
STREAM_SPEAKER = null;
setStreaming(false);
renderChat();
}
};;
/* 指定位置重生：对任意一条 AI 消息重试。做法是截掉该条及之后的历史，
 * 用它前面那条用户消息走正常发送管线重生成 —— 三模式（单聊/群聊/穿越）通用，
 * 顺带修了 regenMsg 在穿越模式下 CHAT.runId 为空的坏 key 问题。 */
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
/* 非末尾：会删掉后面的消息，先确认 */
const after = h.length - 1 - idx;
if(after > 0){
if(!(await uiConfirm("重生这条回复？", `会删掉它后面的 ${after} 条消息。`, "重生"))) return;
}
const userText = h[uidx].content;
/* U2: 非末尾重生先留内存快照；请求失败时撤销截断，不把 ghost 当作新剧情。 */
const snapshot = h.slice();
const rollback = ()=>{
saveHist(k, snapshot);
renderChat(false, {noAnim:true});
rpToast("重生失败，已恢复重生前的聊天记录");
};
saveHist(k, h.slice(0, idx));
renderChat();
try{
const ok = await sendChatText(userText);
if(ok === false) rollback();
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
if(uidx < 0){ rpToast("找不到要重发的那句话"); return; }
const after = h.length - 1 - idx;
if(after > 0){
if(!(await uiConfirm("重试这条？", `会删掉这条提示后面的 ${after} 条消息。`, "重试"))) return;
}
const um = h[uidx];
/* U2 残留（P1-5）: 截断前留内存快照；重发失败（返回 false / 抛错）恢复原历史，不丢剧情。 */
const snapshot = h.slice();
const rollback = ()=>{
saveHist(k, snapshot);
renderChat(false, {noAnim:true});
rpToast("重发失败，已恢复重发前的聊天记录");
};
saveHist(k, h.slice(0, uidx));
renderChat();
const keepNarr = CHAT.narrMode, keepSpk = CHAT.asSpeaker;
CHAT.narrMode = (um.mtype === "narr");
CHAT.asSpeaker = um.speaker || null;
try{
const ok = await sendChatText(um.content);
if(ok === false) rollback();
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
sendChatText(text);
};
const AUTO_GROUP_TEXT = "（你们继续聊，我听着）";
/* v13：群聊里接课后复盘追问。只认同修复盘线程（reviewThreadForGroup 非空）；
 * 普通群聊没有线程，完全不进这条分支。判分复用同修 v2 口径，回复只落导师一条。 */
async function studyReviewGroupReply(thread, text){
const k = chatHistKey();
let h = null;
try{ h = getHist(k); }catch(e){ rpToast("聊天记录读取失败，发送已取消"); return false; }
const now = Date.now();
h.push({mid: (typeof nextMsgId==="function" ? nextMsgId() : "m"+now.toString(36)),
  role:"user", content:text, ts:now, mtype:"player"});
saveHist(k, h);
renderChat(false, {realtime:true});
setStreaming(true);
let r = null;
try{ r = await ND_STUDY.reviewAnswer(thread.lessonId, text, now); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(r && r.handled && r.reply){
  h.push(r.reply);
}else{
  h.push({role:"assistant", speaker: thread.tutorName || "导师", ts:Date.now(),
    content:"（这一轮复盘已经收尾了，去课程页看看课后卡。）",
    studyEntry:{lesson:{id:thread.lessonId, title:thread.lessonTitle || ""}, review:true, due:0}});
}
saveHist(k, h);
setStreaming(false);
renderChat(true, {realtime:true});
try{ if(typeof window.refreshPlotHud === "function") window.refreshPlotHud(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
return true;
}
/* 前台决策点补生成（2026-12-12）：决策点回复偶尔仍不带选项块。正文已落盘显示，
 * 这里后台补一轮「只要选项块」的轻量生成，成功则把选项块追加到该条 AI 消息并重渲；
 * 失败静默（不弹错、不阻塞正文）。用 mid 定位消息，期间用户继续聊也不会写错条。 */
function optSupplementMessages(reply, count, mood, pack, evilAdult, fateBlock){
  var instr = (typeof optCardsInstr === "function") ? optCardsInstr(count, mood, pack, evilAdult)
    : "在末尾用 <small> 输出 2-6 个行动选项。";
  var tail = String(reply || "");
  if(tail.length > 1500) tail = tail.slice(-1500); /* 轻量：只带上文末尾 */
  var fateTxt = fateBlock ? ("\n\n" + String(fateBlock)) : "";
  return [
    {role: "system", content: "你只输出剧情选项块，不续写正文，不解释。"},
    {role: "user", content: "下面是已经写完的一段剧情：\n\n" + tail + "\n\n" + instr + fateTxt + "\n只输出选项块本身。"}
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
/* 2026-12-31：选项后置生成。主请求只写正文，不再注入 optCardsInstr；
 * 只有原著线前台决策点或入戏模式（ScenePlay）在回复后单独补选项，自由聊天默认不出选项。 */
function resolveOptMode(rcfg){
  try{
    const m = rcfg && rcfg.optMode;
    if(m === "off" || m === "auto" || m === "always") return m;
    if(rcfg && rcfg.optCards === false) return "off";
  }catch(e){}
  return "auto";
}
function shouldAutoOptCards(isTrav, travId, scenePlayOn, optMode){
  const mode = (optMode === "off" || optMode === "always" || optMode === "auto") ? optMode : "auto";
  if(mode === "off") return false;
  if(mode === "always") return true;
  try{
    if(isTrav && travId && typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.decisionNode(travId)) return true;
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  return !!scenePlayOn;
}
/* 原著重演：节拍来自 RP_PLOTRUN 正式前台节点链（distill_builtin 在 canonReplay 开启时
 * 把第三幕替换成 10 拍前台节点）；不再另存 localStorage 节拍状态，避免和 plotrun 双轨。 */
function canonCurrentBeat(pid, runId, stageId){
  try{
    if(!pid || typeof RP_PLOTRUN === "undefined" || !RP_PLOTRUN.load) return null;
    const st = RP_PLOTRUN.load(pid);
    if(!st) return null;
    const all = (typeof RP_PLOTRUN.allNodes === "function" ? RP_PLOTRUN.allNodes(runId) : []) || [];
    let fg = all.filter(function(n){ return n && n.execution === "foreground"; });
    if(!fg.length) return null;
    /* 若 plotrun 游标仍在声明幕，取该幕前台节点；若游标被推进到后续幕，仍锁在最近一个
     * 还有未完成前台节点的幕（第三幕），不回退/不跳拍。 */
    let stages = [];
    try{ stages = (typeof RP_PLOTRUN.listStages === "function" ? RP_PLOTRUN.listStages(runId) : []) || []; }catch(e){}
    let curIdx = stages.findIndex(function(s){ return s && s.id === st.stageId; });
    if(curIdx < 0) curIdx = stages.length - 1;
    let pick = null;
    for(let i = curIdx; i >= 0; i--){
      const sid = stages[i] && stages[i].id;
      if(!sid) continue;
      const list = fg.filter(function(n){ return n.stageId === sid; });
      if(!list.length) continue;
      const done = {}; (st.completedNodeIds || []).forEach(function(id){ done[id] = 1; });
      const next = list.find(function(n){ return !done[n.id]; });
      if(next){ pick = {idx: list.indexOf(next), total: list.length, node: next, stageId: sid}; break; }
    }
    if(!pick){
      return {done:true, idx:0, total:0, text:""};
    }
    return {done:false, idx:pick.idx, total:pick.total, text:String(pick.node.intent || pick.node.title || ""), nodeId:pick.node.id, nodeStageId:pick.stageId};
  }catch(e){ return null; }
}
function canonBeatPrompt(pid, runId, stageId){
  const c = canonCurrentBeat(pid, runId, stageId);
  if(!c || c.done) return "";
  return "【原著重演 · 强制节拍 " + (c.idx + 1) + "/" + c.total + "】" + c.text +
    "\n这是原剧本第三幕的规定事件。本轮必须围绕并推进这一节拍，不许用新谜题/新反派/新合同替代，不许提前揭露幕后或跳到后续节拍；未完成就停在本拍，不得自行推进。";
}
function canonChatContext(){
  try{
    if(typeof CHAT === "undefined" || !CHAT || CHAT.mode !== "traverse" || !CHAT.travId) return null;
    const t = (typeof RP_TRAVERSE !== "undefined" && RP_TRAVERSE.get) ? RP_TRAVERSE.get(CHAT.travId) : null;
    const pid = t && t.plotrunId;
    if(!pid) return null;
    const st = (typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.load) ? RP_PLOTRUN.load(pid) : null;
    if(!st) return null;
    return {pid:pid, runId:st.runId, stageId:st.stageId};
  }catch(e){ return null; }
}
function canonCheckMessages(reply, beat){
  return [
    {role:"system", content:"你是原著重演的节拍检查员。只根据本轮正文判断给定节拍的核心事件是否在正文里明确写出；严禁把玩家消息、玩家声明或此前轮次算作完成。只输出 JSON。"},
    {role:"user", content:"当前必须完成的节拍：" + beat + "\n\n本轮正文：\n" + String(reply || "").slice(-6000) +
      "\n\n只有本轮正文中明确出现该节拍的核心动作/结果，才返回 {\"done\":true}；否则返回 {\"done\":false,\"reason\":\"正文缺什么\"}。只输出 JSON。"}
  ];
}
async function canonCheckNarrative(history, userText, cfg, rcfg, pid, runId, stageId){
  try{
    if(!rcfg || !rcfg.canonReplay || !pid) return null;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return null;
    const cur = canonCurrentBeat(pid, runId, stageId);
    if(!cur || cur.done) return null;
    const h = history || [];
    let idx = -1;
    for(let i = h.length - 1; i >= 0; i--){ if(h[i] && h[i].role === "assistant" && !h[i].ghost){ idx = i; break; } }
    if(idx < 0) return null;
    const raw = await RP_NET.complete(cfg, canonCheckMessages(String(h[idx].content || ""), cur.text), 0.1, null,
      {maxTokens: 1200, tag: "canoncheck", reasoningEffort: rcfg.reasoningEffort || ""});
    if(typeof window !== "undefined") window.__canonRaw = raw;
    const o = parseAutoFix(raw);
    if(o && o.done === true){
      const st = RP_PLOTRUN.load(pid);
      if(st && cur.nodeId && typeof RP_PLOTRUN.completeNode === "function"){
        RP_PLOTRUN.completeNode(st, cur.nodeId, userText);
      }
      if(typeof window !== "undefined") window.__lastCanon = {done:true, beat:cur.idx + 1};
      return {done:true, beat:cur.idx + 1};
    }
    if(typeof window !== "undefined") window.__lastCanon = {done:false, reason:o && o.reason || ""};
    return {done:false, reason:(o && o.reason) || ""};
  }catch(e){ return null; }
}
function canonFixMessages(draft, beat, reason, userText){
  return [
    {role:"system", content:"你是原著重演的强制补拍编辑。只补/改到当前节拍真正发生，严禁新增节拍以外的新反派、新谜题、新合同。只输出 JSON。"},
    {role:"user", content:"当前必须完成的节拍：" + beat + "\n\n检查发现缺：" + (reason || "该节拍未完成") +
      "\n\n玩家本轮行动：" + String(userText || "") + "\n\n正文：\n" + String(draft || "") +
      "\n\n请补写或改写正文，使该节拍的核心事件明确发生（可加一小段转场；保留原有可用段落与人物语气；不要输出选项）。返回 {\"revised\":\"完整修订正文\"}。只输出 JSON。"}
  ];
}
async function canonFixNarrative(history, userText, cfg, rcfg, beat, reason){
  try{
    if(!rcfg || !rcfg.canonReplay || !beat) return null;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return null;
    const h = history || [];
    let idx = -1;
    for(let i = h.length - 1; i >= 0; i--){ if(h[i] && h[i].role === "assistant" && !h[i].ghost){ idx = i; break; } }
    if(idx < 0) return null;
    const draft = String(h[idx].content || "");
    const raw = await RP_NET.complete(cfg, canonFixMessages(draft, beat, reason, userText), 0.2, null,
      {maxTokens: 2200, tag: "canonfix", reasoningEffort: rcfg.reasoningEffort || ""});
    const o = parseAutoFix(raw);
    const rev = o && String(o.revised || "").trim();
    if(!rev || rev.length < 60) return null;
    h[idx].content = rev;
    return {revised:true};
  }catch(e){ return null; }
}
const NO_OPT_GUARD = "【输出格式】本轮到正文结束：只写场景、动作与对白，不要输出选项块（不要 <small>、<roleplay_options>、编号选项或“请选择你的下一步行动”），选项由系统另行处理。";
/* 每轮自动修正：独立 critic 调用，只做纠错，不续写；通过返回 ok:true，否则给修订正文。 */
function autoFixMessages(draft, recent, userText, canonBeat){
  let hist = "";
  try{
    hist = (recent || []).filter(m => m && m.content).map(m => {
      const who = m.role === "user" ? "玩家" : (m.role === "assistant" ? "叙述" : m.role);
      return who + "：" + String(m.content || "").slice(-1000);
    }).join("\n\n");
    if(hist.length > 8000) hist = hist.slice(-8000);
  }catch(e){}
  const canonBlock = canonBeat ? ("\n\n【原著强制节拍】\n" + canonBeat + "\n修订稿必须让这个节拍的核心事件在本轮正文中真正发生；若草稿漏掉了玩家刚做的行动或节拍结果，必须补写出来（可加必要转场）；不得用新谜题替代，不得只写一半停住。") : "";
  return [
    {role: "system", content: "你是连载小说的现场校对编辑。只检查并修正已写好的正文，严禁续写新剧情、新增未铺垫的人物或线索。只输出 JSON，不要 markdown。"},
    {role: "user", content:
      "【玩家刚做的行动】\n" + String(userText || "") + "\n\n" +
      "【最近对话】\n" + hist + "\n\n" +
      "【主模型刚写的正文】\n" + String(draft || "") + "\n\n" +
      "检查这些硬问题：1) 是否跳回旧场景/开场/重演设定；2) 是否无视或改写了玩家刚做的关键行动；3) 是否与最近对话事实/人物关系矛盾；4) 是否机械重复倒计时或选项块；5) 是否出现元叙述/角色失忆。" +
      canonBlock + "\n" +
      "若都通过且（若有）强制节拍已完成，返回 {\"ok\":true}。若存在问题，返回 {\"ok\":false,\"issues\":[\"具体问题\"],\"revised\":\"修订后的完整正文\"}。只改有问题部分，保持原有中文小说行文与人物语气；若原文含 <scene_notes>...</scene_notes>，原样保留该隐藏块；不要输出选项块。"}
  ];
}
function parseAutoFix(raw){
  try{
    let s = String(raw || "").trim();
    s = s.replace(/^```[a-zA-Z]*\s*/, "").replace(/\s*```$/, "");
    const a = s.indexOf("{"), b = s.lastIndexOf("}");
    if(a < 0 || b <= a) return null;
    return JSON.parse(s.slice(a, b + 1));
  }catch(e){ return null; }
}
/* 命运线（P0 WP3）：提交校验 / 低频 Steer 的纯消息与解析。
 * fatecheck 只读本轮正文 + 当前章目标/代价/检查条件/变量，不读玩家消息或历史。 */
function storyRuntimeContext(line, rcfg){
  try{
    if(!rcfg && typeof getRpCfg === "function"){
      try{ rcfg = getRpCfg(); }catch(e){}
    }
    if(!(rcfg && rcfg.fateLine && !rcfg.canonReplay)) return null;
    if(!line || typeof line !== "object") return null;
    var lineRunId = (line.runId == null) ? "" : String(line.runId);
    if(!lineRunId) return null;
    var authoring = (typeof globalThis !== "undefined") ? globalThis.__FS_STORY_PILOT_AUTHORING__ : null;
    if(!authoring) return null;
    if(typeof RP_STORYRUNTIME === "undefined" || !RP_STORYRUNTIME
      || typeof RP_STORYRUNTIME.compile !== "function" || typeof RP_STORYRUNTIME.open !== "function") return null;
    var compiled = RP_STORYRUNTIME.compile(authoring);
    if(!compiled || compiled.ok !== true || !compiled.story || compiled.story.story_id !== lineRunId) return null;
    var sessionId = line.scopeId || ((typeof CHAT !== "undefined" && CHAT) ? CHAT.travId : "");
    if(!sessionId) return null;
    var opened = RP_STORYRUNTIME.open(sessionId, authoring);
    if(!opened || opened.ok !== true) return null;
    return { sessionId: sessionId, authoring: authoring, story: compiled.story, open: opened };
  }catch(e){ return null; }
}
/* P2 结局后续约束（RP_PLOTENDINGHOOK）：与 fatecheck 同一 story/state 来源；
 * 仅当当前 story 的 plotending 已结算且 promptBlock 非空时返回提示块。
 * 未结算 / 缺模块 / 异常返回空串，保持原有提示零变化；不写存储、不改状态。 */
function endingHookPrompt(line, rcfg){
  try{
    var __srtx = storyRuntimeContext(line, rcfg);
    if(!__srtx) return "";
    var __story = __srtx.story;
    var __state = (__srtx.open && __srtx.open.state) ? __srtx.open.state : null;
    if(!__story || !__state) return "";
    if(typeof RP_PLOTENDINGHOOK === "undefined" || !RP_PLOTENDINGHOOK) return "";
    var __opts = { runId: __srtx.sessionId };
    var __sum = RP_PLOTENDINGHOOK.summary(__story, __state, __opts);
    var __settled = !!(__sum && __sum.settled === true);
    var __raw = "";
    try{
      __raw = RP_PLOTENDINGHOOK.promptBlock(__story, __state, __opts);
    }catch(e){ __raw = ""; }
    var __block = (typeof __raw === "string") ? __raw.trim() : "";
    if(!__settled) __block = "";
    if(typeof window !== "undefined"){
      window.__lastFate = window.__lastFate || {};
      window.__lastFate.endingHook = { settled: __settled, len: __block.length };
    }
    return __block;
  }catch(e){ return ""; }
}
function parseFateCheck(raw){
  try{
    const fateIdOf = (v)=>{
      if(typeof v === "string") return v.trim();
      if(typeof v === "number" && isFinite(v)) return String(v);
      if(!v || typeof v !== "object" || Array.isArray(v)) return "";
      const keys = ["event_id", "eventId", "anchor_id", "anchorId", "id"];
      for(let i = 0; i < keys.length; i++){
        const k = keys[i];
        if(!Object.prototype.hasOwnProperty.call(v, k)) continue;
        const raw = v[k];
        if(typeof raw === "string") return raw.trim();
        if(typeof raw === "number" && isFinite(raw)) return String(raw);
      }
      return "";
    };
    const fateCleanIds = (rawList)=>{
      const out = [], seen = Object.create(null);
      const add = (v)=>{
        const id = fateIdOf(v);
        if(!id || seen[id]) return;
        seen[id] = 1;
        out.push(id);
      };
      const visit = (v, depth)=>{
        if(depth > 4 || v === null || v === undefined) return;
        if(typeof v === "string" || typeof v === "number" || typeof v === "boolean"){ add(v); return; }
        if(Array.isArray(v)){ for(let i = 0; i < v.length; i++) visit(v[i], depth + 1); return; }
        if(typeof v === "object") add(v);
      };
      visit(rawList, 0);
      return out;
    };
    const fateRoleOf = (v)=>{
      if(typeof v === "string") return v.trim();
      if(typeof v === "number" && isFinite(v)) return String(v);
      if(Array.isArray(v)){
        const parts = [];
        for(let i = 0; i < v.length; i++){
          const s = fateRoleOf(v[i]);
          if(s && parts.indexOf(s) < 0) parts.push(s);
        }
        return parts.join("、");
      }
      return "";
    };
    const fateCleanContributions = (rawList)=>{
      const out = [], seen = Object.create(null);
      const addItem = (item)=>{
        const eventId = fateIdOf(item);
        let role = "";
        if(item && typeof item === "object" && !Array.isArray(item)){
          const roleKeys = ["role", "roles", "player_role", "playerRole"];
          for(let i = 0; i < roleKeys.length; i++){
            const k = roleKeys[i];
            if(!Object.prototype.hasOwnProperty.call(item, k)) continue;
            role = fateRoleOf(item[k]);
            if(role) break;
          }
        }
        if(!eventId && !role) return;
        const key = eventId + "\u0000" + role;
        if(seen[key]) return;
        seen[key] = 1;
        out.push({ event_id: eventId, role: role });
      };
      const visit = (v, depth)=>{
        if(depth > 4 || v === null || v === undefined) return;
        if(typeof v === "string" || typeof v === "number"){ addItem(v); return; }
        if(Array.isArray(v)){ for(let i = 0; i < v.length; i++) visit(v[i], depth + 1); return; }
        if(typeof v === "object") addItem(v);
      };
      visit(rawList, 0);
      return out;
    };
    const o = parseAutoFix(raw);
    if(o && typeof o === "object" && !Array.isArray(o)){
      const vars = (o.vars && typeof o.vars === "object" && !Array.isArray(o.vars)) ? o.vars : {};
      const hasOwn = (k)=>Object.prototype.hasOwnProperty.call(o, k);
      const ev = (o.evidence && typeof o.evidence === "object" && !Array.isArray(o.evidence)) ? o.evidence : {};
      const pick = (k, alt)=>{
        if(hasOwn(k)) return o[k];
        if(hasOwn(alt)) return o[alt];
        if(Object.prototype.hasOwnProperty.call(ev, k)) return ev[k];
        if(Object.prototype.hasOwnProperty.call(ev, alt)) return ev[alt];
        return undefined;
      };
      const completedEvents = fateCleanIds(pick("completedEvents", "completed_events"));
      const anchorsCompleted = fateCleanIds(pick("anchorsCompleted", "anchors_completed"));
      const playerContributions = fateCleanContributions(pick("playerContributions", "player_contributions"));
      return {
        vars: vars,
        progressed: o.progressed === true,
        goalMet: o.goalMet === true,
        failureMet: o.failureMet === true,
        costPaid: o.costPaid === true,
        note: (o.note == null) ? "" : String(o.note),
        completedEvents: completedEvents,
        anchorsCompleted: anchorsCompleted,
        playerContributions: playerContributions
      };
    }
    /* 严格 JSON 失败时的保守 salvage：逐字段正则 + 单字段 JSON.parse，不猜造缺失证据。 */
    const rawText = (raw == null) ? "" : String(raw);
    let recovered = false;
    const readBool = (re)=>{
      const m = rawText.match(re);
      if(!m) return false;
      recovered = true;
      return m[1] === "true";
    };
    const progressed = readBool(/"progressed"\s*:\s*(true|false)(?![A-Za-z0-9_])/);
    const goalMet = readBool(/"goalMet"\s*:\s*(true|false)(?![A-Za-z0-9_])/);
    const failureMet = readBool(/"failureMet"\s*:\s*(true|false)(?![A-Za-z0-9_])/);
    const costPaid = readBool(/"costPaid"\s*:\s*(true|false)(?![A-Za-z0-9_])/);
    let salvVars = {};
    const varsM = rawText.match(/"vars"\s*:\s*(\{[^{}]*\})/);
    if(varsM){
      try{
        const pv = JSON.parse(varsM[1]);
        if(pv && typeof pv === "object" && !Array.isArray(pv)){
          const out = {};
          const keys = Object.keys(pv);
          let kept = 0;
          for(let i = 0; i < keys.length; i++){
            const k = keys[i];
            if(k === "__proto__" || k === "constructor" || k === "prototype") continue;
            const val = pv[k];
            if(typeof val === "number" && isFinite(val)){ out[k] = val; kept++; }
          }
          if(kept > 0 || keys.length === 0){
            salvVars = out;
            recovered = true;
          }
        }
      }catch(e){}
    }
    let note = "";
    const noteM = rawText.match(/"note"\s*:\s*("(?:\\.|[^"\\])*")/);
    if(noteM){
      try{
        const nv = JSON.parse(noteM[1]);
        if(typeof nv === "string"){
          note = nv.slice(0, 2000);
          recovered = true;
        }
      }catch(e){}
    }
    const readIdArray = (re)=>{
      const m = rawText.match(re);
      if(!m) return [];
      try{
        const arr = JSON.parse(m[1]);
        if(!Array.isArray(arr)) return [];
        const simple = [];
        for(let i = 0; i < arr.length; i++){
          const v = arr[i];
          if(typeof v === "string" || typeof v === "number") simple.push(v);
        }
        recovered = true;
        return fateCleanIds(simple);
      }catch(e){ return []; }
    };
    const completedEvents = readIdArray(/"completedEvents"\s*:\s*(\[(?:[^\[\]{}"]|"(?:\\.|[^"\\])*")*\])/);
    const anchorsCompleted = readIdArray(/"anchorsCompleted"\s*:\s*(\[(?:[^\[\]{}"]|"(?:\\.|[^"\\])*")*\])/);
    let playerContributions = [];
    const contribM = rawText.match(/"playerContributions"\s*:\s*(\[(?:[^\[\]{}"]|"(?:\\.|[^"\\])*"|\{(?:[^{}"]|"(?:\\.|[^"\\])*")*\})*\])/);
    if(contribM){
      try{
        const arr = JSON.parse(contribM[1]);
        if(Array.isArray(arr)){
          const simple = [];
          for(let i = 0; i < arr.length; i++){
            const v = arr[i];
            if(typeof v === "string"){ simple.push(v); continue; }
            if(v && typeof v === "object" && !Array.isArray(v)
              && (Object.prototype.hasOwnProperty.call(v, "event_id") || Object.prototype.hasOwnProperty.call(v, "role"))){
              simple.push({ event_id: v.event_id, role: v.role });
            }
          }
          playerContributions = fateCleanContributions(simple);
          recovered = true;
        }
      }catch(e){}
    }
    if(!recovered) return null;
    return {
      vars: salvVars,
      progressed: progressed,
      goalMet: goalMet,
      failureMet: failureMet,
      costPaid: costPaid,
      note: note,
      completedEvents: completedEvents,
      anchorsCompleted: anchorsCompleted,
      playerContributions: playerContributions,
      salvaged: true
    };
  }catch(e){ return null; }
}
/* 命运线（P0 WP4）：主叙事前的行动预裁决。只输出导演建议，不携带状态差量，
 * 不能直接提交 line/vars/goal；任何解析/网络失败都静默返回 null。 */
function parseFatePlan(raw){
  try{
    const o = parseAutoFix(raw);
    if(!o || typeof o !== "object" || Array.isArray(o)) return null;
    const it = o.intent;
    let action = "", feasible = null, riskRaw = null;
    if(it && typeof it === "object" && !Array.isArray(it)){
      action = (typeof it.action === "string") ? it.action : "";
      feasible = it.feasible;
      riskRaw = it.risk;
    } else if(typeof it === "string"){
      /* 兼容模型把 intent 压平成动作字符串、把 feasible/risk 放到顶层的情况 */
      action = it;
      feasible = o.feasible;
      riskRaw = o.risk;
    } else if(typeof o.action === "string"){
      action = o.action;
      feasible = o.feasible;
      riskRaw = o.risk;
    }
    if(typeof feasible !== "boolean") return null;
    action = action.trim();
    if(!action) return null;
    const risk = (riskRaw == null) ? "medium" : String(riskRaw).trim().toLowerCase();
    if(risk !== "low" && risk !== "medium" && risk !== "high") return null;
    const lvl = (o.decisionLevel == null) ? "" : String(o.decisionLevel).trim();
    if(lvl !== "L0" && lvl !== "L1" && lvl !== "L2" && lvl !== "L3" && lvl !== "L4") return null;
    const planNote = (o.planNote == null) ? "" : String(o.planNote).trim();
    const alternative = (o.alternative == null) ? "" : String(o.alternative).trim();
    const pauseReason = (o.pauseReason == null) ? "" : String(o.pauseReason).trim();
    return {
      intent: {action: action, feasible: feasible, risk: risk},
      decisionLevel: lvl,
      planNote: planNote,
      alternative: alternative,
      pauseReason: pauseReason
    };
  }catch(e){ return null; }
}
function fatePlanMessages(userText, line, ch, history){
  let checksText = "", varsText = "", histText = "";
  try{ checksText = JSON.stringify(ch && ch.checks != null ? ch.checks : null); }catch(e){ checksText = ""; }
  try{ varsText = JSON.stringify(line && line.vars ? line.vars : {}); }catch(e){ varsText = "{}"; }
  try{
    const hs = Array.isArray(history) ? history.slice(-6) : [];
    histText = hs.filter(m => m && (m.role === "user" || m.role === "assistant") && m.content)
      .map(m => (m.role === "user" ? "玩家" : "叙述") + "：" + String(m.content).slice(0, 400))
      .join("\n").slice(-1800);
  }catch(e){ histText = ""; }
  return [
    {role:"system", content:"你是命运线的行动预裁决导演。只判断玩家本轮行动在当前世界、人物、能力与时代边界内是否可行、风险与决策级别，并给出简短导演提示；建议不是事实，不能携带或直接提交状态差量，不能替玩家做重大选择，不泄露后续章节计划。只输出 JSON，不要 markdown。"},
    {role:"user", content:
      "玩家本轮输入：\n" + String(userText || "").slice(0, 1200) + "\n\n" +
      "当前章节：" + String(ch && (ch.id || ch.chapterId) || "") + (ch && ch.title ? " " + ch.title : "") + "\n" +
      "当前目标：" + String(ch && ch.objective || "") + "\n" +
      "代价：" + String(ch && ch.cost || "") + "\n" +
      "检查条件：" + checksText + "\n" +
      "当前进度变量：" + varsText + "\n" +
      "最近对话：\n" + (histText || "（无）") + "\n\n" +
      "只输出 JSON：{\"intent\":{\"action\":\"玩家意图摘要\",\"feasible\":boolean,\"risk\":\"low|medium|high\"},\"decisionLevel\":\"L0|L1|L2|L3|L4\",\"planNote\":\"给主叙事的短导演提示\",\"alternative\":\"不可行时的可行替代（可空）\",\"pauseReason\":\"可空\"}。feasible 必须是布尔；decisionLevel 只能是 L0、L1、L2、L3、L4 之一。只输出 JSON。"}
  ];
}
function fatePlanBlock(plan){
  if(!plan || typeof plan !== "object" || Array.isArray(plan)) return "";
  const it = (plan.intent && typeof plan.intent === "object") ? plan.intent : {};
  const action = String(it.action || "").replace(/\s+/g, " ").trim().slice(0, 180);
  const feasible = it.feasible === true;
  const risk = String(it.risk || "medium").replace(/\s+/g, " ").trim().slice(0, 20);
  const lvl = String(plan.decisionLevel || "").trim().slice(0, 8);
  const planNote = String(plan.planNote || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const alternative = String(plan.alternative || "").replace(/\s+/g, " ").trim().slice(0, 240);
  const pauseReason = String(plan.pauseReason || "").replace(/\s+/g, " ").trim().slice(0, 160);
  const out = [];
  out.push("【导演裁决】意图：" + action + "；" + (feasible ? "可行" : "不可行")
    + "；风险：" + risk + "；决策级别：" + lvl);
  if(planNote) out.push("导演提示：" + planNote);
  if(alternative) out.push("可行替代：" + alternative);
  if(pauseReason) out.push("暂停原因：" + pauseReason);
  if(!feasible){
    out.push("硬约束：必须承认玩家意图，说明语义空气墙/不可行原因并给出可行替代；不得把不可能动作写成成功，不得替玩家做重大选择。");
  }
  if(lvl === "L3" || lvl === "L4"){
    out.push("硬约束：关键选择需保留真实决策，不得替玩家自动选择或跳过。");
  }
  return out.join("\n");
}
async function fatePlanNarrative(userText, __fline, history, cfg, rcfg){
  try{
    if(!__fline || typeof RP_FATELINE === "undefined" || !RP_FATELINE.activeChapter) return null;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return null;
    const ch = RP_FATELINE.activeChapter(__fline);
    if(!ch) return null;
    const __srtx = storyRuntimeContext(__fline, rcfg);
    if(__srtx && typeof RP_STORYJUDGE !== "undefined" && RP_STORYJUDGE
      && typeof RP_STORYJUDGE.checkIntent === "function"){
      const __rules = (__srtx.story && Array.isArray(__srtx.story.judge_rules)) ? __srtx.story.judge_rules : [];
      let __verdict = null;
      try{
        __verdict = RP_STORYJUDGE.checkIntent(__srtx.story, __srtx.open.state, {text: String(userText || "")}, {rules: __rules});
      }catch(e){ __verdict = null; }
      if(typeof window !== "undefined"){
        window.__lastFate = window.__lastFate || {};
        window.__lastFate.judge = __verdict;
      }
      if(__verdict && __verdict.ok === true && __verdict.hardBlock === true){
        const plan = {
          intent: {action: String(userText || "").slice(0, 180), feasible: false, risk: "high"},
          decisionLevel: __verdict.decisionLevel || "L3",
          planNote: (__verdict.reasons || []).join("；").slice(0, 240),
          alternative: "",
          pauseReason: __verdict.code || "rule_block"
        };
        if(typeof window !== "undefined"){
          window.__lastFate = window.__lastFate || {};
          window.__lastFate.plan = plan;
        }
        return plan;
      }
    }
    const raw = await RP_NET.complete(cfg, fatePlanMessages(userText, __fline, ch, history), 0.1, null,
      {maxTokens: 600, tag: "fateplan", reasoningEffort: (rcfg && rcfg.reasoningEffort) || ""});
    const plan = parseFatePlan(raw);
    if(!plan) return null;
    if(typeof window !== "undefined"){
      window.__lastFate = window.__lastFate || {};
      window.__lastFate.plan = plan;
    }
    return plan;
  }catch(e){ return null; }
}
function fateCheckMessages(reply, line, ch, storyBlock, playerText){
  let checksText = "", varsText = "";
  try{ checksText = JSON.stringify(ch && ch.checks != null ? ch.checks : null); }catch(e){ checksText = ""; }
  try{ varsText = JSON.stringify(line && line.vars ? line.vars : {}); }catch(e){ varsText = "{}"; }
  const blockText = (typeof storyBlock === "string") ? storyBlock.trim() : "";
  const storyPart = blockText ? ("\n\n【当前章锚点与场景提示】\n" + blockText.slice(0, 4000)
    + "\n\n【章节证据输出要求】\n只依据本轮正文里明确写出的事实提交章节证据，严禁把玩家消息、玩家声明、玩家意图或此前轮次当作证据，不得凭空完成锚点，不得把没有根据的文本当作证据。\n"
    + "锚点完成判定以 completion_predicate 为准：fixed_facts 是叙事事实提示，不要求逐字复述；completion_predicate 为变量谓词且本轮正文使其为真、前置锚点已完成时，必须把该锚点 id 加入 completedEvents/anchorsCompleted；mandatory_participation 的 player_contributed 满足时（正文有玩家角色实际参与/交付结果，玩家本轮行动仅用于贡献判定），必须同时把该锚点 id 加入 completedEvents/anchorsCompleted 与 playerContributions。\n"
    + "必须同时返回本节新字段：completedEvents（字符串数组，已完成事件/锚点 id）、anchorsCompleted（字符串数组，已完成锚点 id）、playerContributions（数组，元素为 {\"event_id\":\"事件或锚点 id\",\"role\":\"玩家角色\"}）。本轮正文没有章节锚点证据时返回空数组，不得推测。"
    + "playerContributions 可依据本轮玩家明确写出的行动填写（仅用于 mandatory_participation 贡献判定）；但 completedEvents/anchorsCompleted 仍必须由本轮正文中的实际结果支撑，不能用玩家自述替代。") : "";
  const storyFields = blockText ? ", \"completedEvents\":[\"...\"], \"anchorsCompleted\":[\"...\"], \"playerContributions\":[{\"event_id\":\"...\",\"role\":\"...\"}]" : "";
  return [
    {role:"system", content:"你是命运线目标层的提交校验员。只根据本轮正文里明确写出的事实，判断目标变量增量、是否有进展、目标是否达成、失败条件是否触发、代价是否支付。严禁把玩家消息、玩家声明、玩家意图或此前轮次当作完成证据；正文没有证据就返回空增量与 false。只输出 JSON，不要 markdown。"},
    {role:"user", content:
      "当前章节：" + String(ch && (ch.id || ch.chapterId) || "") + (ch && ch.title ? " " + ch.title : "") + "\n" +
      "当前目标：" + String(ch && ch.objective || "") + "\n" +
      "代价：" + String(ch && ch.cost || "") + "\n" +
      "检查条件：" + checksText + "\n" +
      "当前进度变量：" + varsText + "\n\n" +
      "本轮正文：\n" + String(reply || "").slice(-6000)
      + (playerText ? ("\n\n【玩家本轮行动（仅用于 mandatory_participation 贡献判定，不能单独作为事件完成证据）】\n" + String(playerText || "").slice(-2000)) : "")
      + storyPart + "\n\n" +
      "只输出 JSON：{\"vars\":{...}（本轮相对当前变量的数字增量，没有就给 {}）, \"progressed\":boolean, \"goalMet\":boolean, \"failureMet\":boolean, \"costPaid\":boolean, \"note\":\"简短证据说明\"" + storyFields + "}。只输出 JSON。"}
  ];
}
/* P1-6d：fateCheck 保存/切章后即时刷新聊天头 HUD（不重建聊天页）。
 * 与 app.js showTraverseChat 同口径：命运线 HUD + 试点 StoryRuntime HUD；
 * 只读 load 不写状态，缺失 DOM/模块静默。 */
function refreshStoryHud(line){
  try{
    if(!line || typeof line !== "object") return;
    if(typeof document === "undefined") return;
    if(!document || !document.querySelector) return;
    const head = document.querySelector(".chead-main");
    if(!head) return;
    let html = "";
    try{
      if(typeof RP_FATELINE !== "undefined" && RP_FATELINE
        && typeof RP_FATELINE.load === "function" && typeof RP_FATELINE.hudHTML === "function"){
        html += RP_FATELINE.hudHTML(RP_FATELINE.load(line.runId, line.scopeId)) || "";
      }
    }catch(e){}
    try{
      if(typeof RP_STORYRUNTIME !== "undefined" && RP_STORYRUNTIME
        && typeof RP_STORYRUNTIME.hudHTML === "function"
        && typeof __FS_STORY_PILOT_AUTHORING__ !== "undefined" && __FS_STORY_PILOT_AUTHORING__){
        html += RP_STORYRUNTIME.hudHTML(line.scopeId, __FS_STORY_PILOT_AUTHORING__, line.runId) || "";
      }
    }catch(e){}
    let host = head.querySelector("#story_hud");
    if(!host){
      host = document.createElement("span");
      host.id = "story_hud";
      const mark = head.querySelector(".aimark");
      if(mark && mark.parentNode) mark.parentNode.insertBefore(host, mark);
      else head.appendChild(host);
    }
    host.innerHTML = html;
  }catch(e){}
}
async function fateCheckNarrative(reply, __fline, cfg, rcfg, playerText){
  try{
    if(!__fline || typeof RP_FATELINE === "undefined" || !RP_FATELINE.activeChapter) return null;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return null;
    const ch = RP_FATELINE.activeChapter(__fline);
    if(!ch) return null;
    let __srtx = null;
    try{
      if(typeof storyRuntimeContext === "function") __srtx = storyRuntimeContext(__fline, rcfg);
    }catch(e){ __srtx = null; }
    let storyBlock = "";
    if(__srtx){
      try{ storyBlock = RP_STORYRUNTIME.chapterPrompt(__srtx.sessionId, __srtx.authoring) || ""; }
      catch(e){ storyBlock = ""; }
    }
    let raw = "", check = null;
    const __maxTry = 2;
    for(let __try = 1; __try <= __maxTry; __try++){
      try{
        raw = await RP_NET.complete(cfg, fateCheckMessages(reply, __fline, ch, storyBlock, playerText), 0.1, null,
          {maxTokens: 1800, tag: "fatecheck", reasoningEffort: (rcfg && rcfg.reasoningEffort) || ""});
        check = parseFateCheck(raw);
        if(typeof window !== "undefined"){ window.__lastFate = window.__lastFate || {}; window.__lastFate.checkRaw = String(raw || "").slice(0, 4000); window.__lastFate.checkAttempts = __try; window.__lastFate.checkError = check ? "" : "parse_failed"; }
        if(check) break;
      }catch(e){
        if(typeof window !== "undefined"){ window.__lastFate = window.__lastFate || {}; window.__lastFate.checkAttempts = __try; window.__lastFate.checkError = "request_failed:" + String(e && e.message || e).slice(0, 200); }
      }
    }
    /* 前两次仍空回复/解析失败时，追加一次缩窄上下文的 JSON 重试；不改前两次 prompt/maxTokens。 */
    if(!check){
      const __try = 3;
      try{
        let __checksText = "", __varsText = "";
        try{ __checksText = JSON.stringify(ch && ch.checks != null ? ch.checks : null); }catch(e){ __checksText = ""; }
        try{ __varsText = JSON.stringify(__fline && __fline.vars ? __fline.vars : {}); }catch(e){ __varsText = "{}"; }
        const __blockText = (typeof storyBlock === "string") ? storyBlock.trim() : "";
        const __storyPart = __blockText ? ("\n\n【当前章锚点与场景提示】\n" + __blockText.slice(0, 1200)
          + "\n\n【章节证据输出要求】\n只依据本轮正文里明确写出的事实提交章节证据，严禁把玩家消息、玩家声明、玩家意图或此前轮次当作证据，不得凭空完成锚点，不得把没有根据的文本当作证据。\n"
          + "锚点完成判定以 completion_predicate 为准：fixed_facts 是叙事事实提示，不要求逐字复述；completion_predicate 为变量谓词且本轮正文使其为真、前置锚点已完成时，必须把该锚点 id 加入 completedEvents/anchorsCompleted；mandatory_participation 的 player_contributed 满足时（正文有玩家角色实际参与/交付结果，玩家本轮行动仅用于贡献判定），必须同时把该锚点 id 加入 completedEvents/anchorsCompleted 与 playerContributions。\n"
          + "必须同时返回本节新字段：completedEvents（字符串数组，已完成事件/锚点 id）、anchorsCompleted（字符串数组，已完成锚点 id）、playerContributions（数组，元素为 {\"event_id\":\"事件或锚点 id\",\"role\":\"玩家角色\"}）。本轮正文没有章节锚点证据时返回空数组，不得推测。"
          + "playerContributions 可依据本轮玩家明确写出的行动填写（仅用于 mandatory_participation 贡献判定）；但 completedEvents/anchorsCompleted 仍必须由本轮正文中的实际结果支撑，不能用玩家自述替代。") : "";
        const __storyFields = __blockText ? ", \"completedEvents\":[\"...\"], \"anchorsCompleted\":[\"...\"], \"playerContributions\":[{\"event_id\":\"...\",\"role\":\"...\"}]" : "";
        const __msgs = [
          {role:"system", content:"你是命运线目标层的提交校验员。只根据本轮正文里明确写出的事实，判断目标变量增量、是否有进展、目标是否达成、失败条件是否触发、代价是否支付。严禁把玩家消息、玩家声明、玩家意图或此前轮次当作完成证据；正文没有证据就返回空增量与 false。只输出 JSON，不要任何解释；无证据返回空数组。"},
          {role:"user", content:
            "当前章节：" + String(ch && (ch.id || ch.chapterId) || "") + (ch && ch.title ? " " + ch.title : "") + "\n" +
            "当前目标：" + String(ch && ch.objective || "") + "\n" +
            "代价：" + String(ch && ch.cost || "") + "\n" +
            "检查条件：" + __checksText + "\n" +
            "当前进度变量：" + __varsText + "\n\n" +
            "本轮正文：\n" + String(reply || "").slice(-3000)
            + (playerText ? ("\n\n【玩家本轮行动（仅用于 mandatory_participation 贡献判定，不能单独作为事件完成证据）】\n" + String(playerText || "").slice(-1200)) : "")
            + __storyPart + "\n\n" +
            "只输出 JSON：{\"vars\":{...}（本轮相对当前变量的数字增量，没有就给 {}）, \"progressed\":boolean, \"goalMet\":boolean, \"failureMet\":boolean, \"costPaid\":boolean, \"note\":\"简短证据说明\"" + __storyFields + "}。只输出 JSON，不要任何解释。"}
        ];
        raw = await RP_NET.complete(cfg, __msgs, 0.1, null,
          {maxTokens: 1600, tag: "fatecheck", reasoningEffort: (rcfg && rcfg.reasoningEffort) || ""});
        check = parseFateCheck(raw);
        if(typeof window !== "undefined"){ window.__lastFate = window.__lastFate || {}; window.__lastFate.checkRaw = String(raw || "").slice(0, 4000); window.__lastFate.checkAttempts = __try; window.__lastFate.checkError = check ? "" : "parse_failed"; }
      }catch(e){
        if(typeof window !== "undefined"){ window.__lastFate = window.__lastFate || {}; window.__lastFate.checkAttempts = __try; window.__lastFate.checkError = "request_failed:" + String(e && e.message || e).slice(0, 200); }
      }
    }
    if(!check) return null;
    const delta = check.vars;
    let hasDelta = false;
    try{
      hasDelta = Object.keys(delta || {}).some(function(k){ return Number(delta[k]) !== 0; });
    }catch(e){ hasDelta = false; }
    /* 模型偶尔会把“有进展”标成 true 但 vars 为空；以实际差量/目标/失败/代价为准，避免误清 stalled。 */
    const progressed = check.progressed === true && (hasDelta || check.goalMet || check.failureMet || check.costPaid === true);
    check.progressed = progressed;
    const note = check.note;
    if(check.costPaid === true) RP_FATELINE.markCostPaid(__fline, true);
    RP_FATELINE.applyDelta(__fline, delta, progressed);
    let costPending = false;
    if(__srtx){
      let storyCommit = null, storyStatus = null, storyAdvance = null;
      let storyComplete = false, blocked = "";
      try{
        storyCommit = RP_STORYRUNTIME.commitEvidence(__srtx.sessionId, __srtx.authoring, {
          turnId: "fate:" + String(__fline.turn),
          text: reply,
          completedEvents: check.completedEvents,
          anchorsCompleted: check.anchorsCompleted,
          playerContributions: check.playerContributions
        });
      }catch(e){ storyCommit = { ok: false, code: "internal_error" }; }
      const commitOk = !!(storyCommit && storyCommit.ok === true);
      if(!commitOk) blocked = "commit_failed";
      try{
        storyStatus = RP_STORYRUNTIME.status(__srtx.sessionId, __srtx.authoring);
      }catch(e){ storyStatus = null; }
      storyComplete = !!(storyStatus && storyStatus.ok === true
        && storyStatus.chapterStatus && storyStatus.chapterStatus.complete === true);
      if(!__fline.outcome){
        const costOk = check.costPaid === true || RP_FATELINE.isCostPaid(__fline);
        const storyResolve = commitOk && storyComplete && costOk;
        if(check.failureMet && !storyResolve){
          RP_FATELINE.resolveChapter(__fline, "failed", note || "failureMet");
        }else if(storyResolve){
          try{
            storyAdvance = RP_STORYRUNTIME.advance(__srtx.sessionId, __srtx.authoring,
              { turnId: "adv:" + String(__fline.turn) });
          }catch(e){ storyAdvance = { ok: false, code: "internal_error" }; }
          const advOk = !!(storyAdvance && (storyAdvance.ok === true || storyAdvance.code === "no_next_chapter"));
          if(advOk) RP_FATELINE.resolveChapter(__fline, "resolved", note || "story_chapter_complete");
          else blocked = (storyAdvance && storyAdvance.code) ? String(storyAdvance.code) : "advance_failed";
        }else if(check.goalMet && costOk){
          if(commitOk && !storyComplete){
            costPending = true;
            blocked = "chapter_incomplete";
          }else if(!commitOk){
            blocked = "commit_failed";
          }
        }else if(check.goalMet && !costOk){
          costPending = true;
        }
      }
      if(typeof window !== "undefined"){
        window.__lastStory = {
          ok: commitOk,
          sessionId: __srtx.sessionId,
          runId: String(__fline.runId),
          commit: storyCommit,
          status: storyStatus,
          advance: storyAdvance,
          storyComplete: storyComplete,
          blocked: blocked
        };
      }
    }else if(!__fline.outcome){
      const costOk = check.costPaid === true || RP_FATELINE.isCostPaid(__fline);
      if(check.goalMet && costOk) RP_FATELINE.resolveChapter(__fline, "resolved", note);
      else if(check.failureMet) RP_FATELINE.resolveChapter(__fline, "failed", note || "failureMet");
      else if(check.goalMet && !costOk) costPending = true;
    }
    RP_FATELINE.save(__fline);
    if(typeof refreshStoryHud === "function") refreshStoryHud(__fline);
    if(typeof window !== "undefined"){
      window.__lastFate = window.__lastFate || {};
      window.__lastFate.check = check;
      window.__lastFate.costPending = costPending;
    }
    return check;
  }catch(e){ return null; }
}
function parseFateSteer(raw){
  try{
    const o = parseAutoFix(raw);
    if(!o || typeof o !== "object" || Array.isArray(o)) return null;
    const text = (o.text == null) ? "" : String(o.text).trim();
    const missing = (o.missing == null) ? "" : String(o.missing).trim();
    if(!text && !missing) return null;
    let pacing = String(o.pacing == null ? "" : o.pacing).trim().toLowerCase();
    if(pacing !== "escalate" && pacing !== "resolve" && pacing !== "hold" && pacing !== "twist") pacing = "hold";
    return {missing: missing, text: text, pacing: pacing};
  }catch(e){ return null; }
}
function fateSteerMessages(line, ch){
  let checksText = "", varsText = "";
  try{ checksText = JSON.stringify(ch && ch.checks != null ? ch.checks : null); }catch(e){ checksText = ""; }
  try{ varsText = JSON.stringify(line && line.vars ? line.vars : {}); }catch(e){ varsText = "{}"; }
  return [
    {role:"system", content:"你是命运线的叙事导演。只在故事连续无进展时，根据当前章节目标、缺失状态与已用变量，给出一条下一步回归提示：缺什么、下一步往哪推、节奏如何；这是建议不是命令，不泄露后续章节计划。只输出 JSON，不要 markdown。"},
    {role:"user", content:
      "当前章节：" + String(ch && (ch.id || ch.chapterId) || "") + (ch && ch.title ? " " + ch.title : "") + "\n" +
      "当前目标：" + String(ch && ch.objective || "") + "\n" +
      (ch && ch.cost ? "代价：" + String(ch.cost) + "\n" : "") +
      "检查条件：" + checksText + "\n" +
      "已用进度变量：" + varsText + "\n" +
      "连续无进展回合：" + String((line && line.stalled) || 0) + "\n" +
      "缺失状态：当前章节检查条件仍未满足，请判断还缺什么。\n\n" +
      "只输出 JSON：{\"missing\":\"缺什么\",\"text\":\"下一步叙事提示（简短、可执行）\",\"pacing\":\"escalate|resolve|hold|twist 之一\"}。pacing 只能是 escalate、resolve、hold、twist 之一。只输出 JSON。"}
  ];
}
async function fateSteerNarrative(__fline, cfg, rcfg){
  try{
    if(!__fline || typeof RP_FATELINE === "undefined" || !RP_FATELINE.activeChapter) return null;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return null;
    const ch = RP_FATELINE.activeChapter(__fline);
    if(!ch) return null;
    const raw = await RP_NET.complete(cfg, fateSteerMessages(__fline, ch), 0.2, null,
      {maxTokens: 500, tag: "fatesteer", reasoningEffort: (rcfg && rcfg.reasoningEffort) || ""});
    const steer = parseFateSteer(raw);
    if(!steer) return null;
    RP_FATELINE.setSteer(__fline, steer);
    RP_FATELINE.save(__fline);
    if(typeof window !== "undefined"){
      window.__lastFate = window.__lastFate || {};
      window.__lastFate.steer = steer;
    }
    return steer;
  }catch(e){ return null; }
}
async function autoFixNarrative(history, userText, cfg, rcfg, canonBeat){
  try{
    if(!rcfg || !rcfg.autoFix) return null;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return null;
    const h = history || [];
    let idx = -1;
    for(let i = h.length - 1; i >= 0; i--){
      if(h[i] && h[i].role === "assistant" && !h[i].ghost){ idx = i; break; }
    }
    if(idx < 0) return null;
    const m = h[idx];
    const draft = String(m.content || "").trim();
    if(draft.length < 40) return null;
    const raw = await RP_NET.complete(cfg, autoFixMessages(draft, h.slice(Math.max(0, idx - 7), idx), userText, canonBeat), 0.2, null,
      {maxTokens: 1800, tag: "autofix", reasoningEffort: rcfg.reasoningEffort || ""});
    const o = parseAutoFix(raw);
    if(!o) return null;
    if(o.ok === true) return {ok: true};
    const rev = String(o.revised || "").trim();
    if(rev.length < 40) return null;
    m.content = rev;
    if(typeof window !== "undefined") window.__lastAutoFix = {ok: false, issues: o.issues || []};
    return {ok: false, issues: o.issues || []};
  }catch(e){ return null; }
}
async function supplementOptCards(k, mid, replyText, count, mood, pack, evilAdult, fateBlock){
  try{
    if(!mid || !replyText) return;
    if(typeof RP_NET === "undefined" || !RP_NET.complete) return;
    var cfg = (typeof getCfg === "function") ? getCfg() : {};
    var rcfg = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {};
    var r = await RP_NET.complete(cfg, optSupplementMessages(replyText, count, mood, pack, evilAdult, fateBlock), 0.7, null,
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
function optRepairMessages(reply, oldFull, issue, count, mood, evilAdult, fateBlock){
  var instr = (typeof optCardsInstr === "function") ? optCardsInstr(count, mood, "roleplay", evilAdult)
    : "在末尾用 <roleplay_options> 输出 4-6 个选项。";
  var tail = String(reply || "");
  if(tail.length > 1500) tail = tail.slice(-1500);
  var why = {missing: "正文缺少选项块", count: "选项数量不是 4-6 个", length: "选项内容合计不在 100-200 字", evil: "没有恰好 1 个以【邪恶】开头的邪恶响应"}[issue] || issue;
  var fateTxt = fateBlock ? ("\n\n" + String(fateBlock)) : "";
  return [
    {role: "system", content: "你只输出合规的剧情选项块，不续写正文，不解释。"},
    {role: "user", content: "下面是已经写完的剧情：\n\n" + tail + "\n\n"
      + (oldFull ? "上一版选项块不合规：\n" + oldFull + "\n\n原因：" + why + "。请重写并替换它。" : "上一版没有选项块（" + why + "）。请在末尾补上选项块。")
      + "\n" + instr + fateTxt + "\n只输出选项块本身。"}
  ];
}
async function repairRoleplayOptCards(k, mid, replyText, count, mood, evilAdult, fateBlock){
  try{
    if(!mid || !replyText || typeof RP_NET === "undefined" || !RP_NET.complete) return;
    var cur = (typeof parseAnyOptCard === "function") ? parseAnyOptCard(replyText) : null;
    var issue = (typeof roleplayOptIssue === "function") ? roleplayOptIssue(cur) : "";
    if(!issue) return;
    var cfg = (typeof getCfg === "function") ? getCfg() : {};
    var rcfg = (typeof getRpCfg === "function") ? (getRpCfg() || {}) : {};
    var r = await RP_NET.complete(cfg, optRepairMessages(replyText, cur ? cur.full : "", issue, count, mood, evilAdult, fateBlock), 0.7, null,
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
window.sendChatText = async (text)=>{
const cfg = getCfg();
const meta = window.__chatSendMeta || {};
window.__chatSendMeta = null;
text = String(text||"").trim();
if(!text) return false;
/* 群聊主持首版：同一在飞操作不接受第二次提交，避免一次输入并发记两次。 */
if(STREAMING && CHAT.mode === "group" && CHAT.hostEnabled !== false) return false;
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
try{ if(CHAT.mode === "single" && typeof captureStateSnapshot === "function") captureStateSnapshot(h); }
catch(e){ console.warn('[fusheng]', e && e.message || e); }
setStreaming(true);
/* P0-4: 本轮独立 signal + 登记在飞代数/会话键 */
const __sig = streamSignal();
__liveGen = __sig.__gen; __liveKey = k;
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
cfg: Object.assign({}, cfg, {maxContext: rcfg.maxContext, summaryModel: rcfg.summaryModel, npcCast: rcfg.npcCast,
  refusalFallback: rcfg.refusalFallback || ""}),
history: h,
temperature: rcfg.temperature, topP: rcfg.topP,
maxTokens: conciseOn ? Math.min(rcfg.respTokens, 300) : rcfg.respTokens,
reasoningEffort: rcfg.reasoningEffort || "",
concise: conciseOn,
optCards: false, optCount: rcfg.optCount, optMood: rcfg.optMood, optPack: rcfg.optPack || "native", optEvilAdult: !!rcfg.optEvilAdult, /* 主请求不注入选项；选项在回复后单独生成 */
plotOutline: activePlotOutline(), scenario: scenarioInstr(), oocOn: rcfg.ooc,
extraPrompt: diceInstrFor(text, __diceFavor), /* 掷骰判定指令(带骰签时才有; 行动骰吃好感修正) */
sceneText: getSceneText(), /* S-7 高权重场景 */
chapterIdx: getChapterIdx(), /* 章节进度：角色知识截止 */
userMtype: CHAT.narrMode ? "narr" : (CHAT.asSpeaker ? "npc" : "player"),
userSpeaker: CHAT.asSpeaker || null,
pov: CHAT.pov || "player", person: CHAT.person || "second",
onUserMsg: ()=>{ renderChat(true, {realtime:true}); },
budget: {maxContext: rcfg.maxContext, response: rcfg.respTokens, preset: rcfg.preset, stPreset: resolveStPreset(),
  loreBudget: rcfg.loreBudget, loreMaxHits: rcfg.loreMaxHits},
signal: __sig, onToken: streamToken,
onSpeaker: (sp)=>{ STREAM_SPEAKER = sp; showPenWait(); /* v42-10: 群聊下一位提笔 */ },
onSpeakerDone: ()=>{ saveHist(k, h); const live = document.getElementById("live"); renderChat(false, {realtime:true, streamedMid:live && h.length ? h[h.length-1].mid : null}); },
onPush: ()=>{ saveHist(k, h); },
onSystem: (preview, stats)=>{ LAST_SYSTEM = preview + "\n\n【预算】" + JSON.stringify(stats); LAST_STATS = stats; recordLastPrompt(stats); },
/* PPA 二遍对齐: 档位/模型经由 opts.ppa 透传; onAligning 在气泡上提示"对齐中…" */
ppa: {mode: rcfg.ppaMode||"key", model: (rcfg.ppaModel||"").trim(), summaryModel: rcfg.summaryModel||""},
onAligning: (on, finalText)=>{
  const live = document.getElementById("live");
  if(on){ if(live && !document.getElementById("ppa-aligning")) live.insertAdjacentHTML("beforeend", `<span id="ppa-aligning" style="opacity:.55">（对齐中…）</span>`); }
  else { const a = document.getElementById("ppa-aligning"); if(a) a.remove(); if(live && finalText != null) live.textContent = finalText; }
},
};
/* 原著重演：把当前强制节拍压进主请求，并禁用自由选项，避免玩家/模型随意拆局。 */
let __canonCtx = null, __canonNote = "";
try{
  if(rcfg.canonReplay && isTrav && typeof canonChatContext === "function"){
    __canonCtx = canonChatContext();
    if(__canonCtx) __canonNote = canonBeatPrompt(__canonCtx.pid, __canonCtx.runId, __canonCtx.stageId);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__canonNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __canonNote].filter(Boolean).join("\n");
/* 命运线目标层（P0 WP3）：仅原著还原（fateLine 开启且非 canonReplay）的穿越会话启用；
 * runId 与 WP2 HUD 同口径取 trav.worldId；非试点/无卡 ensure 返回 null 则不注入、零变化。
 * canonReplay 严格 10 拍优先，命运线整条路径被忽略。默认关闭时无调用、无变化。 */
let __fline = null, __fateSteerInjected = false, __fateNote = "";
try{
  if(rcfg.fateLine && !rcfg.canonReplay && isTrav && CHAT && CHAT.travId
    && typeof RP_FATELINE !== "undefined" && typeof RP_TRAVERSE !== "undefined"){
    const __ftrav = RP_TRAVERSE.get(CHAT.travId);
    const runId = (__ftrav && __ftrav.worldId) ? __ftrav.worldId : "";
    if(runId) __fline = RP_FATELINE.ensure(runId, __ftrav.id);
    if(__fline){
      __fateNote = RP_FATELINE.promptBlock(__fline) || "";
      __fateSteerInjected = !!(__fateNote && __fline.lastSteer && __fline.lastSteer.used !== true);
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__fateNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __fateNote].filter(Boolean).join("\n");
/* 命运线 fateplan（P0 WP4）：主请求前预裁决，只作导演建议，不直接改 line/vars/goal；
 * canonReplay 严格路径忽略；解析/网络失败静默，不阻塞主请求；结果不重复叠加。 */
let __fatePlanNote = "";
try{
  if(__fline && rcfg.fateLine && !rcfg.canonReplay && isTrav
    && typeof fatePlanNarrative === "function"){
    const __fatePlan = await fatePlanNarrative(text, __fline, h, sendOpts.cfg, rcfg);
    if(__fatePlan) __fatePlanNote = fatePlanBlock(__fatePlan);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__fatePlanNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __fatePlanNote].filter(Boolean).join("\n");
/* P2 结局后续约束：仅已结算结局且 promptBlock 非空时并入主叙事 system 增补；
 * 未结算/缺模块/异常返回空，完全保持旧提示；每轮最多一份。 */
let __endingHookNote = "";
try{
  if(__fline && rcfg.fateLine && !rcfg.canonReplay && isTrav
    && typeof endingHookPrompt === "function"){
    __endingHookNote = endingHookPrompt(__fline, rcfg) || "";
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
if(__endingHookNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __endingHookNote].filter(Boolean).join("\n");
/* 选项后置：只因「当前是原著线决策点」或显式「入戏模式」在回复后补选项。
 * 自由聊天即使 rcfg.optCards=true，也不把选项塞进主叙事调用。 */
let __wantOpts = false;
const __optMode = (typeof resolveOptMode === "function") ? resolveOptMode(rcfg) : "auto";
let __isPlotDecision = false;
try{
  __isPlotDecision = !!(isTrav && CHAT && CHAT.travId && typeof RP_PLOTRUN !== "undefined" && RP_PLOTRUN.decisionNode(CHAT.travId));
  if(shouldAutoOptCards(isTrav, CHAT && CHAT.travId, false, __optMode)){
    __wantOpts = true;
    if(__isPlotDecision) sendOpts.optCount = 3;
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 入戏模式（2026-11-25 ScenePlay 打包）：单聊开启时强制每轮 3 个推进选项 */
/* 编排层（2026-12-01 走剧本整改五）：场景状态机 tick, 编排段随发注入 */
try{
  if(!isGroup && !isTrav && typeof RP_SCENEPLAY !== "undefined" && RP_SCENEPLAY.isOn(CHAT.runId, CHAT.name)){
    if(__optMode !== "off"){ __wantOpts = true; sendOpts.optCount = 3; }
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
if(__canonNote) __wantOpts = false; /* 原剧本重演：自由选项关闭，避免拆原局 */
/* P1: 出戏值检测（穿越模式下每次玩家发言都算一次） */
if(isTrav && !__travAutoNext) travOocCheck(CHAT.travId, text);
/* 统计型反 slop: 上一轮统计出的文风提醒（口头禅计数/整句复读），一次性压尾 */
const __slopNote = (typeof RP_SLOPSTAT !== "undefined") ? RP_SLOPSTAT.noteFor(k) : "";
if(__slopNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __slopNote].filter(Boolean).join("\n");
/* 主叙事请求只写正文：即使历史里留有旧选项块，也不让模型继续模仿选项格式；选项后置单独生成。 */
sendOpts.extraPrompt = [sendOpts.extraPrompt, NO_OPT_GUARD].filter(Boolean).join("\n");
/* 二期验货纠偏注：上一轮验货留下的一次性指令，取走即清 */
const __vNote = (typeof RP_VERIFY !== "undefined") ? RP_VERIFY.noteFor(k) : "";
if(__vNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __vNote].filter(Boolean).join("\n");
/* 二期久别重逢注：走剧本当前节点有久未出场的人，带羁绊簿破冰指令 */
const __bNote = (isTrav && typeof RP_BONDS !== "undefined") ? RP_BONDS.reunionNote(CHAT.travId) : "";
if(__bNote) sendOpts.extraPrompt = [sendOpts.extraPrompt, __bNote].filter(Boolean).join("\n");
/* 三期扑空留痕：找不在场的人 -> 扑空指令（留痕落盘）；此前扑空的人在场 -> 旧痕回收 */
let __seekNote = "";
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
    if(_names.length) __seekNote = RP_LIFESIM.seekNote(k, text, { names: _names, present: _present,
      daypart: RP_LIFESIM.daypartOfWorld(k),
      identityOf: (nm)=>{ try{ const c = RP.findCard(_runForCards, nm); return (c && c.fields && (c.fields.core_identity || c.fields.identity)) || ""; }catch(e){ return ""; } } });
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
  extraPrompt: [travExtraPrompt(CHAT.travId, text, __travAutoNext), diceInstrFor(text), __slopNote, __vNote, __bNote, __seekNote, __bqQuest, __ngBlock].filter(Boolean).join("\n") + (__canonNote ? ("\n" + __canonNote) : "") + (__fateNote ? ("\n" + __fateNote) : "") + (__fatePlanNote ? ("\n" + __fatePlanNote) : "") + (__endingHookNote ? ("\n" + __endingHookNote) : "") + "\n" + NO_OPT_GUARD})
: await RP.send(CHAT.runId, CHAT.name, text, sendOpts);
/* 主叙事请求不产出选项；模型若仍模仿历史写出选项块，落盘前剥掉，避免污染正文与后续上下文。
 * 决策点需要选项时由下方 supplementOptCards / repairRoleplayOptCards 独立调用补。 */
try{
  const _lm = r && r.history && r.history[r.history.length - 1];
  if(_lm && _lm.role === "assistant" && !_lm.ghost && typeof parseAnyOptCard === "function"){
    const _oc = parseAnyOptCard(_lm.content);
    if(_oc && _oc.full) _lm.content = String(_lm.content || "").replace(_oc.full, "").replace(/\s+$/g, "");
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 每轮自动修正：主请求落盘前跑独立 critic；失败静默保留原文，不阻塞选项后置。 */
try{
  if(!isGroupHost && r && !r.aborted && !r.failed && !r.stale && rcfg.autoFix && typeof autoFixNarrative === "function"){
    const _af = await autoFixNarrative(r.history, text, sendOpts.cfg, rcfg, __canonNote);
    if(_af && _af.ok === false){
      const _alm = r.history && r.history[r.history.length - 1];
      if(_alm && _alm.role === "assistant" && typeof parseAnyOptCard === "function"){
        const _aoc = parseAnyOptCard(_alm.content);
        if(_aoc && _aoc.full) _alm.content = String(_alm.content || "").replace(_aoc.full, "").replace(/\s+$/g, "");
      }
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 原著重演：检查并推进当前节拍；只记录状态，不改正文。 */
try{
  if(__canonCtx && rcfg.canonReplay && r && !r.aborted && !r.failed && !r.stale && typeof canonCheckNarrative === "function"){
    const _cc = await canonCheckNarrative(r.history, text, sendOpts.cfg, rcfg, __canonCtx.pid, __canonCtx.runId, __canonCtx.stageId);
    if(_cc && _cc.done === false && _cc.reason && typeof canonFixNarrative === "function"){
      const _cb = canonCurrentBeat(__canonCtx.pid, __canonCtx.runId, __canonCtx.stageId);
      if(_cb && !_cb.done){
        const _cf = await canonFixNarrative(r.history, text, sendOpts.cfg, rcfg, _cb.text, _cc.reason);
        if(_cf && _cf.revised){
          await canonCheckNarrative(r.history, text, sendOpts.cfg, rcfg, __canonCtx.pid, __canonCtx.runId, __canonCtx.stageId);
        }
      }
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 命运线（P0 WP3）：主回复成功后才消耗本轮已注入的 Steer；随后 fatecheck 只看本轮正文，
 * 以模型返回的差量推进目标层并落盘章节结果；连续无进展时低频生成一条下轮才用的 Steer。
 * 请求失败/中断/ghost 不 consume、不 fatecheck；解析/网络失败静默保留原状态，不阻塞正文落盘。 */
try{
  const _flLast = r && r.history && r.history[r.history.length - 1];
  const _flOk = !!(__fline && rcfg.fateLine && !rcfg.canonReplay && r && !r.aborted && !r.failed && !r.stale
    && _flLast && _flLast.role === "assistant" && !_flLast.ghost);
  if(_flOk && __fateSteerInjected){
    RP_FATELINE.consumeSteer(__fline);
    RP_FATELINE.save(__fline);
  }
  if(_flOk && typeof RP_NET !== "undefined" && RP_NET.complete && typeof fateCheckNarrative === "function"){
    await fateCheckNarrative(_flLast.content, __fline, sendOpts.cfg, rcfg, text);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 主持单人提交已在 RP.sendGroupHost 内按 op/revision 写盘；旧回调不能再用自己的快照覆盖当前历史。 */
if(!isGroupHost) saveHist(k, r.history);
/* 命运线 fatesteer：正文落盘后再判断连续无进展，生成一条下一轮才注入的 Steer；
 * 网络/解析失败静默，不影响正文保存，也不阻塞本轮提示注入。 */
try{
  const _flLastS = r && r.history && r.history[r.history.length - 1];
  const _flOkS = !!(__fline && rcfg.fateLine && !rcfg.canonReplay && r && !r.aborted && !r.failed && !r.stale
    && _flLastS && _flLastS.role === "assistant" && !_flLastS.ghost);
  if(_flOkS && typeof RP_FATELINE !== "undefined" && RP_FATELINE.needsSteer(__fline, 3)
    && !(RP_FATELINE.evaluate(__fline) && !RP_FATELINE.isCostPaid(__fline))
    && typeof fateSteerNarrative === "function"){
    await fateSteerNarrative(__fline, sendOpts.cfg, rcfg);
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 主持取消/失败在提交边界结束，不能继续触发配图、心跳、成就、统计或其它轮后动作。 */
if(isGroupHost && (r.aborted || r.stale || r.failed)) return false;
/* 场景自动配图：仅在正文成功提交后触发，不阻塞阅读与输入。 */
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
  if(!r.aborted && !r.failed && !__requestFailed && CHAT && CHAT.travId && typeof RP_TRAVERSE!=="undefined" && !(__canonCtx && rcfg.canonReplay)){
    const _ts2 = RP_TRAVERSE.get(CHAT.travId);
    if(_ts2 && _ts2.plotrunId && typeof RP_PLOTRUN!=="undefined"){
      const _st2 = RP_PLOTRUN.load(_ts2.plotrunId);
      if(_st2 && _st2.currentNodeId){
        /* P0-2: 前台节点先过确定性完成判定（选项点击 / 与节点标题·条件关键词重叠），
         * 未命中则本轮停留：不 completeNode、不落好感/出场/结算，下一轮导演素材
         * 会带“仍在等待你的决定”。后台事件与死锁保险在 canAdvance 内处理。 */
        let _fromOpt = false;
        try{
          const _pk = window.__plotPick;
          if(_pk && _pk.text === String(text||"").trim() && (Date.now() - _pk.ts) < 60000) _fromOpt = true;
          window.__plotPick = null;
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        const _adv = RP_PLOTRUN.canAdvance(_st2, _st2.currentNodeId, text, {fromOption:_fromOpt});
        if(_adv.ok){
        const _wasFin = RP_PLOTRUN.isFinished(_st2);
        const _doneNodeId = _st2.currentNodeId;
        const _fateRec = (_st2.fate && _st2.fate[_doneNodeId]) || null;
        const _playerDriven = typeof RP_PLOTRUN.hasPlayerChoice === "function" && RP_PLOTRUN.hasPlayerChoice(_adv);
        RP_PLOTRUN.completeNode(_st2, _st2.currentNodeId, text);
        /* 关系奖励只在玩家参与推进时入账；后台自动织入与死锁强制推进只推进节点。 */
        if(_playerDriven) try{
          const _dn = RP_PLOTRUN.nodeById(_st2.runId, _doneNodeId);
          const _isFate = typeof RP_FATE !== "undefined" && !!(_dn && RP_FATE.isFateNode(_dn));
          const _amt = _isFate ? 8 : (_dn && _dn.execution === "foreground" ? 6 : 4);
          (RP_PLOTRUN.actorsOf(_st2.runId, _doneNodeId) || []).slice(0, 3).forEach(function(_nm){
            try{ RP_WIRING.applyFavorDelta(_st2.runId, _nm, _amt, { milestone: _isFate }); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
          });
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        /* 命运骰卡：本节点刚掷过骰就把结果卡落进历史（同节点只落一次） */
        try{
          if(_fateRec && _fateRec.fresh && typeof RP_FATE !== "undefined"){
            const _fh = getHist(k);
            if(_fh && !_fh.some(m=>m && m.fate && m.fate.nodeId === _fateRec.nodeId)){
              _fh.push({role:"assistant", fate:{nodeId:_fateRec.nodeId, title:_fateRec.title,
                roll:_fateRec.roll, chance:_fateRec.chance, tier:_fateRec.tier, upgraded:!!_fateRec.upgraded},
                ts:Date.now(), content: RP_FATE.cardText(_fateRec)});
              saveHist(k, _fh);
            }
            _fateRec.fresh = false;
            RP_PLOTRUN.save(_st2);
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        /* 二期关系演化：出场登记（久别重逢判定用）+ 羁绊记账（只认系统事件：
           命运节点完成、或标题带羁绊语义的节点完成，记在场前两名演员之间） */
        try{
          const _actors2 = RP_PLOTRUN.actorsOf(_st2.runId, _doneNodeId) || [];
          const _seen2 = _st2.actorSeen || (_st2.actorSeen = {});
          _actors2.forEach(function(_nm2){ _seen2[_nm2] = (_st2.completedNodeIds || []).length; });
          RP_PLOTRUN.save(_st2);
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
                apply: function(_n, _d){ try{ RP_WIRING.applyFavorDelta(_st2.runId, _n, _d, {}); }catch(e){ console.warn('[fusheng]', e && e.message || e); } } });
            }
          }
        }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        if(!_wasFin && RP_PLOTRUN.isFinished(_st2)){
          achvUnlock("plotline_1");
          /* 幕末结算卡：走完一幕的当轮把结算追加进历史（去重防重复触发） */
          try{
            const _settle = RP_PLOTRUN.settlementFor(_st2);
            if(_settle && !_settle.next) achvUnlock("plotline_all");
            if(_settle){
              const _hh = getHist(k);
              if(_hh && !_hh.some(m=>m && m.stageEnd && m.stageEnd.stageId === _settle.stageId)){
                _hh.push({role:"assistant", stageEnd:_settle, ts:Date.now(),
                  content:"【本幕结算】《" + _settle.stageTitle + "》走完（" + _settle.done + "/" + _settle.total + "）。"});
                /* 全书结局卡（#15）：紧跟终幕结算，完本才有，同一历史只落一次 */
                if(!_settle.next){
                  try{
                    const _end = RP_PLOTRUN.bookEnding(_st2.runId);
                    if(_end && !_hh.some(m=>m && m.ending)){
                      const _idx = (window.__DATA__ && window.__DATA__.index) || [];
                      const _r = _idx.find(x=>x.run_id===_st2.runId) || {};
                      RP_PLOTRUN.recordNgPlus(_st2.runId, _end, _r.novel || "");
                      _hh.push({role:"assistant", ending:_end, ts:Date.now(),
                        content:"【结局】全书 " + _end.totalStages + " 幕走完（" + _end.doneNodes + "/" + _end.totalNodes + " 个节点）。"});
                    }
                  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
                }
                saveHist(k, _hh);
              }
            }
          }catch(e){ console.warn('[fusheng]', e && e.message || e); }
        }
        }
      }
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 本轮回复后是否仍停在发送时那个决策点：前台的决策点推进后，不给旧节点硬补选项；
 * 入戏模式没有 plotrun 决策点（__decNodeId 为空），照旧每轮出。 */
let __optStillWaiting = __wantOpts;
try{
  if(__decNodeId && isTrav && CHAT && CHAT.travId && typeof RP_PLOTRUN !== "undefined"){
    const _dnNow = RP_PLOTRUN.decisionNode(CHAT.travId);
    __optStillWaiting = !!(__wantOpts && (__optMode === "always" || (_dnNow && _dnNow.id === __decNodeId)));
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 2026-12-17 roleplay 选项质量兜底：主正文不再写选项；选项只在允许的位置（决策点 /
 * 入戏模式）由独立调用生成，缺失/不合规时由 repairRoleplayOptCards 补上或重写一次。 */
try{
  if(__optStillWaiting && sendOpts.optPack === "roleplay" && r && !r.aborted && !r.failed){
    const _laRP = r.history && r.history[r.history.length - 1];
    if(_laRP && _laRP.role === "assistant" && !_laRP.ghost){
      const __optFateBlockRP = (__fline && typeof RP_FATELINE !== "undefined" && RP_FATELINE.objectiveOptionBlock) ? RP_FATELINE.objectiveOptionBlock(__fline) : "";
      repairRoleplayOptCards(k, _laRP.mid, _laRP.content, sendOpts.optCount, sendOpts.optMood || "none", !!sendOpts.optEvilAdult, __optFateBlockRP);
    }
  }
}catch(e){ console.warn('[fusheng]', e && e.message || e); }
/* 前台决策点 / 入戏模式：正文已落盘后单独生成选项（失败静默，不阻塞正文）。
 * 主请求 optCards:false，因此这里看到的是干净正文；有选项也不重复补。 */
try{
  if(__optStillWaiting && r && !r.aborted && !r.failed){
    const _la = r.history && r.history[r.history.length - 1];
    if(_la && _la.role === "assistant" && !_la.ghost
      && (sendOpts.optPack || "native") !== "roleplay"
      && !(typeof parseAnyOptCard === "function" && parseAnyOptCard(_la.content))){
      const __optFateBlock = (__fline && typeof RP_FATELINE !== "undefined" && RP_FATELINE.objectiveOptionBlock) ? RP_FATELINE.objectiveOptionBlock(__fline) : "";
      supplementOptCards(k, _la.mid, _la.content, sendOpts.optCount || 3, sendOpts.optMood || "none", sendOpts.optPack || "native", !!sendOpts.optEvilAdult, __optFateBlock);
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
/* P0-3: 读失败时只提示、不写回 */
let hh = null;
try{ hh = getHist(k); }catch(e2){ rpToast("聊天记录读取失败"); }
if(hh && !isGroupHost){ hh.push({role:"assistant", speaker: (speakers[0]||null), ghost:true, content:(typeof RP!=="undefined" && RP.errText ? RP.errText(e) : `⚠️ 出错了：${e.message}`), ts:Date.now()}); saveHist(k, hh); }
else{ rpToast("发送失败："+e.message); }
return false;
}finally{
/* P0-3: 收尾必须执行——setStreaming(false) 进 finally，任何异常都不能让输入框永久锁死 */
STREAM_SPEAKER = null;
setStreaming(false);
renderChat(true, {realtime:true});
try{ if(typeof window.refreshPlotHud === "function") window.refreshPlotHud(); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
}
};
/* 剧情线编辑器 v27: 原著剧情大纲, 读者可自行编辑 */

/* 幕间承接：进入下一幕时不重新选身份、不丢上一幕聊天记录。
 * 复用当前穿越会话（同一 travId / 同一历史 key），只把 plotrunId 指到新幕的 state，
 * 追加上一幕的分隔 + 新幕预生成开场白；魂穿保留 charName，走原著线保留 identityId。 */
window.__plotlineNextStageImpl = async function(runId, stageId){
  let prev = null;
  try{ prev = (typeof CHAT !== "undefined" && CHAT && CHAT.travId) ? RP_TRAVERSE.get(CHAT.travId) : null; }catch(e){ prev = null; }
  if(!prev || prev.worldKind !== "book" || prev.worldId !== runId || (prev.mode !== "plotline" && prev.mode !== "soul")){
    try{ plotlineStart(runId, stageId, ""); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
    return;
  }
  let st = null, title = stageId;
  try{ st = RP_PLOTRUN.start(runId, stageId); const s0 = RP_PLOTRUN.listStages(runId).find(x=>x.id===stageId); if(s0 && s0.title) title = s0.title; }catch(e){ console.warn('[fusheng]', e && e.message || e); return; }
  const tr = Object.assign({}, prev, {plotrunId: st.id, anchorTitle: title});
  try{ RP_TRAVERSE.save(tr); }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  const k = chatHistKey();
  let opening = "";
  try{
    const cfg = (typeof getCfg === "function") ? getCfg() : {};
    const call = (typeof window.travOpeningCall === "function") ? window.travOpeningCall : ((c,m,t)=>RP_NET.complete(c,m,t));
    opening = await RP_TRAVERSE.genOpening(tr, cfg, call, { budget: { maxContext: (typeof getRpCfg==="function" ? getRpCfg().maxContext : 0), response: (typeof getRpCfg==="function" ? getRpCfg().respTokens : 0), stPreset: (typeof resolveStPreset==="function" ? resolveStPreset() : null) } });
  }catch(e){ console.warn('[fusheng]', e && e.message || e); }
  if(!opening) opening = RP_TRAVERSE.offlineOpening(tr);
  const parsed = RP_TRAVERSE.parseWsBlock(opening);
  try{ if(parsed.patch) RP_TRAVERSE.saveState(tr.id, RP_TRAVERSE.mergeState(RP_TRAVERSE.getState(tr.id), parsed.patch)); }catch(e){}
  let h; try{ h = getHistSafe(k); }catch(e){ h = []; }
  if(!Array.isArray(h)) h = [];
  const div = (typeof plotlineDivMsg === "function") ? plotlineDivMsg(tr) : null;
  const msg = {mid:(typeof nextMsgId === "function" ? nextMsgId() : "m" + Date.now().toString(36)), role:"assistant", content: parsed.clean || opening, ts: Date.now()};
  saveHist(k, h.concat(div ? [div, msg] : [msg]));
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
        if(t.mode === "soul") return RP_TRAVERSE.newSession(Object.assign(base, {mode:"soul", charName:t.charName || ""}));
        return RP_TRAVERSE.newSession(Object.assign(base, {mode:"plotline", charName:"", identityId:t.identityId || ""}));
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
